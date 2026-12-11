"""Ties the pieces together: switch the screen, remember it, tell Home Assistant."""

import asyncio
import logging
import time
from typing import Callable

from .browser import target_url
from .ha import Config
from .report import TapLimiter, heartbeat_payload
from .state import load_restart, load_state, save_restart, save_state

log = logging.getLogger(__name__)

STALL_TICKS = 2       # heartbeats without a frame before the kiosk restarts
RESTART_GAP = 600.0   # seconds between two watchdog restarts at most


class Agent:
    def __init__(self, cfg: Config, set_power: Callable[[str | None, bool], bool],
                 outputs: Callable[[], dict[str, bool]], post: Callable[[dict], None],
                 now: Callable[[], float] = time.monotonic, browser=None,
                 home: Callable[[], str | None] = lambda: None,
                 set_brightness: Callable[[int], bool] | None = None,
                 wall: Callable[[], float] = time.time):
        self.cfg, self._set_power, self._outputs, self._post, self._now = cfg, set_power, outputs, post, now
        # SPEC-064 Amendment 1: the browser (screen_agent.browser.Browser) and the kiosk's own page.
        self.browser, self._home = browser, home
        self.content: str | None = None        # the chosen content's path (HA)
        self.content_shown: str | None = None  # the path the browser shows, as last checked
        self._showing = False                  # a content was opened, so None goes back home
        self._browser_log = 0.0
        # The backlight over DDC/CI: what HA wants and what was last written.
        self._set_brightness = set_brightness
        self.brightness_wanted: int | None = None
        self.brightness: int | None = None
        self.screen = "unknown"   # what the output really is, as last read
        self.wanted: str | None = None  # what HA (or the saved state) asks for
        self.output: str | None = None
        self.taps = TapLimiter(2.0)
        # The frame watchdog: heartbeats in a row on which the lit page drew no frame.
        self._wall = wall
        self.stalls = 0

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

    async def show(self, path: str | None) -> None:
        """HA chose a content (its path) or none."""
        self.content = path
        await self._show(changed=True)
        await self.heartbeat()

    async def _show(self, changed: bool) -> None:
        if self.browser is None:
            return
        current = await self.browser.page_url()
        if current is None:
            self.content_shown = None
            if not self._browser_log or self._now() - self._browser_log >= 3600:
                self._browser_log = self._now()
                log.warning("no browser on 127.0.0.1:%s (KIOSK_APP, or Chromium starting)", self.cfg.devtools_port)
            return
        home = self._home() if changed else None
        url = target_url(self.content, current, self.cfg.page_base or self.cfg.ha_url, home, self._showing)
        if url is not None:
            ok = await self.browser.navigate(url)
            log.info("opened %s" if ok else "could not open %s", url)
            if not ok:
                self.content_shown = None
                return
        self.content_shown = self.content
        self._showing = self.content is not None

    async def dim(self, value: int | None) -> None:
        """HA's brightness helper changed (a level 0..100, or None when unknown)."""
        self.brightness_wanted = value
        await self._dim()
        await self.heartbeat()

    async def _dim(self) -> None:
        wanted = self.brightness_wanted
        if self._set_brightness is None or wanted is None or wanted == self.brightness:
            return
        if await asyncio.to_thread(self._set_brightness, wanted):
            self.brightness = wanted
            log.info("brightness %s", wanted)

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
        if self.content is not None:
            await self._show(changed=False)
        await self._dim()  # a refused write is tried again
        await self._watch_frames()
        await self.heartbeat()

    async def _watch_frames(self) -> None:
        """A lit screen whose page draws no frame shows a frozen picture (cage stopped presenting after
        a failed DRM commit; the page and HA are fine). After `STALL_TICKS` such heartbeats the kiosk
        restarts, at most once per `RESTART_GAP` seconds (kept in the state directory, so a restart
        loop cannot happen across the agent's own restarts)."""
        if self.browser is None or not self.cfg.frame_watchdog or self.screen != "on" or self.wanted != "on":
            self.stalls = 0
            return
        frames = await self.browser.frames()
        if frames is None or frames > 0:
            self.stalls = 0
            return
        self.stalls += 1
        if self.stalls < STALL_TICKS:
            log.warning("the page drew no frame; checking again at the next heartbeat")
            return
        last = load_restart(self.cfg.state_file)
        if last is not None and self._wall() - last < RESTART_GAP:
            log.warning("the page still draws no frame; the kiosk restarted %.0f s ago, waiting", self._wall() - last)
            return
        save_restart(self.cfg.state_file, self._wall())
        log.warning("the page drew no frame on %d heartbeats: restarting the kiosk", self.stalls)
        self.stalls = 0
        await self.browser.close()

    async def apply_saved(self) -> None:
        await self.apply(load_state(self.cfg.state_file))

    async def heartbeat(self) -> None:
        await asyncio.to_thread(self._post, heartbeat_payload(self.screen, self.output, self.content_shown, self.brightness))

    def on_tap(self) -> None:
        if self.screen == "off" and self.taps.allow(self._now()):
            self._post({"event": "tap"})
