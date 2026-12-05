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
