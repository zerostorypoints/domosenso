"""The home inputs file (home.inputs.yaml): the shape components read about rooms and outside."""
from pathlib import Path

import pytest

from domosenso_cli.errors import DomosensoError
from domosenso_cli.schema import load_validated

DEMO = Path(__file__).resolve().parent.parent / "examples" / "demo-home" / "home.inputs.yaml"


def load(tmp_path, text: str):
    path = tmp_path / "home.inputs.yaml"
    path.write_text(text, encoding="utf-8")
    return load_validated(path, "home-inputs")


def test_demo_home_inputs_are_valid():
    data = load_validated(DEMO, "home-inputs")
    assert len(data["rooms"]) == 3


def test_room_name_may_be_a_string_or_a_language_map(tmp_path):
    load(tmp_path, "rooms:\n  - {id: kitchen, name: Kitchen}\n")
    load(tmp_path, "rooms:\n  - id: kitchen\n    name: {en: Kitchen, pl: Kuchnia}\n")


def test_unknown_room_key_is_refused(tmp_path):
    with pytest.raises(DomosensoError, match="windows"):
        load(tmp_path, "rooms:\n  - {id: x, name: X, windows: []}\n")


def test_room_id_must_be_a_slug(tmp_path):
    with pytest.raises(DomosensoError, match=r"rooms\.0\.id"):
        load(tmp_path, "rooms:\n  - {id: Living Room, name: X}\n")


def test_air_needs_at_least_one_reading(tmp_path):
    with pytest.raises(DomosensoError):
        load(tmp_path, "rooms:\n  - {id: x, name: X, air: {}}\n")


def test_bad_entity_id_is_refused(tmp_path):
    with pytest.raises(DomosensoError):
        load(tmp_path, "rooms:\n  - {id: x, name: X, lights: Living room}\n")



# Decision record of #219 (agreement 9): optional shared labels and order for covers, contacts and
# locks per room; an entity id or {entity, name}, the name one string or one per language.
def _validate(tmp_path, room):
    import yaml
    path = tmp_path / "home.inputs.yaml"
    path.write_text(yaml.safe_dump({"rooms": [{"id": "living_room", "name": "Living room", **room}]}))
    return load_validated(path, "home-inputs")


def test_room_covers_contacts_locks_are_optional_lists(tmp_path):
    _validate(tmp_path, {
        "covers": ["cover.living_room_blind", {"entity": "cover.terrace_awning", "name": {"en": "Awning", "de": "Markise"}}],
        "contacts": [{"entity": "binary_sensor.terrace_door", "name": "Terrace door"}],
        "locks": ["lock.front_door"]})


@pytest.mark.parametrize("bad", [{"covers": []}, {"covers": ["cover.a", "cover.a"]}, {"locks": [{"name": "x"}]},
                                 {"contacts": [{"entity": "binary_sensor.a", "name": "A", "area": "x"}]},
                                 {"covers": "cover.a"}])
def test_room_covers_contacts_locks_refuse_bad_shapes(tmp_path, bad):
    with pytest.raises(DomosensoError):
        _validate(tmp_path, bad)


# P3: a room's lights may be one entity (a group) or several, as the Ramka lists them.
def test_room_lights_one_or_several(tmp_path):
    _validate(tmp_path, {"lights": "light.living_room"})
    _validate(tmp_path, {"lights": ["light.ceiling", "light.reading_lamp"]})
    _validate(tmp_path, {"lights": [{"entity": "light.ceiling", "name": {"en": "Ceiling", "de": "Decke"}}, "light.reading_lamp"]})
    for bad in ([], ["light.a", "light.a"], ["not an entity"]):
        with pytest.raises(DomosensoError):
            _validate(tmp_path, {"lights": bad})


def test_energy_section_accepted(tmp_path):
    load(
        tmp_path,
        """rooms:
  - {id: x, name: X}
energy:
  price: sensor.electricity_price
  loads:
    - id: printer
      label: 3D printer
      meter: sensor.office_desk_energy
      activity: sensor.printer_print_status
      active: [prepare, running, pause]
      finished: [finish, failed]
      estimate: {start_kwh: 0.025, per_hour_kwh: 0.12, tolerance: 0.4}
""",
    )


def test_energy_unknown_key_rejected(tmp_path):
    with pytest.raises(DomosensoError, match="tariff"):
        load(tmp_path, "rooms:\n  - {id: x, name: X}\nenergy: {tariff: x}\n")


def test_energy_load_requires_meter_and_activity(tmp_path):
    with pytest.raises(DomosensoError, match="meter"):
        load(
            tmp_path,
            "rooms:\n  - {id: x, name: X}\nenergy:\n  loads:\n    - {id: p, label: P, activity: sensor.a}\n",
        )
    with pytest.raises(DomosensoError, match="activity"):
        load(
            tmp_path,
            "rooms:\n  - {id: x, name: X}\nenergy:\n  loads:\n    - {id: p, label: P, meter: sensor.m}\n",
        )


def test_a_device_may_name_the_shared_meter_it_is_behind(tmp_path):
    load(tmp_path, "rooms:\n  - {id: living, name: Living}\ndevices:\n  - {id: tv, kind: tv, area: living_room, behind: tv_strip}\n")
    with pytest.raises(DomosensoError, match="behind"):
        load(tmp_path, "rooms:\n  - {id: living, name: Living}\ndevices:\n  - {id: tv, kind: tv, behind: TV strip}\n")


def test_supplies_and_the_battery_of_a_home():
    import json
    from pathlib import Path

    import jsonschema
    schema = json.loads((Path(__file__).resolve().parents[1] / "schemas/home-inputs.schema.json").read_text())
    good = {"rooms": [{"id": "a", "name": "A"}], "energy": {"price": "sensor.p", "battery": {"charged_from": "main", "power": "sensor.b", "capacity": 10},
            "supplies": [{"id": "main", "name": "Main", "fed_by": [{"from": "grid", "power": {"sum": [{"entity": "sensor.l1", "factor": 0.5}]}}]}]}}
    jsonschema.validate(good, schema)
    for wrong in ({"supplies": []}, {"supplies": [{"id": "main", "name": "Main", "fed_by": []}]}, {"battery": {"capacity": 0}}, {"battery": {"positive": "up"}}):
        with pytest.raises(jsonschema.ValidationError):
            jsonschema.validate({"rooms": [{"id": "a", "name": "A"}], "energy": wrong}, schema)
