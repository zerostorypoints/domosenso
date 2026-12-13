"""The last screen state the agent applied, so a new kiosk session starts as HA last wanted."""

import os
from pathlib import Path

STATES = ("on", "off")


def load_state(path: Path) -> str:
    """The saved state; a missing or unreadable file means on (a fresh install shows the page)."""
    try:
        state = Path(path).read_text().strip()
    except (OSError, ValueError):  # ValueError: bytes that are not text (UnicodeDecodeError)
        return "on"
    return state if state in STATES else "on"


def save_state(path: Path, state: str) -> None:
    path = Path(path)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(state + "\n")
    os.replace(tmp, path)


def _restart_file(state_path: Path) -> Path:
    return Path(state_path).with_name("watchdog-restart")


def load_restart(state_path: Path) -> float | None:
    """When the frame watchdog last restarted the kiosk (epoch seconds), next to the state file."""
    try:
        return float(_restart_file(state_path).read_text().strip())
    except (OSError, ValueError):
        return None


def save_restart(state_path: Path, at: float) -> None:
    try:
        save_state(_restart_file(state_path), f"{at:.0f}")
    except OSError:
        pass   # an unwritable state directory must not stop the restart itself
