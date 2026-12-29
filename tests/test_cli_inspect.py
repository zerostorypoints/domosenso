"""Private operator reports use fictional installations here."""

import io
import json
import tarfile

import pytest
import yaml
from domosenso_cli import main


def home(sensor="sensor.den"):
    return {
        "configuration.yaml": """homeassistant:
  packages: !include_dir_named packages
lovelace:
  resource_mode: yaml
  resources: [{url: '/local/wall.js?v=1&token=SECRET', type: module}]
  dashboards:
    wall-display: {mode: yaml, filename: wall.yaml}
""",
        "packages/frame.yaml": """domosenso_frame:
  endpoints:
    - id: studio
      dashboard: /wall-display/0
      home_memory: {enabled: false, reader_user_ids: [SECRET]}
""",
        "wall.yaml": yaml.safe_dump(
            {
                "views": [
                    {
                        "cards": [
                            {
                                "type": "custom:ramka-app",
                                "prefix": "wall",
                                "rooms": [{"temperature": sensor}],
                                "label": "sensor.fake",
                                "air": {
                                    "trend_events": [
                                        {
                                            "measurement": sensor,
                                            "rules": [{"when": {"binary_sensor.opening": ["on"]}}],
                                        }
                                    ]
                                },
                            }
                        ]
                    }
                ]
            }
        ),
        "www/wall.js": """import './domosenso/ramka/4.0.0/cards/ng/ramka-app.js?v=111';
import {climateTrends} from './trends.js';
// registerPage('fake', secret);
registerPage("climate", climateTrends(false));
""",
        "www/trends.js": "export function climateTrends(){}",
        "www/domosenso/ramka/4.0.0/cards/ng/ramka-app.js": "import './pages/climate.js';",
        "www/domosenso/ramka/4.0.0/cards/ng/pages/climate.js": 'registerPage("climate", CLIMATE);',
        "www/domosenso/ramka/3.0.0/cards/ng/ramka-app.js": "registerPage('old', OLD);",
        ".storage/core.entity_registry": json.dumps(
            {
                "data": {
                    "entities": [
                        {"entity_id": sensor, "platform": "demo", "device_id": "SECRET", "unique_id": "SECRET"}
                    ]
                }
            }
        ),
        ".storage/core.device_registry": json.dumps({"data": {"devices": [{"id": "SECRET", "area_id": "den"}]}}),
        "custom_components/domosenso_frame/manifest.json": '{"version":"1.0.0","key":"SECRET"}',
        "secrets.yaml": "token: SECRET",
        "unused.yaml": "domosenso_frame: {endpoints: [{id: unused}]}",
    }


def directory(path, files):
    for k, s in files.items():
        p = path / k
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(s)
    return path


def archive(files):
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w:gz") as tar:
        for name, value in files.items():
            raw = value.encode() if isinstance(value, str) else value
            info = tarfile.TarInfo(name)
            info.size = len(raw)
            tar.addfile(info, io.BytesIO(raw))
    return stream.getvalue()


def cli(capsys, *args, fail=False):
    code = main.main(["inspect", "--json", *map(str, args)])
    raw = capsys.readouterr().out
    assert "SECRET" not in raw
    assert code == int(fail), raw[:300]
    return json.loads(raw)


def test_nested_backup_trace_and_registry(tmp_path, capsys):
    path = tmp_path / "home.tar"
    path.write_bytes(
        archive(
            {
                "./backup.json": '{"homeassistant_version":"2026.1.0","name":"SECRET"}',
                "homeassistant.tar.gz": archive({"data/" + k: v for k, v in home().items()}),
            }
        )
    )
    r = cli(capsys, "--backup", path)
    assert r["ha_version"] == "2026.1.0"
    assert r["integrations"]["domosenso_frame"] == "1.0.0"
    assert r["endpoints"]["studio"]["memory"] == "disabled"
    assert "unused" not in r["endpoints"]
    assert set(r["pages"]) == {"climate"}
    assert r["pages"]["climate"][-1] == {
        "module": "www/wall.js",
        "variant": "climateTrends",
        "implementation": "www/trends.js",
        "origin": "local",
    }
    assert len(r["pages"]["climate"]) == 2 and r["runtime"] is None
    assert r["sources"]["sensor.den"]["area"] == "den"
    assert set(r["sources"]) == {"sensor.den", "binary_sensor.opening"}
    assert "www/trends.js" in r["modules"] and not any("3.0.0" in x for x in r["modules"])
    assert list(tmp_path.iterdir()) == [path]


def test_changes_lost_capability_sources_and_customization(tmp_path, capsys):
    before = directory(tmp_path / "a", home())
    files = home("sensor.other")
    files["www/wall.js"] = "import './domosenso/ramka/4.0.0/cards/ng/ramka-app.js';"
    files["packages/frame.yaml"] = files["packages/frame.yaml"].replace("false", "true")
    after = directory(tmp_path / "b", files)
    r = cli(capsys, "--compare", before, after)
    assert r["changes"]["pages"]["climate"]["after"][-1]["variant"] == "standard"
    assert r["changes"]["sources"]["sensor.den"]["after"] is None
    assert "sensor.other" in r["changes"]["sources"]
    assert "studio" in r["changes"]["endpoints"]
    assert not cli(capsys, "--compare", before, before)["changes"]


def test_storage_and_snapshot_do_not_invent_live_status(tmp_path, capsys):
    files = home()
    files["configuration.yaml"] = "lovelace: {}"
    files[".storage/lovelace_dashboards"] = json.dumps(
        {"data": {"items": [{"url_path": "wall-display", "id": "wall_display"}]}}
    )
    files[".storage/lovelace.wall_display"] = json.dumps(
        {"data": {"config": yaml.safe_load(files.pop("wall.yaml"))}}
    )
    side = tmp_path / "snapshot.json"
    side.write_text(
        json.dumps(
            {
                "ha_version": "2026.1.0",
                "resources": [{"url_no_query": "/local/wall.js"}],
                "entities": {"sensor.den": {"platform": "demo", "unique_id": "SECRET"}},
            }
        )
    )
    r = cli(capsys, "--backup", directory(tmp_path / "a", files), "--snapshot", side)
    assert r["dashboards"]["wall-display"]["cards"] == ["custom:ramka-app"]
    assert "climate" in r["pages"]
    assert r["runtime"] is None


@pytest.mark.parametrize(
    "data",
    [
        b"SECRET",
        archive({"../configuration.yaml": "SECRET"}),
        archive({"configuration.yaml": "[SECRET, "}),
        archive({"./backup.json": '{"protected": true}', "homeassistant.tar.gz": "SECRET"}),
    ],
    ids=["invalid", "traversal", "malformed-yaml", "protected"],
)
def test_bad_input_never_echoes_contents(tmp_path, capsys, data):
    p = tmp_path / "bad.tar"
    p.write_bytes(data)
    cli(capsys, "--backup", p, fail=True)


def test_symlink_and_dynamic_code(tmp_path, capsys):
    files = home()
    files["www/wall.js"] = 'import "./missing.js"; import("./dynamic.js");'
    base = directory(tmp_path / "copy", files)
    (base / "www/missing.js").symlink_to(base / "www/trends.js")
    r = cli(capsys, "--backup", base)
    assert not r["pages"]
    assert "www/missing.js" not in r["modules"]
    assert r["unknown"]


def test_runtime_bound_to_dashboard_and_resources(tmp_path, capsys):
    root = directory(tmp_path / "home", home())
    runtime = tmp_path / "panel.json"
    sample = {
        "dashboard": "wall-display",
        "prefix": "wall",
        "mounted": "climate",
        "variant": "climateTrends",
        "registered": ["climate"],
        "available": ["climate"],
        "modules": ["www/wall.js"],
        "other": "SECRET",
    }
    runtime.write_text(json.dumps(sample))
    r = cli(capsys, "--backup", root, "--runtime", runtime)
    assert r["runtime"]["mounted"] == "climate"
    for change in ({"prefix": "another"}, {"registered": ["climate", "unrelated"]}):
        runtime.write_text(json.dumps(dict(sample, **change)))
        cli(capsys, "--backup", root, "--runtime", runtime, fail=True)


def test_release_cache_stamps_and_real_edits(tmp_path, capsys):
    from domosenso_cli.inspection_js import matches_release

    raw = b'import words from "../en.json" with {type:"json"};\nimport "../view.js";'
    stamped = raw.replace(b'.json"', b'.json?v=abcdef12"').replace(b'.js"', b'.js?v=abcdef12"')
    assert matches_release(raw, stamped)
    assert not matches_release(raw, stamped + b"\nlocal();")
    assert not matches_release(raw, stamped.replace(b".js?v=abcdef12", b".js?v=abcdef13"))


def test_catalog_variant_only_available_when_file_present(tmp_path, capsys):
    files = home()
    key = "www/domosenso/ramka/4.0.0/cards/ng/pages/climate-trends.js"
    files[key] = "export function climateTrends(){}"
    files["www/wall.js"] = "import './domosenso/ramka/4.0.0/cards/ng/ramka-app.js';"
    files["www/unused.js"] = "registerPage('climate',climateTrends(true))"
    r = cli(capsys, "--backup", directory(tmp_path, files))
    assert r["features"]["climateTrends"] == "installed"
    assert key not in r["modules"]
    assert r["features"]["home_memory"] == "disabled"


def test_id_mapping_and_local_changes(tmp_path, capsys):
    files = home()
    files["www/wall.js"] += '\nimport("./optional.js");'
    files["www/optional.js"] = "registerPage('maybe', X)"
    r = cli(capsys, "--backup", directory(tmp_path, files))
    assert "maybe" not in r["pages"]
    assert "www/optional.js" in r["optional"]
    assert r["features"]["climateTrends"] == "declared"
    assert r["features"]["room_summary"] == "unknown"
    assert "www/wall.js" in r["modules"]


def test_changed_sensor_identity_and_missing_manifest_version(tmp_path, capsys):
    a = directory(tmp_path / "a", home())
    f = home()
    f[".storage/core.entity_registry"] = f[".storage/core.entity_registry"].replace(
        'unique_id": "SECRET', 'unique_id": "other'
    )
    f["custom_components/demo/manifest.json"] = "{}"
    b = directory(tmp_path / "b", f)
    r = cli(capsys, "--compare", a, b)
    assert "sensor.den" in r["changes"]["sources"]
    assert "demo" in r["changes"]["integrations"]


def test_untrusted_registration_in_string_is_not_evidence(tmp_path, capsys):
    files = home()
    files["www/wall.js"] = (
        'const sample=\x60\nregisterPage("notreal", PAGE);\n\x60;\nregisterPage("climate", custom);'
    )
    r = cli(capsys, "--backup", directory(tmp_path, files))
    assert set(r["pages"]) == {"climate"}


def test_real_comfort_slot_and_inventory(tmp_path, capsys):
    f = home()
    f["packages/inventory.yaml"] = yaml.safe_dump(
        {
            "template": [
                {
                    "sensor": [
                        {
                            "default_entity_id": "sensor.domosenso_components",
                            "attributes": {
                                "components": '{{ [{"id": "climate-air", "version":"1.0.0", "commit":"SECRET"}] }}'
                            },
                        }
                    ]
                }
            ]
        }
    )
    dash = yaml.safe_load(f["wall.yaml"])
    dash["views"][0]["cards"][0]["climate"] = {
        "rooms": [{"temperature": "sensor.den"}],
        "thresholds": {"comfort": {"sensor.old": {"temp_low": "input_number.low"}}},
    }
    f["wall.yaml"] = yaml.safe_dump(dash)
    base = directory(tmp_path / "a", f)
    r = cli(capsys, "--backup", base)
    assert r["inventory"] == {"climate-air": "1.0.0"}
    assert "sensor.old" in r["sources"]
    assert any("comfort" in s for s in r["unknown"])
    assert r["features"]["contact_bands"] == "unknown"
    assert main.main(["graph", "--backup", str(base), "--source", "sensor.old", "--json"]) == 0
    g = json.loads(capsys.readouterr().out)
    assert list(g["sources"]) == ["sensor.old"]
    assert g["sources"]["sensor.old"]["uses"][0]["path"].endswith("thresholds.comfort")


def test_unknown_dashboards_do_not_leak_or_impersonate_observation(tmp_path, capsys):
    files = home()
    files["configuration.yaml"] += "\n  mode: yaml\n"
    files["www/wall.js"] = "import './missing.js';"
    side = tmp_path / "runtime.json"
    side.write_text(
        json.dumps(
            {
                "dashboard": "wall-display",
                "prefix": "wall",
                "mounted": "climate",
                "variant": "standard",
                "registered": ["climate"],
                "available": [],
                "modules": ["www/wall.js"],
            }
        )
    )
    cli(capsys, "--backup", directory(tmp_path / "a", files), "--runtime", side, fail=True)


def test_changed_rule_and_backup_identity(tmp_path, capsys):
    files = home()
    files["configuration.yaml"] = (
        "homeassistant:\n  name: SECRET\n  time_zone: Europe/London\n"
        + files["configuration.yaml"].split("homeassistant:\n")[1]
    )
    files["packages/frame.yaml"] += "      radar: {timeout: 30}\n"
    old = directory(tmp_path / "a", files)
    r = cli(capsys, "--backup", old)
    assert r["installation"]["time_zone"] == "Europe/London"
    files["packages/frame.yaml"] = files["packages/frame.yaml"].replace("timeout: 30", "timeout: 60")
    new = directory(tmp_path / "b", files)
    assert "studio" in cli(capsys, "--compare", old, new)["changes"]["endpoints"]


def test_repeated_yaml_expansion_is_bounded(tmp_path, capsys):
    f = home()
    f["wall.yaml"] = "a: &a [1,2,3]\n" + "".join(
        f"{c}: &{c} [*{prev}, *{prev}, *{prev}, *{prev}]\n" for c, prev in zip("bcdefghijkl", "abcdefghijk")
    )
    cli(capsys, "--backup", directory(tmp_path, f), fail=True)


def test_unrelated_resource_cannot_confirm_mounted_page(tmp_path, capsys):
    files = home()
    files["configuration.yaml"] = files["configuration.yaml"].replace(
        "type: module}]", "type: module}, {url: /local/unrelated.js}]"
    )
    files["www/unrelated.js"] = "// no pages"
    side = tmp_path / "runtime.json"
    side.write_text(
        json.dumps(
            {
                "dashboard": "wall-display",
                "prefix": "wall",
                "mounted": "climate",
                "variant": "standard",
                "registered": ["climate"],
                "available": ["climate"],
                "modules": ["www/unrelated.js"],
            }
        )
    )
    cli(capsys, "--backup", directory(tmp_path / "a", files), "--runtime", side, fail=True)


def test_missing_package_directory_is_visible(tmp_path, capsys):
    files = home()
    del files["packages/frame.yaml"]
    r = cli(capsys, "--backup", directory(tmp_path, files))
    assert "empty or missing include directory" in r["unknown"]


def test_selected_factory_vs_unused_catalog_copy(tmp_path, capsys):
    f = home()
    asset = "domosenso/ramka/4.0.0/cards/ng/pages/climate-trends.js"
    f["www/" + asset] = f["www/trends.js"]
    a = directory(tmp_path / "a", f)
    f["www/wall.js"] = f["www/wall.js"].replace("./trends.js", "./" + asset)
    b = directory(tmp_path / "b", f)
    diff = cli(capsys, "--compare", a, b)["changes"]["pages"]["climate"]
    assert diff["before"][-1]["implementation"] == "www/trends.js"
    assert diff["after"][-1]["implementation"] == "www/" + asset
    assert diff["after"][-1]["origin"] == "versioned"


def test_rendered_source_slots_are_scoped(tmp_path, capsys):
    f = home()
    dash = yaml.safe_load(f["wall.yaml"])
    dash["views"][0]["cards"][0].update({
        "calendar": {"entities": ["calendar.work"]},
        "media": {"quality_sensor": "sensor.quality", "details": ["sensor.detail"], "player": "media_player.demo"},
        "status": {"items": [{"printer": {"remaining": "sensor.left"}}]},
        "label": {"entities": ["sensor.unrelated"], "remaining": "sensor.label"},
    })
    f["wall.yaml"] = yaml.safe_dump(dash)
    sources = cli(capsys, "--backup", directory(tmp_path, f))["sources"]
    assert {"calendar.work", "sensor.quality", "sensor.detail", "media_player.demo", "sensor.left"} <= sources.keys()
    assert not {"sensor.unrelated", "sensor.label"} & sources.keys()


def test_compare_prerelease_integration_versions(tmp_path, capsys):
    def copy(label, version):
        files = home()
        files["custom_components/demo/manifest.json"] = json.dumps({"version": version})
        return directory(tmp_path / label, files)

    before, after = "1.0.0-beta.1", "1.0.0-beta.2"
    diff = cli(capsys, "--compare", copy("a", before), copy("b", after))
    assert diff["changes"]["integrations"]["demo"] == {"before": before, "after": after}
