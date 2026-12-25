"""SPEC-101: the appliances component's package: what it takes and refuses, and the rules of its sensors,
played event by event and minute by minute through a stand-in for Home Assistant's templates."""
import json
import re
from datetime import datetime, timedelta
from pathlib import Path

import pytest
import yaml
from domosenso_render import RenderError, _make_env, drop_none, render_component
from test_energy_render import evaluate, native

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "components/appliances"

WASHER = {"id": "washer", "kind": "washer", "state": "sensor.w_state"}
DISHWASHER = {"id": "dishwasher", "kind": "dishwasher", "power": {"entity": "sensor.p", "above": 10}}


def render(tmp_path, appliances):
    render_component(COMPONENT, {} if appliances is None else {"appliances": appliances}, tmp_path, ["en"])
    return yaml.safe_load((tmp_path / "package.yaml").read_text())


def machines(*appliances):
    """The inputs as the sensors' rules get them: checked, with the defaults filled in."""
    env = _make_env(COMPONENT, drop_none({"appliances": list(appliances)}), "en", {}, {})
    return env.get_template("package.yaml.j2").module.machines


def sensors(pkg):
    return [s for block in pkg.get("template", []) for s in block.get("sensor", [])]


@pytest.mark.parametrize("change, text", [
    ({"id": "My washer"}, "id must be a slug"),
    ({"id": "washer_"}, "id must be a slug"),
    ({"id": "wash__1"}, "id must be a slug"),
    ({"id": None}, "id must be a slug"),
    ({"kind": "oven"}, "kind must be"),
    ({"kind": None}, "kind must be"),
    ({"state": None}, "state or power"),
    ({"power": {"entity": "sensor.p", "above": 10}}, "state or power"),  # both given
    ({"states": {"cooking": ["x"]}}, "states has no 'cooking'"),
    ({"phases": {"boil": ["x"]}}, "phases has no 'boil'"),
    ({"states": {False: ["off"]}}, "in quotes"),  # YAML reads an unquoted `off:` as false
    ({"states": {"off": [False]}}, "states.off must be a list of words"),
    ({"states": {"running": "running"}}, "states.running must be a list of words"),
    ({"states": {"running": ["idle"]}}, "the word 'idle' stands under running and ready"),
    ({"phases": ["wash"]}, "phases must be a mapping"),
    ({"colour": "red"}, "washer.colour is not known"),
    ({"label": ""}, "label must be text"),
    ({"state": "washer"}, "state must be an entity id"),
    ({"door": "binary sensor.door"}, "door must be an entity id"),
    ({"delay": "select.w_delay"}, "delay must be a number entity"),
    ({"refresh": "yes"}, "refresh must be true or false"),
    ({"remote": "sensor.w_remote"}, "remote must be a mapping"),
    ({"remote": {"allowed": ["enabled"]}}, "remote needs entity"),
    ({"remote": {"entity": "sensor.r", "allow": ["x"]}}, "remote.allow is not known"),
    ({"remote": {"entity": "sensor.r", "allowed": []}}, "remote.allowed must be a list of words"),
    ({"buttons": ["button.x"]}, "buttons must be a mapping"),
    ({"buttons": {"open": "button.x"}}, "buttons.open is not known"),
    ({"buttons": {"start": "switch.plug"}}, "buttons.start must be a button entity"),
])
def test_bad_input_is_refused(tmp_path, change, text):
    with pytest.raises(RenderError, match=f"appliances: .*{text}"):
        render(tmp_path, [{**WASHER, **change}])


@pytest.mark.parametrize("change, text", [
    ({"power": "sensor.p"}, "power must be a mapping"),
    ({"power": {"above": 10}}, "power needs entity"),
    ({"power": {"entity": "sensor.p", "above": -1}}, "power.above must be a number"),
    ({"power": {"entity": "sensor.p", "above": 10, "start_after": -1}}, "power.start_after must be a number"),
    ({"power": {"entity": "sensor.p"}}, "power needs above"),
    ({"power": {"entity": "sensor.p", "above": "10"}}, "power.above must be a number"),
    ({"power": {"entity": "sensor.p", "above": 10, "end_after": -1}}, "power.end_after must be a number"),
    ({"power": {"entity": "sensor.p", "above": 10, "below": 1}}, "power.below is not known"),
    ({"refresh": True}, "refresh is not used with power"),
    ({"phase": "sensor.x"}, "phase is not used with power"),
    ({"buttons": {"start": "button.x"}}, "buttons is not used with power"),
])
def test_a_machine_known_by_its_power_is_checked(tmp_path, change, text):
    with pytest.raises(RenderError, match=f"appliances: .*{text}"):
        render(tmp_path, [{**DISHWASHER, **change}])


@pytest.mark.parametrize("value, text", [("washer", "appliances must be a list"), (["washer"], "must be a mapping")])
def test_a_list_of_machines_is_needed(tmp_path, value, text):
    with pytest.raises(RenderError, match=f"appliances: .*{text}"):
        render(tmp_path, value)


def test_two_of_one_id_are_refused(tmp_path):
    with pytest.raises(RenderError, match="appliances: id washer is there twice"):
        render(tmp_path, [WASHER, {**WASHER, "state": "sensor.other"}])


def test_two_machines_of_one_kind_are_fine(tmp_path):
    render(tmp_path, [WASHER, {**WASHER, "id": "washer_2"}])


@pytest.mark.parametrize("appliances", [[], None])
def test_an_empty_list_renders_no_sensor(tmp_path, appliances):
    assert sensors(render(tmp_path, appliances)) == []


def test_the_words_of_the_electrolux_integration_are_the_default():
    (washer,) = machines(WASHER)
    assert washer["states"] == {
        "running": ["running"], "paused": ["paused"], "delayed": ["delayed_start"], "ended": ["end_of_cycle"],
        "ready": ["ready_to_start", "idle"], "off": ["off"], "error": ["alarm"]}
    assert washer["phases"] == {
        "prewash": ["prewash"], "wash": ["wash", "mainwash"], "rinse": ["rinse", "coldrinse", "hotrinse", "extrarinse"],
        "spin": ["spin"], "drain": ["drain"], "steam": ["steam"], "dry": ["dry", "drying", "ado_drying"],
        "cool": ["cool"], "anticrease": ["anticrease"]}
    assert washer["refresh"] is False


def test_a_given_list_of_words_replaces_that_one_default():
    (washer,) = machines({**WASHER, "states": {"ready": ["waiting"]}, "phases": {"wash": ["washing"]},
                          "remote": {"entity": "sensor.w_remote"}})
    assert washer["states"]["ready"] == ["waiting"] and washer["states"]["running"] == ["running"]
    assert washer["phases"]["wash"] == ["washing"] and washer["phases"]["spin"] == ["spin"]
    assert washer["remote"] == {"entity": "sensor.w_remote", "allowed": ["enabled"]}


def test_power_has_its_waits_and_no_words():
    (plain,) = machines(DISHWASHER)
    assert plain["power"] == {"entity": "sensor.p", "above": 10, "start_after": 2, "end_after": 15}
    assert "states" not in plain and "phases" not in plain
    (given,) = machines({**DISHWASHER, "power": {"entity": "sensor.p", "above": 5, "start_after": 0, "end_after": 30}})
    assert (given["power"]["start_after"], given["power"]["end_after"]) == (0, 30)


def test_the_demo_home_renders(tmp_path):
    inputs = yaml.safe_load((ROOT / "examples/demo-home/inputs/appliances.yaml").read_text())
    assert [a["id"] for a in inputs["appliances"]] == ["washer", "dryer", "dishwasher"]
    render(tmp_path, inputs["appliances"])
    assert yaml.safe_load((tmp_path / "assistant-bindings.yaml").read_text()) == {"subjects": [], "policies": []}


# --- the rules --------------------------------------------------------------------------------------

T0 = datetime.fromisoformat("2026-01-05T08:00:00+01:00")
ROLES = {"state": "sensor.w_state", "phase": "sensor.w_phase", "ends": "sensor.w_end", "starts": "sensor.w_start",
         "door": "binary_sensor.w_door", "remote": "sensor.w_remote"}
FULL = {"id": "washer", "kind": "washer", **{k: v for k, v in ROLES.items() if k != "remote"},
        "remote": {"entity": ROLES["remote"]}}
NO_DOOR = {k: v for k, v in FULL.items() if k != "door"}
READY = [(0, "state", "idle"), (0, "phase", "unknown"), (0, "ends", "unknown"), (0, "door", "off")]
RUN = [*READY, (60, "state", "running")]


def at(seconds):
    return T0 + timedelta(seconds=seconds)


def iso(seconds):
    return at(seconds).isoformat()


def block_of(pkg, sensor_id="sensor.appliances_washer"):
    (block,) = [b for b in pkg["template"] if b["sensor"][0]["default_entity_id"] == sensor_id]
    return block, block["sensor"][0]


def play(tmp_path, appliance, events, start=None, until=0, log=None):
    """events: [(seconds or time, role, word)]. The sensor after each event and each full minute, its own
    last state fed back as Home Assistant does: [(time, state, attributes)] at every change.
    start: what it held before (time, state, attributes), as after a restart; the role "boot" is Home
    Assistant's start, before which nothing is calculated. until: seconds after the last event that go on with nothing but minutes. log: a list
    that gets (time, message) of every line the block writes into Home Assistant's log."""
    block, sensor = block_of(render(tmp_path, [appliance]), f"sensor.appliances_{appliance['id']}")
    entity = sensor["default_entity_id"]
    timed = [(t if isinstance(t, datetime) else at(t), role, word) for t, role, word in events]
    timed.sort(key=lambda e: e[0])
    end = timed[-1][0] + timedelta(seconds=until)
    minute = timed[0][0].replace(second=0, microsecond=0) + timedelta(minutes=1)
    while minute <= end:
        timed.append((minute, None, None))
        minute += timedelta(minutes=1)
    world, held, seen = {}, None, []
    booting = any(role == "boot" for _, role, _ in timed)
    if start:
        # Home Assistant keeps a state over a restart as JSON.
        world[entity] = (start[1], json.loads(json.dumps(start[2])))
    for now, role, word in sorted(timed, key=lambda e: e[0]):
        platform = {None: "time_pattern", "boot": "homeassistant"}.get(role, "state")
        if role in ROLES:
            world[ROLES[role]] = (word, {})
        booting = booting and role != "boot"
        if booting:
            continue
        (name, template), = block["variables"].items()
        value = native(evaluate(template, world, now=now, trigger={"platform": platform}))
        # The block's actions run in the same pass, after the variables and before the sensor.
        for step in block.get("actions", []):
            (condition,) = step["if"]
            if evaluate(condition["value_template"], world, now=now, **{name: value}) == "True":
                (action,) = step["then"]
                assert action["action"] == "system_log.write"
                if log is not None:
                    log.append((now, evaluate(action["data"]["message"], world, now=now, **{name: value})))
        if value == held:
            continue  # the state and every attribute are read from the variable alone: test_a_pass_is_one_calculation
        held = value
        result = (evaluate(sensor["state"], world, now=now, **{name: value}),
                  {k: native(evaluate(v, world, now=now, **{name: value})) for k, v in sensor["attributes"].items()})
        if world.get(entity) != result:
            world[entity] = result
            seen.append((now, *result))
    return seen


def states_of(seen):
    out = []
    for _, state, _ in seen:
        if out[-1:] != [state]:
            out.append(state)
    return out


def when(seen, state):
    """The first moment of a state."""
    return next(t for t, s, _ in seen if s == state)


def attribute(seen, name):
    out = []
    for _, _, attributes in seen:
        if out[-1:] != [attributes[name]]:
            out.append(attributes[name])
    return out


def after(seen, seconds):
    """State and attributes as they stood at that moment."""
    return [(s, a) for t, s, a in seen if t <= at(seconds)][-1]


def recorded(appliance):
    """A cycle of a real machine, moved in time. Its first second is how things stood."""
    rows = json.loads((ROOT / "tests/fixtures/appliances/cycles.json").read_text())
    return [(at(1), "boot", None), *[(datetime.fromisoformat(r["at"]), r["role"], r["value"]) for r in rows if r["appliance"] == appliance]]


def moment(appliance, role, value, last=False):
    found = [t for t, r, v in recorded(appliance) if (r, v) == (role, value)]
    return found[-1 if last else 0]


def test_recorded_washer(tmp_path):
    seen = play(tmp_path, FULL, recorded("washer"))
    assert states_of(seen) == ["ready", "running", "done", "ready"]
    assert when(seen, "running") == moment("washer", "state", "running")
    ended = moment("washer", "state", "end_of_cycle", last=True)
    assert when(seen, "done") == ended
    assert attribute(seen, "since") == [None, moment("washer", "state", "running").isoformat(), None]
    assert attribute(seen, "finished") == [None, ended.isoformat()]
    assert [t for t, s, _ in seen if s == "ready" and t > ended][0] == moment("washer", "door", "on")


def test_recorded_washer_phase(tmp_path):
    seen = play(tmp_path, FULL, [e for e in recorded("washer") if e[0] < moment("washer", "door", "on")])
    assert attribute(seen, "phase") == [None, "wash", None]
    first = next(t for t, _, a in seen if a["phase"])
    assert first == moment("washer", "phase", "wash")
    assert timedelta(minutes=8, seconds=50) < first - when(seen, "running") < timedelta(minutes=9)
    assert next(t for t, _, a in seen if t > first and not a["phase"]) == when(seen, "done")


def test_recorded_dryer_is_done_when_it_loosens(tmp_path):
    seen = play(tmp_path, {**FULL, "kind": "dryer"}, recorded("dryer"))
    assert states_of(seen) == ["ready", "running", "done", "ready"]
    loosening = moment("dryer", "phase", "anticrease")
    assert when(seen, "done") == loosening
    assert attribute(seen, "finished") == [None, loosening.isoformat()]
    assert attribute(seen, "since") == [None, moment("dryer", "state", "running").isoformat(), None]
    assert attribute(seen, "phase") == [None, "dry", "anticrease", None]  # the restart in between changes nothing
    opened = [t for t, r, v in recorded("dryer") if (r, v) == ("door", "on") and t > loosening][0]
    assert [t for t, s, _ in seen if s == "ready" and t > loosening][0] == opened


def test_waking_up_is_not_done(tmp_path):
    seen = play(tmp_path, FULL, [*READY, (10, "state", "end_of_cycle"), (20, "state", "ready_to_start"), (30, "state", "running")])
    assert states_of(seen) == ["ready", "running"]
    assert attribute(seen, "finished") == [None]


def test_phase_left_over_from_the_last_load(tmp_path):
    events = [(0, "state", "idle"), (0, "phase", "wash"), (60, "state", "running")]
    seen = play(tmp_path, FULL, [*events, (600, "phase", "rinse"), (900, "phase", "wash")])
    assert after(seen, 599)[1]["phase"] is None
    assert attribute(seen, "phase") == [None, "rinse", "wash"]
    seen = play(tmp_path, FULL, [*events, (600, "phase", "unknown"), (900, "phase", "wash")])
    assert after(seen, 899)[1]["phase"] is None and after(seen, 900)[1]["phase"] == "wash"


def test_phase_left_over_that_was_away_at_the_start(tmp_path):
    seen = play(tmp_path, FULL, [(0, "state", "idle"), (0, "phase", "spin"), (30, "phase", "unavailable"), (60, "state", "running"),
                                 (90, "phase", "spin"), (120, "phase", "wash")])
    assert attribute(seen, "phase") == [None, "wash"]
    assert after(seen, 119)[1]["phase"] is None


def test_restart_during_a_run(tmp_path):
    before = play(tmp_path, FULL, [(0, "state", "idle"), (0, "phase", "spin"), (60, "state", "running")], until=60)
    seen = play(tmp_path, FULL, [(300, "state", "unavailable"), (300, "phase", "unavailable"), (300, "boot", None),
                                 (301, "phase", "spin"), (302, "state", "running")], start=before[-1], until=120)
    assert states_of(seen) == ["running"]
    assert attribute(seen, "since") == [iso(60)]
    assert attribute(seen, "phase") == [None]
    assert attribute(seen, "contact") == [False, True]


def test_restart_keeps_a_phase_that_counts(tmp_path):
    before = play(tmp_path, FULL, [*RUN, (200, "phase", "rinse")])
    assert before[-1][2]["phase"] == "rinse"
    seen = play(tmp_path, FULL, [(300, "state", "unavailable"), (300, "phase", "unavailable"), (300, "boot", None), (301, "state", "running"), (302, "phase", "rinse")], start=before[-1])
    assert states_of(seen) == ["running"]
    assert attribute(seen, "phase") == ["rinse"] and seen[-1][2]["since"] == iso(60)


def test_a_short_loss_holds_the_phase(tmp_path):
    away = [*RUN, (100, "phase", "rinse"), (299, "state", "unavailable"), (299, "phase", "unavailable")]
    # The state may come back a moment before the phase.
    seen = play(tmp_path, FULL, [*away, (300, "state", "running"), (301, "phase", "rinse"), (400, "phase", "spin")])
    assert attribute(seen, "phase") == [None, "rinse", "spin"]
    seen = play(tmp_path, FULL, away, until=180)
    assert after(seen, 419)[1]["phase"] == "rinse"
    assert seen[-1][1] == "offline" and seen[-1][0] == at(420) and seen[-1][2]["phase"] is None
    # Only the phase is away: no fact after two minutes.
    seen = play(tmp_path, FULL, [*RUN, (100, "phase", "rinse"), (299, "phase", "unavailable")], until=180)
    assert seen[-1][1] == "running" and seen[-1][0] == at(420) and seen[-1][2]["phase"] is None


def test_a_held_phase_ends_with_its_run(tmp_path):
    away = [*RUN, (100, "phase", "rinse"), (299, "phase", "unavailable")]
    for word in ("end_of_cycle", "idle"):
        seen = play(tmp_path, FULL, [*away, (310, "state", word), (320, "state", "running")])
        assert after(seen, 310)[1]["phase"] is None
        assert seen[-1][1] == "running" and seen[-1][2]["phase"] is None


def test_a_phase_unknown_while_the_machine_is_away_frees_nothing(tmp_path):
    seen = play(tmp_path, FULL, [(0, "state", "idle"), (0, "phase", "spin"), (60, "state", "running"), (300, "state", "unavailable"),
                                 (300, "phase", "unknown"), (301, "phase", "spin"), (302, "state", "running")])
    assert attribute(seen, "phase") == [None]


def test_a_run_that_ended_while_home_assistant_was_down(tmp_path):
    before = play(tmp_path, FULL, [*RUN, (70, "ends", iso(3600))])
    for back in ([(7200, "state", "idle"), (7200, "boot", None)], [(7200, "boot", None), (7200, "state", "idle")]):
        seen = play(tmp_path, FULL, [(7200, "door", "off"), *back], start=before[-1])
        assert seen[-1][1] == "done" and seen[-1][2]["finished"] == iso(3600)


def test_short_loss_holds_the_state(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, (301, "state", "unavailable")], until=119)  # the last minute falls on 119 s
    assert seen[-1][1] == "running" and seen[-1][2]["contact"] is False and seen[-1][2]["since"] == iso(60)


@pytest.mark.parametrize("word", ["unavailable", "unknown"])
def test_long_loss_is_offline(tmp_path, word):
    seen = play(tmp_path, FULL, [*RUN, (299, "state", word), (1000, "state", "running")])  # 299 + 121 = a full minute
    assert states_of(seen) == ["ready", "running", "offline", "running"]
    assert when(seen, "offline") == at(420)
    assert after(seen, 420)[1]["contact"] is False
    assert seen[-1][2]["contact"] is True and seen[-1][2]["since"] == iso(60)


def test_a_machine_never_heard_of_is_offline(tmp_path):
    seen = play(tmp_path, FULL, [(0, "state", "unavailable"), (30, "state", "idle")])
    assert states_of(seen) == ["offline", "ready"]


def test_done_wins_over_offline(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, (600, "state", "end_of_cycle"), (700, "state", "unavailable")], until=1800)
    assert states_of(seen) == ["ready", "running", "done"]
    assert seen[-1][2]["contact"] is False


@pytest.mark.parametrize("ends, state, finished", [(iso(1800), "done", iso(1800)), (iso(9000), "ready", None), ("unknown", "ready", None)])
@pytest.mark.parametrize("word", ["ready_to_start", "off"])
def test_back_and_ready_after_a_known_end(tmp_path, ends, state, finished, word):
    seen = play(tmp_path, FULL, [*RUN, (70, "ends", ends), (600, "state", "unavailable"), (600, "ends", "unavailable"), (4000, "state", word)])
    assert seen[-1][1] == ("off" if state == "ready" and word == "off" else state)
    assert seen[-1][2]["finished"] == finished


def test_an_unknown_word_does_not_use_up_the_return(tmp_path):
    away = [*RUN, (70, "ends", iso(1800)), (600, "state", "unavailable")]
    seen = play(tmp_path, FULL, [*away, (4000, "state", "cooking"), (4100, "state", "idle")])
    assert seen[-1][1] == "done" and seen[-1][2]["finished"] == iso(1800)
    # A known word does.
    seen = play(tmp_path, FULL, [*away, (4000, "state", "running"), (4100, "state", "idle")])
    assert seen[-1][1] == "ready" and seen[-1][2]["finished"] is None


def test_an_end_reported_by_a_ready_machine_hides_no_finished_run(tmp_path):
    before = play(tmp_path, FULL, [*RUN, (70, "ends", iso(1800))])[-1]
    seen = play(tmp_path, FULL, [(4000, "state", "idle"), (4000, "ends", iso(9000)), (4000, "boot", None)], start=before)
    assert seen[-1][1] == "done" and seen[-1][2]["finished"] == iso(1800)


def test_back_and_ended_is_done(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, (600, "state", "unavailable"), (4000, "state", "end_of_cycle")])
    assert states_of(seen) == ["ready", "running", "offline", "done"]
    assert seen[-1][2]["finished"] == iso(4000)


@pytest.mark.parametrize("ends, finished", [(1800, 1800), (9000, 4000)])
def test_back_and_ended_finished_at_its_known_end(tmp_path, ends, finished):
    seen = play(tmp_path, FULL, [*RUN, (70, "ends", iso(ends)), (600, "state", "unavailable"), (4000, "state", "end_of_cycle")])
    assert seen[-1][1] == "done" and seen[-1][2]["finished"] == iso(finished)


def test_a_seen_end_is_the_moment_it_was_seen(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, (70, "ends", iso(500)), (600, "state", "end_of_cycle")])
    assert seen[-1][1] == "done" and seen[-1][2]["finished"] == iso(600)


def test_a_known_end_too_long_ago_is_ready(tmp_path):
    back = 1800 + 12 * 3600
    before = play(tmp_path, FULL, [*RUN, (70, "ends", iso(1800))])[-1]
    seen = play(tmp_path, FULL, [(back, "state", "end_of_cycle"), (back, "door", "off"), (back, "boot", None)], start=before)
    assert states_of(seen) == ["ready"] and seen[-1][2]["finished"] == iso(1800)


FAULT = (300, "state", "alarm")


def test_a_fault_keeps_the_run_open(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, (100, "phase", "wash"), FAULT, (900, "state", "running")])
    assert states_of(seen) == ["ready", "running", "error", "running"]
    assert attribute(seen, "since") == [None, iso(60)]
    assert attribute(seen, "phase") == [None, "wash", None, "wash"]


def test_ended_after_a_fault_is_done(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, FAULT, (900, "state", "end_of_cycle")])
    assert states_of(seen) == ["ready", "running", "error", "done"]
    assert seen[-1][2]["finished"] == iso(900) and seen[-1][2]["since"] == iso(60)


@pytest.mark.parametrize("word, state", [("idle", "ready"), ("off", "off")])
def test_ready_after_a_fault_is_not_done(tmp_path, word, state):
    seen = play(tmp_path, FULL, [*RUN, FAULT, (900, "state", word), (1000, "state", "end_of_cycle"), (1100, "state", "running")])
    assert after(seen, 900)[0] == state and "done" not in states_of(seen)
    assert after(seen, 900)[1]["since"] is None and after(seen, 900)[1]["finished"] is None
    assert seen[-1][2]["since"] == iso(1100)


def test_a_fault_without_a_run_opens_none(tmp_path):
    seen = play(tmp_path, FULL, [*READY, (30, "state", "alarm"), (100, "state", "end_of_cycle"), (200, "state", "alarm"), (300, "state", "running")])
    assert states_of(seen) == ["ready", "error", "ready", "error", "running"]
    assert attribute(seen, "since") == [None, iso(300)]


@pytest.mark.parametrize("word, state", [("ready_to_start", "ready"), ("off", "off")])
@pytest.mark.parametrize("paused", [[], [(500, "state", "paused")]])
def test_cancelled(tmp_path, word, state, paused):
    seen = play(tmp_path, FULL, [*RUN, (70, "ends", iso(550)), *paused, (600, "state", word)])
    assert states_of(seen)[-1] == state and "done" not in states_of(seen)
    assert {k: seen[-1][2][k] for k in ("since", "ends", "finished", "phase")} == dict.fromkeys(("since", "ends", "finished", "phase"))


def test_pause_keeps_since(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, (200, "phase", "wash"), (300, "state", "paused"), (900, "state", "running")])
    assert states_of(seen) == ["ready", "running", "paused", "running"]
    assert attribute(seen, "since") == [None, iso(60)]
    assert attribute(seen, "phase") == [None, "wash"]


def test_a_pause_without_a_run_opens_one(tmp_path):
    seen = play(tmp_path, FULL, [(0, "state", "paused"), (300, "state", "running"), (600, "state", "end_of_cycle")])
    assert states_of(seen) == ["paused", "running", "done"]
    assert attribute(seen, "since") == [iso(0)]


def test_a_pause_that_was_watched_opens_no_run(tmp_path):
    seen = play(tmp_path, FULL, [*READY, (100, "state", "paused"), (200, "state", "end_of_cycle")], until=60)
    assert states_of(seen) == ["ready", "paused", "ready"] and attribute(seen, "since") == [None]
    seen = play(tmp_path, FULL, [*READY, (100, "state", "paused"), (300, "state", "running")])
    assert attribute(seen, "since") == [None, iso(300)]


def test_a_pause_after_a_loss_opens_a_run(tmp_path):
    seen = play(tmp_path, FULL, [*READY, (100, "state", "unavailable"), (400, "state", "paused"), (500, "state", "running")])
    assert states_of(seen) == ["ready", "offline", "paused", "running"]
    assert attribute(seen, "since") == [None, iso(400)]


def test_a_pause_after_the_end_begins_no_run(tmp_path):
    ended = [*RUN, (600, "state", "end_of_cycle"), (700, "state", "paused")]
    seen = play(tmp_path, FULL, [*ended, (800, "state", "idle")])
    assert states_of(seen) == ["ready", "running", "done"]
    assert seen[-1][2]["since"] == iso(60) and seen[-1][2]["finished"] == iso(600)
    seen = play(tmp_path, FULL, [*ended, (750, "state", "unavailable"), (760, "state", "paused")])
    assert states_of(seen) == ["ready", "running", "done"] and seen[-1][2]["finished"] == iso(600)
    seen = play(tmp_path, FULL, [*ended, (750, "door", "on")], until=60)
    assert states_of(seen) == ["ready", "running", "done", "paused"] and seen[-1][2]["since"] is None


def test_a_delayed_start_with_a_fault_that_is_paused_is_no_run(tmp_path):
    seen = play(tmp_path, FULL, [*READY, (30, "state", "delayed_start"), (100, "state", "alarm"), (200, "state", "paused"), (900, "state", "running")])
    assert states_of(seen) == ["ready", "delayed", "error", "paused", "running"]
    assert attribute(seen, "since") == [None, iso(900)]


def test_a_delayed_start_that_is_paused_is_no_run(tmp_path):
    seen = play(tmp_path, FULL, [*READY, (30, "state", "delayed_start"), (100, "state", "paused"), (900, "state", "delayed_start"),
                                 (1000, "state", "paused"), (1300, "state", "running")])
    assert states_of(seen) == ["ready", "delayed", "paused", "delayed", "paused", "running"]
    assert attribute(seen, "since") == [None, iso(1300)]


def test_starts_only_while_delayed(tmp_path):
    seen = play(tmp_path, FULL, [*READY, (10, "starts", iso(7200)), (30, "state", "delayed_start"), (60, "starts", "unavailable"),
                                 (90, "starts", iso(3600)), (3600, "state", "running")])
    assert attribute(seen, "starts") == [None, iso(7200), iso(3600), None]
    assert after(seen, 29)[1]["starts"] is None and seen[-1][2]["starts"] is None
    assert seen[-1][2]["since"] == iso(3600)


def test_two_loads_with_the_door_shut(tmp_path):
    first = [*RUN, (70, "phase", "wash"), (600, "state", "end_of_cycle"), (660, "state", "ready_to_start")]
    seen = play(tmp_path, FULL, [*first, (900, "state", "running"), (1000, "phase", "rinse")])
    assert states_of(seen) == ["ready", "running", "done", "running"]
    assert attribute(seen, "since") == [None, iso(60), iso(900)]
    assert attribute(seen, "finished") == [None, iso(600), None]
    assert attribute(seen, "phase") == [None, "wash", None, "rinse"]


def test_a_working_phase_after_loosening_is_a_new_run(tmp_path):
    tail = [*RUN, (100, "phase", "dry"), (600, "phase", "anticrease")]
    seen = play(tmp_path, FULL, [*tail, (900, "phase", "dry")])
    assert states_of(seen) == ["ready", "running", "done", "running"]
    assert attribute(seen, "since") == [None, iso(60), iso(900)]
    assert attribute(seen, "phase") == [None, "dry", "anticrease", "dry"]
    assert seen[-1][2]["finished"] is None
    # The same when somebody opened the door in between and the vendor never left running.
    seen = play(tmp_path, FULL, [*tail, (700, "door", "on"), (720, "door", "off"), (900, "phase", "dry")])
    assert states_of(seen) == ["ready", "running", "done", "ready", "running"]
    assert seen[-1][2]["since"] == iso(900)


def test_loosening_left_over_does_not_end_the_next_run(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, (100, "phase", "anticrease"), (200, "state", "end_of_cycle"), (300, "door", "on"),
                                 (400, "door", "off"), (500, "state", "running")], until=300)
    assert states_of(seen) == ["ready", "running", "done", "ready", "running"]
    assert seen[-1][2]["phase"] is None


@pytest.mark.parametrize("word", ["running", "paused", "end_of_cycle", "idle"])
def test_the_tail_after_the_door_is_ready(tmp_path, word):
    seen = play(tmp_path, FULL, [*RUN, (100, "phase", "anticrease"), (200, "door", "on"), (210, "state", word)], until=120)
    assert states_of(seen) == ["ready", "running", "done", "ready"]
    assert seen[-1][2]["phase"] is None


ENDED = (600, "state", "end_of_cycle")


def test_done_ends(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, ENDED, (700, "door", "unavailable"), (800, "door", "on")])
    assert states_of(seen) == ["ready", "running", "done", "ready"]
    assert after(seen, 799)[0] == "done" and after(seen, 799)[1]["door"] is None
    assert after(seen, 800) == (seen[-1][1], seen[-1][2]) and seen[-1][2]["door"] == "open"
    for appliance, hours in ((FULL, 12), (NO_DOOR, 2)):
        done = play(tmp_path, appliance, [*[e for e in RUN if e[1] in appliance], ENDED])[-1]
        late = 600 + hours * 3600
        world = [(late - 150, "state", "idle"), (late - 150, "door", "off"), (late - 150, "boot", None)]
        seen = play(tmp_path, appliance, world, start=done, until=300)
        assert [(t, s) for t, s, _ in seen] == [(at(late), "ready")]  # nothing changes before
        assert seen[-1][2]["finished"] == iso(600) and seen[-1][2]["since"] is None


OPEN_RUN = [(0, "state", "idle"), (0, "door", "on"), (60, "state", "running")]


def test_open_after_closed_in_the_run_is_taken_care_of(tmp_path):
    seen = play(tmp_path, FULL, [*OPEN_RUN, (70, "door", "off"), (500, "door", "on"), ENDED])
    assert states_of(seen) == ["ready", "running", "ready"]
    assert seen[-1][2]["finished"] == iso(600)
    # Opened in the middle and shut again: the laundry is inside.
    seen = play(tmp_path, FULL, [*RUN, (300, "door", "on"), (400, "door", "off"), ENDED, (800, "door", "on")])
    assert states_of(seen) == ["ready", "running", "done", "ready"] and when(seen, "done") == at(600)


@pytest.mark.parametrize("word", ["on", "unavailable"])
def test_a_door_never_seen_closed_proves_nothing(tmp_path, word):
    events = [(0, "state", "idle"), (0, "door", word), (60, "state", "running"), (300, "door", "unavailable"), (310, "door", word), ENDED]
    seen = play(tmp_path, FULL, events, until=2 * 3600 + 120)
    assert states_of(seen) == ["ready", "running", "done", "ready"]
    assert seen[-1][0] == at(600 + 2 * 3600)


def test_a_door_closed_after_the_end_then_open_ends_done(tmp_path):
    seen = play(tmp_path, FULL, [*OPEN_RUN, ENDED, (700, "door", "off"), (900, "door", "on")])
    assert states_of(seen) == ["ready", "running", "done", "ready"]
    assert after(seen, 899)[0] == "done" and seen[-1][0] == at(900)


def test_a_door_closed_in_the_last_run_counts_no_more(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, ENDED, (700, "door", "on"), (710, "state", "idle"), (800, "state", "running"), (1500, "state", "end_of_cycle")])
    assert states_of(seen) == ["ready", "running", "done", "ready", "running", "done"]


def test_done_stays_whatever_the_vendor_says(tmp_path):
    words = ["ready_to_start", "idle", "off", "alarm", "delayed_start", "paused", "cooking", "end_of_cycle"]
    seen = play(tmp_path, FULL, [*RUN, ENDED, *[(700 + 10 * i, "state", w) for i, w in enumerate(words)]])
    assert states_of(seen) == ["ready", "running", "done"]


def test_done_that_ended_while_the_word_is_not_known_is_ready(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, ENDED, (700, "state", "cooking"), (800, "door", "on")])
    assert states_of(seen) == ["ready", "running", "done", "ready"]


def test_ends_past_is_kept_until_the_run_closes(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, (70, "ends", iso(500)), (80, "ends", "soon"), (90, "ends", "unavailable"), (400, "ends", iso(450)),
                                 (900, "state", "end_of_cycle")])
    assert attribute(seen, "ends") == [None, iso(500), iso(450), None]
    assert after(seen, 899)[1]["ends"] == iso(450)


def test_ends_before_since_is_ignored(tmp_path):
    seen = play(tmp_path, FULL, [(0, "state", "idle"), (0, "ends", iso(30)), (60, "state", "running"), (100, "ends", iso(60))])
    assert attribute(seen, "ends") == [None]


def test_ends_in_another_zone_has_the_homes(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, (70, "ends", "2026-01-05T09:00:00+00:00")])
    assert seen[-1][2]["ends"] == "2026-01-05T10:00:00+01:00"


def test_unknown_word_keeps_the_state_and_logs_once(tmp_path):
    log = []
    seen = play(tmp_path, FULL, [*RUN, (100, "phase", "tumble"), (200, "state", "cooking"), (300, "state", "running"), (400, "phase", "wash"),
                                 (500, "phase", "tumble"), (600, "state", "cooking")], until=180, log=log)
    assert states_of(seen) == ["ready", "running"]
    assert attribute(seen, "phase") == [None, "wash", None]
    line = "sensor.appliances_washer: the word '{}' is not known; add it to the machine's states or phases"
    assert log == [(at(100), line.format("tumble")), (at(200), line.format("cooking"))]


def test_two_unknown_words_at_once_are_both_logged(tmp_path):
    log = []
    play(tmp_path, FULL, [*RUN, (100, "phase", "tumble"), (100, "state", "cooking")], until=300, log=log)
    assert sorted(re.search("'(.*?)'", line)[1] for _, line in log) == ["cooking", "tumble"]


def test_an_unknown_word_at_the_start_is_logged_once(tmp_path):
    log = []
    first = play(tmp_path, FULL, [(0, "state", "cooking"), (0, "boot", None)], until=300, log=log)
    assert [t for t, _ in log] == [at(0)] and "'cooking'" in log[0][1]
    assert first[-1][1] == "offline" and first[-1][2]["contact"] is True
    play(tmp_path, FULL, [(900, "state", "cooking"), (900, "boot", None)], start=first[-1], until=300, log=log)
    assert len(log) == 1


def test_remote(tmp_path):
    seen = play(tmp_path, FULL, [*READY, (10, "remote", "enabled"), (20, "remote", "temporary_locked"), (30, "remote", "unavailable")])
    assert attribute(seen, "remote") == [None, True, False, None]
    plain = {k: v for k, v in FULL.items() if k != "remote"}
    assert attribute(play(tmp_path, plain, READY), "remote") == [None]


def test_controls_lists_only_the_given_roles(tmp_path):
    given = {"program": "select.w_program", "delay": "number.w_delay", "buttons": {"start": "button.w_start", "stop": "button.w_stop"}}
    seen = play(tmp_path, {**FULL, **given}, READY)
    assert seen[-1][2]["controls"] == {"program": "select.w_program", "delay": "number.w_delay", "start": "button.w_start", "stop": "button.w_stop"}
    assert play(tmp_path, FULL, READY)[-1][2]["controls"] == {}


def test_a_sensor_says_which_machine_it_is(tmp_path):
    label = 'Mum\'s "big" {{ washer }}'
    pkg = render(tmp_path, [DISHWASHER, {**FULL, "label": label}, {**WASHER, "id": "dryer", "kind": "dryer"}])
    assert [s["default_entity_id"] for s in sensors(pkg)] == ["sensor.appliances_washer", "sensor.appliances_dryer"]
    fixed = {}
    for sensor in sensors(pkg):
        block, _ = block_of(pkg, sensor["default_entity_id"])
        machine = native(evaluate(block["variables"]["machine"], {}, now=T0, trigger={"platform": "homeassistant"}))
        fixed[sensor["unique_id"]] = {k: native(evaluate(sensor["attributes"][k], {}, machine=machine))
                                      for k in ("component", "id", "kind", "label", "order")}
    assert fixed == {
        "appliances_washer": {"component": "appliances", "id": "washer", "kind": "washer", "label": label, "order": 1},
        "appliances_dryer": {"component": "appliances", "id": "dryer", "kind": "dryer", "label": None, "order": 2}}


def test_a_sensor_watches_what_it_names(tmp_path):
    block, _ = block_of(render(tmp_path, [{**FULL, "buttons": {"start": "button.w_start"}, "program": "select.w_program"}]))
    assert block["triggers"] == [{"trigger": "homeassistant", "event": "start"}, {"trigger": "time_pattern", "minutes": "/1"},
                                 {"trigger": "state", "entity_id": list(ROLES.values())}]


def test_a_pass_is_one_calculation(tmp_path):
    """The state and the attributes read the block's variable and nothing else, so a minute in which nothing
    changes writes nothing."""
    block, sensor = block_of(render(tmp_path, [FULL]))
    assert list(block["variables"]) == ["machine"]
    for template in (sensor["state"], *sensor["attributes"].values()):
        assert not re.search(r"now\(|states\(|state_attr\(|is_state\(", str(template))
    quiet = play(tmp_path, FULL, [*RUN, (70, "ends", iso(500)), (100, "phase", "wash"), (110, "state", "unavailable")], until=3600)
    assert quiet[-1][1] == "offline" and quiet[-1][0] == at(240)


def test_memory(tmp_path):
    seen = play(tmp_path, FULL, [(0, "phase", "spin"), (0, "state", "idle"), (0, "boot", None), (60, "state", "running"),
                                 (100, "phase", "anticrease"), (200, "state", "unavailable"), (210, "door", "off"), (230, "door", "on")])
    memory = [a["memory"] for _, _, a in seen]
    assert memory[0] == {"stage": "none", "open": False, "stale": "spin", "shut": False, "lost": None, "phase_lost": None, "back": False, "last": "ready", "words": []}
    assert after(seen, 60)[1]["memory"] == {**memory[0], "stage": "run", "open": True, "last": "running"}
    assert after(seen, 100)[1]["memory"] == {**memory[0], "stage": "done", "open": True, "stale": None, "last": "done"}
    assert after(seen, 210)[1]["memory"]["shut"] is True
    assert memory[-1] == {**memory[0], "stage": "handled", "open": True, "stale": None, "shut": True, "lost": iso(200), "phase_lost": iso(200), "back": True, "last": "ready"}
