"""The home's index of notice kinds and strings (SPEC-077): `notices_index`, `render`, `deploy` and `status`."""
import ast
import json
import shutil
from pathlib import Path

import pytest
import yaml
from jinja2 import Environment

from domosenso_cli import deploy, notices_index
from domosenso_cli.build import sha256
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.lock import FileRecord, Lock, LockEntry
from domosenso_cli.main import main
from fakes import FakeTarget

CONFIG = "home-assistant"
COMMIT = "a" * 40
FIXTURE = Path(__file__).parent / "fixtures/catalog/components/demo-sensor"


def kind(kid: str, **over) -> dict:
    base = {"id": kid, "stability": "stable", "revision": 1, "class": "condition", "subject": "room",
            "severity": ["warning", "critical"], "attention": "glance", "certainty": ["observed"],
            "text": {"title_key": "notice.t"}}
    return {**base, **over}


def make_home(tmp_path: Path) -> HomeConfig:
    root = tmp_path / "home"
    (root / CONFIG).mkdir(parents=True)
    return HomeConfig(root=root, catalog="c", config_dir=root / CONFIG, esphome_dir=root / "esphome",
                      targets={}, components={})


def give(home: HomeConfig, cid: str, version: str = "1.0.0", kinds=None, strings=None) -> None:
    """The file a render leaves for a component."""
    path = home.config_dir / notices_index.SOURCES / f"{cid}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    kinds = [kind(f"{cid}.alpha")] if kinds is None else kinds
    strings = {"en": {"notice.t": f"{cid} title"}} if strings is None else strings
    path.write_text(json.dumps({"component": cid, "version": version, "kinds": kinds, "strings": strings},
                               ensure_ascii=False, sort_keys=True, indent=2) + "\n")


def source(cid: str) -> str:
    """The component's notices file, relative to the home root, as the lock records it."""
    return f"{CONFIG}/{notices_index.SOURCES}/{cid}.json"


def lock_of(**versions: str) -> Lock:
    """A lock whose entries record each component's notices file, as a render leaves them."""
    lock = Lock()
    for cid, version in versions.items():
        lock.components[cid] = LockEntry(version, f"{cid.replace('_', '-')}/{version}", COMMIT,
                                         files={source(cid): FileRecord("0" * 64, "notices.yaml")})
    return lock


def evaluated(package_text: str, name: str):
    """The attribute as Home Assistant has it: the template through Jinja's lexer, the result parsed."""
    doc = yaml.safe_load(package_text)
    template = doc["template"][0]["sensor"][0]["attributes"][name]
    return ast.literal_eval(Environment().from_string(template).render())


def test_two_components_fold_into_one_package(tmp_path):
    home = make_home(tmp_path)
    give(home, "demo-sensor", "9.9.9", kinds=[kind("demo-sensor.co2", attention="interrupt"), kind("demo-sensor.b")])
    give(home, "plants", "0.3.0", kinds=[kind("plants.dry", **{"class": "reminder"})])
    lock = lock_of(**{"demo-sensor": "1.2.0", "plants": "0.4.0"})
    files = notices_index.expected(home, lock)
    assert sorted(files) == [notices_index.PACKAGE, f"{notices_index.WWW}/en.json", f"{notices_index.WWW}/kinds.json"]
    text = files[notices_index.PACKAGE]
    assert text.startswith("# Rendered by Domosenso from domosenso.lock")
    sensor = yaml.safe_load(text)["template"][0]["sensor"][0]
    assert sensor["default_entity_id"] == "sensor.domosenso_notice_kinds"
    assert sensor["unique_id"] == "domosenso_notice_kinds"
    assert sensor["state"] == "3"
    assert sensor["attributes"]["component"] == "domosenso"
    # Kept out of the Recorder by the index package itself, with or without the hub.
    assert yaml.safe_load(text)["recorder"] == {"exclude": {"entities": ["sensor.domosenso_notice_kinds"]}}
    assert evaluated(text, "producers") == ["sensor.demo_sensor_notices", "sensor.plants_notices"]
    kinds = evaluated(text, "kinds")
    assert list(kinds) == ["demo-sensor.b", "demo-sensor.co2", "plants.dry"]
    assert kinds["demo-sensor.co2"] == {
        "component": "demo-sensor", "version": "1.2.0", "revision": 1, "class": "condition", "subject": "room",
        "attention": "interrupt", "severity": ["warning", "critical"], "stability": "stable"}
    assert kinds["plants.dry"]["version"] == "0.4.0" and kinds["plants.dry"]["class"] == "reminder"
    index = json.loads(files[f"{notices_index.WWW}/kinds.json"])
    assert index["notice"] == 1 and list(index["kinds"]) == ["demo-sensor.b", "demo-sensor.co2", "plants.dry"]
    assert index["kinds"]["plants.dry"]["component"] == "plants" and index["kinds"]["plants.dry"]["version"] == "0.4.0"
    assert index["kinds"]["plants.dry"]["text"] == {"title_key": "notice.t"}
    assert json.loads(files[f"{notices_index.WWW}/en.json"]) == {
        "demo-sensor": {"notice.t": "demo-sensor title"}, "plants": {"notice.t": "plants title"}}


def test_a_file_neither_the_lock_nor_a_dev_render_records_is_left_out(tmp_path):
    """F4: a component taken out of the home by hand, or rendered to a version that no longer declares
    notices (the lock forgets the file), takes its kinds with it."""
    home = make_home(tmp_path)
    give(home, "plants", "0.3.0")
    give(home, "awnings")
    assert notices_index.expected(home, Lock()) == {}
    kinds = json.loads(notices_index.expected(home, lock_of(awnings="1.0.0"))[f"{notices_index.WWW}/kinds.json"])["kinds"]
    assert list(kinds) == ["awnings.alpha"]
    forgot = lock_of(plants="0.4.0", awnings="1.0.0")
    forgot.components["plants"].files = {}
    kinds = json.loads(notices_index.expected(home, forgot)[f"{notices_index.WWW}/kinds.json"])["kinds"]
    assert list(kinds) == ["awnings.alpha"]


def test_a_dev_render_stands_in_for_the_lock_version(tmp_path):
    home = make_home(tmp_path)
    give(home, "plants", "0.3.0")
    (home.root / ".domosenso").mkdir()
    (home.root / ".domosenso/dev-render.json").write_text(json.dumps(
        {"plants": {"version": "0.9.0", "commit": "abc-dirty", "released": "",
                    "files": {source("plants"): {"sha256": "0" * 64, "layer": "managed"}}, "resources": []}}))
    for lock in (lock_of(plants="0.4.0"), Lock()):
        kinds = json.loads(notices_index.expected(home, lock)[f"{notices_index.WWW}/kinds.json"])["kinds"]
        assert kinds["plants.alpha"]["version"] == "0.9.0"


def test_languages_are_the_union_and_a_missing_one_falls_back_to_en(tmp_path):
    home = make_home(tmp_path)
    give(home, "a", strings={"en": {"notice.t": "A"}, "de": {"notice.t": "A de"}})
    give(home, "b", strings={"en": {"notice.t": "B"}})
    files = notices_index.expected(home, lock_of(a="1.0.0", b="1.0.0"))
    assert json.loads(files[f"{notices_index.WWW}/de.json"]) == {"a": {"notice.t": "A de"}, "b": {"notice.t": "B"}}
    assert json.loads(files[f"{notices_index.WWW}/en.json"]) == {"a": {"notice.t": "A"}, "b": {"notice.t": "B"}}


def test_the_fallback_to_en_is_per_key(tmp_path):
    """F10: a language file has every key the en file has; a key its language lacks is en's."""
    home = make_home(tmp_path)
    give(home, "a", strings={"en": {"notice.t": "A", "notice.b": "A body"}, "de": {"notice.t": "A de"}, "pl": {}})
    files = notices_index.expected(home, lock_of(a="1.0.0"))
    assert json.loads(files[f"{notices_index.WWW}/de.json"]) == {"a": {"notice.t": "A de", "notice.b": "A body"}}
    assert json.loads(files[f"{notices_index.WWW}/pl.json"]) == {"a": {"notice.t": "A", "notice.b": "A body"}}


def test_expected_is_deterministic_and_sorted(tmp_path):
    home = make_home(tmp_path)
    give(home, "b", kinds=[kind("b.z"), kind("b.a")])
    give(home, "a")
    lock = lock_of(a="1.0.0", b="1.0.0")
    first = notices_index.expected(home, lock)
    assert notices_index.expected(home, lock) == first
    kinds = json.loads(first[f"{notices_index.WWW}/kinds.json"])["kinds"]
    assert list(kinds) == sorted(kinds)
    assert first[f"{notices_index.WWW}/kinds.json"].endswith("\n")


def test_no_file_means_nothing_expected(tmp_path):
    home = make_home(tmp_path)
    assert notices_index.expected(home, Lock()) == {}
    assert notices_index.write(home, Lock()) == []
    assert not (home.config_dir / "www").exists() and not (home.config_dir / "packages").exists()
    assert not notices_index.is_stale(home, Lock())


def test_write_then_remove(tmp_path):
    home = make_home(tmp_path)
    give(home, "a")
    give(home, "b", strings={"en": {"notice.t": "B"}, "de": {"notice.t": "B de"}})
    lock = lock_of(a="1.0.0", b="1.0.0")
    changed = notices_index.write(home, lock)
    assert sorted(changed) == sorted(f"{CONFIG}/{rel}" for rel in notices_index.expected(home, lock))
    assert (home.config_dir / notices_index.WWW / "de.json").is_file()
    assert notices_index.write(home, lock) == []  # nothing changed the second time
    (home.config_dir / notices_index.SOURCES / "b.json").unlink()  # b no longer declares notices
    changed = notices_index.write(home, lock_of(a="1.0.0"))
    assert f"{CONFIG}/{notices_index.WWW}/de.json" in changed and not (home.config_dir / notices_index.WWW / "de.json").exists()
    assert "producers" in yaml.safe_load(notices_index.expected(home, lock_of(a="1.0.0"))[notices_index.PACKAGE])[
        "template"][0]["sensor"][0]["attributes"]
    (home.config_dir / notices_index.SOURCES / "a.json").unlink()
    changed = notices_index.write(home, Lock())
    assert sorted(changed) == sorted([f"{CONFIG}/{notices_index.PACKAGE}", f"{CONFIG}/{notices_index.WWW}/en.json",
                                      f"{CONFIG}/{notices_index.WWW}/kinds.json"])
    assert not (home.config_dir / notices_index.WWW).exists()
    assert not (home.config_dir / notices_index.PACKAGE).exists()


@pytest.mark.parametrize("text", ["{not json", "[]", json.dumps({"component": "other", "version": "1", "kinds": [], "strings": {}}),
                                  json.dumps({"component": "x", "version": "1", "kinds": [{"no": "id"}], "strings": {}})])
def test_a_malformed_file_is_an_error_naming_it(tmp_path, text):
    home = make_home(tmp_path)
    path = home.config_dir / notices_index.SOURCES / "x.json"
    path.parent.mkdir(parents=True)
    path.write_text(text)
    with pytest.raises(DomosensoError, match=r"^home-assistant/domosenso/notices/x\.json: "):
        notices_index.expected(home, lock_of(x="1"))


def test_the_literal_survives_quotes_and_unusual_ids(tmp_path):
    home = make_home(tmp_path)
    odd = 'x.it\'s "odd" {{ 1 }} {% z %}'
    give(home, "x", kinds=[kind(odd)], strings={"en": {"notice.t": 'He said "hi" \'there\' {{ x }}'}})
    files = notices_index.expected(home, lock_of(x="1.0.0"))
    kinds = evaluated(files[notices_index.PACKAGE], "kinds")
    assert list(kinds) == [odd] and kinds[odd]["component"] == "x"
    assert json.loads(files[f"{notices_index.WWW}/en.json"])["x"]["notice.t"] == 'He said "hi" \'there\' {{ x }}'


@pytest.mark.parametrize("field, value", [("revision", 1.5), ("revision", None), ("attention", None),
                                          ("severity", ["warning", None])])
def test_a_field_the_attribute_cannot_carry_is_an_error_naming_the_file(tmp_path, field, value):
    home = make_home(tmp_path)
    give(home, "x", kinds=[kind("x.alpha", **{field: value})])
    with pytest.raises(DomosensoError, match=rf"^home-assistant/domosenso/notices/x\.json: kind 'x.alpha': {field} "):
        notices_index.expected(home, lock_of(x="1.0.0"))


def test_line_separators_survive_the_yaml_scalar(tmp_path):
    """U+2028, U+2029 and U+0085 are line breaks to YAML; in the double-quoted scalar they are escaped."""
    home = make_home(tmp_path)
    odd = "x.a\u2028b\u2029c\u0085d"
    give(home, "x", kinds=[kind(odd)])
    package = notices_index.expected(home, lock_of(x="1.0.0"))[notices_index.PACKAGE]
    assert "\u2028" not in package and "\u2029" not in package and "\u0085" not in package
    assert list(evaluated(package, "kinds")) == [odd]


def test_the_demo_sensor_fixture_folds(tmp_path):
    home = make_home(tmp_path)
    kinds = yaml.safe_load((FIXTURE / "notices.yaml").read_text())["kinds"]
    en = json.loads((FIXTURE / "translations/en.json").read_text())["notice"]
    give(home, "demo-sensor", kinds=kinds, strings={"en": {f"notice.{k}": v for k, v in en.items() if isinstance(v, str)}})
    package = notices_index.expected(home, lock_of(**{"demo-sensor": "1.0.0"}))[notices_index.PACKAGE]
    assert evaluated(package, "producers") == ["sensor.demo_sensor_notices"]
    assert len(evaluated(package, "kinds")) == len(kinds)


# --- staleness: deploy and status --------------------------------------------------------------------

def declared(home: HomeConfig, tmp_path: Path) -> None:
    token = tmp_path / "token"
    token.write_text("t")
    target = tmp_path / "target"
    target.mkdir(exist_ok=True)
    (home.root / "domosenso.yaml").write_text(yaml.safe_dump({
        "catalog": "c", "config_dir": CONFIG, "esphome_dir": "esphome",
        "targets": {"staging": {"kind": "local-docker", "container": "s", "config": "../target", "url": "http://x",
                                "token_file": str(token)}},
        "components": {}, "local": [], "unmanaged_on_target": []}))


def synced(tmp_path: Path, **versions: str):
    from domosenso_cli import inventory
    home = make_home(tmp_path)
    for cid in versions:
        give(home, cid)
    lock = lock_of(**versions)
    for cid in versions:  # the lock records the file as the render wrote it
        lock.components[cid].files[source(cid)].sha256 = sha256((home.root / source(cid)).read_bytes())
    declared(home, tmp_path)
    lock.save(home.root)
    inventory.write(home, lock)
    notices_index.write(home, lock)
    return home, lock


def plan(home, lock, tmp_path):
    return deploy.make_plan(home, lock, FakeTarget(tmp_path / "target"), [])


def test_deploy_records_the_index_as_managed(tmp_path):
    home, lock = synced(tmp_path, plants="0.4.0")
    record, _, _ = deploy._carried(home, lock, {})
    for rel, text in notices_index.expected(home, lock).items():
        assert record[rel] == {"sha256": sha256(text.encode()), "layer": "managed", "component": None}
    assert plan(home, lock, tmp_path).add  # the plan carries them


@pytest.mark.parametrize("damage", ["lock", "package", "missing", "extra"])
def test_a_stale_index_blocks_the_deploy(tmp_path, damage):
    home, lock = synced(tmp_path, plants="0.4.0")
    if damage == "lock":
        lock.components["plants"].version = "0.5.0"
        from domosenso_cli import inventory
        inventory.write(home, lock)
    elif damage == "package":
        (home.config_dir / notices_index.PACKAGE).write_text("# edited\n")
    elif damage == "missing":
        (home.config_dir / notices_index.WWW / "kinds.json").unlink()
    else:
        (home.config_dir / notices_index.WWW / "fr.json").write_text("{}\n")
    with pytest.raises(DomosensoError, match=r"^notices index out of date: run domosenso render$"):
        plan(home, lock, tmp_path)


def test_an_index_left_after_the_component_is_gone_blocks_the_deploy(tmp_path):
    from domosenso_cli import inventory
    home, lock = synced(tmp_path, plants="0.4.0", awnings="1.0.0")
    (home.config_dir / notices_index.SOURCES / "plants.json").unlink()
    del lock.components["plants"]
    lock.save(home.root)
    inventory.write(home, lock)
    with pytest.raises(DomosensoError, match="notices index out of date: run domosenso render"):
        plan(home, lock, tmp_path)


def test_status_reports_a_notices_file_nothing_records(tmp_path, capsys):
    """F4: a file of a component neither the lock nor a dev render records is left out of the index,
    and `status` reports it as it reports any file nothing records."""
    home, lock = synced(tmp_path, plants="0.4.0")
    give(home, "awnings")
    assert not notices_index.is_stale(home, lock)
    code = main(["--home", str(home.root), "status"])
    out = capsys.readouterr().out.splitlines()
    assert code == 1
    assert f"unclassified {CONFIG}/{notices_index.SOURCES}/awnings.json" in out
    assert "stale notices index out of date: run domosenso render" not in out


def test_a_home_without_notices_deploys_without_an_index(tmp_path):
    home, lock = synced(tmp_path)
    record, _, _ = deploy._carried(home, lock, {})
    assert not [rel for rel in record if "notice" in rel]


def test_status_reports_a_stale_index_and_classifies_the_files(tmp_path, capsys):
    home, lock = synced(tmp_path, plants="0.4.0")
    assert main(["--home", str(home.root), "status"]) in (0, 1)
    out = capsys.readouterr().out
    assert "notices index out of date" not in out
    assert f"managed {CONFIG}/{notices_index.PACKAGE}" in out.splitlines()
    assert f"managed {CONFIG}/{notices_index.WWW}/kinds.json" in out.splitlines()
    (home.config_dir / notices_index.WWW / "kinds.json").write_text("{}\n")
    code = main(["--home", str(home.root), "status"])
    out = capsys.readouterr().out
    assert code == 1
    assert "stale notices index out of date: run domosenso render" in out.splitlines()
    assert f"managed-modified {CONFIG}/{notices_index.WWW}/kinds.json" in out.splitlines()


# --- the demo home: the first producers (SPEC-078) ---------------------------------------------------

ROOT = Path(__file__).resolve().parent.parent
DEMO = ROOT / "examples/demo-home"
PRODUCERS = ["notices", "climate-air", "plants", "weather"]


def test_the_demo_home_indexes_the_first_producers(tmp_path, capsys):
    """The demo home's inputs, rendered from this catalog's working tree, give the index the three
    producers, their four kinds and their strings in every language."""
    home = tmp_path / "home"
    (home / "domosenso").mkdir(parents=True)
    shutil.copy(DEMO / "home.inputs.yaml", home / "domosenso/home.inputs.yaml")
    for cid in PRODUCERS:
        shutil.copy(DEMO / f"inputs/{cid}.yaml", home / f"domosenso/{cid}.inputs.yaml")
    (home / "domosenso.yaml").write_text(yaml.safe_dump({
        "catalog": str(ROOT), "config_dir": CONFIG, "esphome_dir": "esphome", "targets": {},
        "home_inputs": "domosenso/home.inputs.yaml",
        "components": {cid: {"inputs": f"domosenso/{cid}.inputs.yaml", "langs": ["en", "de", "pl"]}
                       for cid in PRODUCERS}}))
    code = main(["--home", str(home), "render", "--catalog-dev", str(ROOT), *PRODUCERS])
    assert code == 0, capsys.readouterr().out
    config = home / CONFIG
    package = (config / notices_index.PACKAGE).read_text()
    assert evaluated(package, "producers") == [
        "sensor.climate_air_notices", "sensor.plants_notices", "sensor.weather_notices"]
    assert list(evaluated(package, "kinds")) == [
        "climate-air.co2_high", "plants.dry", "weather.warning", "weather.wind"]
    for lang in ("en", "de", "pl"):
        indexed = json.loads((config / notices_index.WWW / f"{lang}.json").read_text())
        for cid in PRODUCERS[1:]:
            own = json.loads((ROOT / f"components/{cid}/translations/{lang}.json").read_text())["notice"]
            flat = dict(_flatten(own, "notice"))
            assert flat and {k: indexed[cid].get(k) for k in flat} == flat, (lang, cid)


def _flatten(tree, prefix):
    """Nested strings as dotted keys: {"a": {"b": "x"}} under "notice" is ("notice.a.b", "x")."""
    for key, value in tree.items():
        if isinstance(value, dict):
            yield from _flatten(value, f"{prefix}.{key}")
        else:
            yield f"{prefix}.{key}", value


def test_missing_locked_source_cannot_replace_a_complete_index(tmp_path):
    home = make_home(tmp_path)
    for cid in ("plants", "awnings"):
        give(home, cid)
    lock = lock_of(plants="1.0.0", awnings="1.0.0")
    notices_index.write(home, lock)
    path = home.config_dir / notices_index.PACKAGE
    before = path.read_bytes()
    (home.root / source("plants")).unlink()
    with pytest.raises(DomosensoError, match=r"plants.json.*domosenso render"):
        notices_index.write(home, lock)
    assert path.read_bytes() == before


def test_partial_render_fails_before_any_writes(tmp_path, monkeypatch):
    from domosenso_cli import cmd_render
    home = make_home(tmp_path)
    lock = lock_of(plants="1.0.0", ramka="1.0.0")
    monkeypatch.setattr(cmd_render, "open_catalog", lambda _: pytest.fail("opened catalog before checking sources"))
    with pytest.raises(DomosensoError, match="plants.json"):
        cmd_render.render_ids(home, lock, ["ramka"], False, None, None)


def test_changed_config_dir_requires_full_render(tmp_path):
    from dataclasses import replace
    home = make_home(tmp_path)
    give(home, "plants")
    moved = replace(home, config_dir=home.root / "new-config")
    lock = lock_of(plants="1.0.0")
    with pytest.raises(DomosensoError, match="plants.json.*domosenso render"):
        notices_index.preflight(moved, lock, ["ramka"])
    notices_index.preflight(moved, lock, ["plants"])
