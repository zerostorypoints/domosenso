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

    async def navigate(self, url: str) -> bool:
        page = await self._target()
        if not page or not page.get("webSocketDebuggerUrl"):
            return False
        try:
            async with websockets.connect(page["webSocketDebuggerUrl"], max_size=None,
                                          open_timeout=self.timeout) as ws:
                await ws.send(json.dumps({"id": 1, "method": "Page.navigate", "params": {"url": url}}))
                async with asyncio.timeout(self.timeout):
                    async for raw in ws:
                        msg = json.loads(raw)
                        if msg.get("id") == 1:
                            return "error" not in msg and not (msg.get("result") or {}).get("errorText")
        except (OSError, websockets.WebSocketException, asyncio.TimeoutError, ValueError) as err:
            log.warning("could not open %s: %s", url, err)
        return False
