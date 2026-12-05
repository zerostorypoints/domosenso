"""Switches the screen through wlr-randr (cage 0.2.0 lacks output power management; README)."""

import logging
import subprocess

log = logging.getLogger(__name__)


def parse_outputs(listing: str) -> list[str]:
    """Output names from `wlr-randr`: the unindented lines start with the name."""
    return [line.split()[0] for line in listing.splitlines() if line and not line[0].isspace()]


def parse_enabled(listing: str) -> dict[str, bool]:
    """Each output and whether it is on, from `wlr-randr`'s `Enabled: yes|no` lines."""
    status: dict[str, bool] = {}
    name = None
    for line in listing.splitlines():
        if line and not line[0].isspace():
            name = line.split()[0]
            status[name] = False
        elif name and line.strip().startswith("Enabled:"):
            status[name] = line.split(":", 1)[1].strip() == "yes"
    return status


def power_command(output: str, on: bool) -> list[str]:
    return ["wlr-randr", "--output", output, "--on" if on else "--off"]


def output_status(run=subprocess.run) -> dict[str, bool]:
    """The outputs cage has now and whether each is on; empty when wlr-randr fails."""
    try:
        done = run(["wlr-randr"], capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError) as err:
        log.warning("wlr-randr failed: %s", err)
        return {}
    return parse_enabled(done.stdout) if done.returncode == 0 else {}


def set_power(output: str | None, on: bool, run=subprocess.run) -> bool:
    """True when the screen was switched; False (logged) when there is no output or wlr-randr fails."""
    if not output:
        log.warning("no output to switch %s", "on" if on else "off")
        return False
    try:
        done = run(power_command(output, on), capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError) as err:
        log.warning("wlr-randr failed: %s", err)
        return False
    if done.returncode != 0:
        log.warning("wlr-randr exit %s: %s", done.returncode, (done.stderr or "").strip())
        return False
    return True
