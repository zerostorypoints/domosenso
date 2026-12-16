"""SPEC-095: chroma from the reference's PCM."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components/live-sound/host"))
from live_analysis.reference_chroma import PcmChroma, decimation  # noqa: E402

WALL0 = 1_800_000_000.0          # an even slot boundary (2 s)


def tones(freqs, rate, seconds, amp=0.2, cents=0.0, seed=1):
    t = np.arange(int(rate * seconds)) / rate
    f = np.asarray(freqs, dtype=float) * 2 ** (cents / 1200)
    x = sum(amp * np.sin(2 * np.pi * fi * t + i) for i, fi in enumerate(f))
    return x + 1e-4 * np.random.default_rng(seed).standard_normal(len(t))


def feed(pc, x, rate, wall0=WALL0, block_s=0.5):
    n = int(rate * block_s)
    for i in range(0, len(x), n):
        part = x[i:i + n]
        pc.feed(part, wall0 + (i + len(part)) / rate)


def slots(pc, first, last):
    return [pc.take(s) for s in range(first, last)]


def test_decimation_brings_the_rate_near_11_khz():
    assert [decimation(r) for r in (44100, 48000, 96000, 192000)] == [4, 4, 8, 16]


def test_a_triad_lands_on_its_classes():
    for rate in (44100, 48000):
        pc = PcmChroma(rate)
        feed(pc, tones([220.0, 277.18, 329.63], rate, 8), rate)
        c = [v for v in slots(pc, int(WALL0 // 2) + 1, int(WALL0 // 2) + 3) if v is not None]
        assert c, rate
        for v in c:
            assert v[9] + v[1] + v[4] >= 0.8, (rate, np.round(v, 2))


def test_bass_under_110_hz_counts_half():
    # half by rule; the coarser bins at 55 Hz (21 cents each) lose a little more (measured 0.33)
    rate = 44100
    pc = PcmChroma(rate)
    feed(pc, tones([55.0, 164.81], rate, 6), rate)        # A1 (half weight) and E3 at equal level
    v = pc.take(int(WALL0 // 2) + 1)
    assert v is not None and 0.25 <= v[9] / v[4] <= 0.6, np.round(v, 3)


def test_detune_is_estimated_after_20_s_and_reset_by_a_track_start():
    rate = 44100
    pc = PcmChroma(rate)
    scale = [440.0 * 2 ** (s / 12) for s in (0, 2, 4, 5, 7, 9, 11)]   # A major, 30 cents sharp
    feed(pc, tones(scale, rate, 10, amp=0.05, cents=30), rate)
    assert pc.tuning_cents == 0.0                          # not before 20 s
    feed(pc, tones(scale, rate, 14, amp=0.05, cents=30, seed=2), rate, wall0=WALL0 + 10)
    assert 22 <= pc.tuning_cents <= 38, pc.tuning_cents
    pc.track_start()
    assert pc.tuning_cents == 0.0


def test_silence_has_no_chroma_and_reports_its_level():
    rate = 48000
    pc = PcmChroma(rate)
    x = 10 ** (-70 / 20) * np.sqrt(2) * np.random.default_rng(3).standard_normal(rate * 6) / np.sqrt(2)
    feed(pc, x, rate)
    assert pc.take(int(WALL0 // 2) + 1) is None
    assert -73 <= pc.level_dbfs() <= -67


def test_192k_keeps_low_notes():
    rate = 192000
    pc = PcmChroma(rate)
    feed(pc, tones([82.41], rate, 6), rate)                # E2
    v = pc.take(int(WALL0 // 2) + 1)
    assert v is not None and int(np.argmax(v)) == 4, np.round(v, 2)
