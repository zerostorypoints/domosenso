"""SPEC-085 §2: derived frames on the relay: /publish (loopback only), the derived range, their age."""
import asyncio
import functools
import json
import struct
import sys
from pathlib import Path

from websockets.asyncio.client import connect

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"))
from live_relay import frames, server
from live_relay.frames import INT32_MIN
from live_relay.records import Record
from live_relay.slots import Slots

SOURCE = "02:44:53:41:00:00"
SOURCE_B = bytes.fromhex("024453410000")
MAC_A = "aa:bb:cc:dd:ee:10"


def arun(fn):
    return functools.wraps(fn)(lambda *a, **k: asyncio.run(fn(*a, **k)))


def derived(type_=16, grid=1000, seq=1, body=bytes(24)):
    return b"DS" + struct.pack("<BBBHqI", 1, type_, 1, seq, grid, 0) + body


class Clock:
    def __init__(self):
        self.t = 100.0

    def __call__(self):
        return self.t


def board_record(rx_tsf):
    f = frames.parse(b"DS" + struct.pack("<BBBHqI", 1, 1, 1, 0, 0, 0) + bytes(47))
    return Record(rx_tsf, MAC_A, -50, f.wire), f


def test_parse_derived_range_only():
    assert frames.parse(derived(16), derived=True).type == 16
    assert frames.parse(derived(31, body=b""), derived=True).body == b""
    for t in (1, 2, 3, 4, 15, 32):
        assert frames.parse(derived(t, body=bytes(500)), derived=True) is None
    # a board's path never takes a derived type
    assert frames.parse(derived(16)) is None


def test_derived_age_from_clock_line():
    mono = Clock()
    slots = Slots(wall=lambda: 1.0, mono=mono)
    grid = 3000
    frame_start = grid * 64000 // 3
    f = frames.parse(derived(grid=grid), derived=True)
    assert slots.derived_age(grid) is None            # no gateway record yet
    rec, bf = board_record(frame_start + 40_000)
    slots.put(rec, bf)
    assert slots.derived_age(grid) == 40_000
    mono.t += 0.25
    assert slots.derived_age(grid) == 290_000
    mono.t += 0.8                                     # 1.05 s since the last record
    assert slots.derived_age(grid) is None
    slots.put(*board_record(frame_start + 6_000_000))  # outside +5 s
    assert slots.derived_age(grid) is None
    slots.put(*board_record(frame_start - 600_000))    # under -0.5 s
    assert slots.derived_age(grid) is None
    assert slots.derived_age(-1) is None
    u = slots.put_derived(SOURCE, f)
    assert struct.unpack_from("<i", u.message, 8)[0] == INT32_MIN
    assert u.message[12:18] == SOURCE_B and u.message[18] == 0 and u.message[19:] == f.wire


def test_derived_slot_newest_wins_and_health():
    slots = Slots()
    for seq in (1, 2, 3):
        slots.put_derived(SOURCE, frames.parse(derived(seq=seq), derived=True))
    slot = slots.boards[SOURCE].slots[16]
    assert struct.unpack_from("<H", slot.message, 19 + 5)[0] == 3
    assert "16" in slots.health()["boards"][SOURCE]["frames_per_s"]


def test_loopback_gate_reads_the_peer():
    assert server._loopback(("127.0.0.1", 5000))
    assert server._loopback(("::1", 5000, 0, 0))
    assert server._loopback(("::ffff:127.0.0.1", 5000, 0, 0))
    for addr in (("203.0.113.20", 5000), ("::ffff:203.0.113.20", 1, 0, 0), None, ("localhost", 1)):
        assert not server._loopback(addr)


@arun
async def test_publish_to_live():
    slots = Slots()
    srv = await server.serve("127.0.0.1", 0, slots)
    port = srv.sockets[0].getsockname()[1]
    try:
        async with connect(f"ws://127.0.0.1:{port}/live", compression=None) as live, \
                connect(f"ws://127.0.0.1:{port}/publish", compression=None) as pub:
            await pub.send(SOURCE_B + derived(1, body=bytes(47)))   # a board type: refused
            await pub.send(b"\x01\x02")                              # too short: refused
            await pub.send(SOURCE_B + derived(16, seq=7))
            m = await asyncio.wait_for(live.recv(), 2)
            assert m[12:18] == SOURCE_B and m[19 + 3] == 16
            assert struct.unpack_from("<H", m, 19 + 5)[0] == 7
            assert slots.refused == 2
            assert slots.health()["publishers"] == {SOURCE: 1}
            assert MAC_A not in slots.boards                        # nothing reached a board's slot
        await asyncio.sleep(0.05)
        assert slots.health()["publishers"] == {}
        assert json.dumps(slots.health())
    finally:
        srv.close()
        await srv.wait_closed()
