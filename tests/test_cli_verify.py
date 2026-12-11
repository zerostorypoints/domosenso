"""`domosenso verify`: a running home checked against a baseline snapshot and its silent automations."""
import asyncio
import copy
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from domosenso_cli import main as cli
from domosenso_cli import verify as verify_cmd
from domosenso_cli.home import HomeConfig
from domosenso_cli.snapshot import take
from domosenso_cli.verify import verify
from fakes import FakeHA

NOW = datetime(2026, 10, 22, 7, 0, tzinfo=timezone.utc)
CARD = "/local/domosenso/ramka/0.1.1/cards/agenda-card.js"


def states() -> list[dict]:
    return [
        {"entity_id": "automation.hall_light", "state": "on",
         "attributes": {"id": "hall_light_1", "last_triggered": "2026-10-22T05:00:00+00:00"},
         "last_updated": "2026-10-22T05:00:00+00:00"},
        {"entity_id": "automation.nightly_backup", "state": "on",
         "attributes": {"id": "nightly_backup", "last_triggered": "2026-10-20T02:00:00+00:00"},
         "last_updated": "2026-10-20T02:00:00+00:00"},
        {"entity_id": "script.good_night", "state": "off", "attributes": {}, "last_updated": "2026-10-21T20:00:00+00:00"},
        {"entity_id": "sensor.office_comfort", "state": "comfortable", "attributes": {},
         "last_updated": "2026-10-22T06:55:00+00:00"},
        {"entity_id": "sensor.wind_speed", "state": "12", "attributes": {}, "last_updated": "2026-10-22T06:00:00+00:00"},
        {"entity_id": "sensor.backup_last_success", "state": "2026-10-22T03:00:00+00:00", "attributes": {},
         "last_updated": "2026-10-22T03:00:01+00:00"},
        {"entity_id": "sensor.kitchen_power", "state": "unavailable", "attributes": {},
         "last_updated": "2026-10-22T06:00:00+00:00"},
    ]


def responses(state_list: list[dict] | None = None, **overrides) -> dict:
    base = {
        "get_config": {"version": "2026.9.2"},
        "config/entity_registry/list": [],
        "/api/states": state_list if state_list is not None else states(),
        "automation/config": lambda f: {"config": {"id": f["entity_id"]}},
        "script/config": lambda f: {"config": {"sequence": []}},
        "get_panels": {},
        "lovelace/resources": [
            {"id": "r1", "type": "module", "url": CARD},
            {"id": "r2", "type": "module", "url": "/local/radar-card.js?v=1a2b3c4d"},
        ],
        "config_entries/get": [],
        "system_log/list": [],
    }
    base.update(overrides)
    return base


def make_home(tmp_path: Path, equivalence: str | None = None, silent: str | None = None,
              configuration: str | None = None) -> HomeConfig:
    (tmp_path / "domosenso").mkdir(exist_ok=True)
    if equivalence is not None:
        (tmp_path / "domosenso" / "equivalence.yaml").write_text(equivalence)
    if silent is not None:
        (tmp_path / "domosenso" / "silent.yaml").write_text(silent)
    config_dir = tmp_path / "home-assistant"
    config_dir.mkdir(exist_ok=True)
    if configuration is not None:
        (config_dir / "configuration.yaml").write_text(configuration)
    return HomeConfig(root=tmp_path, catalog="c", config_dir=config_dir, esphome_dir=tmp_path / "esphome",
                      targets={}, components={})


BASELINE = asyncio.run(take(FakeHA(responses())))


def run_verify(tmp_path, ha: FakeHA, *, day_after=False, profiles=None, baseline=None, **home_files):
    home = make_home(tmp_path, **home_files)
    return asyncio.run(verify(ha, baseline or BASELINE, home, day_after, kiosk_profiles=profiles, now=NOW))


def kinds(diffs) -> list[tuple[str, str, str]]:
    return [(d.part, d.id, d.kind) for d in diffs]


def test_all_good_passes(tmp_path):
    ha = FakeHA(responses())
    assert run_verify(tmp_path, ha) == []
    assert ("http_status", {"path": CARD}) in ha.calls
    assert ("http_status", {"path": "/local/radar-card.js"}) in ha.calls


def test_newly_unavailable_fails(tmp_path):
    now = states()
    now[3]["state"] = "unavailable"
    del now[4]
    assert kinds(run_verify(tmp_path, FakeHA(responses(now)))) == [
        ("entities", "sensor.office_comfort", "newly-unavailable"),
        ("entities", "sensor.wind_speed", "newly-unavailable"),
    ]


def test_integration_entity_going_unavailable_not_reported(tmp_path):
    # A deploy changes files only; a Hue bulb whose wall switch was turned off the next morning
    # (2026-10-22) is the house, not the deploy. Entities from files are still checked.
    registry = [{"entity_id": "sensor.wind_speed", "platform": "hue", "unique_id": "bulb-1",
                 "config_entry_id": "hue-entry", "device_id": "d1", "disabled_by": None}]
    baseline = asyncio.run(take(FakeHA(responses(**{"config/entity_registry/list": registry}))))
    now = states()
    now[3]["state"] = "unavailable"
    now[4]["state"] = "unavailable"
    ha = FakeHA(responses(now, **{"config/entity_registry/list": registry}))
    assert kinds(run_verify(tmp_path, ha, baseline=baseline)) == [
        ("entities", "sensor.office_comfort", "newly-unavailable"),
    ]


def test_unavailable_in_baseline_not_reported(tmp_path):
    # sensor.kitchen_power was unavailable in the baseline already
    assert run_verify(tmp_path, FakeHA(responses())) == []


def test_after_restart_unknown_allowed(tmp_path):
    now = states()
    now[4]["state"] = "unknown"
    equivalence = "entries:\n  - {part: entities, id: sensor.wind_speed, after_restart: unknown, reason: next report}\n"
    assert run_verify(tmp_path, FakeHA(responses(now)), equivalence=equivalence) == []
    now[4]["state"] = "unavailable"
    assert kinds(run_verify(tmp_path, FakeHA(responses(now)), equivalence=equivalence)) == [
        ("entities", "sensor.wind_speed", "newly-unavailable"),
    ]


def test_after_restart_unknown_by_pattern(tmp_path):
    # Bermuda's per-proxy distance sensors go unknown whenever the phone is beyond the proxy's range.
    now = states()
    now[4]["state"] = "unknown"
    equivalence = "entries:\n  - {part: entities, id: 'sensor.wind_*', after_restart: unknown, reason: out of range}\n"
    assert run_verify(tmp_path, FakeHA(responses(now)), equivalence=equivalence) == []
    other = "entries:\n  - {part: entities, id: 'sensor.rain_*', after_restart: unknown, reason: no match}\n"
    assert kinds(run_verify(tmp_path, FakeHA(responses(now)), equivalence=other)) == [
        ("entities", "sensor.wind_speed", "newly-unavailable"),
    ]


def test_script_run_state_not_compared(tmp_path):
    # A script that is running now (the Ramka's ambient loop) is not a failure; its loading is.
    now = states()
    now[2]["state"] = "on"
    assert run_verify(tmp_path, FakeHA(responses(now))) == []


def test_automation_turned_off_fails(tmp_path):
    now = states()
    now[0]["state"] = "off"
    [d] = run_verify(tmp_path, FakeHA(responses(now)))
    assert (d.part, d.id, d.kind, d.detail) == ("automations", "automation.hall_light", "state-changed", "on → off")


def test_automation_not_loaded_fails(tmp_path):
    now = states()
    now[0]["state"] = "unavailable"
    del now[2]
    assert kinds(run_verify(tmp_path, FakeHA(responses(now)))) == [
        ("automations", "automation.hall_light", "not-loaded"),
        ("scripts", "script.good_night", "not-loaded"),
    ]


def test_log_error_fails(tmp_path):
    log = [
        {"name": "homeassistant.components.template.sensor", "message": ["TemplateError: x"], "level": "ERROR",
         "source": ["x.py", 1], "timestamp": 1.0, "count": 1},
        {"name": "homeassistant.components.hue", "message": ["Bridge unreachable"], "level": "ERROR",
         "source": ["hue.py", 1], "timestamp": 1.0, "count": 3},
        {"name": "homeassistant.config", "message": ["warning only"], "level": "WARNING",
         "source": ["c.py", 1], "timestamp": 1.0, "count": 1},
    ]
    [d] = run_verify(tmp_path, FakeHA(responses(**{"system_log/list": log})))
    assert (d.part, d.id, d.kind) == ("log", "homeassistant.components.template.sensor", "log-error")
    assert d.detail == "TemplateError: x"


def test_resource_404_fails(tmp_path):
    ha = FakeHA(responses(), http_statuses={CARD: 404})
    [d] = run_verify(tmp_path, ha)
    assert (d.part, d.id, d.kind, d.detail) == ("resources", CARD, "resource-missing", "HTTP 404")


def test_resource_duplicate_fails(tmp_path):
    resources = [
        {"id": "r1", "type": "module", "url": CARD},
        {"id": "r3", "type": "module", "url": "/local/agenda-card.js?v=6"},
        {"id": "r4", "type": "module", "url": "https://cdn.example/card.js"},
    ]
    ha = FakeHA(responses(**{"lovelace/resources": resources}))
    [d] = run_verify(tmp_path, ha)
    assert (d.part, d.id, d.kind) == ("resources", "agenda-card.js", "resource-duplicate")
    assert ("http_status", {"path": "https://cdn.example/card.js"}) not in ha.calls


CONFIGURATION = """\
homeassistant:
  packages: !include_dir_named packages
lovelace:
  dashboards:
    dashboard-ramka:
      mode: yaml
      filename: dashboards/ramka.de.yaml
      title: Ramka
"""


def test_profile_language_mismatch_fails(tmp_path):
    ha = FakeHA(responses())
    assert run_verify(tmp_path, ha, profiles={"ramka": {"user_id": "u1", "language": "de"}},
                      configuration=CONFIGURATION) == []
    [d] = run_verify(tmp_path, FakeHA(responses()), profiles={"ramka": {"user_id": "u1", "language": "pl"}},
                     configuration=CONFIGURATION)
    assert (d.part, d.id, d.kind) == ("profiles", "ramka", "profile-language")
    assert "pl" in d.detail and "dashboards/ramka.de.yaml" in d.detail


def test_profile_without_language_fails(tmp_path):
    [d] = run_verify(tmp_path, FakeHA(responses()), profiles={"ramka": {"user_id": "u1", "language": None}},
                     configuration=CONFIGURATION)
    assert d.kind == "profile-language" and "no language" in d.detail


SILENT = """\
entries:
  - entity: automation.nightly_backup
    checks:
      - loaded_on
      - triggered_within: 30
      - entity_fresh: {entity: sensor.backup_last_success, max_age: 26}
"""


def test_loaded_on_checked_right_after_restart(tmp_path):
    now = states()
    now[1]["state"] = "off"
    baseline = copy.deepcopy(BASELINE)
    baseline["automations"]["automation.nightly_backup"]["state"] = "off"  # off already: no state-changed
    [d] = run_verify(tmp_path, FakeHA(responses(now)), silent=SILENT, baseline=baseline)
    assert (d.part, d.id, d.kind) == ("silent", "automation.nightly_backup", "silent-failed")
    assert d.detail.startswith("loaded_on")


def test_triggered_within_only_day_after(tmp_path):
    # last triggered 2026-10-20 02:00, 53 h before NOW: fine right after a restart, failed the day after
    assert run_verify(tmp_path, FakeHA(responses()), silent=SILENT) == []
    [d] = run_verify(tmp_path, FakeHA(responses()), silent=SILENT, day_after=True)
    assert (d.id, d.kind) == ("automation.nightly_backup", "silent-failed")
    assert d.detail.startswith("triggered_within 30 h")


def test_entity_fresh_too_old_fails(tmp_path):
    now = states()
    now[1]["attributes"]["last_triggered"] = "2026-10-22T02:00:00+00:00"
    assert run_verify(tmp_path, FakeHA(responses(now)), silent=SILENT, day_after=True) == []
    now[5]["state"] = "2026-10-20T03:00:00+00:00"  # the sensor's value is the backup's time: 52 h old
    [d] = run_verify(tmp_path, FakeHA(responses(now)), silent=SILENT, day_after=True)
    assert d.detail.startswith("entity_fresh sensor.backup_last_success")
    now[5]["state"] = "done"  # not a time: its last update is used, 4 h ago
    now[5]["last_updated"] = "2026-10-22T03:00:00+00:00"
    assert run_verify(tmp_path, FakeHA(responses(now)), silent=SILENT, day_after=True) == []


def write_home(tmp_path: Path) -> Path:
    token = tmp_path / "token"
    token.write_text("t\n")
    (tmp_path / "domosenso.yaml").write_text(
        "catalog: ../catalog\nconfig_dir: home-assistant\nesphome_dir: esphome\n"
        "targets:\n  staging:\n    kind: local-docker\n    container: ha-staging\n    config: staging/config\n"
        f"    url: http://127.0.0.1:8124\n    token_file: {token}\n"
        "components: {}\n"
    )
    return tmp_path


def test_command_verified(tmp_path, monkeypatch, capsys):
    home = write_home(tmp_path)
    monkeypatch.setattr(verify_cmd.HA, "for_target", classmethod(lambda cls, t: FakeHA(responses())))
    baseline = tmp_path / "base.json"
    baseline.write_text(json.dumps(BASELINE))
    assert cli.main(["--home", str(home), "verify", "staging", "--baseline", str(baseline)]) == 0
    lines = capsys.readouterr().out.splitlines()
    assert "ok automations (2)" in lines
    assert lines[-2:] == ["verified", "ok"]


def test_command_not_verified(tmp_path, monkeypatch, capsys):
    home = write_home(tmp_path)
    now = states()
    now[0]["state"] = "off"
    monkeypatch.setattr(verify_cmd.HA, "for_target", classmethod(lambda cls, t: FakeHA(responses(now))))
    baseline = tmp_path / "base.json"
    baseline.write_text(json.dumps(BASELINE))
    assert cli.main(["--home", str(home), "verify", "staging", "--baseline", str(baseline)]) == 1
    lines = capsys.readouterr().out.splitlines()
    assert "FAIL automations: 1 differences" in lines
    assert "state-changed automations automation.hall_light on → off" in lines
    assert lines[-1] == "FAIL not verified: 1 failed"


def test_bad_silent_file_names_the_key(tmp_path):
    import pytest

    from domosenso_cli.errors import DomosensoError

    silent = "entries:\n  - entity: automation.nightly_backup\n    checks: [{triggered_within: -1}]\n"
    with pytest.raises(DomosensoError, match=r"silent\.yaml: entries\.0\.checks\.0"):
        run_verify(tmp_path, FakeHA(responses()), silent=silent)


def test_after_restart_entity_unknown_in_baseline_passes(tmp_path):
    """A stream sensor that had no value when the baseline was taken is not reported either way."""
    base_states = states()
    base_states.append({"entity_id": "sensor.amp_codec", "state": "unknown", "attributes": {},
                        "last_updated": "2026-10-21T20:00:00+00:00"})
    baseline = asyncio.run(take(FakeHA(responses(base_states))))
    equivalence = "entries:\n  - {part: entities, id: sensor.amp_codec, after_restart: unknown, reason: stream}\n"
    for now_state in ("unknown", "unavailable"):
        now = states()
        now.append({"entity_id": "sensor.amp_codec", "state": now_state, "attributes": {},
                    "last_updated": "2026-10-22T06:00:00+00:00"})
        assert run_verify(tmp_path, FakeHA(responses(now)), baseline=baseline, equivalence=equivalence) == []


def _with_scene(state_list: list[dict]) -> list[dict]:
    return [*state_list, {"entity_id": "scene.tv_before", "state": "2026-10-21T20:00:00+00:00",
                          "attributes": {"entity_id": ["light.living_room"]},
                          "last_updated": "2026-10-21T20:00:00+00:00"}]


SCENE_PACKAGE = """\
automation:
  - id: tv_lights
    actions:
      - action: scene.create
        data:
          scene_id: tv_before
          snapshot_entities: [light.living_room]
"""


def test_scene_created_by_the_homes_files_may_go_with_a_restart(tmp_path):
    # A scene from `scene.create` lives in memory only: the baseline caught one made during a film the
    # evening before (2026-11-02), and the deploy's restart removed it. Home Assistant gives it no
    # registry entry and no `id`, like a YAML scene without one; the home's own files tell them apart.
    baseline = asyncio.run(take(FakeHA(responses(_with_scene(states())))))
    (tmp_path / "home-assistant" / "packages").mkdir(parents=True)
    (tmp_path / "home-assistant" / "packages" / "tv.yaml").write_text(SCENE_PACKAGE)
    assert run_verify(tmp_path, FakeHA(responses()), baseline=baseline) == []


def test_scene_from_files_going_missing_fails(tmp_path):
    baseline = asyncio.run(take(FakeHA(responses(_with_scene(states())))))
    assert kinds(run_verify(tmp_path, FakeHA(responses()), baseline=baseline)) == [
        ("entities", "scene.tv_before", "newly-unavailable"),
    ]


# --- notices (SPEC-077) -----------------------------------------------------------------------

INDEX_KINDS = {
    "plants.dry": {"id": "plants.dry", "class": "action", "revision": 2, "component": "plants", "version": "1.0.0"},
    "awnings.stuck": {"id": "awnings.stuck", "class": "fault", "revision": 1, "component": "awnings", "version": "1.0.0"},
}


def write_index(tmp_path: Path, kinds: dict | None = None) -> None:
    from domosenso_cli import notices_index
    target = tmp_path / "home-assistant" / notices_index.WWW / "kinds.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps({"notice": 1, "kinds": INDEX_KINDS if kinds is None else kinds}))


def notice_states(**sensors) -> list[dict]:
    """The standard states plus the index sensor, the two producers, each overridable by entity id."""
    index = {k: {"revision": v["revision"], "class": v["class"], "component": v["component"]}
             for k, v in INDEX_KINDS.items()}
    extra = {
        "sensor.domosenso_notice_kinds": {"state": "2", "attributes": {"kinds": index}},
        "sensor.plants_notices": {"state": "1", "attributes": {"notices": [
            {"id": "n1", "kind": "plants.dry", "class": "action"}]}},
        "sensor.awnings_notices": {"state": "0", "attributes": {"notices": []}},
    }
    extra.update(sensors)
    return states() + [{"entity_id": e, "state": s["state"], "attributes": s["attributes"],
                        "last_updated": "2026-10-22T06:00:00+00:00"} for e, s in extra.items() if s is not None]


def notice_diffs(tmp_path, state_list):
    return run_verify(tmp_path, FakeHA(responses(state_list)), baseline=BASELINE)


def details(diffs) -> list[str]:
    return [f"{d.id}: {d.detail}" for d in diffs if d.part == "notices"]


def test_notices_clean(tmp_path):
    write_index(tmp_path)
    assert notice_diffs(tmp_path, notice_states()) == []


def test_notices_no_index_reports_nothing(tmp_path):
    # No rendered index: the part is silent even though producers run.
    home = make_home(tmp_path)
    _, sizes = asyncio.run(verify_cmd.check(FakeHA(responses(notice_states())), BASELINE, home, False, now=NOW))
    assert sizes["notices"] == 0
    assert notice_diffs(tmp_path, notice_states()) == []


def test_notices_size_counts_producers(tmp_path):
    write_index(tmp_path)
    home = make_home(tmp_path)
    _, sizes = asyncio.run(verify_cmd.check(FakeHA(responses(notice_states())), BASELINE, home, False, now=NOW))
    assert sizes["notices"] == 2


def test_notice_kind_not_in_index(tmp_path):
    write_index(tmp_path)
    s = notice_states(**{"sensor.plants_notices": {"state": "1", "attributes": {"notices": [
        {"id": "n7", "kind": "plants.gone", "class": "action"}]}}})
    assert details(notice_diffs(tmp_path, s)) == ["sensor.plants_notices: n7: kind plants.gone not in the index"]


def test_notice_class_differs(tmp_path):
    write_index(tmp_path)
    s = notice_states(**{"sensor.plants_notices": {"state": "1", "attributes": {"notices": [
        {"id": "n1", "kind": "plants.dry", "class": "fault"}]}}})
    assert details(notice_diffs(tmp_path, s)) == ["sensor.plants_notices: n1: class fault, index says action"]


def test_notice_without_kind(tmp_path):
    write_index(tmp_path)
    s = notice_states(**{"sensor.plants_notices": {"state": "2", "attributes": {"notices": [
        "oops", {"id": "n2", "class": "action"}, {"id": "n3", "kind": 5}]}}})
    assert details(notice_diffs(tmp_path, s)) == ["sensor.plants_notices: notice without a kind"] * 3


def test_producer_without_notices_list(tmp_path):
    write_index(tmp_path)
    s = notice_states(**{"sensor.awnings_notices": {"state": "0", "attributes": {"notices": "none"}}})
    assert details(notice_diffs(tmp_path, s)) == ["sensor.awnings_notices: no notices list"]


def test_producer_missing(tmp_path):
    write_index(tmp_path)
    s = notice_states(**{"sensor.awnings_notices": None})
    assert details(notice_diffs(tmp_path, s)) == ["sensor.awnings_notices: does not exist in Home Assistant"]


def test_producer_unavailable(tmp_path):
    write_index(tmp_path)
    for state in ("unavailable", "unknown"):
        s = notice_states(**{"sensor.awnings_notices": {"state": state, "attributes": {}}})
        assert details(notice_diffs(tmp_path, s)) == ["sensor.awnings_notices: unavailable"]


def test_index_in_ha_differs(tmp_path):
    write_index(tmp_path)
    expected = ["sensor.domosenso_notice_kinds: index in Home Assistant differs from the rendered one: deploy"]
    stale = {k: {"revision": v["revision"]} for k, v in INDEX_KINDS.items()}
    stale["plants.dry"]["revision"] = 1  # another revision
    for attributes in ({"kinds": stale}, {"kinds": {"plants.dry": {"revision": 2}}}, {}):
        s = notice_states(**{"sensor.domosenso_notice_kinds": {"state": "2", "attributes": attributes}})
        assert details(notice_diffs(tmp_path, s)) == expected
    s = notice_states(**{"sensor.domosenso_notice_kinds": None})
    assert details(notice_diffs(tmp_path, s)) == expected


@pytest.mark.parametrize("text", ["{not json", "[]", '{"notice": 1}', '{"notice": 1, "kinds": []}'])
def test_an_unreadable_index_is_reported(tmp_path, text):
    from domosenso_cli import notices_index
    target = tmp_path / "home-assistant" / notices_index.WWW / "kinds.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text)
    assert details(notice_diffs(tmp_path, notice_states())) == [
        f"home-assistant/{notices_index.WWW}/kinds.json: index unreadable: run domosenso render"]


def test_a_notice_without_an_id_is_named_by_a_question_mark(tmp_path):
    write_index(tmp_path)
    s = notice_states(**{"sensor.plants_notices": {"state": "1", "attributes": {"notices": [
        {"kind": "plants.gone", "class": "action"}, {"id": None, "kind": "plants.dry", "class": "fault"}]}}})
    assert details(notice_diffs(tmp_path, s)) == ["sensor.plants_notices: ?: kind plants.gone not in the index",
                                                  "sensor.plants_notices: ?: class fault, index says action"]
