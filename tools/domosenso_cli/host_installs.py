"""Which install types a component runs on (`host.installs`), enforced for Home Assistant OS (SPEC-098).

Only a home that declares an `ssh-haos` target is checked; every other home sees no line and no refusal.
"""
from __future__ import annotations

from domosenso_cli import dev_render, target_state
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import SSH_HAOS, HomeConfig
from domosenso_cli.lock import Lock

HAOS = "haos"


def on_haos(home: HomeConfig) -> bool:
    return any(t.kind == SSH_HAOS for t in home.targets.values())


def runs_on_haos(manifest: dict) -> bool:
    return HAOS in ((manifest.get("host") or {}).get("installs") or [])


def refusal(ids: list[str]) -> DomosensoError:
    return DomosensoError(f"not for Home Assistant OS: {', '.join(ids)}")


def require(home: HomeConfig, cid: str, manifest: dict) -> None:
    """Stops `add` and `update` before they write."""
    if on_haos(home) and not runs_on_haos(manifest):
        raise refusal([cid])


def not_for_haos(home: HomeConfig, lock: Lock) -> tuple[list[str], list[str]]:
    """The components a deploy carries that do not list `haos`, and `<id>: <reason>` for each whose
    manifest cannot be read."""
    if not on_haos(home):
        return [], []
    dev = dev_render.load(home.root)
    found: list[str] = []
    unread: list[str] = []
    for cid in sorted(set(lock.components) | set(dev)):
        try:
            if not runs_on_haos(target_state.manifest(home, lock, dev, cid)):
                found.append(cid)
        except DomosensoError as exc:
            unread.append(f"{cid}: {exc}")
    return found, unread
