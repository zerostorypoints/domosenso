"""The audio-sensor measuring tool (SPEC-082 Amendment 1): band maths equal to the firmware's,
stimuli, the WAV server, the calibration file, board discovery, and a calibration run against a
fake Home Assistant, a fake reference microphone and fake board spectra."""
import importlib.util
import io
import json
import math
import re
import sys
import time
import urllib.request
import wave
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

REPO = Path(__file__).resolve().parent.parent
TOOL = REPO / "components" / "audio-sensor" / "measure" / "room_measure.py"
spec = importlib.util.spec_from_file_location("room_measure", TOOL)
rm = importlib.util.module_from_spec(spec)
sys.modules["room_measure"] = rm  # dataclasses look their module up
spec.loader.exec_module(rm)


def test_band_centres_match_firmware_and_cards():
    header = (REPO / "components/audio-sensor/esphome/components/audio_spectrum/spectrum_bands.h").read_text()
    block = re.search(r"BAND_CENTRES\[NUM_BANDS\] = \{(.*?)\};", header, re.S).group(1)
    firmware = [float(v.rstrip("f")) for v in re.findall(r"[\d.]+f?", block)]
    cards = (REPO / "components/audio-sensor/cards/lib/sources.js").read_text()
    js = [float(v) for v in re.search(r"THIRD_OCTAVE = \[(.*?)\]", cards).group(1).split(",")]
    assert firmware == js == [float(c) for c in rm.BAND_CENTRES]
    edges = rm.band_edges()
    assert edges[rm.BAND_ONE_KHZ][0] == pytest.approx(1000 * 2 ** (-1 / 6))
    for (lo, hi), (lo2, _) in zip(edges, edges[1:]):
        assert hi == pytest.approx(lo2)


@pytest.mark.parametrize("freq,band", [(1000.0, 17), (25.0, 1), (20.0, 0), (125.0, 8), (8000.0, 26)])
def test_sine_lands_in_its_band(freq, band):
    t = np.arange(rm.FS * 6) / rm.FS
    amp = 0.1
    x = amp * np.sin(2 * np.pi * freq * t)
    ms = rm.band_mean_squares(x)
    levels = rm.db(ms)
    assert levels[band] == pytest.approx(10 * np.log10(amp ** 2 / 2), abs=0.2)
    others = np.delete(levels, band)
    assert np.max(others) < levels[band] - 25


def test_pink_noise_is_equal_per_third_and_at_level():
    x = rm.pink_noise(40, rms_dbfs=-20, fade=0)
    assert 10 * np.log10(np.mean(x ** 2)) == pytest.approx(-20, abs=0.01)
    levels = rm.db(rm.band_mean_squares(x))[1:30]
    assert np.max(levels) - np.min(levels) < 1.5
    assert np.std(levels) < 0.4


def test_wav_is_16_bit_stereo_48k():
    body = rm.wav_bytes(rm.tone(1000, 0.5))
    with wave.open(io.BytesIO(body)) as w:
        assert (w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()) == (2, 2, 48000, 24000)


def test_server_answers_ranges_and_hides_other_paths():
    body = bytes(range(256)) * 10
    with rm.StimulusServer(body, host="127.0.0.1") as server:
        with urllib.request.urlopen(urllib.request.Request(server.url, headers={"Range": "bytes=10-19"})) as r:
            assert r.status == 206 and r.read() == body[10:20]
            assert r.headers["Content-Range"] == f"bytes 10-19/{len(body)}"
        with urllib.request.urlopen(server.url) as r:
            assert r.status == 200 and r.read() == body
        with pytest.raises(urllib.error.HTTPError) as err:
            urllib.request.urlopen(server.url.rsplit("/", 1)[0] + "/other.wav")
        assert err.value.code == 404
    assert len(server.path) > 30


def test_cal_file():
    text = '"Sens Factor =-1.378dB, SERNO: 7000001"\n10.054\t-3.2\n1000\t0.0\n20000 1.5 12.0\n'
    cal = rm.parse_cal_file(text)
    assert cal.sens_factor == -1.378
    assert list(cal.freqs) == [10.054, 1000, 20000]
    gain = cal.bin_power_gain(65536)
    f = np.fft.rfftfreq(65536, 1 / rm.FS)
    assert gain[np.argmin(abs(f - 1000))] == pytest.approx(1.0, abs=0.01)
    assert 10 * np.log10(gain[np.argmin(abs(f - 20000))]) == pytest.approx(-1.5, abs=0.05)
    with pytest.raises(ValueError):
        rm.parse_cal_file("nothing here")


STATES = [
    {"entity_id": "sensor.lounge_spl_offset", "state": "95.0",
     "attributes": {"component": "audio-sensor", "label": "Lounge · centre", "spectrum": "sensor.lounge_spectrum",
                    "calibrated": "True"}},
    {"entity_id": "sensor.lounge_left_spl_offset", "state": "0.0",
     "attributes": {"component": "audio-sensor", "label": "Lounge · left", "spectrum": "sensor.lounge_left_spectrum"}},
    {"entity_id": "sensor.music_spl_offset", "state": "95.0", "attributes": {"component": "audio-sensor"}},
    {"entity_id": "sensor.other", "state": "1", "attributes": {}},
]


def test_discovery_and_selection():
    boards = rm.discover_boards(STATES)
    assert [b.label for b in boards] == ["Lounge · centre", "Lounge · left"]
    assert boards[1].helper == "input_number.lounge_left_spl_offset"
    assert rm.select_boards(boards, ["left"]) == [boards[1]]
    assert rm.select_boards(boards, ["sensor.lounge_spectrum"]) == [boards[0]]
    with pytest.raises(ValueError):
        rm.select_boards(boards, ["Lounge"])


def test_parse_spectrum():
    assert rm.parse_spectrum(",".join(["-80.0"] * 31)) == [-80.0] * 31
    assert rm.parse_spectrum("-80,-81") is None
    assert rm.parse_spectrum("unavailable") is None


# ---- A calibration run against fakes ----

PINK = rm.pink_noise(12, rms_dbfs=-30, fade=0, seed=7)
REF_DB = rm.db(rm.band_mean_squares(PINK))
QUIET_DBFS = -100.0


class FakeHA(rm.HomeAssistant):
    def __init__(self):
        super().__init__("http://ha.invalid:8123", "token")

    def states(self):
        return STATES

    def call(self, domain, service, data):
        self.calls.append((domain, service, data))


class FakeRecorder:
    name = "Fake UMIK"

    def __init__(self, device):
        self.peak_dbfs = -30.0
        rng = np.random.default_rng(3)
        quiet = rng.standard_normal(int(rm.FS * 1.5)) * 10 ** (QUIET_DBFS / 20)
        self._audio = np.concatenate([quiet, PINK, quiet])

    def __enter__(self):
        self.start_time = time.time()
        return self

    def __exit__(self, *exc):
        pass

    def _now(self):
        return max(0, int((time.time() - self.start_time) * rm.FS))

    @property
    def level_dbfs(self):  # the last 0.1 s, like the real recorder
        x = self._audio[max(0, self._now() - 4800):self._now()]
        return float(rm.db(np.mean(x ** 2))) if x.size else -math.inf

    def audio(self):
        # During the silence, what was recorded so far; afterwards all of it, because the fake's
        # noise is stamped ahead of time (a real run lasts as long as the noise).
        n = self._now()
        return self._audio[:n] if n < int(rm.FS * 1.5) else self._audio


def make_listener_factory(recorders, board_shift):
    class FakeListener:
        def __init__(self, entities):
            self.entities = entities
            self.frames = []

        def __exit__(self, *exc):
            pass

        def __enter__(self):
            # Stamped ahead of time on the recorder's clock: the run reads them before exit.
            t0 = recorders[0].start_time
            for ent in self.entities:
                for k in range(15):  # 0.1 s apart in the quiet part
                    self.frames.append((t0 + 0.1 * k, ent, [-110.0] * 31))
                for k in range(60):  # pink from 1.5 s to 13.5 s, a frame every 0.2 s
                    self.frames.append((t0 + 1.5 + 0.2 * k, ent, list(REF_DB - board_shift[ent])))
            return self

    return FakeListener


def run_calibrate(tmp_path, **extra):
    recorders = []

    def make_recorder(device):
        r = FakeRecorder(device)
        recorders.append(r)
        return r

    shift = np.full(31, 23.0)
    shift_left = shift.copy()
    shift_left[5] += 2.0  # the left board reads 63 Hz 2 dB low
    board_shift = {"sensor.lounge_spectrum": shift, "sensor.lounge_left_spectrum": shift_left}
    ha = FakeHA()
    session = rm.Session(ha, "media_player.fake", "127.0.0.1", make_recorder=make_recorder,
                         make_listener=make_listener_factory(recorders, board_shift))
    args = SimpleNamespace(boards=["left"], cal=None, anchor=None, reference="UMIK",
                           reference_spl_offset=None, seconds=0.2, silence=1.2, latency=0.0,
                           level=-20.0, max_spl=90.0)
    vars(args).update(extra)
    return ha, rm.calibrate(session, args)


def test_calibrate_with_a_given_reference_offset(tmp_path):
    ha, report = run_calibrate(tmp_path, reference_spl_offset=100.0)
    assert [c[1] for c in ha.calls] == ["play_media", "media_stop"]
    assert ha.calls[0][2]["media_content_id"].startswith("http://127.0.0.1:")
    (left,) = report["boards"]
    assert left["frames"] > 30
    # SPL = board dBFS + 123 (100 for the reference + the 23 dB the board reads lower).
    assert left["broadband_offset_db"] == pytest.approx(123.0, abs=0.1)
    # The fake boards read the whole 12 s of noise, the reference only its 6 s plateau: a 15 Hz wide
    # band of noise varies about 0.5 dB between the two (in a real run both hear the same seconds).
    assert left["band_offsets_db"][5] == pytest.approx(2.0, abs=0.7)
    assert abs(left["band_offsets_db"][17]) < 0.4
    json.dumps(report)


def test_calibrate_anchored_on_a_calibrated_board(tmp_path):
    ha, report = run_calibrate(tmp_path, anchor="centre")
    assert report["reference_offset_source"] == "anchor Lounge · centre"
    by = {b["label"]: b for b in report["boards"]}
    # The centre board already reads right with 95: the left one, 23 dB lower like it, gets 95 too.
    assert by["Lounge · centre"]["broadband_offset_db"] == pytest.approx(95.0, abs=0.05)
    assert by["Lounge · left"]["broadband_offset_db"] == pytest.approx(95.0, abs=0.1)


def test_an_estimated_offset_is_no_anchor(tmp_path):
    with pytest.raises(RuntimeError, match="not calibrated"):
        run_calibrate(tmp_path, anchor="left")


def test_apply_writes_only_absolute_offsets(tmp_path):
    ha, report = run_calibrate(tmp_path)
    assert report["reference_offset_source"] == "relative"
    with pytest.raises(RuntimeError):
        rm.apply_offsets(ha, report)
    ha2, report2 = run_calibrate(tmp_path, reference_spl_offset=100.0)
    rm.apply_offsets(ha2, report2)
    assert ha2.calls[2:4] == [
        ("input_number", "set_value",
         {"entity_id": "input_number.lounge_left_spl_offset", "value": report2["boards"][0]["broadband_offset_db"]}),
        ("input_boolean", "turn_on", {"entity_id": "input_boolean.lounge_left_spl_calibrated"})]
    assert ha2.calls[4][2]["entity_id"] == "input_text.lounge_left_spl_note"


def test_guard_stops_playback_on_clipping(tmp_path, capsys):
    ha = FakeHA()
    session = rm.Session(ha, "media_player.fake", "127.0.0.1")
    with pytest.raises(RuntimeError, match="clipping"):
        rm.play(session, rm.wav_bytes(rm.tone(1000, 0.1)), 5, guard=lambda: "reference clipping")
    assert [c[1] for c in ha.calls] == ["play_media", "media_stop"]


def test_plateau_trims_the_fades():
    levels = np.concatenate([np.full(20, -90.0), np.full(100, -30.0), np.full(20, -90.0)])
    assert rm.plateau(levels, 0.1, -90.0) == pytest.approx((5.0, 9.0))
    assert rm.plateau(np.full(50, -90.0), 0.1, -90.0) is None


class NoStopHA(FakeHA):
    """A UPnP renderer as Home Assistant's DLNA integration may offer it: no stop, no pause."""

    def states(self):
        return STATES + [{"entity_id": "media_player.fake", "state": "idle",
                          "attributes": {"supported_features": 512 | 16384}}]


def test_a_player_without_stop_gets_a_silent_clip(capsys):
    ha = NoStopHA()
    session = rm.Session(ha, "media_player.fake", "127.0.0.1", sleep=lambda s: None)
    rm.play(session, rm.wav_bytes(rm.tone(1000, 0.1)), 0.05)
    assert [c[1] for c in ha.calls] == ["play_media", "play_media"]
    assert ha.calls[0][2]["media_content_id"] != ha.calls[1][2]["media_content_id"]
    assert "(silence;" in capsys.readouterr().out


def test_a_failing_stop_does_not_hide_the_guard_reason(capsys):
    class BrokenStopHA(FakeHA):
        def call(self, domain, service, data):
            super().call(domain, service, data)
            if service == "media_stop":
                raise OSError("HTTP Error 500")

    ha = BrokenStopHA()
    session = rm.Session(ha, "media_player.fake", "127.0.0.1", sleep=lambda s: None)
    with pytest.raises(RuntimeError, match="clipping"):
        rm.play(session, rm.wav_bytes(rm.tone(1000, 0.1)), 5, guard=lambda: "reference clipping")
    # media_stop failed, so the silent clip ended the noise instead.
    assert [c[1] for c in ha.calls] == ["play_media", "media_stop", "play_media"]


def test_volume_advice():
    assert rm.volume_advice(8, {"a": 30.0}, -20).startswith("LOUDER")
    assert rm.volume_advice(40, {"a": 12.0, "b": None}, -20).startswith("LOUDER")
    assert "weakest board a +12 dB" in rm.volume_advice(40, {"a": 12.0, "b": None}, -20)
    assert "no data from b" in rm.volume_advice(40, {"a": 12.0, "b": None}, -20)
    assert rm.volume_advice(20, {"a": 30.0}, -20).startswith("a bit louder")
    assert rm.volume_advice(30, {"a": 28.0}, -20).startswith("GOOD")
    assert rm.volume_advice(30, {"a": 28.0}, -4).startswith("TOO LOUD")
    assert rm.volume_advice(30, {"a": 28.0}, -20, spl=88, max_spl=90).startswith("TOO LOUD")
    assert rm.volume_advice(1, {"a": None}, -60).startswith("no noise heard yet")


def test_calibrate_advises_on_the_volume_then_measures(tmp_path, capsys):
    ha, report = run_calibrate(tmp_path, reference_spl_offset=100.0, adjust=2.5)
    lines = capsys.readouterr().out.splitlines()
    adjust = [ln for ln in lines if ln.startswith("adjust ")]
    assert adjust[0].startswith("adjust 2.5 s")
    assert any(ln.startswith("adjust GOOD") for ln in adjust[1:])
    assert any(ln.startswith("measure 0.2 s: hold the volume") for ln in lines)
    (left,) = report["boards"]
    assert left["broadband_offset_db"] == pytest.approx(123.0, abs=0.2)


def test_apply_puts_a_relative_run_on_the_spl_scale(tmp_path, capsys):
    _, report = run_calibrate(tmp_path)
    assert report["reference_offset_source"] == "relative"
    path = tmp_path / "calibration.json"
    path.write_text(json.dumps(report))
    out = tmp_path / "abs.json"
    assert rm.main(["apply", str(path), "--meter-spl", "80", "--out", str(out)]) == 0
    absolute = json.loads(out.read_text())
    k = 80 - report["reference_level_dbfs"]
    assert absolute["reference_offset_db"] == pytest.approx(k, abs=0.01)
    (left,) = absolute["boards"]
    assert left["broadband_offset_db"] == pytest.approx(report["boards"][0]["broadband_offset_db"] + k, abs=0.01)
    assert "plan input_number.lounge_left_spl_offset 0.0 -> " in capsys.readouterr().out
    with pytest.raises(RuntimeError, match="already absolute"):
        rm.make_absolute(absolute, 80)
    ha = FakeHA()
    rm.apply_offsets(ha, absolute)  # absolute now: --write is allowed
    assert ha.calls[0][2]["value"] == left["broadband_offset_db"]


def test_apply_writes_the_band_offsets_when_the_helper_exists(tmp_path, capsys):
    class BandsHA(FakeHA):
        def states(self):
            return STATES + [{"entity_id": "input_text.lounge_left_band_offsets", "state": "", "attributes": {}}]

    _, report = run_calibrate(tmp_path, reference_spl_offset=100.0)
    ha = BandsHA()
    rm.apply_offsets(ha, report)
    domain, service, data = ha.calls[0]
    assert (domain, service, data["entity_id"]) == ("input_text", "set_value", "input_text.lounge_left_band_offsets")
    values = data["value"].split(",")
    assert len(values) == 31 and len(data["value"]) <= 255
    assert float(values[5]) == pytest.approx(2.0, abs=0.7)   # the left board's 63 Hz reads 2 dB low
    assert [c[1] for c in ha.calls[1:]] == ["set_value", "turn_on", "set_value"]
    # Without the helper (audio-sensor not rendered yet) the band offsets are skipped, said so.
    ha2 = FakeHA()
    rm.apply_offsets(ha2, report)
    assert "skip input_text.lounge_left_band_offsets" in capsys.readouterr().out
    assert ha2.calls[0][2]["entity_id"] == "input_number.lounge_left_spl_offset"


def test_band_offsets_csv():
    assert rm.band_offsets_csv([None, -0.04, 12.345] + [0] * 28).startswith("0.0,0.0,12.3,0.0")
    assert len(rm.band_offsets_csv([-17.55] * 31)) <= 186
    with pytest.raises(ValueError):
        rm.band_offsets_csv([0] * 30)
