"""Follows one Home Assistant entity over the websocket API and posts reports to a webhook."""

import asyncio
import configparser
import json
import logging
import time
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Awaitable, Callable

import websockets

from .brightness import level
from .browser import content_path

log = logging.getLogger(__name__)


@dataclass
class Config:
    ha_url: str
    entity: str = "input_boolean.screen_host"
    webhook_id: str = ""
    token_file: Path = Path("/etc/screen-host/token")
    state_file: Path = Path("/var/lib/screen-host/state")
    touch_device: str = ""
    # SPEC-064 Amendment 1: the content shown in the kiosk's browser. Empty: not followed.
    content_entity: str = ""
    brightness_entity: str = ""  # input_number.<prefix>_brightness; empty: not followed
    page_base: str = ""          # empty: ha_url
    devtools_port: int = 9222
    frame_watchdog: bool = True  # restart the kiosk when the lit page draws no frame (agent.py)
    kiosk_env: Path = Path("/etc/screen-host/kiosk.env")
    heartbeat: float = 60.0
    backoff_start: float = 5.0
    backoff_max: float = 60.0
    auth_retry: float = 60.0
    _last_auth_log: float = field(default=0.0, repr=False)


def load_config(path: Path) -> Config:
    parser = configparser.ConfigParser()
    parser.read(path)
    a = parser["agent"]
    return Config(
        ha_url=a["ha_url"].rstrip("/"),
        entity=a.get("entity", "input_boolean.screen_host"),
        webhook_id=a.get("webhook_id", ""),
        token_file=Path(a.get("token_file", "/etc/screen-host/token")),
        state_file=Path(a.get("state_file", "/var/lib/screen-host/state")),
        touch_device=a.get("touch_device", ""),
        content_entity=a.get("content_entity", ""),
        brightness_entity=a.get("brightness_entity", ""),
        page_base=a.get("page_base", "").rstrip("/"),
        devtools_port=a.getint("devtools_port", 9222),
        frame_watchdog=a.getboolean("frame_watchdog", True),
        kiosk_env=Path(a.get("kiosk_env", "/etc/screen-host/kiosk.env")),
    )


class AuthError(Exception):
    pass


class SubscribeError(Exception):
    pass


def _ws_url(ha_url: str) -> str:
    return ha_url.replace("https://", "wss://").replace("http://", "ws://") + "/api/websocket"


def _read_token(cfg: Config) -> str | None:
    try:
        return cfg.token_file.read_text().strip() or None
    except OSError:
        return None


def _log_auth_problem(cfg: Config, message: str) -> None:
    # Once an hour, so a missing token does not fill the journal.
    now = time.monotonic()
    if not cfg._last_auth_log or now - cfg._last_auth_log >= 3600:
        cfg._last_auth_log = now
        log.error("%s; retrying every %.0f s", message, cfg.auth_retry)


async def _session(cfg: Config, token: str, apply: Callable[[str], Awaitable[None]],
                   show: Callable[[str | None], Awaitable[None]] | None,
                   dim: Callable[[int | None], Awaitable[None]] | None = None) -> None:
    async with websockets.connect(_ws_url(cfg.ha_url), max_size=None) as ws:
        await ws.recv()  # auth_required
        await ws.send(json.dumps({"type": "auth", "access_token": token}))
        reply = json.loads(await ws.recv())
        if reply.get("type") != "auth_ok":
            raise AuthError(reply.get("message", "authentication failed"))
        log.info("connected to %s", cfg.ha_url)

        # subscribe_entities, not subscribe_trigger: HA allows triggers to admins only, and the
        # screen's user is not one. The first event lists the entity ("a"), later ones change it ("c").
        follow_content = bool(cfg.content_entity) and show is not None
        follow_dim = bool(cfg.brightness_entity) and dim is not None
        ids = ([cfg.entity] + ([cfg.content_entity] if follow_content else [])
               + ([cfg.brightness_entity] if follow_dim else []))
        await ws.send(json.dumps({"id": 1, "type": "subscribe_entities", "entity_ids": ids}))
        async for raw in ws:
            msg = json.loads(raw)
            if msg.get("id") != 1:
                continue
            if msg.get("type") == "result" and not msg.get("success"):
                raise SubscribeError((msg.get("error") or {}).get("message", "subscription refused"))
            if msg.get("type") != "event":
                continue
            event = msg.get("event") or {}
            if "a" in event:
                current = (event["a"].get(cfg.entity) or {}).get("s")
                if current in ("on", "off"):
                    await apply(current)
                elif cfg.entity not in event["a"]:
                    log.warning("%s does not exist in HA; keeping the screen as it is", cfg.entity)
                if follow_content and cfg.content_entity in event["a"]:
                    await show(content_path(event["a"][cfg.content_entity].get("s")))
                if follow_dim and cfg.brightness_entity in event["a"]:
                    await dim(level(event["a"][cfg.brightness_entity].get("s")))
            changed = ((event.get("c") or {}).get(cfg.entity) or {}).get("+") or {}
            if changed.get("s") in ("on", "off"):
                await apply(changed["s"])
            if follow_content:
                content = ((event.get("c") or {}).get(cfg.content_entity) or {}).get("+") or {}
                if "s" in content:
                    await show(content_path(content["s"]))
            if follow_dim:
                bright = ((event.get("c") or {}).get(cfg.brightness_entity) or {}).get("+") or {}
                if "s" in bright:
                    await dim(level(bright["s"]))


async def follow(cfg: Config, apply: Callable[[str], Awaitable[None]],
                 show: Callable[[str | None], Awaitable[None]] | None = None,
                 dim: Callable[[int | None], Awaitable[None]] | None = None) -> None:
    """Applies the entity's state now and on every change; shows the content path the content entity
    names, and sets the brightness the brightness entity holds (each when configured and given);
    reconnects forever."""
    backoff = cfg.backoff_start
    while True:
        token = _read_token(cfg)
        if token is None:
            _log_auth_problem(cfg, f"no token in {cfg.token_file}")
            await asyncio.sleep(cfg.auth_retry)
            continue
        try:
            await _session(cfg, token, apply, show, dim)
            backoff = cfg.backoff_start
        except AuthError as err:
            _log_auth_problem(cfg, f"Home Assistant refused the token: {err}")
            await asyncio.sleep(cfg.auth_retry)
            continue
        except SubscribeError as err:
            log.error("Home Assistant refused the subscription: %s", err)
        except (OSError, websockets.WebSocketException, asyncio.TimeoutError, json.JSONDecodeError) as err:
            log.warning("connection to Home Assistant lost: %s", err)
        await asyncio.sleep(backoff)
        backoff = min(backoff * 2, cfg.backoff_max)


def post_webhook(ha_url: str, webhook_id: str, payload: dict) -> None:
    """Posts a report; errors are logged, never raised (HA may be restarting)."""
    if not webhook_id:
        return
    request = urllib.request.Request(
        f"{ha_url}/api/webhook/{webhook_id}", data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=5):
            pass
    except OSError as err:
        log.warning("webhook failed: %s", err)
