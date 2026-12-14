"""SPEC-065: media-screen renders with only its required input; every sensor and screen_host are optional."""
from pathlib import Path

import yaml

import domosenso_render as dr

REPO = Path(__file__).resolve().parent.parent
COMP = REPO / "components" / "media-screen"
DEMO_INPUTS = REPO / "examples" / "demo-home" / "inputs" / "media-screen.yaml"


def render(tmp_path, inputs) -> dict:
    out = tmp_path / "out"
    dr.render_component(COMP, inputs, out)
    return {p.name: yaml.safe_load(p.read_text(encoding="utf-8")) for p in out.glob("*.yaml")}


def test_only_the_media_player(tmp_path):
    files = render(tmp_path, {"media_player": "media_player.living_room"})
    settings = files["media-screen-settings.en.yaml"]
    entities = [c["entity"] for c in settings["views"][0]["cards"]]
    assert "input_select.media_screen_layout" in entities
    assert not any(e.startswith(("input_boolean.screen", "binary_sensor.")) for e in entities)
    card = files["dashboard.en.yaml"]["views"][0]["cards"][0]
    assert card["media_player"] == "media_player.living_room" and "spectrum_sensor" not in card


def test_screen_host_adds_its_tiles(tmp_path):
    inputs = yaml.safe_load(DEMO_INPUTS.read_text(encoding="utf-8"))
    files = render(tmp_path, inputs)
    entities = [c["entity"] for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    assert f"input_boolean.{inputs['screen_host']}" in entities
    assert f"binary_sensor.{inputs['screen_host']}_alive" in entities


def test_screen_host_adds_its_content_list(tmp_path):
    inputs = yaml.safe_load(DEMO_INPUTS.read_text(encoding="utf-8"))
    files = render(tmp_path, inputs)
    entities = [c["entity"] for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    assert f"input_select.{inputs['screen_host']}_content" in entities


def test_screen_host_adds_its_brightness(tmp_path):
    inputs = yaml.safe_load(DEMO_INPUTS.read_text(encoding="utf-8"))
    files = render(tmp_path, inputs)
    entities = [c["entity"] for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    assert f"input_number.{inputs['screen_host']}_brightness" in entities

def test_source_logos_reach_the_card(tmp_path):
    files = render(tmp_path, {"media_player": "media_player.x", "source_logos": {"Netflix": "/local/logos/netflix.png"}})
    card = files["dashboard.en.yaml"]["views"][0]["cards"][0]
    assert card["source_logos"] == {"Netflix": "/local/logos/netflix.png"}


def test_settings_offer_the_colour_scheme_not_the_cover_strength(tmp_path):
    files = render(tmp_path, {"media_player": "media_player.x"})
    entities = [c["entity"] for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    assert "input_select.media_screen_background_style" in entities
    assert "input_number.media_screen_background" not in entities
    package = files["package.yaml"]
    assert package["input_select"]["media_screen_background_style"]["name"] == "Media screen colour scheme"
    assert "media_screen_background" in package["input_number"]   # kept: an automation may still set it


def test_screen_content_names_its_prefix_and_views(tmp_path):
    """SPEC-068: a phone finds the helpers and the views that are on from the screen content sensor."""
    files = render(tmp_path, {"media_player": "media_player.x", "prefix": "lr_media"})
    sensors = files["package.yaml"]["template"][0]["sensor"]
    content = next(s for s in sensors if s["unique_id"] == "lr_media_screen_content")
    assert content["attributes"]["prefix"] == "lr_media"
    assert "input_boolean.lr_media_view_" in content["attributes"]["views"]
    assert content["attributes"]["screen_content"] == 1     # the frozen contract is unchanged


def test_listening_sensor_names_what_the_views_read(tmp_path):
    """SPEC-068: sensor.<prefix>_listening names each entity the home set, and no other."""
    files = render(tmp_path, {"media_player": "media_player.x", "hours_week": "sensor.hours_week",
                              "room_level_sensor": "sensor.room_db", "screen_host": "lr_screen",
                              "source_totals": {"Spotify": "sensor.spotify_total"},
                              "source_logos": {"F1 TV": "/local/logos/f1.svg"}})
    sensors = files["package.yaml"]["template"][0]["sensor"]
    listening = next(s for s in sensors if s["unique_id"] == "media_screen_listening")
    a = listening["attributes"]
    assert a["component"] == "media-screen" and a["prefix"] == "media_screen" and a["media_player"] == "media_player.x"
    assert a["hours_week"] == "sensor.hours_week" and a["room_level"] == "sensor.room_db"
    assert a["hearing_week"] == "sensor.media_screen_hearing_week" and a["hearing_dose"] == "sensor.media_screen_sound_dose"
    assert a["screen_power"] == "input_boolean.lr_screen"
    assert a["sources"] == '{{ {"Spotify": "sensor.spotify_total"} }}'
    assert a["logos"] == '{{ {"F1 TV": "/local/logos/f1.svg"} }}'
    assert "tracks_week" not in a and "quality" not in a and "codec" not in a
    assert "sensor.hours_week" in listening["state"]


def test_listening_sensor_without_totals(tmp_path):
    files = render(tmp_path, {"media_player": "media_player.x"})
    sensors = files["package.yaml"]["template"][0]["sensor"]
    listening = next(s for s in sensors if s["unique_id"] == "media_screen_listening")
    assert listening["state"].strip() == "unknown"
    assert set(listening["attributes"]) == {"component", "prefix", "media_player"}


def _package(files):
    return files["package.yaml"] if "package.yaml" in files else next(v for k, v in files.items() if k.startswith("package"))


def test_sound_map_view_only_with_floorplan_area(tmp_path):
    """SPEC-067 Amendment 2: the Sound map view, its helpers and contract entries exist only with floorplan_area."""
    plain = render(tmp_path / "a", {"media_player": "media_player.x"})
    pkg = _package(plain)
    assert "Sound map" not in pkg["input_select"]["media_screen_view"]["options"]
    assert "media_screen_sound_map" not in pkg["input_select"]
    assert "media_screen_view_sound_map" not in pkg["input_boolean"]
    assert "media_screen_sound_live" not in pkg["input_boolean"]
    assert "media_screen_sound_modes_look" not in pkg["input_select"]
    settings = [c["entity"] for c in plain["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    assert not any("sound_map" in e or "sound_octave" in e or "sound_live" in e or "sound_modes" in e for e in settings)
    assert "floorplan_area" not in plain["dashboard.en.yaml"]["views"][0]["cards"][0]


def test_sound_map_view_helpers_contract_and_dashboard(tmp_path):
    files = render(tmp_path, {"media_player": "media_player.x", "floorplan_area": "living_room"})
    pkg = _package(files)
    options = pkg["input_select"]["media_screen_view"]["options"]
    assert options.index("Sound map") == options.index("Listening") + 1 and options[-1] == "Vinyl"
    sm = pkg["input_select"]["media_screen_sound_map"]
    assert sm["options"] == ["Room effect", "Sound level", "Loudness", "Bass", "Band", "Tone", "Live", "Modes"] and "initial" not in sm
    octave = pkg["input_select"]["media_screen_sound_octave"]
    assert octave["options"] == ["31.5 Hz", "63 Hz", "125 Hz", "250 Hz", "500 Hz", "1 kHz", "2 kHz", "4 kHz", "8 kHz", "16 kHz"]
    assert "initial" not in octave, "a choice survives a restart"
    assert "media_screen_view_sound_map" in pkg["input_boolean"]
    assert "media_screen_sound_live" in pkg["input_boolean"]
    sensors = [s for block in pkg["template"] for s in block.get("sensor", [])]
    content = next(s for s in sensors if s["unique_id"] == "media_screen_screen_content")
    assert "sound_map" in content["attributes"]["views"]
    screen = next(s for s in sensors if s["unique_id"] == "media_screen_screen")
    assert "'sound_map'" in screen["attributes"]["screens"] and "mdi:home" in screen["attributes"]["screens"]
    settings = [c["entity"] for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    for e in ["input_boolean.media_screen_view_sound_map", "input_select.media_screen_sound_map",
              "input_select.media_screen_sound_octave", "input_boolean.media_screen_sound_live",
              "input_select.media_screen_sound_modes_look"]:
        assert e in settings
    assert files["dashboard.en.yaml"]["views"][0]["cards"][0]["floorplan_area"] == "living_room"


def test_sound_map_helpers_have_distinct_names(tmp_path):
    pkg = _package(render(tmp_path, {"media_player": "media_player.x", "floorplan_area": "living_room"}))
    names = [pkg["input_boolean"]["media_screen_view_sound_map"]["name"], pkg["input_select"]["media_screen_sound_map"]["name"],
             pkg["input_select"]["media_screen_sound_octave"]["name"], pkg["input_boolean"]["media_screen_sound_live"]["name"],
             pkg["input_select"]["media_screen_sound_modes_look"]["name"]]
    assert len(set(names)) == 5, names


def test_sound_modes_look_helper(tmp_path):
    """SPEC-083: the Modes map's look, Relief first (the default), no initial so a choice survives a restart."""
    pkg = _package(render(tmp_path, {"media_player": "media_player.x", "floorplan_area": "living_room"}))
    look = pkg["input_select"]["media_screen_sound_modes_look"]
    assert look["options"] == ["Relief", "Water", "Wind"] and "initial" not in look


def test_light_or_dark_helper_and_settings_tile(tmp_path):
    files = render(tmp_path, {"media_player": "media_player.x"})
    helper = _package(files)["input_select"]["media_screen_scheme"]
    assert helper["options"] == ["Dark", "Light", "Auto"], "Dark first: a new screen starts as it was"
    assert helper["name"] == "Media screen light or dark"
    entities = [c["entity"] for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    assert "input_select.media_screen_scheme" in entities


def test_colour_boost_reaches_the_card_only_when_set(tmp_path):
    """A pale panel (owner, 2026-12-13): colour_saturation and colour_contrast, in %, go to the deck; 100 or unset adds nothing."""
    plain = render(tmp_path / "a", {"media_player": "media_player.x"})
    card = plain["dashboard.en.yaml"]["views"][0]["cards"][0]
    assert not {"colour_saturation", "colour_contrast", "colour_gamma"} & set(card)
    boosted = render(tmp_path / "b", {"media_player": "media_player.x", "colour_saturation": 130, "colour_contrast": 108, "colour_gamma": 130})
    card = boosted["dashboard.en.yaml"]["views"][0]["cards"][0]
    assert (card["colour_saturation"], card["colour_contrast"], card["colour_gamma"]) == (130, 108, 130)


def test_neutral_text_reaches_the_card_only_when_chosen(tmp_path):
    """text_tint neutral (owner, 2026-12-13): the text greys without the cover's hue; cover, the default, adds nothing."""
    plain = render(tmp_path / "a", {"media_player": "media_player.x"})
    assert "text_tint" not in plain["dashboard.en.yaml"]["views"][0]["cards"][0]
    neutral = render(tmp_path / "b", {"media_player": "media_player.x", "text_tint": "neutral"})
    assert neutral["dashboard.en.yaml"]["views"][0]["cards"][0]["text_tint"] == "neutral"


def test_genres_view_only_with_genre_lookup(tmp_path):
    """The Genres view (2026-12-13): its option, switch, contract entry and settings tile only with genre_lookup."""
    plain = _package(render(tmp_path / "a", {"media_player": "media_player.x"}))
    assert "Genres" not in plain["input_select"]["media_screen_view"]["options"]
    assert "media_screen_view_genres" not in plain["input_boolean"]
    files = render(tmp_path / "b", {"media_player": "media_player.x", "genre_lookup": "musicbrainz", "floorplan_area": "living_room"})
    pkg = _package(files)
    options = pkg["input_select"]["media_screen_view"]["options"]
    assert options[options.index("Listening") + 1:options.index("Listening") + 3] == ["Genres", "Sound map"]
    assert "media_screen_view_genres" in pkg["input_boolean"]
    sensors = [s for block in pkg["template"] for s in block.get("sensor", [])]
    content = next(s for s in sensors if s["unique_id"] == "media_screen_screen_content")
    assert "genres" in content["attributes"]["views"]
    screen = next(s for s in sensors if s["unique_id"] == "media_screen_screen")
    assert "'genres'" in screen["attributes"]["screens"]
    settings = [c["entity"] for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    assert "input_boolean.media_screen_view_genres" in settings


def test_live_feed_reaches_the_deck_only_when_set(tmp_path):
    """SPEC-084: the relay's address goes to the deck; null leaves the key out."""
    on = render(tmp_path / "a", {"media_player": "media_player.x", "live_feed": "http://screen.local:8124"})
    assert on["dashboard.en.yaml"]["views"][0]["cards"][0]["live_feed"] == "http://screen.local:8124"
    off = render(tmp_path / "b", {"media_player": "media_player.x"})
    assert "live_feed" not in off["dashboard.en.yaml"]["views"][0]["cards"][0]


def test_rhythm_view_only_with_live_feed(tmp_path):
    """SPEC-085: the Rhythm view's option (after Sound), switch, contract entries and settings tile only with live_feed."""
    plain = render(tmp_path / "a", {"media_player": "media_player.x"})
    pkg = _package(plain)
    assert "Rhythm" not in pkg["input_select"]["media_screen_view"]["options"]
    assert "media_screen_view_rhythm" not in pkg["input_boolean"]
    assert not any("rhythm" in c.get("entity", "") for c in plain["media-screen-settings.en.yaml"]["views"][0]["cards"])
    files = render(tmp_path / "b", {"media_player": "media_player.x", "live_feed": "http://screen.local:8124",
                                    "genre_lookup": "musicbrainz", "floorplan_area": "living_room", "display_lag_ms": 40})
    pkg = _package(files)
    options = pkg["input_select"]["media_screen_view"]["options"]
    assert options == ["Now playing", "Lyrics", "Room", "Sound", "Rhythm", "Listening", "Genres", "Sound map", "Vinyl"]
    switch = pkg["input_boolean"]["media_screen_view_rhythm"]
    assert switch["name"] == "Media screen rhythm" and "initial" not in switch
    sensors = [s for block in pkg["template"] for s in block.get("sensor", [])]
    content = next(s for s in sensors if s["unique_id"] == "media_screen_screen_content")
    assert "rhythm" in content["attributes"]["views"]
    screen = next(s for s in sensors if s["unique_id"] == "media_screen_screen")
    assert "'rhythm'" in screen["attributes"]["screens"]
    settings = [c["entity"] for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    switches = [e for e in settings if e.startswith("input_boolean.media_screen_view_")]
    assert switches.index("input_boolean.media_screen_view_rhythm") == switches.index("input_boolean.media_screen_view_sound") + 1
    card = files["dashboard.en.yaml"]["views"][0]["cards"][0]
    assert card["display_lag_ms"] == 40
    assert "display_lag_ms" not in plain["dashboard.en.yaml"]["views"][0]["cards"][0]
