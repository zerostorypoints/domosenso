"""`domosenso history`: a new sensor starts with the history of the reading it replaces (SPEC-100)."""
import json
from datetime import datetime, timezone

import pytest
import yaml

from domosenso_cli import history
from domosenso_cli import main as cli
from test_recorder import make_home

H = 3600_000
T0 = int(datetime(2026, 9, 6, tzinfo=timezone.utc).timestamp() * 1000)


def mean(hour, value):
    return {"start": T0 + hour * H, "end": T0 + (hour + 1) * H, "mean": value, "min": value - 10, "max": value + 5}


def total(hour, value, state=None):
    return {"start": T0 + hour * H, "end": T0 + (hour + 1) * H, "sum": value, "state": value if state is None else state}


class Fake:
    """A Home Assistant that keeps what is imported."""
    def __init__(self, stats, states):
        self.stats, self.states, self.asked = {k: list(v) for k, v in stats.items()}, states, []
        self.unit, self.lost = {}, set()     # units without a converter; ids whose import does not arrive

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        pass

    async def call(self, type, **f):
        self.asked.append(type)
        if type == "get_states":
            return self.states
        if type == "recorder/list_statistic_ids":
            return [{**{"statistic_id": k, "source": "recorder", "name": None, "mean_type": 1 if "mean" in v[0] else 0, "has_mean": "mean" in v[0],
                     "has_sum": "sum" in v[0], "statistics_unit_of_measurement": "W" if "mean" in v[0] else "kWh",
                     "unit_class": "power" if "mean" in v[0] else "energy"},
                     **({"statistics_unit_of_measurement": self.unit[k], "unit_class": None} if k in self.unit else {})} for k, v in self.stats.items() if v]
        if type == "recorder/statistics_during_period":
            self.units = f.get("units")
            return {i: sorted(self.stats[i], key=lambda r: r["start"]) for i in f["statistic_ids"] if self.stats.get(i)}
        if type == "recorder/adjust_sum_statistics":
            assert f["adjustment_unit_of_measurement"] == "kWh"
            at = datetime.fromisoformat(f["start_time"]).timestamp() * 1000
            for r in self.stats[f["statistic_id"]]:
                if r["start"] >= at:
                    r["sum"] += f["adjustment"]
            return
        assert type == "recorder/import_statistics"
        meta = f["metadata"]
        assert meta["source"] == "recorder" and meta["unit_class"] in ("power", "energy", None)
        if meta["statistic_id"] in self.lost:
            return
        for s in f["stats"]:
            at = int(datetime.fromisoformat(s["start"]).timestamp() * 1000)
            self.stats[meta["statistic_id"]].append({**s, "start": at, "end": at + H})


def st(entity_id, /, **attributes):
    return {"entity_id": entity_id, "state": "1", "attributes": attributes}


def home_of(**extra):
    stats = {"sensor.bat": [mean(0, 100), mean(1, -200), mean(2, 300)], "sensor.new_battery": [mean(2, -300)],
             "sensor.import": [total(0, 50), total(1, 51), total(2, 54)], "sensor.new_bought": [total(2, 0.5)], **extra}
    states = [st("sensor.new_battery", component="energy", source="sensor.bat", sign=-1),
              st("sensor.new_bought", component="energy", source="sensor.import"), st("sensor.bat"), st("sensor.import"),
              st("sensor.calculated", component="energy", source=None)]
    return Fake(stats, states)


@pytest.fixture
def run(tmp_path, monkeypatch, capsys):
    def go(ha, *args, code=0):
        home = tmp_path / "repo" / "home"
        if not home.exists():
            make_home(tmp_path)
            text = yaml.safe_load((home / "domosenso.yaml").read_text())
            text["targets"] = {"production": {"kind": "local-docker", "container": "ha", "config": "ha-config", "url": "http://ha.test", "token_file": "token"}}
            (home / "domosenso.yaml").write_text(yaml.safe_dump(text))
        monkeypatch.setattr(history, "connect", lambda target: ha)
        monkeypatch.setattr(history, "PAUSE", 0)
        assert cli.main(["--home", str(home), "history", "production", *args]) == code
        return capsys.readouterr().out
    return go


def digest(out):
    return next(line.split()[1] for line in out.splitlines() if line.startswith("hash "))


def test_the_plan_names_what_would_be_filled_and_writes_nothing(run):
    ha = home_of()
    out = run(ha, "--plan")
    assert "fill sensor.new_battery from sensor.bat 2 hours since 2026-09-06" in out
    assert "fill sensor.new_bought from sensor.import 2 hours since 2026-09-06" in out
    assert "recorder/import_statistics" not in ha.asked


def test_apply_turns_the_sign_and_joins_a_counter_without_a_jump(run):
    ha = home_of()
    out = run(ha, "--apply", "--confirm", digest(run(ha, "--plan")))
    battery = sorted(ha.stats["sensor.new_battery"], key=lambda r: r["start"])
    assert [r["mean"] for r in battery] == [-100, 200, -300]
    assert (battery[0]["min"], battery[0]["max"]) == (-105, -90), "a turned sign swaps low and high"
    bought = sorted(ha.stats["sensor.new_bought"], key=lambda r: r["start"])
    assert [r["sum"] for r in bought] == [0, 1, 4], "each hour's change is the source's, and the first sum is 0: Home Assistant counts it as a change"
    assert "filled sensor.new_battery" in out
    assert "nothing to fill" in run(ha, "--plan"), "a second run finds nothing"


def test_production_needs_the_plan_s_hash(run):
    ha = home_of()
    assert "--confirm" in run(ha, "--apply", code=1)
    assert "the plan changed" in run(ha, "--apply", "--confirm", "nope", code=1)
    assert "recorder/import_statistics" not in ha.asked


def test_a_sensor_without_statistics_yet_waits_and_one_with_older_ones_is_left(run):
    ha = home_of()
    ha.stats["sensor.new_battery"] = []
    ha.stats["sensor.new_bought"].append(total(0, 0))
    out = run(ha, "--plan")
    assert "waiting sensor.new_battery" in out and "nothing to fill" in out


def test_the_cost_of_the_past_is_worked_out_from_the_energy_and_the_prices_of_then(run, tmp_path):
    prices = tmp_path / "prices.json"
    iso = lambda h: datetime.fromtimestamp((T0 + h * H) / 1000, timezone.utc).isoformat()  # noqa: E731
    prices.write_text(json.dumps([{"start": iso(0), "price": 0.5}, {"start": iso(2), "price": 1.0}]))
    ha = home_of(**{"sensor.cost": [total(3, 9.0)]})
    ha.stats["sensor.import"].append(total(3, 55))
    args = ("--cost", "sensor.cost=sensor.import", "--prices", str(prices))
    out = run(ha, "--apply", *args, "--confirm", digest(run(ha, "--plan", *args)))
    assert "fill sensor.cost from sensor.import at the prices of then" in out
    sums = [r["sum"] for r in sorted(ha.stats["sensor.cost"], key=lambda r: r["start"])]
    # hour 1: 1 kWh at 0.5, hour 2: 3 kWh at 1.0, hour 3: 1 kWh at 1.0; the first hour's own use is not known
    assert sums[0] == 0
    assert [round(b - a, 6) for a, b in zip(sums, sums[1:])] == [0.5, 3.0, 1.0]


def test_prices_that_begin_too_late_are_refused(run, tmp_path):
    prices = tmp_path / "prices.json"
    prices.write_text(json.dumps([{"start": "2026-10-01T00:00:00+00:00", "price": 0.5}]))
    ha = home_of(**{"sensor.cost": [total(2, 9.0)]})
    assert "begin" in run(ha, "--plan", "--cost", "sensor.cost=sensor.import", "--prices", str(prices), code=1)
    assert "--prices" in run(ha, "--plan", "--cost", "sensor.cost=sensor.import", code=1)


def test_a_price_in_another_unit_is_left_out_and_said(run):
    ha = home_of(**{"sensor.market": [mean(0, 450), mean(1, 460)], "sensor.new_price": [mean(1, 0.46)]})
    ha.states.append(st("sensor.new_price", component="energy", source="sensor.market"))
    ha.unit = {"sensor.market": "EUR/MWh", "sensor.new_price": "EUR/kWh"}
    out = run(ha, "--plan")
    assert "skipped sensor.new_price: sensor.market is in EUR/MWh, not EUR/kWh" in out
    assert "fill sensor.new_price" not in out and "fill sensor.new_battery" in out
    ha.unit["sensor.market"] = "EUR/kWh"
    assert "fill sensor.new_price from sensor.market 1 hours" in run(ha, "--plan")


def test_a_sensor_that_fails_leaves_the_ones_before_it_finished(run, monkeypatch):
    ha = home_of(**{"sensor.zz_import": [total(0, 5), total(1, 6)], "sensor.zz_new": [total(1, 0)]})
    ha.states.append(st("sensor.zz_new", component="energy", source="sensor.zz_import"))
    ha.lost = {"sensor.zz_new"}
    monkeypatch.setattr(history, "TRIES", 2)
    out = run(ha, "--apply", "--confirm", digest(run(ha, "--plan")), code=1)
    assert "filled sensor.new_bought" in out and "sensor.zz_new" in out
    assert min(ha.stats["sensor.new_bought"], key=lambda r: r["start"])["sum"] == 0
    assert ha.asked.index("recorder/adjust_sum_statistics") < len(ha.asked) - 1 - ha.asked[::-1].index("recorder/import_statistics"), "one sensor is finished before the next begins"
