"""SPEC-064: screen-host's agent (components/screen-host/host/screen_agent), reading and switching the output."""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "screen-host" / "host"))
import subprocess
from pathlib import Path

from screen_agent.output import parse_outputs, power_command, set_power

LISTING = (Path(__file__).parent / "fixtures" / "screen-host" / "wlr-randr.txt").read_text()


def fake_run(returncode=0, exc=None):
    calls = []

    def run(cmd, **kwargs):
        calls.append(cmd)
        if exc:
            raise exc
        return subprocess.CompletedProcess(cmd, returncode, "", "")

    run.calls = calls
    return run


def test_parse_wlr_randr():
    assert parse_outputs(LISTING) == ["DP-2"]


def test_parse_disabled_output_is_still_listed():
    assert parse_outputs(LISTING.replace("Enabled: yes", "Enabled: no")) == ["DP-2"]


def test_parse_empty_listing():
    assert parse_outputs("") == []


def test_power_commands():
    assert power_command("DP-2", False) == ["wlr-randr", "--output", "DP-2", "--off"]
    assert power_command("DP-2", True) == ["wlr-randr", "--output", "DP-2", "--on"]


def test_set_power_success():
    run = fake_run()
    assert set_power("DP-2", False, run=run) is True
    assert run.calls == [["wlr-randr", "--output", "DP-2", "--off"]]


def test_set_power_failure_is_false():
    assert set_power("DP-2", False, run=fake_run(returncode=1)) is False


def test_set_power_without_output_is_false():
    run = fake_run()
    assert set_power(None, True, run=run) is False
    assert run.calls == []


def test_set_power_missing_tool_is_false():
    assert set_power("DP-2", True, run=fake_run(exc=FileNotFoundError())) is False


def test_parse_enabled():
    from screen_agent.output import parse_enabled
    assert parse_enabled(LISTING) == {"DP-2": True}
    assert parse_enabled(LISTING.replace("Enabled: yes", "Enabled: no")) == {"DP-2": False}
