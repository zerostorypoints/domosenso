"""SPEC-071: the recorder policy: rule files, merge, rendering and the static checks."""
import subprocess
from pathlib import Path

import pytest
import yaml

from domosenso_cli import recorder
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.recorder import Policy, Rule, match

STAMP = "# Rendered by Domosenso from domosenso.yaml (recorder) — do not edit\n"


def make_home(tmp_path: Path, rules=None, files=None, recorder_extra=None, home_dir="home", components=None) -> HomeConfig:
    """A git repository at tmp_path/repo with a home in `home_dir` and rule files at paths relative to the home."""
    repo = tmp_path / "repo"
    root = repo / home_dir
    (root / "home-assistant").mkdir(parents=True, exist_ok=True)
    if not (repo / ".git").exists():
        subprocess.run(["git", "init", "-q", str(repo)], check=True)
    declaration = {"catalog": "c", "config_dir": "home-assistant", "esphome_dir": "esphome",
                   "targets": {}, "components": components or {}}
    if rules is not None:
        declaration["recorder"] = {"rules": list(rules), **(recorder_extra or {})}
    (root / "domosenso.yaml").write_text(yaml.safe_dump(declaration))
    for rel, data in (files or {}).items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data if isinstance(data, str) else yaml.safe_dump(data))
    return HomeConfig.load(root)


def test_no_recorder_key_loads_none(tmp_path):
    assert recorder.load(make_home(tmp_path)) is None


def test_merge_keeps_order_and_drops_duplicates(tmp_path):
    home = make_home(tmp_path, rules=["shared.yaml", "local.yaml"], files={
        "shared.yaml": {"exclude": {"entity_globs": ["sensor.*_g?_move_energy"]}},
        "local.yaml": {"exclude": {"entity_globs": ["sensor.*_g?_move_energy", "sensor.x_*"]}},
    })
    p = recorder.load(home)
    assert [(r.pattern, r.source) for r in p.rules] == [
        ("sensor.*_g?_move_energy", "shared.yaml"), ("sensor.x_*", "local.yaml")]
    assert len(p.dups) == 1 and p.dups[0][0].source == "local.yaml"


def test_keep_unrecorded_ok_and_scalars_are_read(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], recorder_extra={"purge_keep_days": 400, "commit_interval": 5},
                     files={"r.yaml": {"keep": ["sensor.office_co2"], "unrecorded_ok": ["sensor.a_distance"]}})
    p = recorder.load(home)
    assert p.keep == [("sensor.office_co2", "r.yaml")]
    assert p.unrecorded_ok == {"sensor.a_distance"}
    assert (p.purge_keep_days, p.commit_interval) == (400, 5)


def test_glob_semantics_match_home_assistant():
    rules = [Rule("entity_globs", "sensor.*_g?_move_energy", "f"), Rule("domains", "media_player", "f"),
             Rule("entities", "sensor.ramka", "f"), Rule("event_types", "call_service", "f")]
    assert match("sensor.desk_radar_g1_move_energy", rules)
    assert not match("sensor.desk_radar_g10_move_energy", rules)  # ? is one character
    assert not match("sensor.desk_radar_G1_move_energy", rules)  # case-sensitive
    assert match("media_player.kitchen", rules)
    assert match("sensor.ramka", rules) and not match("sensor.ramka_2", rules)
    assert not match("call_service", rules)  # event types never match an entity


def test_content_is_stamped_and_attributed(tmp_path):
    home = make_home(tmp_path, rules=["shared.yaml"], recorder_extra={"purge_keep_days": 400}, files={
        "shared.yaml": {"exclude": {"entity_globs": ["sensor.*_g?_move_energy"], "entities": ["sensor.x"]},
                        "keep": ["sensor.office_co2"], "unrecorded_ok": ["sensor.y"]},
    })
    text = recorder.content(recorder.load(home)).decode()
    assert text.startswith(STAMP)
    assert "purge_keep_days: 400" in text
    assert "- sensor.*_g?_move_energy  # shared.yaml" in text
    assert "sensor.office_co2" not in text and "unrecorded_ok" not in text and "commit_interval" not in text
    parsed = yaml.safe_load(text)
    assert parsed == {"recorder": {"purge_keep_days": 400, "exclude": {
        "entity_globs": ["sensor.*_g?_move_energy"], "entities": ["sensor.x"]}}}


def test_include_is_refused(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"include": {"domains": ["sensor"]}}})
    with pytest.raises(DomosensoError, match="include"):
        recorder.load(home)


def test_unknown_key_is_refused(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"exclude": {"globs": ["x.*"]}}})
    with pytest.raises(DomosensoError, match="globs"):
        recorder.load(home)


def test_missing_rule_file_is_refused(tmp_path):
    with pytest.raises(DomosensoError, match="r.yaml"):
        recorder.load(make_home(tmp_path, rules=["r.yaml"]))


def test_path_outside_repository_is_refused(tmp_path):
    home = make_home(tmp_path, rules=["../../outside.yaml"])
    (tmp_path / "outside.yaml").write_text("exclude: {entities: [sensor.x]}\n")
    with pytest.raises(DomosensoError, match="outside the repository"):
        recorder.load(home)


def test_shared_file_above_the_home_inside_the_repository(tmp_path):
    home = make_home(tmp_path, rules=["../../recorder/shared.yaml"], home_dir="tablets/t",
                     files={"../../recorder/shared.yaml": {"exclude": {"entities": ["sensor.x"]}}})
    assert [r.source for r in recorder.load(home).rules] == ["../../recorder/shared.yaml"]


def test_empty_rule_file_is_no_rules(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": "# only a comment\n"})
    assert recorder.load(home).rules == []


# --- static checks (SPEC-071 B) ---

from domosenso_cli.lock import FileRecord, Lock, LockEntry  # noqa: E402


def managed(home: HomeConfig, lock: Lock, rel: str, data, cid: str = "ramka") -> None:
    """A managed file of `cid` under config_dir, as the lock records it."""
    path = home.config_dir / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(data if isinstance(data, str) else yaml.safe_dump(data))
    entry = lock.components.setdefault(cid, LockEntry("0.1.0", f"{cid}/0.1.0", "a" * 40))
    entry.files[path.relative_to(home.root).as_posix()] = FileRecord("x", "templates/x.j2", "managed")


def local(home: HomeConfig, rel: str, data) -> None:
    path = home.config_dir / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(data if isinstance(data, str) else yaml.safe_dump(data))


def test_hand_written_recorder_block_fails(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {}})
    lock = Lock()
    managed(home, lock, "packages/tablet.yaml", {"recorder": {"exclude": {"entities": ["sensor.t"]}}})
    assert recorder.check(home, lock, recorder.load(home)) == []
    local(home, "configuration.yaml", {"recorder": {"purge_keep_days": 10}})
    with pytest.raises(DomosensoError, match="configuration.yaml"):
        recorder.check(home, lock, recorder.load(home))


def test_managed_scalar_twice_fails(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], recorder_extra={"purge_keep_days": 400}, files={"r.yaml": {}})
    lock = Lock()
    managed(home, lock, "packages/audio.yaml", {"recorder": {"purge_keep_days": 30}}, cid="audio-sensor")
    with pytest.raises(DomosensoError, match="audio-sensor"):
        recorder.check(home, lock, recorder.load(home))


def test_keep_excluded_fails(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={
        "r.yaml": {"exclude": {"entity_globs": ["sensor.office_*"]}, "keep": ["sensor.office_co2"]}})
    with pytest.raises(DomosensoError, match=r"sensor\.office_co2.*sensor\.office_\*"):
        recorder.check(home, Lock(), recorder.load(home))


def test_keep_excluded_by_a_component_fails(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"keep": ["sensor.t"]}})
    lock = Lock()
    managed(home, lock, "packages/tablet.yaml", {"recorder": {"exclude": {"entities": ["sensor.t"]}}})
    with pytest.raises(DomosensoError, match="component ramka"):
        recorder.check(home, lock, recorder.load(home))


def test_component_input_excluded_fails_unless_unrecorded_ok(tmp_path):
    components = {"desk-presence": {"inputs": "domosenso/desk-presence.inputs.yaml"}}
    files = {"domosenso/desk-presence.inputs.yaml": {"desks": [{"distance": "sensor.desk_radar_detection_distance",
                                                                 "label": "Desk. one"}]},
             "r.yaml": {"exclude": {"entity_globs": ["sensor.*_distance"]}}}
    home = make_home(tmp_path, rules=["r.yaml"], files=files, components=components)
    with pytest.raises(DomosensoError, match=r"sensor\.desk_radar_detection_distance.*desk-presence"):
        recorder.check(home, Lock(), recorder.load(home))
    files["r.yaml"]["unrecorded_ok"] = ["sensor.desk_radar_detection_distance"]
    home = make_home(tmp_path, rules=["r.yaml"], files=files, components=components)
    assert recorder.check(home, Lock(), recorder.load(home)) == []


def test_history_platform_and_card_readers(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={
        "r.yaml": {"exclude": {"entity_globs": ["sensor.*_moving_energy", "sensor.*_still_energy"]}}})
    local(home, "packages/stats.yaml", {"sensor": [{"platform": "statistics", "entity_id": "sensor.a_moving_energy"}]})
    local(home, "dashboards/system.yaml", {"views": [{"cards": [
        {"type": "vertical-stack", "cards": [{"type": "history-graph", "entities": [{"entity": "sensor.a_still_energy"}]}]}]}]})
    with pytest.raises(DomosensoError) as err:
        recorder.check(home, Lock(), recorder.load(home))
    message = str(err.value)
    assert "sensor.a_moving_energy" in message and "packages/stats.yaml" in message
    assert "sensor.a_still_energy" in message and "dashboards/system.yaml" in message


def test_live_readers_do_not_need_history(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"exclude": {"entity_globs": ["sensor.*_energy"]}}})
    local(home, "dashboards/system.yaml", {"views": [{"cards": [{"type": "entities", "entities": ["sensor.a_energy"]}]}]})
    assert recorder.check(home, Lock(), recorder.load(home)) == []


def test_custom_tags_do_not_crash_the_scan(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {}})
    local(home, "configuration.yaml", "homeassistant:\n  packages: !include_dir_named packages\n"
                                     "http:\n  ssl_key: !secret key\nrecorder: !include recorder.yaml\n")
    with pytest.raises(DomosensoError, match="configuration.yaml"):
        recorder.check(home, Lock(), recorder.load(home))


def test_home_rule_repeating_component_rule_is_dup(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"exclude": {"entities": ["sensor.t"]}}})
    lock = Lock()
    managed(home, lock, "packages/tablet.yaml", {"recorder": {"exclude": {"entities": ["sensor.t"]}}})
    assert recorder.check(home, lock, recorder.load(home)) == [("dup", "sensor.t", "r.yaml", "(component ramka)")]


def test_the_notices_index_package_is_the_commands_own(tmp_path):
    """SPEC-077: packages/domosenso_notice_kinds.yaml keeps its sensor out of the Recorder; it is the
    command's own package, not a hand-written block, and its exclusion counts like a component's."""
    from domosenso_cli import notices_index
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {}})
    local(home, notices_index.PACKAGE, {"template": [], "recorder": {"exclude": {"entities": ["sensor.domosenso_notice_kinds"]}}})
    assert recorder.check(home, Lock(), recorder.load(home)) == []
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"keep": ["sensor.domosenso_notice_kinds"]}})
    with pytest.raises(DomosensoError, match=r"sensor\.domosenso_notice_kinds.*\(notices index\)"):
        recorder.check(home, Lock(), recorder.load(home))


# --- render (SPEC-071 A) ---

def _package(home: HomeConfig) -> Path:
    return home.config_dir / recorder.PACKAGE


def test_render_writes_then_same(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"exclude": {"entities": ["sensor.x"]}}})
    assert recorder.write(home, Lock(), force=False) == [("write", "home-assistant/packages/domosenso_recorder.yaml")]
    assert recorder.write(home, Lock(), force=False) == [("same", "home-assistant/packages/domosenso_recorder.yaml")]
    assert _package(home).read_text().startswith(STAMP)


def test_render_removes_stamped_file_when_recorder_removed(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {}})
    recorder.write(home, Lock(), force=False)
    home = make_home(tmp_path)
    assert recorder.write(home, Lock(), force=False) == [("remove", "home-assistant/packages/domosenso_recorder.yaml")]
    assert not _package(home).exists()
    assert recorder.write(home, Lock(), force=False) == []


def test_unstamped_file_is_left_without_recorder(tmp_path):
    home = make_home(tmp_path)
    local(home, recorder.PACKAGE, "mine: 1\n")
    assert recorder.write(home, Lock(), force=False) == []
    assert _package(home).read_text() == "mine: 1\n"


def test_unstamped_file_fails_without_force(tmp_path):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {}})
    local(home, recorder.PACKAGE, "mine: 1\n")
    with pytest.raises(DomosensoError, match="not managed"):
        recorder.write(home, Lock(), force=False)
    assert recorder.write(home, Lock(), force=True)[-1][0] == "write"


def test_render_reports_dups_and_stops_on_a_failed_check(tmp_path):
    home = make_home(tmp_path, rules=["a.yaml", "b.yaml"], files={
        "a.yaml": {"exclude": {"entities": ["sensor.x"]}}, "b.yaml": {"exclude": {"entities": ["sensor.x"]}}})
    assert recorder.write(home, Lock(), force=False)[0] == ("dup", "sensor.x", "b.yaml", "(a.yaml)")
    home = make_home(tmp_path, rules=["a.yaml"], files={"a.yaml": {"exclude": {"entities": ["sensor.x"]}, "keep": ["sensor.x"]}})
    with pytest.raises(DomosensoError, match="kept"):
        recorder.write(home, Lock(), force=False)


def test_fixture_home_renders_recorder_package(tmp_path):
    """The fixture home that tools/check-all's check_config step loads into Home Assistant."""
    import shutil
    root = tmp_path / "recorder-home"
    shutil.copytree(Path(__file__).parent / "fixtures/recorder-home", root)
    subprocess.run(["git", "init", "-q", str(root)], check=True)
    from domosenso_cli.lock import Lock as _Lock
    home = HomeConfig.load(root)
    assert recorder.write(home, _Lock(), force=False)[-1] == ("write", "home-assistant/packages/domosenso_recorder.yaml")
    text = (root / "home-assistant/packages/domosenso_recorder.yaml").read_text()
    assert text.startswith(STAMP)
    assert yaml.safe_load(text) == {"recorder": {"purge_keep_days": 400, "commit_interval": 5, "exclude": {
        "entity_globs": ["sensor.*_g?_move_energy", "sensor.*_g?_still_energy", "sensor.*_distance_to_*"],
        "entities": ["sensor.photo_frame_name"], "domains": ["media_player"]}}}


def test_non_string_platform_and_type_keys_are_not_readers(tmp_path):
    """A `type:` or `platform:` that holds a list or a mapping (a template, a schema) is not a reader."""
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {}})
    local(home, "packages/odd.yaml", {"x": {"type": ["a", "b"], "platform": {"k": 1}, "entity_id": "sensor.a"}})
    assert recorder.readers(home) == {}


@pytest.mark.parametrize("pattern", ["*.move_*", "?x.y", "!a.b", "[ab].c", "-x.y", "sensor.a: b", "sensor.#x"])
def test_patterns_yaml_would_misread_are_quoted(tmp_path, pattern):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"exclude": {"entity_globs": [pattern]}}})
    parsed = yaml.safe_load(recorder.content(recorder.load(home)).decode())
    assert parsed["recorder"]["exclude"]["entity_globs"] == [pattern]


# --- final review fixes ---

def test_dev_rendered_component_package_is_managed(tmp_path):
    """A `--catalog-dev` render's package (in .domosenso/dev-render.json, not the lock) ships its own
    recorder block: managed, attributed to the component, not a hand-written block."""
    import json as _json
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"keep": ["sensor.t"]}})
    local(home, "packages/ramka.yaml", {"recorder": {"exclude": {"entities": ["sensor.t"]}}})
    dev = home.root / ".domosenso/dev-render.json"
    dev.parent.mkdir(parents=True)
    dev.write_text(_json.dumps({"ramka": {"version": "0.2.0", "commit": "abc-dirty", "resources": [],
                                          "files": {"home-assistant/packages/ramka.yaml": {"sha256": "0" * 64, "layer": "managed"}}}}))
    rules, _ = recorder.managed_rules(home, Lock())
    assert [(r.pattern, r.source) for r in rules] == [("sensor.t", "component ramka")]
    with pytest.raises(DomosensoError, match="component ramka"):  # keep vs the component's exclusion, not "by hand"
        recorder.check(home, Lock(), recorder.load(home))


@pytest.mark.parametrize("pattern", ["on", "yes", "true", "no", "off", "null", "123", "12_3", "1.5", "0x1f", "~"])
def test_yaml_reserved_words_and_numbers_stay_strings(tmp_path, pattern):
    home = make_home(tmp_path, rules=["r.yaml"], files={"r.yaml": {"exclude": {"domains": [pattern]}}})
    parsed = yaml.safe_load(recorder.content(recorder.load(home)).decode())
    assert parsed["recorder"]["exclude"]["domains"] == [pattern]


SAMPLE_IDS = ["sensor.desk_radar_g1_move_energy", "sensor.desk_radar_g10_move_energy", "sensor.desk_radar_G1_move_energy",
              "sensor.a.b", "media_player.move", "sensor.move_x", "light.move_one", "sensor.x[1]", "sensor.ab"]
SAMPLE_GLOBS = ["sensor.*_g?_move_energy", "*.move_*", "sensor.[ab]?", "sensor.[!a]b", "sensor.*", "*"]


def test_glob_matching_equals_home_assistants_entity_filter():
    """homeassistant.helpers.entityfilter compiles each glob with fnmatch.translate and matches with
    re.match (no IGNORECASE); Home Assistant is not a dependency here, so its algorithm is pinned."""
    import fnmatch as _fn
    import re as _re
    for glob in SAMPLE_GLOBS:
        ha = _re.compile(_fn.translate(glob))
        for entity in SAMPLE_IDS:
            assert bool(match(entity, [Rule("entity_globs", glob, "f")])) == bool(ha.match(entity)), (glob, entity)
