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
    assert len(sensors) == 2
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
