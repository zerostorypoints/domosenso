"""Ramka NG, the `ng` input: off means today's Ramka byte for byte; invalid screens are refused."""
import copy
from pathlib import Path

import pytest
import yaml

import catalog_check as cc
import domosenso_render as dr

REPO = Path(__file__).resolve().parent.parent
COMP = REPO / "components" / "ramka"
GOLDEN = REPO / "tests" / "fixtures" / "ramka_golden"
DEMO = REPO / "examples" / "demo-home" / "inputs" / "ramka.yaml"


def demo_inputs() -> dict:
    return yaml.safe_load(DEMO.read_text(encoding="utf-8"))


def render_files(tmp_path, inputs) -> dict[str, bytes]:
    out = tmp_path / "out"
    dr.render_component(COMP, inputs, out)
    return {p.name: p.read_bytes() for p in sorted(out.iterdir())}


def golden() -> dict[str, bytes]:
    return {p.name: p.read_bytes() for p in sorted(GOLDEN.iterdir())}


@pytest.mark.parametrize("ng", [None, {"enabled": False}, {"enabled": False, "screens": [{"id": "wall", "placement": "far"}]}])
def test_without_ng_render_is_unchanged(tmp_path, ng):
    inputs = demo_inputs()
    inputs.pop("ng", None)
    if ng is not None:
        inputs["ng"] = ng
    files = render_files(tmp_path, inputs)
    assert files == golden()
    assert not [n for n in files if n.startswith(("ramka-ng.", "ramka-start."))]


def screens(*items):
    return {"enabled": True, "screens": list(items)}


def wall(**kw):
    return {"id": "wall", "placement": "far", **kw}


def test_valid_ng_has_no_errors():
    assert cc.check_ramka_ng({"ng": screens(wall(tablet=True), {"id": "ipad", "placement": "hand", "stand": "sensor.ipad_battery_state"})}) == []
    assert cc.check_ramka_ng({}) == []


@pytest.mark.parametrize("ng, text", [
    (screens(wall(), wall()), "duplicate"),
    (screens(wall(placement="wall")), "placement"),
    (screens(wall(tablet=True), {"id": "b", "placement": "near", "tablet": True}), "tablet"),
    (screens(wall(id="Living Room")), "slug"),
    (screens(wall(stand="not an entity")), "stand"),
    (screens(wall(room="nowhere")), "room"),
])
def test_ng_screens_validated(ng, text):
    errors = cc.check_ramka_ng({"ng": ng}, rooms=["living_room"])
    assert errors and any(text in e for e in errors), errors


def test_demo_ng_is_valid():
    inputs = demo_inputs()
    assert inputs["ng"]["enabled"] is True
    assert cc.check_ramka_ng(inputs) == []


def test_ng_jinja_fills_defaults(tmp_path):
    comp = tmp_path / "c"
    (comp / "templates").mkdir(parents=True)
    (comp / "templates" / "_ng.jinja").write_text((COMP / "templates" / "_ng.jinja").read_text())
    (comp / "templates" / "x.yaml.j2").write_text(
        "[%- from '_ng.jinja' import ng_screens, ng_tablet with context -%]\n"
        "[[ ng_screens | map(attribute='label') | join(',') ]] [[ ng_tablet.id | default('none') ]] "
        "[[ ng_screens | rejectattr('tablet') | map(attribute='id') | join(',') ]]\n")
    inputs = {"ng": screens(wall(id="living_wall", tablet=True), {"id": "ipad", "placement": "hand"})}
    dr.render_component(comp, inputs, tmp_path / "o")
    assert (tmp_path / "o" / "x.yaml").read_text().strip() == "Living Wall,Ipad living_wall ipad"
    dr.render_component(comp, {"ng": {"enabled": False, "screens": [wall()]}}, tmp_path / "o2")
    assert (tmp_path / "o2" / "x.yaml").read_text().strip() == "none"


def ng_package(tmp_path, inputs) -> dict:
    out = tmp_path / "out"
    dr.render_component(COMP, inputs, out)
    return yaml.safe_load((out / "package.yaml").read_text(encoding="utf-8"))


def test_ng_helpers_per_screen(tmp_path):
    pkg = ng_package(tmp_path, demo_inputs())
    p = demo_inputs()["prefix"]
    ent = lambda dom, key: pkg[dom].get(f"{p}_ng_{key}")
    for s, tablet in (("wall", True), ("ipad", False)):
        for key, opts in (("ui", ["ambient", "dashboard"]), ("placement", ["far", "near", "hand"]),
                          ("back", ["30", "60", "300", "stand"]), ("approach", ["home", "controls", "stay"]),
                          ("theme", ["dark", "light"]), ("font", ["geist", "system", "own"])):
            assert ent("input_select", f"{s}_{key}")["options"] == opts, (s, key)
        assert (ent("input_select", f"{s}_frontend") is not None) is tablet
        if tablet:
            assert ent("input_select", f"{s}_frontend")["options"] == ["classic", "ng"]
        assert ent("input_text", f"{s}_page")["max"] == 64
        assert ent("input_text", f"{s}_rotation")["max"] == 255
        assert ent("input_text", f"{s}_hidden")["max"] == 255
        assert ent("input_text", f"{s}_devices") is None
        assert ent("input_boolean", f"{s}_rotate") is not None
        assert ent("timer", f"{s}_back") is not None
    assert f"{p}_ng_seeded" in pkg["input_boolean"]
    # no first value is declared: the seed gives them
    for dom in ("input_select", "input_text", "input_boolean"):
        assert not [k for k, v in pkg[dom].items() if "_ng_" in k and "initial" in v]
    seed = next(a for a in pkg["automation"] if a["id"] == f"{p}_ng_seed")
    assert seed["conditions"][0]["entity_id"] == f"input_boolean.{p}_ng_seeded"
    values = {(a["target"]["entity_id"], a.get("data", {}).get("option", a.get("data", {}).get("value")))
              for a in seed["actions"] if "target" in a}
    assert (f"input_select.{p}_ng_ipad_back", "stand") in values
    assert (f"input_select.{p}_ng_wall_back", "60") in values
    assert (f"input_select.{p}_ng_ipad_placement", "hand") in values
    assert (f"input_text.{p}_ng_wall_rotation", "overview,climate,air,photos") in values
    # hidden: the inputs' devices left out of this screen's Controls; empty = every device
    assert (f"input_text.{p}_ng_wall_hidden", "") in values and (f"input_text.{p}_ng_ipad_hidden", "") in values


def test_without_ng_no_helpers(tmp_path):
    inputs = demo_inputs()
    inputs.pop("ng")
    text = (lambda: (dr.render_component(COMP, inputs, tmp_path / "o"), (tmp_path / "o" / "package.yaml").read_text())[1])()
    assert "_ng_" not in text


@pytest.mark.parametrize("ng, text", [
    (screens(wall(), wall()), "duplicate"),
    (screens(wall(placement="wall")), "placement"),
    (screens(wall(tablet=True), {"id": "b", "placement": "near", "tablet": True}), "tablet"),
    (screens(wall(id="Living Room")), "slug"),
    (screens(wall(stand="not an entity")), "stand"),
])
def test_invalid_ng_fails_render(tmp_path, ng, text):
    inputs = demo_inputs()
    inputs["ng"] = ng
    with pytest.raises(Exception) as exc:
        dr.render_component(COMP, inputs, tmp_path / "o")
    assert text in str(exc.value)


def test_ng_helpers_are_in_the_contract():
    manifest = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    ids = [e["id"] for e in manifest["provides"]["entities"]]
    assert any("ng_seeded" in i for i in ids)
    assert any("ng_<s>_ui" in i or "_ng_<screen>" in i or "ng_{" in i for i in ids)


# ---- Task 4: the `_frontend` condition and the NG automations ----------------------------------

def _mode_targets(node, p) -> set:
    """The options a sequence selects on input_select.<p>_mode, however deep."""
    found = set()
    if isinstance(node, dict):
        if node.get("action") == "input_select.select_option" and \
                (node.get("target") or {}).get("entity_id") == f"input_select.{p}_mode":
            found.add(str((node.get("data") or {}).get("option")))
        for v in node.values():
            found |= _mode_targets(v, p)
    elif isinstance(node, list):
        for v in node:
            found |= _mode_targets(v, p)
    return found


def _first_condition(pkg, kind, key):
    if kind == "automation":
        a = next(a for a in pkg["automation"] if a["id"] == key)
        return (a.get("conditions") or [None])[0]
    return pkg["script"][key]["sequence"][0]


def test_classic_mode_movers_carry_frontend_condition(tmp_path):
    p = demo_inputs()["prefix"]
    pkg = ng_package(tmp_path, demo_inputs())
    want = {"condition": "template", "value_template": f"{{{{ not is_state('input_select.{p}_ng_wall_frontend', 'ng') }}}}"}
    movers = [("script", k) for k, s in pkg["script"].items() if _mode_targets(s, p) & {"controls", "calendar"}]
    movers += [("automation", a["id"]) for a in pkg["automation"] if _mode_targets(a.get("actions"), p) & {"controls", "calendar"}]
    assert ("script", f"{p}_show_controls") in movers and ("script", f"{p}_show_calendar") in movers
    named = [("script", f"{p}_{k}") for k in ("ambient_loop", "view_step", "paused_views", "music_turn", "pause")]
    named += [("automation", f"{p}_ambient_watchdog")]
    for kind, key in movers + named:
        assert _first_condition(pkg, kind, key) == want, (kind, key)
    # off vs on stays the classic automations' under NG: presence, the off delay, wake, brightness
    for key in ("presence_on", "presence_off", "reconcile_after_start", "near", "auto_brightness", "controls_timeout"):
        assert _first_condition(pkg, "automation", f"{p}_{key}") != want, key
    for key in ("screen_on", "screen_off", "swipe_up", "swipe_down", "resume"):
        assert pkg["script"][f"{p}_{key}"]["sequence"][0] != want, key


def test_no_frontend_condition_without_a_tablet_screen(tmp_path):
    inputs = demo_inputs()
    inputs["ng"] = screens({"id": "ipad", "placement": "hand"})
    out = tmp_path / "o"
    dr.render_component(COMP, inputs, out)
    assert "_frontend" not in (out / "package.yaml").read_text(encoding="utf-8")


def test_ng_automations_exist_per_screen(tmp_path):
    p = demo_inputs()["prefix"]
    pkg = ng_package(tmp_path, demo_inputs())
    autos = {a["id"]: a for a in pkg["automation"]}
    text = lambda node: yaml.safe_dump(node)

    # approach: the tablet screen only (binary_sensor.<p>_near is its radar)
    appr = autos[f"{p}_ng_wall_approach"]
    assert appr["triggers"][0]["entity_id"] == f"binary_sensor.{p}_near" and appr["triggers"][0]["to"] == "on"
    conds = text(appr["conditions"])
    assert f"input_select.{p}_ng_wall_frontend" in conds and "ng" in conds
    # `stay` (and an unknown value) moves nothing: only home or controls pass
    assert f"input_select.{p}_ng_wall_approach" in conds and "home" in conds and "controls" in conds and "stay" not in conds
    acts = {a["target"]["entity_id"]: a.get("data") for a in appr["actions"] if "target" in a}
    assert acts[f"input_select.{p}_ng_wall_ui"] == {"option": "dashboard"}
    assert f"input_select.{p}_ng_wall_approach" in acts[f"input_text.{p}_ng_wall_page"]["value"]
    assert f"{p}_ng_ipad_approach" not in autos

    for s in ("wall", "ipad"):
        start = autos[f"{p}_ng_{s}_back_start"]
        ents = {t["entity_id"]: t for t in start["triggers"]}
        assert ents[f"input_select.{p}_ng_{s}_ui"]["to"] == "dashboard"
        assert f"input_text.{p}_ng_{s}_page" in ents
        assert "stand" in text(start["conditions"])
        timer = next(a for a in start["actions"] if a["action"] == "timer.start")
        assert timer["target"]["entity_id"] == f"timer.{p}_ng_{s}_back"
        assert f"input_select.{p}_ng_{s}_back" in timer["data"]["duration"]

        done = autos[f"{p}_ng_{s}_back_done"]
        assert done["triggers"][0]["event_type"] == "timer.finished"
        assert done["triggers"][0]["event_data"] == {"entity_id": f"timer.{p}_ng_{s}_back"}
        assert done["actions"][-1]["target"]["entity_id"] == f"input_select.{p}_ng_{s}_ui"
        assert done["actions"][-1]["data"] == {"option": "ambient"}

    stand = autos[f"{p}_ng_ipad_stand"]
    assert stand["triggers"][0]["entity_id"] == "sensor.ipad_battery_state"
    # the stand decides only while back-to-Ambient is `stand`
    assert {"condition": "state", "entity_id": f"input_select.{p}_ng_ipad_back", "state": "stand"} in stand["conditions"]
    body = text(stand["actions"])
    assert "Charging" in body and "Full" in body and f"input_select.{p}_ng_ipad_ui" in body
    assert "ambient" in body and "dashboard" in body
    assert f"{p}_ng_wall_stand" not in autos


def test_classic_package_is_unchanged_under_ng_but_for_the_condition(tmp_path):
    """With a tablet NG screen the package is today's plus the NG entries and the `_frontend` condition:
    taking those out gives the package rendered without `ng`, so `classic` behaves exactly as before."""
    from test_ramka_render import without_frontend_condition

    def strip_ng(pkg):
        for domain, entries in list(pkg.items()):
            if isinstance(entries, dict):
                pkg[domain] = {k: v for k, v in entries.items() if "_ng_" not in k}
        pkg["automation"] = [a for a in pkg["automation"] if "_ng_" not in a["id"]]
        return pkg

    def strip_contract(pkg):
        # The NG-only sensor, and the screen sensor's state and screens (the NG branches, tested below).
        blocks = []
        for block in pkg["template"]:
            sensors = [dict(x) for x in block.get("sensor", []) if not x["unique_id"].endswith("_attention")]
            for x in sensors:
                if x["unique_id"].endswith("_screen"):
                    x.pop("state")
                    x["attributes"] = {k: v for k, v in x["attributes"].items() if k != "screens"}
            if "sensor" in block and not sensors:
                continue
            blocks.append({**block, **({"sensor": sensors} if "sensor" in block else {})})
        pkg["template"] = blocks
        show = pkg["script"]["ramka_screen_show"]["sequence"]
        if "if" in show[0]:  # the NG branch
            pkg["script"]["ramka_screen_show"]["sequence"] = show[1:]
        return pkg

    with_ng = strip_ng(without_frontend_condition(ng_package(tmp_path / "a", demo_inputs())))
    inputs = demo_inputs()
    inputs.pop("ng")
    without = ng_package(tmp_path / "b", inputs)
    assert strip_contract(with_ng) == strip_contract(without)


def test_frontend_switch_stops_the_classic_scripts(tmp_path):
    p = demo_inputs()["prefix"]
    pkg = ng_package(tmp_path, demo_inputs())
    sw = next(a for a in pkg["automation"] if a["id"] == f"{p}_ng_frontend_switch")
    assert sw["triggers"] == [{"trigger": "state", "entity_id": f"input_select.{p}_ng_wall_frontend", "to": "ng"}]
    stopped = set()
    for a in sw["actions"]:
        if a.get("action") == "script.turn_off":
            e = a["target"]["entity_id"]
            stopped |= set(e if isinstance(e, list) else [e])
    assert stopped == {f"script.{p}_{k}" for k in ("ambient_loop", "music_turn", "paused_views")}
    manifest = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    assert "<prefix>_ng_frontend_switch" in manifest["provides"]["automations"]
    # no tablet screen: no switch
    inputs = demo_inputs()
    inputs["ng"] = screens({"id": "ipad", "placement": "hand"})
    assert not [a for a in ng_package(tmp_path / "x", inputs)["automation"] if a["id"] == f"{p}_ng_frontend_switch"]


def _template_sensor(pkg, unique_id):
    return next(x for b in pkg["template"] for x in b.get("sensor", []) if x["unique_id"] == unique_id)


def test_attention_sensor_sources(tmp_path):
    pkg = ng_package(tmp_path, demo_inputs())
    block = next(b for b in pkg["template"] if any(x["unique_id"].endswith("_attention") for x in b.get("sensor", [])))
    sensor = next(x for x in block["sensor"] if x["unique_id"].endswith("_attention"))
    text = yaml.safe_dump(block)
    # Sources: the CO2 high limit of the air policy, the weather warning, the charger alert's conditions.
    for source in ("_air_co2_high", "binary_sensor.weather_warning", "_charger_type", "_battery_level"):
        assert source in text, source
    # The attribute keys of SPEC-070.
    assert sensor["attributes"]["items"] == "{{ items }}"
    items = block["variables"]["active"] + block["variables"]["items"]
    for key in ("key", "icon", "label_key", "vars", "page", "sheet", "since"):
        assert key in items, key
    for key in ("ng.attention.", "air_", "'weather'", "'charger'", "'air'", "'warnings'", "'status'"):
        assert key in items, key
    # Without ng the sensor is not rendered.
    inputs = demo_inputs()
    inputs.pop("ng")
    assert "_attention" not in yaml.safe_dump(ng_package(tmp_path / "b", inputs))


def test_attention_sensor_is_in_the_contract():
    comp = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    assert any(e["id"] == "sensor.<prefix>_attention" and e["stability"] == "stable"
               for e in comp["provides"]["entities"])


def test_screen_contract_follows_ng(tmp_path):
    pkg = ng_package(tmp_path, demo_inputs())
    screen = _template_sensor(pkg, "ramka_screen")
    state, screens = screen["state"], screen["attributes"]["screens"]
    # The state is the shown screen's id under NG; the classic branch stays as it was.
    assert "_frontend', 'ng'" in state and "'overview'" in state and "_ng_" in state and "input_select.ramka_mode" in state
    assert "input_select.ramka_ambient" in state                         # classic branch kept
    assert "ng:" not in state
    for page in ("overview", "climate", "air", "photos"):
        assert f'"id": "{page}"' in screens
    assert '"icon"' in screens and '"label"' in screens
    # screen_show: a page id under NG sets _ui dashboard and _page.
    show = pkg["script"]["ramka_screen_show"]
    text = yaml.safe_dump(show["sequence"])
    assert "_frontend" in text and "input_text.set_value" in text and "dashboard" in text
    # Classic: neither branch without a tablet NG screen.
    inputs = demo_inputs()
    inputs.pop("ng")
    classic = ng_package(tmp_path / "b", inputs)
    cs = _template_sensor(classic, "ramka_screen")
    assert "_frontend" not in cs["state"] and "_frontend" not in yaml.safe_dump(classic["script"]["ramka_screen_show"])


def test_screen_state_under_ng_is_the_shown_screen(tmp_path):
    from test_ramka_render import ha
    state = _template_sensor(ng_package(tmp_path, demo_inputs()), "ramka_screen")["state"]
    base = {"input_select.ramka_ng_wall_frontend": "ng", "input_select.ramka_mode": "ambient",
            "input_select.ramka_ambient": "air"}
    assert ha(state, {**base, "input_select.ramka_ng_wall_ui": "ambient"}) == "overview"
    assert ha(state, {**base, "input_select.ramka_ng_wall_ui": "dashboard",
                      "input_text.ramka_ng_wall_page": "climate"}) == "climate"
    assert ha(state, {**base, "input_select.ramka_ng_wall_ui": "dashboard", "input_text.ramka_ng_wall_page": ""}) == "overview"
    assert ha(state, {**base, "input_select.ramka_mode": "off"}) == "off"
    # Classic: today's state.
    assert ha(state, {**base, "input_select.ramka_ng_wall_frontend": "classic"}) == "air"
