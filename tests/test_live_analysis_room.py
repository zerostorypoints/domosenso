"""SPEC-093 Part A: the room source from several calibrated boards, on synthetic type-1 frames."""
import json
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"))
from live_analysis import room as rm
from live_analysis.feed import Message
from live_analysis.room import BANDS, Room, decode, encode

A, B, C = "aa:bb:cc:00:00:01", "aa:bb:cc:00:00:02", "aa:bb:cc:00:00:03"
HEADER = 19


def frame(mac, dbfs, grid, flags=1):
    db = np.broadcast_to(np.asarray(dbfs, dtype=float), (BANDS,))
    body = bytes(min(255, max(0, round(-v * 2))) for v in db) + bytes(16) + bytes([255] * 12)
    return Message(mac, 0.0, 30_000, 1, flags, 0, grid, body)


def room(**kw):
    r = Room(**kw)
    for mac in (A, B, C):
        assert r.set_offsets(mac, 120.0, [0] * BANDS) == (True, "stored")
    return r


def warm(r, macs, t=-1.0):
    """One step with every board, so each counts as fresh (a board not yet seen is not waited for)."""
    for mac in macs:
        r.on_message(frame(mac, -60.0, 0), t)


def body(out):
    assert len(out) == 1 and out[0][3] == rm.TYPE
    return decode(out[0][HEADER:])


def test_encode_decode_roundtrip():
    spl = np.array([40.0 + i for i in range(BANDS)])
    spl[30] = np.nan
    floor = np.zeros(BANDS, dtype=bool)
    floor[[27, 29]] = True
    f = encode(5, 1234, True, spl, floor, 3)
    assert len(f) == HEADER + rm.BODY
    assert f[:2] == b"DS" and f[2] == 1 and f[3] == 17 and f[4] == 1
    d = decode(f[HEADER:])
    assert d["spl"][:30] == [40.0 + i for i in range(30)] and np.isnan(d["spl"][30])
    assert [i for i, x in enumerate(d["floor"]) if x] == [27, 29] and d["boards"] == 3


def test_mean_in_db_by_default_and_power_as_option():
    for mode, want in (("mean_db", 70.0), ("power", 10 * np.log10((10 ** 6.0 + 10 ** 8.0) / 2))):
        r = room(mode=mode)
        warm(r, (A, B))
        r.on_message(frame(A, -60.0, 10), 0.0)               # 60 dB SPL
        out = r.on_message(frame(B, -40.0, 10), 0.01)        # 80 dB SPL; C has never sent: not waited for
        assert body(out)["spl"][5] == pytest.approx(want, abs=0.5)
        assert body(out)["boards"] == 2


def test_waits_for_fresh_boards_then_sends_after_60_ms():
    r = room()
    for g in range(3):                                         # all three are fresh
        for mac in (A, B, C):
            r.on_message(frame(mac, -50.0, g), g * 0.0427)
    assert r.on_message(frame(A, -50.0, 3), 0.20) == []        # B and C still owed
    assert r.on_message(frame(B, -50.0, 3), 0.21) == []
    assert r.tick(0.25) == []                                  # 50 ms: still waiting for C
    out = r.tick(0.261)
    assert body(out)["boards"] == 2
    assert r.on_message(frame(C, -50.0, 3), 0.27) == []        # late: its step went out


def test_a_silent_board_is_out_after_a_second():
    r = room()
    for g in range(2):
        for mac in (A, B):
            r.on_message(frame(mac, -50.0, g), g * 0.04)
    out = r.on_message(frame(A, -50.0, 40), 1.2)               # B last sent at 0.04 s: out, A alone
    assert body(out)["boards"] == 1


def test_one_board_is_that_board_and_offsets_apply():
    r = Room()
    r.set_offsets(A, 100.0, [0] * 30 + [5])
    out = r.on_message(frame(A, -50.0, 1), 0.0)
    d = body(out)
    assert d["spl"][0] == 50.0 and d["spl"][30] == 55.0 and d["boards"] == 1


def test_a_board_without_offsets_stays_out():
    r = Room()
    assert r.on_message(frame(A, -50.0, 1), 0.0) == []
    assert r.results(0.1)["state"] == "no_offsets"


def test_floor_learned_per_board_leaves_the_band_and_flags_it():
    r = room()
    t, g = 0.0, 0
    # 40 s (the floor needs 30 one-second samples): A and B quiet treble at their floor (band 28 at 30 dB SPL), music in band 5
    for _ in range(40):
        for k in range(23):
            for mac in (A, B):
                db = np.full(BANDS, -60.0 + 10 * np.sin(g / 7))   # music moves; the treble sits at the floor
                db[28] = -90.0
                r.on_message(frame(mac, db, g), t)
            g += 1
            t += 0.0427
    assert r.boards[A].floor is not None
    db_music = np.full(BANDS, -60.0)
    db_music[28] = -90.0
    db_hot = db_music.copy()
    db_hot[28] = -60.0                                         # B hears treble now; A stays at its floor
    r.on_message(frame(A, db_music, g), t)
    d = body(r.on_message(frame(B, db_hot, g), t + 0.01))
    assert d["spl"][28] == 60.0 and not d["floor"][28]         # A left the band: B alone
    g += 1
    r.on_message(frame(A, db_music, g), t + 0.05)
    d = body(r.on_message(frame(B, db_music, g), t + 0.06))
    assert d["floor"][28] and not d["floor"][5]


def test_weights_tilt_the_mean():
    r = room(weights={A: 3.0})
    warm(r, (A, B))
    r.on_message(frame(A, -60.0, 1), 0.0)
    d = body(r.on_message(frame(B, -40.0, 1), 0.01))
    assert d["spl"][0] == pytest.approx((3 * 60 + 80) / 4, abs=0.5)


def test_offsets_are_checked_and_kept(tmp_path):
    r = Room(state_dir=str(tmp_path))
    assert r.set_offsets("nope", 1, [0] * BANDS)[0] is False
    assert r.set_offsets(A, "x", [0] * BANDS)[0] is False
    assert r.set_offsets(A, 120, [0] * 30)[0] is False
    assert r.set_offsets(A.upper(), 120, ["0"] * 30 + [""]) == (True, "stored")
    again = Room(state_dir=str(tmp_path))
    assert list(again.offsets) == [A] and again.offsets[A][0] == 120.0


def test_results_level_and_state():
    r = Room()
    assert r.results(0.0)["state"] == "no_offsets"
    r.set_offsets(A, 120.0, [0] * BANDS)
    for g in range(30):
        r.on_message(frame(A, -50.0, g), g * 0.0427)
    res = r.results(1.3)
    assert res["state"] == "live" and res["boards"] == [A]
    # 70 dB SPL in every band, A-weighted and summed: about 81 dB(A)
    assert res["level_db"] == pytest.approx(10 * np.log10((10 ** ((70 + rm.A_WEIGHT[:30]) / 10)).sum()
                                                          + 10 ** ((70 + rm.A_WEIGHT[30]) / 10)), abs=0.2)
    assert r.results(5.0)["state"] == "none" and r.results(5.0)["level_db"] is None
    json.dumps(res)


def test_the_landscape_takes_the_room_while_it_is_live():
    from live_analysis.landscape import ROOM_SHIFT_DB, Landscape

    class Tempo:
        chosen = A
        boards = {A: object()}

        def music(self, mac, now_s):
            return True

        def results(self):
            return {"bpm": None, "state": "searching"}

    land = Landscape(Tempo(), wall=lambda: 1_800_000_001.0)
    r = room(on_step=land.on_room)
    warm(r, (A, B))
    r.on_message(frame(A, -50.0, 1), 0.0)
    r.on_message(frame(B, -30.0, 1), 0.01)
    assert land.board == "room" and land.cur.frames == 2
    want = 10 ** ((80.0 - ROOM_SHIFT_DB) / 10)
    assert land.cur.power[0] == pytest.approx((want + 10 ** ((60.0 - ROOM_SHIFT_DB) / 10)) , rel=0.01)
    land.on_message(frame(A, -50.0, 2), 0.05)                 # the chosen board's own frame: not a column
    assert land.cur.frames == 2


def test_encoder_matches_the_clients_shared_vector():
    """The same bytes the browser client decodes (live_relay/web/room.test.mjs, ROOM_VECTOR_HEX)."""
    import re
    src = (Path(__file__).resolve().parents[1] / "components/live-sound/host/live_relay/web/room.test.mjs").read_text()
    block = src[src.index("ROOM_VECTOR_HEX ="):src.index(";", src.index("ROOM_VECTOR_HEX ="))]
    want = "".join(re.findall(r'"([0-9a-f]+)"', block))
    spl = np.array([20.0 + i for i in range(BANDS)])
    spl[3] = 60.5
    spl[30] = np.nan
    floor = np.zeros(BANDS, dtype=bool)
    floor[[22, 29, 30]] = True
    assert encode(7, 123456, True, spl, floor, 3, laeq=61.0).hex() == want


def test_level_is_the_energy_mean_of_the_boards_a_weighted_levels():
    """Amendment 1: ISO 3382-2's spatial average, not the dB mean the bands' shape uses."""
    r = room()
    warm(r, (A, B))
    r.on_message(frame(A, -60.0, 10), 0.0)
    d = body(r.on_message(frame(B, -40.0, 10), 0.01))
    la = lambda spl: 10 * np.log10((10 ** ((spl + rm.A_WEIGHT) / 10)).sum())
    want = 10 * np.log10((10 ** (la(60.0) / 10) + 10 ** (la(80.0) / 10)) / 2)
    assert d["laeq"] == pytest.approx(want, abs=0.06)
    assert d["laeq"] > la(70.0) + 2                       # the dB mean would under-read the room
    assert decode(encode(1, 1, True, np.full(BANDS, 50.0), np.zeros(BANDS, bool), 1)[HEADER:])["laeq"] is None



def test_frame_laeq_is_a_1_s_laeq_that_stays_calm_over_a_burst():
    """The screen's number: a step's level swings with the music (~23 steps a second); the frame
    carries the energy mean of the last second, like a board's own LAeq."""
    r = room()
    warm(r, (A,), t=-5.0)
    shown = []
    for i in range(46):                                    # 2 s of steps, 10 dB up and down each step
        t = i / 23
        shown.append(body(r.on_message(frame(A, -60.0 if i % 2 else -50.0, 2 * (i + 1)), t))["laeq"])
    late = shown[23:]                                      # a full second in the window
    assert max(late) - min(late) <= 0.6                    # one step moved it by 10 dB before
    la = lambda spl: 10 * np.log10((10 ** ((spl + rm.A_WEIGHT) / 10)).sum())
    want = 10 * np.log10((10 ** (la(60.0) / 10) + 10 ** (la(70.0) / 10)) / 2)
    assert late[-1] == pytest.approx(want, abs=0.6)

def test_crest_is_the_median_of_the_fresh_boards():
    import struct as st
    r = room()
    for mac, crest, t in ((A, 12.0, 0.0), (B, 13.0, 0.0), (C, 20.0, -10.0)):   # C's is stale
        body4 = st.pack("<9h", 700, 750, 900, round(crest * 10), 0, 400, 0, 0, 0) + bytes(4)
        r.on_message(Message(mac, 0.0, 0, 4, 1, 0, 0, body4), t)
    warm(r, (A, B), t=0.5)
    assert r.crest(1.0) == 12.5
    assert r.results(1.0)["crest"] == 12.5


def _play(r, macs, seconds, db_of, t0=0.0):
    """Steps on the shared grid, 23.4 a second, each board's frame from db_of(mac, step)."""
    t, g = t0, int(t0 / rm.HOP_S) + 1
    for _ in range(int(seconds / rm.HOP_S)):
        for mac in macs:
            r.on_message(frame(mac, db_of(mac, g), g), t)
        g += 1
        t += rm.HOP_S
    return t


def test_check_listens_first_then_finds_a_board_off_by_8_db():
    """SPEC-094: after 5 minutes of music, a board whose 1-4 kHz is 8 dB from the room is to check;
    the boards that agree are not."""
    r = room()
    off = {A: 0.0, B: 0.0, C: -12.0}                  # C reads 12 dB low: the room's dB mean moves 4 dB
    music = lambda mac, g: -50.0 + off[mac] + 5 * np.sin(g / 9)
    t = _play(r, (A, B, C), 60, music)
    assert r.check(t)["state"] == "listening"
    t = _play(r, (A, B, C), 300, music, t0=t)
    c = r.check(t)
    assert c["state"] == "check" and c["calibrated"] == 3
    assert c["findings"] == [{"board": C, "finding": "calibration"}]
    by = {b["mac"]: b for b in c["boards"]}
    assert by[C]["agree_db"] == pytest.approx(-8.0, abs=0.3) and by[A]["agree_db"] == pytest.approx(4.0, abs=0.3)
    assert by[A]["minutes"] >= 5


def test_check_ok_one_board_and_none():
    r = room()
    music = lambda mac, g: -50.0 + 5 * np.sin(g / 9)
    t = _play(r, (A, B), 330, music)
    assert r.check(t)["state"] == "ok"
    assert r.check(t + 5)["state"] == "none"           # every board silent for a second
    solo = room()
    t = _play(solo, (A,), 10, music)
    assert solo.check(t)["state"] == "one_board"


def test_quiet_rooms_and_uncalibrated_boards():
    """Under 45 dB(A) nothing is sampled; a board without offsets is named; a calibrated flag
    turned off takes a board out of the room."""
    r = room()
    t = _play(r, (A, B), 20, lambda mac, g: -110.0)   # 10 dB SPL: silence
    assert all(b["minutes"] == 0 for b in r.check(t)["boards"])
    stranger = "aa:bb:cc:00:00:09"
    r.on_message(frame(stranger, -50.0, 99999), t)
    assert {"board": stranger, "finding": "not_calibrated"} in r.check(t)["findings"]
    assert r.set_offsets(B, 120, [0] * BANDS, calibrated=False) == (True, "not_calibrated")
    assert B not in r.offsets and B not in r.boards


def test_old_chroma_firmware_is_named():
    import dataclasses
    r = room()
    r.on_message(dataclasses.replace(frame(A, -50.0, 1), body=frame(A, -50.0, 1).body[:47] + bytes([10] * 12)), 0.0)
    assert {"board": A, "finding": "old_firmware"} in r.check(0.1)["findings"]
