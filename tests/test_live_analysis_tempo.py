"""SPEC-085 §4: the tempo tracker on synthetic onset lines."""
import math
import random
import struct
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"))
from live_analysis import rhythm_frame
from live_analysis.feed import Message
from live_analysis.tempo import RATE, US_PER_BLOCK, TempoTracker

MAC_A, MAC_B = "aa:bb:cc:dd:ee:10", "aa:bb:cc:dd:ee:11"
GRID0 = 1_000_000


def type1(mac, grid, flux, level_dbfs=-30.0):
    """A type-1 message: flat bands at level_dbfs, onsets flux[block][band] in dB."""
    per_band = level_dbfs - 10 * math.log10(31)
    bands = bytes([min(255, round(-per_band * 2))] * 31)
    ons = bytes(min(255, round(f * 8)) for blk in flux for f in blk)
    return Message(mac, 0.0, 30_000, 1, 1, 0, grid, bands + ons)


def type4(mac, laeq, l90):
    body = struct.pack("<9h", round(laeq * 10), 0, 0, 0, 0, round(l90 * 10), 0, 0, 0) + bytes(4)
    return Message(mac, 0.0, 0, 4, 1, 0, 0, body)


def clicks(bpm, seconds, start_block=0, jitter_ms=0.0, offbeat=0.0, drop=0.0, seed=1, tempo_at=None):
    """Onset strength per block (dB flux in the low band) for a click track; returns {block: dB}."""
    rnd = random.Random(seed)
    out = {}
    t, beat = 0.0, 0
    while t < seconds:
        cur = tempo_at(t) if tempo_at else bpm
        j = rnd.gauss(0, jitter_ms / 1000) if jitter_ms else 0.0
        q = start_block + int(round((t + j) * RATE))
        if rnd.random() >= drop:
            out[q] = out.get(q, 0) + 12.0
        if offbeat:
            out[q + int(round(30 / cur * RATE))] = out.get(q + int(round(30 / cur * RATE)), 0) + offbeat
        t += 60.0 / cur
        beat += 1
    return out


def run(tracker, line, seconds, mac=MAC_A, start_grid=GRID0, levels=True, until=None):
    """Feed frames of 4 blocks; returns [(time_s, decoded type-16)]."""
    out = []
    frames = int(seconds * RATE / 4)
    for i in range(frames):
        grid = start_grid + 2 * i
        q0 = 2 * grid - 3
        flux = [[line.get(q0 + b, 0.0), 0.3, 0.2, 0.1] for b in range(4)]
        now = (q0 + 3 - 2 * start_grid) / RATE
        if levels and i % 23 == 0:
            tracker.on_message(type4(mac, 70.0, 40.0), now)
        for f in tracker.on_message(type1(mac, grid, flux), now):
            out.append((now, rhythm_frame.decode(f[19:])))
        if i % 23 == 0:
            for f in tracker.tick(now):
                out.append((now, rhythm_frame.decode(f[19:])))
    return out


def beats_true(bpm, seconds, start_block):
    return [start_block + t * 60 / bpm * RATE for t in range(int(seconds * bpm / 60) + 2)]


@pytest.mark.parametrize("bpm", [60, 90, 120, 150, 180])
def test_tempo_within_half_bpm_in_six_seconds(bpm):
    start = 2 * GRID0 - 3
    line = clicks(bpm, 20, start, jitter_ms=5)
    out = run(TempoTracker(), line, 12)
    after = [r for t, r in out if t >= 6.0 and r["bpm"]]
    assert after
    want = bpm if 70 <= bpm <= 170 else None
    for r in after[-20:]:
        got = r["bpm"]
        cands = [bpm, bpm * 2, bpm / 2] if want is None else [bpm]
        assert min(abs(got - c) for c in cands) <= 0.5, (bpm, got)


def test_predicted_beats_land_on_true_beats():
    bpm = 120
    start = 2 * GRID0 - 3
    line = clicks(bpm, 20, start)
    out = run(TempoTracker(), line, 14)
    truth = beats_true(bpm, 20, start)
    late = [r for t, r in out if t >= 8 and r["state"] == "locked"]
    assert late, "never locked"
    for r in late[-30:]:
        q = r["next_beat_tsf_us"] / US_PER_BLOCK
        assert min(abs(q - b) for b in truth) <= 1.0


def test_locks_after_four_seconds_and_counts_beats():
    start = 2 * GRID0 - 3
    out = run(TempoTracker(), clicks(120, 20, start), 16)
    states = [(t, r["state"]) for t, r in out]
    first_lock = next(t for t, s in states if s == "locked")
    assert 4.0 <= first_lock <= 10.0
    idx = [r["beat_index"] for t, r in out if r["state"] == "locked"]
    assert idx == sorted(idx) and idx[-1] - idx[0] >= 8


def test_tempo_change_followed_within_three_seconds():
    start = 2 * GRID0 - 3
    line = clicks(None, 30, start, tempo_at=lambda t: 100 if t < 12 else 130)
    out = run(TempoTracker(), line, 30)
    late = [r["bpm"] for t, r in out if t >= 12 + 8 + 3 and r["bpm"]]   # the 8 s window, then 3 s
    assert late and all(abs(b - 130) <= 1.0 for b in late[-10:])


def test_quieter_offbeat_and_drops_keep_the_tempo():
    start = 2 * GRID0 - 3
    line = clicks(110, 20, start, offbeat=4.0, drop=0.1, jitter_ms=5)
    out = run(TempoTracker(), line, 14)
    late = [r["bpm"] for t, r in out if t >= 8 and r["bpm"]]
    assert late and abs(late[-1] - 110) <= 0.5


def test_silence_held_then_none():
    start = 2 * GRID0 - 3
    tr = TempoTracker()
    out = run(tr, clicks(120, 20, start), 12)
    assert out[-1][1]["state"] == "locked"
    last = (2 * (GRID0 + 2 * int(12 * RATE / 4)) - 2 * GRID0) / RATE
    assert tr.tick(last + 3.0) == [] and tr.state == "held"
    frames = tr.tick(last + 5.0)
    assert tr.state == "none" and rhythm_frame.decode(frames[0][19:])["bpm"] == 0


def test_background_level_means_no_music():
    tr = TempoTracker()
    start = 2 * GRID0 - 3
    line = clicks(120, 10, start)
    out = []
    for i in range(int(8 * RATE / 4)):
        grid = GRID0 + 2 * i
        now = i * 4 / RATE
        tr.on_message(type4(MAC_A, 42.0, 40.0), now)        # within 6 dB of the background
        flux = [[line.get(2 * grid - 3 + b, 0.0), 0, 0, 0] for b in range(4)]
        out += tr.on_message(type1(MAC_A, grid, flux), now)
    assert out == [] and tr.state == "none"


def test_short_level_dips_keep_the_music():
    """Quiet music: laeq − l90 swings under the threshold for a few frames; the tempo survives."""
    tr = TempoTracker()
    start = 2 * GRID0 - 3
    line = clicks(120, 16, start)
    out = []
    for i in range(int(14 * RATE / 4)):
        grid = GRID0 + 2 * i
        now = i * 4 / RATE
        if i % 23 == 0:
            dip = (now % 3.0) < 1.0                    # one second in three just over the background
            tr.on_message(type4(MAC_A, 41.0 if dip else 58.0, 40.0), now)
        flux = [[line.get(2 * grid - 3 + b, 0.0), 0.3, 0.2, 0.1] for b in range(4)]
        out += [(now, rhythm_frame.decode(f[19:])) for f in tr.on_message(type1(MAC_A, grid, flux), now)]
    assert out[-1][1]["state"] == "locked" and abs(out[-1][1]["bpm"] - 120) <= 0.5


def test_sustained_background_ends_the_music():
    tr = TempoTracker()
    start = 2 * GRID0 - 3
    out = run(tr, clicks(120, 30, start), 12)
    assert out[-1][1]["state"] == "locked"
    t0 = out[-1][0]
    line = clicks(120, 30, start)
    for i in range(int(12 * RATE / 4), int(24 * RATE / 4)):
        grid = GRID0 + 2 * i
        now = i * 4 / RATE
        if i % 23 == 0:
            tr.on_message(type4(MAC_A, 41.0, 40.0), now)
        flux = [[line.get(2 * grid - 3 + b, 0.0), 0.3, 0.2, 0.1] for b in range(4)]
        tr.on_message(type1(MAC_A, grid, flux), now)
        if now - t0 > 11:
            break
    assert tr.state == "none"


def test_steady_music_is_not_its_own_background():
    """A minute of steady music lifts the board's 60 s L90 to the music; it is still music."""
    tr = TempoTracker()
    start = 2 * GRID0 - 3
    line = clicks(120, 16, start)
    out = []
    for i in range(int(14 * RATE / 4)):
        grid = GRID0 + 2 * i
        now = i * 4 / RATE
        if i % 23 == 0:
            tr.on_message(type4(MAC_A, 55.0, 54.0), now)
        flux = [[line.get(2 * grid - 3 + b, 0.0), 0.3, 0.2, 0.1] for b in range(4)]
        out += [(now, rhythm_frame.decode(f[19:])) for f in tr.on_message(type1(MAC_A, grid, flux), now)]
    assert out[-1][1]["state"] == "locked"


@pytest.mark.parametrize("seed", range(5))
def test_noise_never_locks(seed):
    """Onsets without a beat (speech, a noisy room) at a music level: the steady rule must not lock."""
    rnd = random.Random(seed)
    start = 2 * GRID0 - 3
    line = {start + q: rnd.expovariate(1 / 3.0) for q in range(int(30 * RATE))}
    out = run(TempoTracker(), line, 30)
    assert all(r["state"] != "locked" for _, r in out)


def test_board_choice_by_contrast_and_hold():
    start = 2 * GRID0 - 3
    tr = TempoTracker()
    clear = clicks(120, 40, start)
    for i in range(int(35 * RATE / 4)):
        grid = GRID0 + 2 * i
        now = i * 4 / RATE
        q0 = 2 * grid - 3
        tr.on_message(type1(MAC_A, grid, [[1.0, 1.0, 1.0, 1.0]] * 4), now)          # flat: no contrast
        tr.on_message(type1(MAC_B, grid, [[clear.get(q0 + b, 0.0), 0, 0, 0] for b in range(4)]), now)
    assert tr.chosen == MAC_B
    fixed = TempoTracker(rhythm_board=MAC_A.upper())
    fixed.on_message(type1(MAC_B, GRID0, [[0] * 4] * 4), 0.0)
    assert fixed.chosen == MAC_A


def test_own_frames_are_ignored():
    tr = TempoTracker()
    assert tr.on_message(type1("02:44:53:41:00:00", GRID0, [[9, 0, 0, 0]] * 4), 0.0) == []
    assert tr.boards == {}


def test_frame_encoding_roundtrip():
    f = rhythm_frame.encode(5, 1234, True, 118.25, 200, "locked", 10**12, 507_000, 42, 1)
    assert len(f) == 19 + 24 and f[3] == 16 and f[4] == 1
    r = rhythm_frame.decode(f[19:])
    assert r == {"bpm": 118.25, "confidence": 200, "state": "locked", "next_beat_tsf_us": 10**12,
                 "period_us": 507_000, "beat_index": 42, "board_index": 1}
