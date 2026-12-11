"""Shows the chosen content in the kiosk's browser (SPEC-064 Amendment 1): Chromium's DevTools endpoint
on 127.0.0.1 (kiosk-app opens it), no restart and no file written."""

import asyncio
import json
import logging
import shlex
import urllib.request
from pathlib import Path

import websockets

log = logging.getLogger(__name__)

# What sensor.<prefix>_content_path says when nothing is chosen, or HA does not know yet.
NO_CONTENT = ("none", "unknown", "unavailable", "")


# Counts the page's animation frames for one second. setTimeout runs even when no frame is drawn, so a
# stalled compositor reads 0 instead of hanging.
FRAMES_JS = ("new Promise((done) => { let n = 0; const f = () => { n++; requestAnimationFrame(f); }; "
             "requestAnimationFrame(f); setTimeout(() => done(n), 1000); })")


def content_path(state: str | None) -> str | None:
    """The path a content sensor's state names, or None (a path starts with /)."""
    if state is None or state in NO_CONTENT or not state.startswith("/"):
        return None
    return state


def _inside(current: str, url: str) -> bool:
    """`current` shows `url`'s page or a page below it (another view of the same dashboard)."""
    stem = url.split("?", 1)[0].split("#", 1)[0].rstrip("/")
    page = current.split("?", 1)[0].split("#", 1)[0]
    return page == stem or page.startswith(stem + "/")


def target_url(path: str | None, current: str | None, page_base: str, home: str | None,
               showing: bool) -> str | None:
    """Where the browser should go now, or None to leave it.

    path: the chosen content's path, None for no content. current: what the browser shows (None
    when unknown). home: the kiosk's own page (KIOSK_URL). showing: a content was shown before.
    """
    if path is not None:
        url = page_base.rstrip("/") + path
        return None if current is not None and _inside(current, url) else url
    if showing and home and not (current is not None and _inside(current, home)):
        return home
    return None


def read_kiosk_url(env_file: Path) -> str | None:
    """KIOSK_URL from kiosk.env (a systemd EnvironmentFile), or None."""
    try:
        lines = Path(env_file).read_text().splitlines()
    except (OSError, ValueError):
        return None
    for line in lines:
        line = line.strip()
        if line.startswith("KIOSK_URL="):
            value = line.split("=", 1)[1].strip()
            try:
                value = " ".join(shlex.split(value))
            except ValueError:
                pass
            return value or None
    return None


class Browser:
    """The kiosk's page target on 127.0.0.1:<port>."""

    def __init__(self, port: int, timeout: float = 5.0):
        self.port, self.timeout = port, timeout

    def _page(self) -> dict | None:
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/json/list", timeout=self.timeout) as r:
            targets = json.loads(r.read())
        return next((t for t in targets if t.get("type") == "page"), None)

    async def _target(self) -> dict | None:
        try:
            return await asyncio.to_thread(self._page)
        except (OSError, ValueError):
            return None

    async def page_url(self) -> str | None:
        page = await self._target()
        return page.get("url") if page else None

    async def _call(self, ws_url: str, method: str, params: dict, timeout: float) -> dict | None:
        """One DevTools command; its reply ({"result": ...} or {"error": ...}), None when none came."""
        async with websockets.connect(ws_url, max_size=None, open_timeout=self.timeout) as ws:
            await ws.send(json.dumps({"id": 1, "method": method, "params": params}))
            async with asyncio.timeout(timeout):
                async for raw in ws:
                    msg = json.loads(raw)
                    if msg.get("id") == 1:
                        return msg
        return None

    async def navigate(self, url: str) -> bool:
        page = await self._target()
        if not page or not page.get("webSocketDebuggerUrl"):
            return False
        try:
            msg = await self._call(page["webSocketDebuggerUrl"], "Page.navigate", {"url": url}, self.timeout)
            return msg is not None and "error" not in msg and not (msg.get("result") or {}).get("errorText")
        except (OSError, websockets.WebSocketException, asyncio.TimeoutError, ValueError) as err:
            log.warning("could not open %s: %s", url, err)
        return False

    async def frames(self) -> int | None:
        """How many frames the page drew in one second (FRAMES_JS); None when the page cannot be asked
        (no browser, a KIOSK_APP, Chromium starting). 0 means the page is alive but nothing reaches the
        screen: cage stopped presenting frames (a failed DRM commit, README "Frozen picture")."""
        page = await self._target()
        if not page or not page.get("webSocketDebuggerUrl"):
            return None
        try:
            msg = await self._call(page["webSocketDebuggerUrl"], "Runtime.evaluate",
                                   {"expression": FRAMES_JS, "awaitPromise": True, "returnByValue": True},
                                   self.timeout + 1)
        except (OSError, websockets.WebSocketException, asyncio.TimeoutError, ValueError) as err:
            log.warning("could not count frames: %s", err)
            return None
        value = ((msg or {}).get("result") or {}).get("result", {}).get("value")
        return value if isinstance(value, int) else None

    def _browser_ws(self) -> str | None:
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/json/version", timeout=self.timeout) as r:
            return json.loads(r.read()).get("webSocketDebuggerUrl")

    async def close(self) -> bool:
        """Closes Chromium. cage ends with its only app, and systemd starts the kiosk again
        (screen-host-kiosk.service: Restart=always); the agent restarts with it (BindsTo)."""
        try:
            ws_url = await asyncio.to_thread(self._browser_ws)
            if not ws_url:
                return False
            await self._call(ws_url, "Browser.close", {}, self.timeout)
            return True
        except (OSError, websockets.WebSocketException, ValueError) as err:
            log.warning("could not close the browser: %s", err)
            return False
        except asyncio.TimeoutError:
            return True   # Chromium went away before it answered
