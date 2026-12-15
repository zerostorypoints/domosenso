"""SPEC-086 §1: the energy module on synthetic frames."""
import random
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"))
from live_analysis.energy import EnergyMeter
from live_analysis.feed import Message
from live_analysis.tempo import RATE, TempoTracker
from test_live_analysis_tempo import GRID0, MAC_A, type1, type4

BAND_250, BAND_1K, BAND_4K = 11, 17, 23   # third-octave bands: 1 kHz is band 17, ten to a decade


def bands_frame(mac, grid, band, flux=None, dbfs=-40.0):
    """A type-1 message with all its power in one band (the rest below −127 dBFS)."""
    bands = bytearray([255] * 31)
    bands[band] = round(-dbfs * 2)
    flux = flux or [[0.3, 0.2, 0.1, 0.0]] * 4
    ons = bytes(min(255, round(f * 8)) for blk in flux for f in blk)
    return Message(mac, 0.0, 30_000, 1, 1, 0, grid, bytes(bands) + ons)


def feed(tracker, meter, seconds, over_db=20.0, frame=None, flux=None, start_s=0.0):
    """Frames of 4 blocks and a type 4 a second; returns the time after the last one."""
    n = int(seconds * RATE / 4)
    now = start_s
    for i in range(n):
        now = start_s + i * 4 / RATE
        grid = GRID0 + 2 * int(round(start_s * RATE / 4)) + 2 * i
        if i % 23 == 0:
            m4 = type4(MAC_A, 40.0 + over_db, 40.0)
            tracker.on_message(m4, now)
            meter.on_message(m4, now)
        m1 = frame(grid) if frame else type1(MAC_A, grid, flux(i) if flux else [[0.3, 0.2, 0.1, 0.0]] * 4)
        tracker.on_message(m1, now)
        meter.on_message(m1, now)
    return now


def pair():
    t = TempoTracker()
    return t, EnergyMeter(t)


def test_silent_outside_music():
    t, m = pair()
    now = feed(t, m, 5, over_db=0.0)
    r = m.results(now)
    assert r["state"] == "silent" and r["energy"] is None
    assert all(r[k] is None for k in ("loudness", "activity", "brightness"))


def test_silent_before_any_frame():
    assert pair()[1].results(0.0)["state"] == "silent"


def test_loudness_maps_2_to_16_db():
    # tuned 2026-12-14 on the living room's recording: music sat 3–14 dB over the background
    for over, want in ((4.0, 2 / 14), (9.0, 0.5), (16.0, 1.0), (25.0, 1.0)):   # below ~3 dB the music gate closes
        t, m = pair()
        # start the gate with 20 dB over, then hold the value under test for a whole window
        feed(t, m, 2, over_db=20.0)
        now = feed(t, m, 12, over_db=over, start_s=2.0)
        r = m.results(now)
        assert r["state"] == "music"
        assert abs(r["loudness"] - want) < 0.01, (over, r)


def test_brightness_from_centroid():
    # 60 Hz → 0, 1 kHz → 1 on a log scale: the 250 Hz band (log 2.4) sits at 0.509
    for band, want in ((BAND_250, 0.509), (BAND_1K, 1.0), (BAND_4K, 1.0)):
        t, m = pair()
        now = feed(t, m, 3, frame=lambda g, b=band: bands_frame(MAC_A, g, b))
        assert abs(m.results(now)["brightness"] - want) <= 0.02, band


def test_activity_click_track():
    # a click of three decaying blocks, on the low band; two of them top the median by 6 dB
    shape = (12.0, 8.0, 5.0)

    def clicks(every):
        def flux(i):
            out = []
            for b in range(4):
                k = (4 * i + b) % every
                out.append([shape[k] if k < 3 else 0.3, 0.0, 0.0, 0.0])
            return out
        return flux

    # 120 BPM quarter notes (every 46.9 blocks): a metronome is sparse, close to no activity
    t, m = pair()
    now = feed(t, m, 12, flux=clicks(47))
    assert m.results(now)["activity"] <= 0.1
    # a busy pattern, a click every 12 blocks (2 / 12 = 0.167 active): well up the range
    t, m = pair()
    now = feed(t, m, 12, flux=clicks(12))
    assert 0.5 <= m.results(now)["activity"] <= 0.9

    rnd = random.Random(3)
    t, m = pair()
    now = feed(t, m, 12, flux=lambda i: [[2.0 + rnd.uniform(-0.5, 0.5), 0, 0, 0] for _ in range(4)])
    assert m.results(now)["activity"] < 0.05


def test_energy_weights_and_smoothing():
    t, m = pair()
    m._measures = lambda mac, now_s: (0.0, 1.0, 0.0)   # activity 1, loudness 0, brightness 0
    now = feed(t, m, 2.5)
    assert m.results(now)["energy"] < 0.35
    now = feed(t, m, 30, start_s=now)
    assert abs(m.results(now)["energy"] - 0.5) < 0.01


def test_values_clamped():
    rnd = random.Random(7)
    t, m = pair()
    for i in range(400):
        now = i * 4 / RATE
        grid = GRID0 + 2 * i
        if i % 23 == 0:
            m4 = type4(MAC_A, rnd.uniform(0, 120), rnd.uniform(20, 60))
            t.on_message(m4, now)
            m.on_message(m4, now)
        flux = [[rnd.uniform(0, 30) for _ in range(4)] for _ in range(4)]
        m1 = type1(MAC_A, grid, flux, level_dbfs=rnd.uniform(-60, -10))
        t.on_message(m1, now)
        m.on_message(m1, now)
        r = m.results(now)
        if r["state"] == "music":
            assert all(0.0 <= r[k] <= 1.0 for k in ("energy", "loudness", "activity", "brightness")), r


def test_brightness_from_the_room_while_it_is_live():
    """SPEC-093 Amendment 1: the room spectrum's centroid replaces the chosen board's; a floor band
    counts nothing; when the room stops, the board's again."""
    t, m = pair()
    now = feed(t, m, 3, frame=lambda g: bands_frame(MAC_A, g, BAND_250))
    spl = np.full(31, np.nan)
    spl[BAND_1K] = 60.0
    spl[30] = 70.0                                      # at the floor: left out
    floor = np.zeros(31, dtype=bool)
    floor[30] = True
    for i in range(30):
        m.on_room(spl, floor, now - 1.0 + i / 30)
    now = feed(t, m, 0.3, frame=lambda g: bands_frame(MAC_A, g, BAND_250), start_s=now)
    m.on_room(spl, floor, now)
    assert abs(m.results(now)["brightness"] - 1.0) <= 0.02
    later = feed(t, m, 12, frame=lambda g: bands_frame(MAC_A, g, BAND_250), start_s=now + 0.1)
    assert abs(m.results(later)["brightness"] - 0.509) <= 0.02
