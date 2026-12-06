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
