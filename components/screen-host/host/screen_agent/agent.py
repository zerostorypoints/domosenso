"""Ties the pieces together: switch the screen, remember it, tell Home Assistant."""

import asyncio
import logging
import time
from typing import Callable

from .ha import Config
from .report import TapLimiter, heartbeat_payload
from .state import load_state, save_state

log = logging.getLogger(__name__)


class Agent:
    def __init__(self, cfg: Config, set_power: Callable[[str | None, bool], bool],
                 outputs: Callable[[], dict[str, bool]], post: Callable[[dict], None],
                 now: Callable[[], float] = time.monotonic):
        self.cfg, self._set_power, self._outputs, self._post, self._now = cfg, set_power, outputs, post, now
        self.screen = "unknown"   # what the output really is, as last read
        self.wanted: str | None = None  # what HA (or the saved state) asks for
        self.output: str | None = None
        self.taps = TapLimiter(2.0)

    async def apply(self, state: str) -> None:
        self.wanted = state
        await self._switch()
        await self.heartbeat()

    async def _switch(self) -> None:
        outputs = await asyncio.to_thread(self._outputs)
        self.output = next(iter(outputs), None)
        ok = await asyncio.to_thread(self._set_power, self.output, self.wanted == "on")
        if ok:
            self.screen = self.wanted
            save_state(self.cfg.state_file, self.wanted)
            log.info("screen %s", self.wanted)
        else:
            self.screen = "unknown"

    async def tick(self) -> None:
        """Every heartbeat: read the real output and switch it again when it differs from what is
        wanted (a failed switch, a replugged screen that came back on, a restarted compositor)."""
        if self.wanted is not None:
            outputs = await asyncio.to_thread(self._outputs)
            self.output = next(iter(outputs), None)
            real = None if self.output is None else ("on" if outputs[self.output] else "off")
            self.screen = real or "unknown"
            if real != self.wanted:
                log.info("screen is %s, wanted %s: switching again", self.screen, self.wanted)
                await self._switch()
        await self.heartbeat()

    async def apply_saved(self) -> None:
        await self.apply(load_state(self.cfg.state_file))

    async def heartbeat(self) -> None:
        await asyncio.to_thread(self._post, heartbeat_payload(self.screen, self.output))

    def on_tap(self) -> None:
        if self.screen == "off" and self.taps.allow(self._now()):
            self._post({"event": "tap"})
