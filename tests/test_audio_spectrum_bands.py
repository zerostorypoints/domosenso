"""Host tests of the spectrum band maths (spectrum_bands.h) and publish rule (publish_policy.h),
built with the system C++ compiler.

The headers have no ESPHome or IDF dependency, so the firmware's band edges, normalisation, octave
sums and when a spectrum goes out are checked here without a board.
"""
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
COMPONENT = REPO / "components" / "audio-sensor" / "esphome" / "components" / "audio_spectrum"
FIXTURES = Path(__file__).resolve().parent / "fixtures" / "audio_spectrum"


def _build_and_run(tmp_path, source, args=()):
    exe = tmp_path / source.stem
    build = subprocess.run(["c++", "-std=c++17", "-O2", "-I", str(COMPONENT), str(source), "-o", str(exe)],
                           capture_output=True, text=True)
    assert build.returncode == 0, build.stderr
    run = subprocess.run([str(exe), *map(str, args)], capture_output=True, text=True)
    assert run.returncode == 0, run.stdout + run.stderr
    assert "FAIL" not in run.stdout
    assert "ok " in run.stdout


@pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
def test_band_maths(tmp_path):
    _build_and_run(tmp_path, FIXTURES / "test_bands.cpp")


@pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
def test_publish_policy(tmp_path):
    _build_and_run(tmp_path, FIXTURES / "test_publish_policy.cpp")


@pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
def test_clock_and_frame_grid(tmp_path):
    _build_and_run(tmp_path, FIXTURES / "test_clock_grid.cpp")


@pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
def test_onsets(tmp_path):
    _build_and_run(tmp_path, FIXTURES / "test_onsets.cpp")


@pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
def test_live_frame(tmp_path):
    # Also writes the shared vectors that the relay and the browser client decode.
    vectors = FIXTURES.parent / "live_frame" / "vectors.json"
    _build_and_run(tmp_path, FIXTURES / "test_live_frame.cpp", [vectors])


@pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
def test_decimator(tmp_path):
    _build_and_run(tmp_path, FIXTURES / "test_decimator.cpp")


@pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
def test_bass_frame(tmp_path):
    # Type 2 (SPEC-082 Amendment 3) and section 1a's fine thirds; also writes the shared type 2
    # vectors that the room-modes card's parser decodes.
    vectors = FIXTURES.parent / "live_frame" / "vectors_type2.json"
    _build_and_run(tmp_path, FIXTURES / "test_bass_frame.cpp", [vectors])
    frames = json.loads(vectors.read_text())
    assert len(frames) == 3
    for f in frames:
        raw = bytes.fromhex(f["hex"])
        assert len(raw) == 369 and raw[:4] == b"DS\x01\x02"
        assert f["bins"] == 170 and len(f["mag"]) == 170 and len(f["phase"]) == 170
        assert int.from_bytes(raw[19:27], "little") == f["window_tsf_us"]
        assert int.from_bytes(raw[27:28], "little", signed=True) == f["ref_dbfs"]
        for i in range(170):
            assert f["mag"][i] == raw[29 + i] / 2
            assert abs(f["phase"][i] - int.from_bytes(raw[199 + i:200 + i], "little", signed=True) * 2 * math.pi / 256) < 1e-12
