"""The screen's own backlight over DDC/CI (SPEC-064 Amendment 1): ddcutil, VCP 0x10 (luminance).
Debian's ddcutil package loads i2c-dev and gives the group i2c the bus; install.sh adds kiosk to it."""

import logging
import subprocess

log = logging.getLogger(__name__)


def level(state: str | None) -> int | None:
    """The helper's state as a level 0..100, or None when HA does not know it."""
    try:
        value = round(float(state))
    except (TypeError, ValueError):
        return None
    return max(0, min(100, value))


def set_brightness(value: int, run=subprocess.run) -> bool:
    """Writes the backlight; False when the screen, the bus or ddcutil refuses."""
    try:
        done = run(["ddcutil", "--noverify", "setvcp", "10", str(value)],
                   capture_output=True, text=True, timeout=15)
    except (OSError, subprocess.TimeoutExpired) as err:
        log.warning("ddcutil: %s", err)
        return False
    if done.returncode != 0:
        log.warning("ddcutil: %s", (done.stderr or "").strip()[:200])
    return done.returncode == 0
