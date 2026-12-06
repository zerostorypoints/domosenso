"""SPEC-064: screen-host's agent (components/screen-host/host/screen_agent), the saved screen state."""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "screen-host" / "host"))
from screen_agent.state import load_state, save_state


def test_missing_state_means_on(tmp_path):
    assert load_state(tmp_path / "state") == "on"


def test_corrupt_state_means_on(tmp_path):
    (tmp_path / "state").write_text("bright")
    assert load_state(tmp_path / "state") == "on"


def test_state_round_trip(tmp_path):
    save_state(tmp_path / "state", "off")
    assert load_state(tmp_path / "state") == "off"


def test_state_tolerates_newline(tmp_path):
    (tmp_path / "state").write_text("off\n")
    assert load_state(tmp_path / "state") == "off"


def test_undecodable_state_means_on(tmp_path):
    (tmp_path / "state").write_bytes(b"\xff\xfe")
    assert load_state(tmp_path / "state") == "on"
