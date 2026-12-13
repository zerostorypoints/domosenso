"""SPEC-084 section 3-4: the relay's USB record reader and frame parser, against the shared fixtures."""
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"))
from live_relay import frames
from live_relay.records import Reader, crc16

FIX = Path(__file__).parent / "fixtures"
RECORDS = json.loads((FIX / "live_gateway" / "records.json").read_text())
V1 = json.loads((FIX / "live_frame" / "vectors.json").read_text())


def raw(i):
    return bytes.fromhex(RECORDS[i]["hex"])


def test_crc_check_value():
    assert crc16(b"123456789") == 0x29B1  # CRC-16/CCITT-FALSE


def test_records_fixtures():
    r = Reader()
    got = r.feed(b"".join(raw(i) for i in range(len(RECORDS))))
    assert r.drops == 0 and len(got) == len(RECORDS)
    for rec, want in zip(got, RECORDS):
        assert (rec.rx_tsf, rec.mac, rec.rssi) == (want["rx_tsf"], want["mac"], want["rssi"])
        assert rec.payload == bytes.fromhex(want["payload"])


def test_records_split_across_feeds():
    r = Reader()
    data = raw(2)
    got = r.feed(data[:5]) + r.feed(data[5:100]) + r.feed(data[100:])
    assert len(got) == 1 and got[0].payload == bytes.fromhex(RECORDS[2]["payload"])


def test_records_resync():
    garbage = bytes([0x00, 0x13, 0xFF, 0x42, 0xA5, 0x07])
    r = Reader()
    got = r.feed(garbage + raw(0) + raw(1)[:30] + raw(3) + raw(4))
    assert [g.mac for g in got] == [RECORDS[i]["mac"] for i in (0, 3, 4)]
    assert r.drops == 1


def test_records_crc():
    bad = bytearray(raw(0))
    bad[30] ^= 0x01
    r = Reader()
    got = r.feed(bytes(bad) + raw(1))
    assert [g.mac for g in got] == [RECORDS[1]["mac"]]
    assert r.drops == 1


def test_records_bad_length_does_not_stall():
    r = Reader()
    got = r.feed(b"\xa5\x5a\xff\xff" + raw(0))
    assert len(got) == 1 and r.drops == 1


def test_frames_vectors():
    for v in V1:
        f = frames.parse(bytes.fromhex(v["hex"]))
        assert f is not None
        assert (f.version, f.type, f.seq, f.grid, f.send_tsf, f.flags) == (1, 1, v["seq"], v["grid"], v["send_tsf"], v["flags"])
        assert f.wire == bytes.fromhex(v["hex"]) and f.body == f.wire[19:]
        assert list(f.body[31:]) == v["onsets"]


def test_frames_other_types():
    for name, t, size in (("vectors_type2", 2, 439), ("vectors_type3", 3, 35), ("vectors_type4", 4, 41)):
        for v in json.loads((FIX / "live_frame" / f"{name}.json").read_text()):
            b = bytes.fromhex(v["hex"])
            f = frames.parse(b)
            assert len(b) == size and f.type == t and f.grid == v["grid"] and f.seq == v["seq"]
            assert frames.parse(b[:-1]) is None  # too short


def test_frames_ignored():
    good = bytes.fromhex(V1[0]["hex"])
    assert frames.parse(b"XS" + good[2:]) is None
    assert frames.parse(good[:2] + b"\x02" + good[3:]) is None          # unknown version
    assert frames.parse(good[:3] + b"\x09" + good[4:]) is None          # unknown type
    assert frames.parse(b"") is None


def spike(seq, grid, send_tsf, proc, bands):
    # SpikeFrame of docs/spikes/2026-12-13-espnow/sender-on-516a6ae5.diff, packed.
    return struct.pack("<2sBBiIH31s", b"DS", 0, seq, grid, send_tsf, proc, bytes(bands))


def test_frames_v0_spike():
    bands = list(range(100, 131))
    p = spike(7, 500, 123456, 900, bands)
    assert len(p) == 45
    f = frames.parse(p)
    assert (f.version, f.type, f.seq, f.grid, f.send_tsf, f.flags) == (0, 1, 7, 1000, 123456, 1)
    assert f.body == bytes(bands) + bytes(16) and len(f.wire) == 66
    assert frames.parse(f.wire).grid == 1000
    unknown = frames.parse(spike(1, -1, 5, 0, bands))
    assert unknown.grid == -1 and unknown.flags == 0
    assert frames.parse(p[:-1]) is None


def test_age():
    grid = 1000
    assert frames.age_us(grid * 128000 // 6 + 25000, grid) == 25000
    assert frames.age_us(0, -1) is None
    assert frames.age_us(21_333_333 + 123, 1000) == 123                      # floor(1000 x 128000 / 6)
    assert frames.age_us(21_333_333 - 400_000, 1000) == -400_000             # small skew passes through


def test_age_other_epoch_is_unknown():
    # A board that roamed to another AP on the same channel: its TSF is in another epoch.
    start = 21_333_333
    assert frames.age_us(start - 500_000, 1000) == -500_000
    assert frames.age_us(start + 5_000_000, 1000) == 5_000_000
    assert frames.age_us(start - 500_001, 1000) is None
    assert frames.age_us(start + 5_000_001, 1000) is None
    assert frames.age_us(0, 1000) is None
    assert frames.age_us(2 ** 60, 1000) is None
    assert frames.age_us(0, 2 ** 40) is None


def test_frames_longer_payload_accepted():
    # SPEC-084 section 1: new fields go at the end; a receiver reads the length it knows
    b = bytes.fromhex(V1[0]["hex"]) + bytes(4)
    assert len(b) == 70
    f = frames.parse(b)
    assert f is not None and f.type == 1 and f.wire == b


def test_frames_type2_short_for_its_bins_dropped_and_counted():
    v = json.loads((FIX / "live_frame" / "vectors_type2.json").read_text())[0]
    b = bytearray.fromhex(v["hex"])
    assert b[19 + 9] == v["bins"] == 205
    assert frames.parse(bytes(b)) is not None
    b[19 + 9] = 206          # claims one bin more than it carries
    assert frames.parse(bytes(b)) is None
