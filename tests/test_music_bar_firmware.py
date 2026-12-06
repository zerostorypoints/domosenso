"""The music bar's firmware files (SPEC-063): the protocol's names, the limits, the palette and the
glyphs the fonts must carry. The firmware itself is checked by `esphome config` and `compile`."""
import re
from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parent.parent
ESPHOME = REPO / "components" / "music-bar" / "esphome"
BAR_UI = ESPHOME / "music_bar_components" / "bar_ui"
KNOB_PALETTE = REPO / "components" / "knob" / "esphome" / "knob_components" / "knob_ui" / "palette.h"
MDI_FONT = "https://cdn.jsdelivr.net/npm/@mdi/font@7.4.47/fonts/materialdesignicons-webfont.ttf"


def parse(path: Path) -> dict:
    """A package as plain data: ESPHome tags (`!include`, `!lambda`, `!extend`) read as None."""
    class Loader(yaml.SafeLoader):
        pass
    Loader.add_multi_constructor("!", lambda loader, suffix, node: None)
    return yaml.load(path.read_text(encoding="utf-8"), Loader=Loader)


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
