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
    """SPEC-087: the Modes map's look, Relief first (the default), no initial so a choice survives a restart."""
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
    assert options[options.index("Listening") + 1:options.index("Listening") + 4] == ["Evening", "Genres", "Sound map"]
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


def test_room_source_reaches_the_deck_only_when_off(tmp_path):
    """SPEC-093: the room source is the deck's default with live_feed; only false reaches the card."""
    on = render(tmp_path / "a", {"media_player": "media_player.x", "live_feed": "http://screen.local:8124"})
    assert "room_source" not in on["dashboard.en.yaml"]["views"][0]["cards"][0]
    off = render(tmp_path / "b", {"media_player": "media_player.x", "live_feed": "http://screen.local:8124",
                                  "room_source": False})
    assert off["dashboard.en.yaml"]["views"][0]["cards"][0]["room_source"] is False
    alone = render(tmp_path / "c", {"media_player": "media_player.x", "room_source": False})
    assert "room_source" not in alone["dashboard.en.yaml"]["views"][0]["cards"][0]


def test_rhythm_view_only_with_live_feed(tmp_path):
    """SPEC-085: the Rhythm view's option (after Sound), switch, contract entries and settings tile only with live_feed."""
    plain = render(tmp_path / "a", {"media_player": "media_player.x"})
    pkg = _package(plain)
    assert "Rhythm" not in pkg["input_select"]["media_screen_view"]["options"]
    assert "Spectrum" not in pkg["input_select"]["media_screen_view"]["options"]
    assert "media_screen_view_rhythm" not in pkg["input_boolean"]
    assert not any("rhythm" in c.get("entity", "") for c in plain["media-screen-settings.en.yaml"]["views"][0]["cards"])
    files = render(tmp_path / "b", {"media_player": "media_player.x", "live_feed": "http://screen.local:8124",
                                    "genre_lookup": "musicbrainz", "floorplan_area": "living_room", "display_lag_ms": 40})
    pkg = _package(files)
    options = pkg["input_select"]["media_screen_view"]["options"]
    assert options == MOOD_ORDER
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
    # SPEC-089: Spectrum right after Rhythm, with the same feed
    assert switches.index("input_boolean.media_screen_view_spectrum") == switches.index("input_boolean.media_screen_view_rhythm") + 1
    assert pkg["input_boolean"]["media_screen_view_spectrum"]["name"] == "Media screen spectrum"
    assert "spectrum" in content["attributes"]["views"]
    card = files["dashboard.en.yaml"]["views"][0]["cards"][0]
    assert card["display_lag_ms"] == 40
    assert "display_lag_ms" not in plain["dashboard.en.yaml"]["views"][0]["cards"][0]


# --- SPEC-086: the mood views (Mood, Evening) --------------------------------------------------------

MOOD_ORDER = ["Now playing", "Lyrics", "Room", "Sound", "Rhythm", "Spectrum", "Mood", "Listening", "Evening", "Genres", "Sound map", "Vinyl"]
FULL = {"media_player": "media_player.x", "live_feed": "http://screen.local:8124", "genre_lookup": "musicbrainz",
        "floorplan_area": "living_room"}


def _sensors(pkg):
    return [s for block in pkg["template"] for s in block.get("sensor", [])]


def test_mood_views_with_genre_lookup(tmp_path):
    """SPEC-086 §2: Mood before Listening, Evening after it; switches, contract entries, settings rows."""
    files = render(tmp_path, FULL)
    pkg = _package(files)
    assert pkg["input_select"]["media_screen_view"]["options"] == MOOD_ORDER
    for view, label in [("mood", "Media screen mood"), ("evening", "Media screen evening")]:
        switch = pkg["input_boolean"][f"media_screen_view_{view}"]
        assert switch["name"] == label and "initial" not in switch
    assert pkg["input_boolean"]["media_screen_view_mood"]["icon"] == "mdi:palette-swatch"
    assert pkg["input_boolean"]["media_screen_view_evening"]["icon"] == "mdi:weather-night"
    sensors = _sensors(pkg)
    screen = next(s for s in sensors if s["unique_id"] == "media_screen_screen")
    # the knob draws only components/knob/icons.yaml's icons: the contract's differs from the switch's
    assert "'id': 'mood', 'label': 'Mood', 'icon': 'mdi:candle'" in screen["attributes"]["screens"]
    assert "'id': 'evening', 'label': 'Evening', 'icon': 'mdi:weather-night'" in screen["attributes"]["screens"]
    content = next(s for s in sensors if s["unique_id"] == "media_screen_screen_content")
    assert '"mood", "listening", "evening"' in content["attributes"]["views"]
    evening = next(s for s in sensors if s["unique_id"] == "media_screen_evening")
    assert evening["default_entity_id"] == "sensor.media_screen_evening"
    assert set(evening["attributes"]) == {"date", "tracks", "current"}
    assert pkg["recorder"]["exclude"]["entities"] == ["sensor.media_screen_evening"]
    settings = [c["entity"] for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    switches = [e.removeprefix("input_boolean.media_screen_view_") for e in settings if e.startswith("input_boolean.media_screen_view_")]
    assert switches == ["now_playing", "lyrics", "room", "sound", "rhythm", "spectrum", "mood", "listening", "evening", "genres", "sound_map", "vinyl"]


def test_evening_sensor_triggers(tmp_path):
    """Every minute, and on the player's state (not every attribute), title and artist."""
    pkg = _package(render(tmp_path, FULL))
    block = next(b for b in pkg["template"] if any(s.get("unique_id") == "media_screen_evening" for s in b.get("sensor", [])))
    triggers = block["trigger"]
    assert {"trigger": "time_pattern", "minutes": "/1", "id": "minute"} in triggers
    states = [t for t in triggers if t["trigger"] == "state"]
    assert all(t["entity_id"] == "media_player.x" for t in states)
    assert any("attribute" not in t and "to" in t and t["to"] is None for t in states), "state only, not every attribute"
    assert {t.get("attribute") for t in states} == {None, "media_title", "media_artist"}


def test_no_mood_views_when_switched_off(tmp_path):
    files = render(tmp_path, {**FULL, "mood_views": False})
    pkg = _package(files)
    options = pkg["input_select"]["media_screen_view"]["options"]
    assert "Mood" not in options and "Evening" not in options
    assert "media_screen_view_mood" not in pkg["input_boolean"] and "media_screen_view_evening" not in pkg["input_boolean"]
    assert not any(s.get("unique_id") == "media_screen_evening" for s in _sensors(pkg))
    assert "recorder" not in pkg
    settings = [c["entity"] for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    assert not any(e.endswith(("_view_mood", "_view_evening")) for e in settings)


def test_no_mood_views_without_a_source(tmp_path):
    """Neither genre_lookup musicbrainz nor energy_sensor: nothing to colour by."""
    files = render(tmp_path, {"media_player": "media_player.x", "live_feed": "http://screen.local:8124"})
    pkg = _package(files)
    options = pkg["input_select"]["media_screen_view"]["options"]
    assert "Mood" not in options and "Evening" not in options
    assert not any(s.get("unique_id") == "media_screen_evening" for s in _sensors(pkg))
    assert "recorder" not in pkg


def test_energy_sensor_alone_renders_the_views_and_reaches_the_deck(tmp_path):
    files = render(tmp_path, {"media_player": "media_player.x", "energy_sensor": "sensor.live_sound_energy"})
    pkg = _package(files)
    options = pkg["input_select"]["media_screen_view"]["options"]
    assert options == ["Now playing", "Lyrics", "Room", "Sound", "Mood", "Listening", "Evening", "Vinyl"]
    card = files["dashboard.en.yaml"]["views"][0]["cards"][0]
    assert card["energy_sensor"] == "sensor.live_sound_energy"
    assert "evening_strip" not in card
    strip = render(tmp_path / "b", {"media_player": "media_player.x", "energy_sensor": "sensor.e", "evening_strip": True})
    assert strip["dashboard.en.yaml"]["views"][0]["cards"][0]["evening_strip"] is True
    plain = render(tmp_path / "c", {"media_player": "media_player.x"})
    assert "energy_sensor" not in plain["dashboard.en.yaml"]["views"][0]["cards"][0]


def test_view_names_translated():
    import json
    for lang, mood, evening in [("en", "Mood", "Evening"), ("de", "Stimmung", "Abend"), ("pl", "Nastrój", "Wieczór")]:
        t = json.loads((COMP / "translations" / f"{lang}.json").read_text(encoding="utf-8"))
        views = t["card"]["views"]
        assert views["mood"]["name"] == mood and views["evening"]["name"] == evening


# --- sensor.<p>_evening, run the way Home Assistant runs a trigger-based template sensor ---------------

from datetime import datetime, timedelta, timezone  # noqa: E402
from types import SimpleNamespace  # noqa: E402

from test_notices_hub import entity, run  # noqa: E402

LOCAL = timezone(timedelta(hours=1))
PLAYER, GENRE, ENERGY = "media_player.x", "sensor.media_screen_genre", "sensor.live_sound_energy"


def _evening(tmp_path, **inputs):
    pkg = _package(render(tmp_path, {**FULL, "energy_sensor": ENERGY, **inputs}))
    for block in pkg["template"]:
        for sensor in block.get("sensor", []):
            if sensor.get("unique_id") == "media_screen_evening":
                return block, sensor
    raise KeyError("media_screen_evening")


def _world(state="playing", title="Song", artist="Artist", album="Album", genre_album="Album",
           genres=("jazz", "soul", "funk", "blues"), energy="50"):
    return {
        PLAYER: (state, {"media_title": title, "media_artist": artist, "media_album_name": album}),
        GENRE: ((genres or ["unknown"])[0], {"album": genre_album, "genres": list(genres)}),
        ENERGY: (energy, {}),
    }


def _step(sensor_def, this, at, world, trigger="minute"):
    block, sensor = sensor_def
    result = run(block, sensor, SimpleNamespace(platform="time_pattern" if trigger == "minute" else "state", id=trigger),
                 this, now=at, states=world)
    assert result.state == str(len(result.attributes["tracks"]))
    return result


def _at(day, hour, minute):
    return datetime(2026, 12, day, hour, minute, tzinfo=LOCAL)


def test_evening_a_track_counts_its_minutes_and_energy(tmp_path):
    s = _evening(tmp_path)
    this = _step(s, entity(), _at(14, 20, 0), _world(), trigger="change")
    cur = this.attributes["current"]
    assert (cur["title"], cur["artist"], cur["minutes"], cur["energy_n"]) == ("Song", "Artist", 0, 0)
    assert cur["start"] == "2026-12-14T20:00:00+01:00"
    assert this.attributes["date"] == "2026-12-14" and this.attributes["tracks"] == []
    this = _step(s, this, _at(14, 20, 1), _world(energy="40"))
    this = _step(s, this, _at(14, 20, 2), _world(energy="60"))
    cur = this.attributes["current"]
    assert (cur["minutes"], cur["energy_sum"], cur["energy_n"]) == (2, 100.0, 2)
    assert cur["genres"] == ["jazz", "soul", "funk"], "the first 3"
    this = _step(s, this, _at(14, 20, 2), _world(title="Next"), trigger="change")
    assert this.state == "1"
    assert this.attributes["tracks"] == [{"start": "2026-12-14T20:00:00+01:00", "minutes": 2,
                                          "genres": ["jazz", "soul", "funk"], "energy": 50.0}]
    assert this.attributes["current"]["title"] == "Next" and this.attributes["current"]["minutes"] == 0


def test_evening_stale_album_keeps_genres_empty(tmp_path):
    """Review focus 1: the genre sensor still holds the previous album: no genres until it matches."""
    s = _evening(tmp_path)
    this = _step(s, entity(), _at(14, 20, 0), _world(album="New", genre_album="Old"), trigger="change")
    this = _step(s, this, _at(14, 20, 1), _world(album="New", genre_album="Old"))
    assert this.attributes["current"]["genres"] == []
    this = _step(s, this, _at(14, 20, 2), _world(album="New", genre_album="New", genres=("rock",)))
    assert this.attributes["current"]["genres"] == ["rock"]
    # a track without an album name never matches
    this = _step(s, entity(), _at(14, 20, 0), _world(album="", genre_album=""), trigger="change")
    this = _step(s, this, _at(14, 20, 1), _world(album="", genre_album=""))
    assert this.attributes["current"]["genres"] == []


def test_evening_missing_energy_gives_a_null_mean(tmp_path):
    """Review focus 2: unknown or unavailable energy adds no reading; no reading -> energy null, not 0."""
    s = _evening(tmp_path)
    this = _step(s, entity(), _at(14, 20, 0), _world(energy="unknown"), trigger="change")
    this = _step(s, this, _at(14, 20, 1), _world(energy="unknown"))
    this = _step(s, this, _at(14, 20, 2), _world(energy="unavailable"))
    assert this.attributes["current"]["energy_n"] == 0
    this = _step(s, this, _at(14, 20, 2), _world(state="idle"), trigger="change")
    assert this.attributes["tracks"][0]["energy"] is None
    assert this.attributes["current"] is None


def test_evening_without_energy_sensor_gives_null(tmp_path):
    s = _evening(tmp_path / "x", energy_sensor=None)
    world = _world()
    this = _step(s, entity(), _at(14, 20, 0), world, trigger="change")
    this = _step(s, this, _at(14, 20, 1), world)
    this = _step(s, this, _at(14, 20, 2), _world(state="off"), trigger="change")
    assert this.attributes["tracks"][0]["energy"] is None and this.attributes["tracks"][0]["minutes"] == 1


def test_evening_date_0130_belongs_to_yesterday(tmp_path):
    """Review focus 3: past midnight it is still yesterday's evening; from 04:00 a new one, emptied."""
    s = _evening(tmp_path)
    this = _step(s, entity(), _at(13, 23, 58), _world(), trigger="change")
    this = _step(s, this, _at(13, 23, 59), _world())
    this = _step(s, this, _at(14, 0, 0), _world())
    this = _step(s, this, _at(14, 1, 30), _world(title="Late"), trigger="change")
    assert this.attributes["date"] == "2026-12-13"
    assert [t["minutes"] for t in this.attributes["tracks"]] == [2]
    this = _step(s, this, _at(14, 1, 31), _world(title="Late"))
    this = _step(s, this, _at(14, 4, 0), _world(state="idle"), trigger="change")
    assert this.attributes["date"] == "2026-12-14"
    assert this.attributes["tracks"] == [] and this.state == "0"


def test_evening_pause_adds_nothing_and_closes_nothing(tmp_path):
    """Review focus 4: paused keeps the current track open without minutes; playing again continues it."""
    s = _evening(tmp_path)
    this = _step(s, entity(), _at(14, 20, 0), _world(), trigger="change")
    this = _step(s, this, _at(14, 20, 1), _world())
    this = _step(s, this, _at(14, 20, 1), _world(state="paused"), trigger="change")
    for m in (2, 3, 4):
        this = _step(s, this, _at(14, 20, m), _world(state="paused", energy="90"))
    cur = this.attributes["current"]
    assert (cur["title"], cur["minutes"], cur["energy_n"]) == ("Song", 1, 1)
    assert this.attributes["tracks"] == []
    this = _step(s, this, _at(14, 20, 4), _world(), trigger="change")
    this = _step(s, this, _at(14, 20, 5), _world())
    cur = this.attributes["current"]
    assert (cur["start"], cur["minutes"]) == ("2026-12-14T20:00:00+01:00", 2)


def test_evening_short_tracks_are_dropped_and_a_missed_change_is_caught(tmp_path):
    """A track under a minute is not kept; a title change seen only at the next minute still closes it."""
    s = _evening(tmp_path)
    this = _step(s, entity(), _at(14, 20, 0), _world(), trigger="change")
    this = _step(s, this, _at(14, 20, 0), _world(title="Skip"), trigger="change")
    assert this.attributes["tracks"] == [] and this.attributes["current"]["title"] == "Skip"
    this = _step(s, this, _at(14, 20, 1), _world(title="Skip"))
    this = _step(s, this, _at(14, 20, 2), _world(title="Missed"))   # no change trigger fired
    assert [t["minutes"] for t in this.attributes["tracks"]] == [1]
    assert this.attributes["current"]["title"] == "Missed"


def test_evening_keeps_at_most_60_tracks(tmp_path):
    s = _evening(tmp_path)
    old = [{"start": "2026-12-14T18:00:00+01:00", "minutes": n + 1, "genres": [], "energy": None} for n in range(60)]
    cur = {"start": "2026-12-14T21:00:00+01:00", "title": "Song", "artist": "Artist", "minutes": 3,
           "genres": [], "energy_sum": 0, "energy_n": 0}
    this = entity("60", {"date": "2026-12-14", "tracks": old, "current": cur})
    this = _step(s, this, _at(14, 21, 3), _world(title="Next"), trigger="change")
    tracks = this.attributes["tracks"]
    assert len(tracks) == 60 and tracks[0]["minutes"] == 2 and tracks[-1]["minutes"] == 3


def test_evening_first_minute_counts_only_the_seconds_played(tmp_path):
    """A track counts from 1 minute played: the first tick adds only the seconds since its start."""
    s = _evening(tmp_path)
    at = lambda m, sec: datetime(2026, 12, 14, 20, m, sec, tzinfo=LOCAL)  # noqa: E731
    this = _step(s, entity(), at(0, 50), _world(), trigger="change")
    this = _step(s, this, at(1, 0), _world())
    assert this.attributes["current"]["minutes"] == 0.2
    this = _step(s, this, at(1, 10), _world(title="Next"), trigger="change")
    assert this.attributes["tracks"] == [], "a skip of 20 s is not kept"
    this = _step(s, this, at(2, 0), _world(title="Next"))
    this = _step(s, this, at(3, 0), _world(title="Next"))
    this = _step(s, this, at(3, 5), _world(title="Third"), trigger="change")
    assert [t["minutes"] for t in this.attributes["tracks"]] == [1.9], "0.2 + 1 + the 5 s after the last tick"
    # opened at :50, closed two ticks later: 0.2 + 1 + the 30 s after the last tick
    this = _step(s, entity(), at(0, 50), _world(), trigger="change")
    this = _step(s, this, at(1, 0), _world())
    this = _step(s, this, at(2, 0), _world())
    this = _step(s, this, at(2, 30), _world(state="idle"), trigger="change")
    assert [t["minutes"] for t in this.attributes["tracks"]] == [1.7]


def test_evening_close_adds_the_seconds_after_the_last_tick(tmp_path):
    """Review (final): a closing track keeps the seconds it played after the last minute tick."""
    s = _evening(tmp_path)
    at = lambda m, sec: datetime(2026, 12, 14, 20, m, sec, tzinfo=LOCAL)  # noqa: E731
    # 0:50 -> 1:10: 0.2 + 0.2, still a skip
    this = _step(s, entity(), at(0, 50), _world(), trigger="change")
    this = _step(s, this, at(1, 0), _world())
    this = _step(s, this, at(1, 10), _world(title="Next"), trigger="change")
    assert this.attributes["tracks"] == []
    # a 70 s track, 0:30 -> 1:40: 0.5 + 0.7, kept
    this = _step(s, entity(), at(0, 30), _world(), trigger="change")
    this = _step(s, this, at(1, 0), _world())
    this = _step(s, this, at(1, 40), _world(title="Next"), trigger="change")
    assert [t["minutes"] for t in this.attributes["tracks"]] == [1.2]
    # opened and closed between two ticks: only the seconds since its start
    this = _step(s, entity(), at(0, 5), _world(), trigger="change")
    this = _step(s, this, at(0, 50), _world(state="idle"), trigger="change")
    assert this.attributes["tracks"] == [] and this.attributes["current"] is None
    # a change caught only by the tick adds nothing extra
    this = _step(s, entity(), at(0, 0), _world(), trigger="change")
    this = _step(s, this, at(1, 0), _world())
    this = _step(s, this, at(2, 0), _world(title="Missed"))
    assert [t["minutes"] for t in this.attributes["tracks"]] == [1]


def test_evening_close_while_paused_adds_no_tail(tmp_path):
    """A paused track's tail is not playing time: closed from pause, it keeps only its ticks."""
    s = _evening(tmp_path)
    at = lambda m, sec: datetime(2026, 12, 14, 20, m, sec, tzinfo=LOCAL)  # noqa: E731
    this = _step(s, entity(), at(0, 0), _world(), trigger="change")
    this = _step(s, this, at(1, 0), _world())
    this = _step(s, this, at(1, 5), _world(state="paused"), trigger="change")
    this = _step(s, this, at(1, 50), _world(state="idle"), trigger="change")
    assert [t["minutes"] for t in this.attributes["tracks"]] == [1]
    # playing again clears the pause: the tail counts once more
    this = _step(s, entity(), at(0, 0), _world(), trigger="change")
    this = _step(s, this, at(1, 0), _world())
    this = _step(s, this, at(1, 5), _world(state="paused"), trigger="change")
    this = _step(s, this, at(1, 10), _world(), trigger="change")
    this = _step(s, this, at(1, 40), _world(state="idle"), trigger="change")
    assert [t["minutes"] for t in this.attributes["tracks"]] == [1.7]


def test_evening_genres_fall_back_to_the_state_like_the_mood_view(tmp_path):
    """Review (final): the same list lib/mood.js genresFromSensor gives: first 3, else the state."""
    s = _evening(tmp_path)
    world = _world()
    world[GENRE] = ("chanson", {"album": "Album", "genres": []})
    this = _step(s, entity(), _at(14, 20, 0), world, trigger="change")
    assert this.attributes["current"]["genres"] == ["chanson"]
    world[GENRE] = ("unknown", {"album": "Album", "genres": []})
    this = _step(s, entity(), _at(14, 20, 0), world, trigger="change")
    assert this.attributes["current"]["genres"] == []


def test_evening_numeric_album_names_match(tmp_path):
    """Home Assistant parses an album named "1989" to a number: compared as text."""
    s = _evening(tmp_path)
    world = _world(album="1989", genres=("pop",))
    world[GENRE] = ("pop", {"album": 1989, "genres": ["pop"]})
    this = _step(s, entity(), _at(14, 20, 0), world, trigger="change")
    assert this.attributes["current"]["genres"] == ["pop"]
    world[PLAYER] = ("playing", {"media_title": "Song", "media_artist": "Artist", "media_album_name": 1989})
    world[GENRE] = ("pop", {"album": "1989", "genres": ["pop"]})
    this = _step(s, entity(), _at(14, 20, 0), world, trigger="change")
    assert this.attributes["current"]["genres"] == ["pop"]


def test_evening_a_track_opened_by_the_tick_starts_at_zero(tmp_path):
    s = _evening(tmp_path)
    this = _step(s, entity(), datetime(2026, 12, 14, 20, 1, 0, tzinfo=LOCAL), _world())
    assert this.attributes["current"]["minutes"] == 0


# --- SPEC-088: the Boomy notes view ------------------------------------------------------------------

def test_boomy_view_only_with_boomy_sensor(tmp_path):
    """SPEC-088 §3: the view's option after Rhythm (or Sound), switch, settings tile and the deck's key only with boomy_sensor."""
    plain = render(tmp_path / "a", {"media_player": "media_player.x"})
    pkg = _package(plain)
    assert "Boomy notes" not in pkg["input_select"]["media_screen_view"]["options"]
    assert "media_screen_view_boomy" not in pkg["input_boolean"]
    assert "boomy_sensor" not in plain["dashboard.en.yaml"]["views"][0]["cards"][0]
    files = render(tmp_path / "b", {**FULL, "boomy_sensor": "sensor.live_sound_boomy_notes"})
    pkg = _package(files)
    options = pkg["input_select"]["media_screen_view"]["options"]
    assert options == MOOD_ORDER[:6] + ["Boomy notes"] + MOOD_ORDER[6:]
    assert pkg["input_boolean"]["media_screen_view_boomy"]["name"] == "Media screen boomy notes"
    content = next(s for s in _sensors(pkg) if s["unique_id"] == "media_screen_screen_content")
    assert "boomy" in content["attributes"]["views"]
    settings = [c["entity"] for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    switches = [e for e in settings if e.startswith("input_boolean.media_screen_view_")]
    assert switches.index("input_boolean.media_screen_view_boomy") == switches.index("input_boolean.media_screen_view_spectrum") + 1
    assert files["dashboard.en.yaml"]["views"][0]["cards"][0]["boomy_sensor"] == "sensor.live_sound_boomy_notes"
    no_feed = _package(render(tmp_path / "c", {"media_player": "media_player.x", "boomy_sensor": "sensor.b"}))
    assert no_feed["input_select"]["media_screen_view"]["options"][:5] == ["Now playing", "Lyrics", "Room", "Sound", "Boomy notes"]


# --- SPEC-090: the Room curve view ------------------------------------------------------------------

def test_room_curve_view_only_with_room_curve_sensor(tmp_path):
    """SPEC-090: the view's option right after Boomy notes, switch, settings tile and the deck's keys only with room_curve_sensor."""
    plain = render(tmp_path / "a", {"media_player": "media_player.x", "room_curve_board": "aa:bb:cc:dd:ee:12"})
    pkg = _package(plain)
    assert "Room curve" not in pkg["input_select"]["media_screen_view"]["options"]
    assert "media_screen_view_room_curve" not in pkg["input_boolean"]
    assert "room_curve_sensor" not in plain["dashboard.en.yaml"]["views"][0]["cards"][0]
    settings = [c["entity"] for c in plain["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    assert "input_boolean.media_screen_view_room_curve" not in settings
    files = render(tmp_path / "b", {**FULL, "boomy_sensor": "sensor.live_sound_boomy_notes",
                                    "room_curve_sensor": "sensor.live_sound_room_curve", "room_curve_board": "aa:bb:cc:dd:ee:12"})
    pkg = _package(files)
    options = pkg["input_select"]["media_screen_view"]["options"]
    assert options == MOOD_ORDER[:6] + ["Boomy notes", "Room curve"] + MOOD_ORDER[6:]
    assert pkg["input_boolean"]["media_screen_view_room_curve"]["name"] == "Media screen room curve"
    assert "initial" not in pkg["input_boolean"]["media_screen_view_room_curve"], "starts off, as Boomy notes"
    content = next(s for s in _sensors(pkg) if s["unique_id"] == "media_screen_screen_content")
    assert "room_curve" in content["attributes"]["views"]
    settings = [c.get("entity", "") for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    switches = [e for e in settings if e.startswith("input_boolean.media_screen_view_")]
    assert switches.index("input_boolean.media_screen_view_room_curve") == switches.index("input_boolean.media_screen_view_boomy") + 1
    card = files["dashboard.en.yaml"]["views"][0]["cards"][0]
    assert card["room_curve_sensor"] == "sensor.live_sound_room_curve"
    assert card["room_curve_board"] == "aa:bb:cc:dd:ee:12"
    # without Boomy notes or the live feed: where Boomy notes would be, after Sound
    alone = _package(render(tmp_path / "c", {"media_player": "media_player.x", "room_curve_sensor": "sensor.r"}))
    assert alone["input_select"]["media_screen_view"]["options"][:5] == ["Now playing", "Lyrics", "Room", "Sound", "Room curve"]


# --- SPEC-091: the Room curve's before and after -----------------------------------------------------

def test_room_curve_compare_buttons_only_with_room_curve_sensor(tmp_path):
    """SPEC-091: Mark before and End comparison, with the help line, after the view switches; the ids for Pocket."""
    plain = render(tmp_path / "a", {"media_player": "media_player.x"})
    assert "input_button" not in str(plain["media-screen-settings.en.yaml"])
    listening = next(s for s in _sensors(_package(plain)) if s["unique_id"] == "media_screen_listening")
    assert "room_curve_mark" not in listening["attributes"]
    files = render(tmp_path / "b", {"media_player": "media_player.x", "room_curve_sensor": "sensor.live_sound_room_curve"})
    cards = files["media-screen-settings.en.yaml"]["views"][0]["cards"]
    at = [c.get("entity") for c in cards].index("input_boolean.media_screen_view_room_curve")
    help_, mark, clear = (c for c in cards if c["type"] in ("markdown", "button"))
    assert cards.index(help_) > at
    assert help_["content"] == "Mark, then change the room. Do not move the reference board."
    assert (mark["name"], mark["entity"]) == ("Mark before", "input_button.live_sound_room_curve_mark")
    assert (clear["name"], clear["entity"]) == ("End comparison", "input_button.live_sound_room_curve_clear")
    for card in (mark, clear):
        assert card["tap_action"] == {"action": "perform-action", "perform_action": "input_button.press", "target": {"entity_id": card["entity"]}}
    pl = [c for c in files["media-screen-settings.pl.yaml"]["views"][0]["cards"] if c["type"] == "button"]
    assert [c["name"] for c in pl] == ["Zaznacz przed", "Zakończ porównanie"]
    listening = next(s for s in _sensors(_package(files)) if s["unique_id"] == "media_screen_listening")
    assert listening["attributes"]["room_curve_mark"] == "input_button.live_sound_room_curve_mark"
    assert listening["attributes"]["room_curve_clear"] == "input_button.live_sound_room_curve_clear"


# --- SPEC-092: the Track landscape, the track footer, the volume automation and the fingerprints ---------

import base64  # noqa: E402

import test_notices_hub as hub  # noqa: E402

LANDSCAPE = "sensor.live_sound_landscape"


def test_track_landscape_view_only_with_landscape_sensor(tmp_path):
    """SPEC-092 §5: the option after Rhythm and Spectrum (or Sound), before Boomy notes; switch, settings tile, the deck's key."""
    plain = render(tmp_path / "a", {"media_player": "media_player.x"})
    pkg = _package(plain)
    assert "Track landscape" not in pkg["input_select"]["media_screen_view"]["options"]
    assert "media_screen_view_track_landscape" not in pkg["input_boolean"]
    assert "landscape_sensor" not in plain["dashboard.en.yaml"]["views"][0]["cards"][0]
    assert not any(a.get("id") == "media_screen_landscape_volume" for a in pkg.get("automation", []))
    files = render(tmp_path / "b", {**FULL, "boomy_sensor": "sensor.b", "landscape_sensor": LANDSCAPE})
    pkg = _package(files)
    assert pkg["input_select"]["media_screen_view"]["options"] == MOOD_ORDER[:6] + ["Track landscape", "Key spectrum", "Boomy notes"] + MOOD_ORDER[6:]
    assert pkg["input_boolean"]["media_screen_view_track_landscape"]["name"] == "Media screen track landscape"
    content = next(s for s in _sensors(pkg) if s["unique_id"] == "media_screen_screen_content")
    assert "track_landscape" in content["attributes"]["views"]
    settings = [c.get("entity", "") for c in files["media-screen-settings.en.yaml"]["views"][0]["cards"]]
    switches = [e for e in settings if e.startswith("input_boolean.media_screen_view_")]
    assert switches.index("input_boolean.media_screen_view_track_landscape") == switches.index("input_boolean.media_screen_view_spectrum") + 1
    assert files["dashboard.en.yaml"]["views"][0]["cards"][0]["landscape_sensor"] == LANDSCAPE
    alone = _package(render(tmp_path / "c", {"media_player": "media_player.x", "landscape_sensor": LANDSCAPE}))
    assert alone["input_select"]["media_screen_view"]["options"][:5] == ["Now playing", "Lyrics", "Room", "Sound", "Track landscape"]


def test_track_footer_reaches_the_card_only_when_false(tmp_path):
    card = lambda files: files["dashboard.en.yaml"]["views"][0]["cards"][0]  # noqa: E731
    assert "track_footer" not in card(render(tmp_path / "a", {"media_player": "media_player.x"}))
    assert "track_footer" not in card(render(tmp_path / "b", {"media_player": "media_player.x", "track_footer": True}))
    assert card(render(tmp_path / "c", {"media_player": "media_player.x", "track_footer": False}))["track_footer"] is False


def test_volume_automation_with_landscape_sensor_beside_the_genre_lookup(tmp_path):
    """SPEC-092 §2: a volume change goes to live-sound's rest_command with the level; one automation list with the genre lookup."""
    for name, extra in [("a", {}), ("b", {"genre_lookup": "musicbrainz"})]:
        out = tmp_path / name / "out"
        dr.render_component(COMP, {"media_player": "media_player.x", "landscape_sensor": LANDSCAPE, **extra}, out)
        text = (out / "package.yaml").read_text(encoding="utf-8")
        assert text.count("\nautomation:") == 1, "one automation key"
        autos = yaml.safe_load(text)["automation"]
        ids = [a["id"] for a in autos]
        assert "media_screen_landscape_volume" in ids
        assert ("media_screen_genre_lookup" in ids) == bool(extra)
        a = next(a for a in autos if a["id"] == "media_screen_landscape_volume")
        assert a["triggers"] == [{"trigger": "state", "entity_id": "media_player.x", "attribute": "volume_level"}]
        assert a["actions"][0]["action"] == "rest_command.live_sound_landscape_volume"
        assert a["actions"][0]["data"] == {"level": "{{ trigger.to_state.attributes.volume_level }}"}
        t = next(a for a in autos if a["id"] == "media_screen_landscape_track")
        assert t["triggers"] == [{"trigger": "state", "entity_id": "media_player.x", "attribute": "media_title"}]
        assert t["actions"][0]["action"] == "rest_command.live_sound_landscape_track"
        import jinja2
        env = jinja2.Environment()
        env.globals["as_timestamp"] = lambda v, d=None: (datetime.fromisoformat(v) if isinstance(v, str) else v).timestamp() if isinstance(v, (str, datetime)) else d
        env.globals["now"] = lambda: datetime.fromtimestamp(1000.0, timezone.utc)
        start = lambda attrs: float(env.from_string(t["actions"][0]["data"]["start"]).render(
            trigger={"to_state": {"attributes": attrs}}))
        at = "1970-01-01T00:16:00+00:00"                              # 960 s
        assert start({"media_position": 12, "media_position_updated_at": at}) == 948.0
        assert start({"media_position": 250, "media_position_updated_at": at}) == 1000.0, "the last track's position"
        assert start({}) == 1000.0


def _with_base64(monkeypatch):
    """Home Assistant's base64_decode (encoding None: bytes), added to the notices hub's harness."""
    made = hub.environment

    def environment(*args, **kwargs):
        env, glob = made(*args, **kwargs)
        env.filters["base64_decode"] = lambda v, encoding="utf-8": base64.b64decode(v) if encoding is None else base64.b64decode(v).decode(encoding)
        return env, glob
    monkeypatch.setattr(hub, "environment", environment)


KK_D_MINOR = "LBfBLUBLBXLB"          # live-sound's chroma chars of a D minor scale (harmony.key_of over 60 of them: D minor, 0.381)


def _landscape_world(start, n=60, music=lambda i: 1.0, chroma=KK_D_MINOR, cell=lambda i, b: 100 + i, key=lambda i: None):
    until = start + timedelta(seconds=4 * n - 2)      # column i ends at until - (n-1-i)·4 s
    cells = bytes(cell(i, b) for i in range(n) for b in range(24))
    attrs = {"board": None, "column_s": 4, "bands_hz": [22.4] * 24, "until": until.isoformat(), "columns": n,
             "cells": base64.b64encode(cells).decode(), "music": [music(i) for i in range(n)], "chroma": chroma * n,
             "key": [key(i) for i in range(n)]}
    return ("%d" % n, attrs)


def test_evening_fingerprint_and_key_at_the_track_close(tmp_path, monkeypatch):
    """SPEC-092 §7: 16 columns x 8 bands of the track's music columns as 172 base64 characters, and the
    track's key by the analysis' rule; a track under 30 s of music keeps neither."""
    _with_base64(monkeypatch)
    s = _evening(tmp_path, landscape_sensor=LANDSCAPE)
    start = _at(14, 20, 0)
    world = {**_world(), LANDSCAPE: _landscape_world(start)}
    this = _step(s, entity(), start, world, trigger="change")
    for m in (1, 2, 3, 4):
        this = _step(s, this, _at(14, 20, m), world)
    this = _step(s, this, _at(14, 20, 4), {**world, PLAYER: ("playing", {"media_title": "Next", "media_artist": "Artist", "media_album_name": "Album"})}, trigger="change")
    track = this.attributes["tracks"][0]
    assert len(track["fingerprint"]) == 172
    raw = base64.b64decode(track["fingerprint"])
    assert len(raw) == 128
    # 60 music columns in 16 slices (3 or 4 each), each row the mean of its cells (100 + column)
    assert raw[0] == round(sum(100 + i for i in range(3)) / 3) and raw[7] == raw[0], "slice 0: columns 0-2, every row"
    assert raw[15 * 8] == round(sum(100 + i for i in range(56, 60)) / 4), "slice 15: columns 56-59"
    assert track["key"]["tonic"] == 2 and track["key"]["mode"] == "minor" and track["key"]["confidence"] == 0.381, "harmony.key_of on the same chroma: D minor, 0.381"
    # only the columns after the track's start count: a landscape that began 40 s earlier gives the same print
    early = {**world, LANDSCAPE: _landscape_world(start - timedelta(seconds=40), n=70, cell=lambda i, b: 100 + max(0, i - 10))}
    this2 = _step(s, entity(), start, early, trigger="change")
    for m in (1, 2, 3, 4):
        this2 = _step(s, this2, _at(14, 20, m), early)
    this2 = _step(s, this2, _at(14, 20, 4), {**early, PLAYER: ("idle", {})}, trigger="change")
    assert this2.attributes["tracks"][0]["fingerprint"] == track["fingerprint"]
    # under 30 s of music (7 columns): no fingerprint, no key
    quiet = {**world, LANDSCAPE: _landscape_world(start, music=lambda i: 1.0 if i < 7 else 0.2)}
    this3 = _step(s, entity(), start, quiet, trigger="change")
    this3 = _step(s, this3, _at(14, 20, 2), quiet)
    this3 = _step(s, this3, _at(14, 20, 2), {**quiet, PLAYER: ("idle", {})}, trigger="change")
    assert this3.attributes["tracks"][0]["fingerprint"] is None and this3.attributes["tracks"][0]["key"] is None


def test_evening_key_is_the_strips_longest_local_key(tmp_path, monkeypatch):
    """SPEC-092 Amendment "one key on the line and the strip": as Track landscape's trackKey, the local key
    over the most music columns, even where the chroma summed says another (D minor here); a tie goes to
    the first; quiet columns do not vote."""
    _with_base64(monkeypatch)
    s = _evening(tmp_path, landscape_sensor=LANDSCAPE)
    start = _at(14, 20, 0)

    def close(key, music=lambda i: 1.0):
        world = {**_world(), LANDSCAPE: _landscape_world(start, key=key, music=music)}
        this = _step(s, entity(), start, world, trigger="change")
        for m in (1, 2, 3, 4):
            this = _step(s, this, _at(14, 20, m), world)
        this = _step(s, this, _at(14, 20, 4), {**world, PLAYER: ("idle", {})}, trigger="change")
        return this.attributes["tracks"][0]["key"]

    assert close(lambda i: None if i < 10 else (16 if i < 45 else 9)) == {"tonic": 4, "mode": "minor", "columns": 35}, "E minor over 35 columns, A major over 15"
    assert close(lambda i: 7 if i < 30 else 16) == {"tonic": 7, "mode": "major", "columns": 30}, "a tie: the first"
    assert close(lambda i: 16 if i < 40 else 9, music=lambda i: 0.2 if i < 40 else 1.0) == {"tonic": 9, "mode": "major", "columns": 20}, "quiet columns do not vote"
    assert close(lambda i: None)["confidence"] == 0.381, "no local key: the chroma summed (D minor)"


def test_evening_without_landscape_rows_are_unchanged(tmp_path):
    s = _evening(tmp_path)
    this = _step(s, entity(), _at(14, 20, 0), _world(), trigger="change")
    this = _step(s, this, _at(14, 20, 2), _world())
    this = _step(s, this, _at(14, 20, 2), _world(state="idle"), trigger="change")
    assert set(this.attributes["tracks"][0]) == {"start", "minutes", "genres", "energy"}
