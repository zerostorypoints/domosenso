"""SPEC-064: screen-host's agent (components/screen-host/host/screen_agent), what it reports."""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "screen-host" / "host"))
from screen_agent.report import TapLimiter, heartbeat_payload


def test_heartbeat_payload():
    assert heartbeat_payload("unknown", None) == {"screen": "unknown", "output": None, "agent": "0.1.0"}


def test_heartbeat_payload_on():
    assert heartbeat_payload("on", "DP-2")["output"] == "DP-2"


def test_tap_limiter():
    t = TapLimiter(2.0)
    assert t.allow(10.0)
    assert not t.allow(11.0)
    assert t.allow(12.1)
