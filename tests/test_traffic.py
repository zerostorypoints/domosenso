"""SPEC-071 C: `domosenso traffic`, a read-only report of what loads a running Home Assistant."""
import pytest
import yaml

from domosenso_cli import main as cli
from domosenso_cli import recommend, traffic
from domosenso_cli.errors import DomosensoError
from fakes import FakeHA
from test_recorder import local, make_home

GATE = "sensor.desk_radar_g1_move_energy"


def test_family_replaces_digit_runs():
    assert traffic.family("sensor.desk_radar_g12_move_energy") == "sensor.desk_radar_g?_move_energy"
    assert traffic.family("sensor.co2") == "sensor.co?"


def test_advice_keep_for_a_history_read_entity():
    assert traffic.advise(1.0, recorded=True, history_read=True, readers=1, platform="esphome",
                          device="Desk radar", family="f", min_rate=0.2) == "keep"


def test_advice_exclude_for_a_recorded_entity_nobody_reads_history_of():
    assert traffic.advise(1.0, recorded=True, history_read=False, readers=2, platform="esphome",
                          device="Desk radar", family="sensor.desk_radar_g?_move_energy",
                          min_rate=0.2) == "exclude from history sensor.desk_radar_g?_move_energy"


def test_advice_limit_at_source_for_an_unread_esphome_entity():
    assert traffic.advise(1.0, recorded=False, history_read=False, readers=0, platform="esphome",
                          device="Desk radar", family="f", min_rate=0.2) == "limit at source on Desk radar"


def test_no_advice_below_the_threshold_or_off_esphome():
    assert traffic.advise(0.1, recorded=True, history_read=False, readers=0, platform="esphome",
                          device="d", family="f", min_rate=0.2) is None
    assert traffic.advise(1.0, recorded=False, history_read=False, readers=0, platform="mqtt",
                          device="d", family="f", min_rate=0.2) is None


def events(counts: dict[str, int]) -> list[dict]:
    return [{"event_type": "state_changed", "data": {"entity_id": e}} for e, n in counts.items() for _ in range(n)]


def responses(**over):
    base = {
        "events": events({GATE: 60, "sensor.desk_radar_g2_move_energy": 30, "sensor.office_co2": 3}),
        "recorder/info": iter_values([{"backlog": 173, "recording": True, "thread_running": True},
                                      {"backlog": 3006, "recording": True, "thread_running": True}]),
        "backup/info": {"backups": [], "state": "idle"},
        "config/entity_registry/list": [
            {"entity_id": GATE, "device_id": "d1", "platform": "esphome"},
            {"entity_id": "sensor.desk_radar_g2_move_energy", "device_id": "d1", "platform": "esphome"},
            {"entity_id": "sensor.office_co2", "device_id": "d2", "platform": "ruuvi"}],
        "config/device_registry/list": [{"id": "d1", "name": "Desk radar", "name_by_user": None},
                                        {"id": "d2", "name": "Air", "name_by_user": "Office air"}],
        "search/related": {},
        "history/history_during_period": lambda f: {f["entity_ids"][0]: [{"s": "1"}]},
    }
    base.update(over)
    return base


def iter_values(values):
    it = iter(values)
    return lambda fields: next(it)


@pytest.fixture
def ha(monkeypatch):
    holder = {}

    def opener(args):
        holder["ha"] = FakeHA(holder.pop("responses", None) or responses())
        return holder["ha"]
    monkeypatch.setattr(recommend, "open_ha", opener)
    return holder


def run(capsys, home_root, *argv) -> tuple[int, list[str]]:
    code = cli.main(["--home", str(home_root), "traffic", "--from-ha", "http://ha", "--token-file", "t",
                     "--seconds", "60", *argv])
    return code, capsys.readouterr().out.splitlines()


def test_report_outside_a_home_uses_history_rows(tmp_path, capsys, ha):
    code, lines = run(capsys, tmp_path)
    assert code == 0 and lines[-1] == "ok"
    assert f"entity {GATE} 1.00/s recorded readers=0 exclude from history sensor.desk_radar_g?_move_energy" in lines
    assert "family sensor.desk_radar_g?_move_energy 2 1.50/s recorded" in lines
    assert "device Desk radar esphome 1.50/s" in lines
    assert "recorder backlog 173 -> 3006 (47.22/s) recording=true" in lines
    assert "backups 24h 0 0 B" in lines
    assert "entity sensor.office_co2 0.05/s recorded readers=0 -" in lines


def test_report_in_a_home_uses_the_policy_and_readers(tmp_path, capsys, ha):
    home = make_home(tmp_path, rules=["r.yaml"], files={
        "r.yaml": {"exclude": {"entity_globs": ["sensor.*_g?_move_energy"]}, "keep": ["sensor.office_co2"]}})
    code, lines = run(capsys, home.root)
    assert f"entity {GATE} 1.00/s excluded readers=0 limit at source on Desk radar" in lines
    assert "family sensor.desk_radar_g?_move_energy 2 1.50/s excluded" in lines
    assert ("history/history_during_period", ) not in [(c[0],) for c in ha["ha"].calls]


def test_static_reader_counts(tmp_path, capsys, ha):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {}})
    local(home, "dashboards/radar.yaml", {"views": [{"cards": [{"type": "entities", "entities": [GATE]}]}]})
    code, lines = run(capsys, home.root)
    assert f"entity {GATE} 1.00/s recorded readers=1 exclude from history sensor.desk_radar_g?_move_energy" in lines


def test_occurrences_skip_www(tmp_path):
    home = make_home(tmp_path)
    local(home, "packages/a.yaml", {"automation": [{"trigger": [{"entity_id": GATE}]}]})
    local(home, "www/card.yaml", {"x": "sensor.other"})
    found = traffic.occurrences(home)
    assert found == {GATE: ["home-assistant/packages/a.yaml"]}


def test_search_not_loaded_is_a_line_not_a_failure(tmp_path, capsys, ha):
    r = responses()
    del r["search/related"]
    ha["responses"] = r
    code, lines = run(capsys, tmp_path)
    assert code == 0 and "consumers live unchecked (search not loaded)" in lines


def test_live_readers_are_counted(tmp_path, capsys, ha):
    ha["responses"] = responses(**{"search/related": lambda f: {"automation": ["automation.a"]} if f["item_id"] == GATE else {}})
    code, lines = run(capsys, tmp_path)
    assert f"entity {GATE} 1.00/s recorded readers=1 exclude from history sensor.desk_radar_g?_move_energy" in lines


def test_backups_of_the_last_day(tmp_path, capsys, ha, monkeypatch):
    monkeypatch.setattr(traffic, "_now", lambda: traffic.datetime(2026, 12, 7, 20, 0, tzinfo=traffic.timezone.utc))
    ha["responses"] = responses(**{"backup/info": {"state": "idle", "backups": [
        {"name": "Automatic", "date": "2026-12-07T18:56:33+00:00", "agents": {"hassio.local": {"size": 1_740_000_000}}},
        {"name": "Config", "date": "2026-12-07T19:06:02+00:00", "size": 1_000_000},
        {"name": "Old", "date": "2026-12-05T10:00:00+00:00", "size": 5}]}})
    code, lines = run(capsys, tmp_path)
    assert "backup 2026-12-07T18:56:33+00:00 1.7 GB Automatic" in lines
    assert "backup 2026-12-07T19:06:02+00:00 1.0 MB Config" in lines
    assert "backups 24h 2 1.7 GB" in lines


def test_backup_info_missing_is_not_a_failure(tmp_path, capsys, ha):
    r = responses()
    del r["backup/info"]
    ha["responses"] = r
    code, lines = run(capsys, tmp_path)
    assert code == 0 and "backups 24h 0 0 B" in lines


def test_top_limits_the_entity_lines(tmp_path, capsys, ha):
    code, lines = run(capsys, tmp_path, "--top", "1")
    assert [l for l in lines if l.startswith("entity ")] == [
        f"entity {GATE} 1.00/s recorded readers=0 exclude from history sensor.desk_radar_g?_move_energy"]


def test_family_status_counts_members_outside_the_top(tmp_path, capsys, ha):
    """In a home every counted entity's status comes from the policy, not only the listed ones."""
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"exclude": {"entity_globs": ["sensor.office_*"]}}})
    code, lines = run(capsys, home.root, "--top", "2")
    assert "family sensor.office_co? 1 0.05/s excluded" in lines


def test_family_status_outside_a_home_without_a_listed_member(tmp_path, capsys, ha):
    code, lines = run(capsys, tmp_path, "--top", "2")
    assert "family sensor.office_co? 1 0.05/s -" in lines


def test_total_line(tmp_path, capsys, ha):
    code, lines = run(capsys, tmp_path)
    assert "total 1.55/s 3 entities" in lines


def test_history_rows_exclude_the_start_state(tmp_path, capsys, ha):
    """An entity excluded after it was once recorded still has an old row: the start state of the window.
    Only rows written inside the hour count."""
    def history(fields):
        rows = [] if not fields.get("include_start_time_state", True) else [{"s": "old"}]
        return {fields["entity_ids"][0]: rows}
    ha["responses"] = responses(**{"history/history_during_period": history})
    code, lines = run(capsys, tmp_path)
    assert f"entity {GATE} 1.00/s excluded readers=0 limit at source on Desk radar" in lines
