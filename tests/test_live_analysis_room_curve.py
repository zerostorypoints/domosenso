"""SPEC-090: the room's bass curve between boards, on synthetic type-2 frames with a known filter."""
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"))
from live_analysis import room_curve
from live_analysis.feed import Message
from live_analysis.room_curve import BINS, HZ, NOTE_LO, NOTES, RoomCurve, complex_bins

REF, SOFA, DESK = "aa:bb:cc:dd:ee:10", "aa:bb:cc:dd:ee:11", "aa:bb:cc:dd:ee:12"
STEP_S = 0.683                                    # one type-2 window per board


class FakeTempo:
    """The music gate the module reads (SPEC-085 §4), switched by hand."""

    def __init__(self):
        self.on = True
        self.boards = {REF: object()}

    def music(self, mac, now_s):
        return self.on


class Clock:
    def __init__(self, t=1_797_000_000.0):
        self.t = t

    def __call__(self):
        return self.t


def type2(mac, grid, x, ref_db=-20):
    """A type-2 message from complex bins (linear amplitude; NaN: no reading), as the wire has them:
    magnitude in 0.5 dB steps under ref_db, phase in 1/256 turns."""
    db = 20 * np.log10(np.maximum(np.abs(x), 1e-12))
    mags = bytes(255 if not np.isfinite(a) else max(0, min(254, round((ref_db - d) * 2))) for a, d in zip(x, db))
    turns = [int(round(np.angle(a) * 256 / (2 * math.pi))) if np.isfinite(a) else 0 for a in x]
    phases = bytes(((t + 128) % 256) - 128 & 0xFF for t in turns)   # int8 on the wire
    body = struct.pack("<Qb", 0, ref_db) + bytes([len(x)]) + mags + phases
    return Message(mac, 0.0, 30_000, 2, 1, grid & 0xFFFF, grid, body)


def note_curve(hz):
    """A known room between two places: +9 dB at 41 Hz, −6 dB at 110 Hz, 2 ms later."""
    db = 9 * np.exp(-0.5 * (np.log2(hz / 41) / 0.08) ** 2) - 6 * np.exp(-0.5 * (np.log2(hz / 110) / 0.1) ** 2)
    return 10 ** (db / 20) * np.exp(-2j * math.pi * hz * 0.002), db


def music(rng):
    """One window of music at the reference: a falling bass, random phases, random level per bin."""
    level = -40 - 6 * np.log2(HZ / 30) + rng.normal(0, 6, BINS)
    return 10 ** (level / 20) * np.exp(1j * rng.uniform(-math.pi, math.pi, BINS))


def play(rc, clock, rng, windows, boards, start=0, noise_db=-30.0):
    """`boards`: mac → transfer (None: uncorrelated music of its own)."""
    for w in range(start, start + windows):
        r = music(rng)
        clock.t += STEP_S
        rc.on_message(type2(REF, w, r), 0.0)
        for mac, h in boards.items():
            x = music(rng) if h is None else r * h
            x = x + 10 ** ((noise_db - 40) / 20) * (rng.normal(size=BINS) + 1j * rng.normal(size=BINS))
            rc.on_message(type2(mac, w, x), 0.0)
    return start + windows


def test_complex_bins_round_trip():
    x = np.array([0.01 * np.exp(1j * 1.0), np.nan, 0.001 * np.exp(-2j)])
    y = complex_bins(type2(REF, 0, x).body)
    assert abs(20 * math.log10(abs(y[0]) / 0.01)) <= 0.25 and abs(np.angle(y[0]) - 1.0) <= 2 * math.pi / 256
    assert np.isnan(y[1])
    assert complex_bins(b"short") is None


def test_known_room_is_recovered():
    rng = np.random.default_rng(1)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), reference=REF, wall=clock)
    h, _ = note_curve(HZ)
    play(rc, clock, rng, 900, {SOFA: h})                   # about 10 minutes
    res = rc.results(0.0)
    assert res["state"] == "ready" and res["reference"] == REF and res["horizon"] == "now"
    (b,) = res["boards"]
    assert b["mac"] == SOFA and b["ready"] and b["minutes"] >= 10
    # what the module reports: |H|² power-averaged over each note's bins
    _, bin_db = note_curve(HZ)
    want = [10 * math.log10(np.mean(10 ** (bin_db[idx] / 10))) if idx.size else None for idx in room_curve.NOTE_BINS]
    trusted = [i for i in range(NOTES) if b["coherence"][i] is not None and b["coherence"][i] >= 0.8]
    assert len(trusted) >= 30
    for i in trusted:
        assert abs(b["db"][i] - want[i]) <= 1.0, (i, b["db"][i], want[i])
    assert abs(b["delay_ms"] - 2.0) <= 0.3
    assert b["peak"]["note"] in ("E1", "D#1", "F1") and abs(b["peak"]["db"] - 9) <= 1.0


def test_uncorrelated_boards_are_not_trusted():
    rng = np.random.default_rng(2)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), reference=REF, wall=clock)
    play(rc, clock, rng, 900, {DESK: None})
    (b,) = rc.results(0.0)["boards"]
    known = [g for g in b["coherence"] if g is not None]
    assert max(known) < 0.3 and not b["ready"] and b["peak"] is None and b["delay_ms"] is None
    assert rc.results(0.0)["state"] == "listening"


def test_silence_adds_nothing():
    rng = np.random.default_rng(3)
    clock = Clock()
    tempo = FakeTempo()
    tempo.on = False
    rc = RoomCurve(tempo, reference=REF, wall=clock)
    play(rc, clock, rng, 200, {SOFA: note_curve(HZ)[0]})
    assert rc.boards == {} and rc.results(0.0)["state"] == "listening"


def test_a_board_without_readings_gives_no_curve():
    rng = np.random.default_rng(4)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), reference=REF, wall=clock)
    play(rc, clock, rng, 100, {SOFA: np.full(BINS, np.nan)})
    (b,) = rc.results(0.0)["boards"]
    assert all(v is None for v in b["db"]) and all(v is None for v in b["coherence"]) and b["peak"] is None


def test_one_board_and_none():
    rc = RoomCurve(FakeTempo(), wall=Clock())
    assert rc.results(0.0)["state"] == "none"
    clock = Clock()
    rc = RoomCurve(FakeTempo(), wall=clock)
    rng = np.random.default_rng(5)
    for w in range(20):
        clock.t += STEP_S
        rc.on_message(type2(REF, w, music(rng)), 0.0)
    res = rc.results(0.0)
    assert res["state"] == "one_board" and res["boards"] == []


def test_the_reference_is_picked_after_a_minute_and_kept():
    rng = np.random.default_rng(6)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), wall=clock)
    quieter = np.full(BINS, 10 ** (-6 / 20), complex)
    w = play(rc, clock, rng, 60, {SOFA: quieter})          # 41 s: not yet
    assert rc.reference is None and rc.boards == {}
    play(rc, clock, rng, 60, {SOFA: quieter}, start=w)
    assert rc.reference == REF and SOFA in rc.boards
    rc.bass_power[SOFA] = 1e9                                # later louder elsewhere: still REF
    play(rc, clock, rng, 5, {SOFA: quieter}, start=200)
    assert rc.reference == REF


def test_long_horizon_after_half_an_hour_and_the_now_horizon_forgets():
    rng = np.random.default_rng(7)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), reference=REF, wall=clock)
    flat = np.ones(BINS, complex)
    w = play(rc, clock, rng, 2700, {SOFA: flat})            # about 31 minutes at 0 dB
    w = play(rc, clock, rng, 1800, {SOFA: flat * 10 ** (6 / 20)}, start=w)   # then 20 minutes at +6 dB
    b = rc.boards[SOFA]
    now_db = np.nanmedian([d for d in b.now.curve()["db"] if d is not None])
    long_db = np.nanmedian([d for d in b.long.curve()["db"] if d is not None])
    assert 5.0 <= now_db <= 6.2 and 1.0 <= long_db <= 4.0
    assert rc.results(0.0)["horizon"] == "long"


def test_state_survives_a_restart_and_a_broken_file_starts_empty(tmp_path):
    rng = np.random.default_rng(8)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), str(tmp_path), reference=REF, wall=clock)
    play(rc, clock, rng, 300, {SOFA: note_curve(HZ)[0]})
    rc.save()
    before = rc.results(0.0)
    again = RoomCurve(FakeTempo(), str(tmp_path), wall=clock)
    after = again.results(0.0)
    assert after["reference"] == before["reference"] == REF
    assert after["boards"][0]["db"] == before["boards"][0]["db"]
    assert after["boards"][0]["minutes"] == before["boards"][0]["minutes"]
    # another reference named by the input: the stored curves are against the old one
    assert RoomCurve(FakeTempo(), str(tmp_path), reference=DESK, wall=clock).boards == {}
    (tmp_path / "room_curve.json").write_text("{broken")
    assert RoomCurve(FakeTempo(), str(tmp_path), wall=clock).results(0.0)["state"] == "none"


def test_attributes_stay_small_with_many_boards():
    rng = np.random.default_rng(9)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), reference=REF, wall=clock)
    boards = {f"aa:bb:cc:dd:ee:{20 + i:02x}": note_curve(HZ * (1 + i / 20))[0] for i in range(9)}
    play(rc, clock, rng, 60, boards)
    res = rc.results(0.0)
    assert len(res["boards"]) == room_curve.MAX_BOARDS
    assert len(json.dumps(res)) < 16_000


def test_ready_needs_eight_coherent_notes_not_half():
    """Amendment 1: in a real room a third of the notes reach 0.6; eight of them make a curve."""
    rng = np.random.default_rng(10)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), reference=REF, wall=clock)
    h = np.ones(BINS, complex)
    clean = (HZ >= 40) & (HZ <= 70)                        # about 9 notes heard cleanly, the rest buried
    play(rc, clock, rng, 900, {SOFA: h})
    b = rc.boards[SOFA]
    # replace the noise-buried result with a mix: coherent only in the clean band
    b.long.s_bb = np.where(clean, b.long.s_bb, b.long.s_bb * 50)
    b.now.s_bb = np.where(clean, b.now.s_bb, b.now.s_bb * 50)
    (res,) = rc.results(0.0)["boards"]
    good = sum(1 for g in res["coherence"] if g is not None and g >= 0.6)
    assert 8 <= good < 20 and res["ready"]


# -- SPEC-091: before and after ------------------------------------------------------------------

def bump(hz, at, db, width=0.08):
    """A filter: `db` at `at` Hz, flat elsewhere."""
    return 10 ** (db * np.exp(-0.5 * (np.log2(hz / at) / width) ** 2) / 20) + 0j


def test_mark_is_refused_without_ten_minutes():
    rng = np.random.default_rng(20)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), reference=REF, wall=clock)
    play(rc, clock, rng, 300, {SOFA: bump(HZ, 41, 6)})       # about 3.4 minutes
    assert rc.mark() == (False, "too_early") and rc.results(0.0)["compare"] is None


def test_a_change_after_the_mark_is_found_and_nothing_changed_is_quiet():
    rng = np.random.default_rng(21)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), reference=REF, wall=clock)
    w = play(rc, clock, rng, 900, {SOFA: bump(HZ, 41, 6), DESK: bump(HZ, 110, -6)})
    assert rc.mark() == (True, "marked")
    w = play(rc, clock, rng, 900, {SOFA: bump(HZ, 41, 10), DESK: bump(HZ, 110, -6)}, start=w)
    cmp_ = rc.results(0.0)["compare"]
    assert cmp_["state"] == "ready" and cmp_["after_minutes"] >= 10 and cmp_["before_minutes"] >= 10
    sofa = next(b for b in cmp_["boards"] if b["mac"] == SOFA)
    desk = next(b for b in cmp_["boards"] if b["mac"] == DESK)
    assert sofa["changed"] and sofa["changed"][0]["note"] in ("D#1", "E1", "F1") and 3.0 <= sofa["changed"][0]["db"] <= 5.0
    assert desk["changed"] == [], "the same room after the mark: no note changed"
    assert cmp_["spread_after"] > cmp_["spread_before"], "one board's peak grew: less even"


def test_null_comparison_stays_under_half_a_decibel():
    rng = np.random.default_rng(22)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), reference=REF, wall=clock)
    boards = {SOFA: bump(HZ, 41, 6), DESK: bump(HZ, 110, -6)}
    w = play(rc, clock, rng, 900, boards)
    rc.mark()
    play(rc, clock, rng, 900, boards, start=w)
    c = rc.results(0.0)["compare"]
    assert abs(c["spread_after"] - c["spread_before"]) < 0.5
    assert all(b["changed"] == [] for b in c["boards"])


def test_removing_a_peak_makes_the_room_more_even():
    rng = np.random.default_rng(23)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), reference=REF, wall=clock)
    w = play(rc, clock, rng, 900, {SOFA: bump(HZ, 41, 9), DESK: np.ones(BINS, complex)})
    rc.mark()
    play(rc, clock, rng, 900, {SOFA: bump(HZ, 41, 2), DESK: np.ones(BINS, complex)}, start=w)
    c = rc.results(0.0)["compare"]
    assert c["spread_after"] < c["spread_before"]


def test_a_second_mark_replaces_clear_ends_and_the_comparison_survives_a_restart(tmp_path):
    rng = np.random.default_rng(24)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), str(tmp_path), reference=REF, wall=clock)
    w = play(rc, clock, rng, 900, {SOFA: bump(HZ, 41, 6)})
    rc.mark()
    first = rc.compare_since
    w = play(rc, clock, rng, 100, {SOFA: bump(HZ, 41, 6)}, start=w)
    rc.mark()
    assert rc.compare_since > first and rc.boards[SOFA].after.seconds == 0
    play(rc, clock, rng, 100, {SOFA: bump(HZ, 41, 6)}, start=w)
    rc.save()
    again = RoomCurve(FakeTempo(), str(tmp_path), reference=REF, wall=clock)
    a, b = again.results(0.0)["compare"], rc.results(0.0)["compare"]
    assert a["since"] == b["since"] and a["after_minutes"] == b["after_minutes"]
    assert again.clear() == (True, "cleared") and again.results(0.0)["compare"] is None
    assert RoomCurve(FakeTempo(), str(tmp_path), reference=REF, wall=clock).results(0.0)["compare"] is None


def test_compare_keeps_the_attributes_under_16_kb_with_eight_boards():
    rng = np.random.default_rng(25)
    clock = Clock()
    rc = RoomCurve(FakeTempo(), reference=REF, wall=clock)
    boards = {f"aa:bb:cc:dd:ee:{20 + i:02x}": bump(HZ, 40 + 8 * i, 6) for i in range(8)}
    w = play(rc, clock, rng, 900, boards)
    rc.mark()
    play(rc, clock, rng, 60, boards, start=w)
    assert len(json.dumps(rc.results(0.0))) < 16_000
