"""Contract checks for the local receiver, using no real device or credentials."""
import asyncio
from datetime import datetime, timezone
import importlib.util
from pathlib import Path
import socket
import sys
import threading
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock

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


@pytest.fixture
def platform(monkeypatch):
    """Load the HA platform with only the interfaces used by the receiver."""
    ha = MagicMock()
    ha.SensorEntity = object
    ha.callback = lambda func: func
    for name in ("components.sensor", "const", "core", "helpers.event"):
        monkeypatch.setitem(sys.modules, f"homeassistant.{name}", ha)
    package = SimpleNamespace(DOMAIN="test", FIELDS=("temperature", "humidity"),
                              object_id=lambda slug, field: f"{slug}_{field}", __path__=[])
    monkeypatch.setitem(sys.modules, "test_tuya_platform", package)
    monkeypatch.setitem(sys.modules, "test_tuya_platform.receiver", rx)
    try:
        import tinytuya
    except ModuleNotFoundError as exc:
        if exc.name != "tinytuya":
            raise
        # The catalog test environment does not install HA integration dependencies.
        class Device:
            def __init__(self, *args, **kwargs):
                self.socket = None

            def _receive(self):
                return self._receive_frame()

            def receive(self):
                return self._decode_payload(self._receive().payload)

            def close(self):
                self.socket.close()

        tinytuya = SimpleNamespace(Device=Device)
    monkeypatch.setitem(sys.modules, "test_tuya_platform._vendor", SimpleNamespace(tinytuya=tinytuya))
    spec = importlib.util.spec_from_file_location("test_tuya_platform.sensor", MODULE.with_name("sensor.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


TARGET = {"device_id": "test", "host": "localhost", "local_key": "x" * 16}


@pytest.mark.parametrize("authenticated", [True, False, None])
def test_report_requires_positive_frame_authentication(platform, authenticated):
    dev = platform.ReportDevice(TARGET)
    frame = SimpleNamespace(payload=b"report")
    if authenticated is not None:
        frame.crc_good = authenticated
    dev.socket = Mock()
    dev._receive_frame = Mock(return_value=frame)
    dev._decode_payload = Mock(return_value={"dps": {"1": 200, "2": 55}})
    assert rx.receive(dev) == ((20, 55) if authenticated else None)
    assert dev._decode_payload.called == bool(authenticated)
    if not authenticated:
        assert dev._get_socket(False) is not True


@pytest.mark.parametrize("stop", [True, False], ids=["shutdown", "deadline"])
def test_interrupt_active_read(platform, monkeypatch, stop):
    async def run():
        loop = asyncio.get_running_loop()
        started = asyncio.Event()
        finished = threading.Event()
        hass = SimpleNamespace(async_add_executor_job=lambda *args: loop.run_in_executor(None, *args))
        receiver = platform.Receiver(hass, TARGET, 60)
        sock, peer = socket.socketpair()
        with sock, peer:
            sock.settimeout(2)

            def blocked(dev):
                dev.socket = sock
                loop.call_soon_threadsafe(started.set)
                try:
                    sock.recv(1)
                finally:
                    finished.set()
                return {"dps": {"1": 200, "2": 55}}

            monkeypatch.setattr(platform.ReportDevice, "receive", blocked)
            monkeypatch.setattr(rx, "READ_TIMEOUT", 1 if stop else 0.1)
            receiver.task = task = asyncio.create_task(receiver.read())
            await asyncio.wait_for(started.wait(), 1)
            if stop:
                receiver.stop()
            done, _ = await asyncio.wait([task], timeout=1)
            assert task in done
            with pytest.raises(asyncio.CancelledError if stop else TimeoutError):
                await task
            assert finished.is_set()
            assert sock.fileno() == -1

    asyncio.run(run())


def test_clock_rollback_does_not_extend_readings(platform, monkeypatch):
    receiver = platform.Receiver(None, TARGET, 60)
    readings = [platform.Reading(receiver, "study", i) for i in range(2)]
    monkeypatch.setattr(platform, "monotonic", lambda: 10, raising=False)
    monkeypatch.setattr(platform, "time", lambda: 500, raising=False)
    receiver.publish((20, 55))
    stamp = readings[0].extra_state_attributes["last_sample"]
    assert datetime.fromisoformat(stamp).tzinfo == timezone.utc
    assert [r.native_value for r in readings] == [20, 55]
    monkeypatch.setattr(platform, "time", lambda: 1, raising=False)
    monkeypatch.setattr(platform, "monotonic", lambda: 71, raising=False)
    assert all(not r.available and r.native_value is None for r in readings)
    assert readings[0].extra_state_attributes["last_sample"] == stamp
