"""The awnings component's producer of home notices (SPEC-078): awnings.wind while the wind sensor is on."""
import copy
import json
from pathlib import Path

import pytest
import yaml

from domosenso_render import render_component
from notices import load_notices, validate_notice
from test_notices_hub import NOW, entity, evaluate  # the hub's Home Assistant template harness

REPO = Path(__file__).resolve().parent.parent
COMPONENT = REPO / "components/awnings"
WIND = "binary_sensor.awnings_wind"
STAMP = NOW.isoformat()
EARLIER = "2026-12-10T08:15:00+01:00"


def render(tmp_path, **changes):
    inputs = yaml.safe_load((REPO / "examples/demo-home/inputs/awnings.yaml").read_text())
    for key, value in changes.items():
        if value is None:
            inputs.pop(key, None)
        else:
            inputs[key] = value
    render_component(COMPONENT, inputs, tmp_path, ["en"])
    return yaml.safe_load((tmp_path / "package.yaml").read_text())


def producer(package):
    found = [(block, sensor) for block in package["template"] for sensor in block.get("sensor", [])
             if sensor.get("unique_id") == "awnings_notices"]
    assert len(found) == 1
    return found[0]


def produce(package, state, this=None):
    """One evaluation of the producer: (state, notices, started) as Home Assistant stores them."""
    _, sensor = producer(package)
    states = {} if state is None else {WIND: (state, {})}
    values = dict(this=this if this is not None else entity(), stamp=STAMP)
    return tuple(evaluate(template, NOW, states, **values) for template in
                 (sensor["state"], sensor["attributes"]["notices"], sensor["attributes"]["started"]))


def kinds():
    manifest = yaml.safe_load((COMPONENT / "component.yaml").read_text(encoding="utf-8"))
    return load_notices(COMPONENT, manifest, REPO)


def test_the_producer_raises_one_valid_notice_while_the_wind_sensor_is_on(tmp_path):
    package = render(tmp_path)
    block, sensor = producer(package)
    assert sensor["default_entity_id"] == "sensor.awnings_notices"
    assert sensor["attributes"]["component"] == "awnings"
    assert {"trigger": "homeassistant", "event": "start"} in block["triggers"]
    assert {"trigger": "time_pattern", "minutes": "/1"} in block["triggers"]
    assert {"trigger": "state", "entity_id": WIND} in block["triggers"]
    state, notices, started = produce(package, "on")
    assert state == 1 and [n["id"] for n in notices] == ["awnings.wind"]
    notice = notices[0]
    assert validate_notice(notice, kinds()) == []
    assert (notice["since"], notice["updated"]) == (STAMP, STAMP) and started == {"awnings.wind": STAMP}
    assert notice["facts"] == [{"role": "wind_alarm", "value": "on", "entity": WIND}]
    assert "sensor.awnings_notices" in package["recorder"]["exclude"]["entities"]


def test_off_raises_nothing_and_forgets_the_start(tmp_path):
    package = render(tmp_path)
    assert produce(package, "off", entity("1", {"started": {"awnings.wind": EARLIER}})) == (0, [], {})


def test_since_comes_from_started_and_survives_an_unreadable_sensor(tmp_path):
    package = render(tmp_path)
    this = entity("1", {"started": {"awnings.wind": EARLIER}})
    _, notices, started = produce(package, "on", this)
    assert [(n["since"], n["updated"]) for n in notices] == [(EARLIER, STAMP)] and started == {"awnings.wind": EARLIER}
    for unreadable in ("unavailable", "unknown", None):
        assert produce(package, unreadable, this) == (0, [], {"awnings.wind": EARLIER})
    # Unreadable with nothing kept: nothing starts.
    assert produce(package, "unavailable") == (0, [], {})


@pytest.mark.parametrize("stored", ["2026-12-10T08:15:00", "yesterday", 7, None, ["2026-12-10T08:15:00+01:00"]])
def test_a_restored_start_counts_only_as_a_time_with_a_zone(tmp_path, stored):
    package = render(tmp_path)
    _, notices, started = produce(package, "on", entity("1", {"started": {"awnings.wind": stored}}))
    assert [n["since"] for n in notices] == [STAMP] and started == {"awnings.wind": STAMP}


def test_without_a_wind_sensor_the_producer_is_rendered_with_an_empty_list(tmp_path):
    package = render(tmp_path, wind_sensor=None, notify=None)
    block, sensor = producer(package)
    assert sensor["state"].strip() == "{{ 0 }}" and sensor["attributes"]["notices"].strip() == "{{ [] }}"
    assert all(trigger["trigger"] != "state" for trigger in block["triggers"])


def test_the_example_is_the_producers_shape(tmp_path):
    example = json.loads((COMPONENT / "notices/examples/wind.json").read_text())
    _, notices, _ = produce(render(tmp_path), "on")
    notice = copy.deepcopy(notices[0])
    for item in (example, notice):
        for key in ("since", "updated", "time"):
            item.pop(key)
    assert notice == example
