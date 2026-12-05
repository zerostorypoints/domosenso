"""SPEC-064: screen-host's agent (components/screen-host/host/screen_agent), the websocket loop against a fake Home Assistant."""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "screen-host" / "host"))
import asyncio

import pytest

from screen_host_fake_ha import FakeHA, wait_for
from screen_agent.ha import Config, follow
from screen_agent.touch import watch_taps


@pytest.fixture
def make_ha():
    """An async factory; every server it started is stopped by the test's own loop (stop_all)."""
    servers = []

    async def make(**kw):
        ha = FakeHA(**kw)
        await ha.start()
        servers.append(ha)
        return ha

    async def stop_all():
        for ha in servers:
            await ha.stop()

    make.stop_all = stop_all
    return make


def config(tmp_path, ha, token="good"):
    (tmp_path / "token").write_text(token + "\n")
    return Config(ha_url=ha.url, token_file=tmp_path / "token", backoff_start=0.05,
                  backoff_max=0.1, auth_retry=0.1)


async def run_until(cfg, applied, predicate):
    async def apply(state):
        applied.append(state)
    task = asyncio.create_task(follow(cfg, apply))
    try:
        await wait_for(predicate)
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


def test_applies_current_then_changes(make_ha, tmp_path):
    asyncio.run(_test_applies_current_then_changes(make_ha, tmp_path))


async def _test_applies_current_then_changes(make_ha, tmp_path):
    try:
        ha = await make_ha(state="off")
        applied = []

        async def push_on():
            await wait_for(lambda: ha.subscribers)
            await ha.set_state("on")
        pusher = asyncio.create_task(push_on())
        await run_until(config(tmp_path, ha), applied, lambda: applied == ["off", "on"])
        await pusher
        assert applied == ["off", "on"]

    finally:
        await make_ha.stop_all()

def test_reconnects_after_drop(make_ha, tmp_path):
    asyncio.run(_test_reconnects_after_drop(make_ha, tmp_path))


async def _test_reconnects_after_drop(make_ha, tmp_path):
    try:
        ha = await make_ha(state="on", drop_first=True)
        applied = []
        await run_until(config(tmp_path, ha), applied, lambda: applied)
        assert applied == ["on"] and ha.connections == 2

    finally:
        await make_ha.stop_all()

def test_bad_token_does_not_crash(make_ha, tmp_path):
    asyncio.run(_test_bad_token_does_not_crash(make_ha, tmp_path))


async def _test_bad_token_does_not_crash(make_ha, tmp_path):
    try:
        ha = await make_ha(state="on")
        applied = []
        await run_until(config(tmp_path, ha, token="wrong"), applied, lambda: ha.auth_attempts >= 2)
        assert applied == []

    finally:
        await make_ha.stop_all()

def test_missing_token_file_does_not_crash(make_ha, tmp_path):
    asyncio.run(_test_missing_token_file_does_not_crash(make_ha, tmp_path))


async def _test_missing_token_file_does_not_crash(make_ha, tmp_path):
    try:
        ha = await make_ha(state="on")
        cfg = config(tmp_path, ha)
        cfg.token_file.unlink()
        applied = []
        async def apply(state):
            applied.append(state)
        task = asyncio.create_task(follow(cfg, apply))
        await asyncio.sleep(0.3)
        assert not task.done() and applied == [] and ha.connections == 0
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)

    finally:
        await make_ha.stop_all()

def test_missing_entity_keeps_saved(make_ha, tmp_path):
    asyncio.run(_test_missing_entity_keeps_saved(make_ha, tmp_path))


async def _test_missing_entity_keeps_saved(make_ha, tmp_path):
    try:
        ha = await make_ha(has_entity=False)
        applied = []
        await run_until(config(tmp_path, ha), applied, lambda: ha.subscribers)
        assert applied == []

    finally:
        await make_ha.stop_all()

def test_missing_touch_device_returns():
    asyncio.run(_test_missing_touch_device_returns())


async def _test_missing_touch_device_returns():
    await asyncio.wait_for(watch_taps("/dev/input/nope", lambda: None), 2)


def test_follows_the_content_path_with_the_helper(make_ha, tmp_path):
    asyncio.run(_test_follows_the_content_path_with_the_helper(make_ha, tmp_path))


async def _test_follows_the_content_path_with_the_helper(make_ha, tmp_path):
    content = "sensor.screen_host_content_path"
    try:
        ha = await make_ha(state="on", others={content: "none"})
        cfg = config(tmp_path, ha)
        cfg.content_entity = content
        applied, shown = [], []

        async def apply(state):
            applied.append(state)

        async def show(path):
            shown.append(path)

        async def push():
            await wait_for(lambda: ha.subscribers)
            await ha.set_state("/media-screen/0", entity=content)
            await ha.set_state("off")
        pusher = asyncio.create_task(push())
        task = asyncio.create_task(follow(cfg, apply, show))
        try:
            await wait_for(lambda: applied == ["on", "off"] and shown == [None, "/media-screen/0"])
        finally:
            task.cancel()
            await asyncio.gather(task, pusher, return_exceptions=True)
        assert ha.subscribed_ids == ["input_boolean.screen_host", content]
    finally:
        await make_ha.stop_all()


def test_without_a_content_entity_only_the_helper_is_followed(make_ha, tmp_path):
    asyncio.run(_test_without_a_content_entity_only_the_helper_is_followed(make_ha, tmp_path))


async def _test_without_a_content_entity_only_the_helper_is_followed(make_ha, tmp_path):
    try:
        ha = await make_ha(state="on")
        applied = []
        await run_until(config(tmp_path, ha), applied, lambda: applied)
        assert ha.subscribed_ids == ["input_boolean.screen_host"]
    finally:
        await make_ha.stop_all()


def test_follows_the_brightness_too(make_ha, tmp_path):
    asyncio.run(_test_follows_the_brightness_too(make_ha, tmp_path))


async def _test_follows_the_brightness_too(make_ha, tmp_path):
    content, bright = "sensor.screen_host_content_path", "input_number.screen_host_brightness"
    try:
        ha = await make_ha(state="on", others={content: "none", bright: "40.0"})
        cfg = config(tmp_path, ha)
        cfg.content_entity, cfg.brightness_entity = content, bright
        levels = []

        async def apply(state):
            pass

        async def show(path):
            pass

        async def dim(value):
            levels.append(value)

        async def push():
            await wait_for(lambda: ha.subscribers)
            await ha.set_state("25.0", entity=bright)
        pusher = asyncio.create_task(push())
        task = asyncio.create_task(follow(cfg, apply, show, dim))
        try:
            await wait_for(lambda: levels == [40, 25])
        finally:
            task.cancel()
            await asyncio.gather(task, pusher, return_exceptions=True)
        assert ha.subscribed_ids == ["input_boolean.screen_host", content, bright]
    finally:
        await make_ha.stop_all()
