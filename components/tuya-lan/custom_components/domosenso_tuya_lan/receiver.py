"""One bounded read per attempt. Only complete reports renew freshness."""

import asyncio
import logging

RETRY = 0.6
REST = 30
READ_TIMEOUT = 6
_LOGGER = logging.getLogger(__name__)


class Pair:
    def __init__(self, lifetime):
        self.lifetime = lifetime
        self.expires = 0
        self.values = None

    def update(self, values, now):
        self.values = values
        self.expires = now + self.lifetime

    def current(self, now):
        return self.values if now < self.expires else None


def sample(reply):
    data = reply.get("dps") if isinstance(reply, dict) else None
    if not isinstance(data, dict):
        return None
    t, h = data.get("1"), data.get("2")
    if type(t) not in (int, float) or type(h) not in (int, float):
        return None
    if -500 <= t <= 1000 and 0 <= h <= 100:
        return t / 10, h
    return None


def receive(device):
    try:
        for _ in range(2):
            reply = device.receive()
            if isinstance(reply, dict) and "Err" in reply:
                return None
            if (values := sample(reply)) is not None:
                return values
        return None
    except OSError:
        return None
    finally:
        device.close()


async def read_report(execute, device):
    """Bound the entire session, including negotiation and both reads."""
    job = execute(receive, device)
    try:
        async with asyncio.timeout(READ_TIMEOUT):
            return await asyncio.shield(job)
    except (asyncio.CancelledError, TimeoutError):
        device.interrupt()
        await asyncio.gather(job, return_exceptions=True)
        raise


async def watch(read, publish, sleep=asyncio.sleep):
    """Serialize reads per device. Never log exception text from the transport."""
    warned = False
    while True:
        try:
            values = await read()
        except OSError:
            values = None
        except Exception:
            if not warned:
                _LOGGER.warning("Local climate receiver failed, retrying")
                warned = True
            values = None
        if values is not None:
            publish(values)
            warned = False
        await sleep(REST if values is not None else RETRY)
