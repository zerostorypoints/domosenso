"""SPEC-092 §1-§2: the track landscape on synthetic type-1 frames."""
import base64
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"))
from live_analysis import landscape as ls
from live_analysis.feed import Message
from live_analysis.harmony import chroma_from_chars
from live_analysis.landscape import GROUPS, OUT_MAX, Landscape, loudness_range

MAC = "aa:bb:cc:00:00:07"
WALL0 = 1_800_000_000.0                # a multiple of 4 s: column edges fall on whole seconds
FPS = 23.4


class FakeTempo:
    """The tempo module as the landscape reads it: the chosen board, its music gate, the beat."""

    def __init__(self, locked=False, bpm=120.0):
        self.chosen = MAC
        self.boards = {MAC: object()}
        self.on = True
        self.state = "locked" if locked else "searching"
        self.period = 46.875 if locked else None
        self.beat_index = 0
        self.bpm = bpm if locked else None

    def music(self, mac, now_s):
        return self.on and mac == self.chosen

    def results(self):
        return {"bpm": self.bpm, "state": self.state}


class Clock:
    def __init__(self, t=WALL0):
        self.t = t

    def __call__(self):
        return self.t


def triad(root, minor):
    c = np.zeros(12)
    c[[root % 12, (root + (3 if minor else 4)) % 12, (root + 7) % 12]] = 1.0
    return c


def frame(bands=-40.0, chroma=None, old=False, mac=MAC):
    """A type-1 message: 31 band levels in dBFS (one value for all), no onsets, and 12 chroma bytes
    (shares of `chroma`; 255s without it), or none for an older board (`old`)."""
    db = np.broadcast_to(np.asarray(bands, dtype=float), (31,))
    body = bytes(min(255, max(0, round(-v * 2))) for v in db) + bytes(16)
    if not old:
        if chroma is None:
            body += bytes([255] * 12)
        else:
            c = np.asarray(chroma, dtype=float)
            c = c / c.sum()
            body += bytes(min(254, round(v * 254 * 4)) for v in c)
    return Message(mac, 0.0, 30_000, 1, 1, 0, 0, body)


def play(land, clock, seconds, start=0.0, bands=lambda t: -40.0, chroma=lambda t: None, old=False, gap=None):
    """Frames at 23.4/s from `start` for `seconds`, a tick each second; `gap(t)` true: no frame."""
    n = int(seconds * FPS)
    t = start
    for i in range(n):
        t = start + i / FPS
        clock.t = WALL0 + t
        if gap is None or not gap(t):
            land.on_message(frame(bands(t), chroma(t), old), t)
        if i % 23 == 0:
            land.tick(t)
    clock.t = WALL0 + t + 1.0
    land.tick(t + 1.0)
    return t + 1.0


def make(**kw):
    clock = Clock()
    tempo = FakeTempo(**kw)
    return Landscape(tempo, wall=clock), clock, tempo


def cells(res):
    raw = base64.b64decode(res["cells"])
    assert len(raw) == res["columns"] * len(GROUPS)
    return np.frombuffer(raw, dtype=np.uint8).reshape(res["columns"], len(GROUPS)) * 0.5 - 90.0


def test_columns_every_2_s_merged_to_4_s():
    land, clock, _ = make()
    play(land, clock, 20.0)
    assert [c.slot for c in land.columns] == list(range(int(WALL0 // 2), int(WALL0 // 2) + 10))
    r = land.results(0)
    assert r["column_s"] == 4 and r["columns"] == 5
    assert r["until"] == "2027-01-15T08:00:20+00:00"
    assert len(r["bands_hz"]) == 24 and r["bands_hz"][12] == 1000
    assert r["music"] == [1.0] * 5 and r["bpm"] == [None] * 5
    assert r["harmony"] == "ok" and r["volume_steps"] == [] and r["volume_level"] is None


def test_cells_round_trip_and_bands_merge():
    """One third octave at a time: each lands in its own group, a pair's half 3 dB under it."""
    db = np.full(31, -127.5)
    db[17] = -40.0                    # 1 kHz alone
    db[0] = -50.0                     # 20 Hz: half of the 20-25 Hz pair
    db[29] = -60.0                    # 16 kHz: a third of 12.5-20 kHz
    land, clock, _ = make()
    play(land, clock, 8.0, bands=lambda t: db)
    c = cells(land.results(0))[0]
    assert abs(c[12] - (-40.0)) <= 0.5
    assert abs(c[0] - (-53.0)) <= 0.5
    assert abs(c[23] - (-64.8)) <= 0.5
    assert c[5] == -90.0              # 200 Hz: below the floor reads 0


def test_flat_bands_read_back_and_loudness_is_k_weighted():
    land, clock, _ = make()
    play(land, clock, 12.0, bands=lambda t: -40.0)
    r = land.results(0)
    assert np.all(np.abs(cells(r) - (-40.0)) <= 0.5)
    # 31 bands at -40 sum to -25.1 dBFS; K-weighting adds about 1 dB on balance
    assert all(-25.5 < v < -22.5 for v in r["loudness"]), r["loudness"]


def test_a_pause_is_a_gap():
    land, clock, _ = make()
    play(land, clock, 40.0, gap=lambda t: 12.0 <= t < 28.0)
    r = land.results(0)
    assert r["columns"] == 10
    assert r["music"][3:7] == [0.0] * 4 and r["loudness"][3:7] == [None] * 4
    assert np.all(cells(r)[3:7] == -90.0)
    assert r["music"][:3] == [1.0] * 3 and r["music"][7:] == [1.0] * 3


def test_music_gate_closed_writes_no_column():
    land, clock, tempo = make()
    tempo.on = False
    play(land, clock, 10.0)
    assert not land.columns and land.results(0)["columns"] == 0


def test_the_ring_keeps_15_minutes():
    land, clock, _ = make()
    end = play(land, clock, 16 * 60.0, bands=lambda t: -40.0 - (t // 60))
    assert len(land.columns) <= 450
    assert land.columns[0].start >= WALL0 + end - 1.0 - 900.0
    r = land.results(0)
    assert r["columns"] == OUT_MAX
    # the newest column holds the 16th minute's level
    assert abs(cells(r)[-1][12] - (-55.0)) <= 0.5


def test_225_columns_stay_under_16_kb():
    """Worst case: every column full, every value at its longest."""
    land, clock, tempo = make(locked=True, bpm=118.4)
    rng = np.random.default_rng(2)
    play(land, clock, 15 * 60.0, bands=lambda t: -40.0 - 20 * rng.random(31),
         chroma=lambda t: triad(int(t // 7) % 12, int(t // 13) % 2 == 1) + 0.3 * rng.random(12))
    land.steps = [{"at": WALL0 + 60.0 * i, "db": -3.5} for i in range(10)]
    r = land.results(0)
    r["age_ms"] = 12345
    assert r["columns"] == OUT_MAX
    size = len(json.dumps(r, separators=(",", ":")))
    assert size < 16384, size
    assert len(r["chroma"]) == OUT_MAX * 12


def test_older_board_gives_no_chroma():
    land, clock, _ = make(locked=True)
    play(land, clock, 60.0, old=True)
    r = land.results(0)
    assert r["harmony"] == "no_chroma"
    assert set(r["key"]) == {None} and set(r["chord"]) == {None}
    assert r["chroma"] == "A" * 12 * r["columns"]


def test_column_chroma_and_key():
    land, clock, _ = make()
    c_major = triad(0, False) * 2 + triad(5, False) + triad(7, False)
    from live_analysis.harmony import BOARD_MAP_BIAS, combine
    sent = c_major * BOARD_MAP_BIAS                          # as the board's map sends it
    play(land, clock, 60.0, chroma=lambda t: sent)
    r = land.results(0)
    got = chroma_from_chars(r["chroma"])
    assert len(got) == r["columns"]
    wire = np.array([min(254, round(v * 254 * 4)) for v in sent / sent.sum()]) / 1016.0
    want = combine(wire, None)
    assert np.all(np.abs(got[-1] - np.minimum(want, 0.5)) <= 0.5 / 126 + 0.005)
    assert r["key"][-1] == 0 and r["chord"][-1] == 0


# -- volume steps (SPEC-092 §2) ---------------------------------------------------------------

def music_bands(rng):
    """Music-like bands: a spectrum falling with frequency; each band wanders on its own (instruments
    come and go), the whole swells by ±1 dB over four minutes, and every frame is a few dB off."""
    shape = -30.0 - 0.8 * np.arange(31)
    phase = rng.random(31) * 2 * np.pi
    period = 15.0 + 30.0 * rng.random(31)

    def bands(t):
        own = 2.0 * np.sin(2 * np.pi * t / period + phase)
        swell = 1.0 * np.sin(2 * np.pi * t / 240.0)
        return shape + own + swell + 2.0 * rng.standard_normal(31)
    return bands


def test_a_volume_step_is_measured_and_taken_out():
    rng = np.random.default_rng(11)
    music = music_bands(rng)
    plain, c1, _ = make()
    play(plain, c1, 120.0, bands=music)
    base = plain.results(0)

    rng = np.random.default_rng(11)
    music = music_bands(rng)
    land, clock, _ = make()
    land.volume(0.40)
    play(land, clock, 60.0, bands=music)
    clock.t = WALL0 + 60.0
    land.volume(0.55)
    play(land, clock, 60.0, start=60.0, bands=lambda t: music(t) + 6.0)
    r = land.results(0)
    assert len(r["volume_steps"]) == 1
    step = r["volume_steps"][0]
    assert abs(step["db"] - 6.0) <= 0.5, step
    assert step["at"] == "2027-01-15T08:01:00+00:00"
    assert r["volume_level"] == 0.55
    assert loudness_range(r["loudness"], r["music"]) == loudness_range(base["loudness"], base["music"])
    assert np.abs(cells(r)[-5:] - cells(base)[-5:]).max() <= 1.0, "later cells read as if the volume had stayed"


def test_a_crescendo_without_a_volume_event_is_not_touched():
    rng = np.random.default_rng(12)
    music = music_bands(rng)
    land, clock, _ = make()
    play(land, clock, 120.0, bands=lambda t: music(t) + 12.0 * t / 120.0)
    r = land.results(0)
    assert r["volume_steps"] == []
    assert loudness_range(r["loudness"], r["music"]) >= 8      # 10th-95th percentile of a 12 dB rise


def test_changes_within_3_s_merge_into_one_step():
    rng = np.random.default_rng(13)
    music = music_bands(rng)
    land, clock, _ = make()
    play(land, clock, 30.0, bands=music)
    for k, (dt, level, db) in enumerate([(0.0, 0.42, 2.0), (1.0, 0.46, 4.0), (2.0, 0.50, 6.0)]):
        clock.t = WALL0 + 30.0 + dt
        land.volume(level)
        play(land, clock, 1.0, start=30.0 + dt, bands=lambda t, d=db: music(t) + d)
    play(land, clock, 30.0, start=33.0, bands=lambda t: music(t) + 6.0)
    steps = land.results(0)["volume_steps"]
    assert len(steps) == 1 and abs(steps[0]["db"] - 6.0) <= 0.7, steps
    assert steps[0]["at"] == "2027-01-15T08:00:30+00:00"


def test_a_step_against_the_knob_is_not_taken():
    rng = np.random.default_rng(14)
    music = music_bands(rng)
    land, clock, _ = make()
    land.volume(0.5)
    play(land, clock, 30.0, bands=music)
    land.volume(0.6)                              # up, while the music drops 8 dB
    play(land, clock, 30.0, start=30.0, bands=lambda t: music(t) - 8.0)
    assert land.results(0)["volume_steps"] == []


def test_volume_level_is_checked():
    land, _, _ = make()
    assert land.volume(0.3) == (True, "measuring")
    assert land.volume(1.5)[0] is False and land.volume(float("nan"))[0] is False


def test_a_track_start_is_checked_kept_and_pruned_with_the_ring():
    """Home Assistant reports a track's start (wall seconds); the tracker starts again there."""
    land, clock, _ = make()
    now = clock()
    assert land.track(now - 3.0) == (True, "start")
    assert land.track(float("nan"))[0] is False and land.track(now + 60)[0] is False
    assert land.track(now - ls.RING_S - 10)[0] is False
    assert land.track(now - 3.0) == (True, "start") and land.starts == [now - 3.0]   # once
    clock.t += ls.RING_S + 10
    land.tick(0)
    assert land.starts == []


def test_the_tracker_gets_the_track_starts_as_slots(monkeypatch):
    land, clock, _ = make()
    play(land, clock, 20.0, chroma=lambda t: triad(0, False))
    seen = {}

    def spy(chromas, slots, starts=()):
        seen["starts"] = list(starts)
        return [None] * len(chromas)
    monkeypatch.setattr(ls, "tracked_keys", spy)
    land.track(WALL0 + 10.0)
    land.results(0)
    assert seen["starts"] == [int((WALL0 + 10.0) // ls.COLUMN_S)]


def test_loudness_range_needs_a_minute_of_music():
    assert loudness_range([-20.0] * 14, [1.0] * 14) is None
    v = list(np.linspace(-30.0, -10.0, 41))
    assert loudness_range(v, [1.0] * 41) == 17       # 95th minus 10th percentile of a 20 dB ramp
    assert loudness_range(v + [None] * 5, [1.0] * 41 + [0.0] * 5) == 17
    assert ls.OUT_MAX == 225


# -- SPEC-095: the reference ------------------------------------------------------------------
def scale_chroma(tonic, minor=False):
    steps = (0, 2, 3, 5, 7, 8, 11) if minor else (0, 2, 4, 5, 7, 9, 11)
    c = np.full(12, 0.02)
    for s in steps:
        c[(tonic + s) % 12] = 1.0
    c[tonic % 12] += 1.0
    return c / c.sum()


class FakeReference:
    def __init__(self, columns=None, state="live"):
        self.columns, self.state, self.device, self.rate = dict(columns or {}), state, "hw:Loopback,1,0", 44100
        self.starts = []

    def track(self, start):
        self.starts.append(start)

    def music(self, slot):
        return 1.0 if self.columns.get(slot) is not None else 0.0

    def level_dbfs(self):
        return -18.0


def test_reference_columns_carry_key_ref_and_music_ref():
    s0 = int(WALL0 // ls.COLUMN_S)
    ref = FakeReference({s0 + i: scale_chroma(9) for i in range(40)})
    land, clock, _ = make()
    land.reference = ref
    play(land, clock, 80.0, chroma=lambda t: triad(9, False))
    res = land.results(0)
    n = res["columns"]
    assert len(res["key_ref"]) == n and len(res["music_ref"]) == n
    assert res["key_ref"][-1] == 9 and res["music_ref"][-1] == 1
    assert len(res["chroma_ref"]) == 12 * n


def test_a_reference_only_column_keeps_the_room_fields_empty():
    s0 = int(WALL0 // ls.COLUMN_S)
    land, clock, _ = make()
    play(land, clock, 20.0, chroma=lambda t: triad(9, False))          # the room for 20 s ...
    land.reference = FakeReference({s0 + i: scale_chroma(9) for i in range(30)})   # ... the player for 60 s
    clock.t = WALL0 + 60.0
    res = land.results(0)
    last = res["columns"] - 1
    assert res["music_ref"][last] == 1 and res["music"][last] == 0
    assert res["loudness"][last] is None and res["key"][last] is None and res["chord"][last] is None
    assert base64.b64decode(res["cells"])[last * len(GROUPS):] == bytes(len(GROUPS))


def test_no_reference_adds_nothing():
    land, clock, _ = make()
    play(land, clock, 20.0, chroma=lambda t: triad(9, False))
    res = land.results(0)
    assert res["key_ref"] == [] and res["music_ref"] == [] and res["chroma_ref"] == ""
    assert land.agree() is None


def test_agree_needs_30_s_and_counts_matching_columns():
    s0 = int(WALL0 // ls.COLUMN_S)
    land, clock, _ = make()
    land.reference = FakeReference({s0 + i: scale_chroma(9) for i in range(60)})
    play(land, clock, 20.0, chroma=lambda t: triad(9, False))
    land.results(0)
    assert land.agree() is None                                   # under 30 s with both keys
    play(land, clock, 100.0, start=20.0, chroma=lambda t: triad(9, False))
    land.results(0)
    a = land.agree()
    assert a is not None and 0.0 <= a <= 1.0


def test_track_start_reaches_the_reference():
    land, _, _ = make()
    land.reference = FakeReference()
    ok, _ = land.track(land.wall() - 2.0)
    assert ok and land.reference.starts == [land.wall() - 2.0]
