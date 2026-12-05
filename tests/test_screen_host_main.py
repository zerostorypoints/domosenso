"""SPEC-064: screen-host's agent (components/screen-host/host/screen_agent), switching, correcting and taps."""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "screen-host" / "host"))
from screen_agent.agent import Agent
from screen_agent.ha import Config
from screen_agent.state import load_state


def make_agent(tmp_path, power_ok=True, clock=None, screen=None):
    """screen: the output's real state, {"DP-2": True|False}, changed by set_power when it succeeds."""
    cfg = Config(ha_url="http://ha", webhook_id="hook", state_file=tmp_path / "state")
    posts, switches = [], []
    real = screen if screen is not None else {"DP-2": True}
    results = power_ok if isinstance(power_ok, list) else None

    def set_power(output, on):
        switches.append((output, on))
        ok = results.pop(0) if results else (power_ok if results is None else True)
        if ok and output in real:
            real[output] = on
        return ok

    t = clock or [100.0]
    agent = Agent(cfg, set_power=set_power, outputs=lambda: dict(real),
                  post=lambda payload: posts.append(payload), now=lambda: t[0])
    return agent, posts, switches


def test_apply_off_switches_saves_and_reports(tmp_path):
    asyncio.run(_test_apply_off_switches_saves_and_reports(tmp_path))


async def _test_apply_off_switches_saves_and_reports(tmp_path):
    agent, posts, switches = make_agent(tmp_path)
    await agent.apply("off")
    assert switches == [("DP-2", False)]
    assert load_state(tmp_path / "state") == "off"
    assert posts[-1] == {"screen": "off", "output": "DP-2", "agent": "0.1.0"}


def test_failed_switch_reports_unknown_and_keeps_saved_state(tmp_path):
    asyncio.run(_test_failed_switch_reports_unknown_and_keeps_saved_state(tmp_path))


async def _test_failed_switch_reports_unknown_and_keeps_saved_state(tmp_path):
    agent, posts, _ = make_agent(tmp_path, power_ok=False)
    await agent.apply("off")
    assert load_state(tmp_path / "state") == "on"
    assert posts[-1]["screen"] == "unknown"


def test_start_applies_saved_state(tmp_path):
    asyncio.run(_test_start_applies_saved_state(tmp_path))


async def _test_start_applies_saved_state(tmp_path):
    (tmp_path / "state").write_text("off\n")
    agent, _, switches = make_agent(tmp_path)
    await agent.apply_saved()
    assert switches == [("DP-2", False)]


def test_tap_reported_only_while_off_and_limited(tmp_path):
    asyncio.run(_test_tap_reported_only_while_off_and_limited(tmp_path))


async def _test_tap_reported_only_while_off_and_limited(tmp_path):
    clock = [100.0]
    agent, posts, _ = make_agent(tmp_path, clock=clock)
    await agent.apply("on")
    agent.on_tap()
    assert {"event": "tap"} not in posts
    await agent.apply("off")
    agent.on_tap()
    clock[0] = 101.0
    agent.on_tap()
    assert posts.count({"event": "tap"}) == 1


def test_heartbeat_retries_a_failed_switch(tmp_path):
    asyncio.run(_test_heartbeat_retries_a_failed_switch(tmp_path))


async def _test_heartbeat_retries_a_failed_switch(tmp_path):
    agent, posts, switches = make_agent(tmp_path, power_ok=[False, True])
    await agent.apply("off")
    assert posts[-1]["screen"] == "unknown"
    await agent.tick()
    assert switches[-1] == ("DP-2", False)
    assert posts[-1]["screen"] == "off"


def test_heartbeat_corrects_a_screen_that_came_back_on(tmp_path):
    asyncio.run(_test_heartbeat_corrects_a_screen_that_came_back_on(tmp_path))


async def _test_heartbeat_corrects_a_screen_that_came_back_on(tmp_path):
    real = {"DP-2": True}
    agent, posts, switches = make_agent(tmp_path, screen=real)
    await agent.apply("off")
    real["DP-2"] = True          # replugged: the compositor enabled the output again
    await agent.tick()
    assert switches[-1] == ("DP-2", False) and real["DP-2"] is False
    assert posts[-1]["screen"] == "off"


def test_heartbeat_reports_the_real_state(tmp_path):
    asyncio.run(_test_heartbeat_reports_the_real_state(tmp_path))


async def _test_heartbeat_reports_the_real_state(tmp_path):
    agent, posts, switches = make_agent(tmp_path)
    await agent.apply("on")
    n = len(switches)
    await agent.tick()
    assert len(switches) == n          # nothing to correct
    assert posts[-1]["screen"] == "on"
