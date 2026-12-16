"""SPEC-085 §5: live-sound's package: the tempo sensor only with `analysis`, its template on /analysis JSON."""
from pathlib import Path

import jinja2
import pytest
import yaml
from domosenso_render import render_component

COMPONENT = Path(__file__).resolve().parents[1] / "components/live-sound"
BASE = {"gateway_name": "live-sound-gateway", "bssid": "AA:BB:CC:DD:EE:01", "boards": [], "relay_port": 8124}


def render(tmp_path, **inputs):
    render_component(COMPONENT, {**BASE, **inputs}, tmp_path, ["en"])
    p = tmp_path / "package.yaml"
    return yaml.safe_load(p.read_text()) if p.exists() else None


def test_no_package_without_analysis(tmp_path):
    assert render(tmp_path) is None


def test_rest_sensor(tmp_path):
    pkg = render(tmp_path, analysis=True, screen_host="screen-host.local")
    rest = pkg["rest"][0]
    assert rest["resource"] == "http://screen-host.local:8125/analysis"
    s = rest["sensor"][0]
    assert s["unique_id"] == "live_sound_tempo" and s["unit_of_measurement"] == "BPM"
    assert s["json_attributes"] == ["component", "confidence", "state", "board"]
    env = jinja2.Environment()
    env.filters["float"] = lambda v, d=0: float(v) if v is not None else d
    value = lambda js: env.from_string(s["value_template"]).render(value_json=js).strip()
    assert value({"tempo": {"bpm": 118.4, "state": "locked"}}) == "118"
    assert value({"tempo": {"bpm": 118.4, "state": "held"}}) == "118"
    assert value({"tempo": {"bpm": 97.0, "state": "searching"}}) == "None"
    assert value({"tempo": {"bpm": None, "state": "none"}}) == "None"
    assert render(tmp_path / "p", analysis=True, screen_host="10.0.0.5", analysis_port=9000)["rest"][0]["resource"] \
        == "http://10.0.0.5:9000/analysis"


@pytest.mark.parametrize("host", [None, "", "http://x", "x:8125", "a b"])
def test_screen_host_required_and_plain(tmp_path, host):
    with pytest.raises(Exception, match="screen_host"):
        render(tmp_path, analysis=True, **({} if host is None else {"screen_host": host}))


def test_energy_sensor(tmp_path):
    """SPEC-086 §2: a second sensor on the same resource, the room's energy in %, unknown unless music."""
    pkg = render(tmp_path, analysis=True, screen_host="screen-host.local")
    sensors = pkg["rest"][0]["sensor"]
    assert len(sensors) == 7
    s = sensors[1]
    assert s["unique_id"] == "live_sound_energy" and s["unit_of_measurement"] == "%"
    assert s["state_class"] == "measurement" and s["icon"] == "mdi:palette"
    assert s["json_attributes_path"] == "$.energy"
    assert s["json_attributes"] == ["loudness", "activity", "brightness"]
    env = jinja2.Environment()
    env.filters["float"] = lambda v, d=0: float(v) if v is not None else d
    value = lambda js: env.from_string(s["value_template"]).render(value_json=js).strip()
    assert value({"energy": {"energy": 0.567, "state": "music"}}) == "57"
    assert value({"energy": {"energy": None, "state": "music"}}) == "None"
    assert value({"energy": {"energy": 0.4, "state": "silent"}}) == "None"
    assert value({}) == "None"


def test_boomy_notes_sensor(tmp_path):
    """SPEC-088 §2: a third sensor on the same resource, the top note; the view reads the attributes."""
    s = render(tmp_path, analysis=True, screen_host="screen-host.local")["rest"][0]["sensor"][2]
    assert s["unique_id"] == "live_sound_boomy_notes" and s["icon"] == "mdi:music-clef-bass"
    assert "state_class" not in s and "unit_of_measurement" not in s
    assert s["json_attributes_path"] == "$.boomy"
    assert s["json_attributes"] == ["state", "board", "source", "top", "evening", "week", "needed_minutes"]
    value = lambda js: jinja2.Environment().from_string(s["value_template"]).render(value_json=js).strip()
    assert value({"boomy": {"state": "ready", "top": {"note": "G1", "db": 6.1}}}) == "G1"
    assert value({"boomy": {"state": "listening", "top": None}}) == "None"
    assert value({}) == "None"


def test_room_curve_sensor(tmp_path):
    """SPEC-090: a fourth sensor on the same resource, the minutes of music counted; the view reads
    the curves from the attributes."""
    s = render(tmp_path, analysis=True, screen_host="screen-host.local")["rest"][0]["sensor"][3]
    assert s["unique_id"] == "live_sound_room_curve" and s["icon"] == "mdi:chart-bell-curve"
    assert s["unit_of_measurement"] == "min" and "state_class" not in s
    assert s["json_attributes_path"] == "$.room_curve"
    assert s["json_attributes"] == ["state", "reference", "horizon", "minutes", "needed_minutes", "notes", "boards", "compare"]
    env = jinja2.Environment()
    env.filters["float"] = lambda v, d=0: float(v) if v is not None else d
    value = lambda js: env.from_string(s["value_template"]).render(value_json=js).strip()
    assert value({"room_curve": {"state": "ready", "minutes": 42.27}}) == "42.3"
    assert value({"room_curve": {"state": "listening", "minutes": 3}}) == "3.0"
    assert value({"room_curve": {"state": "one_board", "minutes": 0}}) == "None"
    assert value({}) == "None"


def test_room_curve_before_and_after_controls(tmp_path):
    """SPEC-091: two buttons, two rest commands to the analysis, two automations; only with analysis."""
    pkg = render(tmp_path, analysis=True, screen_host="screen-host.local")
    assert set(pkg["input_button"]) == {"live_sound_room_curve_mark", "live_sound_room_curve_clear"}
    assert pkg["rest_command"]["live_sound_room_curve_mark"]["url"] == "http://screen-host.local:8125/room_curve/mark"
    assert pkg["rest_command"]["live_sound_room_curve_clear"]["url"] == "http://screen-host.local:8125/room_curve/clear"
    autos = {a["id"]: a for a in pkg["automation"]}
    assert set(autos) == {"live_sound_room_curve_mark", "live_sound_room_curve_clear", "live_sound_room_offsets"}
    a = autos["live_sound_room_curve_mark"]
    assert a["triggers"][0]["entity_id"] == "input_button.live_sound_room_curve_mark"
    assert "unknown" not in str(a["triggers"][0].get("not_from")), "the first press goes from unknown"
    assert a["actions"][0]["action"] == "rest_command.live_sound_room_curve_mark" and a["actions"][0]["continue_on_error"]
    msg = a["actions"][1]["then"][0]["data"]["message"]
    env = jinja2.Environment()
    text = lambda reply: env.from_string(msg).render(reply=reply).strip()
    assert "10 minutes of music" in text({"status": 409})
    assert "reinstall" in text({"status": 404})
    assert "did not answer" in text({"status": 0})


def test_landscape_sensor_volume_command_and_recorder(tmp_path):
    """SPEC-092: the landscape on its own 5 s resource, the volume rest_command, no history."""
    pkg = render(tmp_path, analysis=True, screen_host="screen-host.local")
    assert [r["scan_interval"] for r in pkg["rest"]] == [10, 5]
    rest = pkg["rest"][1]
    assert rest["resource"] == "http://screen-host.local:8125/analysis"
    s = rest["sensor"][0]
    assert s["unique_id"] == "live_sound_landscape" and "unit_of_measurement" not in s
    assert s["json_attributes_path"] == "$.landscape"
    assert s["json_attributes"] == ["board", "column_s", "bands_hz", "until", "columns", "cells", "loudness",
                                    "music", "bpm", "key", "chord", "chroma", "harmony", "volume_steps",
                                    "volume_level", "key_ref", "chroma_ref", "music_ref"]
    env = jinja2.Environment()
    env.filters["int"] = lambda v, d=0: int(v) if v is not None else d
    value = lambda js: env.from_string(s["value_template"]).render(value_json=js).strip()
    assert value({"landscape": {"columns": 87}}) == "87"
    assert value({"landscape": {"columns": 0}}) == "0"
    assert value({}) == "None", "an analysis older than the landscape: unknown"
    cmd = pkg["rest_command"]["live_sound_landscape_volume"]
    assert cmd["method"] == "GET"
    env.filters["float"] = lambda v, d=0: float(v) if v is not None else d
    assert env.from_string(cmd["url"]).render(level=0.35) == "http://screen-host.local:8125/landscape/volume?level=0.35"
    cmd = pkg["rest_command"]["live_sound_landscape_track"]
    assert cmd["method"] == "GET"
    assert env.from_string(cmd["url"]).render(start=1797447557.5) == "http://screen-host.local:8125/landscape/track?start=1797447557.5"
    assert pkg["recorder"]["exclude"]["entities"] == ["sensor.live_sound_landscape"]


def test_room_level_sensor_and_offsets_push(tmp_path):
    """SPEC-093: the room's level from /analysis, and each listed board's calibration pushed to it."""
    pkg = render(tmp_path, analysis=True, screen_host="screen-host.local",
                 boards=[{"name": "Sofa", "mac": "AA:BB:CC:DD:EE:10"}, {"name": "Desk", "mac": "aa:bb:cc:dd:ee:11"}])
    s = pkg["rest"][0]["sensor"][4]
    assert s["unique_id"] == "live_sound_room_level" and s["device_class"] == "sound_pressure"
    assert s["state_class"] == "measurement" and s["json_attributes_path"] == "$.room"
    env = jinja2.Environment()
    env.filters["float"] = lambda v, d=0: float(v) if v is not None else d
    value = lambda js: env.from_string(s["value_template"]).render(value_json=js).strip()
    assert value({"room": {"state": "live", "level_db": 63.27}}) == "63.3"
    assert value({"room": {"state": "none", "level_db": None}}) == "None"
    assert value({}) == "None"
    cmd = pkg["rest_command"]["live_sound_room_offsets"]
    assert cmd["url"].startswith("http://screen-host.local:8125/room/offsets?mac=") and cmd["method"] == "GET"
    a = {x["id"]: x for x in pkg["automation"]}["live_sound_room_offsets"]
    assert a["actions"][0]["repeat"]["for_each"] == ["aa:bb:cc:dd:ee:10", "aa:bb:cc:dd:ee:11"]
    call = a["actions"][0]["repeat"]["sequence"][1]["then"][0]
    assert call["action"] == "rest_command.live_sound_room_offsets" and call["continue_on_error"]
    bands = lambda b: env.from_string(call["data"]["bands"]).render(state_attr=lambda e, k: b).strip()
    assert bands([0.5, -1, 2]) == "0.5,-1,2" and bands("1,2") == "1,2" and bands(None) == ""


def test_room_check_sensor_calibrated_push_and_notices(tmp_path):
    """SPEC-094: the check from /analysis, the calibrated flag in the push, and live-sound.room_check
    per board the check names, valid against notices.yaml."""
    import sys
    from datetime import timedelta
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from notices import load_notices, validate_notice
    from test_notices_hub import NOW, entity, evaluate
    pkg = render(tmp_path, analysis=True, screen_host="screen-host.local",
                 boards=[{"name": "Sofa", "mac": "aa:bb:cc:dd:ee:10"}])
    s = pkg["rest"][0]["sensor"][5]
    assert s["unique_id"] == "live_sound_room_check" and s["json_attributes_path"] == "$.room.check"
    env = jinja2.Environment()
    assert env.from_string(s["value_template"]).render(value_json={"room": {"check": {"state": "check"}}}).strip() == "check"
    assert env.from_string(s["value_template"]).render(value_json={}).strip() == "none"
    assert pkg["rest_command"]["live_sound_room_offsets"]["url"].endswith(
        "&calibrated={{ 'true' if calibrated | default(false) | bool else 'false' }}")
    a = {x["id"]: x for x in pkg["automation"]}["live_sound_room_offsets"]
    assert "calibrated" in a["actions"][0]["repeat"]["sequence"][1]["then"][0]["data"]

    sensor = [x for b in pkg["template"] for x in b.get("sensor", []) if x.get("unique_id") == "live_sound_notices"][0]
    stamp = NOW.isoformat()
    check = {"findings": [{"board": "aa:bb:cc:dd:ee:10", "finding": "calibration"}],
             "boards": [{"mac": "aa:bb:cc:dd:ee:10", "agree_db": -8.2, "floor_bands": 1}]}
    states = {"sensor.live_sound_room_check": ("check", check)}
    ev = lambda key, this=None: evaluate(sensor["attributes"][key] if key != "state" else sensor["state"], NOW, states,
                                         this=this or entity(), stamp=stamp)
    notices = ev("notices")
    assert ev("state") == 1 and len(notices) == 1
    n = notices[0]
    assert n["id"] == "live-sound.room_check/device:aabbccddee10" and n["subject"]["key"] == "aabbccddee10" and n["because"] == ["calibration"]
    assert n["text"]["vars"] == {"board": "aa:bb:cc:dd:ee:10", "agree": -8.2, "floor": 1}
    assert n["time"]["stale_after"] == (NOW + timedelta(minutes=10)).isoformat()
    manifest = yaml.safe_load((COMPONENT / "component.yaml").read_text(encoding="utf-8"))
    assert validate_notice(n, load_notices(COMPONENT, manifest, COMPONENT.parents[1])) == []
    earlier = "2026-01-01T00:00:00+00:00"
    kept = ev("notices", this=entity("1", {"started": {n["id"]: earlier}}))
    assert kept[0]["since"] == earlier
    states["sensor.live_sound_room_check"] = ("ok", {"findings": [], "boards": []})
    assert ev("state") == 0 and ev("notices") == [] and ev("started") == {}


def test_offsets_found_through_the_spectrum_sensors_device(tmp_path):
    """audio-sensor's offset sensors are template sensors without a device (found in a home on
    2026-12-15): the board is found through the `spectrum` attribute, whose sensor's device carries the
    MAC; a sensor with neither a device nor a spectrum is skipped, not an error."""
    from types import SimpleNamespace as NS
    pkg = render(tmp_path, analysis=True, screen_host="screen-host.local",
                 boards=[{"name": "Sofa", "mac": "AA:BB:CC:DD:EE:10"}, {"name": "Desk", "mac": "aa:bb:cc:dd:ee:11"}])
    a = {x["id"]: x for x in pkg["automation"]}["live_sound_room_offsets"]
    tpl = a["actions"][0]["repeat"]["sequence"][0]["variables"]["sensor"]
    sensors = [
        NS(entity_id="sensor.music_spl_offset", attributes={"component": "audio-sensor"}),   # an alias, no spectrum
        NS(entity_id="sensor.room_spl_offset", attributes={}),                                # not audio-sensor's
        NS(entity_id="sensor.desk_spl_offset", attributes={"component": "audio-sensor", "spectrum": "sensor.desk_spectrum"}),
        NS(entity_id="sensor.sofa_spl_offset", attributes={"component": "audio-sensor", "spectrum": "sensor.sofa_spectrum"}),
    ]
    devices = {"sensor.sofa_spectrum": "dev1", "sensor.desk_spectrum": "dev2"}
    conns = {"dev1": {("mac", "AA:BB:CC:DD:EE:10")}, "dev2": {("mac", "aa:bb:cc:dd:ee:11")}}

    def device_id(e):
        if not e:
            raise ValueError("Must provide a device or entity ID")      # as Home Assistant does
        return devices.get(e)

    def device_attr(d, k):
        if not d:
            raise ValueError("Must provide a device or entity ID")
        return conns.get(d) if k == "connections" else None

    env = jinja2.Environment()
    render_for = lambda mac: env.from_string(tpl).render(
        states=NS(sensor=sensors), device_id=device_id, device_attr=device_attr, repeat=NS(item=mac)).strip()
    assert render_for("aa:bb:cc:dd:ee:10") == "sensor.sofa_spl_offset"
    assert render_for("aa:bb:cc:dd:ee:11") == "sensor.desk_spl_offset"
    assert render_for("aa:bb:cc:dd:ee:99") == ""


def test_offsets_url_takes_bands_as_text_or_as_the_tuple_home_assistant_makes(tmp_path):
    """Home Assistant renders the automation's "3.8,5.2,..." to a native tuple before the rest_command
    sees it; urlencode of a tuple failed ("cannot unpack non-iterable float object")."""
    pkg = render(tmp_path, analysis=True, screen_host="screen-host.local")
    url = pkg["rest_command"]["live_sound_room_offsets"]["url"]
    env = jinja2.Environment()
    env.filters["float"] = lambda v, d=0: float(v)
    env.filters["bool"] = lambda v, d=False: str(v).lower() in ("true", "on", "yes", "1")   # Home Assistant's
    go = lambda bands: env.from_string(url).render(mac="aa:bb:cc:dd:ee:10", offset=104.8, bands=bands)
    want = "bands=3.8%2C5.2%2C-1"
    assert want in go((3.8, 5.2, -1)) and want in go([3.8, 5.2, -1]) and want in go("3.8,5.2,-1")
    assert "bands=4.5" in go(4.5)


REF = {"analysis": True, "screen_host": "screen-host.local", "reference_device": "hw:Loopback,1,0",
       "reference_zone": "media_player.analysis_reference", "reference_with": "media_player.living_room"}


def test_reference_sensor_and_landscape_fields(tmp_path):
    """SPEC-095: sensor.live_sound_reference from $.reference; the landscape carries the player's key."""
    pkg = render(tmp_path, **REF)
    s = {x["unique_id"]: x for x in pkg["rest"][0]["sensor"]}["live_sound_reference"]
    assert s["json_attributes_path"] == "$.reference"
    assert s["json_attributes"] == ["device", "rate", "level_dbfs", "key", "agree"]
    env = jinja2.Environment()
    assert env.from_string(s["value_template"]).render(value_json={"reference": {"state": "live"}}).strip() == "live"
    assert env.from_string(s["value_template"]).render(value_json={}).strip() == "unknown"
    land = {x["unique_id"]: x for x in pkg["rest"][1]["sensor"]}["live_sound_landscape"]
    assert {"key_ref", "chroma_ref", "music_ref"} <= set(land["json_attributes"])


def test_reference_join_automation(tmp_path):
    pkg = render(tmp_path, **REF)
    a = {x["id"]: x for x in pkg["automation"]}["live_sound_reference_join"]
    assert a["triggers"] == [{"trigger": "state", "entity_id": "media_player.living_room", "to": "playing"}]
    cond = a["conditions"][0]["value_template"]
    assert "media_player.analysis_reference" in cond and "group_members" in cond
    assert a["actions"] == [{"action": "media_player.join", "target": {"entity_id": "media_player.living_room"},
                             "data": {"group_members": ["media_player.analysis_reference"]}}]
    pkg = render(tmp_path / "b", **{**REF, "reference_zone": None})
    assert "live_sound_reference_join" not in {x["id"] for x in pkg["automation"]}


def test_reference_silent_notice(tmp_path):
    import sys
    from datetime import timedelta
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from notices import load_notices, validate_notice
    from test_notices_hub import NOW, entity, evaluate
    pkg = render(tmp_path, **REF)
    sensor = [x for b in pkg["template"] for x in b.get("sensor", []) if x.get("unique_id") == "live_sound_notices"][0]
    manifest = yaml.safe_load((COMPONENT / "component.yaml").read_text(encoding="utf-8"))
    kinds = load_notices(COMPONENT, manifest, COMPONENT.parents[1])

    def notices(ref_state, played_min):
        states = {"sensor.live_sound_reference": (ref_state, {}),
                  "media_player.living_room": ("playing", {}, NOW - timedelta(minutes=played_min))}
        return evaluate(sensor["attributes"]["notices"], NOW, states, this=entity(), stamp=NOW.isoformat())

    for state in ("idle", "silent"):
        n = notices(state, 3)
        assert len(n) == 1 and n[0]["kind"] == "live-sound.reference_silent", n
        assert validate_notice(n[0], kinds) == []
        assert n[0]["because"] == [state]
    assert notices("live", 3) == [] and notices("idle", 1) == []
