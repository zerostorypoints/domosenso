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
    manifest = parse(ESPHOME.parent / "component.yaml")
    assert bar["esphome"]["project"] == {"name": "domosenso.music-bar", "version": manifest["version"]}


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



def test_lvgl_rotation_builds_on_an_esp_idf_with_the_ppa_fix():
    """LVGL turns the frame by 90 degrees with the P4's PPA, a blocking call. ESP-IDF before 6.1.1
    (ESPHome 2026.11 builds with 5.5.6) checks its DIG-734 workaround against the unrotated block,
    so for some flush sizes the PPA never signals done: the loop waits forever and the task watchdog
    resets the bar every few minutes (esphome/esphome#23694, espressif/esp-idf#19023)."""
    ui = parse(ESPHOME / "ui.yaml")
    assert ui["lvgl"]["rotation"] in (90, 270)
    framework = parse(ESPHOME / "hardware.yaml")["esp32"]["framework"]
    assert framework["type"] == "esp-idf"
    version = tuple(int(part) for part in str(framework.get("version", "0")).split("."))
    assert version >= (6, 1, 1), framework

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
    for name in ("music-bar.yaml", "hardware.yaml", "protocol.yaml", "ui.yaml", "radar.yaml"):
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



def test_the_radar_is_its_own_package():
    """A bar without a radar builds no UART, no ld2450 and no target sensors: the radar lives in
    radar.yaml, which the bar package does not include; the bench firmware draws it, so it does."""
    for name in ("hardware.yaml", "music-bar.yaml", "protocol.yaml", "ui.yaml"):
        text = (ESPHOME / name).read_text(encoding="utf-8")
        assert "ld2450" not in text and "radar_uart" not in text, name
    radar = parse(ESPHOME / "radar.yaml")
    assert radar["ld2450"]["uart_id"] == "radar_uart"
    assert [u["id"] for u in radar["uart"]] == ["radar_uart"]
    assert "radar" in parse(ESPHOME / "bringup.yaml")["packages"]
    packages = {p["file"]: p for p in yaml.safe_load(
        (REPO / "components/music-bar/component.yaml").read_text(encoding="utf-8"))["artifacts"]["esphome"]["packages"]}
    assert packages["esphome/radar.yaml"].get("feature") == "radar"


@pytest.mark.parametrize("radar", [None, True, False])
def test_device_template_adds_the_radar_package_unless_radar_is_false(radar):
    """The radar is on by default (the README's build has one); `radar: false` leaves it out."""
    from domosenso_render import render_device_files

    node = {"name": "music-bar-den", "bar_id": "den_bar"}
    if radar is not None:
        node["radar"] = radar
    text = dict(render_device_files(REPO / "components" / "music-bar", {"nodes": [node]}))["music-bar-den.yaml"]
    packages = parse_text(text)["packages"]
    assert set(packages) == ({"bar"} if radar is False else {"bar", "radar"})
    assert "radar" not in parse_text(text)["substitutions"]
    if radar is not False:
        assert "components/music-bar/esphome/radar.yaml@music-bar/" in text

@pytest.mark.parametrize("bar_id", ["Living-Room", "living-room", "1bar", "", "a" * 41, 5])
def test_device_template_refuses_a_bar_id_domosenso_frame_would_not_take(bar_id):
    """bar_id is domosenso_frame's `bars:` id (bar_config.SLUG, [a-z][a-z0-9_]{0,39})."""
    from domosenso_render import RenderError, render_device_files

    comp = REPO / "components" / "music-bar"
    with pytest.raises(RenderError) as err:
        render_device_files(comp, {"nodes": [{"name": "music-bar-den", "bar_id": bar_id}]})
    assert "bar_id must match [a-z][a-z0-9_]{0,39}" in str(err.value)
    assert render_device_files(comp, {"nodes": [{"name": "music-bar-den", "bar_id": "a" + "0_" * 19 + "b"}]})


COVER_KEY_CHECK = r"""
#include <cstdio>
#include <string>
%s
int main() {
  const std::string p = "http://ha:8123/api/media_player_proxy/media_player.x";
  int bad = 0;
  bad += cover_key(p + "?token=aaa&cache=111") != cover_key(p + "?token=bbb&cache=111");
  bad += cover_key(p + "?token=aaa&cache=111") == cover_key(p + "?token=aaa&cache=222");
  bad += cover_key(p + "?a=1&token=z&b=2") != p + "?a=1&b=2";
  bad += cover_key(p + "?tokenx=1&token=z") != p + "?tokenx=1";
  bad += cover_key(p + "?token=z") != p;
  bad += cover_key(p) != p;
  std::printf("%%d\n", bad);
  return bad;
}
"""


def _cover_key_source() -> str:
    text = (BAR_UI / "now_playing.cpp").read_text(encoding="utf-8")
    match = re.search(r"// cover-key-begin\n(.*?)// cover-key-end", text, re.S)
    assert match, "cover_key between the cover-key markers in now_playing.cpp"
    return match.group(1)


def test_cover_key_drops_only_the_token():
    """HA's entity_picture is /api/media_player_proxy/<entity>?token=…&cache=<image_hash>: the token
    rotates with the picture unchanged, `cache` changes with the track. The download decision keys
    on the URL without `token` and keeps `cache`; the log shows only the part before `?`."""
    source = _cover_key_source()
    assert 'name != "token"' in source
    text = (BAR_UI / "now_playing.cpp").read_text(encoding="utf-8")
    assert "const std::string key = cover_key(url);" in text
    assert re.search(r'"cover: fetching %s", without_query\(this->cover_key_\)', text)


def test_cover_key_on_the_host(tmp_path):
    import shutil
    import subprocess

    cxx = shutil.which("c++") or shutil.which("g++") or shutil.which("clang++")
    if cxx is None:
        pytest.skip("no host C++ compiler")
    src = tmp_path / "key.cpp"
    src.write_text(COVER_KEY_CHECK % _cover_key_source(), encoding="utf-8")
    subprocess.run([cxx, "-std=c++17", "-o", str(tmp_path / "key"), str(src)], check=True)
    result = subprocess.run([str(tmp_path / "key")], capture_output=True, text=True)
    assert result.returncode == 0 and result.stdout.strip() == "0", result.stdout


def test_ha_base_url_only_from_home_assistant_clients():
    """`esphome logs` connects through the same API: only a client_info of Home Assistant sets the
    cover's base URL (aioesphomeapi's client_info is "Home Assistant <version>" from HA)."""
    protocol = parse(ESPHOME / "protocol.yaml")
    (lam,) = protocol["api"]["on_client_connected"]
    assert lam["lambda"] == "id(bar).client_connected(client_info, client_address);"
    code = (BAR_UI / "bar_ui.cpp").read_text(encoding="utf-8")
    assert 'info.rfind("Home Assistant", 0) == 0' in code


def test_model_version_must_be_the_integer_one():
    code = (BAR_UI / "bar_ui.cpp").read_text(encoding="utf-8")
    assert "v.is<int>() ? v.as<int>() : VERSION_NOT_INTEGER" in code
    assert "root[\"v\"] | 0;" not in code.split("void BarUI::set_model")[1].split("void BarUI::set_values")[0]


def test_radar_sensors_throttled_and_an_emptied_slot_passes():
    """At most 5 values a second, only real changes; the single NaN of an emptied slot is not
    swallowed: no median (it drops NaN and repeats the last position), and the throttle lets NaN through."""
    hw = parse(ESPHOME / "radar.yaml")
    (radar,) = [s for s in hw["sensor"] if s["platform"] == "ld2450"]
    for n in (1, 2, 3):
        target = radar[f"target_{n}"]
        for axis in ("x", "y"):
            assert target[axis]["filters"] == [
                {"exponential_moving_average": {"alpha": 0.4, "send_every": 1}},
                {"throttle_with_priority": {"timeout": "200ms", "value": "nan"}},
                {"delta": 20},
            ], (n, axis)
        assert target["speed"]["filters"] == [
            {"exponential_moving_average": {"alpha": 0.5, "send_every": 1}},
            {"throttle_with_priority": {"timeout": "200ms", "value": "nan"}},
            {"delta": 5},
        ], n


HEADING_SCROLL_CHECK = r"""
#include <cstdint>
#include <cstdio>
#include <string>
%s
int main() {
  int bad = 0;
  const int line = 80;
  bad += heading_scroll_ms(0) != 0 || heading_scroll_y(5000, 0, line) != 0;
  // Three lines beyond the two shown: 1.5 s still, three steps of 0.45 s with 1.5 s rests between,
  // then 2 s on the last two lines.
  bad += heading_scroll_ms(3) != 1500 + 3 * 450 + 2 * 1500 + 2000;
  bad += heading_scroll_y(0, 3, line) != 0 || heading_scroll_y(1499, 3, line) != 0;
  const int mid = heading_scroll_y(1500 + 225, 3, line);
  bad += !(mid < 0 && mid > -line);
  for (int k = 1; k <= 3; k++) {
    const uint32_t rest = 1500 + k * 450 + (k - 1) * 1500;  // a step has just ended
    bad += heading_scroll_y(rest, 3, line) != -k * line;
    bad += heading_scroll_y(rest + 1400, 3, line) != -k * line;
  }
  bad += heading_scroll_y(60000, 3, line) != -3 * line;
  bad += single_spaced("A system with Sub  T/1,  Amp X ") != "A system with Sub T/1, Amp X";
  bad += single_spaced("  ") != "" || single_spaced("") != "" || single_spaced("Amp X200") != "Amp X200";
  std::printf("%%d\n", bad);
  return bad;
}
"""


def _heading_scroll_source() -> str:
    text = (BAR_UI / "rotation.cpp").read_text(encoding="utf-8")
    match = re.search(r"// heading-scroll-begin\n(.*?)// heading-scroll-end", text, re.S)
    assert match, "the heading's scroll timing between the heading-scroll markers in rotation.cpp"
    return match.group(1)


def test_long_heading_scrolls_and_its_turn_waits():
    """A heading longer than two lines is wrapped in full and scrolled inside a two-line clip box,
    not cut with dots; the turn lasts until it has shown its last line, and the footer says so."""
    rotation = (BAR_UI / "rotation.cpp").read_text(encoding="utf-8")
    copy = rotation.split("void RightHalf::copy_")[1].split("void RightHalf::cells_")[0]
    assert "single_spaced(heading_text)" in copy and "single_spaced(eyebrow_text)" in copy
    assert "LV_LABEL_LONG_MODE_WRAP" in copy and "heading_scroll_y(" in copy
    assert "LV_ANIM_REPEAT_INFINITE" in copy  # the held screen shows the heading again
    assert rotation.count("dwell_text(playlist, this->scroll_ms_)") == 4
    bar = (BAR_UI / "bar_ui.cpp").read_text(encoding="utf-8")
    assert "this->playlist_.extend(this->right_view_.take_scroll_ms(), millis());" in bar


def test_heading_scroll_on_the_host(tmp_path):
    import shutil
    import subprocess

    cxx = shutil.which("c++") or shutil.which("g++") or shutil.which("clang++")
    if cxx is None:
        pytest.skip("no host C++ compiler")
    src = tmp_path / "scroll.cpp"
    src.write_text(HEADING_SCROLL_CHECK % _heading_scroll_source(), encoding="utf-8")
    subprocess.run([cxx, "-std=c++17", "-o", str(tmp_path / "scroll"), str(src)], check=True)
    result = subprocess.run([str(tmp_path / "scroll")], capture_output=True, text=True)
    assert result.returncode == 0 and result.stdout.strip() == "0", result.stdout


# --- component drawings (SPEC-063 "Component drawings", amendment 2026-12-10) -------------------

DRAWING_URL_CHECK = r"""
#include <cstdio>
#include <string>
%s
int main() {
  int bad = 0;
  const char *ok[] = {"https://hifisync.com/api/component-drawing/v1/abc", "http://192.0.2.1:8765/a.svg"};
  const char *no[] = {"", "ftp://x/a.svg", "https://", "https:///a.svg", "/api/x.svg", "https://a b/x.svg",
                      "javascript:alert(1)"};
  for (auto u : ok) bad += !esphome::bar_ui::drawing_url_usable(u);
  for (auto u : no) bad += esphome::bar_ui::drawing_url_usable(u);
  bad += esphome::bar_ui::drawing_url_usable("https://h/" + std::string(600, 'a'));
  printf("%%d\n", bad);
  return 0;
}
"""


def _drawing_url_source() -> str:
    text = (BAR_UI / "drawing.h").read_text(encoding="utf-8")
    match = re.search(r"// drawing-url-begin\n(.*?)// drawing-url-end", text, re.S)
    assert match, "drawing_url_usable between the drawing-url markers in drawing.h"
    return "namespace esphome::bar_ui {\n" + match.group(1) + "}\n"


def test_drawing_url_on_the_host(tmp_path):
    import shutil
    import subprocess

    cxx = shutil.which("c++") or shutil.which("g++") or shutil.which("clang++")
    if cxx is None:
        pytest.skip("no host C++ compiler")
    src = tmp_path / "url.cpp"
    src.write_text(DRAWING_URL_CHECK % _drawing_url_source(), encoding="utf-8")
    subprocess.run([cxx, "-std=c++17", "-o", str(tmp_path / "url"), str(src)], check=True)
    result = subprocess.run([str(tmp_path / "url")], capture_output=True, text=True)
    assert result.returncode == 0 and result.stdout.strip() == "0", result.stdout


def test_lvgl_draws_svg_with_thorvg():
    ui = parse(ESPHOME / "ui.yaml")
    flags = set(ui["esphome"]["build_flags"])
    assert {"-DLV_USE_THORVG=1", "-DLV_USE_THORVG_INTERNAL=1", "-DLV_USE_VECTOR_GRAPHIC=1",
            "-DLV_USE_FLOAT=1", "-DLV_USE_MATRIX=1", "-DLV_USE_CANVAS=1"} <= flags
    drawing = (BAR_UI / "drawing.cpp").read_text(encoding="utf-8")
    assert "tvg::SwCanvas::gen()" in drawing and 'picture->load(entry.svg.get(), entry.size, "svg", true)' in drawing
    assert "MALLOC_CAP_SPIRAM" in drawing and "esp_crt_bundle_attach" in drawing


def test_drawing_size_cap_and_box():
    header = (BAR_UI / "drawing.h").read_text(encoding="utf-8")
    assert "MAX_SVG = 64 * 1024" in header
    room = (BAR_UI / "room.h").read_text(encoding="utf-8")
    for name in ("X", "Y", "W", "H"):
        value = re.search(rf"static constexpr int {name} = (\d+);", header).group(1)
        assert f"ROOM_BOX_{name} = {value};" in room, name  # the drawing sits where the top view does


def test_system_page_takes_the_drawing_from_the_model():
    rotation = (BAR_UI / "rotation.cpp").read_text(encoding="utf-8")
    assert 'part.drawing = str_of(c["drawing"]);' in rotation
    system = rotation.split("void RightHalf::render_system_")[1].split("void RightHalf::render_room_")[0]
    # The overview has no drawing; a component's copy narrows only while its drawing is usable.
    assert system.index('this->drawing_->want("");') < system.index("return;")
    assert "this->drawing_->want(url) ? ROOM_COPY_W : FULL_W" in system
    assert "this->cells_(cells, width);" in system
    render = rotation.split("void RightHalf::render(")[1].split("void RightHalf::render_system_")[0]
    assert "playlist.page() != Page::SYSTEM" in render and 'this->drawing_->want("")' in render
    bar = (BAR_UI / "bar_ui.cpp").read_text(encoding="utf-8")
    assert "this->right_view_.set_drawing_urls(drawings);" in bar
    assert "if (this->right_view_.drawing_loop())\n    this->render_right_();" in bar
