"""Read-only dependencies. All names here are fictional."""

import json
from datetime import UTC, datetime

import pytest
import yaml
from domosenso_cli import graph, main
from domosenso_cli.build import CACHE_DIR
from domosenso_cli.home import ComponentEntry, HomeConfig


def fixture(root, **inputs):
    home = HomeConfig(root, "https://example.invalid/repo", root, root, {}, {})
    lock = {}
    for cid, values in inputs.items():
        path = root / f"{cid}.yaml"
        path.write_text(yaml.safe_dump(values))
        home.components[cid] = ComponentEntry(cid, path)
        lock[cid] = {"version": "0.1.0", "commit": "a" * 40, "tag": f"{cid}/0.1.0", "files": {}}
        folder = root / CACHE_DIR / "components" / cid / "0.1.0"
        folder.mkdir(parents=True)
        folder.with_name("0.1.0.commit").write_text(lock[cid]["commit"])
        manifest = {"id": cid, "version": "0.1.0", "uses_home": "optional", "provides": {}, "consumes": []}
        if cid == "ramka":
            manifest.update(
                notices={"version": 1}, consumes=[{"component": "notices", "id": "sensor.domosenso_notices"}]
            )
        (folder / "component.yaml").write_text(yaml.safe_dump(manifest))
    (root / "domosenso.lock").write_text(yaml.safe_dump({"components": lock}))
    return home


def test_catalog_is_separate(capsys):
    assert main.main(["graph", "--catalog", "--json"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert set(data["components"]) == {p.parent.name for p in graph.ROOT.glob("components/*/component.yaml")}
    assert "ramka" in data["components"]["plants"]["consumers"]
    assert "weather" in data["components"]["climate-air"]["reads"]
    assert "temperature" in data["components"]["climate-air"]["quantities"]
    assert data["components"]["ble-reception"]["external"] == ["bermuda"]
    assert data["effects"]["opening"]["effects"][0]["quantity"] == "co2"


def test_pinned_sources_notices_and_loss(tmp_path):
    h = fixture(
        tmp_path,
        notices={},
        ramka={
            "air": [
                {"room": "studio", "station": "a", "pm2_5": "sensor.one", "co2": "sensor.carbon"},
                {"room": "studio", "station": "b", "pm2_5": "sensor.two"},
            ]
        },
    )
    result = graph.report(
        h,
        {
            "states": [
                {"entity_id": "sensor.one", "state": "unavailable"},
                {
                    "entity_id": "sensor.two",
                    "state": "2",
                    "attributes": {"unit_of_measurement": "µg/m³", "private": "do not log"},
                },
            ]
        },
    )
    assert "do not log" not in json.dumps(result)
    assert result["components"]["ramka"]["version"] == "0.1.0"
    assert result["components"]["ramka"]["reads"] == ["notices"]
    s = result["sources"]
    assert s["sensor.one"]["status"] == "unavailable"
    assert s["sensor.two"]["status"] == "observed"
    assert s["sensor.carbon"]["status"] == "not-observed"
    assert s["sensor.one"]["uses"][0]["station"] == "a"
    assert s["sensor.two"]["uses"][0]["station"] == "b"
    assert s["sensor.ramka_notices"]["uses"][0]["consumer"] == "notices"
    assert s["sensor.domosenso_notices"]["uses"][0]["consumer"] == "ramka"
    assert graph.report(h)["sources"]["sensor.one"]["status"] == "unchecked"


def test_missing_manifest_is_explicit_and_never_fetches(tmp_path):
    h = fixture(tmp_path, ramka={})
    next(tmp_path.rglob("component.yaml")).unlink()
    assert graph.report(h)["components"]["ramka"]["basis"] == "unresolved"


def test_panel_defaults_and_overrides(tmp_path):
    h = fixture(tmp_path, ramka={"air": [{"co2": "sensor.custom"}]})
    h.home_inputs = tmp_path / "home.yaml"
    h.home_inputs.write_text("rooms: [{id: studio, name: Studio, air: {co2: sensor.other}}]")
    sources = graph.report(h)["sources"]
    assert not any(u["consumer"] == "ramka" for u in sources["sensor.other"]["uses"])
    assert sources["sensor.custom"]["uses"][0]["consumer"] == "ramka"
    h.components["ramka"].inputs.write_text("{}")
    assert any(u["consumer"] == "ramka" for u in graph.report(h)["sources"]["sensor.other"]["uses"])


@pytest.mark.parametrize(
    "state,attrs,expected",
    [
        ("2", {"restored": True}, "restored"),
        ("no_data", {}, "no_data"),
        ("unknown", {}, "unknown"),
        ("2", {"unit_of_measurement": "W"}, "unit-mismatch"),
        ("NaN", {"unit_of_measurement": "°C"}, "invalid-number"),
        ("2", {"unit_of_measurement": "°C"}, "stale"),
    ],
)
def test_quality_and_area(tmp_path, state, attrs, expected):
    h = fixture(tmp_path, ramka={"climate": [{"temperature": "sensor.test", "room": "north"}]})
    result = graph.report(
        h,
        {
            "states": [
                {
                    "entity_id": "sensor.test",
                    "state": state,
                    "attributes": attrs,
                    "last_updated": "2020-01-01T00:00:00Z",
                }
            ],
            "devices": [{"id": "d", "area_id": "north"}],
            "entities": [{"entity_id": "sensor.test", "area_id": "south", "device_id": "d"}],
        },
        max_age=900,
        now=datetime(2026, 1, 1, tzinfo=UTC),
    )
    item = result["sources"]["sensor.test"]
    assert item["area"] == "south" and item["status"] == expected
    assert item["uses"][0]["area_check"] == "review"


def test_device_list_does_not_infer_work_or_duplicate_meter():
    home = {
        "devices": [
            {
                "id": x,
                "kind": "custom",
                "meter": {"energy": "sensor.common"},
                "rated": {"typical": True, "max": 1000},
            }
            for x in ["oven", "hob"]
        ]
    }
    links = graph.bindings({"appliances": {}}, home)
    assert len(links["sensor.common"]) == 2
    assert {u["device"] for u in links["sensor.common"]} == {"oven", "hob"}
    assert "1000" not in str(links)


def test_unknown_effect_quantity_rejected(tmp_path):
    import catalog_check

    p = tmp_path / "opening.yaml"
    p.write_text(
        "id: opening\nmatch: [{entity_domain: binary_sensor}]\nactivity: open\neffects: [{quantity: mystery, direction: conditional, scope: room}]"
    )
    assert any("unknown quantity" in error for error in catalog_check.check_kind(p, tmp_path))


def test_plants_and_equipment_follow_active_sources_only():
    links = graph.bindings(
        {
            "plants": {
                "plants": [
                    {
                        "active_source": "a",
                        "sources": {"a": {"moisture": "sensor.wet"}, "b": {"moisture": "sensor.old"}},
                    }
                ]
            },
            "ramka": {"calendar": "calendar.main", "radar": {"presence": "binary_sensor.here"}},
            "appliances": {"appliances": [{"id": "dryer", "power": {"entity": "sensor.socket", "above": 10}}]},
        },
        {},
    )
    assert set(links) == {"sensor.wet", "calendar.main", "binary_sensor.here", "sensor.socket"}


def test_notice_readers_and_producers_are_independent():
    links = graph.bindings(
        {"ramka": {}, "notices": {}},
        {},
        {"ramka": {"consumes": [{"component": "notices", "id": "sensor.domosenso_notices"}]}, "notices": {}},
    )
    assert set(links) == {"sensor.domosenso_notices"}


def test_filter_keeps_direct_impact_only(tmp_path, capsys):
    h = fixture(tmp_path, ramka={"air": [{"co2": "sensor.custom"}]})
    (tmp_path / "domosenso.yaml").write_text(
        yaml.safe_dump(
            {
                "catalog": h.catalog,
                "config_dir": "ha",
                "esphome_dir": "boards",
                "targets": {},
                "components": {"ramka": {"inputs": "ramka.yaml"}},
            }
        )
    )
    assert main.main(["--home", str(tmp_path), "graph", "--source", "sensor.custom", "--json"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert list(data["sources"]) == ["sensor.custom"]
    assert data["effects"] == {}


def test_devices_use_the_rendered_sensor_and_do_not_join_by_meter(tmp_path, monkeypatch):
    h = fixture(
        tmp_path,
        appliances={"appliances": [{"id": "oven", "kind": "oven", "readings": {"energy": "sensor.wrong"}}]},
    )
    shared = {
        "devices": [
            {
                "id": k,
                "kind": "oven",
                "meter": {"energy": "sensor.circuit"},
                "rated": {"typical": True, "max": 1000},
            }
            for k in ("oven", "spare")
        ]
    }
    monkeypatch.setattr(graph, "load_home_inputs", lambda home: shared)
    d = graph.report(h, {"states": [{"entity_id": "sensor.appliances_spare", "state": "no_data"}]})
    assert d["devices"]["spare"]["status"] == "no_data"
    assert d["devices"]["oven"]["conflict"] == ["energy"]
    assert d["devices"]["spare"]["rating"] == "typical"
    assert d["sources"]["sensor.circuit"]["shared_meter"] is True
    assert "1000" not in json.dumps(d)


def test_empty_home_offline(tmp_path, capsys):
    (tmp_path / "domosenso.yaml").write_text(
        yaml.safe_dump(
            {
                "catalog": "not-installed",
                "config_dir": "ha",
                "esphome_dir": "boards",
                "targets": {},
                "components": {},
            }
        )
    )
    assert main.main(["--home", str(tmp_path), "graph", "--json"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert data["components"] == data["sources"] == data["devices"] == {}
    assert set(tmp_path.iterdir()) == {tmp_path / "domosenso.yaml"}


def test_read_only_target(tmp_path, monkeypatch, capsys):
    h = fixture(tmp_path, ramka={"air": [{"co2": "sensor.custom"}]})
    (tmp_path / "domosenso.yaml").write_text(
        yaml.safe_dump(
            {
                "catalog": h.catalog,
                "config_dir": "ha",
                "esphome_dir": "boards",
                "targets": {},
                "components": {"ramka": {"inputs": "ramka.yaml"}},
            }
        )
    )

    class Reader:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            pass

        async def call(self, cmd):
            if cmd == "get_states":
                return [
                    {"entity_id": "sensor.custom", "state": "420", "attributes": {"unit_of_measurement": "ppm"}}
                ]
            assert cmd in ("config/entity_registry/list", "config/device_registry/list")
            raise graph.DomosensoError("unauthorized")

    monkeypatch.setattr(graph, "pick_target", lambda *args: None)
    monkeypatch.setattr(graph.HA, "for_target", lambda target: Reader())
    assert main.main(["--home", str(tmp_path), "graph", "test", "--json"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert data["registry_denied"] == ["entities", "devices"]
    assert data["sources"]["sensor.custom"]["status"] == "observed"


def test_demo_paths_and_shared_meter(tmp_path):
    root = graph.ROOT / "examples/demo-home"
    inputs = {
        p.stem: yaml.safe_load(p.read_text()) or {}
        for p in (root / "inputs").glob("*.yaml")
        if (graph.ROOT / "components" / p.stem / "component.yaml").exists()
    }
    manifests = {k: graph.load_manifest(graph.ROOT / "components" / k) for k in inputs}
    links = graph.bindings(inputs, yaml.safe_load((root / "home.inputs.yaml").read_text()), manifests)
    assert {"energy", "energy-meter", "installation-diagram"} <= {
        use["consumer"] for use in links["sensor.inverter_grid_power"]
    }


def test_weather_template_and_met_are_different_layers(tmp_path):
    h = fixture(
        tmp_path,
        ramka={"outside": {"temperature": "sensor.outside_temperature"}},
        **{"climate-air": {"outside_weather": "weather.example"}},
    )
    d = graph.report(h)
    assert d["sources"]["sensor.outside_temperature"]["owner"] == "climate-air"
    assert d["sources"]["weather.example"]["derived"] == ["sensor.outside_temperature"]


def test_catalog_preserves_optional_dependencies(capsys):
    main.main(["graph", "--catalog", "--json"])
    data = json.loads(capsys.readouterr().out)
    assert data["components"]["floorplan"]["contracts"] == [
        {"component": "ble-reception", "id": "sensor.floorplan_ble_reception", "optional": True}
    ]


@pytest.mark.parametrize("options", [[], ["--json"]])
@pytest.mark.parametrize("bad_target", [False, True])
def test_graph_failure_keeps_private_values_out(tmp_path, capsys, options, bad_target):
    declaration = {"id": "test", "catalog": "../catalog", "config_dir": "ha", "esphome_dir": "esp",
                   "targets": "SECRET" if bad_target else {}, "components": {"ramka": {"inputs": "panel.yaml"}}}
    (tmp_path / "domosenso.yaml").write_text(yaml.safe_dump(declaration))
    (tmp_path / "panel.yaml").write_text("token: [SECRET")
    assert main.main(["--home", str(tmp_path), "graph", *options]) == 1
    output = capsys.readouterr()
    assert "SECRET" not in output.out + output.err
    assert "graph" in output.out


@pytest.mark.parametrize("marker", [None, "b" * 40])
def test_wrong_cache_marker_is_not_a_pinned_contract(tmp_path, marker):
    h = fixture(tmp_path, ramka={})
    path = tmp_path / CACHE_DIR / "components/ramka/0.1.0.commit"
    if marker:
        path.write_text(marker)
    else:
        path.unlink(missing_ok=True)
    assert graph.report(h)["components"]["ramka"]["basis"] == "unresolved"


def test_inherited_devices_and_explicit_area(tmp_path):
    h = fixture(tmp_path, ramka={"covers": [], "status": {"locks": []}})
    h.home_inputs = tmp_path / "home.yaml"
    h.home_inputs.write_text("""rooms:
  - id: study
    area: office
    name: Study
    lights: light.desk
    contacts: [binary_sensor.window]
    covers: [cover.blind]
    locks: [lock.door]
""")
    registry = {"entities": [{"entity_id": "light.desk", "area_id": "office"}]}
    uses = graph.report(h, registry)["sources"]
    inherited = {eid: u for eid, row in uses.items() for u in row["uses"] if u["consumer"] == "ramka"}
    assert set(inherited) == {"light.desk", "binary_sensor.window"}
    assert inherited["light.desk"]["area_check"] == "match"
