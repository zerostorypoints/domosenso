"""SPEC-088 §1: the bass notes the room prolongs, on synthetic type-2 frames."""
import json
import math
import random
import struct
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"))
from live_analysis import boomy
from live_analysis.boomy import NOTE_LO, NOTES, BoomyNotes, levelled, note_name, notes_db
from live_analysis.feed import Message, bass

MAC = "aa:bb:cc:00:00:01"
G1 = 31                                       # MIDI G1, 49.0 Hz
DAY0 = 1_797_000_000.0                         # a wall time; days are cut in local time


class FakeTempo:
    """The music gate the module reads (SPEC-085 §4), switched by hand."""

    def __init__(self):
        self.on = True
        self.boards = {MAC: object()}
        self.chosen = MAC

    def music(self, mac, now_s):
        return self.on


class Clock:
    def __init__(self, t):
        self.t = t

    def __call__(self):
        return self.t


def type2(levels_db, ref=-20):
    """A type-2 message from 205 bin levels in dBFS (None: no reading)."""
    mags = bytes(255 if v is None else max(0, min(254, round((ref - v) * 2))) for v in levels_db)
    body = struct.pack("<Qb", 0, ref) + bytes([len(mags)]) + mags + bytes(len(mags))
    return Message(MAC, 0.0, 30_000, 2, 1, 0, 0, body)


HZ = np.array([(k + 1) * 6000 / 4096 for k in range(205)])


def spectrum(rng, key, room_db=0.0, room_hz=49.0):
    """One frame of a track: a falling bass, the notes of a bass line in its key 10 dB up, and a room
    mode at `room_hz` (a resonance of `room_db`, a few Hz wide)."""
    base = -40 - 6 * np.log2(HZ / 30)
    line = [key + o for o in (0, 3, 5, 7, 10, 12)]
    played = line[int(rng.integers(len(line)))]
    for octave in (0, 12):
        f = 440 * 2 ** ((played + octave - 69) / 12)
        base += 10 * np.exp(-0.5 * ((HZ - f) / 1.5) ** 2)
    base += room_db * np.exp(-0.5 * ((HZ - room_hz) / 2.0) ** 2)
    return base + rng.normal(0, 1.5, len(HZ))


def evening(module, clock, rng, tracks=30, minutes_each=1.5, room_db=6.0, key=None):
    """`tracks` tracks of random keys (or one key), a frame a second, a 6 s pause between them."""
    for _ in range(tracks):
        k = key if key is not None else int(rng.integers(28, 40))
        module.tempo.on = True
        for _ in range(int(minutes_each * 60)):
            clock.t += 1
            module.on_message(type2(spectrum(rng, k, room_db)), clock.t)
        module.tempo.on = False
        for _ in range(6):
            clock.t += 1
            module.on_message(type2(spectrum(rng, k, -30) - 40), clock.t)


def test_type2_parsed_per_bin():
    bins = bass(type2([-20.0, None] + [-30.0] * 203).body)
    assert len(bins) == 205
    assert math.isclose(bins[0][0], 6000 / 4096) and bins[0][1] == -20.0
    assert bins[1][1] is None and bins[2][1] == -30.0


def test_semitones_are_a0_to_b3_and_flat_stays_flat():
    db = notes_db([(hz, -30.0) for hz in HZ])
    assert len(db) == NOTES == 39 and note_name(NOTE_LO) == "A0" and note_name(NOTE_LO + 38) == "B3"
    assert np.allclose(db, -30.0, atol=1e-6), "a flat spectrum: every note the same, however many bins"
    assert np.allclose(levelled(db), 0.0)


def test_a_room_mode_under_many_tracks_is_ranked():
    clock = Clock(DAY0)
    m = BoomyNotes(FakeTempo(), wall=clock)
    evening(m, clock, np.random.default_rng(1), tracks=30)
    r = m.results(clock.t)
    assert r["state"] == "ready" and r["evening"]["ready"]
    assert r["evening"]["notes"][0]["note"] == "G1", r["evening"]["notes"]
    assert r["evening"]["notes"][0]["db"] >= 3
    assert r["top"]["note"] == "G1"
    assert r["evening"]["tracks"] == 30
    levels = r["evening"]["levels"]
    assert len(levels) == 39 and levels[G1 - NOTE_LO] == max(levels)


def test_without_the_mode_nothing_booms():
    clock = Clock(DAY0)
    m = BoomyNotes(FakeTempo(), wall=clock)
    evening(m, clock, np.random.default_rng(2), tracks=30, room_db=0.0)
    assert m.results(clock.t)["evening"]["notes"] == []


def test_listening_until_enough_music():
    clock = Clock(DAY0)
    m = BoomyNotes(FakeTempo(), wall=clock)
    evening(m, clock, np.random.default_rng(3), tracks=5, minutes_each=2)
    r = m.results(clock.t)
    assert r["state"] == "listening" and r["evening"]["minutes"] < 20 and r["needed_minutes"] == 20


def test_one_album_in_one_key_does_not_make_the_week():
    """Three evenings of varied music with the mode, then four of one album in E without it: the
    album's E1 may boom on its own evenings, the week's median keeps G1 and not E1."""
    clock = Clock(DAY0)
    m = BoomyNotes(FakeTempo(), wall=clock)
    rng = np.random.default_rng(4)
    for d in range(7):
        clock.t = DAY0 + d * 86400
        if d < 3 or d == 6:
            evening(m, clock, rng, tracks=16)
        else:
            evening(m, clock, rng, tracks=16, room_db=0.0, key=28)
    r = m.results(clock.t)
    assert r["week"]["ready"] and r["week"]["days"] == 7
    names = [n["note"] for n in r["week"]["notes"]]
    assert "E1" not in names, names
    assert [row["date"] for row in r["week"]["daily"]] == sorted(row["date"] for row in r["week"]["daily"])


def test_the_evening_ends_after_30_minutes_without_music():
    clock = Clock(DAY0)
    m = BoomyNotes(FakeTempo(), wall=clock)
    evening(m, clock, np.random.default_rng(5), tracks=3)
    assert m.results(clock.t)["evening"]["minutes"] > 0
    clock.t += 31 * 60
    m.tick(clock.t)
    assert m.results(clock.t)["evening"]["minutes"] == 0


def test_silence_and_noise_add_nothing():
    clock = Clock(DAY0)
    tempo = FakeTempo()
    m = BoomyNotes(tempo, wall=clock)
    tempo.on = False
    rng = np.random.default_rng(6)
    for _ in range(600):
        clock.t += 1
        m.on_message(type2(spectrum(rng, 30, 6.0)), clock.t)
    assert m.results(clock.t)["evening"]["minutes"] == 0


def test_state_file_round_trips_and_a_bad_file_starts_empty(tmp_path):
    clock = Clock(DAY0)
    m = BoomyNotes(FakeTempo(), state_dir=str(tmp_path), wall=clock)
    evening(m, clock, np.random.default_rng(7), tracks=20)
    m.save()
    again = BoomyNotes(FakeTempo(), state_dir=str(tmp_path), wall=clock)
    assert again.results(clock.t)["evening"] == m.results(clock.t)["evening"]
    (tmp_path / "boomy.json").write_text("{not json")
    assert BoomyNotes(FakeTempo(), state_dir=str(tmp_path), wall=clock).boards == {}
    (tmp_path / "boomy.json").write_text(json.dumps({"boards": {MAC: {"evening": {"sums": [1]}}}}))
    assert BoomyNotes(FakeTempo(), state_dir=str(tmp_path), wall=clock).boards == {}


def test_no_board_with_bass():
    class NoBass(FakeTempo):
        pass
    t = NoBass()
    assert BoomyNotes(t).results(0)["state"] == "no_bass"
    t.boards = {}
    assert BoomyNotes(t).results(0)["state"] == "none"


def test_days_older_than_a_week_are_dropped():
    clock = Clock(DAY0)
    m = BoomyNotes(FakeTempo(), wall=clock)
    evening(m, clock, np.random.default_rng(8), tracks=2)
    clock.t += 8 * 86400
    m.tick(clock.t)
    assert all(a.seconds == 0 for a in m.boards[MAC].days.values()) or not m.boards[MAC].days


def test_the_room_is_the_median_of_the_boards():
    """SPEC-093 Amendment 1: three boards; G1 booms at two of them, D2 (73.4 Hz) only at the third.
    The room's note is G1: one board at a mode is that position's, not the room's."""
    import dataclasses
    clock = Clock(DAY0)
    tempo = FakeTempo()
    macs = [MAC, "aa:bb:cc:00:00:02", "aa:bb:cc:00:00:03"]
    tempo.boards = {m: object() for m in macs}
    m = BoomyNotes(tempo, wall=clock)
    rng = np.random.default_rng(3)
    for _ in range(30):
        k = int(rng.integers(28, 40))
        tempo.on = True
        for _ in range(90):
            clock.t += 1
            for mac, hz in zip(macs, (49.0, 49.0, 73.4)):
                msg = type2(spectrum(rng, k, 6.0, hz))
                m.on_message(dataclasses.replace(msg, mac=mac), clock.t)
        tempo.on = False
        for _ in range(6):
            clock.t += 1
            for mac in macs:
                m.on_message(dataclasses.replace(type2(spectrum(rng, k, -30) - 40), mac=mac), clock.t)
    r = m.results(clock.t)
    assert r["source"] == "room" and r["board"] == MAC and r["boards"] == sorted(macs)
    assert r["top"]["note"] == "G1"
    assert "D2" not in [n["note"] for n in r["evening"]["notes"]]
    assert m.board_results(macs[2])["evening"]["notes"][0]["note"] == "D2"   # that position's own


def test_one_board_is_that_board():
    clock = Clock(DAY0)
    m = BoomyNotes(FakeTempo(), wall=clock)
    evening(m, clock, np.random.default_rng(1), tracks=30)
    assert m.results(clock.t)["source"] == "board"
