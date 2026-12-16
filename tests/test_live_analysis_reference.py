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


def make(tmp_path, **kw):
    clock, spawner = Clock(), Spawner(**kw)
    ref = Reference("hw:Loopback,1,0", wall=clock, proc_root=tmp_path, spawn=spawner)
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
