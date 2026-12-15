"""Host test of the Wi-Fi outage record (outage_log.h), built with the system C++ compiler."""
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
COMPONENT = REPO / "components" / "audio-sensor" / "esphome" / "components" / "wifi_outage"
FIXTURE = Path(__file__).resolve().parent / "fixtures" / "wifi_outage" / "test_outage_log.cpp"


@pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
def test_outage_log(tmp_path):
    exe = tmp_path / "test_outage_log"
    build = subprocess.run(["c++", "-std=c++17", "-Wall", "-Wextra", "-Werror", "-O2", "-I", str(COMPONENT),
                            str(FIXTURE), "-o", str(exe)], capture_output=True, text=True)
    assert build.returncode == 0, build.stderr
    run = subprocess.run([str(exe)], capture_output=True, text=True)
    assert run.returncode == 0, run.stdout + run.stderr
    assert "FAIL" not in run.stdout
    assert run.stdout.count("ok ") >= 26
