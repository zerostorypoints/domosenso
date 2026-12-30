"""Ramka NG, the `ng` input: off means today's Ramka byte for byte; invalid screens are refused."""
import copy
import difflib
import json
import re
from pathlib import Path

import pytest
from domosenso_render import RenderError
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
    (screens(wall(appliance_areas="kitchen")), "appliance_areas"),
    (screens(wall(appliance_areas=["The Kitchen"])), "appliance_areas"),
    (screens(wall(appliance_areas=[True])), "appliance_areas"),
    (screens(wall(appliance_control="false")), "appliance_control"),
    (screens(wall(appliance_control=0)), "appliance_control"),
    (screens(wall(appliance_control=None)), "appliance_control"),
    (screens(wall(appliances_control=False)), "ng.screens.0.appliances_control: not a key of a screen (id, label, "),
    (screens(wall(appliances_control=None)), "ng.screens.0.appliances_control: not a key of a screen"),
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
                          ("back", ["30", "60", "300", "stand", "off"]), ("approach", ["home", "controls", "stay"]),
                          ("theme", ["dark", "light"]), ("font", ["geist", "system", "own"]),
                          ("look", ["sharp", "editorial", "warm"])):
            assert ent("input_select", f"{s}_{key}")["options"] == opts, (s, key)
        for key, choices in (("photo_mode", ["separate", "interleaved"]), ("photo_exif", ["off","on"]),
                             ("photo_title", ["on", "off"]), ("photo_date", ["on", "off"]),
                             ("photo_ink", ["light", "auto", "dark"]), ("photo_vignette", ["standard", "subtle", "off"]),
                             ("photo_shadow", ["standard","subtle","off"]), ("event_preview", ["follow_rotation", "show", "hide"]),
                             ("music_mode", ["home", "takeover", "rotation", "off"]),
                             ("appliances_mode", ["list", "active", "takeover"]), ("appliances_motion", ["full", "calm", "still"])):
            helper = ent("input_select", f"{s}_{key}")
            assert helper["options"] == choices and "initial" not in helper
        assert (ent("input_select", f"{s}_frontend") is not None) is tablet
        if tablet:
            assert ent("input_select", f"{s}_frontend")["options"] == ["classic", "ng"]
        assert ent("input_text", f"{s}_page")["max"] == 64
        assert ent("input_text", f"{s}_rotation")["max"] == 255
        assert ent("input_text", f"{s}_hidden")["max"] == 255
        assert ent("input_text", f"{s}_overview_hidden")["max"] == 255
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
    # approach: a person arriving gets Controls first, on every screen
    assert (f"input_select.{p}_ng_wall_approach", "controls") in values and (f"input_select.{p}_ng_ipad_approach", "controls") in values
    # hidden: the inputs' devices left out of this screen's Controls; empty = every device
    assert (f"input_text.{p}_ng_wall_hidden", "") in values and (f"input_text.{p}_ng_ipad_hidden", "") in values
    # overview_hidden: the parts left out of this screen's overview; empty = every part
    assert (f"input_text.{p}_ng_wall_overview_hidden", "") in values and (f"input_text.{p}_ng_ipad_overview_hidden", "") in values
    # look: the token set, sharp first on every screen
    assert (f"input_select.{p}_ng_wall_look", "sharp") in values and (f"input_select.{p}_ng_ipad_look", "sharp") in values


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
    # paused_views is left out: since 0.37.0 it only stops (deprecated), nothing to guard.
    named = [("script", f"{p}_{k}") for k in ("ambient_loop", "view_step", "music_turn", "pause")]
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
        assert f"not is_state('input_select.{p}_ng_{s}_back', 'off')" in done["conditions"][0]["value_template"], "a running time ends in nothing once it is off"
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
        # The NG-only sensor, the notices producer (built from the NG attention rules with ng, empty
        # without; tested below) and the screen sensor's state and screens (the NG branches).
        blocks = []
        for block in pkg["template"]:
            sensors = [dict(x) for x in block.get("sensor", [])
                       if not x["unique_id"].endswith("_attention") and x["unique_id"] != "ramka_notices"]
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


def test_frontend_switch_stops_the_classic_scripts_and_presses_reload(tmp_path):
    p = demo_inputs()["prefix"]
    pkg = ng_package(tmp_path, demo_inputs())
    sw = next(a for a in pkg["automation"] if a["id"] == f"{p}_ng_frontend_switch")
    # Every change in either direction, never from or to unknown/unavailable.
    assert sw["triggers"] == [{"trigger": "state", "entity_id": f"input_select.{p}_ng_wall_frontend",
                               "not_from": ["unknown", "unavailable"], "not_to": ["unknown", "unavailable"]}]
    stop, press = sw["actions"]
    # The classic loops stop only on the way to NG.
    assert stop["if"] == [{"condition": "state", "entity_id": f"input_select.{p}_ng_wall_frontend", "state": "ng"}]
    stopped = set()
    for a in stop["then"]:
        assert a["action"] == "script.turn_off"
        e = a["target"]["entity_id"]
        stopped |= set(e if isinstance(e, list) else [e])
    assert stopped == {f"script.{p}_{k}" for k in ("ambient_loop", "music_turn")}
    # Then the reload button: the tablet's page (classic corner-taps or ramka-app) goes to its start page.
    assert press == {"action": "input_button.press", "target": {"entity_id": f"input_button.{p}_reload"}}
    manifest = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    assert "<prefix>_ng_frontend_switch" in manifest["provides"]["automations"]
    # no tablet screen: no switch
    inputs = demo_inputs()
    inputs["ng"] = screens({"id": "ipad", "placement": "hand"})
    assert not [a for a in ng_package(tmp_path / "x", inputs)["automation"] if a["id"] == f"{p}_ng_frontend_switch"]


def _corner_taps(dash) -> list:
    found = []

    def walk(node):
        if isinstance(node, dict):
            if node.get("type") == "custom:corner-taps-card":
                found.append(node)
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)
    walk(dash)
    return found


def test_classic_reload_goes_to_the_tablet_start_page(tmp_path):
    files = render_all(tmp_path, demo_inputs())
    for lang in ("en", "de", "pl"):
        taps = [c for c in _corner_taps(files[f"dashboard.{lang}.yaml"]) if "reload" in c]
        assert taps and all(c["reload_path"] == f"/ramka-start-{lang}/wall" for c in taps), lang
    # Without a tablet screen (and without ng: the golden render) there is no reload_path.
    inputs = demo_inputs()
    inputs["ng"] = screens({"id": "ipad", "placement": "hand"})
    files = render_all(tmp_path / "b", inputs)
    assert not [c for c in _corner_taps(files["dashboard.en.yaml"]) if "reload_path" in c]


def test_ng_and_start_dashboards_carry_kiosk_mode(tmp_path):
    inputs = demo_inputs()
    files = render_all(tmp_path, inputs)
    for lang in ("en", "de", "pl"):
        want = files[f"dashboard.{lang}.yaml"]["kiosk_mode"]
        assert want == {"user_settings": [{"users": [inputs["kiosk_user"]], "kiosk": True}]}
        # NG and start: every user (iOS "Add to Home Screen" drops ?kiosk); ?disable_km is the way out.
        assert files[f"ramka-ng.{lang}.yaml"]["kiosk_mode"] == {"kiosk": True}
        assert files[f"ramka-start.{lang}.yaml"]["kiosk_mode"] == {"kiosk": True}
    inputs.pop("kiosk_user")
    files = render_all(tmp_path / "b", inputs)
    assert "kiosk_mode" not in files["dashboard.en.yaml"]
    assert files["ramka-ng.en.yaml"]["kiosk_mode"] == {"kiosk": True} == files["ramka-start.en.yaml"]["kiosk_mode"]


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
    # The attribute keys of SPEC-072.
    assert sensor["attributes"]["items"].endswith("{{ items }}") and sensor["state"].endswith("{{ items | count }}")
    items = sensor["state"] + sensor["attributes"]["items"]
    for key in ("key", "icon", "label_key", "vars", "page", "sheet", "since"):
        assert key in items, key
    for key in ("ng.attention.", "air_", "'weather'", "'charger'", "'air'", "'warnings'", "'status'"):
        assert key in items, key
    # Without ng the sensor is not rendered.
    inputs = demo_inputs()
    inputs.pop("ng")
    assert "_attention" not in yaml.safe_dump(ng_package(tmp_path / "b", inputs))


def _attention(pkg):
    block = next(b for b in pkg["template"] if any(x["unique_id"].endswith("_attention") for x in b.get("sensor", [])))
    return block, next(x for x in block["sensor"] if x["unique_id"].endswith("_attention"))


def run_attention(block, sensor, states, this, now):
    """One trigger of the attention sensor, rendered the way Home Assistant renders a trigger-based
    template entity: the block's `variables` with the trigger variables only (no `this`), then the
    entity's own templates with `this` (the entity's last state) and those variables. Returns
    (state, items, started) as the entity would store them."""
    import ast
    import datetime as _dt
    import jinja2

    def state(entity_id):
        return str(states.get(entity_id, "unavailable"))

    env = jinja2.Environment(undefined=jinja2.StrictUndefined)
    env.filters["combine"] = lambda a, *b: {**a, **{k: v for d in b for k, v in d.items()}}
    common = {"states": state, "is_state": lambda e, v: state(e) == v, "now": lambda: now,
              "state_attr": lambda e, a: None, "as_datetime": _dt.datetime.fromisoformat}
    variables = {k: env.from_string(v).render(**common).strip() for k, v in (block.get("variables") or {}).items()}
    entity = {**common, **variables, "this": this}
    out = env.from_string(sensor["state"]).render(**entity).strip()
    items = ast.literal_eval(env.from_string(sensor["attributes"]["items"]).render(**entity).strip())
    started = ast.literal_eval(env.from_string(sensor["attributes"]["started"]).render(**entity).strip())
    return out, items, started


def test_attention_keeps_since_across_triggers_and_the_charger_waits(tmp_path):
    import datetime as _dt
    from types import SimpleNamespace
    pkg = ng_package(tmp_path, demo_inputs())
    block, sensor = _attention(pkg)
    # `this` is not available in a trigger-based block's variables.
    assert "this" not in yaml.safe_dump(block.get("variables") or {})
    t0 = _dt.datetime(2026, 12, 7, 10, 0, tzinfo=_dt.timezone.utc)
    states = {"binary_sensor.weather_warning": "on", "sensor.dining_tablet_charger_type": "none",
              "sensor.dining_tablet_battery_level": "50"}
    # First trigger, a new entity: the weather shows, the charger waits for its 30 minutes.
    count, items, started = run_attention(block, sensor, states, SimpleNamespace(state="unknown", attributes={}), t0)
    assert count == "1" and [i["key"] for i in items] == ["weather"]
    assert started == {"weather": t0.isoformat(), "charger": t0.isoformat()}
    assert items[0]["since"] == t0.isoformat()
    # Ten minutes on: both keep the time they started; the charger still waits.
    this = SimpleNamespace(state=count, attributes={"items": items, "started": started})
    count, items, started = run_attention(block, sensor, states, this, t0 + _dt.timedelta(minutes=10))
    assert started == {"weather": t0.isoformat(), "charger": t0.isoformat()} and count == "1"
    # Thirty minutes after it started, the charger item appears, with its own start time.
    this = SimpleNamespace(state=count, attributes={"items": items, "started": started})
    count, items, started = run_attention(block, sensor, states, this, t0 + _dt.timedelta(minutes=30))
    assert count == "2" and [(i["key"], i["since"]) for i in items] == [("weather", t0.isoformat()), ("charger", t0.isoformat())]
    # The warning ends: its start is forgotten; a new one starts afresh.
    this = SimpleNamespace(state=count, attributes={"items": items, "started": started})
    t1 = t0 + _dt.timedelta(minutes=31)
    count, items, started = run_attention(block, sensor, {**states, "binary_sensor.weather_warning": "off"}, this, t1)
    assert started == {"charger": t0.isoformat()} and count == "1"
    this = SimpleNamespace(state=count, attributes={"items": items, "started": started})
    t2 = t1 + _dt.timedelta(minutes=1)
    count, items, started = run_attention(block, sensor, states, this, t2)
    assert started == {"charger": t0.isoformat(), "weather": t2.isoformat()}


def test_attention_without_an_air_policy_renders(tmp_path):
    inputs = demo_inputs()
    inputs.pop("air", None)
    block, sensor = _attention(ng_package(tmp_path, inputs))
    assert "_air_co2_high" not in yaml.safe_dump(block)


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
    # Every NG page this home's inputs give, in the rail's order (Task 9 of the pages plan).
    ids = re.findall(r'"id": "(\w+)"', screens.split("{% else %}")[0])
    assert ids == ["overview", "home", "controls", "climate", "air", "energy", "appliances", "music", "photos", "plants", "status", "calendar", "settings"]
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
                      "input_text.ramka_ng_wall_page": "settings"}) == "settings"
    assert ha(state, {**base, "input_select.ramka_ng_wall_ui": "dashboard",
                      "input_text.ramka_ng_wall_page": "climate"}) == "climate"
    # A Dashboard page that is no id of `screens`: it reads as the overview.
    assert ha(state, {**base, "input_select.ramka_ng_wall_ui": "dashboard",
                      "input_text.ramka_ng_wall_page": "nowhere"}) == "overview"
    assert ha(state, {**base, "input_select.ramka_ng_wall_ui": "dashboard",
                      "input_text.ramka_ng_wall_page": "settings/look"}) == "settings"
    assert ha(state, {**base, "input_select.ramka_ng_wall_ui": "dashboard", "input_text.ramka_ng_wall_page": ""}) == "overview"
    assert ha(state, {**base, "input_select.ramka_mode": "off"}) == "off"
    # Classic: today's state.
    assert ha(state, {**base, "input_select.ramka_ng_wall_frontend": "classic"}) == "air"


# ---- Task 6: the NG and start dashboards, the settings page, the reset script -----------------

HOME = REPO / "examples" / "demo-home" / "home.inputs.yaml"
HELPER_KEYS = {"ui", "page", "placement", "back", "approach", "rotate", "rotation", "hidden", "overview_hidden", "theme", "font", "look", "energy_details"}
APP_KEYS = {"type", "prefix", "lang", "screens", "screen", "helpers", "attention", "weather", "rooms", "air_limits", "photo",
            "media", "calendar", "reload", "classic_path", "start_path", "devices", "notices", "notice_send", "notices_respond", "notices_strings"}


def render_all(tmp_path, inputs, home=None) -> dict[str, object]:
    out = tmp_path / "out"
    kw = {"home": home} if home is not None else {}
    dr.render_component(COMP, inputs, out, **kw)
    return {p.name: yaml.safe_load(p.read_text(encoding="utf-8")) for p in sorted(out.iterdir()) if p.suffix == ".yaml"}


def package_entity_ids(pkg) -> set[str]:
    """Every entity id the package defines: the helper, script and timer keys, and each default_entity_id."""
    ids = set()
    for domain in ("input_select", "input_text", "input_boolean", "input_number", "input_button", "timer", "script"):
        ids |= {f"{domain}.{k}" for k in (pkg.get(domain) or {})}

    def walk(node):
        if isinstance(node, dict):
            if isinstance(node.get("default_entity_id"), str):
                ids.add(node["default_entity_id"])
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)
    walk(pkg.get("template"))
    return ids


def entity_ids_in(node) -> set[str]:
    if isinstance(node, dict):
        return set().union(*(entity_ids_in(v) for k, v in node.items() if k not in ("type", "classic_path", "lang", "prefix", "service")))
    if isinstance(node, list):
        return set().union(*(entity_ids_in(v) for v in node)) if node else set()
    if isinstance(node, str) and re.fullmatch(r"[a-z_]+\.[a-z0-9_]+", node):
        return {node}
    return set()


def test_ng_dashboard_views_and_config(tmp_path):
    inputs = demo_inputs()
    files = render_all(tmp_path, inputs)
    pkg, p = files["package.yaml"], inputs["prefix"]
    defined = package_entity_ids(pkg)
    inputs_text = yaml.safe_dump(inputs)
    for lang in ("en", "de", "pl"):
        dash = files[f"ramka-ng.{lang}.yaml"]
        assert [v["path"] for v in dash["views"]] == ["wall", "ipad"]
        for view, sid in zip(dash["views"], ["wall", "ipad"]):
            assert view["type"] == "panel" and len(view["cards"]) == 1
            card = view["cards"][0]
            assert APP_KEYS <= set(card) and set(card) - APP_KEYS <= PAGE_KEYS, set(card) ^ APP_KEYS
            assert card["type"] == "custom:ramka-app" and card["prefix"] == p and card["lang"] == lang
            assert card["screen"]["id"] == sid and set(card["screen"]) == {"id", "label", "placement", "room", "tablet", "stand"}
            want = HELPER_KEYS | {"photo_mode", "photo_exif", "photo_title", "photo_date", "photo_ink", "photo_vignette", "photo_shadow", "event_preview", "music_mode", "appliances_mode", "appliances_motion"} | ({"frontend"} if sid == "wall" else set())
            assert set(card["helpers"]) == want
            assert card["helpers"]["ui"] == f"input_select.{p}_ng_{sid}_ui"
            assert card["helpers"]["hidden"] == f"input_text.{p}_ng_{sid}_hidden"
            assert card["attention"] == f"sensor.{p}_attention"
            # the notices hub (SPEC-078): named whatever the home has; the card checks for it
            assert card["notice_send"] == "sensor.domosenso_notice_send"
            assert (card["notices"], card["notices_respond"], card["notices_strings"]) == (
                "sensor.domosenso_notices", "script.domosenso_notice_respond", "/local/domosenso/notices/<lang>.json")
            assert card["weather"] == inputs["weather"]
            assert card["reload"] == f"input_button.{p}_reload"
            assert card["classic_path"] == "/dashboard-ramka/ramka"
            assert card["start_path"] == f"/ramka-start-{lang}/{sid}"
            assert card["air_limits"] == {"raised": f"input_number.{p}_air_co2_raised", "high": f"input_number.{p}_air_co2_high"}
            assert card["photo"] == {"image": f"image.{p}_photo", "series": f"sensor.{p}_photo_series",
                                     "path": f"input_text.{p}_photo"}
            assert card["media"]["player"] == inputs["media_player"]
            assert card["calendar"] == {"entities": [inputs["calendar"]]}
            # rooms: the climate rooms in the inputs' order, then an air room without a climate room
            assert [r["id"] for r in card["rooms"]][:7] == [c["room"] for c in inputs["climate"]]
            assert all(set(r) == {"id", "name", "temperature", "humidity", "co2"} for r in card["rooms"])
            for e in entity_ids_in(card):
                assert e in defined or e in inputs_text or e in FOREIGN, e
        assert dash["views"][0]["cards"][0]["screen"]["tablet"] is True
        assert dash["views"][1]["cards"][0]["screen"]["stand"] == "sensor.ipad_battery_state"


def test_ng_dashboard_devices_are_the_inputs_lights_covers_and_player(tmp_path):
    inputs = demo_inputs()
    want = [d["entity"] for d in inputs["lights"]] + [d["entity"] for d in inputs["covers"]] + [inputs["media_player"]]
    for lang in ("en", "de", "pl"):
        for view in render_all(tmp_path / lang, inputs)[f"ramka-ng.{lang}.yaml"]["views"]:
            devices = view["cards"][0]["devices"]
            assert [d["entity"] for d in devices] == want
            assert all(set(d) == {"entity", "kind", "label"} and d["label"] for d in devices)
            assert [d["kind"] for d in devices] == ["light"] * len(inputs["lights"]) + ["cover"] * len(inputs["covers"]) + ["player"]
            assert devices[0]["label"] == inputs["lights"][0]["label"]
    # the speaker has a translated label; without lights, covers and a player the list is empty
    assert render_all(tmp_path / "de2", inputs)["ramka-ng.de.yaml"]["views"][0]["cards"][0]["devices"][-1]["label"] == "Lautsprecher"
    for key in ("lights", "covers", "media_player"):
        inputs.pop(key, None)
    assert render_all(tmp_path / "none", inputs)["ramka-ng.en.yaml"]["views"][0]["cards"][0]["devices"] == []


def test_ng_dashboard_optional_parts_are_null(tmp_path):
    inputs = demo_inputs()
    for key in ("photo_dir", "media_player", "air", "calendar", "music_visual", "mains"):
        inputs.pop(key, None)
    # A home whose air has no co2 has no CO2 limit helpers: air_limits null, not dangling ids.
    no_co2 = demo_inputs()
    no_co2["air"] = {"score": "sensor.dining_air_quality_score"}
    assert render_all(tmp_path / "s", no_co2)["ramka-ng.en.yaml"]["views"][0]["cards"][0]["air_limits"] is None
    card = render_all(tmp_path, inputs)["ramka-ng.en.yaml"]["views"][0]["cards"][0]
    assert not {"photo_mode", "photo_exif", "photo_title", "photo_date", "photo_ink", "photo_vignette", "photo_shadow", "event_preview"} & card["helpers"].keys()
    assert card["photo"] is None and card["air_limits"] is None
    # A home without a player or calendars: no media or calendar key (the pages are not registered).
    assert "media" not in card and "calendar" not in card
    assert all(r["co2"] is None for r in card["rooms"])


def test_ng_dashboard_rooms_join_climate_and_air(tmp_path):
    inputs = demo_inputs()
    inputs["air"] = [{"label": "Dining", "room": "dining", "co2": "sensor.dining_co2"},
                     {"label": "Loft", "co2": "sensor.loft_co2"}]
    rooms = render_all(tmp_path, inputs)["ramka-ng.en.yaml"]["views"][0]["cards"][0]["rooms"]
    by_id = {r["id"]: r for r in rooms}
    assert by_id["dining"]["co2"] == "sensor.dining_co2" and by_id["dining"]["temperature"] == "sensor.dining_air_temperature"
    assert by_id["loft"] == {"id": "loft", "name": "Loft", "temperature": None, "humidity": None, "co2": "sensor.loft_co2"}
    assert rooms[-1]["id"] == "loft"
    # An air room without a label still has a name: the home's for that room, else the translated Home.
    inputs["air"] = [{"co2": "sensor.x_co2"}]
    rooms = render_all(tmp_path / "b", inputs)["ramka-ng.de.yaml"]["views"][0]["cards"][0]["rooms"]
    assert rooms[-1]["id"] == "home" and rooms[-1]["name"] == json.loads((COMP / "translations" / "de.json").read_text(encoding="utf-8"))["ng"]["rail"]["home"]
    home = yaml.safe_load(HOME.read_text(encoding="utf-8"))
    inputs["air"] = [{"room": "bedroom", "co2": "sensor.x_co2"}]
    inputs["climate"] = [c for c in inputs["climate"] if c["room"] != "bedroom"]
    rooms = render_all(tmp_path / "c", inputs, home=home)["ramka-ng.en.yaml"]["views"][0]["cards"][0]["rooms"]
    want = next(r["name"] for r in home["rooms"] if r["id"] == "bedroom")
    assert rooms[-1]["id"] == "bedroom" and rooms[-1]["name"] == (want if isinstance(want, str) else want.get("en"))
    assert all(r["name"] for r in rooms)


def test_start_dashboard_targets(tmp_path):
    inputs = demo_inputs()
    p = inputs["prefix"]
    files = render_all(tmp_path, inputs)
    for lang in ("en", "de", "pl"):
        dash = files[f"ramka-start.{lang}.yaml"]
        assert [v["path"] for v in dash["views"]] == ["wall", "ipad"]
        cards = {v["path"]: v["cards"][0] for v in dash["views"]}
        assert all(v["type"] == "panel" for v in dash["views"])
        assert cards["wall"] == {"type": "custom:ramka-start-card", "frontend": f"input_select.{p}_ng_wall_frontend",
                                 "classic": "/dashboard-ramka/ramka", "ng": f"/ramka-ng-{lang}/wall"}
        assert cards["ipad"]["frontend"] is None and cards["ipad"]["ng"] == f"/ramka-ng-{lang}/ipad"
    inputs["dashboard_paths"] = {"de": "dashboard-ramka-de"}
    files = render_all(tmp_path / "b", inputs)
    assert files["ramka-start.de.yaml"]["views"][0]["cards"][0]["classic"] == "/dashboard-ramka-de/ramka"
    assert files["ramka-ng.de.yaml"]["views"][0]["cards"][0]["classic_path"] == "/dashboard-ramka-de/ramka"
    assert files["ramka-start.en.yaml"]["views"][0]["cards"][0]["classic"] == "/dashboard-ramka/ramka"


def test_settings_has_ng_view(tmp_path):
    inputs = demo_inputs()
    p = inputs["prefix"]
    settings = render_all(tmp_path, inputs)["ramka-settings.en.yaml"]
    view = next(v for v in settings["views"] if v["path"] == "ng")
    text = yaml.safe_dump(view)
    assert [v["path"] for v in settings["views"]][-1] == "about"
    for s in ("wall", "ipad"):
        for key in HELPER_KEYS:
            assert f"_ng_{s}_{key}" in text, (s, key)
        assert f"timer.{p}_ng_{s}_back" in text
    assert f"input_select.{p}_ng_wall_frontend" in text and f"{p}_ng_ipad_frontend" not in text
    buttons = []

    def walk(node):
        if isinstance(node, dict):
            if (node.get("tap_action") or {}).get("perform_action") == f"script.{p}_ng_reset":
                buttons.append(node["tap_action"])
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)
    walk(view)
    assert [b["data"] for b in buttons] == [{"screen": "wall"}, {"screen": "ipad"}]
    assert all(b.get("confirmation") for b in buttons)


def _sets(actions) -> set:
    return {(a["target"]["entity_id"], a["action"], str(a.get("data", {}).get("option", a.get("data", {}).get("value"))))
            for a in actions if "target" in a}


def test_ng_reset_script_sets_the_seed_values(tmp_path):
    inputs = demo_inputs()
    p = inputs["prefix"]
    pkg = ng_package(tmp_path, inputs)
    script = pkg["script"][f"{p}_ng_reset"]
    assert script["fields"]["screen"]["selector"]["select"]["options"] == ["wall", "ipad"]
    seed = _sets(next(a for a in pkg["automation"] if a["id"] == f"{p}_ng_seed")["actions"])
    choices = script["sequence"][0]["choose"]
    assert len(choices) == 2
    union = set()
    for choice, s in zip(choices, ("wall", "ipad")):
        assert choice["conditions"][0]["value_template"] == f"{{{{ screen == '{s}' }}}}"
        sets = _sets(choice["sequence"])
        assert sets and all(f"_ng_{s}_" in e for e, _, _ in sets)
        for field, default in [("photo_mode", "separate"), ("photo_exif", "off"), ("photo_title", "on"), ("photo_date", "on"), ("photo_ink", "light"), ("photo_vignette", "standard"), ("photo_shadow", "standard"), ("event_preview", "follow_rotation"), ("music_mode", "home"), ("appliances_mode", "list"), ("appliances_motion", "full")]:
            assert (f"input_select.{p}_ng_{s}_{field}", "input_select.select_option", default) in sets
        union |= sets
    # The reset leaves the frontend select alone: switching frontends is its own choice.
    assert not [x for x in union if x[0].endswith("_frontend")]
    assert union == {x for x in seed if not x[0].endswith(("_ng_seeded", "_frontend"))}
    manifest = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    assert any(e["id"] == "script.<prefix>_ng_reset" and e["stability"] == "stable" for e in manifest["provides"]["entities"])


def test_ng_room_is_checked_against_the_homes_rooms(tmp_path):
    home = yaml.safe_load(HOME.read_text(encoding="utf-8"))
    inputs = demo_inputs()
    files = render_all(tmp_path / "ok", inputs, home=home)
    assert files["ramka-ng.en.yaml"]["views"][0]["cards"][0]["screen"]["room"] == "living_room"
    inputs["ng"]["screens"][1]["room"] = "nowhere"
    with pytest.raises(Exception) as exc:
        render_all(tmp_path / "bad", inputs, home=home)
    assert "room" in str(exc.value) and "nowhere" in str(exc.value)


def test_ng_templates_render_nothing_without_ng(tmp_path):
    inputs = demo_inputs()
    inputs.pop("ng")
    files = render_all(tmp_path, inputs)
    assert not [n for n in files if n.startswith(("ramka-ng.", "ramka-start."))]
    assert "ng" not in [v["path"] for v in files["ramka-settings.en.yaml"]["views"]]


def test_attention_air_keys_unique_and_labels_escaped(tmp_path):
    import ast
    from test_ramka_render import ha
    inputs = demo_inputs()
    label = 'Kid\'s "den" {{ x }} {% y %} \\ Küche'
    inputs["air"] = [{"label": label, "co2": "sensor.a_co2"}, {"label": label, "co2": "sensor.b_co2"},
                     {"label": "Hall", "room": "hall", "co2": "sensor.c_co2"}]
    pkg = ng_package(tmp_path, inputs)
    block = next(b for b in pkg["template"] if any(x["unique_id"].endswith("_attention") for x in b.get("sensor", [])))
    from types import SimpleNamespace
    import datetime as _dt
    _, sensor = _attention(pkg)
    _, active, _ = run_attention(block, sensor, {
        "sensor.a_co2": "1500", "sensor.b_co2": "1600", "sensor.c_co2": "1700", "input_number.ramka_air_co2_high": "1200"},
        SimpleNamespace(state="0", attributes={}), _dt.datetime(2026, 12, 7, tzinfo=_dt.timezone.utc))
    keys = [a["key"] for a in active if a["key"].startswith("air_")]
    assert len(keys) == len(set(keys)) == 3, keys
    assert keys[2] == "air_hall"
    assert [a["vars"]["room"] for a in active[:2]] == [label, label]
    # The label's own variables: ng.attention.air reads {room} and {value}.
    assert [a["vars"]["value"] for a in active] == [1500, 1600, 1700]
    assert all(set(a["vars"]) == {"room", "value"} for a in active)


def _keys(node, prefix="") -> set[str]:
    if isinstance(node, dict):
        return set().union(*(_keys(v, f"{prefix}.{k}" if prefix else k) for k, v in node.items())) if node else set()
    return {prefix}


def test_every_ng_key_is_in_every_language():
    import json
    trees = {lang: json.loads((COMP / "translations" / f"{lang}.json").read_text(encoding="utf-8"))["ng"]
             for lang in ("en", "de", "pl")}
    keys = {lang: _keys(tree) for lang, tree in trees.items()}
    assert keys["en"], "no ng keys"
    for lang in ("de", "pl"):
        assert keys[lang] == keys["en"], (lang, sorted(keys[lang] ^ keys["en"]))


# ---- Task 1 of the pages plan: every page's sources in the ramka-app config ------------------------

PAGE_KEYS = {"wind_sensor", "lights", "lights_all_off", "covers", "actions", "timers", "power_meters", "mains", "climate", "air",
             "plants", "status", "energy", "energy_page", "installation_page", "devices_page", "appliances_page", "photos", "floorplan", "exit_left", "kiosk_user"}
# Entities other components own (audio-sensor's music aliases), which the music visual reads.
FOREIGN = {"sensor.music_spectrum", "sensor.music_spl_offset", "sensor.music_level",
           # the notices component's (SPEC-077); the card reads them only while the hub is there
           "sensor.domosenso_notices", "sensor.domosenso_notice_send", "script.domosenso_notice_respond"}


def _cards(node, kind):
    out = []

    def walk(n):
        if isinstance(n, dict):
            if n.get("type") == f"custom:{kind}":
                out.append(n)
            for v in n.values():
                walk(v)
        elif isinstance(n, list):
            for v in n:
                walk(v)
    walk(node)
    return out


def _without(card, *keys):
    return {k: v for k, v in card.items() if k not in keys}


def full_inputs() -> dict:
    """The demo inputs with every optional page source the demo leaves out."""
    inputs = demo_inputs()
    inputs.update({
        "timers": [{"entity": "timer.kitchen", "label": "Kitchen"}],
        "floorplan": True,
        "hifisync_music": True,
        "hifisync_listeners": "sensor.bar_listeners",
        "media_service_sensor": "sensor.speaker_service",
        "media_quality_sensor": "sensor.speaker_quality",
        "media_source_sensor": "sensor.speaker_source",
        "media_details": ["sensor.speaker_codec"],
        "media_label": "Speaker",
        "trend_events": ["sensor.trend_a"],
        "exit_left": "/lovelace/home",
    })
    inputs["status"]["dishwasher"] = {"entity": "sensor.dishwasher_state", "claimable": True, "cycles": "counter.dishes"}
    return inputs


def test_ng_config_carries_every_page_source(tmp_path):
    inputs = full_inputs()
    inputs["wind_sensor"] = "binary_sensor.wind"
    home = yaml.safe_load(HOME.read_text(encoding="utf-8"))
    for lang in ("en", "de", "pl"):
        files = render_all(tmp_path / lang, inputs, home=home)
        classic = files[f"dashboard.{lang}.yaml"]
        card = files[f"ramka-ng.{lang}.yaml"]["views"][0]["cards"][0]
        missing = (PAGE_KEYS - {"power_meters"}) - set(card)
        assert not missing, missing
        assert card["lights"] == [{"entity": d["entity"], "label": d["label"], "room": d["room"]} for d in inputs["lights"]]
        assert card["lights_all_off"] == inputs["lights_all_off"]
        assert card["wind_sensor"] == inputs["wind_sensor"]
        assert card["covers"] == [{"entity": d["entity"], "label": d["label"], "room": d["room"], "status_label": d["label"]}
                                  for d in inputs["covers"]]
        # actions: what the classic buttons perform, with HA's confirmation text where they ask
        buttons = {c["entity"]: c for c in walk_cards(classic, "button") if c.get("entity") in {a["entity"] for a in inputs["actions"]}}
        assert [a["entity"] for a in card["actions"]] == [a["entity"] for a in inputs["actions"]]
        for a in card["actions"]:
            b = buttons[a["entity"]]
            assert (a["label"], a["icon"], a["service"]) == (b["name"], b["icon"], b["tap_action"]["perform_action"])
            assert a.get("confirm") == b["tap_action"].get("confirmation", {}).get("text")
        assert card["actions"][1].get("confirm") is None and card["actions"][0]["confirm"]
        assert card["timers"] == _cards(classic, "timer-status-card")[0]["timers"]
        # media: the now-playing card's sources and visual, the transport's no-skip rule, HiFiSync
        np = _cards(classic, "now-playing-card")[0]
        media = card["media"]
        assert media["player"] == np["entity"] == inputs["media_player"]
        assert (media["quality_sensor"], media["source_sensor"], media["details"]) == (np["quality"], np["source"], np["details"])
        assert media["visual"] == "spectrum" and media["visual_options"] == np["visual"]
        assert media["label"] == "Speaker" and media["service_sensor"] == "sensor.speaker_service" and media["no_skip"] == "Spotify"
        taps = _cards(classic, "corner-taps-card")[0]["hifisync_music"]
        assert media["hifisync"] == {"enabled": True, "listeners": taps["listeners"]}
        assert card["mains"] == _without(_cards(classic, "mains-card")[0], "type", "hours", "lang", "mode_entity", "trend_events", "grid_options")
        # climate: the rooms card's rooms and thresholds, the pressure, outside
        rc = _cards(classic, "rooms-card")[0]
        climate = card["climate"]
        assert climate["rooms"] == rc["rooms"]
        assert climate["widgets"] == {"entity": rc["entity"], "slots": rc["slots"]}
        assert climate["thresholds"] == _without(rc, "type", "height", "columns", "entity", "slots", "rooms", "grid_options")
        assert climate["pressure"] == inputs["pressure"]
        assert climate["outside"] == inputs["outside"]
        # air: per room the air card's score and tiles; the policy its limits; the trend events
        ac = _cards(classic, "air-card")
        air = card["air"]
        assert [{k: r[k] for k in ("score", "tiles") if k in r} for r in air["rooms"]] == \
               [{k: c[k] for k in ("score", "tiles") if k in c} for c in ac]
        assert air["colors"] == ac[0]["colors"] and air["trend_events"] == inputs["trend_events"]
        for reading, limits in air["policy"].items():
            tile_levels = [lv for c in ac for t in c["tiles"] + ([c["score"]] if "score" in c else []) for lv in t["levels"]]
            assert all(lim in [lv[0] for lv in tile_levels] for lim in limits), reading
        assert set(air["policy"]) == {"score", "co2", "pm2_5", "voc", "nox"}
        # zone_title is the classic Ramka's ambient top zone (SPEC-083); NG has its own header.
        assert card["plants"] == _without(_cards(classic, "plants-card")[0], "type", "height", "grid_options", "zone_title")
        status = _cards(classic, "status-card")[0]
        assert card["status"] == _without(status, "type", "height", "grid_options", "mode_entity", "rotation_hold")
        names = [i.get("dishwasher") or i.get("printer") for i in card["status"]["items"]][:2]
        assert names == [inputs["status"]["dishwasher"], inputs["status"]["printer"]]
        assert card["energy"] == home["energy"]
        assert card["calendar"]["entities"] == _cards(classic, "agenda-card")[0]["entities"]
        p = inputs["prefix"]
        pf = _cards(classic, "photo-frame-card")[0]
        assert card["photos"] == {"image": pf["entity"], "series": f"sensor.{p}_photo_series", "path": pf["path_entity"],
                                  "albums": f"sensor.{p}_photo_albums", "count": f"input_number.{p}_photo_count",
                                  "seconds": f"input_number.{p}_photo_s", "repeat": f"input_number.{p}_photo_repeat", "index": pf["index"],
                                  "caption_levels": pf["caption_levels_entity"]}
        fp = _cards(classic, "floorplan-card")[0]
        assert card["floorplan"] == {"config": _without(fp, "grid_options"), "layers": fp["layers"]}
        exit_button = next(c for c in _cards(classic, "tap-button-card") if c.get("icon") == "mdi:exit-to-app")
        assert card["exit_left"] == exit_button["navigate"] == "/lovelace/home"
        assert card["kiosk_user"] == inputs["kiosk_user"]
        # existing keys keep their values
        assert card["photo"] == {"image": f"image.{p}_photo", "series": f"sensor.{p}_photo_series", "path": f"input_text.{p}_photo"}
        defined = package_entity_ids(files["package.yaml"])
        text = yaml.safe_dump(inputs) + yaml.safe_dump(home)
        for e in entity_ids_in(card):
            assert e in defined or e in text or e in FOREIGN, e


def walk_cards(node, kind):
    out = []

    def walk(n):
        if isinstance(n, dict):
            if n.get("type") == kind:
                out.append(n)
            for v in n.values():
                walk(v)
        elif isinstance(n, list):
            for v in n:
                walk(v)
    walk(node)
    return out


def test_ng_config_power_meters_instead_of_mains(tmp_path):
    inputs = full_inputs()
    inputs.pop("mains")
    inputs["power_meters"] = [{"power": "sensor.media_plug_power", "voltage": "sensor.media_plug_voltage", "label": "Media"},
                              {"power": "sensor.office_desk_power", "label": "Desk"}]
    files = render_all(tmp_path, inputs)
    card = files["ramka-ng.en.yaml"]["views"][0]["cards"][0]
    assert "mains" not in card
    assert card["power_meters"] == _cards(files["dashboard.en.yaml"], "power-card")[0]["meters"]


def test_ng_config_leaves_out_what_the_home_lacks(tmp_path):
    inputs = demo_inputs()
    for key in ("media_player", "covers", "plants", "calendar", "lights", "lights_all_off", "actions", "photo_dir",
                "climate", "outside", "air", "energy", "installation_diagram", "energy_devices", "appliances", "mains", "kiosk_user", "music_visual", "pressure"):
        inputs.pop(key, None)
    inputs["status"] = {}
    card = render_all(tmp_path, inputs)["ramka-ng.en.yaml"]["views"][0]["cards"][0]
    for key in PAGE_KEYS - {"exit_left"} | {"media", "calendar"}:
        assert key not in card, key
    assert card["exit_left"] == "/lovelace/0"
    # A player without its optional sensors: only what it has.
    inputs["media_player"] = "media_player.x"
    card = render_all(tmp_path / "m", inputs)["ramka-ng.en.yaml"]["views"][0]["cards"][0]
    assert card["media"] == {"player": "media_player.x", "label": "Player", "hifisync": {"enabled": False, "listeners": None}}


def test_ng_cards_list_every_screen_id(tmp_path):
    inputs = demo_inputs()
    inputs["ng"] = screens({"id": "wall", "placement": "far"}, {"id": "ipad", "placement": "hand"})
    files = render_all(tmp_path, inputs)
    cards = [v["cards"][0] for v in files["ramka-ng.en.yaml"]["views"]]
    assert [c["screen"]["id"] for c in cards] == ["wall", "ipad"]
    assert all(c["screens"] == ["wall", "ipad"] for c in cards)


# ---- Task 9 of the pages plan: backend parity ------------------------------------------------------

def test_ng_screens_follow_the_homes_inputs(tmp_path):
    from test_ramka_render import ha
    pkg = ng_package(tmp_path, full_inputs())
    screens = _template_sensor(pkg, "ramka_screen")["attributes"]["screens"]
    listed = json.loads(ha(screens, {"input_select.ramka_ng_wall_frontend": "ng"}))
    assert [x["id"] for x in listed] == ["overview", "home", "controls", "climate", "air", "energy", "appliances", "music", "photos", "plants",
                                         "status", "calendar", "settings"]
    assert all(x["label"] and x["icon"].startswith("mdi:") for x in listed)
    # A home without the sources: their pages are not listed (as the pages are not registered).
    inputs = demo_inputs()
    for key in ("media_player", "covers", "plants", "calendar", "lights", "lights_all_off", "actions", "photo_dir",
                "climate", "outside", "air", "energy", "installation_diagram", "energy_devices", "appliances", "mains", "music_visual", "pressure"):
        inputs.pop(key, None)
    inputs["status"] = {}
    inputs["status_page"] = False
    inputs["air_rooms"] = []
    inputs["climate"] = [{"label": "Hall", "temperature": "sensor.hall_temperature"}]
    pkg = ng_package(tmp_path / "b", inputs)
    screens = _template_sensor(pkg, "ramka_screen")["attributes"]["screens"]
    listed = json.loads(ha(screens, {"input_select.ramka_ng_wall_frontend": "ng"}))
    assert [x["id"] for x in listed] == ["overview", "home", "climate", "settings"]
    # Plants discovered by the plants component: listed (the page finds them at run time).
    inputs["plants"] = "discover"
    pkg = ng_package(tmp_path / "c", inputs)
    listed = json.loads(ha(_template_sensor(pkg, "ramka_screen")["attributes"]["screens"],
                           {"input_select.ramka_ng_wall_frontend": "ng"}))
    assert "plants" in [x["id"] for x in listed]
    # Status also with only the mains meter: the page's power tile.
    inputs["mains"] = {"power": "sensor.mains_power", "voltage": "sensor.mains_voltage"}
    pkg = ng_package(tmp_path / "d", inputs)
    listed = json.loads(ha(_template_sensor(pkg, "ramka_screen")["attributes"]["screens"],
                           {"input_select.ramka_ng_wall_frontend": "ng"}))
    assert "status" in [x["id"] for x in listed]


def test_screen_show_drives_every_ng_page(tmp_path):
    pkg = ng_package(tmp_path, demo_inputs())
    seq = pkg["script"]["ramka_screen_show"]["sequence"][0]
    assert seq["if"][0]["entity_id"] == "input_select.ramka_ng_wall_frontend"
    then = seq["then"]
    # An unknown page ends the script (explicit if + stop), so the classic path never runs for NG.
    assert "screens" in then[0]["if"][0]["value_template"] and "not in" in then[0]["if"][0]["value_template"]
    assert "stop" in then[0]["then"][0]
    assert then[1]["target"]["entity_id"] == "input_text.ramka_ng_wall_page" and then[1]["data"]["value"] == "{{ screen }}"
    assert then[2]["target"]["entity_id"] == "input_select.ramka_ng_wall_ui"
    assert "'ambient' if screen == 'overview' else 'dashboard'" in then[2]["data"]["option"]
    assert "stop" in then[3]


def attention_inputs() -> dict:
    inputs = full_inputs()
    inputs["status"]["contacts"] = [{"entity": "binary_sensor.balcony_door_contact", "label": "Balcony door", "open_limit": 20},
                                    {"entity": "binary_sensor.window", "label": "Window"}]
    inputs["status"]["dishwasher"] = {"entity": "sensor.dishwasher_state", "claimable": "binary_sensor.dishes_claimable",
                                      "cycles": "counter.dishes", "rinse_aid": "binary_sensor.dishwasher_rinse_aid",
                                      "power": "sensor.dishwasher_power"}
    return inputs


def run_attention_attrs(block, sensor, states, attrs, this, now):
    """run_attention with state_attr (the plants' readings) as well."""
    import ast
    import datetime as _dt
    import jinja2

    def state(entity_id):
        return str(states.get(entity_id, "unavailable"))

    env = jinja2.Environment(undefined=jinja2.StrictUndefined)
    env.filters["combine"] = lambda a, *b: {**a, **{k: v for d in b for k, v in d.items()}}
    common = {"states": state, "is_state": lambda e, v: state(e) == v, "now": lambda: now,
              "state_attr": lambda e, a: attrs.get(e, {}).get(a), "as_datetime": _dt.datetime.fromisoformat}
    variables = {k: env.from_string(v).render(**common).strip() for k, v in (block.get("variables") or {}).items()}
    entity = {**common, **variables, "this": this}
    count = env.from_string(sensor["state"]).render(**entity).strip()
    items = ast.literal_eval(env.from_string(sensor["attributes"]["items"]).render(**entity).strip())
    started = ast.literal_eval(env.from_string(sensor["attributes"]["started"]).render(**entity).strip())
    return count, items, started


def test_attention_plants_contacts_and_dishwasher(tmp_path):
    import datetime as _dt
    from types import SimpleNamespace
    block, sensor = _attention(ng_package(tmp_path, attention_inputs()))
    triggers = yaml.safe_dump(block["triggers"])
    for source in ("plant.monstera", "binary_sensor.balcony_door_contact", "binary_sensor.dishwasher_rinse_aid",
                   "sensor.dishwasher_state", "binary_sensor.dishes_claimable"):
        assert source in triggers, source
    assert "binary_sensor.window" not in triggers                       # no limit, no attention
    t0 = _dt.datetime(2026, 12, 7, 10, 0, tzinfo=_dt.timezone.utc)
    fresh = SimpleNamespace(state="unknown", attributes={})
    quiet = {"binary_sensor.weather_warning": "off", "sensor.dining_tablet_charger_type": "ac",
             "sensor.dining_tablet_battery_level": "80", "binary_sensor.window": "on"}
    # The monstera below its 15 % (the defaults), the ficus fine, the basil (min 15 too) dry but hydroculture.
    attrs = {"plant.monstera": {"moisture": "9", "friendly_name": "Monstera"}, "plant.ficus": {"moisture": "40"},
             "plant.basil": {"moisture": "3", "domosenso_medium": "hydroculture"}}
    count, items, _ = run_attention_attrs(block, sensor, quiet, attrs, fresh, t0)
    assert count == "1" and items[0]["key"] == "plant_monstera"
    assert items[0]["label_key"] == "ng.attention.plant" and items[0]["page"] == "plants"
    assert items[0]["vars"] == {"plant": "Monstera", "room": "Living room"}
    # The balcony door open: an item only after its 20 minutes; the dishwasher done with rinse aid low.
    states = {**quiet, "binary_sensor.balcony_door_contact": "on", "sensor.dishwasher_state": "program_ended",
              "binary_sensor.dishwasher_rinse_aid": "on"}
    count, items, started = run_attention_attrs(block, sensor, states, {}, fresh, t0)
    assert [i["key"] for i in items] == ["dishwasher"] and "contact_balcony_door_contact" in started
    assert items[0]["label_key"] == "ng.attention.dishwasher" and items[0]["page"] == "status"
    this = SimpleNamespace(state=count, attributes={"items": items, "started": started})
    count, items, started = run_attention_attrs(block, sensor, states, {}, this, t0 + _dt.timedelta(minutes=20))
    contact = next(i for i in items if i["key"] == "contact_balcony_door_contact")
    assert contact["vars"] == {"name": "Balcony door", "minutes": 20} and contact["since"] == t0.isoformat()
    # Running, or rinse aid fine: no dishwasher item.
    for change in ({"sensor.dishwasher_state": "in_use"}, {"binary_sensor.dishwasher_rinse_aid": "off"}):
        _, items, _ = run_attention_attrs(block, sensor, {**states, **change}, {}, fresh, t0)
        assert "dishwasher" not in [i["key"] for i in items], change
    # Finished by the claimable switch instead of the state.
    _, items, _ = run_attention_attrs(block, sensor, {**states, "sensor.dishwasher_state": "off",
                                                      "binary_sensor.dishes_claimable": "on"}, {}, fresh, t0)
    assert "dishwasher" in [i["key"] for i in items]


def test_attention_dishwasher_needs_a_rinse_aid_entity(tmp_path):
    inputs = attention_inputs()
    inputs["status"]["dishwasher"].pop("rinse_aid")
    block, _ = _attention(ng_package(tmp_path, inputs))
    assert "'dishwasher'" not in yaml.safe_dump(block)
    assert "dishwasher" not in yaml.safe_dump(block["triggers"])


def test_attention_discovered_plants(tmp_path):
    inputs = attention_inputs()
    inputs["plants"] = "discover"
    block, sensor = _attention(ng_package(tmp_path, inputs))
    assert "states.plant" in sensor["state"] and "domosenso_plant" in sensor["state"]


def test_ng_photo_step_script(tmp_path):
    pkg = ng_package(tmp_path, demo_inputs())
    script = pkg["script"]["ramka_ng_photo_step"]
    assert set(script["fields"]) == {"dir"}
    text = yaml.safe_dump(script["sequence"])
    # The classic step's work without the classic-only condition: the series index, then the photo.
    assert "_frontend" not in text and "input_select.ramka_mode" not in text
    assert "event: ramka_photo_series" in text and "script.ramka_photo_show" in text
    # Without photos or without ng: no script.
    inputs = demo_inputs()
    inputs.pop("photo_dir")
    assert "ramka_ng_photo_step" not in ng_package(tmp_path / "b", inputs)["script"]
    inputs = demo_inputs()
    inputs.pop("ng")
    assert "ramka_ng_photo_step" not in ng_package(tmp_path / "c", inputs)["script"]


def _step_target(script, photos, index, d):
    from test_ramka_render import ha
    seq = script["sequence"]
    to = next(a["variables"]["to"] for a in seq if "variables" in a and "to" in a["variables"])
    attrs = {"sensor.ramka_photo_series": {"photos": photos, "index": index}}
    return ha(to, attrs=attrs, photos=photos, index=index, dir=d)


def test_ng_photo_step_steps_the_series(tmp_path):
    script = ng_package(tmp_path, demo_inputs())["script"]["ramka_ng_photo_step"]
    photos = ["a", "b", "c"]
    # Forward: the next photo; past the last the index is the count, the series is over and
    # photo_show starts a new one (the next album, unseen photos), as the classic loop does.
    assert [_step_target(script, photos, i, 1) for i in (0, 1, 2)] == ["1", "2", "3"]
    # Backward: the previous photo, held at the first; never a wrap to the end.
    assert [_step_target(script, photos, i, -1) for i in (0, 1, 2)] == ["0", "0", "1"]
    then = next(a for a in script["sequence"] if isinstance(a, dict) and "if" in a)["then"]
    assert then[0]["event_data"]["index"] == "{{ to }}"
    assert "to" in then[1]["wait_template"] and "%" not in yaml.safe_dump(script["sequence"])
    assert script["sequence"][-1] == {"action": "script.ramka_photo_show"}


def _tick(pkg):
    return next((a for a in pkg["automation"] if a["id"] == "ramka_ng_photo_tick"), None)


class _Obj:
    def __init__(self, **kw):
        self.__dict__.update(kw)


def run_tick_condition(template, photo_s, shown_at, ran_at, now):
    """The tick's elapsed condition as Home Assistant renders it: `states.input_text.<p>_photo`
    with its last_changed, `this` (the automation) with last_triggered (None before the first run)."""
    import datetime as _dt
    import jinja2

    class States:
        def __call__(self, entity_id):
            return {"input_number.ramka_photo_s": str(photo_s)}.get(entity_id, "unavailable")

        input_text = _Obj(ramka_photo=_Obj(last_changed=shown_at))

    def as_timestamp(value, default=None):
        return value.timestamp() if isinstance(value, _dt.datetime) else default

    env = jinja2.Environment(undefined=jinja2.StrictUndefined)
    this = _Obj(attributes={"last_triggered": ran_at})
    return env.from_string(template).render(
        states=States(), now=lambda: now, as_timestamp=as_timestamp, this=this).strip()


def test_ng_photo_tick_advances_the_series_from_home_assistant(tmp_path):
    """Under NG the classic loop is off, so one automation in Home Assistant advances the photo every
    photo_s (not each screen's card: a wall and an iPad would each step the one series)."""
    import datetime as _dt
    pkg = ng_package(tmp_path, demo_inputs())
    tick = _tick(pkg)
    assert tick is not None and tick["mode"] == "single"
    assert tick["triggers"] == [{"trigger": "time_pattern", "seconds": "/5"}]
    # Only while the tablet opens NG (classic has its own loop) and the Ramka is not off.
    assert tick["conditions"][0] == {"condition": "state", "entity_id": "input_select.ramka_ng_wall_frontend", "state": "ng"}
    assert tick["conditions"][1] == {"condition": "template", "value_template": "{{ not is_state('input_select.ramka_mode', 'off') }}"}
    assert tick["actions"] == [{"action": "script.ramka_ng_photo_step", "data": {"dir": 1}}]

    elapsed = next(c["value_template"] for c in tick["conditions"] if "photo_s" in c.get("value_template", ""))
    now = _dt.datetime(2026, 12, 8, 12, 0, 0, tzinfo=_dt.timezone.utc)
    ago = lambda s: now - _dt.timedelta(seconds=s)
    # The photo has been on screen photo_s: the next one.
    assert run_tick_condition(elapsed, 10, ago(10), ago(60), now) == "True"
    # A swipe a moment ago (the photo changed): the wait starts again.
    assert run_tick_condition(elapsed, 10, ago(3), ago(60), now) == "False"
    # No photo changed (an empty series: the pick found nothing): one pick per photo_s, not every 5 s.
    assert run_tick_condition(elapsed, 10, ago(600), ago(4), now) == "False"
    assert run_tick_condition(elapsed, 30, ago(600), ago(31), now) == "True"
    # Never run yet.
    assert run_tick_condition(elapsed, 10, ago(600), None, now) == "True"


def test_ng_photo_tick_only_with_a_tablet_screen_and_photos(tmp_path):
    inputs = demo_inputs()
    inputs.pop("photo_dir")
    assert _tick(ng_package(tmp_path / "a", inputs)) is None
    inputs = demo_inputs()
    inputs["ng"] = screens({"id": "ipad", "placement": "hand"})
    assert _tick(ng_package(tmp_path / "b", inputs)) is None
    inputs = demo_inputs()
    inputs.pop("ng")
    assert _tick(ng_package(tmp_path / "c", inputs)) is None


def test_the_series_goes_on_behind_the_photos_shown_before_a_restart(tmp_path):
    """Home Assistant restores an older series, whose last photos came twice at every restart: it counts as over."""
    from test_ramka_render import ha
    pkg = ng_package(tmp_path, demo_inputs())
    [auto] = [a for a in pkg["automation"] if a["id"] == "ramka_ng_photo_after_restart"]
    assert auto["triggers"] == [{"trigger": "homeassistant", "event": "start"}]
    index = auto["actions"][1]["event_data"]["index"]
    at = lambda i, count: ha(index, attrs={"sensor.ramka_photo_series": {"photos": ["a"] * count, "index": i}})
    assert at(10, 20) == "20" and at(20, 20) == "20" and at(0, 0) == "0"  # over: the tick starts a new series


def test_ng_photo_tick_is_in_the_contract():
    comp = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    assert "<prefix>_ng_photo_tick" in comp["provides"]["automations"]


def test_photo_step_script_is_in_the_contract():
    comp = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    assert any(e["id"] == "script.<prefix>_ng_photo_step" for e in comp["provides"]["entities"])


def test_assistant_status_reads_the_ng_helpers_only_with_ng(tmp_path):
    files = render_all(tmp_path, demo_inputs())
    fields = files["assistant-bindings.yaml"]["subjects"][0]["fields"]
    assert fields["ng_ui"] == {"entity": "input_select.ramka_ng_wall_ui"}
    assert fields["ng_page"] == {"entity": "input_text.ramka_ng_wall_page"}
    assert fields["frontend"] == {"entity": "input_select.ramka_ng_wall_frontend"}
    # The capability declares them, each from an entity the component provides.
    caps = yaml.safe_load((COMP / "assistant.yaml").read_text(encoding="utf-8"))["capabilities"]
    status = next(c for c in caps if c["id"] == "ramka.status")
    sources = {f["role"]: f["source"]["id"] for f in status["optional_facts"]}
    assert sources["ng_ui"] == "input_select.<prefix>_ng_<s>_ui"
    assert sources["ng_page"] == "input_text.<prefix>_ng_<s>_page"
    assert sources["frontend"] == "input_select.<prefix>_ng_<s>_frontend"
    # No tablet screen: the first screen's ui and page, no frontend.
    inputs = demo_inputs()
    inputs["ng"] = screens({"id": "ipad", "placement": "hand"})
    fields = render_all(tmp_path / "b", inputs)["assistant-bindings.yaml"]["subjects"][0]["fields"]
    assert fields["ng_ui"] == {"entity": "input_select.ramka_ng_ipad_ui"} and "frontend" not in fields
    # Without ng: none of them (the golden render holds the rest).
    inputs = demo_inputs()
    inputs.pop("ng")
    fields = render_all(tmp_path / "c", inputs)["assistant-bindings.yaml"]["subjects"][0]["fields"]
    assert not {"ng_ui", "ng_page", "frontend"} & set(fields)


def test_preview_has_a_framed_view_per_ng_screen(tmp_path):
    home = yaml.safe_load(HOME.read_text(encoding="utf-8"))
    files = render_all(tmp_path, demo_inputs(), home=home)
    preview, ng = files["ramka-preview.en.yaml"], files["ramka-ng.en.yaml"]
    views = {v["path"]: v for v in preview["views"]}
    assert [p for p in views if p.startswith("ng-")] == ["ng-wall", "ng-ipad"]
    for path, size in (("ng-wall", (1100, 720)), ("ng-ipad", (1180, 820))):
        view = views[path]
        assert view["type"] == "panel"
        frame = view["cards"][0]
        assert frame["type"] == "custom:screen-frame-card" and (frame["width"], frame["height"]) == size
        assert frame["link"]["path"] == "/ramka-settings/ng"
        [section] = frame["sections"]
        [card] = section["cards"]
        assert section["column_span"] == 3 and card["type"] == "custom:ramka-app"
        assert card["grid_options"]["columns"] == "full" and card["grid_options"]["rows"] * 64 - 8 <= size[1] - 16
        # The screen's own card, less what would make the preview leave its page.
        screen_id = path[3:]
        live = next(v["cards"][0] for v in ng["views"] if v["path"] == screen_id)
        # `preview: true` makes the card keep helper writes local: it binds the real screen's helpers.
        assert "preview" not in live and card["preview"] is True
        assert _without(card, "grid_options", "preview") == _without(live, "reload", "start_path") | (
            {"helpers": _without(live["helpers"], "frontend")})
    # The classic views stay as they were.
    assert [v["path"] for v in preview["views"] if not v["path"].startswith("ng-")] == \
           ["climate", "air", "plants", "photos", "status", "calendar", "controls", "music"]


def test_preview_without_ng_is_unchanged(tmp_path):
    inputs = demo_inputs()
    inputs.pop("ng")
    files = render_files(tmp_path, inputs)
    assert files["ramka-preview.en.yaml"] == golden()["ramka-preview.en.yaml"]


# --- the producer of home notices (SPEC-078): the Ramka's own three kinds -------------------------

from datetime import timedelta as _td  # noqa: E402

from notices import load_notices, validate_notice  # noqa: E402
from test_notices_hub import NOW as HUB_NOW, entity as hub_entity, evaluate as run_template  # noqa: E402

NOTICES = "sensor.ramka_notices"
STAMP = HUB_NOW.isoformat()
BEFORE = REPO / "tests" / "fixtures" / "ramka-attention-before.yaml"
TABLET = {"sensor.dining_tablet_charger_type": ("ac", {}), "sensor.dining_tablet_battery_level": ("80", {})}


def _at(minutes):
    return (HUB_NOW + _td(minutes=minutes)).isoformat()


def _attention_cases():
    yield "demo", demo_inputs()
    yield "contacts_dishwasher", attention_inputs()
    inputs = attention_inputs()
    inputs["plants"] = "discover"
    yield "discovered_plants", inputs
    inputs = demo_inputs()
    inputs.pop("air", None)
    yield "without_air", inputs


def _producer(pkg):
    found = [(b, x) for b in pkg["template"] for x in b.get("sensor", []) if x.get("unique_id") == "ramka_notices"]
    assert len(found) == 1
    return found[0]


def _produce(pkg, states, this=None, stamp=STAMP, now=HUB_NOW):
    """One evaluation: (state, notices, started) as Home Assistant stores them."""
    _, sensor = _producer(pkg)
    values = dict(this=this if this is not None else hub_entity(), stamp=stamp)
    attrs = sensor["attributes"]
    return tuple(run_template(t, now, states, **values) for t in (sensor["state"], attrs["notices"], attrs["started"]))


def _after(previous):
    state, notices, started = previous
    return hub_entity(str(state), {"component": "ramka", "notices": notices, "started": started})


def _kinds():
    manifest = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    return load_notices(COMP, manifest, REPO)


def _valid(notices):
    kinds = _kinds()
    return all(validate_notice(n, kinds) == [] for n in notices)


def _everything_on():
    """Every source of the attention sensor active, the Ramka's own and the others'."""
    return {**TABLET,
            "sensor.dining_tablet_charger_type": ("none", {}), "sensor.dining_tablet_battery_level": ("15", {}),
            "binary_sensor.weather_warning": ("on", {}),
            "sensor.dining_air_carbon_dioxide": ("2400", {}),
            "input_number.ramka_air_co2_high": ("1200", {}),
            "plant.monstera": ("problem", {"moisture": "3", "friendly_name": "Monstera"}),
            "binary_sensor.balcony_door_contact": ("on", {}),
            "sensor.dishwasher_state": ("program_ended", {}), "binary_sensor.dishwasher_rinse_aid": ("on", {})}


def test_attention_sensor_is_unchanged(tmp_path):
    """sensor.<p>_attention and its block's triggers and variables render as ramka 0.40.0 rendered them."""
    before = yaml.safe_load(BEFORE.read_text(encoding="utf-8"))
    for name, inputs in _attention_cases():
        block, sensor = _attention(ng_package(tmp_path / name, inputs))
        now = {"triggers": block["triggers"], "variables": block.get("variables"), "attention": sensor}
        assert now == before[name], name


def test_the_producer_sits_in_the_attention_trigger_block(tmp_path):
    pkg = ng_package(tmp_path, attention_inputs())
    block, sensor = _attention(pkg)
    producer_block, producer = _producer(pkg)
    assert producer_block is block and [x["unique_id"] for x in block["sensor"]] == ["ramka_attention", "ramka_notices"]
    assert producer["default_entity_id"] == NOTICES and producer["attributes"]["component"] == "ramka"
    assert set(producer["attributes"]) == {"component", "notices", "started"}
    assert NOTICES in pkg["recorder"]["exclude"]["entities"]
    # The hub's carrier rule: sensor.<component id>_notices, whatever the home's prefix.
    inputs = attention_inputs()
    inputs["prefix"] = "hall"
    pkg = ng_package(tmp_path / "hall", inputs)
    block, sensor = _attention(pkg)
    assert sensor["default_entity_id"] == "sensor.hall_attention"
    producer_block, producer = _producer(pkg)
    assert producer_block is block and producer["default_entity_id"] == NOTICES
    assert producer["unique_id"] == "ramka_notices" and NOTICES in pkg["recorder"]["exclude"]["entities"]


def test_without_ng_the_producer_is_empty(tmp_path):
    """A component that declares notices always renders its producer; without Ramka NG there is no
    attention block and the Ramka judges nothing of its own."""
    inputs = attention_inputs()
    inputs.pop("ng")
    pkg = ng_package(tmp_path, inputs)
    _, producer = _producer(pkg)
    assert producer["default_entity_id"] == NOTICES
    assert run_template(producer["state"], HUB_NOW, _everything_on()) == 0
    assert run_template(producer["attributes"]["notices"], HUB_NOW, _everything_on()) == []
    assert producer["attributes"]["component"] == "ramka"
    assert NOTICES in pkg["recorder"]["exclude"]["entities"]


def test_only_the_ramkas_own_sources_become_notices(tmp_path):
    pkg = ng_package(tmp_path, attention_inputs())
    block, producer = _producer(pkg)
    text = yaml.safe_dump(producer)
    for other in ("air_", "plant_", "plant.", "weather", "co2"):
        assert other not in text, other
    # It names no entity beyond what the attention block already reads.
    named = set(re.findall(r"\b(?:sensor|binary_sensor|input_number|input_boolean|plant|automation|script)\.[a-z0-9_]+", text))
    watched = set(next(t for t in block["triggers"] if t["trigger"] == "state")["entity_id"])
    assert named - {NOTICES} <= watched and named
    # Every source on, long enough: only the charger, the contact and the dishwasher become notices.
    state, notices, started = _produce(pkg, _everything_on(), hub_entity("3", {"started": {
        "ramka.charger/device:tablet": _at(-40), "ramka.contact_open/device:balcony_door_contact": _at(-25)}}))
    assert state == 3 and sorted(n["id"] for n in notices) == [
        "ramka.charger/device:tablet", "ramka.contact_open/device:balcony_door_contact",
        "ramka.dishwasher_rinse_aid/device:dishwasher"]
    assert set(started) == {n["id"] for n in notices}
    assert _valid(notices)


def test_the_charger_waits_its_30_minutes_and_keeps_its_start(tmp_path):
    pkg = ng_package(tmp_path, attention_inputs())
    states = {**TABLET, "sensor.dining_tablet_charger_type": ("none", {}), "sensor.dining_tablet_battery_level": ("54", {})}
    first = _produce(pkg, states)
    assert first == (0, [], {"ramka.charger/device:tablet": STAMP})
    waiting = _produce(pkg, states, _after(first), stamp=_at(29), now=HUB_NOW + _td(minutes=29))
    assert waiting[:2] == (0, []) and waiting[2] == first[2]
    shown = _produce(pkg, states, _after(waiting), stamp=_at(30), now=HUB_NOW + _td(minutes=30))
    (notice,) = shown[1]
    assert shown[0] == 1 and notice == {
        "notice": 1, "id": "ramka.charger/device:tablet", "kind": "ramka.charger", "class": "condition",
        "subject": {"type": "device", "key": "tablet"}, "status": "active", "revision": 1,
        "since": STAMP, "updated": _at(30), "time": {"stale_after": _at(40)},
        "severity": "warning", "attention": "glance", "certainty": "observed", "group": "ramka.charger",
        "text": {"title_key": "notice.charger.title", "body_key": "notice.charger.body",
                 "short_key": "notice.charger.short", "vars": {"battery": 54}},
        "facts": [{"role": "battery", "value": "54", "entity": "sensor.dining_tablet_battery_level"},
                  {"role": "charger", "value": "none", "entity": "sensor.dining_tablet_charger_type"}],
        "actions": [{"id": "open", "type": "open", "page": "status"}]}
    assert _valid(shown[1])
    # The cause ends: the notice leaves the list, and its start is forgotten.
    assert _produce(pkg, TABLET, _after(shown), stamp=_at(31), now=HUB_NOW + _td(minutes=31)) == (0, [], {})


def test_a_contact_open_past_its_limit(tmp_path):
    inputs = attention_inputs()
    inputs["status"]["contacts"][0]["label"] = "Door {{ states('x') }} {% if %}"
    pkg = ng_package(tmp_path, inputs)
    states = {**TABLET, "binary_sensor.balcony_door_contact": ("on", {}), "binary_sensor.window": ("on", {})}
    first = _produce(pkg, states)
    assert first == (0, [], {"ramka.contact_open/device:balcony_door_contact": STAMP})
    later = _produce(pkg, states, _after(first), stamp=_at(20), now=HUB_NOW + _td(minutes=20))
    (notice,) = later[1]
    assert notice["id"] == "ramka.contact_open/device:balcony_door_contact" and notice["severity"] == "info"
    assert notice["subject"] == {"type": "device", "key": "balcony_door_contact"}
    # The home's label is text, never a template.
    assert notice["text"]["vars"] == {"name": "Door {{ states('x') }} {% if %}", "minutes": 20}
    assert notice["facts"] == [{"role": "state", "value": "on", "entity": "binary_sensor.balcony_door_contact"}]
    assert notice["actions"] == [{"id": "open", "type": "open", "page": "status"}]
    assert (notice["since"], notice["updated"], notice["group"]) == (STAMP, _at(20), "ramka.contact_open")
    assert _valid(later[1])


def test_the_dishwasher_s_rinse_aid_at_once(tmp_path):
    pkg = ng_package(tmp_path, attention_inputs())
    states = {**TABLET, "sensor.dishwasher_state": ("program_ended", {}), "binary_sensor.dishwasher_rinse_aid": ("on", {})}
    state, notices, started = _produce(pkg, states)
    (notice,) = notices
    assert state == 1 and started == {"ramka.dishwasher_rinse_aid/device:dishwasher": STAMP}
    assert notice["subject"] == {"type": "device", "key": "dishwasher"} and notice["severity"] == "info"
    assert notice["text"] == {"title_key": "notice.dishwasher_rinse_aid.title",
                              "body_key": "notice.dishwasher_rinse_aid.body",
                              "short_key": "notice.dishwasher_rinse_aid.short", "vars": {}}
    assert notice["facts"] == [{"role": "state", "value": "on", "entity": "binary_sensor.dishwasher_rinse_aid"}]
    assert notice["time"] == {"stale_after": _at(10)} and _valid(notices)


@pytest.mark.parametrize("kept, since", [
    ("2026-12-10T08:15:00+01:00", "2026-12-10T08:15:00+01:00"),
    ("2026-12-10T07:15:00Z", "2026-12-10T07:15:00Z"),
    ("2026-12-10T08:15:00", STAMP),          # no time zone
    ("yesterday", STAMP),
    ("2026-13-40T08:15:00+01:00", STAMP),    # the pattern, but not a time
    (7, STAMP),
])
def test_since_comes_from_started_only_with_a_time_zone(tmp_path, kept, since):
    pkg = ng_package(tmp_path, attention_inputs())
    states = {**TABLET, "sensor.dishwasher_state": ("program_ended", {}), "binary_sensor.dishwasher_rinse_aid": ("on", {})}
    this = hub_entity("1", {"started": {"ramka.dishwasher_rinse_aid/device:dishwasher": kept}})
    _, notices, started = _produce(pkg, states, this)
    assert notices[0]["since"] == since and started == {"ramka.dishwasher_rinse_aid/device:dishwasher": since}
    assert _valid(notices)


def test_a_notice_s_since_and_delay_are_the_attention_item_s(tmp_path):
    """Run the attention sensor and the producer through the same triggers: each notice has the since of
    its attention item, and appears with it."""
    import datetime as _dt
    from types import SimpleNamespace
    pkg = ng_package(tmp_path, attention_inputs())
    block, sensor = _attention(pkg)
    flat = {**TABLET, "sensor.dining_tablet_charger_type": ("none", {}), "binary_sensor.balcony_door_contact": ("on", {}),
            "sensor.dishwasher_state": ("program_ended", {}), "binary_sensor.dishwasher_rinse_aid": ("on", {}),
            "binary_sensor.weather_warning": ("off", {})}
    attention_this = SimpleNamespace(state="unknown", attributes={})
    produced = None
    for minutes in (0, 10, 20, 29, 30, 45):
        now = HUB_NOW + _dt.timedelta(minutes=minutes)
        count, items, started = run_attention_attrs(block, sensor, {e: s for e, (s, _) in flat.items()}, {},
                                                    attention_this, now)
        attention_this = SimpleNamespace(state=count, attributes={"items": items, "started": started})
        produced = _produce(pkg, flat, _after(produced) if produced else None, stamp=now.isoformat(), now=now)
        keys = {"charger": "ramka.charger/device:tablet", "dishwasher": "ramka.dishwasher_rinse_aid/device:dishwasher",
                "contact_balcony_door_contact": "ramka.contact_open/device:balcony_door_contact"}
        assert {keys[i["key"]]: i["since"] for i in items} == {n["id"]: n["since"] for n in produced[1]}, minutes


def test_ng_fixtures_follow_the_catalog(tmp_path):
    """The card's test fixtures are what make_fixture.py writes: the demo wall screen's config, and the
    notices strings files the CLI's index folds from every component that declares notices."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("ramka_make_fixture", COMP / "cards" / "ng" / "testing" / "make_fixture.py")
    mf = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mf)
    testing = COMP / "cards" / "ng" / "testing"
    assert json.loads((testing / "fixture-config.json").read_text(encoding="utf-8")) == mf.build(tmp_path / "out")
    for lang, text in mf.notices_strings().items():
        assert (testing / f"fixture-notices.{lang}.json").read_text(encoding="utf-8") == text, lang
    en = json.loads(mf.notices_strings()["en"])
    assert {"climate-air", "plants", "weather", "ramka"} <= set(en)


def air_fixture():
    return json.loads((REPO / "tests/fixtures/ramka-air-sources.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("reverse", [False, True])
def test_m1_legacy_groups(tmp_path, reverse):
    groups = air_fixture()["air"]
    for group in groups:
        group.pop("station", None)
    if reverse:
        groups.reverse()
    inputs = {**demo_inputs(), "air": groups}
    card = render_all(tmp_path, inputs)["ramka-ng.en.yaml"]["views"][0]["cards"][0]
    rooms = card["air"]["rooms"]
    assert [r["label"] for r in rooms] == (["Bedroom", "Desk", "Window"] if reverse else ["Window", "Desk", "Bedroom"])
    assert [t["entity"] for t in rooms[1]["tiles"]] == ["sensor.office_desk_pm", "sensor.office_desk_voc"]
    assert {t["entity"] for r in rooms for t in r["tiles"]} == {
        "sensor.office_window_co2", "sensor.office_window_pm", "sensor.office_desk_pm",
        "sensor.office_desk_voc", "sensor.bedroom_co2"}
    assert [r["score"]["entity"] for r in rooms if "score" in r] == ["sensor.office_window_score"]


@pytest.mark.parametrize("reverse", [False, True])
def test_m1_station_render(tmp_path, reverse):
    groups = air_fixture()["air"]
    groups[0]["label"], groups[1]["label"] = "Air A", "Air-A"
    groups[2].pop("room")
    if reverse:
        groups.reverse()
    inputs = {**demo_inputs(), "air": groups}
    files = render_all(tmp_path / "keyed", inputs, home=yaml.safe_load(HOME.read_text()))
    for lang in ("en", "de", "pl"):
        rooms = files[f"ramka-ng.{lang}.yaml"]["views"][0]["cards"][0]["air"]["rooms"]
        assert len(rooms) == 3
        assert {r["station"]: r["room"] for r in rooms if "station" in r} == {"desk": "office", "window": "office"}
        assert next(r for r in rooms if r["label"] == "Bedroom")["room"] is None
    for group in groups:
        group.pop("station", None)
    old = render_all(tmp_path / "legacy", inputs, home=yaml.safe_load(HOME.read_text()))
    for name, content in old.items():
        if name.startswith("ramka-preview."):
            # The preview contains Classic views and the actual NG app card for each screen.
            def classic(doc):
                return [v for v in doc["views"] if not v["path"].startswith("ng-")]
            assert classic(files[name]) == classic(content)
        elif not name.startswith("ramka-ng."):
            assert files[name] == content, name


def test_m1_shared_air_room(tmp_path):
    inputs = demo_inputs()
    inputs.pop("air")
    home = yaml.safe_load(HOME.read_text())
    card = render_all(tmp_path, inputs, home=home)["ramka-ng.en.yaml"]["views"][0]["cards"][0]
    assert [r["room"] for r in card["air"]["rooms"]] == [r["id"] for r in home["rooms"] if "air" in r]


@pytest.mark.parametrize("reverse", [False, True])
def test_m1_render_to_node(tmp_path, reverse):
    import subprocess

    fixture = air_fixture()
    groups = fixture["air"][::-1] if reverse else fixture["air"]
    card = render_all(tmp_path, {**demo_inputs(), "air": groups})["ramka-ng.en.yaml"]["views"][0]["cards"][0]
    js = """
        import { airSources, resolveAir } from "./components/ramka/cards/ng/widgets/air-data.js";
        import { readFileSync } from "node:fs";
        const {card, cases} = JSON.parse(readFileSync(0, "utf8"));
        const src = airSources(card);
        console.log(JSON.stringify(cases.map(({request, deny}) => {
          const {status, channel} = resolveAir(src, request, id => id !== deny);
          return [status, channel?.entity ?? null];
        })));
    """
    data = json.dumps({"card": card, "cases": fixture["cases"]})
    result = subprocess.run(["node", "--input-type=module", "-e", js], input=data, cwd=REPO,
                            capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == [[case["status"], case.get("entity")] for case in fixture["cases"]]


def test_air_attention_keys_cannot_overwrite_an_existing_suffix(tmp_path):
    groups = [{"room": room, "label": label, "co2": "sensor." + label.lower()}
              for room, label in (("office_3", "Hall"), ("office", "Window"), ("office", "Desk"))]
    card = render_all(tmp_path, {**demo_inputs(), "air": groups})["ramka-ng.en.yaml"]["views"][0]["cards"][0]
    mapping = {room["id"]: room["co2"] for room in card["rooms"] if room.get("co2")}
    assert mapping["office_3"] == "sensor.hall"
    assert set(mapping.values()) == {"sensor.hall", "sensor.window", "sensor.desk"}


def test_ng_controls_only_source_is_addressable(tmp_path):
    """screen_show checks this exact list before accepting a route."""
    from test_ramka_render import ha

    base = demo_inputs()
    for key in ("media_player", "covers", "lights", "lights_all_off", "actions", "timers", "status", "music_visual"):
        base.pop(key, None)
    for source, values in {
        "timer": {"timers": [{"entity": "timer.kitchen", "label": "Kitchen"}]},
        "action": {"actions": [{"entity": "scene.first", "label": "First"}]},
        "printer": {"status": {"printer": {"entity": "sensor.job", "remaining": "sensor.left"}}},
        "dish": {"status": {"dishwasher": {"entity": "sensor.dish", "claimable": "binary_sensor.ready",
                                           "cycles": "counter.dishes"}}},
    }.items():
        pkg = ng_package(tmp_path / source, {**base, **values, "status_page": True})
        pages = _template_sensor(pkg, "ramka_screen")["attributes"]["screens"]
        listed = json.loads(ha(pages, {"input_select.ramka_ng_wall_frontend": "ng"}))
        assert "controls" in [x["id"] for x in listed], source


def test_energy_adds_the_page(tmp_path):
    """SPEC-100: the page and its tiles read the component energy; the input only shows them."""
    inputs = {**demo_inputs(), "ng": screens(wall(tablet=True))}
    inputs.pop("energy", None)
    inputs.pop("installation_diagram", None)
    inputs.pop("energy_devices", None)
    plain = render_files(tmp_path / "plain", inputs)
    files = render_files(tmp_path / "energy", {**inputs, "energy": True})
    card = yaml.safe_load(files["ramka-ng.en.yaml"])["views"][0]["cards"][0]
    assert card["energy_page"] is True
    assert "energy_page" not in yaml.safe_load(plain["ramka-ng.en.yaml"])["views"][0]["cards"][0]
    # The page is in the screen contract (and so in the page select) only with the input.
    assert any(re.search(rb"[\"']id[\"']: [\"']energy[\"']", body) for body in files.values())
    assert not any(re.search(rb"[\"']id[\"']: [\"']energy[\"']", body) for body in plain.values())


def test_the_wiring_is_a_view_of_the_energy_page(tmp_path):
    """SPEC-102: off unless the home asks for it, and only on the Energy page."""
    inputs = {**demo_inputs(), "ng": screens(wall(tablet=True)), "energy": True}
    inputs.pop("installation_diagram", None)
    card = lambda files: yaml.safe_load(files["ramka-ng.en.yaml"])["views"][0]["cards"][0]
    assert card(render_files(tmp_path / "with", {**inputs, "installation_diagram": True}))["installation_page"] is True
    assert "installation_page" not in card(render_files(tmp_path / "without", inputs))
    with pytest.raises(RenderError, match="set energy: true"):
        render_files(tmp_path / "alone", {**inputs, "energy": False, "energy_devices": False, "installation_diagram": True})


def test_the_devices_are_a_view_of_the_energy_page(tmp_path):
    """SPEC-104: off unless the home asks for it, and only on the Energy page."""
    inputs = {**demo_inputs(), "ng": screens(wall(tablet=True)), "energy": True}
    inputs.pop("energy_devices", None)
    card = lambda files: yaml.safe_load(files["ramka-ng.en.yaml"])["views"][0]["cards"][0]
    assert card(render_files(tmp_path / "with", {**inputs, "energy_devices": True}))["devices_page"] is True
    assert "devices_page" not in card(render_files(tmp_path / "without", inputs))
    with pytest.raises(RenderError, match="energy_devices is a view of the Energy page; set energy: true"):
        render_files(tmp_path / "alone", {**inputs, "energy": False, "installation_diagram": False, "energy_devices": True})


def test_appliances_adds_the_page(tmp_path):
    """SPEC-101: the page finds the component's sensors by itself; the input only shows it."""
    inputs = demo_inputs()
    assert inputs["appliances"] is True
    inputs["ng"] = screens(wall(tablet=True, appliance_areas=["kitchen", "unassigned"]), {"id": "ipad", "placement": "hand"})
    cards = [v["cards"][0] for v in render_all(tmp_path / "a", inputs)["ramka-ng.en.yaml"]["views"]]
    assert [c["appliances_page"] for c in cards] == [True, True]
    assert cards[0]["screen"]["appliance_areas"] == ["kitchen", "unassigned"]
    assert "appliance_areas" not in cards[1]["screen"]


def test_appliance_areas_may_be_numbers(tmp_path):
    ng = screens(wall(tablet=True, appliance_areas=[101, "kitchen"]))
    assert cc.check_ramka_ng({"ng": ng}) == []
    card = render_all(tmp_path, {**demo_inputs(), "ng": ng})["ramka-ng.en.yaml"]["views"][0]["cards"][0]
    assert card["screen"]["appliance_areas"] == ["101", "kitchen"]


@pytest.mark.parametrize("areas", ["kitchen", 101, {"kitchen": True}, ["The Kitchen"], [""], [True], [None], [["kitchen"]]])
def test_appliance_areas_that_are_no_list_of_ids_stop_the_render(tmp_path, areas):
    with pytest.raises(Exception, match="appliance_areas of the screen wall"):
        render_files(tmp_path, {**demo_inputs(), "ng": screens(wall(tablet=True, appliance_areas=areas))})


def test_appliance_control_is_on_unless_a_screen_locks_it(tmp_path):
    def cards(name, **kw):
        ng = screens(wall(tablet=True, **kw), {"id": "ipad", "placement": "hand"})
        assert cc.check_ramka_ng({"ng": ng}) == []
        files = render_all(tmp_path / name, {**demo_inputs(), "ng": ng})
        return files, [[v["cards"][0]["screen"] for v in files[f"ramka-{which}.en.yaml"]["views"] if v["cards"][0].get("type") == "custom:ramka-app"] for which in ("ng",)][0]

    default, plain = cards("a")
    same, on = cards("b", appliance_control=True)
    _, locked = cards("c", appliance_control=False)
    assert same == default and all("appliance_control" not in s for s in plain + on)
    assert locked[0]["appliance_control"] is False and "appliance_control" not in locked[1]


def test_a_locked_screen_is_locked_in_every_language_and_in_the_preview(tmp_path):
    inputs = {**demo_inputs(), "ng": screens(wall(tablet=True, appliance_control=False))}
    found = 0
    for name, body in render_files(tmp_path, inputs).items():
        text = body.decode()
        assert text.count("appliance_control: false") == text.count("type: custom:ramka-app"), name
        found += text.count("appliance_control: false")
    assert found >= 3


@pytest.mark.parametrize("value", ["false", "no", 0, 1, [], {"x": 1}])
def test_appliance_control_that_is_no_bool_stops_the_render(tmp_path, value):
    with pytest.raises(Exception, match="appliance_control of the screen wall"):
        render_files(tmp_path, {**demo_inputs(), "ng": screens(wall(tablet=True, appliance_control=value))})


def every_key():
    return {"label": "Hall", "room": "living_room", "tablet": True, "local": True, "stand": "sensor.hall_battery",
            "appliance_areas": ["kitchen"], "appliance_control": False,
            "weather_widget": {"entity": "sensor.hourly", "city": "Central"}}


def test_every_known_key_of_a_screen_is_taken_by_the_check_and_the_render(tmp_path):
    ng = screens(wall(**every_key()))
    assert set(ng["screens"][0]) == set(cc.RAMKA_NG_SCREEN_KEYS)
    assert cc.check_ramka_ng({"ng": ng}) == []
    assert "ramka-ng.en.yaml" in render_files(tmp_path, {**demo_inputs(), "ng": ng})
    # What is optional may also stand there without a value, except the lock and the weather mapping.
    empty = {k: None for k in every_key() if k not in ("appliance_control", "weather_widget")}
    assert cc.check_ramka_ng({"ng": screens(wall(**{**empty, "local": False}))}) == []
    render_files(tmp_path / "empty", {**demo_inputs(), "ng": screens(wall(**empty))})


@pytest.mark.parametrize("kw, text", [
    ({"appliances_control": False}, "ng.screens.1.appliances_control: not a key of a screen (id, label, placement, room, tablet, "
     "stand, local, appliance_areas, appliance_control, weather_widget)"),
    ({"Room": "living_room"}, "ng.screens.1.Room: not a key of a screen"),
    ({True: 1}, "ng.screens.1.True: not a key of a screen"),
    # Empty: the lock was meant, and the renderer drops a key without a value before a template sees it.
    ({"appliance_control": None}, "ng.screens[1].appliance_control needs a value or must be omitted"),
    ({"appliances_control": None}, "ng.screens[1].appliances_control needs a value or must be omitted"),
])
def test_a_misspelt_or_empty_key_of_a_screen_stops_the_render(tmp_path, kw, text):
    ng = screens(wall(), {"id": "ipad", "placement": "hand", **kw})
    with pytest.raises(Exception, match=re.escape(text)):
        render_files(tmp_path, {**demo_inputs(), "ng": ng})
    render_files(tmp_path / "off", {**demo_inputs(), "ng": {**ng, "enabled": False}})  # nothing of it is rendered


@pytest.mark.parametrize("off", [None, False])
def test_the_appliances_input_changes_only_its_own_lines(tmp_path, off):
    """With the input: the page and its two settings, and nothing else moves. Without it no trace of either."""
    inputs = demo_inputs()
    without = {k: v for k, v in inputs.items() if k != "appliances"} | ({} if off is None else {"appliances": off})
    on, plain = render_files(tmp_path / "on", inputs), render_files(tmp_path / "off", without)
    assert set(on) == set(plain)
    item = '{"icon": "mdi:washing-machine", "id": "appliances", "label": "Appliances"}, '
    cards = rows = 0
    for name, body in on.items():
        text, before = body.decode(), plain[name].decode()
        assert "appliances" not in before, name
        cards += text.count("appliances_page: true\n")
        if name == "package.yaml":
            assert text.count(item) == 1 and '"appliances", ' in text
            text = text.replace(item, "").replace('"appliances", ', "")
        # What is left are whole passages of its own, each naming it; no line of another is changed or gone.
        diff = list(difflib.unified_diff(before.splitlines(), text.splitlines(), lineterm="", n=0))[2:]
        assert not [line for line in diff if line.startswith("-")], name
        passages = "\n".join(diff).split("@@")[2::2]
        assert all("appliances" in p for p in passages), (name, passages)
        rows += sum(line.startswith("+              - entity: input_select.") for line in diff)
    assert cards == 12, "two screens, three languages, the dashboard and the preview"
    assert rows == 12, "two settings, two screens, three languages of the settings dashboard"


def test_the_appliances_settings_are_in_the_contract_and_named(tmp_path):
    inputs = demo_inputs()
    p = inputs["prefix"]
    entities = {e["id"]: e for e in yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))["provides"]["entities"]}
    pkg = ng_package(tmp_path, inputs)
    for key, options in (("mode", ["list", "active", "takeover"]), ("motion", ["full", "calm", "still"])):
        contract = entities[f"input_select.<prefix>_ng_<s>_appliances_{key}"]
        assert contract["stability"] == "stable" and contract["options"] == options
        assert pkg["input_select"][f"{p}_ng_wall_appliances_{key}"]["options"] == options


def test_power_flow_is_gone(tmp_path):
    with pytest.raises(Exception, match="power_flow moved to the component energy"):
        render_files(tmp_path, {**demo_inputs(), "ng": screens(wall(tablet=True)), "power_flow": {"home": "sensor.a", "solar": "sensor.b"}})


def test_a_local_screen_says_so_to_its_card_and_the_others_stay_as_they_were(tmp_path):
    inputs = demo_inputs()
    before = render_all(tmp_path / "a", inputs)["ramka-ng.en.yaml"]["views"]
    inputs["ng"]["screens"][1]["local"] = True
    after = render_all(tmp_path / "b", inputs)["ramka-ng.en.yaml"]["views"]
    assert after[0] == before[0] and "local" not in before[1]["cards"][0]
    assert after[1]["cards"][0] == {**before[1]["cards"][0], "local": True}


def test_local_is_true_or_false():
    assert any("local" in e for e in cc.check_ramka_ng({"ng": screens(wall(local="yes"))}))


def test_weather_widget_per_screen(tmp_path):
    forecast = dict(city="Central", entity="sensor.hourly_forecast", days=3, night=False, current=False)
    maps = dict(city="North", views=["clouds", "radar"], lat=48.2, lon=11.6, zoom=2.5,
                places=[[48, 11.6, "South"]], history=True, cloud_history=False,
                background={"url": "/local/maps/base.png", "credit": "Local"})
    inputs = {**demo_inputs(), "ng": screens(wall(weather_widget=forecast),
              wall(id="desk", weather_widget=maps), wall(id="other"))}
    assert not cc.check_ramka_ng(inputs)
    files = render_all(tmp_path, inputs)
    for lang in ["en", "de", "pl"]:
        cards = [v["cards"][0] for v in files[f"ramka-ng.{lang}.yaml"]["views"]]
        assert [c.get("weather_widget") for c in cards] == [forecast, maps, None]


@pytest.mark.parametrize("change", [
    {"days": 0}, {"days": True}, {"days": 6}, {"current": "false"}, {"night": None},
    {"views": ["rain"]}, {"views": []}, {"views": ["clouds", "clouds"]}, {"views": "weather"},
    {"places": [[1, 200, "West"]]}, {"places": [["bad"]]}, {"entity": "weather.example"},
    {"views": ["radar"]}, {"views": ["clouds"], "lat": 98, "lon": 4}, {"zoom": 9},
    {"city": " "}, {"unknown": True}, {"background": {"url": "//external/map", "credit": "C"}},
])
def test_bad_weather_widget_stops_render(tmp_path, change):
    spec = {"city": "Central", "entity": "sensor.hourly", **change}
    inputs = {"ng": screens(wall(weather_widget=spec))}
    assert any("weather_widget" in s for s in cc.check_ramka_ng(inputs))
    with pytest.raises(dr.RenderError, match="weather_widget"):
        render_files(tmp_path, {**demo_inputs(), **inputs})
