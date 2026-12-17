"""SPEC-095: the reference capture, opened only while the loopback plays, in its format."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components/live-sound/host"))
from live_analysis.reference import Reference, parse_device, playback_params  # noqa: E402

WALL0 = 1_800_000_000.0


def proc_tree(root: Path, state="closed", fmt="S32_LE", rate=44100, channels=2):
    (root / "cards").parent.mkdir(parents=True, exist_ok=True)
    (root / "cards").write_text(" 0 [PCH            ]: HDA-Intel - HDA Intel PCH\n"
                                " 1 [Loopback       ]: Loopback - Loopback\n                      Loopback 1\n")
    sub = root / "card1" / "pcm0p" / "sub0"
    sub.mkdir(parents=True, exist_ok=True)
    if state == "RUNNING":
        (sub / "status").write_text("state: RUNNING\nowner_pid   : 1\n")
        (sub / "hw_params").write_text(f"access: RW_INTERLEAVED\nformat: {fmt}\nsubformat: STD\n"
                                       f"channels: {channels}\nrate: {rate} ({rate}/1)\nperiod_size: 1024\n")
    else:
        (sub / "status").write_text("closed\n")
        (sub / "hw_params").write_text("closed\n")


class FakeProc:
    def __init__(self, params, amp=0.3, hz=440.0):
        self.params, self.amp, self.hz, self.closed, self.n = params, amp, hz, False, 0
        self.pending = 0

    def give(self, seconds):
        self.pending += int(self.params["rate"] * seconds)

    def read(self, nbytes):
        if not self.pending:
            return b""
        rate, ch = self.params["rate"], self.params["channels"]
        n = self.pending
        self.pending = 0
        t = (self.n + np.arange(n)) / rate
        self.n += n
        x = self.amp * np.sin(2 * np.pi * self.hz * t)
        frames = np.repeat(x[:, None], ch, axis=1)
        return (frames * 2 ** 31 * 0.999).astype("<i4").tobytes()

    def close(self):
        self.closed = True


class Spawner:
    def __init__(self, **kw):
        self.made, self.kw = [], kw

    def __call__(self, device, params):
        p = FakeProc(params, **self.kw)
        self.made.append(p)
        return p


class Clock:
    def __init__(self):
        self.t = WALL0

    def __call__(self):
        return self.t


def run(ref, clock, spawner, seconds):
    for _ in range(int(seconds)):
        if spawner.made and not spawner.made[-1].closed:
            spawner.made[-1].give(1.0)
        clock.t += 1.0
        ref.poll(clock.t)


def make(tmp_path, guard_s=None, **kw):
    clock, spawner = Clock(), Spawner(**kw)
    ref = Reference("hw:Loopback,1,0", wall=clock, proc_root=tmp_path, spawn=spawner, guard_s=guard_s)
    return ref, clock, spawner


def test_device_names():
    assert parse_device("hw:Loopback,1,0") == ("Loopback", 1, 0)
    assert parse_device("hw:CARD=Loopback,DEV=1,SUBDEV=0") == ("Loopback", 1, 0)
    assert parse_device("") is None and parse_device(None) is None


def test_playback_params(tmp_path):
    proc_tree(tmp_path, "RUNNING", rate=96000)
    assert playback_params(tmp_path, "Loopback", 0) == {"format": "S32_LE", "rate": 96000, "channels": 2}
    proc_tree(tmp_path, "closed")
    assert playback_params(tmp_path, "Loopback", 0) is None


def test_no_device_is_off(tmp_path):
    ref = Reference(None, proc_root=tmp_path)
    ref.poll(WALL0)
    assert ref.state == "off"


def test_closed_playback_opens_nothing(tmp_path):
    proc_tree(tmp_path, "closed")
    ref, clock, spawner = make(tmp_path)
    run(ref, clock, spawner, 5)
    assert ref.state == "idle" and spawner.made == []


def test_running_playback_opens_with_its_params(tmp_path):
    proc_tree(tmp_path, "RUNNING")
    ref, clock, spawner = make(tmp_path)
    run(ref, clock, spawner, 12)
    assert spawner.made[0].params == {"format": "S32_LE", "rate": 44100, "channels": 2}
    assert ref.state == "live" and ref.rate == 44100
    live = [s for s, c in ref.columns.items() if c is not None]
    assert len(live) >= 3 and all(int(np.argmax(ref.columns[s])) == 9 for s in live)   # 440 Hz: A
    assert ref.music(live[0]) == 1.0 and ref.level_dbfs() is not None


def test_rate_change_reopens(tmp_path):
    proc_tree(tmp_path, "RUNNING")
    ref, clock, spawner = make(tmp_path)
    run(ref, clock, spawner, 8)
    proc_tree(tmp_path, "closed")
    run(ref, clock, spawner, 1)
    proc_tree(tmp_path, "RUNNING", rate=96000)
    before = len([c for c in ref.columns.values() if c is not None])
    run(ref, clock, spawner, 10)
    assert spawner.made[0].closed and spawner.made[-1].params["rate"] == 96000
    assert ref.rate == 96000 and len([c for c in ref.columns.values() if c is not None]) > before


def test_playback_closing_mid_track_goes_idle(tmp_path):
    proc_tree(tmp_path, "RUNNING")
    ref, clock, spawner = make(tmp_path)
    run(ref, clock, spawner, 6)
    proc_tree(tmp_path, "closed")
    run(ref, clock, spawner, 2)
    assert ref.state == "idle" and spawner.made[0].closed


def test_silent_after_10_s_under_minus_60(tmp_path):
    proc_tree(tmp_path, "RUNNING")
    ref, clock, spawner = make(tmp_path, amp=10 ** (-70 / 20) * np.sqrt(2))
    run(ref, clock, spawner, 14)
    assert ref.state == "silent"


# -- final review fixes -----------------------------------------------------------------------
class Mute(FakeProc):
    """arecord that is open but delivers nothing (stalled)."""

    def read(self, nbytes):
        return b""


class Dead(FakeProc):
    """arecord that exits at once (device busy, format refused)."""
    ended = True


def test_open_without_data_turns_silent_not_live(tmp_path):
    proc_tree(tmp_path, "RUNNING")
    clock = Clock()
    ref = Reference("hw:Loopback,1,0", wall=clock, proc_root=tmp_path, spawn=lambda d, p: Mute(p))
    for _ in range(12):
        clock.t += 1.0
        ref.poll(clock.t)
    assert ref.state == "silent" and ref.level_dbfs() is None


def test_level_is_none_once_the_data_stops(tmp_path):
    proc_tree(tmp_path, "RUNNING")
    ref, clock, spawner = make(tmp_path)
    run(ref, clock, spawner, 6)
    assert ref.level_dbfs() is not None
    spawner.made[-1].give = lambda seconds: None          # the stream stalls
    run(ref, clock, spawner, 5)
    assert ref.level_dbfs() is None


def test_a_capture_that_dies_at_once_is_retried_slowly(tmp_path):
    proc_tree(tmp_path, "RUNNING")
    clock, made = Clock(), []

    def spawn(d, p):
        made.append(Dead(p))
        return made[-1]
    ref = Reference("hw:Loopback,1,0", wall=clock, proc_root=tmp_path, spawn=spawn)
    for _ in range(20):
        clock.t += 1.0
        ref.poll(clock.t)
    assert 1 <= len(made) <= 3, len(made)
    assert ref.state == "idle"


def test_arecord_pipe_is_drained_while_nobody_polls(tmp_path):
    """A full pipe makes arecord overrun and drop audio: the reader keeps it empty between polls."""
    import time as _time
    from live_analysis.reference import _Arecord
    out = tmp_path / "count"
    child = (
        "import os,sys,time\n"
        "os.set_blocking(1, False); sent = drop = 0; chunk = b'x' * 10000; t = time.time()\n"
        "while time.time() - t < 1.0:\n"
        "    try:\n"
        "        n = os.write(1, chunk); sent += n; drop += len(chunk) - n\n"
        "    except BlockingIOError:\n"
        "        drop += len(chunk)\n"
        "    time.sleep(0.01)\n"
        f"open({str(out)!r}, 'w').write(f'{{sent}} {{drop}}')\n")
    a = _Arecord("x", {"format": "S16_LE", "rate": 44100, "channels": 2}, cmd=[sys.executable, "-c", child])
    _time.sleep(1.5)
    got = b""
    while True:
        part = a.read(1 << 20)
        if not part:
            break
        got += part
    a.close()
    sent, drop = map(int, out.read_text().split())
    assert drop == 0 and len(got) == sent and sent > 500_000


def test_the_capture_lets_go_within_milliseconds_when_the_player_stops(tmp_path):
    """Roon tears a stream down and sets the next one up (another rate or depth) in the same few ms;
    a capture still open then holds the loopback to the old format and Roon drops the zone
    (seen 2026-12-17: snd_pcm_hw_params_set_rate -22). A guard thread lets go at once."""
    import time as _t
    proc_tree(tmp_path, "RUNNING", rate=48000)
    ref, clock, spawner = make(tmp_path, guard_s=0.002)
    run(ref, clock, spawner, 2)
    assert spawner.made and not spawner.made[0].closed
    proc_tree(tmp_path, "closed")
    deadline = _t.monotonic() + 0.2
    while not spawner.made[0].closed and _t.monotonic() < deadline:
        _t.sleep(0.001)
    assert spawner.made[0].closed                    # without a poll of the analysis
    proc_tree(tmp_path, "RUNNING", rate=44100, fmt="S16_LE")
    run(ref, clock, spawner, 1)                      # let go is not "died": no 10 s wait
    assert spawner.made[-1].params == {"format": "S16_LE", "rate": 44100, "channels": 2}


def test_a_released_capture_is_killed_without_waiting():
    """The guard must not give arecord time to drain: SIGKILL closes the PCM at once."""
    import sys
    from live_analysis.reference import _Arecord
    rec = _Arecord("x", {"format": "S32_LE", "rate": 48000, "channels": 2}, cmd=[sys.executable, "-c",
                   "import signal,time; signal.signal(signal.SIGTERM, signal.SIG_IGN); time.sleep(30)"])
    import time as _t
    _t.sleep(0.3)
    start = _t.monotonic()
    rec.release()
    rec.p.wait(2)
    assert _t.monotonic() - start < 0.5 and rec.p.returncode == -9
