"""SPEC-084 section 4: the relay's slots, newest frame wins."""
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"))
from live_relay import frames
from live_relay.records import Record
from live_relay.slots import Slots

FIX = Path(__file__).parent / "fixtures" / "live_frame"
MAC = "aa:bb:cc:dd:ee:10"


def frame_of(name, i=0):
    return frames.parse(bytes.fromhex(json.loads((FIX / name).read_text())[i]["hex"]))


def rec(frame, mac=MAC, rx_tsf=5_000_000, rssi=-60):
    return Record(rx_tsf, mac, rssi, frame.wire)


def test_message_layout():
    s = Slots(wall=lambda: 1234.5)
    f = frame_of("vectors.json")
    u = s.put(rec(f, rx_tsf=f.grid * 128000 // 6 + 25000, rssi=-54), f)
    rx_ms, age = struct.unpack_from("<di", u.message)
    assert (rx_ms, age) == (1234500.0, 25000)
    assert u.message[12:18] == bytes.fromhex("aabbccddee10") and struct.unpack_from("<b", u.message, 18)[0] == -54
    assert u.message[19:] == f.wire and len(u.message) == 19 + 66


def test_type1_with_chroma_passes_unchanged():
    """SPEC-092 §3a: type 1 grows to 78 bytes (12 chroma bytes at the end); the relay passes it whole."""
    old = frame_of("vectors.json")
    wire = old.wire + bytes(range(100, 112))
    f = frames.parse(wire)
    assert f is not None and f.type == 1 and len(f.body) == 59
    u = Slots().put(rec(f), f)
    assert u.message[19:] == wire and len(u.message) == 19 + 78


def test_message_unknown_age():
    s = Slots()
    f = frame_of("vectors.json", 2)
    assert f.grid == -1
    u = s.put(rec(f), f)
    assert struct.unpack_from("<i", u.message, 8)[0] == -(2 ** 31)


def test_slots_newest_wins():
    s = Slots()
    for name in ("vectors.json", "vectors_type2.json", "vectors_type4.json"):
        a, b = frame_of(name, 0), frame_of(name, 1)
        s.put(rec(a), a)
        s.put(rec(b), b)
        t = a.type
        assert s.boards[MAC].slots[t].message[19:] == b.wire
    # another board has its own slot
    a = frame_of("vectors.json", 0)
    s.put(rec(a, mac="aa:bb:cc:dd:ee:11"), a)
    assert s.boards["aa:bb:cc:dd:ee:11"].slots[1].message[19:] == a.wire
    assert s.boards[MAC].slots[1].message[19:] != a.wire


def test_slots_decay_queue():
    s = Slots()
    base = frame_of("vectors_type3.json")
    for seq in range(40):
        raw = bytearray(base.wire)
        struct.pack_into("<H", raw, 5, seq)
        f = frames.parse(bytes(raw))
        s.put(rec(f), f)
    q = s.boards[MAC].events
    assert list(q) == list(range(8, 40))
    assert 3 not in s.boards[MAC].slots


def test_subscribers_and_health():
    t = [100.0]
    s = Slots(wall=lambda: 1.0, mono=lambda: t[0])
    seen = []
    off = s.subscribe(seen.append)
    f = frame_of("vectors.json")
    for _ in range(10):
        s.put(rec(f, rssi=-70), f)
        t[0] += 0.5
    off()
    s.put(rec(f), f)
    assert len(seen) == 10
    h = s.health()
    assert h["boards"][MAC]["last_rssi"] == -60 and h["boards"][MAC]["frames_per_s"]["1"] > 0
    assert h["record_drops"] == 0 and h["uptime_s"] == 5.0
