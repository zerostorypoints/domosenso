"""The minimum Home Assistant version a component needs (`host.ha_min`, SPEC-081).

`deploy` compares it with the target's version and refuses before any write; `add`, `update` and
`status` do not talk to Home Assistant and only say what is needed.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from domosenso_cli import dev_render, target_state
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.lock import Lock

_MINIMUM = re.compile(r"(\d{4})\.(\d{1,2})(?:\.(\d+))?")
_RUNNING = re.compile(r"(\d{4})\.(\d{1,2})(?:\.(\d+))?(?![\d])")  # a beta or dev suffix may follow


@dataclass(frozen=True)
class RequiresHA:
    component: str
    ha_min: str
    target: str  # the version the target runs
    blocks: bool  # the plan adds or changes a file of the component


def _numbers(match: re.Match) -> tuple[int, int, int]:
    return int(match[1]), int(match[2]), int(match[3] or 0)


def key(ha_min: str) -> tuple[int, int, int]:
    return _numbers(_MINIMUM.fullmatch(ha_min))


def minimum(manifest: dict) -> str | None:
    """The manifest's `ha_min`, or None when it declares none."""
    value = (manifest.get("host") or {}).get("ha_min")
    if value is None:
        return None
    if not isinstance(value, str) or not _MINIMUM.fullmatch(value):
        raise DomosensoError(f"ha_min {value!r} is not a version like 2026.12")
    return value


def satisfies(version: str, ha_min: str) -> bool:
    """Whether Home Assistant `version` is `ha_min` or newer; a beta counts as its release."""
    match = _RUNNING.match(version)
    if match is None:
        raise DomosensoError(f"{version!r} is not a Home Assistant version")
    return _numbers(match) >= key(ha_min)


def needs(home: HomeConfig, lock: Lock) -> tuple[dict[str, str], list[str]]:
    """`ha_min` by component for everything a deploy carries, and `<id>: <reason>` for each component
    whose manifest could not be read."""
    dev = dev_render.load(home.root)
    found: dict[str, str] = {}
    unread: list[str] = []
    for cid in sorted(set(lock.components) | set(dev)):
        try:
            ha_min = minimum(target_state.manifest(home, lock, dev, cid))
        except DomosensoError as exc:
            unread.append(f"{cid}: {exc}")
            continue
        if ha_min is not None:
            found[cid] = ha_min
    return found, unread


async def read(ha) -> str:
    """The version the target runs."""
    config = await ha.rest_get("/api/config")
    version = config.get("version") if isinstance(config, dict) else None
    if not isinstance(version, str) or not _RUNNING.match(version):
        raise DomosensoError("api: no Home Assistant version in /api/config")
    return version


def too_old(wanted: dict[str, str], version: str) -> dict[str, str]:
    return {cid: ha_min for cid, ha_min in wanted.items() if not satisfies(version, ha_min)}
