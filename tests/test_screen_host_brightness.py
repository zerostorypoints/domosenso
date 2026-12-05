"""SPEC-064 Amendment 1: the screen's backlight over DDC/CI (components/screen-host/host/screen_agent/brightness.py)."""
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "screen-host" / "host"))
from screen_agent.brightness import level, set_brightness


def test_level_from_the_helper_state():
    assert level("35.0") == 35
    assert level("37.6") == 38
    assert level("150") == 100 and level("-5") == 0
    for state in (None, "unknown", "unavailable", "", "x"):
        assert level(state) is None


class Runner:
    def __init__(self, returncode=0, raises=None):
        self.returncode, self.raises, self.calls = returncode, raises, []

    def __call__(self, args, **kw):
        self.calls.append((args, kw))
        if self.raises:
            raise self.raises
        return subprocess.CompletedProcess(args, self.returncode, "", "Display not found")


def test_writes_vcp_10():
    run = Runner()
    assert set_brightness(40, run=run) is True
    args, kw = run.calls[0]
    assert args == ["ddcutil", "--noverify", "setvcp", "10", "40"]
    assert kw["timeout"] <= 30 and kw["capture_output"]


def test_refusals_are_false():
    assert set_brightness(40, run=Runner(returncode=1)) is False
    assert set_brightness(40, run=Runner(raises=FileNotFoundError("ddcutil"))) is False
    assert set_brightness(40, run=Runner(raises=subprocess.TimeoutExpired("ddcutil", 15))) is False
