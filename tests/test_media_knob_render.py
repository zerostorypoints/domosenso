"""The media-knob component's Home Assistant package, rendered for the demo home (SPEC-097)."""
from pathlib import Path

import datetime
import jinja2
import types
import re
import pytest
import yaml

import domosenso_render as dr

REPO = Path(__file__).resolve().parent.parent
COMP = REPO / "components" / "media-knob"
DEMO_INPUTS = REPO / "examples" / "demo-home" / "inputs" / "media-knob.yaml"
PLAYER = "media_player.living_room"
SYNC = "esphome.ble_proxy_living_room_media_knob_sync"
NOT_ON = ["off", "standby", "unavailable", "unknown"]
CONNECTED = "binary_sensor.ble_proxy_living_room_knob_connected"


def demo_inputs() -> dict:
    return yaml.safe_load(DEMO_INPUTS.read_text(encoding="utf-8"))


def render(tmp_path, inputs=None):
    dr.render_component(COMP, demo_inputs() if inputs is None else inputs, tmp_path, ["en"])
    path = tmp_path / "package.yaml"
    return yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None


def automations(tmp_path, inputs=None) -> dict:
    """The package's automations by id."""
    return {a["id"]: a for a in render(tmp_path, inputs)["automation"]}


def automation(tmp_path, inputs=None):
    """The presses automation: play_pause and power on the player."""
    return automations(tmp_path, inputs)["media_knob_ble_proxy_living_room"]


def volume_automation(tmp_path, inputs=None):
    """The volume automation: the board's level on the player, the latest wins."""
    return automations(tmp_path, inputs)["media_knob_ble_proxy_living_room_volume"]


def sync_automation(tmp_path, inputs=None):
    """The sync automation: the player's volume and on/off back to the board."""
    return automations(tmp_path, inputs)["media_knob_ble_proxy_living_room_sync"]


def branches(auto) -> dict:
    """The knob's actions by name: the `choose` option whose condition names the action."""
    (choose,) = [a for a in auto["actions"] if "choose" in a]
    out = {}
    for option in choose["choose"]:
        (cond,) = option["conditions"]
        for name in ("volume", "play_pause", "power", "hello"):
            if f"'{name}'" in cond:
                out[name] = option["sequence"]
    return out


def calls(sequence, action) -> list:
    """Every step of a sequence (nested `if`/`choose` included) that calls `action`."""
    found = []
    for step in sequence:
        if step.get("action") == action:
            found.append(step)
        for key in ("then", "else", "sequence"):
            if key in step:
                found += calls(step[key], action)
        for option in step.get("choose", []):
            found += calls(option["sequence"], action)
    return found


def test_demo_inputs_name_the_demo_knob():
    assert demo_inputs() == {"knobs": [{"node": "ble-proxy-living-room", "mac": "AA:BB:CC:DD:EE:01",
                                        "player": PLAYER}]}


def test_three_automations_per_knob(tmp_path):
    assert list(automations(tmp_path)) == ["media_knob_ble_proxy_living_room_volume",
                                           "media_knob_ble_proxy_living_room",
                                           "media_knob_ble_proxy_living_room_sync"]


def test_knob_automation_triggers_on_presses_only(tmp_path):
    auto = automation(tmp_path)
    assert auto["triggers"] == [
        {"trigger": "event", "event_type": "esphome.media_knob",
         "event_data": {"node": "ble-proxy-living-room", "action": action}, "id": action}
        for action in ("play_pause", "power")]
    assert set(branches(auto)) == {"play_pause", "power"}
    assert not calls(auto["actions"], SYNC)
    assert not calls(auto["actions"], "media_player.volume_set")


def test_volume_automation_latest_wins(tmp_path):
    auto = volume_automation(tmp_path)
    assert auto["triggers"] == [{"trigger": "event", "event_type": "esphome.media_knob",
                                 "event_data": {"node": "ble-proxy-living-room", "action": "volume"},
                                 "id": "volume"}]
    # Each event carries the absolute level: a newer one replaces a call still running.
    assert auto["mode"] == "restart"
    assert "max" not in auto


def test_sync_automation_triggers(tmp_path):
    auto = sync_automation(tmp_path)
    triggers = auto["triggers"]
    assert {"trigger": "event", "event_type": "esphome.media_knob",
            "event_data": {"node": "ble-proxy-living-room", "action": "hello"}, "id": "hello"} in triggers
    assert {"trigger": "state", "entity_id": PLAYER, "attribute": "volume_level", "id": "player"} in triggers
    assert {"trigger": "state", "entity_id": PLAYER, "to": None, "id": "player"} in triggers
    assert {"trigger": "homeassistant", "event": "start", "id": "start"} in triggers
    assert {"trigger": "event", "event_type": "esphome.media_knob",
            "event_data": {"node": "ble-proxy-living-room", "action": "volume"}, "id": "turn"} in triggers
    assert len(triggers) == 5


def test_a_turn_cancels_a_pending_sync(tmp_path):
    """A turn restarts the sync (mode restart) and the run stops at once: a sync still waiting out
    the hold must not land in the middle of a new turn with the player's older value."""
    auto = sync_automation(tmp_path)
    assert auto["mode"] == "restart"
    first = auto["actions"][0]
    assert first["condition"] == "template"
    text = first["value_template"]
    assert jinja2.Environment().from_string(text).render(trigger={"id": "turn"}) == "False"
    for trigger_id in ("hello", "player", "start"):
        assert jinja2.Environment().from_string(text).render(trigger={"id": trigger_id}) == "True"
    # Echoes of one change collapse: a newer trigger restarts the run.
    assert auto["mode"] == "restart"


def test_on_rule(tmp_path):
    for auto in automations(tmp_path).values():
        (step,) = [a for a in auto["actions"] if "variables" in a]
        assert step["variables"]["player"] == PLAYER
        rule = step["variables"]["is_on"]
        assert f"not in {NOT_ON}".replace('"', "'") in rule.replace('"', "'")


def test_volume_event_calls_volume_set(tmp_path):
    actions = volume_automation(tmp_path)["actions"]
    assert actions[1] == {"condition": "template", "value_template": "{{ is_on }}"}
    (call,) = calls(actions, "media_player.volume_set")
    assert call["target"] == {"entity_id": "{{ player }}"}
    assert call["data"] == {"volume_level": "{{ trigger.event.data.level | float }}"}
    assert actions[-1] == call
    assert len(actions) == 3


def test_play_pause_only_when_on(tmp_path):
    play_pause = branches(automation(tmp_path))["play_pause"]
    assert play_pause[0] == {"condition": "template", "value_template": "{{ is_on }}"}
    (call,) = calls(play_pause, "media_player.media_play_pause")
    assert call["target"] == {"entity_id": "{{ player }}"}


def power_choose(tmp_path):
    (step,) = branches(automation(tmp_path))["power"]
    return step["choose"]


def test_power_on_from_standby(tmp_path):
    options = power_choose(tmp_path)
    (turn_on,) = [o for o in options if calls(o["sequence"], "media_player.turn_on")]
    assert turn_on["conditions"] == ["{{ not is_on and states(player) in ['off', 'standby'] }}"]


def test_power_off_when_playing(tmp_path):
    options = power_choose(tmp_path)
    (turn_off,) = [o for o in options if calls(o["sequence"], "media_player.turn_off")]
    assert turn_off["conditions"] == ["{{ is_on }}"]


def test_nothing_when_unavailable(tmp_path):
    """Neither power option holds for unavailable or unknown, and the choose has no default."""
    (step,) = branches(automation(tmp_path))["power"]
    assert "default" not in step
    env = jinja2.Environment()
    for state in ("unavailable", "unknown"):
        for option in step["choose"]:
            (cond,) = option["conditions"]
            text = env.from_string(cond).render(is_on=False, player=PLAYER, states=lambda e: state)
            assert text == "False", (state, cond)
    for state, want in (("off", "True"), ("standby", "True")):
        on_option = [o for o in step["choose"] if calls(o["sequence"], "media_player.turn_on")][0]
        assert env.from_string(on_option["conditions"][0]).render(
            is_on=False, player=PLAYER, states=lambda e: state) == want


def test_sync_sent_on_volume_state_start_connect(tmp_path):
    auto = sync_automation(tmp_path)
    (call,) = calls(auto["actions"], SYNC)
    assert call["continue_on_error"] is True
    assert set(call["data"]) == {"volume", "on"}
    assert call["data"]["on"] == "{{ is_on }}"
    assert auto["actions"][-1] == call


def sync_volume(tmp_path, volume_level) -> str:
    """The sync's volume field as Home Assistant renders it for a player with this volume_level."""
    (call,) = calls(sync_automation(tmp_path)["actions"], SYNC)
    return jinja2.Environment().from_string(call["data"]["volume"]).render(
        player=PLAYER, state_attr=lambda entity, attr: volume_level)


def test_sync_sends_the_players_volume(tmp_path):
    assert sync_volume(tmp_path, 0.34) == "0.34"
    assert sync_volume(tmp_path, 0) == "0"
    assert sync_volume(tmp_path, 1) == "1"


def test_sync_sends_nan_without_a_volume(tmp_path):
    """No volume_level (off, unavailable, a player without one): nan, which the board ignores.

    Home Assistant 2026.12 renders the text "nan" as a string (not a Python literal) and the action's
    float argument coerces it with float("nan"); a fake 0 would move the board's count to 0 %.
    """
    for missing in (None, "", "unknown"):
        assert sync_volume(tmp_path, missing) == "nan", missing
    assert float(sync_volume(tmp_path, None)) != float(sync_volume(tmp_path, None))


def render_jinja(text, trigger_id, connected_state, entity=CONNECTED, others=()) -> str:
    """Home Assistant's template as far as the gate needs it: states.binary_sensor, the match test,
    is_state. `entity` is the board's Knob connected entity, in `connected_state`."""
    env = jinja2.Environment()
    env.tests["match"] = lambda value, pattern: re.match(pattern, value) is not None
    sensors = [{"entity_id": e} for e in (entity, *others)]
    return env.from_string(text).render(
        trigger={"id": trigger_id},
        states=types.SimpleNamespace(binary_sensor=sensors),
        is_state=lambda e, s: e == entity and connected_state == s)


def sync_gate(tmp_path, inputs=None):
    """The sync's wait (start only) and condition (player changes only), on the knob-connected entity."""
    actions = sync_automation(tmp_path, inputs)["actions"]
    (wait,) = [a for a in actions if "wait_template" in a]
    (cond,) = [a for a in actions if a.get("condition") == "template" and "is_state" in a["value_template"]]
    call = calls(actions, SYNC)[0]
    assert actions.index(wait) < actions.index(cond) < actions.index(call)
    return wait, cond


def test_sync_start_waits_for_the_knob(tmp_path):
    """After a start the board's action exists only once it is connected: wait for the knob, up to 5 min."""
    wait, _ = sync_gate(tmp_path)
    assert wait["timeout"] == "00:05:00"
    assert wait["continue_on_timeout"] is False
    text = wait["wait_template"]
    assert render_jinja(text, "start", "on") == "True"
    for state in ("off", "unavailable", "unknown"):
        assert render_jinja(text, "start", state) == "False"
    for trigger_id in ("hello", "player"):
        assert render_jinja(text, trigger_id, "unavailable") == "True"


def test_sync_player_change_only_while_connected(tmp_path):
    """A board that is offline must not get a call: Home Assistant logs a missing action as an error."""
    _, cond = sync_gate(tmp_path)
    text = cond["value_template"]
    assert render_jinja(text, "player", "on") == "True"
    for state in ("off", "unavailable", "unknown"):
        assert render_jinja(text, "player", state) == "False"
    # hello: the board asks for a sync, so it is connected; start has waited already.
    assert render_jinja(text, "hello", "unavailable") == "True"
    assert render_jinja(text, "start", "on") == "True"


def test_connected_found_with_the_area_prefix(tmp_path):
    """Home Assistant 2026 puts the board's area in front of its entity ids: the default finds the
    entity by its suffix, with or without the prefix, and not another board's."""
    wait, cond = sync_gate(tmp_path)
    prefixed = "binary_sensor.living_room_ble_proxy_living_room_knob_connected"
    other = "binary_sensor.ble_proxy_living_room_2_knob_connected"
    assert render_jinja(wait["wait_template"], "start", "on", entity=prefixed, others=[other]) == "True"
    assert render_jinja(cond["value_template"], "player", "on", entity=prefixed) == "True"
    assert render_jinja(cond["value_template"], "player", "off", entity=prefixed) == "False"
    # Only another board's sensor exists: nothing matches, so a player change does not sync.
    assert render_jinja(cond["value_template"], "player", "on", entity=other) == "False"


def test_connected_entity_from_inputs(tmp_path):
    other = "binary_sensor.sofa_proxy_knob_connected"
    knob = {"node": "ble-proxy-living-room", "mac": "AA:BB:CC:DD:EE:01", "player": PLAYER,
            "connected": other}
    wait, cond = sync_gate(tmp_path, {"knobs": [knob]})
    assert render_jinja(wait["wait_template"], "start", "on", entity=other) == "True"
    assert render_jinja(cond["value_template"], "player", "on", entity=other) == "True"
    assert CONNECTED not in wait["wait_template"] + cond["value_template"]


def test_presses_queued_max_10(tmp_path):
    auto = automation(tmp_path)
    assert auto["mode"] == "queued"
    assert auto["max"] == 10


def test_two_knobs_three_automations_each(tmp_path):
    autos = automations(tmp_path, {"knobs": [
        {"node": "ble-proxy-living-room", "mac": "AA:BB:CC:DD:EE:01", "player": PLAYER},
        {"node": "ble-proxy-office", "mac": "AA:BB:CC:DD:EE:02", "player": "media_player.office"},
    ]})
    assert list(autos) == ["media_knob_ble_proxy_living_room_volume", "media_knob_ble_proxy_living_room",
                           "media_knob_ble_proxy_living_room_sync", "media_knob_ble_proxy_office_volume",
                           "media_knob_ble_proxy_office", "media_knob_ble_proxy_office_sync"]
    assert autos["media_knob_ble_proxy_office_volume"]["triggers"][0]["event_data"] == {
        "node": "ble-proxy-office", "action": "volume"}
    assert "(.+_)?ble_proxy_office_knob_connected$" in str(autos["media_knob_ble_proxy_office_sync"])
    assert calls(autos["media_knob_ble_proxy_office_sync"]["actions"], "esphome.ble_proxy_office_media_knob_sync")


def test_node_is_quoted(tmp_path):
    dr.render_component(COMP, demo_inputs(), tmp_path, ["en"])
    text = (tmp_path / "package.yaml").read_text(encoding="utf-8")
    assert 'node: "ble-proxy-living-room"' in text
    assert 'alias: "Media knob ble-proxy-living-room"' in text


def test_duplicate_node_refused(tmp_path):
    knob = {"node": "ble-proxy-living-room", "mac": "AA:BB:CC:DD:EE:01", "player": PLAYER}
    for twin in ("ble-proxy-living-room", "ble_proxy_living_room"):
        with pytest.raises(dr.RenderError, match="ble-proxy-living-room|ble_proxy_living_room"):
            render(tmp_path, {"knobs": [knob, dict(knob, node=twin)]})


def test_no_knobs_no_file(tmp_path):
    assert render(tmp_path, {"knobs": []}) is None


def hold_seconds(tmp_path, trigger_id, since_turn):
    """The sync's delay, rendered: `since_turn` seconds since the volume automation last ran (None: never)."""
    actions = sync_automation(tmp_path)["actions"]
    (delay,) = [a for a in actions if "delay" in a]
    call = calls(actions, SYNC)[0]
    assert actions.index(delay) < actions.index(call)
    now = datetime.datetime(2026, 12, 17, 18, 53, 53, tzinfo=datetime.timezone.utc)
    last = None if since_turn is None else now - datetime.timedelta(seconds=since_turn)
    autos = [types.SimpleNamespace(attributes={"id": "media_knob_other_volume", "last_triggered": now}),
             types.SimpleNamespace(attributes={"friendly_name": "no id"}),
             types.SimpleNamespace(attributes={"id": "media_knob_ble_proxy_living_room_volume",
                                               "last_triggered": last})]
    text = jinja2.Environment().from_string(delay["delay"]["seconds"]).render(
        trigger={"id": trigger_id}, now=lambda: now, states=types.SimpleNamespace(automation=autos))
    return float(text)


def test_sync_holds_a_player_change_for_6_s_after_a_turn(tmp_path):
    """A player reports its volume late (a polled amplifier: up to ~5 s), so a change right after a turn
    is an old value; the sync waits until 6 s after the knob's last volume event, then sends the
    player's state as it is then (restart: a later report replaces the wait)."""
    assert hold_seconds(tmp_path, "player", 2.0) == 4.0
    assert hold_seconds(tmp_path, "player", 0.5) == 5.5
    assert hold_seconds(tmp_path, "player", 6.0) == 0
    assert hold_seconds(tmp_path, "player", 60) == 0
    assert hold_seconds(tmp_path, "player", None) == 0
    # The board asked (hello) or Home Assistant started: no hold.
    assert hold_seconds(tmp_path, "hello", 1.0) == 0
    assert hold_seconds(tmp_path, "start", 1.0) == 0
