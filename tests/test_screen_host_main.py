"""SPEC-064: screen-host's agent (components/screen-host/host/screen_agent), switching, correcting and taps."""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "screen-host" / "host"))
from screen_agent.agent import Agent
from screen_agent.ha import Config
from screen_agent.state import load_restart, load_state, save_restart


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
    assert posts[-1] == {"screen": "off", "output": "DP-2", "content": None, "brightness": None, "agent": "0.2.0"}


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


# --- SPEC-064 Amendment 1: the content shown in the browser ------------------------------------

HOME = "http://ha/screen-host-test/0?kiosk"


class FakeBrowser:
    def __init__(self, url=HOME, reachable=True, frames=None):
        self.url, self.reachable, self.navigations = url, reachable, []
        self.frame_counts, self.closes = list(frames or []), 0

    async def frames(self):
        if not self.reachable:
            return None
        return self.frame_counts.pop(0) if self.frame_counts else 60

    async def close(self):
        self.closes += 1
        return True

    async def page_url(self):
        return self.url if self.reachable else None

    async def navigate(self, url):
        if not self.reachable:
            return False
        self.navigations.append(url)
        self.url = url
        return True


def make_content_agent(tmp_path, browser):
    cfg = Config(ha_url="http://ha", webhook_id="hook", state_file=tmp_path / "state")
    posts = []
    agent = Agent(cfg, set_power=lambda output, on: True, outputs=lambda: {"DP-2": True},
                  post=lambda payload: posts.append(payload), browser=browser, home=lambda: HOME)
    return agent, posts


def test_a_chosen_content_is_opened_and_reported(tmp_path):
    async def run():
        browser = FakeBrowser()
        agent, posts = make_content_agent(tmp_path, browser)
        await agent.show("/media-screen/0")
        await agent.show("/media-screen/0")
        assert browser.navigations == ["http://ha/media-screen/0"]
        assert posts[-1]["content"] == "/media-screen/0"
    asyncio.run(run())


def test_page_base_replaces_ha_url(tmp_path):
    async def run():
        browser = FakeBrowser()
        agent, _ = make_content_agent(tmp_path, browser)
        agent.cfg.page_base = "http://nas.example:8123"
        await agent.show("/media-screen/0")
        assert browser.navigations == ["http://nas.example:8123/media-screen/0"]
    asyncio.run(run())


def test_no_content_after_a_content_goes_home_once(tmp_path):
    async def run():
        browser = FakeBrowser()
        agent, posts = make_content_agent(tmp_path, browser)
        await agent.show("/media-screen/0")
        await agent.show(None)
        browser.url = "http://ha/elsewhere"   # a person moved on from the home page
        await agent.tick()
        assert browser.navigations == ["http://ha/media-screen/0", HOME]
        assert posts[-1]["content"] is None
    asyncio.run(run())


def test_no_content_from_the_start_changes_nothing(tmp_path):
    async def run():
        browser = FakeBrowser(url="https://example.org/")
        agent, _ = make_content_agent(tmp_path, browser)
        await agent.show(None)
        await agent.tick()
        assert browser.navigations == []
    asyncio.run(run())


def test_heartbeat_opens_the_content_again_after_a_kiosk_restart(tmp_path):
    async def run():
        browser = FakeBrowser()
        agent, _ = make_content_agent(tmp_path, browser)
        await agent.show("/dashboard-ramka")
        browser.url = "http://ha/dashboard-ramka/plants"   # another view: stays
        await agent.tick()
        browser.url = HOME                                  # the kiosk restarted on KIOSK_URL
        await agent.tick()
        assert browser.navigations == ["http://ha/dashboard-ramka", "http://ha/dashboard-ramka"]
    asyncio.run(run())


def test_no_browser_endpoint_does_not_crash(tmp_path):
    async def run():
        browser = FakeBrowser(reachable=False)
        agent, posts = make_content_agent(tmp_path, browser)
        await agent.show("/media-screen/0")
        await agent.tick()
        assert browser.navigations == [] and posts[-1]["content"] is None
    asyncio.run(run())


# --- SPEC-064 Amendment 1: brightness over DDC/CI ------------------------------------------------

def make_dim_agent(tmp_path, results):
    cfg = Config(ha_url="http://ha", webhook_id="hook", state_file=tmp_path / "state")
    posts, writes = [], []

    def set_brightness(level):
        writes.append(level)
        return results.pop(0) if results else True

    agent = Agent(cfg, set_power=lambda output, on: True, outputs=lambda: {"DP-2": True},
                  post=lambda payload: posts.append(payload), set_brightness=set_brightness)
    return agent, posts, writes


def test_brightness_is_written_once_and_reported(tmp_path):
    async def run():
        agent, posts, writes = make_dim_agent(tmp_path, [])
        await agent.dim(30)
        await agent.dim(30)
        await agent.tick()
        assert writes == [30] and posts[-1]["brightness"] == 30
    asyncio.run(run())


def test_a_refused_write_is_tried_again_at_the_heartbeat(tmp_path):
    async def run():
        agent, posts, writes = make_dim_agent(tmp_path, [False, True])
        await agent.dim(55)
        assert posts[-1]["brightness"] is None
        await agent.tick()
        assert writes == [55, 55] and posts[-1]["brightness"] == 55
    asyncio.run(run())


def test_no_level_writes_nothing(tmp_path):
    async def run():
        agent, _, writes = make_dim_agent(tmp_path, [])
        await agent.dim(None)
        await agent.tick()
        assert writes == []
    asyncio.run(run())


# --- the frame watchdog: a frozen picture restarts the kiosk -------------------------------------

def make_watch_agent(tmp_path, frames, screen=True, wall=None, watchdog=True):
    cfg = Config(ha_url="http://ha", webhook_id="hook", state_file=tmp_path / "state", frame_watchdog=watchdog)
    browser = FakeBrowser(frames=frames)
    t = wall or [10_000.0]
    agent = Agent(cfg, set_power=lambda output, on: True, outputs=lambda: {"DP-2": screen},
                  post=lambda payload: None, browser=browser, wall=lambda: t[0])
    agent.wanted = "on" if screen else "off"
    return agent, browser


def test_a_page_that_draws_restarts_nothing(tmp_path):
    async def run():
        agent, browser = make_watch_agent(tmp_path, [60, 58, 61])
        for _ in range(3):
            await agent.tick()
        assert browser.closes == 0
    asyncio.run(run())


def test_two_heartbeats_without_a_frame_restart_the_kiosk(tmp_path):
    async def run():
        agent, browser = make_watch_agent(tmp_path, [0, 0])
        await agent.tick()
        assert browser.closes == 0, "one empty second may be a page loading"
        await agent.tick()
        assert browser.closes == 1
        assert load_restart(tmp_path / "state") == 10_000.0
    asyncio.run(run())


def test_a_frame_in_between_starts_the_count_again(tmp_path):
    async def run():
        agent, browser = make_watch_agent(tmp_path, [0, 60, 0])
        for _ in range(3):
            await agent.tick()
        assert browser.closes == 0
    asyncio.run(run())


def test_a_dark_screen_draws_no_frame_and_is_left_alone(tmp_path):
    async def run():
        agent, browser = make_watch_agent(tmp_path, [0, 0, 0], screen=False)
        for _ in range(3):
            await agent.tick()
        assert browser.closes == 0 and browser.frame_counts == [0, 0, 0], "not even asked"
    asyncio.run(run())


def test_no_browser_answer_is_not_a_stall(tmp_path):
    async def run():
        agent, browser = make_watch_agent(tmp_path, [])
        browser.reachable = False
        for _ in range(3):
            await agent.tick()
        assert browser.closes == 0
    asyncio.run(run())


def test_at_most_one_restart_per_ten_minutes(tmp_path):
    async def run():
        t = [10_000.0]
        save_restart(tmp_path / "state", 9_700.0)   # the last restart, 5 minutes ago (kept across restarts)
        agent, browser = make_watch_agent(tmp_path, [0, 0, 0], wall=t)
        await agent.tick()
        await agent.tick()
        assert browser.closes == 0
        t[0] = 10_400.0
        await agent.tick()
        assert browser.closes == 1
    asyncio.run(run())


def test_the_watchdog_can_be_turned_off(tmp_path):
    async def run():
        agent, browser = make_watch_agent(tmp_path, [0, 0, 0], watchdog=False)
        for _ in range(3):
            await agent.tick()
        assert browser.closes == 0
    asyncio.run(run())
