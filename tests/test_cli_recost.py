"""`domosenso recost`: the cost of finished days worked out again (SPEC-115)."""
import json
from datetime import datetime, timezone

import pytest
import yaml
from test_cli_history import H, mean, st, total
from test_recorder import make_home

from domosenso_cli import history, recost
from domosenso_cli import main as cli
from domosenso_cli.errors import DomosensoError

DAY = int(datetime(2026, 9, 6, tzinfo=timezone.utc).timestamp() * 1000)
NOW = datetime(2026, 9, 9, 15, tzinfo=timezone.utc)
STRIP, TV, FAN = "sensor.energy_meter_strip", "sensor.energy_meter_device_tv", "sensor.energy_meter_device_fan"
LIVING, BATH = "sensor.energy_meter_area_living_cost", "sensor.energy_meter_area_bath_cost"
PRICE, SHARE = "sensor.energy_supply_{}_price", "sensor.energy_supply_{}_green"


def unit(id):
    return "PLN" if id.endswith("_cost") else "PLN/kWh" if id.endswith("_price") else "%" if id.startswith("sensor.energy_supply_") else "kWh"


class Fake:
    """A Home Assistant whose statistics are written as the recorder writes them: an hour that is there is replaced."""
    def __init__(self, stats, states):
        self.stats, self.states, self.wrote = {k: list(v) for k, v in stats.items()}, states, []
        self.lost_after, self.shown, self.zone = None, 1, "UTC"       # the write after which the line is gone; how a person has the energy shown

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        pass

    async def call(self, type, **f):
        if type == "get_states":
            return self.states
        if type == "get_config":
            return {"time_zone": self.zone}
        if type == "recorder/list_statistic_ids":
            return [{"statistic_id": k, "source": "recorder", "name": None, "mean_type": int("mean" in v[0]), "has_sum": "sum" in v[0],
                     "statistics_unit_of_measurement": unit(k), "unit_class": "energy" if unit(k) == "kWh" else None} for k, v in self.stats.items()]
        if type == "recorder/statistics_during_period":
            by = lambda i: self.shown if unit(i) == "kWh" and "energy" not in f.get("units", {}) else 1
            return {i: [{**r, **({"sum": r["sum"] * by(i)} if "sum" in r else {})} for r in sorted(self.stats[i], key=lambda r: r["start"])] for i in f["statistic_ids"] if i in self.stats}
        self.wrote.append(type)
        await self.write(type, f)
        if len(self.wrote) == self.lost_after:
            raise DomosensoError("the connection was lost")

    async def write(self, type, f):
        if type == "recorder/adjust_sum_statistics":
            assert f["adjustment_unit_of_measurement"] == unit(f["statistic_id"])
            at = datetime.fromisoformat(f["start_time"]).replace(minute=0).timestamp() * 1000
            for r in self.stats[f["statistic_id"]]:
                r["sum"] += f["adjustment"] if r["start"] >= at else 0
            return
        assert type == "recorder/import_statistics" and f["metadata"]["has_sum"] and f["metadata"]["unit_of_measurement"] == unit(f["metadata"]["statistic_id"])
        rows = {r["start"]: r for r in self.stats[f["metadata"]["statistic_id"]]}
        for s in f["stats"]:
            at = int(datetime.fromisoformat(s["start"]).timestamp() * 1000)
            rows[at] = {**s, "start": at, "end": at + H}
        self.stats[f["metadata"]["statistic_id"]] = list(rows.values())


def hourly(change, hours=80):
    return [total(h, round(h * change, 6)) for h in range(hours)]


def home(**extra):
    """The strip (1 kWh an hour, 1.00 each) with a tv of its room and a fan of another room behind it."""
    stats = {f"{STRIP}_energy": hourly(1), f"{TV}_energy": hourly(0.5), f"{FAN}_energy": hourly(0.2), f"{STRIP}_cost": hourly(1), f"{TV}_cost": hourly(0.5), f"{FAN}_cost": hourly(0.2),
             LIVING: hourly(0.8), BATH: hourly(0.2), PRICE.format("isle"): [mean(h, 1) for h in range(80)], PRICE.format("main"): [mean(h, 3) for h in range(80)], **extra}
    cost = lambda entity, **a: st(entity, component="energy-meter", complete=True, **a)
    return Fake(stats, [cost(f"{STRIP}_cost", id="strip", area="living", supply="isle", memory={}), cost(f"{TV}_cost", id="tv", area="living", supply="isle", memory={}),
                        cost(f"{FAN}_cost", id="fan", area="bath", supply="isle", memory={}),
                        cost(LIVING, area="living", memory={"last": {f"{STRIP}_cost": [1, []], f"{FAN}_cost": [1, []]}}), cost(BATH, area="bath", memory={"last": {f"{FAN}_cost": [1, []]}})])


@pytest.fixture
def run(tmp_path, monkeypatch, capsys):
    root = make_home(tmp_path).root
    text = yaml.safe_load((root / "domosenso.yaml").read_text())
    text["targets"] = {"production": {"kind": "local-docker", "container": "ha", "config": "ha-config", "url": "http://ha.test", "token_file": "token"}}
    (root / "domosenso.yaml").write_text(yaml.safe_dump(text))

    def go(ha, *args, code=0, days=("2026-09-07", "2026-09-07")):
        monkeypatch.setattr(recost, "connect", lambda target: ha)
        monkeypatch.setattr(recost, "utcnow", lambda: NOW)
        monkeypatch.setattr(history, "PAUSE", 0)
        monkeypatch.setattr(history, "TRIES", 2)
        assert cli.main(["--home", str(root), "recost", "production", "--from", days[0], "--to", days[1], *args]) == code
        return capsys.readouterr().out
    return go


def digest(out):
    return next(line.split()[1] for line in out.splitlines() if line.startswith("hash "))


def changes(ha, id, first=24, last=48):
    rows = sorted(ha.stats[id], key=lambda r: r["start"])
    return [round(b["sum"] - a["sum"], 4) for a, b in zip(rows[first - 1:last], rows[first:last])]


def test_another_supplys_prices(run):
    ha = home()
    out = run(ha, "--supply", "isle", "--as", "main", "--plan")
    assert f"recost {STRIP}_cost 24 hours 24.00 -> 72.00" in out and f"recost {LIVING} 24 hours 19.20 -> 57.60" in out and ha.wrote == []
    out = run(ha, "--supply", "isle", "--as", "main", "--apply", "--confirm", digest(out))
    assert changes(ha, f"{STRIP}_cost") == [3] * 24 and changes(ha, f"{TV}_cost") == [1.5] * 24
    assert changes(ha, LIVING) == [2.4] * 24 and changes(ha, BATH) == [0.6] * 24           # the room of the strip pays for it less the fan
    for id, was in ((f"{STRIP}_cost", 1), (LIVING, 0.8)):
        assert changes(ha, id, 1, 24) == [was] * 23 and changes(ha, id, 48, 80) == [was] * 32      # the days before and after keep theirs
    assert "nothing to change" in run(ha, "--supply", "isle", "--as", "main", "--plan")


@pytest.mark.parametrize("lost_after", range(1, 11))
def test_a_run_that_was_cut_off_is_finished_by_the_next(run, lost_after):
    whole, ha = home(), home()
    for one in (whole, ha):
        plan = run(one, "--as", "main", "--plan")
        one.lost_after = lost_after if one is ha else None
        run(one, "--as", "main", "--apply", "--confirm", digest(plan), code=int(one is ha))
    ha.lost_after = None
    out = run(ha, "--as", "main", "--plan", days=("2026-09-06", "2026-09-06"))                   # whatever is asked for: first that one
    assert "unfinished" in out and len(ha.wrote) == lost_after
    run(ha, "--as", "main", "--apply", "--confirm", digest(out))
    for id in (f"{STRIP}_cost", f"{TV}_cost", f"{FAN}_cost", LIVING, BATH):
        assert changes(ha, id, 1, 80) == changes(whole, id, 1, 80)
    assert "nothing to change" in run(ha, "--as", "main", "--plan")


def test_an_unfinished_run_over_other_statistics_is_refused(run):
    ha = home()
    ha.lost_after = 1
    run(ha, "--as", "main", "--apply", "--confirm", digest(run(ha, "--as", "main", "--plan")), code=1)
    for r in ha.stats[f"{STRIP}_cost"]:
        r["sum"] += 7
    out = run(ha, "--as", "main", "--plan", code=1)
    assert "changed since" in out and len(ha.wrote) == 1


def test_the_energy_is_asked_for_in_kwh(run):
    ha = home()
    ha.shown = 1000
    assert f"recost {STRIP}_cost 24 hours 24.00 -> 72.00" in run(ha, "--as", "main", "--plan")


def test_a_zone_on_the_half_hour(run):
    ha = home()
    ha.zone = "Asia/Kolkata"
    run(ha, "--as", "main", "--apply", "--confirm", digest(run(ha, "--as", "main", "--plan")))
    assert changes(ha, f"{STRIP}_cost", 1, 80) == [1] * 18 + [3] * 24 + [1] * 37


def test_the_hour_after_the_days_must_be_there(run):
    ha = home()
    ha.stats = {k: [r for r in v if r["start"] < DAY + 48 * H] for k, v in ha.stats.items()}
    assert "an hour later" in run(ha, "--as", "main", "--plan", code=1) and ha.wrote == []


def test_a_list_of_prices(run, tmp_path):
    prices = tmp_path / "prices.json"
    prices.write_text(json.dumps([{"start": "2026-09-01T00:00:00+00:00", "price": 0.5}, {"start": "2026-09-07T12:00:00+00:00", "price": 2}]))
    ha = home()
    run(ha, "--prices", str(prices), "--apply", "--confirm", digest(run(ha, "--prices", str(prices), "--plan")))
    assert changes(ha, f"{STRIP}_cost") == [0.5] * 12 + [2] * 12


def test_only_the_supply_that_is_named(run):
    assert "nothing to change" in run(home(), "--supply", "main", "--as", "main", "--plan")


@pytest.mark.parametrize("days", [("2026-09-08", "2026-09-09"), ("2026-09-08", "2026-09-07"), ("yesterday", "2026-09-07")])
def test_only_finished_days(run, days):
    ha = home()
    run(ha, "--plan", code=1, days=days)
    assert ha.wrote == []


def test_an_hour_without_a_price_is_named_and_left_as_it_is(run):
    ha = home(**{PRICE.format("main"): [mean(h, 3) for h in range(80) if h != 30]})
    out = run(ha, "--as", "main", "--plan")
    assert "unpriced 1 hours of sensor.energy_supply_main_price since 2026-09-07T06:00" in out
    run(ha, "--as", "main", "--apply", "--confirm", digest(out))
    assert changes(ha, f"{STRIP}_cost") == [3] * 6 + [1] + [3] * 17


def test_an_hour_missing_in_the_cost_is_paid_by_the_next(run):
    ha = home(**{f"{STRIP}_cost": [r for r in hourly(1) if r["start"] != DAY + 30 * H]})
    run(ha, "--as", "main", "--apply", "--confirm", digest(run(ha, "--as", "main", "--plan")))
    assert changes(ha, f"{STRIP}_cost", 24, 47) == [3] * 6 + [6] + [3] * 16


def test_another_plan_is_not_applied(run):
    ha = home()
    run(ha, "--as", "main", "--apply", "--confirm", "000000000000", code=1)
    assert ha.wrote == []


# ---- Stage 3: the sun's part goes the same way.
GREEN = "_energy_green"
SUNNY, SHADY = "sensor.energy_meter_area_living" + GREEN, "sensor.energy_meter_area_bath" + GREEN


def sunny_home(**extra):
    """The same home; a tenth of the isle's electricity came from the sun, half of the main's."""
    ha = home(**{f"{STRIP}{GREEN}": hourly(0.1), f"{TV}{GREEN}": hourly(0.05), f"{FAN}{GREEN}": hourly(0.02), SUNNY: hourly(0.08), SHADY: hourly(0.02),
                 SHARE.format("isle"): [mean(h, 10) for h in range(80)], SHARE.format("main"): [mean(h, 50) for h in range(80)], **extra})
    ha.states += [st(s["entity_id"].replace("_cost", GREEN), **{**s["attributes"], "memory": {"last": {k.replace("_cost", GREEN): v for k, v in s["attributes"]["memory"].get("last", {}).items()}}}) for s in ha.states]
    return ha


def test_as_another_supply_changes_both(run):
    ha = sunny_home()
    out = run(ha, "--as", "main", "--plan")
    assert f"recost {STRIP}{GREEN} 24 hours 2.40 -> 12.00 kWh" in out and f"recost {STRIP}_cost 24 hours 24.00 -> 72.00 PLN" in out
    run(ha, "--as", "main", "--apply", "--confirm", digest(out))
    assert changes(ha, f"{STRIP}{GREEN}") == [0.5] * 24 and changes(ha, f"{STRIP}_cost") == [3] * 24
    assert changes(ha, SUNNY) == [0.4] * 24 and changes(ha, SHADY) == [0.1] * 24                # the rooms follow
    assert changes(ha, SUNNY, 48, 80) == [0.08] * 32 and "nothing to change" in run(ha, "--as", "main", "--plan")


def test_a_list_of_prices_leaves_the_sun_alone(run, tmp_path):
    prices, ha = tmp_path / "prices.json", sunny_home()
    prices.write_text(json.dumps([{"start": "2026-09-01T00:00:00+00:00", "price": 2}]))
    out = run(ha, "--prices", str(prices), "--plan")
    assert f"recost {STRIP}_cost" in out and "green" not in out


def test_an_hour_without_a_share_is_named_and_left(run):
    ha = sunny_home(**{SHARE.format("main"): [mean(h, 50) for h in range(80) if h != 30]})
    out = run(ha, "--as", "main", "--plan")
    assert "unknown 1 hours of sensor.energy_supply_main_green since 2026-09-07T06:00" in out and "unpriced" not in out
    run(ha, "--as", "main", "--apply", "--confirm", digest(out))
    assert changes(ha, f"{STRIP}{GREEN}") == [0.5] * 6 + [0.1] + [0.5] * 17


def test_green_shown_in_watt_hours(run):
    ha, whole = sunny_home(), sunny_home()
    ha.shown = 1000
    for one in (ha, whole):
        run(one, "--as", "main", "--apply", "--confirm", digest(run(one, "--as", "main", "--plan")))
    assert changes(ha, SUNNY, 1, 80) == changes(whole, SUNNY, 1, 80)


@pytest.mark.parametrize("lost_after", (9, 10, 11, 12, 15, 20))
def test_a_run_cut_off_between_the_cost_and_the_sun_is_finished(run, lost_after):
    whole, ha = sunny_home(), sunny_home()
    ha.shown = 1000
    for one in (whole, ha):
        plan = run(one, "--as", "main", "--plan")
        one.lost_after = lost_after if one is ha else None
        run(one, "--as", "main", "--apply", "--confirm", digest(plan), code=int(one is ha))
    ha.lost_after = None
    run(ha, "--as", "main", "--apply", "--confirm", digest(run(ha, "--as", "main", "--plan")))
    for id in (f"{STRIP}{GREEN}", f"{TV}{GREEN}", f"{FAN}{GREEN}", SUNNY, SHADY, f"{STRIP}_cost", LIVING):
        assert changes(ha, id, 1, 80) == changes(whole, id, 1, 80)


def test_green_without_costs(run):
    ha = sunny_home()
    ha.states = [s for s in ha.states if not s["entity_id"].endswith("_cost")]
    out = run(ha, "--as", "main", "--plan")
    assert f"recost {SUNNY} 24 hours" in out and "_cost" not in out
