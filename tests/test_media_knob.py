"""Host tests of the media knob's logic (knob_logic.h), built with the system C++ compiler.

The header has no ESPHome or IDF dependency, so volume counting, the send throttle and the press
timer are checked here without a board.
"""
import re
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
COMPONENT = REPO / "components" / "media-knob" / "esphome" / "components" / "ble_hid_knob"
FIXTURES = Path(__file__).resolve().parent / "fixtures" / "media_knob"


def _build_and_run(tmp_path, source):
    exe = tmp_path / source.stem
    build = subprocess.run(["c++", "-std=c++17", "-O2", "-I", str(COMPONENT), str(source), "-o", str(exe)],
                           capture_output=True, text=True)
    assert build.returncode == 0, build.stderr
    run = subprocess.run([str(exe)], capture_output=True, text=True)
    assert run.returncode == 0, run.stdout + run.stderr
    assert "FAIL" not in run.stdout
    # Every test main() runs reports ok: a test that returns early or is never called shows here.
    total = re.search(r"^total (\d+)$", run.stdout, re.M)
    assert total, run.stdout
    oks = re.findall(r"^ok \S+$", run.stdout, re.M)
    assert len(oks) == int(total.group(1)) > 0, run.stdout


@pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
def test_logic(tmp_path):
    _build_and_run(tmp_path, FIXTURES / "test_logic.cpp")
