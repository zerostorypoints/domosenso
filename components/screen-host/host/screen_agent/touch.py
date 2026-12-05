"""Reports taps on the touch screen (read only; Chromium still gets every touch)."""

import logging
import os
from typing import Callable

log = logging.getLogger(__name__)


async def watch_taps(device: str, on_tap: Callable[[], None]) -> None:
    """Calls on_tap for every finger down; returns (logged) when there is no device to read."""
    if not device or not os.path.exists(device):
        log.warning("no touch device at %r; taps are not reported", device)
        return
    try:
        import evdev  # Debian's python3-evdev on the NUC; not needed for the tests
    except ImportError:
        log.warning("python3-evdev missing; taps are not reported")
        return
    try:
        dev = evdev.InputDevice(device)
        async for event in dev.async_read_loop():
            if event.type == evdev.ecodes.EV_KEY and event.code == evdev.ecodes.BTN_TOUCH and event.value == 1:
                on_tap()
    except OSError as err:
        log.warning("touch device %s gone: %s", device, err)
