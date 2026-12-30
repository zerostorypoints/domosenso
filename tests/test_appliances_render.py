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
NO_POWERS = {"power_min": None, "power_max": None, "power_above": None, "power_typical": False, "behind": None}
DISHWASHER = {"id": "dishwasher", "kind": "dishwasher", "power": {"entity": "sensor.p", "above": 10, "start_after": 2}}


def render(tmp_path, appliances):
    render_component(COMPONENT, {} if appliances is None else {"appliances": appliances}, tmp_path, ["en"])
    return yaml.safe_load((tmp_path / "package.yaml").read_text())


def machines(*appliances):
    """The inputs as the sensors' rules get them: checked, with the defaults filled in."""
    env = _make_env(COMPONENT, drop_none({"appliances": list(appliances)}), "en", {}, {})
    return env.get_template("package.yaml.j2").module.machines


def sensors(pkg):
    return [s for block in pkg.get("template", []) for s in block.get("sensor", [])]


BAD_PLACE_AND_READINGS = [
    ({"area": "Laundry room"}, "area must be an area id"),
    ({"area": 7}, "area must be an area id"),
    ({"area": ""}, "area must be an area id"),
    ({"readings": ["sensor.x"]}, "readings must be a mapping"),
    ({"readings": {"pressure": "sensor.x"}}, "readings has no 'pressure'; use power, voltage, current, energy, temperature, humidity, water"),
    ({"readings": {"power": "plug"}}, "readings.power must be an entity id"),
    ({"readings": {"energy": "number.x"}}, "readings.energy must be a sensor entity"),
]


@pytest.mark.parametrize("change, text", [
    ({"id": "My washer"}, "id must be a slug"),
    ({"id": "washer_"}, "id must be a slug"),
    ({"id": "wash__1"}, "id must be a slug"),
    ({"id": None}, "id must be a slug"),
    ({"kind": "toaster"}, "kind must be"),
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
    *BAD_PLACE_AND_READINGS,
])
def test_bad_input_is_refused(tmp_path, change, text):
    with pytest.raises(RenderError, match=f"appliances: .*{text}"):
        render(tmp_path, [{**WASHER, **change}])


@pytest.mark.parametrize("change, text", [
    ({"power": "sensor.p"}, "power must be a mapping"),
    ({"power": {"above": 10}}, "power needs entity"),
    ({"power": {"entity": "sensor.p", "above": -1}}, "power.above must be a number"),
    ({"power": {"entity": "sensor.p", "above": 10, "start_after": -1}}, "power.start_after must be a number"),
    ({"rated": {}}, "rated needs min or max"),
    ({"rated": {"max": 0}}, "rated.max must be more than 0"),
    ({"rated": {"max": "2 kW"}}, "rated.max must be a number"),
    ({"rated": {"min": 90, "max": 80}}, "rated.min must not be more than max"),
    ({"rated": {"most": 90}}, "most"),
    ({"power": {"entity": "sensor.p", "above": "10"}}, "power.above must be a number"),
    ({"power": {"entity": "sensor.p", "above": 10, "end_after": -1}}, "power.end_after must be a number"),
    ({"power": {"entity": "sensor.p", "above": 10, "below": 1}}, "power.below is not known"),
    ({"power": {"entity": "sensor.p", "above": 10, "on_above": "1"}}, "power.on_above must be a number"),
    ({"power": {"entity": "sensor.p", "above": 10, "on_above": 10}}, "power.on_above must be less than above"),
    *[({key: value}, f"dishwasher: power has no {key}") for key, value in {
        "phase": "sensor.x", "ends": "sensor.x", "starts": "sensor.x", "program": "select.x", "temperature": "select.x",
        "spin": "select.x", "delay": "number.x", "remote": {"entity": "sensor.x"}, "buttons": {"start": "button.x"},
        "states": {"running": ["on"]}, "phases": {"wash": ["on"]}, "refresh": True}.items()],
    *BAD_PLACE_AND_READINGS,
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
    (plain,) = machines({**DISHWASHER, "power": {"entity": "sensor.p", "above": 10}})
    assert plain["power"] == {"entity": "sensor.p", "above": 10, "start_after": 0.1, "end_after": 15}
    assert "states" not in plain and "phases" not in plain
    (given,) = machines({**DISHWASHER, "power": {"entity": "sensor.p", "above": 5, "start_after": 0, "end_after": 30}})
    assert (given["power"]["start_after"], given["power"]["end_after"]) == (0, 30)


def test_the_demo_home_renders(tmp_path):
    inputs = yaml.safe_load((ROOT / "examples/demo-home/inputs/appliances.yaml").read_text())
    assert [a["id"] for a in inputs["appliances"]] == ["washer", "dryer", "dishwasher"]
    render(tmp_path, inputs["appliances"])
    assert yaml.safe_load((tmp_path / "assistant-bindings.yaml").read_text()) == {"subjects": [], "policies": []}


def test_the_demo_home_has_every_entity_it_names():
    demo = yaml.safe_load((ROOT / "examples/demo-home/states.yaml").read_text())
    named = set(re.findall(r"(?:sensor|binary_sensor|select|number|button)\.\w+", (ROOT / "examples/demo-home/inputs/appliances.yaml").read_text()))
    assert len(named) == 21 and named <= set(demo["states"])
    assert {*demo["minutes_ahead"], *demo["before_start"]} <= named


def test_a_machine_names_its_door(tmp_path):
    """Pocket keeps an appliance's door out of the home's doors by this id."""
    sensor = lambda appliance: play(tmp_path, appliance, READY)[-1][2]["door_entity"]
    assert sensor(FULL) == "binary_sensor.w_door" and sensor(NO_DOOR) is None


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


def play(tmp_path, appliance, events, start=None, until=0, log=None, unit="W", areas=None, stands=None, clock=None, slow=None):
    """events: [(seconds or time, role, word)]. The sensor after each event and each full minute, its own
    last state fed back as Home Assistant does: [(time, state, attributes)] at every change.
    start: what it held before (time, state, attributes), as after a restart, written again at the first event; the
    role "boot" is Home Assistant's start, before which nothing is calculated. Without it the sensor hears its
    entities before that trigger comes, as it can in Home Assistant. until: seconds after the last event that go on with nothing but minutes. log: a list
    that gets (time, message) of every line the block writes into Home Assistant's log. unit: that of the role "power".
    areas, stands: the areas of the home and where its entities stand, as `evaluate` takes them; the roles of the same
    names change them. The role "reading" is an entity the machine shows and does not watch.
    clock: (seconds, shift): from that moment the home's clock shows `shift` seconds more, as after a late time server or
    a suspended host. slow: (seconds, delay): what the pass at that moment gives is written `delay` seconds later."""
    block, sensor = block_of(render(tmp_path, [appliance]), f"sensor.appliances_{appliance['id']}")
    entity = sensor["default_entity_id"]
    timed = [(t if isinstance(t, datetime) else at(t), role, word) for t, role, word in events]
    timed.sort(key=lambda e: e[0])
    end = timed[-1][0] + timedelta(seconds=until)
    minute = timed[0][0].replace(second=0, microsecond=0) + timedelta(minutes=1)
    while minute <= end:
        timed.append((minute, None, None))
        minute += timedelta(minutes=1)
    world, held, result, seen = {}, None, None, []
    registry = {"areas": areas or {}, "stands": stands or {}}
    booting = any(role == "boot" for _, role, _ in timed)
    if start:
        # Home Assistant keeps a state over a restart as JSON.
        world[entity] = (start[1], json.loads(json.dumps(start[2])), timed[0][0], timed[0][0])
    for now, role, word in sorted(timed, key=lambda e: e[0]):
        written = now + timedelta(seconds=slow[1] if slow and now == at(slow[0]) else 0)
        if clock and now >= at(clock[0]):
            now, written = now + timedelta(seconds=clock[1]), written + timedelta(seconds=clock[1])
        platform = {None: "time_pattern", "boot": "homeassistant"}.get(role, "state")
        if role in ROLES:
            world[ROLES[role]] = (word, {})
        if role == "signal":
            before = world.get("binary_sensor.brews")
            changed = before[2] if before and before[0] == word else now
            world["binary_sensor.brews"] = (word, {}, changed, now)
        if role == "power":
            world["sensor.p"] = (str(word), {"unit_of_measurement": unit})
        if role == "error":  # a print error: Bambu Lab's code for a cancelled task, or another
            world["binary_sensor.err"] = ("off" if word == "off" else "on", {"code": {"on": "0300_400C", "jam": "0300_8001"}.get(word)})
        if role == "reading":
            world["sensor.meter"] = (str(word), {})
        if role in registry:
            registry[role] = word
        booting = booting and role != "boot"
        if booting or role in ("reading", *registry):
            continue
        (name, template), = block["variables"].items()
        value = native(evaluate(template, world, now=now, trigger={"platform": platform}, **registry))
        # The block's actions run in the same pass, after the variables and before the sensor.
        for step in block.get("actions", []):
            (condition,) = step["if"]
            if evaluate(condition["value_template"], world, now=now, **{name: value}) == "True":
                (action,) = step["then"]
                assert action["action"] == "system_log.write"
                if log is not None:
                    log.append((now, evaluate(action["data"]["message"], world, now=now, **{name: value})))
        if value != held:  # the state and every attribute are read from the variable alone: test_a_pass_is_one_calculation
            held = value
            result = (evaluate(sensor["state"], world, now=now, **{name: value}),
                      {k: native(evaluate(v, world, now=now, **{name: value})) for k, v in sensor["attributes"].items()})
        # Home Assistant moves last_updated only with a change, last_reported with every pass.
        if world.get(entity, ())[:2] != result:
            world[entity] = (*result, written, written)
            seen.append((now, *result))
        else:
            world[entity] = (*world[entity][:3], written)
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


@pytest.mark.parametrize("word", ["rinse", "anticrease"])
def test_phase_left_over_that_was_away_from_one_run_to_the_next(tmp_path, word):
    away = [*RUN, (100, "phase", "rinse"), (200, "phase", word), (300, "phase", "unavailable"), (600, "state", "end_of_cycle"),
            (700, "state", "idle"), (800, "state", "running")]
    seen = play(tmp_path, FULL, [*away, (900, "phase", word)], until=60)
    assert seen[-1][1] == "running" and seen[-1][2]["since"] == iso(800) and seen[-1][2]["phase"] is None
    seen = play(tmp_path, FULL, [*away, (900, "phase", word), (1000, "phase", "wash")])
    assert after(seen, 999)[1]["phase"] is None and seen[-1][2]["phase"] == "wash"
    # What it says for the first time after the outage is new.
    assert play(tmp_path, FULL, [*away, (900, "phase", "wash")])[-1][2]["phase"] == "wash"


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


def test_an_end_that_returns_before_the_state_belongs_to_no_run(tmp_path):
    away = [*RUN, (70, "ends", iso(1800)), (600, "state", "unavailable"), (600, "ends", "unavailable")]
    seen = play(tmp_path, FULL, [*away, (4000, "ends", iso(9000)), (4001, "state", "idle")])
    assert seen[-1][1] == "done" and seen[-1][2]["finished"] == iso(1800)
    # The machine still runs: the new end is its own.
    seen = play(tmp_path, FULL, [*away, (4000, "ends", iso(9000)), (4001, "state", "running")])
    assert after(seen, 4000)[1]["ends"] == iso(1800) and seen[-1][2]["ends"] == iso(9000)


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
        # At the start only the memory changes, by the moment of it; then nothing before the time is up.
        assert [(t, s) for t, s, _ in seen] == [(at(late - 150), "done"), (at(late), "ready")]
        assert seen[-1][2]["finished"] == iso(600) and seen[-1][2]["since"] is None


def test_the_last_run_stays_until_the_next_one_ended(tmp_path):
    first = {"since": iso(60), "finished": iso(600)}
    seen = play(tmp_path, FULL, [*RUN, ENDED, (700, "door", "on"), (800, "state", "off"), (900, "door", "off"), (1000, "state", "running"), (1500, "state", "end_of_cycle")])
    assert attribute(seen, "last_run") == [None, first, {"since": iso(1000), "finished": iso(1500)}]
    assert after(seen, 600)[1]["last_run"] == first and after(seen, 1499)[1]["last_run"] == first
    cancelled = play(tmp_path, FULL, [*RUN, ENDED, (700, "door", "on"), (900, "door", "off"), (1000, "state", "running"), (1500, "state", "idle")])
    assert cancelled[-1][2]["last_run"] == first


@pytest.mark.parametrize("appliance, hours", [(FULL, 12), (NO_DOOR, 2)])
def test_the_last_run_outlives_done_and_a_restart(tmp_path, appliance, hours):
    done = play(tmp_path, appliance, [*[e for e in RUN if e[1] in appliance], ENDED])[-1]
    late = 600 + hours * 3600
    seen = play(tmp_path, appliance, [(late - 150, "state", "idle"), (late - 150, "door", "off"), (late - 150, "boot", None)], start=done, until=300)
    assert seen[-1][1] == "ready" and attribute(seen, "last_run") == [{"since": iso(60), "finished": iso(600)}]


def test_a_plug_keeps_its_last_run(tmp_path):
    seen = play(tmp_path, DISHWASHER, watts(*CURVE), until=3 * 3600)
    assert seen[-1][1] == "ready"
    assert seen[-1][2]["last_run"] == {"since": next(a["since"] for _, s, a in seen if s == "running"), "finished": seen[-1][2]["finished"]}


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
    assert attribute(seen, "remote") == [False, True, False]  # nothing heard of it counts as not allowed
    for word in ("unavailable", "unknown"):
        assert attribute(play(tmp_path, FULL, [*READY, (10, "remote", "enabled"), (30, "remote", word)]), "remote") == [False, True, False]
    listed = {**FULL, "remote": {"entity": ROLES["remote"], "allowed": ["enabled", "unavailable"]}}
    assert attribute(play(tmp_path, listed, [*READY, (10, "remote", "unavailable")]), "remote") == [False], "no word opens a lock that is silent"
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
    assert [s["default_entity_id"] for s in sensors(pkg)] == [
        "sensor.appliances_dishwasher", "sensor.appliances_washer", "sensor.appliances_dryer"]
    fixed = {}
    for sensor in sensors(pkg):
        block, _ = block_of(pkg, sensor["default_entity_id"])
        machine = native(evaluate(block["variables"]["machine"], {}, now=T0, trigger={"platform": "homeassistant"}))
        fixed[sensor["unique_id"]] = {k: native(evaluate(sensor["attributes"][k], {}, machine=machine))
                                      for k in ("component", "id", "kind", "label", "order")}
    assert fixed == {
        "appliances_dishwasher": {"component": "appliances", "id": "dishwasher", "kind": "dishwasher", "label": None, "order": 0},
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
    assert memory[0] == {"stage": "none", "open": False, "stale": "spin", "heard": "spin", "shut": False, "lost": None, "phase_lost": None, "back": False, "last": "ready", "room": [None, None], "words": [], "at": iso(0)}
    assert after(seen, 60)[1]["memory"] == {**memory[0], "stage": "run", "open": True, "last": "running", "at": iso(60)}
    assert after(seen, 100)[1]["memory"] == {**memory[0], "stage": "done", "open": True, "stale": None, "heard": "anticrease", "last": "done", "at": iso(100)}
    assert after(seen, 210)[1]["memory"]["shut"] is True
    assert memory[-1] == {**memory[0], "stage": "handled", "open": True, "stale": None, "heard": "anticrease", "shut": True, "lost": iso(200), "phase_lost": iso(200), "back": True, "last": "ready", "at": iso(230)}


# --- a machine known by its power -------------------------------------------------------------------

CURVE = [(0, 2), (5, 2000), (20, 4), (32, 60), (40, 2100), (55, 3), (69, 30), (72, 1)]  # minute, W; above 10
PLUG_DOOR = {**DISHWASHER, "door": ROLES["door"]}


def watts(*curve):
    return [(minute * 60, "power", value) for minute, value in curve]


def m(minutes):
    return iso(minutes * 60)


def test_quiet_spells_are_one_run(tmp_path):
    seen = play(tmp_path, DISHWASHER, watts(*CURVE), until=15 * 60)
    assert states_of(seen) == ["ready", "running", "done"]
    assert when(seen, "running") == at(7 * 60) and when(seen, "done") == at(87 * 60)
    assert attribute(seen, "since") == [None, m(5)]
    assert attribute(seen, "finished") == [None, m(72)]


def test_power_changes_its_memory_only_at_the_limit(tmp_path):
    noise = [(minute + 0.5, 1900 + minute) for minute in range(6, 20)]
    seen = play(tmp_path, DISHWASHER, watts(*CURVE, *noise), until=30 * 60)
    pairs = [(a["memory"]["above_since"], a["memory"]["quiet_since"]) for _, _, a in seen]
    assert pairs == [(None, None), (m(5), None), (m(5), None), (m(5), m(20)), (m(5), None), (m(5), m(55)), (m(5), None), (m(5), m(72)), (None, None)]
    assert [t for t, _, _ in seen] == [at(60 * x) for x in (0, 5, 7, 20, 32, 55, 69, 72, 87)]


def test_a_short_peak_is_no_run(tmp_path):
    seen = play(tmp_path, DISHWASHER, watts((0, 2), (5, 2000), (6.5, 2), (7, 2000), (8.5, 10)), until=1800)
    assert states_of(seen) == ["ready"] and attribute(seen, "since") == [None]
    assert seen[-1][2]["memory"]["above_since"] is None


def test_waits_that_pass_between_two_minutes_count(tmp_path):
    """Above for 2:05 and quiet for 15:05, both over before the next full minute looks."""
    seen = play(tmp_path, DISHWASHER, [(0, "power", 2), (330, "power", 2000), (455, "power", 2)])
    assert states_of(seen) == ["ready", "running"] and seen[-1][2]["since"] == iso(330) and seen[-1][2]["memory"]["quiet_since"] == iso(455)
    seen = play(tmp_path, DISHWASHER, [(0, "power", 2), (330, "power", 2000), (1230, "power", 2), (2135, "power", 2000)], until=180)
    assert states_of(seen) == ["ready", "running", "done", "running"]
    assert after(seen, 2135)[1]["finished"] == iso(1230) and seen[-1][2]["since"] == iso(2135)


def test_a_start_is_seen_within_seconds(tmp_path):
    """An espresso is done in half a minute: the wait is short, and its end is looked at when it is over, not at the next minute."""
    quick = {**DISHWASHER, "power": {"entity": "sensor.p", "above": 10}}
    (over,) = [t for t in block_of(render(tmp_path, [quick]), "sensor.appliances_dishwasher")[0]["triggers"] if t["trigger"] == "template"]
    assert over["for"] == {"seconds": 7}
    for value, unit, high in [("10", "W", "False"), ("11", "W", "True"), ("0.02", "kW", "True"), ("unavailable", "W", "False"), ("11", "V", "False")]:
        assert evaluate(over["value_template"], {"sensor.p": (value, {"unit_of_measurement": unit})}, now=at(0)) == high, (value, unit)
    seen = play(tmp_path, quick, [(0, "power", 1), (5, "power", 1200), (5 + 7, None, None), (35, "power", 1)])
    assert when(seen, "running") == at(12) and seen[-1][2]["since"] == iso(5)
    peak = play(tmp_path, quick, [(0, "power", 1), (5, "power", 1200), (8, "power", 1)], until=1200)
    assert states_of(peak) == ["ready"], "a pulse of three seconds is no run"
    at_once = {**quick, "power": {**quick["power"], "start_after": 0}}
    assert not [t for t in block_of(render(tmp_path, [at_once]), "sensor.appliances_dishwasher")[0]["triggers"] if t["trigger"] == "template"]
    assert when(play(tmp_path, at_once, [(0, "power", 1), (5, "power", 1200)]), "running") == at(5)


def test_a_plug_tells_off_from_switched_on(tmp_path):
    told = {**DISHWASHER, "power": {**DISHWASHER["power"], "on_above": 0.5}}
    curve = watts((0, 0), (1, 1), (5, 2000), (60, 1), (90, 0), (100, 1))
    seen = play(tmp_path, told, curve, until=3 * 3600)
    assert states_of(seen) == ["off", "ready", "running", "done", "ready"]
    # Done is done, also once the machine has switched itself off.
    assert [(s, a["powered"]) for s, a in (after(seen, 60 * m) for m in (0.5, 2, 30, 80, 95, 101))] == [
        ("off", False), ("ready", True), ("running", True), ("done", True), ("done", False), ("done", True)]
    assert states_of(play(tmp_path, told, watts((0, 0.5), (1, 0.6)))) == ["off", "ready"], "at the limit it is off"
    assert states_of(play(tmp_path, told, watts((0, 0.0005), (1, 0.0006)), unit="kW")) == ["off", "ready"]


def test_a_plug_that_is_off_at_the_end_never_says_on(tmp_path):
    told = {**DISHWASHER, "power": {**DISHWASHER["power"], "on_above": 0.5}}
    seen = play(tmp_path, told, watts((0, 1), (5, 2000), (20, 0), (22, 2000), (60, 0)), until=3 * 3600)
    assert states_of(seen) == ["ready", "running", "done", "off"]
    assert {(s, a["powered"]) for _, s, a in seen} == {("ready", True), ("running", True), ("done", False), ("off", False)}


def test_a_plug_without_that_limit_does_not_say_whether_it_is_on(tmp_path):
    seen = play(tmp_path, DISHWASHER, watts((0, 0), (1, 1), (5, 2000)), until=600)
    assert states_of(seen) == ["ready", "running"] and attribute(seen, "powered") == [None]


def test_a_smart_machine_says_whether_it_is_on(tmp_path):
    seen = play(tmp_path, FULL, [(0, "state", "off"), (60, "state", "idle"), (120, "state", "unavailable"), (400, "state", "off")])
    assert [(s, a["powered"]) for _, s, a in seen if a["contact"]] == [("off", False), ("ready", True), ("off", False)]
    assert after(seen, 200)[1]["powered"] is True and after(seen, 350)[1]["powered"] is None, "as before for the two minutes of grace"


@pytest.mark.parametrize("word", ["unavailable", "unknown"])
def test_plug_lost_in_a_quiet_spell(tmp_path, word):
    lost = [*CURVE[:3], (21, word), (31, 4)]
    seen = play(tmp_path, DISHWASHER, watts(*lost), until=15 * 60)
    assert states_of(seen) == ["ready", "running", "offline", "running", "done"]
    assert when(seen, "offline") == at(24 * 60)
    back = after(seen, 31 * 60)
    assert back[0] == "running" and back[1]["since"] == m(5) and back[1]["memory"]["quiet_since"] == m(31)
    assert when(seen, "done") == at(46 * 60) and seen[-1][2]["finished"] == m(31) and seen[-1][2]["since"] == m(5)
    # The next heating: one run to the end of the curve.
    seen = play(tmp_path, DISHWASHER, watts(*lost, *CURVE[3:]), until=15 * 60)
    assert when(seen, "done") == at(87 * 60) and seen[-1][2]["since"] == m(5) and seen[-1][2]["finished"] == m(72)


def test_a_short_loss_changes_nothing_in_the_counting(tmp_path):
    seen = play(tmp_path, DISHWASHER, watts(*CURVE[:3], (30, "unavailable"), (32, 4)), until=180)
    assert states_of(seen) == ["ready", "running", "done"]
    assert when(seen, "done") == at(35 * 60) and seen[-1][2]["finished"] == m(20)
    # The wait passes while the plug is away: only a reading tells.
    seen = play(tmp_path, DISHWASHER, watts(*CURVE[:3], (34, "unavailable"), (35.5, 4)))
    assert when(seen, "done") == at(35.5 * 60) and seen[-1][2]["finished"] == m(20)
    # It heats again on its return: it was not seen quiet for the whole wait.
    seen = play(tmp_path, DISHWASHER, watts(*CURVE[:3], (34, "unavailable"), (35.5, 2000)), until=180)
    assert states_of(seen) == ["ready", "running"] and seen[-1][2]["memory"]["quiet_since"] is None
    # The same at the start.
    seen = play(tmp_path, DISHWASHER, watts((0, 2), (5, 2000), (6, "unavailable"), (7.5, 2000)))
    assert states_of(seen) == ["ready", "running"] and seen[-1][2]["since"] == m(5)
    seen = play(tmp_path, DISHWASHER, watts((0, 2), (5, 2000), (6, "unavailable"), (7.5, 2)), until=180)
    assert states_of(seen) == ["ready"]


def test_a_long_loss_without_a_run_begins_from_nothing(tmp_path):
    seen = play(tmp_path, DISHWASHER, watts((0, 2), (5, 2000), (6, "unavailable"), (16, 2000)), until=180)
    assert states_of(seen) == ["ready", "offline", "ready", "running"]
    assert when(seen, "running") == at(18 * 60) and seen[-1][2]["since"] == m(16)


@pytest.mark.parametrize("plug", [[(25, 4)], [(25, "unavailable"), (25.5, 4)]])
def test_restart_in_a_quiet_spell(tmp_path, plug):
    before = play(tmp_path, DISHWASHER, watts(*CURVE[:3]))[-1]
    seen = play(tmp_path, DISHWASHER, [*watts(*plug), (25 * 60, "boot", None)], start=before, until=16 * 60)
    back = plug[-1][0]
    assert states_of(seen) == ["running", "done"]
    assert after(seen, back * 60)[1]["memory"]["quiet_since"] == m(back) and after(seen, back * 60)[1]["since"] == m(5)
    assert seen[-1][2]["finished"] == m(back) and at((back + 15) * 60) <= when(seen, "done") < at((back + 16) * 60)


def test_a_reading_before_the_start_trigger_ends_no_run(tmp_path):
    """Down from minute 21 to 40, in a quiet spell: the first reading comes before Home Assistant says it started."""
    before = play(tmp_path, DISHWASHER, watts(*CURVE[:3]))[-1]
    for plug in ([(40, 4)], [(40, "unavailable"), (40.1, 4)]):
        seen = play(tmp_path, DISHWASHER, watts(*plug), start=before, until=16 * 60)
        back = plug[-1][0]
        assert states_of(seen) == ["running", "done"]
        assert after(seen, back * 60)[1]["memory"]["quiet_since"] == m(back) and seen[-1][2]["finished"] == m(back)
    seen = play(tmp_path, DISHWASHER, watts((40, 2100)), start=before, until=180)
    assert states_of(seen) == ["running"] and seen[-1][2]["since"] == m(5)


def test_a_restart_is_seen_once(tmp_path):
    before = play(tmp_path, DISHWASHER, watts(*CURVE[:3]))[-1]
    seen = play(tmp_path, DISHWASHER, watts((25, 4)), start=before, until=600)
    assert len(seen) == 1 and seen[0][0] == at(25 * 60) and seen[0][2]["memory"]["at"] == m(25)
    # Nothing else changed: the moment alone is written, once.
    before = play(tmp_path, FULL, RUN)[-1]
    seen = play(tmp_path, FULL, [(300, "state", "running"), (300, "phase", "unknown"), (300, "ends", "unknown"), (300, "door", "off")],
                start=before, until=600)
    assert states_of(seen) == ["running"] and attribute(seen, "since") == [iso(60)] and seen[-1][0] == at(300)


def test_a_clock_that_went_back_is_a_restart(tmp_path):
    before = play(tmp_path, DISHWASHER, watts(*CURVE[:3]))[-1]
    seen = play(tmp_path, DISHWASHER, watts((15, 4)), start=before)
    assert seen[-1][2]["memory"]["quiet_since"] == m(15)


@pytest.mark.parametrize("shift", [3600, 180, -3600])
def test_a_clock_that_jumps_in_a_quiet_spell_ends_no_run(tmp_path, shift):
    """Home Assistant starts with a wrong clock and the time server is heard two minutes later."""
    before = play(tmp_path, DISHWASHER, watts(*CURVE[:3]))[-1]
    seen = play(tmp_path, DISHWASHER, watts((25, 4)), start=before, until=20 * 60, clock=(27 * 60, shift))
    new = 27 * 60 + shift
    assert states_of(seen) == ["running", "done"] and when(seen, "done") == at(new + 15 * 60)
    assert seen[-1][2]["finished"] == iso(new) and len(seen) == 3  # the start, the jump, the end


def test_a_clock_that_jumps_begins_no_run(tmp_path):
    seen = play(tmp_path, DISHWASHER, watts((0, 2), (5, 2000), (6.5, 3)), until=600, clock=(6 * 60, 3600))
    assert states_of(seen) == ["ready"]
    seen = play(tmp_path, DISHWASHER, watts((0, 2), (5, 2000)), until=600, clock=(6 * 60, 3600))
    assert states_of(seen) == ["ready", "running"]
    assert when(seen, "running") == at(8 * 60 + 3600) and seen[-1][2]["since"] == m(66)


def test_a_clock_set_right_by_a_minute_changes_nothing(tmp_path):
    seen = play(tmp_path, DISHWASHER, watts(*CURVE[:3]), until=15 * 60, clock=(22 * 60, 60))
    assert when(seen, "done") == at(35 * 60) and seen[-1][2]["finished"] == m(20)


@pytest.mark.parametrize("delay, quiet, writes", [(1, 20, 0), (6, 21, 1)])
def test_a_slow_write_is_a_restart_only_after_five_seconds(tmp_path, delay, quiet, writes):
    seen = play(tmp_path, DISHWASHER, watts(*CURVE[:3]), until=20 * 60, slow=(20 * 60, delay))
    assert when(seen, "done") == at((quiet + 15) * 60) and seen[-1][2]["finished"] == m(quiet)
    assert len([t for t, _, _ in seen if at(20 * 60) < t < when(seen, "done")]) == writes


def test_ready_before_the_start_trigger_after_a_known_end_is_done(tmp_path):
    before = play(tmp_path, FULL, [*RUN, (70, "ends", iso(3600))])[-1]
    for first in ([], [(7200, "state", "unavailable")]):
        seen = play(tmp_path, FULL, [*first, (7201, "state", "idle"), (7201, "door", "off")], start=before)
        assert seen[-1][1] == "done" and seen[-1][2]["finished"] == iso(3600)


def test_restart_while_the_machine_heats(tmp_path):
    before = play(tmp_path, DISHWASHER, watts(*CURVE[:3]))[-1]
    seen = play(tmp_path, DISHWASHER, [*watts((40, 2100)), (40 * 60, "boot", None)], start=before, until=60)
    assert states_of(seen) == ["running"] and seen[-1][2]["since"] == m(5) and seen[-1][2]["memory"]["quiet_since"] is None
    # No run was open: the wait for the start is new too.
    before = play(tmp_path, DISHWASHER, watts((0, 2), (5, 2000)))[-1]
    seen = play(tmp_path, DISHWASHER, [*watts((10, 2000)), (10 * 60, "boot", None)], start=before, until=180)
    assert states_of(seen) == ["ready", "running"] and seen[-1][2]["since"] == m(10)


def test_done_of_a_machine_known_by_its_power_ends(tmp_path):
    short = watts((0, 2), (5, 2000), (20, 4))
    seen = play(tmp_path, DISHWASHER, short, until=2 * 3600 + 120)
    assert states_of(seen) == ["ready", "running", "done", "ready"] and seen[-1][0] == at(20 * 60 + 2 * 3600)
    door = [*short, (30, "door", "off")]
    seen = play(tmp_path, PLUG_DOOR, [*door, (50 * 60, "door", "on")])
    assert states_of(seen) == ["ready", "running", "done", "ready"] and seen[-1][0] == at(50 * 60)
    seen = play(tmp_path, PLUG_DOOR, door, until=12 * 3600)
    assert states_of(seen) == ["ready", "running", "done", "ready"] and seen[-1][0] == at(20 * 60 + 12 * 3600)
    # Opened before the end was certain: taken care of.
    seen = play(tmp_path, PLUG_DOOR, [*door, (30 * 60, "door", "on")], until=600)
    assert states_of(seen) == ["ready", "running", "ready"]


def test_a_door_opened_in_the_last_quiet_spell_empties_the_machine(tmp_path):
    run = [*watts((0, 2), (5, 2000), (20, 4)), (30, "door", "off")]
    opened = [(25 * 60, "door", "on"), (26 * 60, "door", "off")]
    seen = play(tmp_path, PLUG_DOOR, [*run, *opened], until=15 * 60)
    assert states_of(seen) == ["ready", "running", "ready"] and seen[-1][0] == at(35 * 60)
    assert after(seen, 26 * 60)[1]["memory"]["emptied"] is True
    assert seen[-1][2]["finished"] == m(20) and seen[-1][2]["since"] is None and seen[-1][2]["memory"]["emptied"] is False
    # The wash goes on: forgotten.
    seen = play(tmp_path, PLUG_DOOR, [*run, *opened, *watts((30, 2000), (40, 4))], until=15 * 60)
    assert states_of(seen) == ["ready", "running", "done"] and after(seen, 30 * 60)[1]["memory"]["emptied"] is False
    # Opened while it heats, before the quiet spell.
    seen = play(tmp_path, PLUG_DOOR, [*run, (600, "door", "on"), (660, "door", "off")], until=35 * 60)
    assert states_of(seen) == ["ready", "running", "done"]
    # Never seen closed before: it proves nothing.
    seen = play(tmp_path, PLUG_DOOR, [*run[:-1], (30, "door", "on"), (25 * 60, "door", "off")], until=15 * 60)
    assert states_of(seen) == ["ready", "running", "done"]


def test_a_door_opened_before_a_long_loss_is_forgotten(tmp_path):
    """The quiet spell counts anew from the return, and with it the door."""
    run = [*watts((0, 2), (5, 2000), (20, 4)), (30, "door", "off"), (21 * 60, "door", "on"), (22 * 60, "door", "off")]
    seen = play(tmp_path, PLUG_DOOR, [*run, *watts((23, "unavailable"), (24, 4))], until=15 * 60)
    assert states_of(seen) == ["ready", "running", "ready"]
    seen = play(tmp_path, PLUG_DOOR, [*run, *watts((23, "unavailable"), (30, 4))], until=16 * 60)
    assert states_of(seen) == ["ready", "running", "offline", "running", "done"]
    seen = play(tmp_path, PLUG_DOOR, [*run[:-1], *watts((23, "unavailable"), (30, 4))], until=16 * 60)
    assert states_of(seen) == ["ready", "running", "offline", "running", "ready"]


def test_two_loads_on_a_plug(tmp_path):
    seen = play(tmp_path, DISHWASHER, watts((0, 2), (5, 2000), (20, 4), (50, 2000)), until=180)
    assert states_of(seen) == ["ready", "running", "done", "running"]
    assert seen[-1][2]["since"] == m(50) and seen[-1][2]["finished"] is None


def test_done_stays_when_the_plug_is_lost(tmp_path):
    seen = play(tmp_path, DISHWASHER, watts((0, 2), (5, 2000), (20, 4), (40, "unavailable"), (50, 4)), until=60)
    assert states_of(seen) == ["ready", "running", "done"] and seen[-1][2]["finished"] == m(20)


def test_power_has_no_phase_end_or_controls(tmp_path):
    seen = play(tmp_path, {**PLUG_DOOR, "label": "Dishes"}, [*watts(*CURVE), (0, "door", "off")], until=15 * 60)
    for _, _, attributes in seen[1:]:
        assert {k: attributes[k] for k in ("phase", "ends", "starts", "remote", "controls")} == {
            "phase": None, "ends": None, "starts": None, "remote": None, "controls": {}}
        assert (attributes["door"], attributes["label"], attributes["contact"]) == ("closed", "Dishes", True)


def test_kilowatts(tmp_path):
    curve = watts((0, 0.002), (5, 2.0), (20, 0.01))
    seen = play(tmp_path, DISHWASHER, curve, until=15 * 60, unit="kW")
    assert states_of(seen) == ["ready", "running", "done"]
    assert seen[-1][2]["since"] == m(5) and seen[-1][2]["finished"] == m(20)


@pytest.mark.parametrize("unit, word", [("kWh", 2000), ("VA", 2000), (None, 2000), ("W", "high"), ("W", "nan")])
def test_a_reading_that_is_no_power_is_no_contact(tmp_path, unit, word):
    seen = play(tmp_path, DISHWASHER, watts((0, word)), until=600, unit=unit)
    assert states_of(seen) == ["offline"] and seen[-1][2]["contact"] is False


def test_a_power_sensor_watches_its_plug_and_door(tmp_path):
    block, _ = block_of(render(tmp_path, [PLUG_DOOR]), "sensor.appliances_dishwasher")
    assert block["triggers"][-2] == {"trigger": "state", "entity_id": ["sensor.p", "binary_sensor.w_door"]}


# --- where a machine stands, readings from other devices -------------------------------------------------

AREAS = {"bathroom": "Bathroom", "kitchen": "Kitchen"}


def places(seen):
    return attribute([(t, s, {"place": (a["area"], a["area_name"])}) for t, s, a in seen], "place")


@pytest.mark.parametrize("appliance, source, events", [(FULL, "sensor.w_state", RUN), (PLUG_DOOR, "sensor.p", watts((0, 2)))])
def test_a_machine_stands_where_its_entity_does(tmp_path, appliance, source, events):
    stands = {source: "bathroom", ROLES["door"]: "kitchen"}
    assert places(play(tmp_path, appliance, events, areas=AREAS, stands=stands)) == [("bathroom", "Bathroom")]
    assert places(play(tmp_path, appliance, events, areas=AREAS)) == [(None, None)]


@pytest.mark.parametrize("appliance, source, events", [(FULL, "sensor.w_state", RUN), (PLUG_DOOR, "sensor.p", watts((0, 2)))])
def test_the_area_of_the_input_wins(tmp_path, appliance, source, events):
    stands = {source: "bathroom"}
    assert places(play(tmp_path, {**appliance, "area": "kitchen"}, events, areas=AREAS, stands=stands)) == [("kitchen", "Kitchen")]
    # One Home Assistant does not know is a mistake to be seen, not the entity's Area.
    assert places(play(tmp_path, {**appliance, "area": "cellar"}, events, areas=AREAS, stands=stands)) == [(None, None)]


def test_a_machine_that_is_away_keeps_its_area(tmp_path):
    seen = play(tmp_path, FULL, [*RUN, (100, "state", "unavailable")], until=300, areas=AREAS, stands={"sensor.w_state": "bathroom"})
    assert seen[-1][1] == "offline" and places(seen) == [("bathroom", "Bathroom")]


def test_a_changed_area_comes_with_the_next_minute_and_is_written_once(tmp_path):
    quiet = watts(*CURVE[:3])
    moved = [(21 * 60 + 5, "stands", {"sensor.p": "kitchen"}), (23 * 60 + 5, "areas", {**AREAS, "kitchen": "Galley"})]
    seen = play(tmp_path, DISHWASHER, [*quiet, *moved], areas=AREAS, stands={"sensor.p": "bathroom"}, until=15 * 60)
    assert places(seen) == [("bathroom", "Bathroom"), ("kitchen", "Kitchen"), ("kitchen", "Galley")]
    assert [t for t, _, _ in seen if t > at(20 * 60)] == [at(22 * 60), at(24 * 60), at(35 * 60)]
    # Moving it is no restart: the quiet spell counts on.
    assert when(seen, "done") == at(35 * 60) and seen[-1][2]["finished"] == m(20)


@pytest.mark.parametrize("name", ["101", "1.10", "None"])
def test_an_area_named_like_a_number_is_written_once(tmp_path, name):
    seen = play(tmp_path, FULL, READY, areas={"bathroom": name}, stands={"sensor.w_state": "bathroom"}, until=600)
    assert {t for t, _, _ in seen} == {at(0)}


@pytest.mark.parametrize("appliance, events", [(FULL, RUN), (DISHWASHER, watts((0, 2)))])
def test_readings_are_named_and_never_watched(tmp_path, appliance, events):
    given = {"power": "sensor.meter", "energy": "sensor.e", "temperature": "sensor.t", "humidity": "sensor.h", "water": "sensor.l"}
    block, _ = block_of(render(tmp_path, [{**appliance, "readings": given}]), f"sensor.appliances_{appliance['id']}")
    (watched,) = [t["entity_id"] for t in block["triggers"] if t["trigger"] == "state"]
    assert not set(given.values()) & set(watched)
    plain = play(tmp_path, appliance, events, until=600)
    # A plug that proves the run is shown with the machine too, unless another meter is named.
    proof = {"power": appliance["power"]["entity"]} if "power" in appliance else {}
    assert all(a["readings"] == proof for _, _, a in plain)
    seen = play(tmp_path, {**appliance, "readings": given}, [*events, *[(70 + 7 * i, "reading", i) for i in range(20)]], until=600)
    assert [(t, s) for t, s, _ in seen] == [(t, s) for t, s, _ in plain]
    assert all(a["readings"] == given for _, _, a in seen)


# --- the refresh ------------------------------------------------------------------------------------

def test_refresh_only_while_running(tmp_path):
    asked = [{**FULL, "refresh": True, "states": {"running": ["it's on", "running"]}},
             {**WASHER, "id": "dryer", "state": "sensor.d_state", "phase": "sensor.d_phase", "refresh": True},
             {**WASHER, "id": "plain", "state": "sensor.x_state", "refresh": True}, {**WASHER, "id": "quiet"}, DISHWASHER]
    auto, = render(tmp_path / "a", asked)["automation"]
    assert auto["id"] == "appliances_refresh" and auto["alias"] == "Appliances refresh" and auto["mode"] == "single"
    assert auto["triggers"] == [{"trigger": "time_pattern", "minutes": "/5"},
                                {"trigger": "state", "entity_id": ["sensor.w_state", "sensor.d_state", "sensor.x_state"], "not_to": ["unavailable", "unknown"], "for": "00:00:30"}]
    calls = [step["then"][0] for step in auto["actions"]]
    assert [(c["action"], c["target"]["entity_id"], c["continue_on_error"]) for c in calls] == [
        ("homeassistant.update_entity", e, True) for e in ("sensor.w_end", "sensor.d_phase", "sensor.x_state")]
    condition, = auto["actions"][0]["if"]
    for word, wanted in (("running", True), ("it's on", True), ("idle", False), ("paused", False), ("end_of_cycle", False), ("unavailable", False)):
        assert native(evaluate(condition["value_template"], {"sensor.w_state": (word, {})})) is wanted
    # The automation itself starts only while one of them runs.
    condition, = auto["conditions"]
    for home, wanted in (({}, False), ({"sensor.w_state": "idle", "sensor.d_state": "end_of_cycle"}, False),
                         ({"sensor.w_state": "it's on"}, True), ({"sensor.w_state": "idle", "sensor.x_state": "running"}, True)):
        world = {e: (word, {}) for e, word in home.items()}
        assert native(evaluate(condition["value_template"], world)) is wanted
    assert "automation" not in render(tmp_path / "b", [WASHER, DISHWASHER])


def test_the_refresh_is_never_an_action_of_the_sensor(tmp_path):
    for block in render(tmp_path, [{**FULL, "refresh": True}, DISHWASHER])["template"]:
        assert "update_entity" not in json.dumps(block)


# ---- A speaker: simply on or off

SPEAKER = {"id": "sofa", "kind": "speaker", "player": "media_player.sofa"}


@pytest.mark.parametrize("change, text", [
    ({"player": None}, "needs player"),
    ({"player": "sensor.sofa"}, "player must be a media_player entity"),
    ({"state": "sensor.x"}, "a speaker has no state"),
    ({"power": {"entity": "sensor.p", "above": 3}}, "a speaker has no power"),
    ({"door": "binary_sensor.d"}, "a speaker has no door"),
    ({"ends": "sensor.e"}, "a speaker has no ends"),
    ({"kind": "washer", "state": "sensor.x"}, "a washer has no player"),
    ({"bass": "switch.x"}, "sofa.bass must be a number entity"),
    ({"treble": "sensor.x"}, "sofa.treble must be a number entity"),
    ({"loudness": "number.x"}, "sofa.loudness must be a switch entity"),
    ({"player": None, "kind": "washer", "state": "sensor.x", "bass": "number.x"}, "a washer has no bass"),
])
def test_a_speaker_is_checked(tmp_path, change, text):
    with pytest.raises(RenderError, match=re.escape(text)):
        render(tmp_path, [{**SPEAKER, **change}])


@pytest.mark.parametrize("label", ["{{ now() }}", "Bar {# x", 'Mum\'s "big" one'])
def test_a_speakers_label_is_text_and_no_template(tmp_path, label):
    block = render(tmp_path, [{**SPEAKER, "label": label}])["template"][0]
    world = {"media_player.sofa": ("off", {})}
    device = native(evaluate(block["variables"]["device"], world))
    assert native(evaluate(block["sensor"][0]["attributes"]["label"], world, device=device)) == label


def test_a_speaker_names_the_entities_of_its_sound(tmp_path):
    given = {"bass": "number.sofa_bass", "treble": "number.sofa_treble", "loudness": "switch.sofa_loudness"}
    said = lambda speaker: native(evaluate(render(tmp_path, [speaker])["template"][0]["sensor"][0]["attributes"]["controls"], {}))  # noqa: E731
    assert said({**SPEAKER, **given}) == given
    assert said({**SPEAKER, "bass": "number.sofa_bass"}) == {"bass": "number.sofa_bass"}
    assert said(SPEAKER) == {}


def test_a_speaker_stands_in_the_order_of_the_input(tmp_path):
    orders = {s["unique_id"]: s["attributes"]["order"] for s in sensors(render(tmp_path, [SPEAKER, WASHER]))}
    assert orders["appliances_sofa"] == 0
    assert [m["order"] for m in machines(SPEAKER, WASHER)] == [1]


@pytest.mark.parametrize("word, state, powered, contact", [
    ("playing", "playing", True, True), ("buffering", "playing", True, True), ("paused", "paused", True, True), ("idle", "ready", True, True),
    ("on", "ready", True, True), ("off", "off", False, True), ("unavailable", "offline", None, False), ("unknown", "offline", None, False)])
def test_a_speaker_says_what_its_player_does(tmp_path, word, state, powered, contact):
    block = render(tmp_path, [{**SPEAKER, "label": "Sofa", "readings": {"power": "sensor.p"}}])["template"][0]
    world = {"media_player.sofa": (word, {})}
    place = {"areas": {"living": "Living room"}, "stands": {"media_player.sofa": "living"}}
    device = native(evaluate(block["variables"]["device"], world, **place))
    sensor = block["sensor"][0]
    said = {k: native(evaluate(v, world, device=device, **place)) if isinstance(v, str) else v for k, v in sensor["attributes"].items()}
    assert native(evaluate(sensor["state"], world, device=device)) == state
    assert said == {**NO_POWERS, "component": "appliances", "id": "sofa", "kind": "speaker", "runs": False, "label": "Sofa", "order": 0, "player": "media_player.sofa",
                    "controls": {}, "readings": {"power": "sensor.p"}, "area": "living", "area_name": "Living room", "contact": contact, "powered": powered}
    # A song that changes is no news here.
    assert block["triggers"][2] == {"trigger": "state", "entity_id": "media_player.sofa", "to": None}


# ---- A TV (SPEC-110): on or off, and nothing about what it shows

TV = {"id": "tv", "kind": "tv", "player": "media_player.tv"}


@pytest.mark.parametrize("change, text", [
    ({"player": None}, "tv needs player, its media_player"),
    ({"player": "switch.tv"}, "player must be a media_player entity"),
    ({"climate": "climate.x"}, "a tv has no climate"),
    ({"bass": "number.x"}, "a tv has no bass"),
    ({"power": {"entity": "sensor.p", "above": 5}}, "a tv has no power"),
    ({"readings": {"compressor": "sensor.x"}}, "readings has no 'compressor'"),
])
def test_a_tv_is_checked(tmp_path, change, text):
    with pytest.raises(RenderError, match=re.escape(text)):
        render(tmp_path, [{**TV, **change}])


@pytest.mark.parametrize("word, state, powered, contact", [
    ("on", "on", True, True), ("playing", "on", True, True), ("paused", "on", True, True), ("idle", "on", True, True),
    ("off", "off", False, True), ("standby", "off", False, True), ("unavailable", "offline", None, False), ("unknown", "offline", None, False)])
def test_a_tv_says_whether_it_is_on_and_no_title(tmp_path, word, state, powered, contact):
    block = render(tmp_path, [{**TV, "readings": {"power": "sensor.p"}}])["template"][0]
    world = {"media_player.tv": (word, {"media_title": "A private film", "source": "Cinema"})}
    place = {"areas": {"living": "Living room"}, "stands": {"media_player.tv": "living"}}
    device = native(evaluate(block["variables"]["device"], world, **place))
    sensor = block["sensor"][0]
    said = {k: native(evaluate(v, world, device=device, **place)) if isinstance(v, str) else v for k, v in sensor["attributes"].items()}
    assert native(evaluate(sensor["state"], world, device=device)) == state
    assert said == {**NO_POWERS, "component": "appliances", "id": "tv", "kind": "tv", "runs": False, "label": None, "order": 0, "player": "media_player.tv",
                    "controls": {}, "readings": {"power": "sensor.p"}, "area": "living", "area_name": "Living room", "contact": contact, "powered": powered}


def test_a_speaker_in_standby_is_still_powered(tmp_path):
    block = render(tmp_path, [SPEAKER])["template"][0]
    device = native(evaluate(block["variables"]["device"], {"media_player.sofa": ("standby", {})}))
    assert (device["state"], device["powered"]) == ("ready", True)


# ---- An air conditioner (SPEC-106): on or off too, its state the mode of its climate entity

AIR = {"id": "ac", "kind": "air_conditioner", "climate": "climate.living"}


@pytest.mark.parametrize("change, text", [
    ({"climate": None}, "ac needs climate, its climate entity"),
    ({"climate": "sensor.x"}, "climate must be a climate entity"),
    ({"player": "media_player.x"}, "a air_conditioner has no player"),
    ({"state": "sensor.x"}, "a air_conditioner has no state"),
    ({"power": {"entity": "sensor.p", "above": 3}}, "a air_conditioner has no power"),
    ({"bass": "number.x"}, "a air_conditioner has no bass"),
    ({"kind": "speaker", "player": "media_player.x"}, "a speaker has no climate"),
    ({"kind": "washer", "state": "sensor.x"}, "a washer has no climate"),
    ({"readings": {"compressor": "number.x"}}, "readings.compressor must be a sensor entity"),
    ({"readings": {"pressure": "sensor.x"}}, "readings has no 'pressure'"),
])
def test_an_air_conditioner_is_checked(tmp_path, change, text):
    with pytest.raises(RenderError, match=re.escape(text)):
        render(tmp_path, [{**AIR, **change}])


def test_only_an_air_conditioner_has_a_compressor(tmp_path):
    with pytest.raises(RenderError, match="readings has no 'compressor'"):
        render(tmp_path, [{**WASHER, "readings": {"compressor": "sensor.x"}}])


def air(tmp_path, word, before=None):
    """(state, attributes) of its sensor, whose own last attributes were `before`."""
    block = render(tmp_path, [{**AIR, "readings": {"energy": "sensor.e", "compressor": "sensor.c"}}])["template"][0]
    world = {"climate.living": (word, {"temperature": 22}), "sensor.appliances_ac": ("offline", before or {})}
    place = {"areas": {"living": "Living room"}, "stands": {"climate.living": "living"}}
    device = native(evaluate(block["variables"]["device"], world, **place))
    sensor = block["sensor"][0]
    # A temperature that changes is no news here.
    assert block["triggers"][2] == {"trigger": "state", "entity_id": "climate.living", "to": None}
    return native(evaluate(sensor["state"], world, device=device)), {
        k: native(evaluate(v, world, device=device, **place)) if isinstance(v, str) else v for k, v in sensor["attributes"].items()}


@pytest.mark.parametrize("word", ["cool", "heat", "heat_cool", "auto", "dry", "fan_only"])
def test_an_air_conditioner_that_is_on_says_its_mode(tmp_path, word):
    state, said = air(tmp_path, word, {"last_mode": "heat"})
    assert state == word
    assert said == {**NO_POWERS, "component": "appliances", "id": "ac", "kind": "air_conditioner", "runs": False, "label": None, "order": 0, "climate": "climate.living",
                    "last_mode": word, "readings": {"energy": "sensor.e", "compressor": "sensor.c"}, "area": "living", "area_name": "Living room",
                    "contact": True, "powered": True}


@pytest.mark.parametrize("word, state, powered, contact", [
    ("off", "off", False, True), ("unavailable", "offline", None, False), ("unknown", "offline", None, False), ("boost", "offline", None, False)])
def test_an_air_conditioner_that_is_off_or_away_keeps_its_last_mode(tmp_path, word, state, powered, contact):
    for before, last in (({"climate": "climate.living", "last_mode": "cool"}, "cool"),
                         ({"climate": "climate.other", "last_mode": "heat"}, None),
                         ({"last_mode": "cool"}, None), ({}, None)):
        said = air(tmp_path, word, before)
        assert (said[0], said[1]["powered"], said[1]["contact"], said[1]["last_mode"]) == (state, powered, contact, last)


# ---- The home's list of devices (SPEC-112): what each is; an entry of the input adds how its state is known

def with_devices(tmp_path, devices, appliances=()):
    render_component(COMPONENT, {"appliances": list(appliances)}, tmp_path, ["en"], home={"rooms": [{"id": "kitchen", "name": "Kitchen"}], "devices": devices})
    return yaml.safe_load((tmp_path / "package.yaml").read_text())


METER = {"energy": "sensor.p_energy", "power": "sensor.p"}


def test_a_device_nothing_tells_the_work_of_has_a_sensor_that_says_so(tmp_path):
    pkg = with_devices(tmp_path, [{"id": "cooker", "kind": "cooker", "name": 'The "big" one\'s', "area": "kitchen"}, {"id": "robot", "kind": "vacuum", "meter": METER}])
    place = {"areas": {"kitchen": "Kitchen"}, "stands": {"sensor.p_energy": "kitchen"}}
    said = []
    for block in pkg["template"]:
        given = {k: native(evaluate(v, {}, **place)) for k, v in block["variables"].items()}
        sensor = block["sensor"][0]
        assert sensor["state"] == "no_data"
        said.append({k: native(evaluate(v, {}, **given, **place)) if isinstance(v, str) else v for k, v in sensor["attributes"].items()})
    rest = {"component": "appliances", "area": "kitchen", "area_name": "Kitchen", "contact": None, "powered": None}
    assert said == [{**rest, "id": "cooker", "kind": "cooker", "runs": True, "label": 'The "big" one\'s', "order": 0, "readings": {}, **NO_POWERS},
                    {**rest, "id": "robot", "kind": "vacuum", "runs": False, "label": None, "order": 1, "readings": METER, **NO_POWERS}]


def test_an_entry_with_the_same_id_adds_the_state_and_the_list_the_rest(tmp_path):
    entry = {"id": "dishwasher", "power": {"entity": "sensor.p", "above": 10}}
    split = with_devices(tmp_path / "a", [{"id": "dishwasher", "kind": "dishwasher", "name": "Mine", "area": "kitchen", "meter": {"voltage": "sensor.p_volt"}}], [entry])
    whole = render(tmp_path / "b", [{**entry, "kind": "dishwasher", "label": "Mine", "area": "kitchen", "readings": {"voltage": "sensor.p_volt"}}])
    assert split == whole


# --- the virtual meter (SPEC-115) --------------------------------------------------------------------------
SORTS = {"dishwasher": {"power": {"entity": "sensor.p", "above": 10}}, "tv": {"player": "media_player.tv"}, "air_conditioner": {"climate": "climate.living"}, "fridge": {"power": {"entity": "sensor.p", "above": 20}}, "cooker": None}
VIRTUAL = {r: f"sensor.energy_meter_device_one_{r}" for r in ("power", "energy")}


def readings_of(tmp_path, kind, world, meter=None, more=None):
    """What the sensor of a device of this kind names as its readings, and what its block waits for."""
    entry = [{"id": "one", **SORTS[kind], **(more or {})}] if SORTS[kind] else []
    (block,) = with_devices(tmp_path, [{"id": "one", "kind": kind, "meter": meter or {**METER, "voltage": "sensor.p_volt"}}], entry)["template"]
    given = {}
    for k, v in block["variables"].items():
        given[k] = native(evaluate(v, world, areas={}, stands={}, **given))
    return native(evaluate(block["sensor"][0]["attributes"]["readings"], world, areas={}, stands={}, **given)), str(block["triggers"])


@pytest.mark.parametrize("kind", SORTS)
def test_readings_name_the_virtual_meter_where_it_is(tmp_path, kind):
    there = {VIRTUAL["power"]: ("unavailable", {}), VIRTUAL["energy"]: ("0", {"unit_of_measurement": "kWh"})}
    assert readings_of(tmp_path, kind, there)[0] == {**VIRTUAL, "voltage": "sensor.p_volt"}
    assert readings_of(tmp_path, kind, {})[0] == {**METER, "voltage": "sensor.p_volt"}
    assert readings_of(tmp_path, kind, {VIRTUAL["power"]: ("5", {"unit_of_measurement": "W"})})[0] == {**METER, "power": VIRTUAL["power"], "voltage": "sensor.p_volt"}


def test_a_reading_of_the_components_own_inputs_stays(tmp_path):
    """The home's list does not have it, so energy-meter makes nothing of it."""
    there = {e: ("1", {}) for e in VIRTUAL.values()}
    assert readings_of(tmp_path, "tv", there, {"energy": "sensor.p_energy"}, {"readings": {"power": "sensor.own"}})[0] == {"energy": VIRTUAL["energy"], "power": "sensor.own"}


def test_what_has_a_virtual_meter_is_not_entered(tmp_path):
    with pytest.raises(RenderError, match="washer.virtual is not known"):
        render(tmp_path, [{**WASHER, "virtual": ["power"]}])
    with pytest.raises(RenderError, match="washer.colour is not known; use ") as error:
        render(tmp_path, [{**WASHER, "colour": "white"}])
    assert "virtual" not in str(error.value)


def test_the_state_still_follows_the_plug(tmp_path):
    _, waits = readings_of(tmp_path, "dishwasher", {})
    assert "'sensor.p'" in waits and "energy_meter_device" not in waits


def test_every_sort_of_device_says_what_it_is_behind(tmp_path):
    kinds = {"washer": {"state": "sensor.w_state"}, "kettle": None, "fridge": {"power": {"entity": "sensor.f"}}, "tv": {"player": "media_player.tv"}}
    for behind in ("strip", None):
        devices = [{"id": k, "kind": k, **({"behind": behind} if behind else {})} for k in kinds]
        pkg = with_devices(tmp_path, devices, [{"id": k, **v} for k, v in kinds.items() if v])
        assert {s["default_entity_id"].removeprefix("sensor.appliances_"): native(evaluate(s["attributes"]["behind"], {})) for s in sensors(pkg)} == dict.fromkeys(kinds, behind)


def test_what_a_device_is_behind_stands_in_the_homes_list_only(tmp_path):
    with pytest.raises(RenderError, match="washer.behind belongs in `devices` of the home inputs"):
        render(tmp_path, [{**WASHER, "behind": "strip"}])


def test_the_list_gives_the_order_and_the_other_entries_follow(tmp_path):
    pkg = with_devices(tmp_path, [{"id": "cooker", "kind": "cooker"}, {"id": "tv", "kind": "tv"}], [WASHER, {"id": "tv", "player": "media_player.tv"}])
    order = {}
    for block in pkg["template"]:
        a = block["sensor"][0]["attributes"]
        found = a["order"] if isinstance(a["order"], int) else re.search(r"'order': (\d+)", block["variables"]["machine"]).group(1)
        order[block["sensor"][0]["unique_id"]] = int(found)
    assert order == {"appliances_cooker": 0, "appliances_tv": 1, "appliances_washer": 2}


@pytest.mark.parametrize("devices, entry, text", [
    ([{"id": "washer", "kind": "dryer"}], WASHER, "washer.kind is 'washer' here and 'dryer' in the devices of the home inputs"),
    ([{"id": "washer", "kind": "washer", "name": "Mine"}], {**WASHER, "label": "Yours"}, "washer.label is 'Yours' here and 'Mine'"),
    ([{"id": "washer", "kind": "washer", "meter": METER}], {**WASHER, "readings": {"energy": "sensor.other"}}, "washer.readings.energy is sensor.other here and sensor.p_energy"),
    ([{"id": "washer", "kind": "washer"}, {"id": "washer", "kind": "washer"}], WASHER, "id washer is there twice"),
    ([{"id": "washer", "kind": "vacuum"}], {"id": "washer", "state": "sensor.w"}, "washer.kind must be washer"),
    ([{"id": "washer", "kind": "washer"}], {"id": "washer"}, "washer needs state or power"),
    ([{"id": "c", "kind": "cooker"}], {"id": "c", "state": "sensor.c"}, "a cooker has no state; use power"),
])
def test_what_the_list_and_the_input_say_together_is_checked(tmp_path, devices, entry, text):
    with pytest.raises(RenderError, match=re.escape(text)):
        with_devices(tmp_path, devices, [entry])


def test_whether_a_kind_works_in_runs_is_told(tmp_path):
    blocks = render(tmp_path, [WASHER, {"id": "cooker", "kind": "cooker", "power": {"entity": "sensor.p", "above": 10}}, TV])["template"]
    assert [b["sensor"][0]["attributes"]["runs"] for b in blocks] == [True, True, False]


# --- what cooks, and the fridge ---------------------------------------------------------------------------

def by_power(kind, **power):
    return {"id": kind, "kind": kind, "power": {"entity": "sensor.p", "above": 10, **power}}


@pytest.mark.parametrize("kind, quiet", [("cooker", 5), ("oven", 10), ("hob", 2), ("kettle", 0.5), ("coffee_machine", 0.5)])
def test_what_cooks_is_known_by_its_power_alone(tmp_path, kind, quiet):
    (plain,) = machines(by_power(kind))
    assert plain["power"]["end_after"] == quiet
    (given,) = machines(by_power(kind, end_after=7))
    assert given["power"]["end_after"] == 7
    with pytest.raises(RenderError, match=f"a {kind} has no state; use power"):
        render(tmp_path, [{"id": kind, "kind": kind, "state": "sensor.w_state"}])


@pytest.mark.parametrize("kind, news", [("oven", 30), ("kettle", 10)])
def test_what_cooks_is_done_only_for_a_while(tmp_path, kind, news):
    seen = play(tmp_path, by_power(kind), watts((0, 0), (5, 2000), (15, 0)), until=2 * 3600)
    assert states_of(seen) == {"oven": ["off", "ready", "running", "done", "off"], "kettle": ["ready", "running", "done", "ready"]}[kind]
    waits = {"oven": 10, "kettle": 0.5}[kind]
    done = when(seen, "done")
    assert at((15 + waits) * 60) <= done <= at((16 + waits) * 60)
    assert seen[-1][0] - done >= timedelta(minutes=news - 1)
    # A longer wait for the end leaves `done` its time.
    assert "done" in states_of(play(tmp_path, by_power(kind, end_after=news + 5), watts((0, 0), (5, 2000), (15, 0)), until=3 * 3600))


def test_a_hob_that_is_off_is_never_done(tmp_path):
    # A low step switches the zone on and off within the two minutes: still one use.
    seen = play(tmp_path, by_power("hob"), watts((0, 0), (5, 1500), (10, 0), (11, 1500), (15, 0)), until=3600)
    assert states_of(seen) == ["off", "ready", "running", "ready", "off"]
    assert when(seen, "running") <= at(6 * 60) and at(17 * 60) <= seen[-1][0] <= at(18 * 60)


def test_a_coffee_machine_that_keeps_warm_is_on_and_does_not_run(tmp_path):
    # Heats up for two minutes, keeps itself warm by a pulse of 15 or 21 seconds a minute, brews for a minute, and is switched off.
    pulses = [p for m in (*range(5, 20), *range(23, 30)) for p in ((m, 500), (m + (.25 if m % 2 else .35), 15))]
    seen = play(tmp_path, by_power("coffee_machine", above=30), watts((0, 0), (1, 15), (2, 1700), (4, 15), *pulses, (20.5, 900), (21.5, 15), (31, 0)), until=3600)
    assert states_of(seen) == ["off", "ready", "running", "ready", "running", "ready", "off"]
    assert [a["powered"] for _, state, a in seen if state == "ready"] and all(a["powered"] for _, state, a in seen if state == "ready")
    assert [a["last_run"]["since"] for _, _, a in seen if a["last_run"]][-1] == iso(20.5 * 60)


def test_an_oven_turned_on_for_a_moment_has_not_baked(tmp_path):
    # It works within seconds, and stops saying so a minute after; nothing is done.
    heat = [(0, "power", 1), (300, "power", 1170), (310, "power", 1160), (351, "power", 1)]
    seen = play(tmp_path, by_power("oven", above=100), heat, until=3600)
    assert states_of(seen) == ["off", "ready", "running", "off"]
    assert when(seen, "running") == at(310) and seen[-1][0] <= at(8 * 60)
    assert seen[-1][2]["last_run"] is None and seen[-1][2]["finished"] is None
    # At its temperature it draws nothing for minutes: one use.
    seen = play(tmp_path, by_power("oven", above=100), watts((0, 1), (5, 2400), (15, 30), (21, 2400), (23, 30), (30, 2400), (31, 1)), until=3600)
    assert states_of(seen) == ["off", "ready", "running", "done", "off"]
    assert seen[-1][2]["last_run"] == {"since": m(5), "finished": m(31)}


def test_a_pause_as_long_as_the_work_before_it_ends_a_short_use(tmp_path):
    seen = play(tmp_path, by_power("oven", above=100), watts((0, 1), (5, 2400), (9, 1), (12, 2400), (13, 1)), until=3600)
    assert states_of(seen) == ["off", "ready", "running", "done", "off"]  # a pause of 3 minutes after 4 of work goes on
    assert when(seen, "done") == at(21 * 60)  # 8 minutes from the first heating to the last


@pytest.mark.parametrize("watt, seconds", [(2000, 10), (1000, 15), (500, 26)])
def test_the_larger_the_jump_the_sooner_it_is_work(tmp_path, watt, seconds):
    # The template triggers look again after 5, 10, 15, 20 and 27 seconds: a steady draw sends no reading.
    looks = [(60 + s, "look", None) for s in (5, 10, 15, 20, 27)]
    seen = play(tmp_path, by_power("coffee_machine", above=30), [(0, "power", 15), (60, "power", watt), *looks], until=0)
    assert when(seen, "running") == at(60 + (27 if seconds == 26 else seconds))
    assert seen[-1][2]["since"] == iso(60) and seen[-1][2]["memory"]["spell"] is None


def test_what_a_spell_brought_is_added_over_its_readings_and_forgotten_with_it(tmp_path):
    machine = by_power("coffee_machine", above=30)
    # 338 W for 5 s, then 1934 W: 3.5 Wh after 10.6 s, though no single reading says so.
    seen = play(tmp_path, machine, [(0, "power", 15), (60, "power", 338), (65, "power", 1934), (70, "look", None), (75, "look", None)])
    assert when(seen, "running") == at(75)
    # Two pulses of 2.8 Wh with a rest between them are two pulses.
    seen = play(tmp_path, machine, [(0, "power", 15), (60, "power", 1000), (70, "power", 15), (75, "power", 1000), (85, "power", 15)], until=300)
    assert "running" not in states_of(seen)


def test_a_signal_at_the_machine_begins_the_run_at_once(tmp_path):
    machine = by_power("coffee_machine", above=30, signal="binary_sensor.brews")
    # Before the reading comes, which follows 3 s later; the end is told by the power, half a minute after the last of both.
    seen = play(tmp_path, machine, [(0, "power", 15), (1, "signal", "off"), (62, "signal", "on"), (65, "power", 500), (100, "power", 15), (102, "signal", "off")], until=300)
    assert states_of(seen) == ["ready", "running", "ready"]
    assert when(seen, "running") == at(62) and seen[1][2]["since"] == iso(62)
    # Without a word of it, or while it is away, the power alone decides as before.
    for word in ("off", "unavailable", "unknown"):
        looks = [(60 + s, "look", None) for s in (5, 10, 15)]
        seen = play(tmp_path, machine, [(0, "power", 15), (1, "signal", word), (60, "power", 1000), *looks])
        assert when(seen, "running") == at(75)
    # One that never goes off again holds no run open, and begins none anew.
    seen = play(tmp_path, machine, [(0, "power", 15), (1, "signal", "off"), (60, "signal", "on"), (65, "power", 900), (100, "power", 0)], until=3600)
    assert states_of(seen) == ["ready", "running", "ready", "off"]
    assert when(seen, "off") <= at(60 + 4 * 60)
    # It says nothing about a machine whose meter is away.
    seen = play(tmp_path, machine, [(0, "signal", "off"), (0, "power", "unavailable"), (10, "signal", "on")])
    assert "running" not in states_of(seen)
    assert "binary_sensor.brews" in [e for t in block_of(render(tmp_path, [machine]), "sensor.appliances_coffee_machine")[0]["triggers"] if t["trigger"] == "state" for e in t["entity_id"]]
    with pytest.raises(RenderError, match="power.signal must be an entity id"):
        render(tmp_path, [by_power("coffee_machine", signal="pump")])


def test_the_energy_of_the_start_can_be_set(tmp_path):
    assert machines(by_power("coffee_machine"))[0]["power"]["start_energy"] == 3.5
    assert machines(by_power("oven"))[0]["power"]["start_energy"] == 3
    assert "start_energy" not in machines(by_power("hob"))[0]["power"]
    assert "start_energy" not in machines(by_power("oven", start_after=1))[0]["power"]
    assert machines(by_power("hob", start_energy=1))[0]["power"]["start_energy"] == 1
    with pytest.raises(RenderError, match="start_energy must be more than 0"):
        machines(by_power("coffee_machine", start_energy=0))
    with pytest.raises(RenderError, match="start_energy must be a number"):
        machines(by_power("oven", start_energy="3"))


def test_a_coffee_machine_is_looked_at_in_between_and_at_its_end(tmp_path):
    triggers = [t for t in block_of(render(tmp_path, [by_power("coffee_machine", above=30)]), "sensor.appliances_coffee_machine")[0]["triggers"] if t["trigger"] == "template"]
    assert [t["for"]["seconds"] for t in triggers] == [27, 5, 10, 15, 20, 31]
    for value, high, low in ((900, True, False), (15, False, True), ("unavailable", False, False)):
        world = {"sensor.p": (str(value), {"unit_of_measurement": "W"})}
        assert [evaluate(t["value_template"], world, now=at(0)) == "True" for t in triggers] == [high] * 5 + [low], value


@pytest.mark.parametrize("own", [{}, {"start_after": 1}, {"start_after": 0}])
def test_a_short_wait_for_the_end_is_not_left_to_the_minute(tmp_path, own):
    machine = by_power("coffee_machine", above=30, signal="binary_sensor.brews", **own)
    last = [t for t in block_of(render(tmp_path, [machine]), "sensor.appliances_coffee_machine")[0]["triggers"] if t["trigger"] == "template"][-1]
    assert last["for"]["seconds"] == 31
    for word, rests in (("on", False), ("off", True), ("unavailable", True)):
        world = {"sensor.p": ("15", {"unit_of_measurement": "W"}), "binary_sensor.brews": (word, {})}
        assert (evaluate(last["value_template"], world, now=at(0)) == "True") is rests


def test_an_own_wait_for_the_end_holds_after_a_short_use_too(tmp_path):
    # An oven at a low temperature: 90 seconds of heating, pauses of three minutes.
    pulses = [p for m in (5, 9.5, 14) for p in ((m, 2400), (m + 1.5, 1))]
    seen = play(tmp_path, by_power("oven", above=100, end_after=15), watts((0, 1), *pulses), until=3600)
    assert states_of(seen).count("running") == 1 and "done" in states_of(seen)


def test_a_cooker_that_is_only_switched_on_says_so(tmp_path):
    seen = play(tmp_path, by_power("cooker", above=15), watts((0, 0), (5, 9), (20, 0)), until=600)
    assert [(state, a["powered"]) for _, state, a in seen] == [("off", False), ("ready", True), ("off", False)]


def test_a_limit_under_the_starting_value_leaves_it_out(tmp_path):
    (one,) = machines(by_power("cooker", above=2))
    assert "on_above" not in one["power"]


FRIDGE = {"id": "fridge", "kind": "fridge", "power": {"entity": "sensor.p", "above": 20}}


def fridge_says(tmp_path, fridge, world):
    block = render(tmp_path, [fridge])["template"][0]
    device = native(evaluate(block["variables"]["device"], world, areas={}, stands={}))
    sensor = block["sensor"][0]
    said = {k: native(evaluate(v, world, device=device, areas={}, stands={})) if isinstance(v, str) else v for k, v in sensor["attributes"].items()}
    return native(evaluate(sensor["state"], world, device=device)), said


@pytest.mark.parametrize("word, unit, state, contact", [
    ("85", "W", "cooling", True), ("20", "W", "idle", True), ("0.09", "kW", "cooling", True),
    ("unavailable", "W", "offline", False), ("unknown", "W", "offline", False), ("85", "kWh", "offline", False)])
def test_a_fridge_says_whether_its_compressor_works(tmp_path, word, unit, state, contact):
    said_state, said = fridge_says(tmp_path, FRIDGE, {"sensor.p": (word, {"unit_of_measurement": unit})})
    assert (said_state, said["contact"], said["runs"], said["kind"], said["powered"]) == (state, contact, False, "fridge", None)
    assert said["readings"] == {"power": "sensor.p"}


def test_a_fridge_keeps_its_state_through_a_short_loss(tmp_path):
    away = {"sensor.p": ("unavailable", {}, at(0), at(0)), "sensor.appliances_fridge": ("cooling", {}, at(0), at(0))}
    template = render(tmp_path, [FRIDGE])["template"][0]["variables"]["device"]
    says = [native(evaluate(template, away, now=at(s), areas={}, stands={})) for s in (60, 180)]
    assert [(d["state"], d["contact"]) for d in says] == [("cooling", False), ("offline", False)]


@pytest.mark.parametrize("word, door", [("on", "open"), ("off", "closed"), ("unavailable", None)])
def test_a_fridge_known_by_its_door_alone(tmp_path, word, door):
    state, said = fridge_says(tmp_path, {"id": "fridge", "kind": "fridge", "door": "binary_sensor.f"}, {"binary_sensor.f": (word, {})})
    assert (state, said["door"], said["door_entity"], said["contact"]) == ("no_data", door, "binary_sensor.f", None)


@pytest.mark.parametrize("change, text", [
    ({"state": "sensor.x"}, "a fridge has no state"), ({"power": None}, "needs power or door"),
    ({"power": {"above": 20}}, "power needs entity"), ({"power": {"entity": "sensor.p", "above": 20, "end_after": 5}}, "end_after")])
def test_a_fridge_is_checked(tmp_path, change, text):
    with pytest.raises(RenderError, match=re.escape(text)):
        render(tmp_path, [{**FRIDGE, **change}])


@pytest.mark.parametrize("kind", ["floor_heating", "water_heater"])
def test_what_a_thermostat_switches_heats_or_rests(tmp_path, kind):
    entry = {"id": "h", "kind": kind, "power": {"entity": "sensor.p"}}
    for word, state, contact in [("1350", "heating", True), ("1.3", "idle", True), ("unavailable", "offline", False)]:
        said_state, said = fridge_says(tmp_path, entry, {"sensor.p": (word, {"unit_of_measurement": "W"})})
        assert (said_state, said["contact"], said["runs"], said["kind"]) == (state, contact, False, kind)
    away = {"sensor.p": ("unavailable", {}, at(0), at(0)), "sensor.appliances_h": ("heating", {}, at(0), at(0))}
    template = render(tmp_path, [entry])["template"][0]["variables"]["device"]
    says = [native(evaluate(template, away, now=at(s), areas={}, stands={}))["state"] for s in (60, 180)]
    assert says == ["heating", "offline"]


def test_a_floor_heating_knows_its_thermostat(tmp_path):
    entry = {"id": "h", "kind": "floor_heating", "power": {"entity": "sensor.p"}, "climate": "climate.floor"}
    for mode, watts, state in [("heat_cool", "1350", "heating"), ("heat_cool", "1", "idle"), ("off", "1", "off"), ("off", "1350", "heating"), ("unavailable", "1", "idle")]:
        said_state, said = fridge_says(tmp_path, entry, {"sensor.p": (watts, {"unit_of_measurement": "W"}), "climate.floor": (mode, {})})
        assert (said_state, said["climate"]) == (state, "climate.floor"), (mode, watts)
    assert "climate.floor" in render(tmp_path, [entry])["template"][0]["triggers"][2]["entity_id"]
    for change, text in [({"climate": "sensor.x"}, "climate must be a climate entity"), ({"kind": "water_heater"}, "a water_heater has no climate")]:
        with pytest.raises(RenderError, match=re.escape(text)):
            render(tmp_path, [{**entry, **change}])


@pytest.mark.parametrize("change, text", [
    ({"state": "sensor.x"}, "a water_heater has no state"), ({"door": "binary_sensor.d"}, "a water_heater has no door"),
    ({"power": None}, "needs power"), ({"power": {"entity": "sensor.p", "end_after": 5}}, "end_after")])
def test_what_a_thermostat_switches_is_checked(tmp_path, change, text):
    with pytest.raises(RenderError, match=re.escape(text)):
        render(tmp_path, [{"id": "h", "kind": "water_heater", "power": {"entity": "sensor.p"}, **change}])


@pytest.mark.parametrize("watts, unit, state", [
    ("900", "W", "discharging"), ("-900", "W", "charging"), ("-0.9", "kW", "charging"), ("49", "W", "idle"), ("-49", "W", "idle"), ("0", "W", "idle"), ("unavailable", "W", "offline")])
def test_a_battery_charges_gives_or_rests(tmp_path, watts, unit, state):
    said_state, said = fridge_says(tmp_path, {"id": "b", "kind": "battery", "power": {"entity": "sensor.p"}}, {"sensor.p": (watts, {"unit_of_measurement": unit})})
    assert (said_state, said["kind"], said["runs"], said["contact"]) == (state, "battery", False, state != "offline")
    # A power with a sign is no reading of what it uses: it has a name of its own.
    assert said["readings"] == {"flow": "sensor.p"}


def test_a_battery_shows_what_its_meter_counts(tmp_path):
    pkg = with_devices(tmp_path, [{"id": "b", "kind": "battery", "name": "Store", "meter": {"power": "sensor.in", "energy": "sensor.kwh"}}], [{"id": "b", "power": {"entity": "sensor.p", "above": 100}}])
    text = pkg["template"][0]["sensor"][0]["attributes"]["readings"]
    assert "sensor.energy_meter_device_b_power" in text and "'flow': 'sensor.p'" in text


def test_a_battery_may_name_its_level_and_no_other_kind_may(tmp_path):
    entry = {"id": "b", "kind": "battery", "power": {"entity": "sensor.p"}, "readings": {"level": "sensor.soc"}}
    _, said = fridge_says(tmp_path, entry, {"sensor.p": ("0", {"unit_of_measurement": "W"})})
    assert said["readings"] == {"flow": "sensor.p", "level": "sensor.soc"}
    with pytest.raises(RenderError, match="level"):
        render(tmp_path, [{**entry, "kind": "water_heater"}])


def test_a_battery_keeps_its_state_over_a_short_silence(tmp_path):
    away = {"sensor.p": ("unavailable", {}, at(0), at(0)), "sensor.appliances_b": ("discharging", {}, at(0), at(0))}
    template = render(tmp_path, [{"id": "b", "kind": "battery", "power": {"entity": "sensor.p"}}])["template"][0]["variables"]["device"]
    assert [native(evaluate(template, away, now=at(s), areas={}, stands={}))["state"] for s in (60, 180)] == ["discharging", "offline"]


# --- what a device draws ----------------------------------------------------------------------------------

def powers(tmp_path, entry, **listed):
    """The three attributes of the one sensor, and the limit its rules use."""
    pkg = with_devices(tmp_path, [{"id": entry["id"], "kind": entry.pop("kind"), **listed}], [entry] if len(entry) > 1 else [])
    a = pkg["template"][0]["sensor"][0]["attributes"]
    return [native(evaluate(a[k], {})) for k in ("power_min", "power_max", "power_above")]


@pytest.mark.parametrize("listed, power, expected", [
    ({"rated": {"min": 60, "max": 2200, "source": "plate"}}, {}, [60, 2200, 30]),     # half of its least power
    ({"rated": {"min": 60, "max": 2200}}, {"above": 12}, [60, 2200, 12]),             # its own curve wins
    ({"rated": {"max": 2200}}, {}, [None, 2200, 100]),                                # a start by the kind
    ({}, {}, [None, None, 100]),
])
def test_the_power_of_a_device_and_the_limit_made_of_it(tmp_path, listed, power, expected):
    entry = {"id": "oven", "kind": "oven", "power": {"entity": "sensor.p", **power}}
    assert powers(tmp_path, entry, **listed) == expected


def test_every_kind_known_by_power_has_a_limit_to_start_with(tmp_path):
    for kind in ("washer", "dryer", "washer_dryer", "dishwasher", "cooker", "oven", "hob", "kettle", "coffee_machine", "fridge", "floor_heating", "water_heater"):
        (tmp_path / kind).mkdir()
        assert powers(tmp_path / kind, {"id": "d", "kind": kind, "power": {"entity": "sensor.p"}})[2] > 0, kind


def test_a_device_without_a_state_tells_its_power_too(tmp_path):
    assert powers(tmp_path, {"id": "cooker", "kind": "cooker"}, rated={"max": 1500}) == [None, 1500, None]


def test_the_limit_made_of_the_least_power_decides(tmp_path):
    oven = {"id": "oven", "kind": "oven", "rated": {"min": 60}, "power": {"entity": "sensor.p"}}
    assert states_of(play(tmp_path, oven, watts((0, 28), (5, 40)), until=900)) == ["ready", "running"]


def test_two_different_powers_are_refused(tmp_path):
    with pytest.raises(RenderError, match="oven.rated is"):
        with_devices(tmp_path, [{"id": "oven", "kind": "oven", "rated": {"max": 1}}], [{"id": "oven", "rated": {"max": 2}, "power": {"entity": "sensor.p"}}])
    with pytest.raises(RenderError, match="rated.min must not be more than max"):  # also before its meter comes
        with_devices(tmp_path, [{"id": "oven", "kind": "oven", "rated": {"min": 100, "max": 50}}], [])


def test_usual_numbers_are_marked_as_such(tmp_path):
    def said(**rated):
        pkg = with_devices(tmp_path, [{"id": "oven", "kind": "oven", "rated": rated}], [])
        return native(evaluate(pkg["template"][0]["sensor"][0]["attributes"]["power_typical"], {}))
    assert said(max=2200) is False
    assert said(max=2200, typical=True) is True
    with pytest.raises(RenderError, match="typical must be true or false"):
        render(tmp_path, [{"id": "oven", "kind": "oven", "power": {"entity": "sensor.p"}, "rated": {"max": 2200, "typical": "yes"}}])


@pytest.mark.parametrize("known", [False, True])
def test_a_coffee_machine_says_which_type_it_is(tmp_path, known):
    def said(**more):
        power = [{"id": "coffee", "power": {"entity": "sensor.p"}}] if known else []
        pkg = with_devices(tmp_path, [{"id": "coffee", "kind": "coffee_machine", **more}], power)
        return native(evaluate(pkg["template"][0]["sensor"][0]["attributes"]["type"], {}))
    assert said() is None
    assert said(type="portafilter") == "portafilter"
    assert said(type="portafilter_grinder") == "portafilter_grinder"
    with pytest.raises(RenderError, match="only a coffee_machine has a type"):
        with_devices(tmp_path, [{"id": "coffee", "kind": "kettle", "type": "automatic"}], [])


def test_a_type_that_does_not_exist_is_refused(tmp_path):
    with pytest.raises(RenderError, match="type must be automatic or portafilter or portafilter_grinder"):
        render(tmp_path, [{"id": "coffee", "kind": "coffee_machine", "type": "drip", "power": {"entity": "sensor.p"}}])


# ---- A 3D printer (SPEC-121)

PRINTER = {"id": "printer", "kind": "printer_3d", "state": "sensor.w_state"}


@pytest.mark.parametrize("change, text", [
    ({"state": None}, "needs state"),
    ({"state": None, "power": {"entity": "sensor.p"}}, "a printer_3d has no power"),
    ({"starts": "sensor.x"}, "a printer_3d has no starts"),
    ({"phase": "sensor.x"}, "a printer_3d has no phase"),
    ({"program": "select.x"}, "a printer_3d has no program"),
    ({"buttons": {"start": "button.x"}}, "buttons.start is not known"),
    ({"print": ["sensor.x"]}, "print must be a mapping"),
    ({"print": {"nozzle": "sensor.x"}}, "print.nozzle is not known; use progress, remaining, layer, layers, stage, task, error"),
    ({"print": {"progress": "42"}}, "print.progress must be an entity id"),
    ({"states": {"delayed": ["x"]}}, "states has no 'delayed'"),
])
def test_a_printer_refuses(tmp_path, change, text):
    with pytest.raises(RenderError, match=re.escape(text)):
        render(tmp_path, [drop_none({**PRINTER, **change})])


def test_only_a_printer_prints(tmp_path):
    with pytest.raises(RenderError, match="a washer has no print"):
        render(tmp_path, [{**WASHER, "print": {"progress": "sensor.x"}}])


def printed(*words, until=0, **more):
    """A printer's words, a minute and a half apart."""
    return [(1, "boot", None), *[(0 if i == 0 else 90 * i, "state", w) for i, w in enumerate(words)]]


def test_a_print(tmp_path):
    seen = play(tmp_path, PRINTER, printed("idle", "prepare", "running", "pause", "running", "finish"))
    assert states_of(seen) == ["ready", "running", "paused", "running", "done"]
    assert attribute(seen, "phase") == [None, "prepare", "print", None, "print", None]  # a pause is no phase
    assert after(seen, 90)[1]["phase"] == "prepare"
    assert after(seen, 300)[1]["since"] == at(90).isoformat()
    assert seen[-1][2]["last_run"] == {"since": at(90).isoformat(), "finished": at(450).isoformat()}


def test_the_print_names_its_entities(tmp_path):
    seen = play(tmp_path, {**PRINTER, "print": {"progress": "sensor.pct", "task": "sensor.task"}}, printed("idle"))
    assert seen[-1][2]["print"] == {"entity": "sensor.w_state", "progress": "sensor.pct", "task": "sensor.task"}


def test_only_a_printer_has_the_attribute(tmp_path):
    assert "print" not in block_of(render(tmp_path, [WASHER]))[1]["attributes"]


def test_after_a_failed_print_the_next_is_a_new_one(tmp_path):
    seen = play(tmp_path, PRINTER, printed("idle", "running", "failed", "running"))
    assert states_of(seen) == ["ready", "running", "error", "running"]
    assert seen[-1][2]["since"] == at(270).isoformat()


@pytest.mark.parametrize("word", ["offline", "unavailable", "unknown"])
def test_a_print_goes_on_over_a_lost_network(tmp_path, word):
    seen = play(tmp_path, PRINTER, printed("idle", "running", word, word, word, "running"))
    assert states_of(seen) == ["ready", "running", "offline", "running"]
    assert seen[-1][2]["since"] == at(90).isoformat()


def test_a_restarted_printer_ends_nothing(tmp_path):
    log = []
    assert states_of(play(tmp_path, PRINTER, printed("offline", "init", "finish"), log=log)) == ["offline", "ready"]
    assert log == []


def test_a_cancelled_print_is_no_error(tmp_path):
    a = {**PRINTER, "print": {"error": "binary_sensor.err"}}
    events = printed("idle", "running", "failed")
    events += [(183, "error", "on"), (400, "error", "off")]
    seen = play(tmp_path, a, events, until=300)
    assert states_of(seen) == ["ready", "running", "error", "ready"]
    assert when(seen, "ready") == at(1) and seen[-1][1] == "ready"


def test_a_failed_print_asks_for_twelve_hours(tmp_path):
    seen = play(tmp_path, PRINTER, printed("idle", "running", "failed"), until=13 * 3600)
    assert states_of(seen) == ["ready", "running", "error", "ready"]
    assert timedelta(hours=12) <= seen[-1][0] - at(180) <= timedelta(hours=12, minutes=1)
    away = [*printed("idle", "running", "failed"), (4000, "state", "unavailable"), (9000, "state", "failed")]
    seen = play(tmp_path, PRINTER, away, until=13 * 3600)
    assert states_of(seen) == ["ready", "running", "error", "offline", "error", "ready"]
    assert seen[-1][0] - at(180) <= timedelta(hours=12, minutes=1), "counted from the failure"


@pytest.mark.parametrize("before, after_it", [("off", "on"), ("on", "off")])
def test_the_door_ends_a_failed_print(tmp_path, before, after_it):
    a = {**PRINTER, "door": "binary_sensor.w_door"}
    seen = play(tmp_path, a, [*printed("idle", "running", "failed"), (2, "door", before), (600, "door", after_it)], until=300)
    assert states_of(seen) == ["ready", "running", "error", "ready"]
    assert when(seen, "running") == at(90) and at(600) in [m for m, s, _ in seen if s == "ready"]


@pytest.mark.parametrize("words", [("failed",), ("unavailable", "failed")])
def test_an_old_failure_is_no_news_on_the_first_day(tmp_path, words):
    assert "error" not in states_of(play(tmp_path, PRINTER, printed(*words), until=300))


def test_a_print_that_ends_with_an_open_door_is_done(tmp_path):
    a = {**PRINTER, "door": "binary_sensor.w_door"}
    events = [*printed("idle", "running"), (2, "door", "off"), (200, "door", "on"), (900, "state", "finish")]
    seen = play(tmp_path, a, events, until=3 * 3600)
    assert states_of(seen) == ["ready", "running", "done", "ready"]
    assert timedelta(hours=2) <= seen[-1][0] - at(900) <= timedelta(hours=2, minutes=1)
    seen = play(tmp_path, a, [*events, (1500, "door", "off")], until=60)
    assert states_of(seen) == ["ready", "running", "done", "ready"], "somebody closed it"
    seen = play(tmp_path, a, [*printed("idle", "running"), (2, "door", "off"), (900, "state", "finish"), (1500, "door", "on")], until=60)
    assert states_of(seen) == ["ready", "running", "done", "ready"], "somebody opened it"


def test_another_error_stays_one(tmp_path):
    a = {**PRINTER, "print": {"error": "binary_sensor.err"}}
    seen = play(tmp_path, a, [*printed("idle", "running", "failed"), (183, "error", "jam")], until=300)
    assert states_of(seen)[-1] == "error"
