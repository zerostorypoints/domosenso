"""Contract checks for the local receiver, using no real device or credentials."""
import asyncio
import importlib.util
from pathlib import Path

import pytest

MODULE = Path(__file__).parents[1] / "components/tuya-lan/custom_components/domosenso_tuya_lan/receiver.py"
spec = importlib.util.spec_from_file_location("receiver", MODULE)
rx = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rx)


def test_values():
    assert rx.sample({"dps": {"1": -23, "2": 78}}) == (-2.3, 78)
    assert rx.sample({"dps": {"1": 0, "2": 0}}) == (0, 0)
    for dp in ({}, {"1": 200}, {"2": 65}, {"1": True, "2": 45},
               {"1": 200, "2": 101}, {"1": 200, "2": None}, {"1": 3000, "2": 5}, None):
        assert rx.sample({"dps": dp}) is None
    assert rx.sample(None) is None


def test_repeated_values_refresh_both_and_then_expire():
    state = rx.Pair(90)
    assert state.current(1) is None
    state.update((20, 50), 2)
    assert state.current(90) == (20, 50)
    state.update((20, 50), 91)
    assert state.current(180) == (20, 50)
    assert state.current(181) is None


@pytest.mark.parametrize("failure", [False, True])
def test_receive_only_and_close(failure):
    class Fake:
        closed = False
        reads = 0

        def receive(self):
            self.reads += 1
            if failure:
                raise TimeoutError
            if self.reads == 1:
                return None
            return {"dps": {"1": 200, "2": 55}}

        def close(self):
            self.closed = True

    fake = Fake()
    assert rx.receive(fake) == (None if failure else (20, 55))
    assert fake.closed and fake.reads <= 2


def test_loop_handles_transient_failures_and_shutdown():
    async def run():
        events = []
        values = iter([OSError(), None, (20, 41)])

        async def read():
            item = next(values)
            if isinstance(item, Exception):
                raise item
            return item

        async def sleep(seconds):
            events.append(seconds)
            if len(events) == 4:
                raise asyncio.CancelledError

        with pytest.raises(asyncio.CancelledError):
            await rx.watch(read, events.append, sleep)
        assert events == [rx.RETRY, rx.RETRY, (20, 41), rx.REST]

    asyncio.run(run())
