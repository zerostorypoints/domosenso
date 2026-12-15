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
    # Also writes the shared vectors that the relay and the browser client decode: vectors.json an
    # older board's 66-byte type 1, vectors_type1_chroma.json the 78-byte one (SPEC-092 §3a).
    vectors = FIXTURES.parent / "live_frame" / "vectors.json"
    chroma = FIXTURES.parent / "live_frame" / "vectors_type1_chroma.json"
    bias = tmp_path / "chroma_v2_bias.json"
    _build_and_run(tmp_path, FIXTURES / "test_live_frame.cpp", [vectors, chroma, bias])
    old, new = json.loads(vectors.read_text()), json.loads(chroma.read_text())
    assert [len(bytes.fromhex(v["hex"])) for v in old] == [66, 66, 66]
    assert [len(bytes.fromhex(v["hex"])) for v in new] == [78, 78, 78]
    for o, n in zip(old, new):
        assert n["hex"].startswith(o["hex"])
    assert new[0]["chroma"] == [255] * 12 and new[2]["chroma"][0] == 254
    # The analysis divides v2 chroma by the v2 map's bias: its table is this test's measurement.
    import sys
    sys.path.insert(0, str(REPO / "components" / "live-sound" / "host"))
    from live_analysis.harmony import BOARD_MAP_BIAS_V2
    measured = json.loads(bias.read_text())["bias"]
    assert max(abs(a - b) for a, b in zip(measured, BOARD_MAP_BIAS_V2)) < 0.03, measured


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
        assert len(raw) == 439 and raw[:4] == b"DS\x01\x02"
        assert raw[28] == 205
        assert f["bins"] == 205 and len(f["mag"]) == 205 and len(f["phase"]) == 205
        assert int.from_bytes(raw[19:27], "little") == f["window_tsf_us"]
        assert int.from_bytes(raw[27:28], "little", signed=True) == f["ref_dbfs"]
        for i in range(205):
            assert f["mag"][i] == raw[29 + i] / 2
            assert abs(f["phase"][i] - int.from_bytes(raw[234 + i:235 + i], "little", signed=True) * 2 * math.pi / 256) < 1e-12


@pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
def test_decay_fit(tmp_path):
    # Type 3, blind decay (SPEC-082 Amendment 3); also writes the shared type 3 vectors that the
    # browser parser decodes.
    vectors = FIXTURES.parent / "live_frame" / "vectors_type3.json"
    _build_and_run(tmp_path, FIXTURES / "test_decay_fit.cpp", [vectors])
    frames = json.loads(vectors.read_text())
    assert len(frames) == 4
    for f in frames:
        raw = bytes.fromhex(f["hex"])
        assert len(raw) == 35 and raw[:4] == b"DS\x01\x03"
        assert int.from_bytes(raw[5:7], "little") == f["seq"]
        assert int.from_bytes(raw[7:15], "little", signed=True) == f["grid"]
        assert raw[19] == f["kind"] and raw[20] == f["index"]
        assert int.from_bytes(raw[21:29], "little") == f["start_tsf_us"]
        assert int.from_bytes(raw[29:31], "little") == f["edt_ms"]
        assert int.from_bytes(raw[31:33], "little") == f["t20_ms"]
        assert abs(raw[33] / 255 - f["r2"]) < 1e-12
        assert raw[34] == f["range_db"]
    # The firmware sends octaves only: kind 1 (a type-2 bin) is reserved, no board sends it
    # (SPEC-082 Amendment 3). The last vector is one, built by hand for decoders and marked so.
    assert [f["kind"] for f in frames] == [0, 0, 0, 1]
    assert [f.get("reserved") for f in frames] == [None, None, None, "decoder test only"]
    assert frames[1]["t20_ms"] == 0 and frames[1]["grid"] == -1 and frames[1]["start_tsf_us"] == 0
    # Octave index 0-10 is 16 Hz-16 kHz (6 = 1 kHz; 0 and 10 only from the IM73D122 board).
    assert [f["index"] for f in frames[:3]] == [6, 0, 10]
    assert frames[3]["index"] == 205


@pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
def test_levels(tmp_path):
    # Type 4, levels and background (SPEC-082 Amendment 3); also writes the shared type 4 vectors
    # that the browser parser decodes.
    vectors = FIXTURES.parent / "live_frame" / "vectors_type4.json"
    _build_and_run(tmp_path, FIXTURES / "test_levels.cpp", [vectors])
    frames = json.loads(vectors.read_text())
    assert len(frames) == 3
    names = ["laeq", "lceq", "lcpeak", "crest", "loudness", "l90", "hum50", "hum100", "hum150"]
    for f in frames:
        raw = bytes.fromhex(f["hex"])
        assert len(raw) == 41 and raw[:4] == b"DS\x01\x04"
        assert int.from_bytes(raw[5:7], "little") == f["seq"]
        assert int.from_bytes(raw[7:15], "little", signed=True) == f["grid"]
        assert int.from_bytes(raw[15:19], "little") == f["send_tsf"]
        for i, name in enumerate(names):
            v = int.from_bytes(raw[19 + 2 * i:21 + 2 * i], "little", signed=True)
            assert f[name] == (None if v == -32768 else round(v / 10, 1)), name
        assert int.from_bytes(raw[37:39], "little") == f["clips"]
        assert int.from_bytes(raw[39:41], "little", signed=True) / 10 == f["spl_offset"]
    assert frames[1]["grid"] == -1 and frames[1]["hum50"] is None and frames[1]["spl_offset"] == 0
    assert frames[2]["clips"] == 65535 and frames[2]["spl_offset"] == -3.5
