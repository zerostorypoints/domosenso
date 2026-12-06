"""The knob component's thin ESPHome device file, rendered for the demo home (SPEC-059)."""
import re
from pathlib import Path

import yaml

import domosenso_render as dr

REPO = Path(__file__).resolve().parent.parent
COMP = REPO / "components" / "knob"
DEMO_INPUTS = REPO / "examples" / "demo-home" / "inputs" / "knob.yaml"
PACKAGE = "github://zerostorypoints/domosenso/components/knob/esphome/knob.yaml@knob/0.2.0"


def demo_inputs() -> dict:
    return yaml.safe_load(DEMO_INPUTS.read_text(encoding="utf-8"))


def parse(text: str) -> dict:
    """A device file as plain data: `!secret` is an ESPHome tag, read as None here."""
    class Loader(yaml.SafeLoader):
        pass
    Loader.add_multi_constructor("!", lambda loader, suffix, node: None)
    return yaml.load(text, Loader=Loader)


def test_demo_renders_the_committed_device_file():
    rendered = dict(dr.render_device_files(COMP, demo_inputs()))
    committed = {p.name: p.read_text(encoding="utf-8")
                 for p in (REPO / "examples/demo-home/esphome").glob("knob-*.yaml")}
    assert rendered and rendered == committed


def test_package_url_is_the_components_tag():
    (name, text), = dr.render_device_files(COMP, demo_inputs())
    assert parse(text)["packages"] == {"knob": PACKAGE}


def test_area_appears_only_when_given():
    files = dict(dr.render_device_files(COMP, {"nodes": [
        {"name": "knob-den", "area": "Den"},
        {"name": "knob-hall"},
    ]}))
    den, hall = parse(files["knob-den.yaml"]), parse(files["knob-hall.yaml"])
    assert den["esphome"] == {"area": "Den"}
    assert "esphome" not in hall
    assert hall["substitutions"] == {"name": "knob-hall", "friendly_name": "knob-hall"}


def test_secrets_are_the_manifests():
    (name, text), = dr.render_device_files(COMP, demo_inputs())
    manifest = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    for secret in manifest["artifacts"]["esphome"]["secrets"]:
        assert f"!secret {secret}" in text


# --- the home's rooms for the integration (sensor.knob_home_rooms) ---------------------------------

import jinja2

DEMO_HOME = REPO / "examples" / "demo-home" / "home.inputs.yaml"
ROOM_KEYS = ("id", "area", "name", "media", "lights", "climate", "air")


def render_package(tmp_path, home):
    dr.render_component(COMP, demo_inputs(), tmp_path, ["en"], home=home)
    path = tmp_path / "package.yaml"
    return yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None


def evaluated(sensor: dict):
    """What Home Assistant's template engine makes of the sensor's state and `rooms` attribute."""
    env = jinja2.Environment()
    return (env.from_string(sensor["state"]).render(),
            env.compile_expression(sensor["attributes"]["rooms"].strip()[2:-2])())


def test_home_rooms_sensor_carries_the_homes_rooms(tmp_path):
    home = yaml.safe_load(DEMO_HOME.read_text(encoding="utf-8"))
    package = render_package(tmp_path, home)
    (sensor,) = package["template"][0]["sensor"]
    assert sensor["default_entity_id"] == "sensor.knob_home_rooms"
    assert sensor["unique_id"]
    state, rooms = evaluated(sensor)
    assert state == str(len(home["rooms"]))
    assert rooms == [{k: r[k] for k in ROOM_KEYS if k in r} for r in home["rooms"]]
    assert rooms[0]["media"] == "media_player.living_room_speaker"


def test_no_home_inputs_no_sensor(tmp_path):
    assert render_package(tmp_path, None) is None


# --- the settings dashboard (knob-settings.<lang>.yaml) ------------------------------------------


def test_knob_settings_dashboard_renders_per_lang(tmp_path):
    dr.render_component(COMP, demo_inputs(), tmp_path, ["en", "de", "pl"])
    titles = set()
    for lang in ("en", "de", "pl"):
        dashboard = yaml.safe_load((tmp_path / f"knob-settings.{lang}.yaml").read_text(encoding="utf-8"))
        (view,) = dashboard["views"]
        (card,) = view["cards"]
        assert card == {"type": "custom:knob-settings-card", "lang": lang}
        titles.add(dashboard["title"])
    assert len(titles) == 3


def test_settings_card_is_a_lovelace_resource():
    manifest = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    assert "cards/knob-settings-card.js" in manifest["artifacts"]["dashboard_cards"]
    assert manifest["artifacts"]["install_path"] == "www/domosenso/knob/<version>/"
    assert "templates/knob-settings.lang.yaml.j2" in manifest["artifacts"]["templates"]


# --- the icon subset (icons.yaml, the firmware's icon fonts and icons.h) --------------------------

ICONS = COMP / "icons.yaml"
UI = COMP / "esphome" / "ui.yaml"
ICONS_H = COMP / "esphome" / "knob_components" / "knob_ui" / "icons.h"
MDI_FONT = "https://cdn.jsdelivr.net/npm/@mdi/font@7.4.47/fonts/materialdesignicons-webfont.ttf"


def _points(glyphs) -> set[int]:
    return {ord(c) for g in glyphs for c in g}


def test_icons_subset_matches_font():
    """The icons the firmware draws are one list: icons.yaml's codepoints are the icon font's
    glyphs, the MDI extras of the text fonts (an icon before a label) and icons.h's table."""
    icons = yaml.safe_load(ICONS.read_text(encoding="utf-8"))
    assert icons and all(re.fullmatch(r"mdi:[a-z0-9-]+", k) for k in icons)
    assert "mdi:gesture-tap" in icons  # the generic glyph of an icon outside the subset
    want = {int(str(cp), 16) for cp in icons.values()}
    assert len(want) == len(icons)
    fonts = {f["id"]: f for f in parse(UI.read_text(encoding="utf-8"))["font"]}
    icon_font = fonts["knob_font_icons"]
    assert icon_font["file"] == {"type": "web", "url": MDI_FONT}
    assert _points(icon_font["glyphs"]) == want
    for text_font in ("knob_font_small", "knob_font_medium"):
        (extra,) = [e for e in fonts[text_font]["extras"] if e["file"] == {"type": "web", "url": MDI_FONT}]
        assert _points(extra["glyphs"]) == want, text_font
    table = re.findall(r'\{"(mdi:[a-z0-9-]+)", "\\U000([0-9A-F]{5})"\}', ICONS_H.read_text(encoding="utf-8"))
    assert {k: int(v, 16) for k, v in table} == {k: int(str(v), 16) for k, v in icons.items()}


PROTOCOL = COMP / "esphome" / "protocol.yaml"


def test_protocol_documents_the_screen_apps():
    """The wire's comments name the Screen apps' parts (SPEC-059 amendment 26): the model's
    `screens`, the values of `<room>/screen` and the events of view `screen`, each naming its
    screen (`screen:<id>@<sensor>`, `play@<sensor>`, swipes), and the start view per screen."""
    text = PROTOCOL.read_text(encoding="utf-8")
    assert "screen:<id>@<sensor>" in text
    assert "play@<sensor>" in text and "left@<sensor>" in text
    assert "screens ([{entity, label, tint}]" in text
    assert "<room>/screen" in text
    assert "screens ([{entity, state, paused, pausable" in text
    assert "app:<shortcuts|media|light|room|screen|home>" in text and "app:screen:<sensor>" in text


KNOB_UI_CPP = COMP / "esphome" / "knob_components" / "knob_ui" / "knob_ui.cpp"


def _function(source: str, signature: str) -> str:
    """One function's body of knob_ui.cpp, up to the next definition at column 0."""
    start = source.index(signature)
    end = source.find("\n}\n", start)
    return source[start:end]


def test_screen_app_compares_a_pick_with_the_choice_sent_last():
    """A text check (no firmware harness): a turn back to the screen the stale values call current,
    within the push latency, is sent, since the pick is compared with the choice sent last."""
    body = _function(KNOB_UI_CPP.read_text(encoding="utf-8"), "void KnobUI::send_screen_pick_(ScreenApp &a)")
    assert "id == (a.sent.empty() ? s.state : a.sent)" in body
    assert "if (id == s.state)" not in body
    # The target names its screen (amendment 26).
    assert '"screen:") + id + "@" + a.entity' in body


def test_screen_app_drops_a_choice_the_screen_never_showed():
    """A text check: a refused screen_show brings no push, so loop() lets the sent choice go after
    TOGGLE_HOLD_MS (3 s) with no pick pending, and the highlight returns to the current screen;
    each Screen app on its own (amendment 26)."""
    source = KNOB_UI_CPP.read_text(encoding="utf-8")
    assert "static constexpr uint32_t TOGGLE_HOLD_MS = 3000;" in source
    body = _function(source, "void KnobUI::loop()")
    assert "for (size_t i = 0; i < this->screen_apps_.size(); i++) {" in body
    expiry = re.search(r"if \(!a\.sent\.empty\(\) && a\.pick_at == 0 &&\s*"
                       r"\(int32_t\) \(now - a\.sent_ms\) >= \(int32_t\) TOGGLE_HOLD_MS\) \{(.*?)\n    \}",
                       body, re.S)
    assert expiry, "loop() expires the sent screen choice"
    assert "a.sent.clear();" in expiry.group(1)
    assert "a.pick = this->screen_current_(a);" in expiry.group(1)
    assert "this->render_();" in expiry.group(1)
    # After the settle's send, in the same pass: a choice sent this loop is not expired at once.
    assert body.index("this->send_screen_pick_(a);") < body.index(expiry.group(0))
