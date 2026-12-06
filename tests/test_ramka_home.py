"""P3: the Ramka on the shared home model (templates/_home.jinja). An input the Ramka's own file gives
wins unchanged; without it, lights, climate, outside, air, weather, covers and status contacts/locks
come from the home inputs."""
import copy
from pathlib import Path

import yaml

import domosenso_render as dr

REPO = Path(__file__).resolve().parent.parent
COMP = REPO / "components" / "ramka"
DEMO = REPO / "examples" / "demo-home"
MOVED = ("lights", "climate", "outside", "air", "weather", "covers")


def _inputs() -> dict:
    return yaml.safe_load((DEMO / "inputs/ramka.yaml").read_text(encoding="utf-8"))


def _home() -> dict:
    return yaml.safe_load((DEMO / "home.inputs.yaml").read_text(encoding="utf-8"))


def _texts(out: Path, inputs: dict, **kw) -> dict[str, str]:
    dr.render_component(COMP, inputs, out, ["en"], **kw)
    return {p.name: p.read_text(encoding="utf-8") for p in sorted(out.glob("*.yaml"))}


def test_the_ramkas_own_inputs_win_unchanged(tmp_path):
    """The demo's Ramka lists everything itself: the home inputs change nothing it renders."""
    alone = _texts(tmp_path / "alone", _inputs())
    home = _home()
    del home["energy"]  # not an input the Ramka lists itself: it only reaches the cards (SPEC-066)
    with_home = _texts(tmp_path / "home", _inputs(), home=home)
    assert alone.keys() == with_home.keys()
    for name in alone:
        assert alone[name] == with_home[name], name


def test_without_its_own_lists_the_ramka_takes_the_homes_rooms(tmp_path):
    inputs = _inputs()
    for key in MOVED:
        inputs.pop(key, None)
    inputs.pop("status", None)
    home = _home()
    home["rooms"][0]["covers"] = [{"entity": "cover.awning_living_room", "name": "Terrace awning"}]
    home["rooms"][0]["contacts"] = [{"entity": "binary_sensor.terrace_door", "name": "Terrace door"}]
    texts = _texts(tmp_path / "out", inputs, home=home)
    everything = "\n".join(texts.values())
    living, bedroom, office = home["rooms"]
    assert living["lights"] in everything and office["lights"] in everything
    for room in (living, bedroom):
        assert room["climate"]["temperature"] in everything
        assert room["climate"]["humidity"] in everything
    assert home["outside"]["temperature"] in everything
    assert home["weather"] in everything
    assert living["air"]["co2"] in everything, "the first room with air is the Air page's"
    assert "cover.awning_living_room" in everything and "Terrace awning" in everything
    assert "binary_sensor.terrace_door" in everything and "Terrace door" in everything
    # The room's name labels its lights and its climate widget.
    assert "Living room" in everything and "Bedroom" in everything


def test_one_input_of_its_own_and_the_rest_from_the_home(tmp_path):
    inputs = _inputs()
    for key in ("lights", "outside", "air", "weather", "covers"):
        inputs.pop(key, None)
    own_climate = copy.deepcopy(inputs["climate"])
    texts = _texts(tmp_path / "out", inputs, home=_home())
    everything = "\n".join(texts.values())
    for row in own_climate:
        assert row["temperature"] in everything, "the Ramka's own climate list stays"
    assert _home()["weather"] in everything


# P3.3: `thresholds: climate-air` points the wall at climate-air's helpers.
def test_shared_thresholds_point_the_wall_at_climate_air(tmp_path):
    inputs = {**_inputs(), "thresholds": "climate-air"}
    texts = _texts(tmp_path / "out", inputs, home=_home())
    dashboard, settings, package = texts["dashboard.en.yaml"], texts["ramka-settings.en.yaml"], texts["package.yaml"]
    for reading in ("score", "co2", "pm2_5"):
        assert f"input_number.climate_air_{reading}_fair" in dashboard
        assert f"input_number.climate_air_{reading}_poor" in dashboard
    assert "input_number.ramka_air_co2_raised" not in dashboard, "the cards read climate-air's limits"
    assert "input_number.climate_air_co2_fair" in settings, "the settings page changes climate-air's limits"
    # The comfort map, keyed by each home room's temperature sensor.
    board = yaml.safe_load(dashboard)
    found = []
    def walk(node):
        if isinstance(node, dict):
            if "comfort" in node:
                found.append(node["comfort"])
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)
    walk(board)
    assert found and found[0]["sensor.living_room_temperature"] == {
        "temp_low": "input_number.climate_air_living_room_temp_low", "temp_high": "input_number.climate_air_living_room_temp_high",
        "hum_low": "input_number.climate_air_living_room_humidity_low", "hum_high": "input_number.climate_air_living_room_humidity_high"}
    # The Ramka's own helpers stay for one release and follow climate-air's.
    assert "input_number.ramka_air_co2_raised" in package or "ramka_air_co2_raised:" in package
    automations = yaml.safe_load(package)["automation"]
    (follow,) = [a for a in automations if a["id"] == "ramka_air_limits_follow_climate_air"]
    assert "input_number.climate_air_co2_fair" in follow["trigger"][1]["entity_id"]


def test_own_thresholds_are_the_default(tmp_path):
    texts = _texts(tmp_path / "out", _inputs(), home=_home())
    assert "climate_air_" not in texts["dashboard.en.yaml"]
    assert "follow_climate_air" not in texts["package.yaml"]


def test_every_home_room_with_air_gets_an_air_page(tmp_path):
    """0.19.0: each room with air is a page of its own, labelled with the room's name."""
    inputs = _inputs()
    inputs.pop("air", None)
    home = _home()
    living, bedroom, _ = home["rooms"]
    bedroom["air"] = {"co2": "sensor.bedroom_co2"}
    dashboard = yaml.safe_load(_texts(tmp_path / "out", inputs, home=home)["dashboard.en.yaml"])
    cards = []
    stack = [dashboard]
    while stack:
        node = stack.pop()
        if isinstance(node, dict):
            if node.get("type") == "custom:air-card":
                cards.append(node)
            stack.extend(node.values())
        elif isinstance(node, list):
            stack.extend(node)
    titles = {card["title"]: [t["entity"] for t in card["tiles"]] for card in cards}
    assert set(titles) == {"Living room", "Bedroom"}
    assert titles["Bedroom"] == ["sensor.bedroom_co2"]
    assert living["air"]["co2"] in titles["Living room"]


def _cards(node, kind, found=None):
    found = [] if found is None else found
    if isinstance(node, dict):
        if node.get("type") == f"custom:{kind}":
            found.append(node)
        for v in node.values():
            _cards(v, kind, found)
    elif isinstance(node, list):
        for v in node:
            _cards(v, kind, found)
    return found


def test_energy_reaches_status_and_power_cards(tmp_path):
    """SPEC-066: the home's `energy` (price, loads) reaches every status and power card unchanged."""
    inputs = _inputs()
    inputs["power_meters"] = [{"label": "Desk", "power": "sensor.desk_plug_power"}]
    inputs.pop("mains", None)
    home = _home()
    texts = _texts(tmp_path / "out", inputs, home=home)
    board = yaml.safe_load(texts["dashboard.en.yaml"])
    status, power = _cards(board, "status-card"), _cards(board, "power-card")
    assert status and power
    assert any(c.get("energy") == home["energy"] for c in power)
    assert all(c["energy"] == home["energy"] for c in power)
    assert home["energy"]["price"] == "sensor.electricity_price"
    assert any(c.get("energy") == home["energy"] for c in status)
    assert all(c["energy"] == home["energy"] for c in status if c.get("lang")), "every status card that can show a cost"


def test_no_energy_without_home_inputs(tmp_path):
    inputs = _inputs()
    inputs["power_meters"] = [{"label": "Desk", "power": "sensor.desk_plug_power"}]
    inputs.pop("mains", None)
    texts = _texts(tmp_path / "out", inputs)
    board = yaml.safe_load(texts["dashboard.en.yaml"])
    assert _cards(board, "power-card") and _cards(board, "status-card")
    assert not [c for k in ("status-card", "power-card") for c in _cards(board, k) if "energy" in c]
    home = _home()
    del home["energy"]
    texts = _texts(tmp_path / "home", inputs, home=home)
    assert not [c for k in ("status-card", "power-card") for c in _cards(yaml.safe_load(texts["dashboard.en.yaml"]), k) if "energy" in c]


def test_energy_reaches_the_appliance_tiles(tmp_path):
    """SPEC-066: the dishwasher and printer tiles among the controls open the same dialogs as the
    status card, so they carry the home's `energy` too; without it their dialogs show no cost."""
    inputs = _inputs()
    inputs["controls_layout"] = "tiles"
    status = inputs.setdefault("status", {})
    status["dishwasher"] = {"entity": "sensor.dishwasher", "claimable": "binary_sensor.dishwasher_duty_claimable",
                            "cycles": "sensor.dishwasher_duty_total_cycles", "energy": "sensor.dishwasher_energy"}
    status["printer"] = {"entity": "sensor.printer_status", "remaining": "sensor.printer_remaining_time"}
    home = _home()
    board = yaml.safe_load(_texts(tmp_path / "out", inputs, home=home)["dashboard.en.yaml"])
    tiles = [c for c in _cards(board, "status-card") if c.get("appliance_tile")]
    assert {next(iter(k for k in ("dishwasher", "printer") if k in c["items"][0])) for c in tiles} == {"dishwasher", "printer"}
    assert all(c.get("energy") == home["energy"] for c in tiles)
