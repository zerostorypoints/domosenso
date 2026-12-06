"""The music bar's firmware files (SPEC-063): the protocol's names, the limits, the palette and the
glyphs the fonts must carry. The firmware itself is checked by `esphome config` and `compile`."""
import re
from pathlib import Path

import pytest
import yaml

REPO = Path(__file__).resolve().parent.parent
ESPHOME = REPO / "components" / "music-bar" / "esphome"
BAR_UI = ESPHOME / "music_bar_components" / "bar_ui"
KNOB_PALETTE = REPO / "components" / "knob" / "esphome" / "knob_components" / "knob_ui" / "palette.h"
MDI_FONT = "https://cdn.jsdelivr.net/npm/@mdi/font@7.4.47/fonts/materialdesignicons-webfont.ttf"


def parse_text(text: str) -> dict:
    """ESPHome YAML as plain data: its tags (`!include`, `!secret`, `!extend`) read as None."""
    class Loader(yaml.SafeLoader):
        pass
    Loader.add_multi_constructor("!", lambda loader, suffix, node: None)
    return yaml.load(text, Loader=Loader)


def parse(path: Path) -> dict:
    return parse_text(path.read_text(encoding="utf-8"))


def test_package_includes_hardware_protocol_and_ui():
    bar = parse(ESPHOME / "music-bar.yaml")
    assert set(bar["packages"]) == {"hardware", "protocol", "ui"}
    assert bar["esphome"]["project"] == {"name": "domosenso.music-bar", "version": "0.1.0"}


def test_protocol_names_match_domosenso_frame():
    """bar_runtime.send calls esphome.<node>_bar_set_<action> with one variable each; the bar fires
    esphome.bar_input with bar, kind, target and value (domosenso_frame README, "Protocol")."""
    protocol = parse(ESPHOME / "protocol.yaml")
    actions = {a["action"]: set(a["variables"]) for a in protocol["api"]["actions"]}
    assert actions == {
        "bar_set_model": {"model"},
        "bar_set_values": {"values"},
        "bar_set_settings": {"settings"},
        "bar_set_screen": {"mode"},
    }
    (event,) = protocol["bar_ui"]["on_input"]
    assert event["homeassistant.event"]["event"] == "esphome.bar_input"
    assert set(event["homeassistant.event"]["data"]) == {"bar", "kind", "target", "value"}


def test_limits_and_version():
    header = (BAR_UI / "bar_ui.h").read_text(encoding="utf-8")
    assert re.search(r"PROTOCOL_VERSION = 1;", header)
    assert re.search(r"MAX_MODEL_BYTES = 32768;", header)
    assert '"bar-1920x480"' in header


def _constants(path: Path) -> dict[str, int]:
    return {k: int(v, 16) for k, v in re.findall(r"constexpr uint32_t (C_\w+) = 0x([0-9A-Fa-f]{6});",
                                                 path.read_text(encoding="utf-8"))}


def test_palette_is_the_knobs():
    """SPEC-063 "Portability layers": the bar uses the Ramka/knob palette's values."""
    bar, knob = _constants(BAR_UI / "palette.h"), _constants(KNOB_PALETTE)
    assert bar and all(knob[k] == v for k, v in bar.items())


def _points(glyphs) -> set[int]:
    return {ord(c) for g in glyphs for c in g}


def test_glyphs_drawn_are_in_the_fonts():
    """Every MDI glyph now_playing.cpp draws is in the font that draws it: the placeholder in the
    glyph font, the service, input and volume icons in the album and small fonts' MDI extras."""
    source = (BAR_UI / "now_playing.cpp").read_text(encoding="utf-8")
    drawn = {int(cp, 16) for cp in re.findall(r'"\\U000(F[0-9A-F]{4})"', source)}
    music = 0xF075A
    assert music in drawn
    fonts = {f["id"]: f for f in parse(ESPHOME / "ui.yaml")["font"]}
    assert fonts["bar_font_glyph"]["file"] == {"type": "web", "url": MDI_FONT}
    assert _points(fonts["bar_font_glyph"]["glyphs"]) == {music}
    for text_font in ("bar_font_album", "bar_font_small"):
        (extra,) = [e for e in fonts[text_font]["extras"] if e["file"] == {"type": "web", "url": MDI_FONT}]
        assert _points(extra["glyphs"]) == drawn - {music}, text_font


HIFISYNC_CONTEXT = REPO / "components" / "ramka" / "cards" / "lib" / "hifisync-context.js"


def test_hifisync_palette_is_the_ramkas():
    """The right half's colours are the Ramka's HiFiSync pages' (hifisync-context.js CSS)."""
    css = HIFISYNC_CONTEXT.read_text(encoding="utf-8")
    variables = {k: int(v, 16) for k, v in re.findall(r"--([\w-]+):\s*#([0-9a-fA-F]{6})", css)}
    palette = {k: int(v, 16) for k, v in re.findall(r"constexpr uint32_t (H_\w+) = 0x([0-9A-Fa-f]{6});",
                                                     (BAR_UI / "palette.h").read_text(encoding="utf-8"))}
    expected = {
        "H_INK": variables["ink"], "H_MUTED": variables["muted"], "H_LINE": variables["line"],
        "H_SCHEMATIC": variables["schematic-line"], "H_SCHEMATIC_SOFT": variables["schematic-line-soft"],
        "H_FILL": variables["schematic-fill"], "H_ACCENT": variables["schematic-accent"],
    }
    for name, css_rule in (("H_EYEBROW", r"\.eyebrow \{ color: #(\w{6})"),
                           ("H_FLOOR", r"\.context-floor \{ fill: #(\w{6})"),
                           ("H_WALL", r"\.context-wall \{ fill: #\w{6}; stroke: #(\w{6})")):
        expected[name] = int(re.search(css_rule, css).group(1), 16)
    inner, outer = re.search(r"radial-gradient\(ellipse at [^,]+, #(\w{6}), #(\w{6})", css).groups()
    expected["H_BG_INNER"], expected["H_BG_OUTER"] = int(inner, 16), int(outer, 16)
    assert palette == expected


def test_settings_defaults_are_the_plans():
    """Until bar_set_settings arrives the bar uses the plan's defaults (Global Constraints)."""
    header = (BAR_UI / "bar_ui.h").read_text(encoding="utf-8")
    defaults = {k: int(v) for k, v in re.findall(r"int (\w+)\{(\d+)\};", header)}
    assert {k: defaults[k] for k in ("dim_level", "wake_s", "off_hold_s", "volume_step", "max_gesture",
                                     "ceiling", "component_s", "overview_s")} == {
        "dim_level": 40, "wake_s": 30, "off_hold_s": 120, "volume_step": 1, "max_gesture": 10,
        "ceiling": 60, "component_s": 3, "overview_s": 4}


def test_events_sent_are_the_protocols():
    """Every event the firmware emits has a protocol v1 kind, and every string literal in its target
    is a known target of that kind (domosenso_frame bar_runtime.on_event). Targets may be
    expressions (a ternary, the version for hello); only their literals are checked."""
    targets = {"tap": {"play", "next", "prev", "page"}, "screen": {"on", "off"},
               "volume": {""}, "wake": {""}, "hello": set()}
    calls = []
    for source in BAR_UI.glob("*.cpp"):
        text = source.read_text(encoding="utf-8")
        for match in re.finditer(r"\bemit\(", text):
            depth, i = 1, match.end()
            while depth:  # the call's arguments, up to its closing parenthesis
                depth += {"(": 1, ")": -1}.get(text[i], 0)
                i += 1
            args = text[match.end():i - 1]
            kind = re.match(r'\s*"(\w+)"', args)
            if kind is None:
                continue  # emit's own definition
            rest = args[kind.end():].rsplit(",", 1)[0]
            calls.append((kind.group(1), set(re.findall(r'"(\w*)"', rest))))
    assert calls
    for kind, literals in calls:
        assert kind in targets, kind
        assert literals <= targets[kind], (kind, literals)
    sent = {kind for kind, _ in calls}
    assert sent >= {"hello", "tap", "volume", "wake", "screen"}
    assert set().union(*(lits for k, lits in calls if k == "tap")) == targets["tap"]
    assert set().union(*(lits for k, lits in calls if k == "screen")) == targets["screen"]


def test_volume_events_at_most_five_a_second():
    source = (BAR_UI / "input.cpp").read_text(encoding="utf-8")
    interval = int(re.search(r"VOLUME_INTERVAL_MS = (\d+);", source).group(1))
    assert 1000 / interval <= 5


def test_right_half_fonts_and_widgets_are_configured():
    """bar_ui takes the right half's two fonts, and the LVGL widget types it creates in C++ are
    compiled in (ESPHome only builds the widget types the YAML names)."""
    ui = parse(ESPHOME / "ui.yaml")
    fonts = {f["id"] for f in ui["font"]}
    assert ui["bar_ui"]["font_label"] in fonts and ui["bar_ui"]["font_serif"] in fonts
    widgets = {next(iter(w)) for w in ui["lvgl"]["pages"][0]["widgets"]}
    code = "".join(p.read_text(encoding="utf-8") for p in BAR_UI.glob("*.cpp"))
    for widget in ("label", "image", "line"):
        if f"lv_{widget}_create" in code:
            assert widget in widgets, widget


def test_packages_read_no_secret_and_the_device_file_holds_the_network():
    """As the knob: a remote package reads no secret; Wi-Fi, the API key and OTA encryption live in
    the device file. The bench file brings its own network so it still runs alone."""
    for name in ("music-bar.yaml", "hardware.yaml", "protocol.yaml", "ui.yaml"):
        assert "!secret" not in (ESPHOME / name).read_text(encoding="utf-8"), name
    assert "!secret wifi_ssid" in (ESPHOME / "bringup.yaml").read_text(encoding="utf-8")
    assert parse(ESPHOME / "bringup.yaml")["ota"] == [{"platform": "esphome"}]


def test_device_template_renders_the_demo_homes_file():
    """The device template with the demo home's inputs gives the committed file esphome-check
    validates, with bar_id set."""
    from domosenso_render import render_device_files

    comp = REPO / "components" / "music-bar"
    inputs = yaml.safe_load((REPO / "examples/demo-home/inputs/music-bar.yaml").read_text(encoding="utf-8"))
    rendered = dict(render_device_files(comp, inputs))
    committed = {p.name: p.read_text(encoding="utf-8")
                 for p in (REPO / "examples/demo-home/esphome").glob("music-bar-*.yaml")}
    assert rendered and rendered == committed
    for text in rendered.values():
        subs = parse_text(text)["substitutions"]
        assert subs["bar_id"] == "living_room_bar" and "ha_url" not in subs


def test_device_template_requires_bar_id_and_passes_ha_url():
    """Home Assistant ignores events of another bar id, so a device file without one is refused."""
    from domosenso_render import RenderError, render_device_files

    comp = REPO / "components" / "music-bar"
    with pytest.raises(RenderError) as err:
        render_device_files(comp, {"nodes": [{"name": "music-bar-den"}]})
    assert "bar_id" in str(err.value)
    files = dict(render_device_files(comp, {"nodes": [
        {"name": "music-bar-den", "bar_id": "den_bar", "ha_url": "https://ha.example.org"}]}))
    subs = parse_text(files["music-bar-den.yaml"])["substitutions"]
    assert subs == {"name": "music-bar-den", "friendly_name": "music-bar-den", "bar_id": "den_bar",
                    "ha_url": "https://ha.example.org"}
