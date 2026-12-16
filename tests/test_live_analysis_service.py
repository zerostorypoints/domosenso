"""SPEC-085 §1: the analysis service against a real relay: /live in, type 16 out, /analysis, record/replay."""
import asyncio
import functools
import json
import struct
import sys
import urllib.request
from pathlib import Path

from websockets.asyncio.client import connect

HOST = Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"
sys.path.insert(0, str(HOST))
from live_analysis import record, rhythm_frame
from live_analysis.service import Analysis, run_feed, serve_results
from live_relay import frames, server
from live_relay.records import Record
from live_relay.slots import Slots

MAC = "aa:bb:cc:dd:ee:10"
RATE = 93.75


def arun(fn):
    return functools.wraps(fn)(lambda *a, **k: asyncio.run(fn(*a, **k)))


def board_frame(grid, beat_blocks):
    bands = bytes([round(-(-30 - 15) * 2)] * 31)
    ons = []
    for b in range(4):
        q = 2 * grid - 3 + b
        ons += [96 if q in beat_blocks else 2, 2, 1, 1]
    return frames.parse(b"DS" + struct.pack("<BBBHqI", 1, 1, 1, grid & 0xFFFF, grid, 0) + bands + bytes(ons))


def levels_frame():
    body = struct.pack("<9h", 700, 0, 0, 0, 0, 400, 0, 0, 0) + bytes(4)
    return frames.parse(b"DS" + struct.pack("<BBBHqI", 1, 4, 1, 0, 0, 0) + body)


@arun
async def test_service_publishes_rhythm_and_serves_analysis(tmp_path):
    slots = Slots()
    relay = await server.serve("127.0.0.1", 0, slots)
    rport = relay.sockets[0].getsockname()[1]
    analysis = Analysis()
    results = await serve_results("127.0.0.1", 0, analysis)
    aport = results.sockets[0].getsockname()[1]
    feed = asyncio.create_task(run_feed(f"http://127.0.0.1:{rport}", analysis))
    try:
        async with connect(f"ws://127.0.0.1:{rport}/live", compression=None) as live:
            for _ in range(50):
                if slots.publishers:
                    break
                await asyncio.sleep(0.02)
            grid0 = 1_000_000
            beats = {2 * grid0 - 3 + round(i * 60 / 120 * RATE) for i in range(40)}
            for i in range(int(3 * RATE / 4)):
                grid = grid0 + 2 * i
                if i % 23 == 0:
                    f4 = levels_frame()
                    slots.put(Record(grid * 64000 // 3 + 30_000, MAC, -50, f4.wire), f4)
                f = board_frame(grid, beats)
                slots.put(Record(grid * 64000 // 3 + 30_000, MAC, -50, f.wire), f)
                await asyncio.sleep(0)
            got16 = None
            for _ in range(400):
                m = await asyncio.wait_for(live.recv(), 2)
                # the first may be the once-a-second "no music" frame sent before any music
                if m[19 + 3] == 16 and rhythm_frame.decode(m[38:])["state"] != "none":
                    got16 = m
                    break
            assert got16 is not None and got16[12:18] == bytes.fromhex("024453410000")
        loop = asyncio.get_running_loop()
        body = await loop.run_in_executor(
            None, lambda: urllib.request.urlopen(f"http://127.0.0.1:{aport}/analysis", timeout=5).read())
        tempo = json.loads(body)["tempo"]
        assert tempo["component"] == "live-sound" and tempo["board"] == MAC
        assert {"bpm", "confidence", "state", "age_ms"} <= set(tempo)
    finally:
        feed.cancel()
        relay.close()
        results.close()
        await relay.wait_closed()
        await results.wait_closed()


def test_record_file_roundtrip_and_replay(tmp_path):
    path = tmp_path / "rec.bin"
    grid0 = 1_000_000
    beats = {2 * grid0 - 3 + round(i * 60 / 120 * RATE) for i in range(60)}
    with path.open("wb") as fh:
        for i in range(int(14 * RATE / 4)):
            grid = grid0 + 2 * i
            t = i * 4 / RATE
            for f in ([levels_frame()] if i % 23 == 0 else []) + [board_frame(grid, beats)]:
                msg = slots_message(f)
                fh.write(struct.pack("<dI", t, len(msg)) + msg)
    assert sum(1 for _ in record.read(path)) > 300
    out = record.replay(path, Analysis())
    locked = [rhythm_frame.decode(f[19:]) for _, f in out if rhythm_frame.decode(f[19:])["state"] == "locked"]
    assert locked and abs(locked[-1]["bpm"] - 120) <= 0.5


def slots_message(f):
    return struct.pack("<di", 0.0, 30_000) + bytes.fromhex(MAC.replace(":", "")) + b"\xce" + f.wire


def test_analysis_results_include_energy():
    results = Analysis().results()
    assert set(results) == {"tempo", "energy", "boomy", "room_curve", "landscape", "room", "reference"}
    assert results["boomy"]["state"] == "none"
    assert results["room_curve"]["state"] == "none"
    assert results["room"]["state"] == "no_offsets" and results["room"]["level_db"] is None
    assert "age_ms" in results["energy"]
    land = results["landscape"]
    assert land["columns"] == 0 and land["harmony"] == "ok" and land["column_s"] == 4
    assert len(land["bands_hz"]) == 24 and land["age_ms"] is None


@arun
async def test_room_curve_mark_and_clear_over_http():
    """SPEC-091: Home Assistant's rest_command marks "before" and ends the comparison with a GET."""
    import urllib.error
    analysis = Analysis()
    srv = await serve_results("127.0.0.1", 0, analysis)
    port = srv.sockets[0].getsockname()[1]
    loop = asyncio.get_running_loop()

    def get(path):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=5) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())
    try:
        assert await loop.run_in_executor(None, get, "/room_curve/mark") == (409, {"ok": False, "result": "too_early"})
        assert await loop.run_in_executor(None, get, "/room_curve/clear") == (200, {"ok": True, "result": "cleared"})
    finally:
        srv.close()
        await srv.wait_closed()


@arun
async def test_landscape_volume_over_http():
    """SPEC-092 §2: Home Assistant reports the player's volume with a GET; a bad level is refused."""
    import urllib.error
    analysis = Analysis()
    srv = await serve_results("127.0.0.1", 0, analysis)
    port = srv.sockets[0].getsockname()[1]
    loop = asyncio.get_running_loop()

    def get(path):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=5) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())
    try:
        assert await loop.run_in_executor(None, get, "/landscape/volume?level=0.35") == (200, {"ok": True, "result": "measuring"})
        assert analysis.landscape.level == 0.35
        for bad in ("?level=1.5", "?level=abc", "", "?level=-1.0"):
            status, body = await loop.run_in_executor(None, get, "/landscape/volume" + bad)
            assert status == 400 and body["ok"] is False, bad
        status, body = await loop.run_in_executor(None, get, "/analysis")
        assert status == 200 and body["landscape"]["volume_level"] == 0.35
        assert body["reference"] == {"state": "off", "device": None, "rate": None, "level_dbfs": None,
                                     "key": None, "agree": None}
        start = analysis.landscape.wall() - 5
        assert await loop.run_in_executor(None, get, f"/landscape/track?start={start}") == (200, {"ok": True, "result": "start"})
        for bad in ("?start=abc", ""):
            status, body = await loop.run_in_executor(None, get, "/landscape/track" + bad)
            assert status == 400 and body["ok"] is False, bad
    finally:
        srv.close()
        await srv.wait_closed()
