"""The audio-sensor component's Home Assistant package, rendered for the demo home (SPEC-018)."""
import ast
import copy
from pathlib import Path

import jinja2
import pytest
import yaml

import domosenso_render as dr

REPO = Path(__file__).resolve().parent.parent
COMP = REPO / "components" / "audio-sensor"
DEMO_INPUTS = REPO / "examples" / "demo-home" / "inputs" / "audio-sensor.yaml"


def demo_inputs() -> dict:
    return yaml.safe_load(DEMO_INPUTS.read_text(encoding="utf-8"))


def render_text(tmp_path, inputs) -> str:
    out = tmp_path / "out"
    dr.render_component(COMP, inputs, out)
    return (out / "package.yaml").read_text(encoding="utf-8")


def render(tmp_path, inputs) -> dict:
    return yaml.load(render_text(tmp_path, inputs), Loader=yaml.CSafeLoader)


def templates(package) -> dict:
    """Every template entity by unique_id."""
    found = {}
    for block in package.get("template", []):
        for kind in ("sensor", "binary_sensor"):
            for entity in block.get(kind, []):
                found[entity["unique_id"]] = entity
    return found


def evaluate(template, states_by_id, attrs=None) -> str:
    """A Home Assistant template run with stub states (an entity not listed is `unavailable` and does not exist: `expand` gives none)."""
    env = jinja2.Environment()
    attrs = attrs or {}

    def states(entity_id):
        return states_by_id.get(entity_id, "unavailable")

    def is_number(value):
        try:
            float(value)
        except (TypeError, ValueError):
            return False
        return True

    env.tests["is_number"] = is_number
    env.filters["is_number"] = is_number
    return env.from_string(template).render(
        states=states, is_state=lambda e, v: states(e) == v,
        expand=lambda e: [e] if e in states_by_id else [],
        state_attr=lambda e, a: attrs.get(e, {}).get(a),
        has_value=lambda e: states(e) not in ("unknown", "unavailable")).strip()


NONE = "\u2014"  # the select's no-sensor option
LIVING = "sensor.living_room_audio_sensor_living_room_spectrum"
KIDS = "sensor.kids_room_audio_sensor_kids_room_spectrum"
LIVING_LEVEL = "sensor.living_room_audio_sensor_living_room_sound_level"
KIDS_LEVEL = "sensor.kids_room_audio_sensor_kids_room_sound_level"
SELECT = "input_select.audio_sensor_music_source"


@pytest.fixture(scope="module")
def demo(tmp_path_factory):
    return render(tmp_path_factory.mktemp("demo"), demo_inputs())


def test_render_aliases_follow_music_sensor(demo):
    found = templates(demo)
    spectrum = found["audio_sensor_music_spectrum"]
    assert LIVING in spectrum["state"]
    assert spectrum["default_entity_id"] == "sensor.music_spectrum"
    level = found["audio_sensor_music_level"]
    assert "sensor.living_room_audio_sensor_living_room_sound_level" in level["state"]
    assert "input_number.living_room_spl_offset" in level["state"]
    assert level["default_entity_id"] == "sensor.music_level"
    assert level["unit_of_measurement"] == "dB"
    offset = found["audio_sensor_music_spl_offset"]
    assert "input_number.living_room_spl_offset" in offset["state"]
    online = found["audio_sensor_music_sensor_online"]
    assert online["default_entity_id"] == "binary_sensor.music_sensor_online"
    assert "sensor.living_room_audio_sensor_living_room_spectrum" in online["state"]
    assert "unavailable" in online["state"] and "unknown" in online["state"]
    # The aliases follow the select, so every board is in their maps (test_aliases_follow_the_select).


def test_aliases_follow_a_different_music_board(tmp_path):
    inputs = demo_inputs()
    inputs["sensors"][0]["music"] = False
    inputs["sensors"][1]["music"] = True
    found = templates(render(tmp_path, inputs))
    assert "sensor.kids_room_audio_sensor_kids_room_spectrum" in found["audio_sensor_music_spectrum"]["state"]
    assert "input_number.kids_room_spl_offset" in found["audio_sensor_music_level"]["state"]


def test_entities_input_overrides_the_guessed_ids(tmp_path):
    inputs = demo_inputs()
    inputs["sensors"][0]["entities"] = {"spectrum": "sensor.lounge_mic_spectrum", "level": "sensor.lounge_mic_level"}
    package = render(tmp_path, inputs)
    found = templates(package)
    assert "sensor.lounge_mic_spectrum" in found["audio_sensor_music_spectrum"]["state"]
    assert "sensor.lounge_mic_level" in found["audio_sensor_music_level"]["state"]
    assert "sensor.lounge_mic_spectrum" in package["recorder"]["exclude"]["entities"]


def test_two_music_sensors_fail(tmp_path):
    inputs = demo_inputs()
    inputs["sensors"][1]["music"] = True
    with pytest.raises(dr.RenderError, match=r"two music sensors: living-room, kids-room"):
        render_text(tmp_path, inputs)


def test_offset_helper_has_no_initial(demo):
    helpers = demo["input_number"]
    # The demo's strip adds its own helpers (SPEC-043); these are the calibration ones.
    assert {h for h in helpers if "_strip_" not in h} == {"living_room_spl_offset", "kids_room_spl_offset", "audio_sensor_measured_offset"}
    for helper in (helpers["living_room_spl_offset"], helpers["kids_room_spl_offset"]):
        assert "initial" not in helper
        assert (helper["min"], helper["max"], helper["step"]) == (0, 140, 0.1)
        assert helper["mode"] == "box"
        assert helper["unit_of_measurement"] == "dB"


def test_offset_sensor_per_board(demo):
    sensor = templates(demo)["audio_sensor_kids_room_spl_offset"]
    assert sensor["default_entity_id"] == "sensor.kids_room_spl_offset"
    assert "Kids' room" in sensor["name"]
    assert "input_number.kids_room_spl_offset" in sensor["state"]


def test_offset_sensor_names_its_spectrum(tmp_path):
    # SPEC-080 Amendment 1: a consumer finds a board's offset by the board's spectrum entity.
    inputs = demo_inputs()
    inputs["sensors"][0]["entities"] = {"spectrum": "sensor.lounge_spectrum"}
    found = templates(render(tmp_path, inputs))
    assert found["audio_sensor_living_room_spl_offset"]["attributes"]["spectrum"] == "sensor.lounge_spectrum"
    assert found["audio_sensor_kids_room_spl_offset"]["attributes"]["spectrum"] == KIDS


def test_offset_sensor_carries_the_boards_calibrated_flag(demo):
    """room-meter-card drops its "estimated" note only for an offset entity with `calibrated: true`."""
    sensor = templates(demo)["audio_sensor_kids_room_spl_offset"]
    calibrated = sensor["attributes"]["calibrated"]
    assert "input_boolean.kids_room_spl_calibrated" in calibrated
    assert evaluate(calibrated, {"input_boolean.kids_room_spl_calibrated": "on"}) == "True"
    assert evaluate(calibrated, {"input_boolean.kids_room_spl_calibrated": "off"}) == "False"
    assert evaluate(calibrated, {}) == "False"  # the flag not there yet: an estimate


def test_music_offset_alias_carries_the_selected_boards_calibrated_flag(demo):
    calibrated = templates(demo)["audio_sensor_music_spl_offset"]["attributes"]["calibrated"]
    flags = {"input_boolean.living_room_spl_calibrated": "off", "input_boolean.kids_room_spl_calibrated": "on"}
    assert evaluate(calibrated, {**flags, SELECT: "Kids' room"}) == "True"
    assert evaluate(calibrated, {**flags, SELECT: "Living room"}) == "False"
    assert evaluate(calibrated, {**flags, SELECT: "unknown"}) == "False"  # the music: true board


def test_id_prefix_default_slugs_room(tmp_path):
    inputs = demo_inputs()
    package = render(tmp_path, inputs)
    assert "living_room_spl_offset" in package["input_number"]
    inputs["sensors"][0]["id_prefix"] = "lounge"
    package = render(tmp_path / "again", inputs)
    assert "lounge_spl_offset" in package["input_number"]
    assert "living_room_spl_offset" not in package["input_number"]


def test_kids_room_apostrophe_slugs_to_kids_room(demo):
    # The area "Kids' room" gives the guessed entity id its area slug.
    assert "sensor.kids_room_audio_sensor_kids_room_spectrum" in demo["recorder"]["exclude"]["entities"]


def test_recorder_excludes_every_spectrum_and_the_alias(demo):
    excluded = demo["recorder"]["exclude"]["entities"]
    assert sorted(excluded) == [
        "sensor.kids_room_audio_sensor_kids_room_onsets",
        "sensor.kids_room_audio_sensor_kids_room_reverberation_bands",
        "sensor.kids_room_audio_sensor_kids_room_spectrum",
        "sensor.kids_room_audio_sensor_kids_room_spectrum_fine",
        "sensor.kids_room_audio_sensor_kids_room_spectrum_time",
        "sensor.living_room_audio_sensor_living_room_onsets",
        "sensor.living_room_audio_sensor_living_room_reverberation_bands",
        "sensor.living_room_audio_sensor_living_room_spectrum",
        "sensor.living_room_audio_sensor_living_room_spectrum_fine",
        "sensor.living_room_audio_sensor_living_room_spectrum_time",
        "sensor.music_spectrum",
    ]


def test_recorder_keeps_the_slow_numbers(tmp_path):
    # SPEC-082 Amendment 3: Spectrum fine (a CSV a second) and Reverberation bands (JSON) are no
    # history; Reverberation and the 10 s levels stay recorded. Named ids are excluded as named.
    inputs = demo_inputs()
    inputs["sensors"][0]["entities"] = {"spectrum_fine": "sensor.lounge_fine", "reverberation_bands": "sensor.lounge_rt",
                                        "c_peak": "sensor.lounge_c_peak", "reverberation": "sensor.lounge_rt60"}
    excluded = render(tmp_path, inputs)["recorder"]["exclude"]["entities"]
    assert "sensor.lounge_fine" in excluded and "sensor.lounge_rt" in excluded
    assert not any(e.endswith(("_c_peak", "_crest", "_loudness", "_background", "_hum", "_clipping",
                               "_reverberation", "_rt60", "_live_frames_sent")) for e in excluded)


@pytest.mark.parametrize(
    "mutate, message",
    [
        (lambda i: i["sensors"][1].update(room="living-room"), "duplicate room: living-room"),
        (lambda i: i["sensors"][1].update(id_prefix="living_room"), "duplicate id_prefix: living_room"),
        (lambda i: i["sensors"][0].update(entities={"volume": "sensor.x"}), "unknown entity key: volume"),
    ],
)
def test_input_validation_fails(tmp_path, mutate, message):
    inputs = copy.deepcopy(demo_inputs())
    mutate(inputs)
    with pytest.raises(dr.RenderError, match=message):
        render_text(tmp_path, inputs)


def test_alias_templates_stay_cheap(demo):
    # The spectrum changes five times a second: its alias is a lookup in a rendered map and two
    # states() calls (the select, then the picked board's spectrum), no loops or filters.
    state = templates(demo)["audio_sensor_music_spectrum"]["state"]
    assert state.count("states(") == 2
    assert "for " not in state and "split" not in state
    # The availability re-renders with the spectrum too: only the lookups it needs.
    for alias in ("audio_sensor_music_spectrum", "audio_sensor_music_level"):
        availability = templates(demo)[alias]["availability"]
        assert "for " not in availability and "split" not in availability, alias
        assert availability.count("states(") + availability.count("has_value(") <= 2, (alias, availability)


def test_entities_carry_the_component_and_boards_their_area(demo):
    found = templates(demo)
    assert len(found) == 14  # the demo board's strip adds binary_sensor.music_source_strip (SPEC-043)
    for entity in found.values():
        assert entity["attributes"]["component"] == "audio-sensor"
    assert found["audio_sensor_kids_room_spl_offset"]["attributes"]["area"] == "Kids' room"
    assert found["audio_sensor_living_room_spl_offset"]["attributes"]["area"] == "Living room"
    assert "area" not in found["audio_sensor_music_level"]["attributes"]


# --- SPEC-021: the music source and the calibration helpers -----------------------------------


def test_music_source_select_options(tmp_path, demo):
    select = demo["input_select"]["audio_sensor_music_source"]
    assert select["options"] == ["Living room", "Kids' room", NONE]
    assert "initial" not in select
    inputs = demo_inputs()
    inputs["sensors"][0]["music"] = False
    inputs["sensors"][1]["music"] = True
    inputs["sensors"].append({"room": "hall", "area": "Hall"})
    options = render(tmp_path, inputs)["input_select"]["audio_sensor_music_source"]["options"]
    assert options == ["Kids' room", "Living room", "Hall", NONE]


def test_no_music_board_renders_the_select_with_none_first(tmp_path):
    inputs = demo_inputs()
    inputs["sensors"][0]["music"] = False
    package = render(tmp_path, inputs)
    assert package["input_select"]["audio_sensor_music_source"]["options"] == [NONE, "Living room", "Kids' room"]
    assert "script" in package
    assert "audio_sensor_music_spectrum_rate" in {a["id"] for a in package["automation"]}
    assert "sensor.music_spectrum" in package["recorder"]["exclude"]["entities"]
    t = templates(package)["audio_sensor_music_level"]
    assert evaluate(t.get("availability", "true"), {SELECT: "unknown", LIVING_LEVEL: "-40"}) == "False"
    assert evaluate(t.get("availability", "true"), {SELECT: "Kids' room", KIDS_LEVEL: "-40"}) == "True"
    assert {h for h in package["input_number"] if "_strip_" not in h} == {
        "audio_sensor_measured_offset", "living_room_spl_offset", "kids_room_spl_offset"}
    # The per-board flag and note exist for every board.
    assert {"living_room_spl_calibrated", "kids_room_spl_calibrated"} <= set(package["input_boolean"])
    assert {"living_room_spl_note", "kids_room_spl_note"} <= set(package["input_text"])


def test_music_source_select_ends_with_none(demo):
    assert demo["input_select"]["audio_sensor_music_source"]["options"] == ["Living room", "Kids' room", NONE]


def test_none_makes_every_alias_unavailable(demo):
    states = {SELECT: NONE, LIVING: "1", LIVING_LEVEL: "-40"}
    for uid in ("audio_sensor_music_spectrum", "audio_sensor_music_level", "audio_sensor_music_spl_offset",
                "audio_sensor_music_mic_gain", "audio_sensor_music_spl_calibration"):
        t = templates(demo)[uid]
        assert evaluate(t.get("availability", "true"), states) == "False", uid
    assert evaluate(templates(demo)["audio_sensor_music_sensor_online"]["state"], states) == "False"
    # A board in the select keeps the alias available.
    ok = {**states, SELECT: "Living room"}
    assert evaluate(templates(demo)["audio_sensor_music_spectrum"]["availability"], ok) == "True"


def test_unknown_source_still_reads_the_music_board(demo):
    t = templates(demo)["audio_sensor_music_spectrum"]
    assert evaluate(t["state"], {SELECT: "unknown", LIVING: "-1,-2"}) == "-1,-2"


def test_rate_goes_back_to_normal_and_sends_nothing_for_none(demo):
    states = {RATE: "fast", WATCHING: "on", SELECT: NONE, LIVING_RATE: "fast", KIDS_RATE: "normal"}
    trigger = {"id": "source", "from_state": {"state": "Living room"}}
    # The board the select leaves goes back to normal; nothing is sent for the no-sensor option.
    assert rate_calls(demo, states, trigger) == [(LIVING_RATE, "normal")]
    # Any other trigger with `—` sends nothing, and never an empty or `—` target.
    other = rate_calls(demo, states, {"id": "choice", "from_state": {"state": "eco"}})
    assert other == []
    for target, _ in rate_calls(demo, states, trigger) + other:
        assert target not in ("", NONE)


def test_one_board_one_option(tmp_path):
    inputs = demo_inputs()
    inputs["sensors"] = inputs["sensors"][:1]
    package = render(tmp_path, inputs)
    assert package["input_select"]["audio_sensor_music_source"]["options"] == ["Living room", NONE]
    assert "script" in package
    assert "sensor.music_spectrum" in package["recorder"]["exclude"]["entities"]


def test_two_boards_in_one_area_without_labels_fail(tmp_path):
    # SPEC-080: the label (default: the area) keys the select, so two unlabelled boards in one area collide.
    inputs = demo_inputs()
    inputs["sensors"][1]["area"] = "Living room"
    with pytest.raises(dr.RenderError, match=r"duplicate label: Living room \(set label"):
        render_text(tmp_path, inputs)
    # The select exists with or without a music board, so the collision is refused either way.
    inputs["sensors"][0]["music"] = False
    with pytest.raises(dr.RenderError, match=r"duplicate label: Living room"):
        render_text(tmp_path / "none", inputs)


def test_duplicate_label_fails_across_areas(tmp_path):
    inputs = demo_inputs()
    inputs["sensors"][1]["label"] = "Living room"
    with pytest.raises(dr.RenderError, match=r"duplicate label: Living room"):
        render_text(tmp_path, inputs)


def test_hostname_over_31_characters_fails(tmp_path):
    inputs = demo_inputs()
    inputs["sensors"][1]["room"] = "living-room-behind-left"  # audio-sensor-living-room-behind-left: 36
    with pytest.raises(dr.RenderError, match=r"hostname audio-sensor-living-room-behind-left is 36 characters; ESPHome allows 31"):
        render_text(tmp_path, inputs)
    inputs["sensors"][1]["name"] = "audio-sensor-rear-left"
    render_text(tmp_path / "named", inputs)


def test_label_cannot_be_the_none_option(tmp_path):
    inputs = demo_inputs()
    inputs["sensors"][1]["label"] = NONE
    with pytest.raises(dr.RenderError, match=r"label cannot be"):
        render_text(tmp_path, inputs)


def labelled_living_room() -> dict:
    """SPEC-080: three boards in one area, each with its own label."""
    inputs = demo_inputs()
    inputs["sensors"][0]["label"] = "Living room · centre"
    inputs["sensors"][1].update({"area": "Living room", "label": "Living room · behind left"})
    inputs["sensors"].append({"room": "living-room-right", "area": "Living room",
                              "board": "esp32-s3-im73d122", "label": "Living room · behind right"})
    return inputs


def test_several_boards_in_one_area_with_labels(tmp_path):
    package = render(tmp_path, labelled_living_room())
    assert package["input_select"]["audio_sensor_music_source"]["options"] == [
        "Living room · centre", "Living room · behind left", "Living room · behind right", NONE]
    found = templates(package)
    for uid, label in (("audio_sensor_living_room_spl_offset", "Living room · centre"),
                       ("audio_sensor_living_room_right_spl_offset", "Living room · behind right")):
        attrs = found[uid]["attributes"]
        assert attrs["area"] == "Living room" and attrs["label"] == label
        assert found[uid]["name"] == f"{label} SPL offset"
    assert package["input_boolean"]["living_room_right_spl_calibrated"]["name"] == "Living room · behind right SPL calibrated"
    # The aliases read the board the label names; the music source reports its label and its area.
    right = "sensor.living_room_audio_sensor_living_room_behind_right_spectrum"
    spectrum = found["audio_sensor_music_spectrum"]["state"]
    assert evaluate(spectrum, {SELECT: "Living room · behind right", right: "-3"}) == "-3"
    source = found["audio_sensor_music_source"]
    assert evaluate(source["state"], {SELECT: "Living room · behind left"}) == "Living room · behind left"
    assert evaluate(source["attributes"]["area"], {SELECT: "Living room · behind left"}) == "Living room"
    assert evaluate(source["attributes"]["area"], {SELECT: NONE}) == "none"


def test_labelled_board_ids_follow_its_device_name(tmp_path):
    # SPEC-080: HA builds the ids from the device name "Audio sensor <label>" (observed on a PDM board,
    # 2026-12-11: sensor.living_room_audio_sensor_living_room_behind_left_spectrum).
    package = render(tmp_path, labelled_living_room())
    spectrum = templates(package)["audio_sensor_music_spectrum"]["state"]
    assert "sensor.living_room_audio_sensor_living_room_behind_right_spectrum" in spectrum
    # A board with its own friendly_name keeps the hostname-based guess, as before.
    inputs = labelled_living_room()
    inputs["sensors"][2]["friendly_name"] = "Right mic"
    spectrum = templates(render(tmp_path / "named", inputs))["audio_sensor_music_spectrum"]["state"]
    assert "sensor.living_room_audio_sensor_living_room_right_spectrum" in spectrum


def test_labels_default_to_the_area(demo):
    found = templates(demo)
    assert found["audio_sensor_kids_room_spl_offset"]["attributes"]["label"] == "Kids' room"
    source = found["audio_sensor_music_source"]
    assert evaluate(source["state"], {SELECT: "Kids' room"}) == "Kids' room"
    assert evaluate(source["attributes"]["area"], {SELECT: "Kids' room"}) == "Kids' room"


def test_calibration_helpers_per_board(demo):
    for prefix, area in (("living_room", "Living room"), ("kids_room", "Kids' room")):
        flag = demo["input_boolean"][f"{prefix}_spl_calibrated"]
        assert area in flag["name"] and "initial" not in flag
        note = demo["input_text"][f"{prefix}_spl_note"]
        assert area in note["name"] and note["max"] == 255 and "initial" not in note
    measured = demo["input_number"]["audio_sensor_measured_offset"]
    assert (measured["min"], measured["max"], measured["step"]) == (0, 140, 0.1)
    assert measured["unit_of_measurement"] == "dB" and "initial" not in measured
    note = demo["input_text"]["audio_sensor_calibration_note"]
    assert note["max"] == 255 and "initial" not in note


def test_no_helper_has_an_initial(demo):
    for domain in ("input_number", "input_boolean", "input_text", "input_select"):
        for helper in demo[domain].values():
            assert "initial" not in helper


def test_aliases_follow_the_select(demo):
    found = templates(demo)
    states = {
        SELECT: "Kids' room",
        LIVING: "-40,-41", KIDS: "-50,-51",
        LIVING_LEVEL: "-30", KIDS_LEVEL: "-20",
        "input_number.living_room_spl_offset": "90", "input_number.kids_room_spl_offset": "100",
        "sensor.living_room_audio_sensor_living_room_mic_gain": "24DB",
        "sensor.kids_room_audio_sensor_kids_room_mic_gain": "18DB",
        "input_boolean.living_room_spl_calibrated": "off", "input_boolean.kids_room_spl_calibrated": "on",
        "input_text.living_room_spl_note": "estimate", "input_text.kids_room_spl_note": "measured with a phone app",
    }

    def value(uid, **changes):
        return evaluate(found[uid]["state"], {**states, **changes})

    # The select on the second board's area reads that board's entities.
    assert value("audio_sensor_music_spectrum") == "-50,-51"
    assert value("audio_sensor_music_spl_offset") == "100.0"
    assert value("audio_sensor_music_level") == "80.0"
    assert value("audio_sensor_music_sensor_online") == "True"
    assert value("audio_sensor_music_mic_gain") == "18DB"
    assert value("audio_sensor_music_spl_calibration") == "calibrated"
    assert evaluate(found["audio_sensor_music_spl_calibration"]["attributes"]["note"], states) == "measured with a phone app"
    # The first board's area, and `unknown` or `unavailable` (a first start, a lost helper): the
    # `music: true` board.
    for selected, spectrum, level, gain, calibration in (
        ("Living room", "-40,-41", "60.0", "24DB", "estimate"),
        ("unknown", "-40,-41", "60.0", "24DB", "estimate"),
        ("unavailable", "-40,-41", "60.0", "24DB", "estimate"),
    ):
        assert value("audio_sensor_music_spectrum", **{SELECT: selected}) == spectrum
        assert value("audio_sensor_music_level", **{SELECT: selected}) == level
        assert value("audio_sensor_music_mic_gain", **{SELECT: selected}) == gain
        assert value("audio_sensor_music_spl_calibration", **{SELECT: selected}) == calibration
    # A select state that is not an option behaves like unknown.
    assert value("audio_sensor_music_spectrum", **{SELECT: "Garage"}) == "-40,-41"
    # The online sensor follows the selected board's spectrum.
    assert value("audio_sensor_music_sensor_online", **{KIDS: "unavailable"}) == "False"
    assert value("audio_sensor_music_sensor_online", **{KIDS: "unavailable", SELECT: "Living room"}) == "True"


def test_aliases_follow_the_select_with_another_default(tmp_path):
    inputs = demo_inputs()
    inputs["sensors"][0]["music"] = False
    inputs["sensors"][1]["music"] = True
    found = templates(render(tmp_path, inputs))
    states = {LIVING: "a", KIDS: "b"}
    assert evaluate(found["audio_sensor_music_spectrum"]["state"], {**states, SELECT: "unknown"}) == "b"
    assert evaluate(found["audio_sensor_music_spectrum"]["state"], {**states, SELECT: "Living room"}) == "a"


def test_apostrophe_and_quote_in_an_area_stay_valid(tmp_path):
    inputs = demo_inputs()
    inputs["sensors"][1]["area"] = "Sam's \"den\""
    inputs["sensors"][1]["entities"] = {"spectrum": "sensor.sams_den_spectrum"}
    found = templates(render(tmp_path, inputs))
    states = {LIVING: "a", "sensor.sams_den_spectrum": "b", SELECT: 'Sam\'s "den"'}
    assert evaluate(found["audio_sensor_music_spectrum"]["state"], states) == "b"


def test_apply_calibration_targets_the_selected_board(demo):
    script = demo["script"]["audio_sensor_apply_calibration"]
    sequence = script["sequence"]
    guard = sequence[0]
    assert guard["condition"] == "template"
    variables = sequence[1]["variables"]
    assert list(variables) == ["board"]
    states = {
        "input_number.audio_sensor_measured_offset": "93.5",
        "input_text.audio_sensor_calibration_note": "pink noise, 70 dB on the meter",
    }
    for selected, prefix in (("Kids' room", "kids_room"), ("Living room", "living_room"),
                             ("unknown", "living_room"), ("unavailable", "living_room")):
        board = evaluate(variables["board"], {**states, SELECT: selected})
        assert board == prefix
        context = {"board": board}
        rendered = []
        assert evaluate_with(guard["value_template"], states, context) == "True"
        # sequence[2] stops the script when no board is selected (`—`).
        assert evaluate_with(sequence[2]["value_template"], states, context) == "True"
        for step in sequence[3:]:
            target = evaluate_with(step["target"]["entity_id"], states, context)
            data = {k: evaluate_with(v, states, context) for k, v in step.get("data", {}).items()}
            rendered.append((step["action"], target, data))
        assert rendered == [
            ("input_number.set_value", f"input_number.{prefix}_spl_offset", {"value": "93.5"}),
            ("input_text.set_value", f"input_text.{prefix}_spl_note", {"value": "pink noise, 70 dB on the meter"}),
            ("input_boolean.turn_on", f"input_boolean.{prefix}_spl_calibrated", {}),
        ]


def test_apply_calibration_stops_for_none(demo):
    script = demo["script"]["audio_sensor_apply_calibration"]["sequence"]
    board = evaluate(script[1]["variables"]["board"], {SELECT: NONE})
    assert board == ""
    assert evaluate_with(script[2]["value_template"], {}, {"board": board}) == "False"


def test_apply_calibration_refuses_a_missing_measurement(demo):
    # Nothing is written (and the flag stays off) unless the measured offset is a number and the
    # note has a state: the script stops at its first step.
    guard = demo["script"]["audio_sensor_apply_calibration"]["sequence"][0]
    assert "float(0)" not in str(demo["script"])
    good = {
        "input_number.audio_sensor_measured_offset": "93.5",
        "input_text.audio_sensor_calibration_note": "",
        SELECT: "Living room",
    }
    assert evaluate_with(guard["value_template"], good, {}) == "True"
    for entity in ("input_number.audio_sensor_measured_offset", "input_text.audio_sensor_calibration_note"):
        for bad in ("unavailable", "unknown"):
            assert evaluate_with(guard["value_template"], {**good, entity: bad}, {}) == "False", (entity, bad)
    assert evaluate_with(guard["value_template"], {**good, "input_number.audio_sensor_measured_offset": "abc"}, {}) == "False"


def test_text_sensors_default_to_the_sensor_domain(tmp_path):
    # ESPHome text sensors appear in Home Assistant as sensor.*, so the guessed ids use that domain.
    found = templates(render(tmp_path, demo_inputs()))
    assert "sensor.living_room_audio_sensor_living_room_mic_gain" in found["audio_sensor_music_mic_gain"]["state"]
    assert "text_sensor." not in found["audio_sensor_music_mic_gain"]["state"]
    manifest = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    keys = next(i for i in manifest["inputs"]["sensors"].items() if i[0] == "item")[1]["entities"]["keys"]
    assert keys["mic_gain"] == "sensor.<..>_mic_gain"
    assert keys["bssid"] == "sensor.<..>_connected_ap_bssid"


def evaluate_with(template, states_by_id, context) -> str:
    env = jinja2.Environment()
    env.filters["is_number"] = lambda v: isinstance(v, str) and v.lstrip("-").replace(".", "", 1).isdigit()
    return env.from_string(template).render(states=lambda e: states_by_id.get(e, "unavailable"), **context).strip()


def test_calibration_entities_carry_the_component(demo):
    found = templates(demo)
    for uid, entity_id in (
        ("audio_sensor_music_mic_gain", "sensor.music_mic_gain"),
        ("audio_sensor_music_spl_calibration", "sensor.music_spl_calibration"),
    ):
        assert found[uid]["default_entity_id"] == entity_id
        assert found[uid]["attributes"]["component"] == "audio-sensor"


@pytest.mark.parametrize(
    "mutate, message",
    [
        (lambda i: i.update(room_acoustics=True), "input room_acoustics was removed"),
        (lambda i: i.update(room_acoustics=False), "input room_acoustics was removed"),
        (lambda i: i.update(playing="media_player.living_room_speaker"), "input playing was removed"),
        (lambda i: i["sensors"][1].update(acoustics=True), "input sensors\\[\\].acoustics was removed"),
    ],
)
def test_removed_room_acoustics_inputs_fail(tmp_path, mutate, message):
    # Room acoustics was dropped before 0.1.0 shipped (SPEC-018, 2026-10-29): no bridge, a clear refusal.
    inputs = copy.deepcopy(demo_inputs())
    mutate(inputs)
    with pytest.raises(dr.RenderError, match=message):
        render_text(tmp_path, inputs)


def test_demo_inputs_and_manifest_carry_no_room_acoustics():
    manifest = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))
    assert not {"room_acoustics", "playing"} & set(manifest["inputs"])
    assert "acoustics" not in manifest["inputs"]["sensors"]["item"]
    assert not {"room_acoustics", "playing"} & set(demo_inputs())
    assert all("acoustics" not in board for board in demo_inputs()["sensors"])
    assert "apexcharts-card" not in [entry["name"] for entry in manifest["integrations"]]


# --- #99, #110: the spectrum rate choice, the watching flag and their forwarding --------------

RATE = "input_select.audio_sensor_music_spectrum_rate"
WATCHING = "input_boolean.audio_sensor_music_watching"
LIVING_RATE = "select.living_room_audio_sensor_living_room_spectrum_rate"
KIDS_RATE = "select.kids_room_audio_sensor_kids_room_spectrum_rate"


def rate_automation(package) -> dict:
    return next(a for a in package["automation"] if a["id"] == "audio_sensor_music_spectrum_rate")


def run_template(template, states_by_id, **context) -> str:
    """A Home Assistant template with stub states and extra variables (trigger, earlier variables)."""
    env = jinja2.Environment()

    def states(entity_id):
        return states_by_id.get(entity_id, "unavailable")

    return env.from_string(template).render(
        states=states, is_state=lambda e, v: states(e) == v,
        has_value=lambda e: states(e) not in ("unknown", "unavailable"), **context).strip()


def rate_calls(package, states_by_id, trigger) -> list:
    """The select.select_option calls the automation's actions make, run with stub states."""
    actions = rate_automation(package)["actions"]
    context = {"trigger": trigger}
    for name, template in actions[0]["variables"].items():
        context[name] = run_template(template, states_by_id, **context)
    calls = []
    for step in actions[1:]:
        if "if" in step:
            if all(run_template(c["value_template"], states_by_id, **context) == "True" for c in step["if"]):
                for inner in step["then"]:
                    calls.append((run_template(inner["target"]["entity_id"], states_by_id, **context),
                                  run_template(inner["data"]["option"], states_by_id, **context)))
        elif step.get("condition") == "template":
            if run_template(step["value_template"], states_by_id, **context) != "True":
                break
        else:
            assert step["action"] == "select.select_option"
            calls.append((run_template(step["target"]["entity_id"], states_by_id, **context),
                          run_template(step["data"]["option"], states_by_id, **context)))
    return calls


def test_spectrum_rate_helpers_with_a_music_board(demo):
    rate = demo["input_select"]["audio_sensor_music_spectrum_rate"]
    assert rate["options"] == ["normal", "eco", "fast"]  # a fresh helper takes the first
    assert "initial" not in rate
    watching = demo["input_boolean"]["audio_sensor_music_watching"]
    assert "initial" not in watching


def test_spectrum_rate_automation_targets_the_selected_board(demo):
    automation = rate_automation(demo)
    assert automation["mode"] == "queued"
    target = automation["actions"][0]["variables"]["target"]
    # The same map and fallback as the aliases: the select's area, else the music: true board.
    assert SELECT in target
    for selected, board in (("Kids' room", KIDS_RATE), ("Living room", LIVING_RATE),
                            ("unknown", LIVING_RATE), ("unavailable", LIVING_RATE)):
        assert run_template(target, {SELECT: selected}) == board
    triggers = automation["triggers"]

    def has(**fields):
        return any(all(t.get(k) == v for k, v in fields.items()) for t in triggers)

    assert has(trigger="state", entity_id=RATE)
    assert has(trigger="state", entity_id=WATCHING, to="on")
    assert has(trigger="state", entity_id=WATCHING, to="off", **{"for": {"seconds": 10}})
    assert has(trigger="state", entity_id=SELECT)
    assert has(trigger="homeassistant", event="start")
    board = [t for t in triggers if t.get("id") == "board"]
    assert len(board) == 1
    assert set(board[0]["entity_id"]) == {LIVING_RATE, KIDS_RATE}


def test_spectrum_rate_reapplies_on_any_change_of_the_boards_select(demo):
    # The board's select coming back online and its own 60 min timeout (fast -> normal) both change
    # its state: one trigger without `from` re-applies the profile for both. Setting the option the
    # select already has changes no state, so it cannot loop.
    board = next(t for t in rate_automation(demo)["triggers"] if t.get("id") == "board")
    assert board["trigger"] == "state"
    assert "from" not in board and "to" not in board
    assert board["not_to"] == ["unavailable", "unknown"]


def test_spectrum_rate_follows_the_choice_fast_included(demo):
    # The owner's choice holds: fast is fast with or without a view watching (2026-12-13, "I cannot
    # change the rate to fast unless the media screen shows the Sound view").
    option = rate_automation(demo)["actions"][0]["variables"]["option"]
    for choice, watching, expected in (
        ("fast", "on", "fast"), ("fast", "off", "fast"), ("eco", "off", "eco"), ("eco", "on", "eco"),
        ("normal", "on", "normal"), ("unknown", "on", "normal"), ("unavailable", "off", "normal"),
    ):
        assert run_template(option, {RATE: choice, WATCHING: watching}) == expected, (choice, watching)
    # The whole run: the selected board gets the option, an offline board gets nothing (its
    # coming back is a trigger of its own).
    states = {RATE: "fast", WATCHING: "on", SELECT: "Living room", LIVING_RATE: "normal", KIDS_RATE: "normal"}
    trigger = {"id": "watching", "from_state": None}
    assert rate_calls(demo, states, trigger) == [(LIVING_RATE, "fast")]
    assert rate_calls(demo, {**states, LIVING_RATE: "unavailable"}, trigger) == []


def test_spectrum_rate_resets_the_previous_board(demo):
    states = {RATE: "fast", WATCHING: "on", SELECT: "Kids' room", LIVING_RATE: "fast", KIDS_RATE: "normal"}
    trigger = {"id": "source", "from_state": {"state": "Living room"}}
    assert rate_calls(demo, states, trigger) == [(LIVING_RATE, "normal"), (KIDS_RATE, "fast")]
    # The old board offline: it boots on normal anyway; only the new one is set.
    assert rate_calls(demo, {**states, LIVING_RATE: "unavailable"}, trigger) == [(KIDS_RATE, "fast")]
    # Any other trigger leaves the other board alone.
    assert rate_calls(demo, states, {"id": "choice", "from_state": {"state": "eco"}}) == [(KIDS_RATE, "fast")]
    # A source change that lands on the same board (unknown -> its own area) resets nothing.
    same = {**states, SELECT: "Living room"}
    assert rate_calls(demo, same, {"id": "source", "from_state": {"state": "unknown"}}) == [(LIVING_RATE, "fast")]


def test_entities_input_accepts_spectrum_rate(tmp_path):
    inputs = demo_inputs()
    inputs["sensors"][0]["entities"] = {"spectrum_rate": "select.lounge_mic_spectrum_rate"}
    package = render(tmp_path, inputs)
    target = rate_automation(package)["actions"][0]["variables"]["target"]
    assert run_template(target, {SELECT: "Living room"}) == "select.lounge_mic_spectrum_rate"
    assert any(t.get("entity_id") == "select.lounge_mic_spectrum_rate"
               or "select.lounge_mic_spectrum_rate" in (t.get("entity_id") or [])
               for t in rate_automation(package)["triggers"])


ABILITY = {a: f"audio_sensor_music_source_{a}" for a in ("spectrum", "level", "rate", "calibration")}
GAIN = "sensor.living_room_audio_sensor_living_room_mic_gain"
FULL = {SELECT: "Living room", LIVING: ",".join(["-50"] * 31), LIVING_LEVEL: "-40", LIVING_RATE: "normal"}
RATE_ATTRS = {LIVING_RATE: {"options": ["eco", "normal", "fast"]}}
ALL_ON = {"spectrum": "on", "level": "on", "rate": "on", "calibration": "on"}


@pytest.mark.parametrize("states, attrs, expected", [
    (FULL, RATE_ATTRS, ALL_ON),
    ({**FULL, LIVING: ",".join(["-50"] * 30)}, RATE_ATTRS, {**ALL_ON, "spectrum": "off"}),
    ({**FULL, LIVING: "unavailable", LIVING_LEVEL: "unavailable", LIVING_RATE: "unavailable"}, RATE_ATTRS, ALL_ON),
    ({SELECT: "Living room", LIVING_LEVEL: "-40"}, {}, {**ALL_ON, "spectrum": "off", "rate": "off"}),
    (FULL, {LIVING_RATE: {"options": ["eco", "normal"]}}, {**ALL_ON, "rate": "off"}),
    ({**FULL, SELECT: NONE}, RATE_ATTRS, {a: "off" for a in ALL_ON}),
    ({**FULL, LIVING_LEVEL: "abc"}, RATE_ATTRS, {**ALL_ON, "level": "off", "calibration": "off"}),
    ({**FULL, LIVING: "unknown"}, RATE_ATTRS, ALL_ON),
])
def test_abilities(demo, states, attrs, expected):
    found = templates(demo)
    for ability, want in expected.items():
        entity = found[ABILITY[ability]]
        assert entity["default_entity_id"] == f"binary_sensor.music_source_{ability}"
        got = evaluate(entity["state"], states, attrs)
        assert {"True": "on", "False": "off"}[got] == want, ability


def test_music_source_sensor_names_the_board_and_its_abilities(demo):
    sensor = templates(demo)["audio_sensor_music_source"]
    assert sensor["default_entity_id"] == "sensor.music_source"
    assert sensor["attributes"]["interface"] == 1
    full = {**FULL, GAIN: "30"}
    assert evaluate(sensor["state"], full) == "Living room"
    caps = ast.literal_eval(evaluate(sensor["attributes"]["capabilities"], full, RATE_ATTRS))
    assert caps == ["spectrum", "level", "rate", "calibration", "gain"]
    assert evaluate(sensor["state"], {**full, SELECT: NONE}) == "none"
    assert ast.literal_eval(evaluate(sensor["attributes"]["capabilities"], {**full, SELECT: NONE}, RATE_ATTRS)) == []
    # Without the gain entity, gain is not listed.
    assert "gain" not in ast.literal_eval(evaluate(sensor["attributes"]["capabilities"], FULL, RATE_ATTRS))


def test_abilities_are_trigger_based_and_cheap(demo):
    blocks = [b for b in demo["template"] if any(
        e.get("unique_id") == "audio_sensor_music_source"
        for e in b.get("sensor", []))]
    assert len(blocks) == 1
    block = blocks[0]
    # The demo's living-room board has a strip (SPEC-043), which adds its ability.
    assert {e["unique_id"] for e in block["binary_sensor"]} == set(ABILITY.values()) | {"audio_sensor_music_source_strip"}
    triggers = block["triggers"]
    assert {"trigger": "homeassistant", "event": "start"} in triggers
    assert {"trigger": "state", "entity_id": SELECT} in triggers
    assert {"trigger": "time_pattern", "minutes": "/1"} in triggers
    assert len(triggers) == 3
    assert "spectrum" not in str([t for t in triggers if t["trigger"] == "state"])


def test_gain_stays_listed_while_the_mic_gain_entity_is_unavailable(demo):
    sensor = templates(demo)["audio_sensor_music_source"]
    states = {**FULL, GAIN: "unavailable"}
    caps = ast.literal_eval(evaluate(sensor["attributes"]["capabilities"], states, RATE_ATTRS))
    assert "gain" in caps


# SPEC-043: the strip input.
def _device_files(sensors):
    from domosenso_render import render_device_files

    return dict(render_device_files(COMP, {"sensors": sensors}))


def test_device_file_live_gateway_and_id_prefix():
    # SPEC-084: the gateway's MAC as a substitution only when the inputs set it; SPEC-082 Amendment 3:
    # an explicit id_prefix too, so the board reads input_number.<id_prefix>_spl_offset.
    base = {"room": "office", "area": "Office"}
    plain = _device_files([base])["audio-sensor-office.yaml"]
    assert "live_gateway" not in plain and "id_prefix" not in plain
    text = _device_files([{**base, "live_gateway": "AA:BB:cc:dd:ee:0F", "id_prefix": "study"}])["audio-sensor-office.yaml"]
    subs = yaml.safe_load(text.split("\nesphome:")[0])["substitutions"]
    assert subs["live_gateway"] == "aa:bb:cc:dd:ee:0f" and subs["id_prefix"] == "study"
    assert _device_files([{**base, "live_gateway": None}]) == _device_files([base])


@pytest.mark.parametrize("mac", ["aa:bb:cc:dd:ee", "aa:bb:cc:dd:ee:gg", "aabbccddeeff", "aa:bb:cc:dd:ee:fff"])
def test_device_file_refuses_an_invalid_live_gateway(mac):
    with pytest.raises(dr.RenderError, match="live_gateway must be a MAC"):
        _device_files([{"room": "office", "area": "Office", "live_gateway": mac}])


def test_device_file_without_strip_is_unchanged():
    committed = (REPO / "examples/demo-home/esphome/audio-sensor-kids-room.yaml").read_text(encoding="utf-8")
    files = _device_files(demo_inputs()["sensors"])
    assert files["audio-sensor-kids-room.yaml"] == committed
    assert "strip" not in committed


def test_device_file_with_strip_adds_package_and_substitutions():
    version = yaml.safe_load((COMP / "component.yaml").read_text(encoding="utf-8"))["version"]
    files = _device_files([{"room": "den", "area": "Den", "strip": {"leds": 60}},
                           {"room": "hall", "area": "Hall", "strip": {"pin": "GPIO1"}}])
    den, hall = files["audio-sensor-den.yaml"], files["audio-sensor-hall.yaml"]
    assert 'strip_leds: "60"' in den and "strip_pin" not in den
    assert 'strip_leds: "120"' in hall and 'strip_pin: "GPIO1"' in hall
    assert f"  strip: github://zerostorypoints/domosenso/components/audio-sensor/esphome/music-strip.yaml@audio-sensor/{version}" in den


@pytest.mark.parametrize(
    "strip, message",
    [
        ({"leds": 0}, "strip.leds must be 1 to 300: 0"),
        ({"leds": 1000}, "strip.leds must be 1 to 300: 1000"),
        ({"follow": "not an id"}, "strip.follow is not an entity id: not an id"),
        ({"ambient_light": "sensor"}, "strip.ambient_light is not an entity id: sensor"),
        ({"entities": {"volume": "number.x"}}, "unknown strip entity key: volume"),
        ({"colour": "red"}, "unknown strip key: colour"),
    ],
)
def test_strip_input_validation(tmp_path, strip, message):
    inputs = copy.deepcopy(demo_inputs())
    inputs["sensors"][0]["strip"] = strip
    with pytest.raises(dr.RenderError, match=message):
        render_text(tmp_path, inputs)


# SPEC-043 stage A: follow the music, the strip alias, the palette script.
STRIP_LIGHT = "light.living_room_audio_sensor_living_room_music_strip"
STRIP_PALETTE = "select.living_room_audio_sensor_living_room_strip_palette"
STRIP_CUSTOM = "text.living_room_audio_sensor_living_room_strip_custom_palette"


def _without_strips():
    inputs = copy.deepcopy(demo_inputs())
    for s in inputs["sensors"]:
        s.pop("strip", None)
    return inputs


def _with_follow(follow="media_player.living_room_speaker"):
    inputs = copy.deepcopy(demo_inputs())
    inputs["sensors"][0]["strip"] = {"leds": 60, "follow": follow}
    return inputs


def _automation(package, automation_id):
    return next(a for a in package["automation"] if a["id"] == automation_id)


def test_no_strip_renders_byte_identical(tmp_path):
    # tests/fixtures/audio_sensor/package-without-strip.yaml is the package rendered before SPEC-043;
    # regenerate it only for a change meant for homes without a strip too.
    expected = (REPO / "tests/fixtures/audio_sensor/package-without-strip.yaml").read_text(encoding="utf-8")
    assert render_text(tmp_path, _without_strips()) == expected


def test_follow_helpers_and_automation_only_with_follow(tmp_path):
    no_follow = copy.deepcopy(demo_inputs())
    no_follow["sensors"][0]["strip"] = {"leds": 60}
    plain = render(tmp_path / "a", no_follow)
    assert "living_room_strip_follow_music" not in plain.get("input_boolean", {})
    assert not any(a["id"] == "living_room_strip_follow_music" for a in plain["automation"])

    package = render(tmp_path / "b", _with_follow())
    assert package["input_boolean"]["living_room_strip_follow_music"].get("initial") is None
    delay = package["input_number"]["living_room_strip_follow_off_delay"]
    assert (delay["min"], delay["max"], delay["step"]) == (0, 600, 5) and "initial" not in delay
    effects = package["input_select"]["living_room_strip_follow_effect"]
    assert effects["options"] == ["keep", "Pulse", "Glow", "Bands", "Centre meter", "Spectrum", "Ripple", "Heat"]
    assert "initial" not in effects

    automation = _automation(package, "living_room_strip_follow_music")
    trigger = automation["triggers"][0]
    assert trigger["entity_id"] == "media_player.living_room_speaker" and trigger["to"] is None
    assert automation["mode"] == "restart"
    text = yaml.safe_dump(automation)
    assert "input_boolean.living_room_strip_follow_music" in text
    assert "input_number.living_room_strip_follow_off_delay" in text
    assert STRIP_LIGHT in text
    assert "'playing'" in text


def test_follow_reads_on_for_a_non_media_player(tmp_path):
    automation = _automation(render(tmp_path, _with_follow("binary_sensor.music_playing")), "living_room_strip_follow_music")
    playing = automation["actions"][0]["variables"]["playing"]
    assert "'on'" in playing and "'playing'" not in playing


@pytest.mark.parametrize("value, seconds", [("0", "30"), ("45", "45"), ("unavailable", "30")])
def test_follow_off_delay_reads_zero_as_the_default(tmp_path, value, seconds):
    # A new input_number starts at its minimum, 0: until the home sets a delay, 30 s applies, so a
    # track change does not blink the strip off.
    automation = _automation(render(tmp_path, _with_follow()), "living_room_strip_follow_music")
    delay = automation["actions"][1]["else"][0]["delay"]["seconds"]
    env = jinja2.Environment()
    env.filters["int"] = lambda v, d=0: int(v) if str(v).isdigit() else d
    env.globals["states"] = lambda e: value if e == "input_number.living_room_strip_follow_off_delay" else "unavailable"
    assert env.from_string(delay).render().strip() == seconds


def test_follow_ignores_unavailable_and_unknown(tmp_path):
    automation = _automation(render(tmp_path, _with_follow()), "living_room_strip_follow_music")
    conditions = yaml.safe_dump(automation["conditions"])
    assert "unavailable" in conditions and "unknown" in conditions


def test_music_strip_alias_follows_the_selected_board(tmp_path):
    package = render(tmp_path, demo_inputs())
    light = next(l for block in package["template"] for l in block.get("light", []))
    assert light["default_entity_id"] == "light.music_strip"
    assert evaluate(light["availability"], {SELECT: "Living room", STRIP_LIGHT: "on"}) == "True"
    assert evaluate(light["availability"], {SELECT: "Kids' room", STRIP_LIGHT: "on"}) == "False"
    assert evaluate(light["state"], {SELECT: "Living room", STRIP_LIGHT: "on"}) == "True"

    found = templates(package)
    strip = found["audio_sensor_music_source_strip"]
    assert strip["default_entity_id"] == "binary_sensor.music_source_strip"
    assert evaluate(strip["state"], {SELECT: "Living room", STRIP_LIGHT: "off"}) == "True"
    assert evaluate(strip["state"], {SELECT: "Kids' room", STRIP_LIGHT: "off"}) == "False"
    assert evaluate(strip["state"], {SELECT: NONE}) == "False"
    caps = found["audio_sensor_music_source"]["attributes"]["capabilities"]
    assert evaluate(caps, {SELECT: "Living room", STRIP_LIGHT: "off"}).endswith("'strip']")


def test_palette_script_writes_custom_and_selects_it(tmp_path):
    script = render(tmp_path, demo_inputs())["script"]["audio_sensor_music_strip_palette"]
    assert "stops" in script["fields"]
    text = yaml.safe_dump(script)
    assert "text.set_value" in text and "select.select_option" in text
    assert STRIP_CUSTOM in text and STRIP_PALETTE in text and "custom" in text
    guard = script["sequence"][0]["value_template"]
    ok = "{% set stops = ['#ff3000', '#00ff00'] %}" + guard
    bad_count = "{% set stops = ['#ff3000'] %}" + guard
    bad_colour = "{% set stops = ['#ff3000', 'red'] %}" + guard
    assert evaluate(ok, {}) == "True"
    assert evaluate(bad_count, {}) == "False"
    assert evaluate(bad_colour, {}) == "False"



def test_palette_script_field_has_no_selector(tmp_path):
    # HA 2026.9.2 refuses `object: {}` ("Only one type can be specified") and disables the whole
    # script, seen on the prototype's deploy; the Ramka's scripts drop their selectors for the same reason.
    script = render(tmp_path, demo_inputs())["script"]["audio_sensor_music_strip_palette"]
    assert not any("selector" in field for field in script["fields"].values())


def test_script_field_examples_are_strings(tmp_path):
    # HA 2026.9.2 disables a script whose field example is not a string ("value should be a string
    # at 'fields.stops.example'"), seen on the prototype's second deploy.
    for name, script in render(tmp_path, demo_inputs())["script"].items():
        for field, spec in (script.get("fields") or {}).items():
            assert isinstance(spec.get("example", ""), str), (name, field)


# SPEC-043 stage B: brightness from the room.
def _with_ambient():
    inputs = copy.deepcopy(demo_inputs())
    inputs["sensors"][0]["strip"] = {"leds": 60, "ambient_light": "sensor.living_room_illuminance"}
    return inputs


def test_ambient_only_with_ambient_light(tmp_path):
    no_ambient = copy.deepcopy(demo_inputs())
    no_ambient["sensors"][0]["strip"] = {"leds": 60}
    plain = render(tmp_path / "a", no_ambient)
    assert not any("_strip_ambient" in h for h in plain["input_number"])
    assert "living_room_strip_ambient" not in plain["input_boolean"]
    package = render(tmp_path / "b", _with_ambient())
    numbers = package["input_number"]
    for key, (lo, hi) in {"dark_lux": (0, 10000), "bright_lux": (0, 10000), "min_pct": (0, 100), "max_pct": (0, 100)}.items():
        helper = numbers[f"living_room_strip_ambient_{key}"]
        assert (helper["min"], helper["max"]) == (lo, hi) and "initial" not in helper
    assert "initial" not in package["input_boolean"]["living_room_strip_ambient"]


AMBIENT_CURVE = {
    "input_number.living_room_strip_ambient_dark_lux": "5",
    "input_number.living_room_strip_ambient_bright_lux": "300",
    "input_number.living_room_strip_ambient_min_pct": "20",
    "input_number.living_room_strip_ambient_max_pct": "100",
}


@pytest.mark.parametrize("lux, pct", [(2, 20), (5, 20), (39, 60), (300, 100), (1000, 100)])
def test_ambient_curve(tmp_path, lux, pct):
    automation = _automation(render(tmp_path, _with_ambient()), "living_room_strip_ambient")
    template = automation["actions"][0]["variables"]["brightness_pct"]
    states = {**AMBIENT_CURVE, "sensor.living_room_illuminance": str(lux)}
    import math
    env = jinja2.Environment()
    env.filters["float"] = lambda v, d=0: float(v) if str(v).replace(".", "", 1).lstrip("-").isdigit() else d
    env.filters["log"] = lambda v, base=math.e: math.log(v, base)
    env.globals["states"] = lambda e: states.get(e, "unavailable")
    got = float(env.from_string(template).render().strip())
    assert abs(got - pct) <= 1, (lux, got)


def test_ambient_follows_slow_changes_and_the_turn_on(tmp_path):
    automation = _automation(render(tmp_path, _with_ambient()), "living_room_strip_ambient")
    assert automation["mode"] == "single"
    triggers = automation["triggers"]
    # Every reading (a slow dusk moves in small steps) and the strip turning on.
    assert {"trigger": "state", "entity_id": "sensor.living_room_illuminance", "to": None} in triggers
    assert {"trigger": "state", "entity_id": STRIP_LIGHT, "to": "on"} in triggers
    assert {"condition": "state", "entity_id": STRIP_LIGHT, "state": "on"} in automation["conditions"]
    assert {"condition": "state", "entity_id": "input_boolean.living_room_strip_ambient", "state": "on"} in automation["conditions"]
    assert "unavailable" in yaml.safe_dump(automation["conditions"])
    # Changed only when the curve's brightness is 2 points or more from the light's.
    gate = automation["actions"][1]["value_template"]
    assert evaluate("{% set brightness_pct = 60 %}" + gate, {}, {STRIP_LIGHT: {"brightness": 153}}) == "False"  # 60 %
    assert evaluate("{% set brightness_pct = 63 %}" + gate, {}, {STRIP_LIGHT: {"brightness": 153}}) == "True"
    assert automation["actions"][-1] == {"delay": {"seconds": 10}}


def test_ambient_curve_falls_back_to_the_defaults_while_fresh(tmp_path):
    # A new input_number starts at its minimum (0): until the home sets the curve, the spec's
    # defaults apply, 5 lx -> 20 %, 300 lx -> 100 %, not a strip at 0 %.
    automation = _automation(render(tmp_path, _with_ambient()), "living_room_strip_ambient")
    template = automation["actions"][0]["variables"]["brightness_pct"]
    import math
    env = jinja2.Environment()
    env.filters["float"] = lambda v, d=0: float(v) if str(v).replace(".", "", 1).lstrip("-").isdigit() else d
    env.filters["log"] = lambda v, base=math.e: math.log(v, base)
    fresh = {k: "0" for k in AMBIENT_CURVE}
    for lux, pct in [(39, 60), (2, 20), (1000, 100)]:
        states = {**fresh, "sensor.living_room_illuminance": str(lux)}
        env.globals["states"] = lambda e, states=states: states.get(e, "unavailable")
        assert abs(float(env.from_string(template).render().strip()) - pct) <= 1, lux


@pytest.mark.parametrize('extra', [{}, {'board': 'm5stack-atom-echos3r'},
                                   {'board': None, 'oled': None, 'mic_gain': None}])
def test_atom_board_defaults_preserve_thin_file(extra):
    base = {'room': 'office', 'area': 'Office'}
    assert _device_files([{**base, **extra}]) == _device_files([base])


@pytest.mark.parametrize('oled', [False, True, None])
def test_pdm_board_selects_package_and_optional_oled(oled):
    text = _device_files([{'room': 'office', 'area': 'Office',
                          'board': 'esp32-s3-im73d122', 'oled': oled}])['audio-sensor-office.yaml']
    assert '/audio-sensor-pdm.yaml@audio-sensor/' in text
    assert ('/audio-sensor-oled.yaml@audio-sensor/' in text) is (oled is True)
    assert 'mic_gain:' not in text
    assert '/audio-sensor.yaml@' not in text


@pytest.mark.parametrize('extra, message', [
    ({'board': 'unknown'}, 'board must be'),
    ({'board': ''}, 'board must be'),
    ({'board': False}, 'board must be'),
    ({'oled': 'false'}, 'oled must be a boolean'),
    ({'oled': 1}, 'oled must be a boolean'),
    ({'oled': True}, 'oled requires esp32-s3-im73d122'),
    ({'board': 'esp32-s3-im73d122', 'mic_gain': '24DB'}, 'mic_gain is only supported on Atom'),
    ({'board': 'esp32-s3-im73d122', 'mic_gain': ''}, 'mic_gain is only supported on Atom'),
    ({'board': 'esp32-s3-im73d122', 'strip': {}}, 'strip is only supported on Atom'),
    ({'board': 'esp32-s3-im73d122', 'strip': False}, 'strip is only supported on Atom'),
])
def test_board_input_validation_in_both_renderers(tmp_path, extra, message):
    sensors = [{'room': 'office', 'area': 'Office', **extra}]
    with pytest.raises(dr.RenderError, match=message):
        _device_files(sensors)
    with pytest.raises(dr.RenderError, match=message):
        render_text(tmp_path, {'sensors': sensors})


def test_pdm_null_gain_strip_are_absent_and_ha_output_unchanged(tmp_path):
    base = {'room': 'office', 'area': 'Office'}
    pdm = {**base, 'board': 'esp32-s3-im73d122', 'oled': True, 'mic_gain': None, 'strip': None}
    assert render_text(tmp_path, {'sensors': [pdm]}) == render_text(tmp_path, {'sensors': [base]})
    assert 'mic_gain:' not in _device_files([pdm])['audio-sensor-office.yaml']


# ---- Every board fast while a sound map is watched (SPEC-067 Amendment 2, 2026-12-12) ----------------

MAP = "input_boolean.audio_sensor_map_watching"


def map_automation(package) -> dict:
    return next(a for a in package["automation"] if a["id"] == "audio_sensor_map_spectrum_rate")


def map_calls(package, states_by_id) -> list:
    """The select_option calls of the map automation's for-each, run with stub states."""
    actions = map_automation(package)["actions"]
    context = {}
    for name, template in actions[0]["variables"].items():
        context[name] = run_template(template, states_by_id, **context)
    loop = actions[1]["repeat"]
    calls = []
    for board in loop["for_each"]:
        step = loop["sequence"][0]
        ctx = {**context, "repeat": {"item": board}}
        if all(run_template(c["value_template"], states_by_id, **ctx) == "True" for c in step["if"]):
            inner = step["then"][0]
            calls.append((run_template(inner["target"]["entity_id"], states_by_id, **ctx),
                          run_template(inner["data"]["option"], states_by_id, **ctx)))
    return calls


def test_map_watching_flag_has_no_initial(demo):
    assert "initial" not in demo["input_boolean"]["audio_sensor_map_watching"]


def test_map_watching_puts_the_music_board_on_fast_whatever_the_choice(demo):
    option = rate_automation(demo)["actions"][0]["variables"]["option"]
    for choice, watching, sound_map, expected in (
        ("normal", "off", "on", "fast"), ("eco", "off", "on", "fast"), ("fast", "off", "off", "fast"),
        ("normal", "off", "off", "normal"),
    ):
        assert run_template(option, {RATE: choice, WATCHING: watching, MAP: sound_map}) == expected
    triggers = rate_automation(demo)["triggers"]
    assert any(t.get("entity_id") == MAP and t.get("to") == "on" for t in triggers)
    assert any(t.get("entity_id") == MAP and t.get("to") == "off" and t.get("for") == {"seconds": 10} for t in triggers)
    # A source change while the map is watched leaves the old board fast: the map still reads it.
    states = {RATE: "normal", WATCHING: "off", MAP: "on", SELECT: "Kids' room", LIVING_RATE: "fast", KIDS_RATE: "normal"}
    assert rate_calls(demo, states, {"id": "source", "from_state": {"state": "Living room"}})[0] == (LIVING_RATE, "fast")


def test_map_watching_puts_every_other_board_on_fast_and_back(demo):
    automation = map_automation(demo)
    assert automation["mode"] == "queued"
    triggers = automation["triggers"]
    assert any(t.get("entity_id") == MAP and t.get("to") == "on" for t in triggers)
    assert any(t.get("entity_id") == MAP and t.get("to") == "off" and t.get("for") == {"seconds": 10} for t in triggers)
    assert any(t.get("trigger") == "homeassistant" for t in triggers)
    assert any(t.get("entity_id") == SELECT for t in triggers)
    board = next(t for t in triggers if t.get("id") == "board")
    assert set(board["entity_id"]) == {LIVING_RATE, KIDS_RATE} and board["not_to"] == ["unavailable", "unknown"]
    on = {MAP: "on", SELECT: "Living room", LIVING_RATE: "normal", KIDS_RATE: "normal"}
    # The music board is the other automation's: only the kids' board here.
    assert map_calls(demo, on) == [(KIDS_RATE, "fast")]
    assert map_calls(demo, {**on, MAP: "off", KIDS_RATE: "fast"}) == [(KIDS_RATE, "normal")]
    assert map_calls(demo, {**on, KIDS_RATE: "fast"}) == [], "already fast: nothing sent"
    assert map_calls(demo, {**on, KIDS_RATE: "unavailable"}) == []


# ---- A board left out of the sound maps by hand (the maintainer, 2026-12-12) ------------------------

def test_each_board_has_a_left_out_switch_without_initial(demo):
    for prefix in ("living_room", "kids_room"):
        switch = demo["input_boolean"][f"{prefix}_sound_map_left_out"]
        assert "initial" not in switch, "a fresh switch is off: the board is in the maps"
        assert "left out of sound maps" in switch["name"]


def test_offset_sensor_carries_the_left_out_switch(demo):
    """floorplan finds a board's offset sensor by its `spectrum` attribute; `left_out` tells it to leave the board out."""
    left_out = templates(demo)["audio_sensor_kids_room_spl_offset"]["attributes"]["left_out"]
    assert evaluate(left_out, {"input_boolean.kids_room_sound_map_left_out": "on"}) == "True"
    assert evaluate(left_out, {"input_boolean.kids_room_sound_map_left_out": "off"}) == "False"
    assert evaluate(left_out, {}) == "False"
