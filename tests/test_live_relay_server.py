"""SPEC-084 section 4: the relay's server: /live with a slow and a fast client, /health, the web files, the tty."""
import asyncio
import functools
import json
import os
import struct
import sys
import urllib.request
from pathlib import Path

import pytest
from websockets.asyncio.client import connect

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "live-sound" / "host"))
from live_relay import frames, server
from live_relay.__main__ import Pipeline, read_device
from live_relay.records import Record
from live_relay.slots import Slots

FIX = Path(__file__).parent / "fixtures"
RECORDS = json.loads((FIX / "live_gateway" / "records.json").read_text())
MAC_A, MAC_B = "aa:bb:cc:dd:ee:10", "aa:bb:cc:dd:ee:11"


def frame_with_seq(type_file, seq, i=0):
    f = frames.parse(bytes.fromhex(json.loads((FIX / "live_frame" / type_file).read_text())[i]["hex"]))
    raw = bytearray(f.wire)
    struct.pack_into("<H", raw, 5, seq)
    return frames.parse(bytes(raw))


def put(slots, f, mac=MAC_A):
    return slots.put(Record(10_000_000, mac, -50, f.wire), f)


def arun(fn):
    """No pytest-asyncio here: run the coroutine test on its own loop."""
    return functools.wraps(fn)(lambda *a, **k: asyncio.run(fn(*a, **k)))


async def settle():
    for _ in range(5):
        await asyncio.sleep(0.01)


def seqs(messages):
    return [struct.unpack_from("<H", m, 19 + 5)[0] for m in messages]


@arun
async def test_slow_client_gets_newest_fast_client_all():
    slots = Slots()
    release = asyncio.Event()
    slow_got, fast_got = [], []

    async def slow_send(m):
        slow_got.append(m)
        await release.wait()

    async def fast_send(m):
        fast_got.append(m)

    slow, fast = server.Client(slow_send), server.Client(fast_send)
    slots.subscribe(slow.offer)
    slots.subscribe(fast.offer)
    tasks = [asyncio.create_task(c.run()) for c in (slow, fast)]
    for seq in range(1, 7):
        put(slots, frame_with_seq("vectors.json", seq))
        put(slots, frame_with_seq("vectors.json", 100 + seq, 1), MAC_B)
        await settle()
    assert len(fast_got) == 12
    assert seqs(slow_got) == [1]   # stuck in its first send
    release.set()
    await settle()
    # seq 1 and 101 were already taken; the pending 2..5 / 102..105 collapsed into the newest
    assert sorted(seqs(slow_got)) == [1, 6, 101, 106]
    for t in tasks:
        t.cancel()


@arun
async def test_slow_client_keeps_event_queue_and_types_separate():
    release = asyncio.Event()
    got = []

    async def send(m):
        got.append(m)
        await release.wait()

    slots = Slots()
    c = server.Client(send)
    slots.subscribe(c.offer)
    task = asyncio.create_task(c.run())
    put(slots, frame_with_seq("vectors.json", 1))
    await settle()
    for seq in range(3):
        put(slots, frame_with_seq("vectors.json", 10 + seq))
        put(slots, frame_with_seq("vectors_type2.json", 20 + seq))
        put(slots, frame_with_seq("vectors_type3.json", 30 + seq))
    release.set()
    await settle()
    assert seqs(got) == [1, 12, 22, 30, 31, 32]   # type 1 first, then 2, then the events in order
    task.cancel()


@pytest.fixture
def web(tmp_path):
    (tmp_path / "client.js").write_text("export const placeholder = 1;\n")
    (tmp_path / "worker.js").write_text("// worker\n")
    (tmp_path / "secret.txt").write_text("outside")
    (tmp_path / "web").mkdir()
    for n in ("client.js", "worker.js"):
        (tmp_path / "web" / n).write_text((tmp_path / n).read_text())
    return tmp_path / "web"


def fetch(url):
    try:
        with urllib.request.urlopen(url, timeout=5) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


@arun
async def test_http_and_live(web):
    slots = Slots()
    srv = await server.serve("127.0.0.1", 0, slots, web_dir=web)
    port = srv.sockets[0].getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    loop = asyncio.get_running_loop()
    try:
        async with connect(f"ws://127.0.0.1:{port}/live", compression=None) as ws:
            await settle()
            f = frame_with_seq("vectors.json", 5)
            put(slots, f)
            m = await asyncio.wait_for(ws.recv(), 2)
            assert isinstance(m, bytes) and m[19:] == f.wire and len(m) == 85
            put(slots, frame_with_seq("vectors_type4.json", 1))
            m4 = await asyncio.wait_for(ws.recv(), 2)
            assert len(m4) == 19 + 41
            status, headers, body = await loop.run_in_executor(None, fetch, base + "/health")
            health = json.loads(body)
            assert status == 200 and headers["Access-Control-Allow-Origin"] == "*"
            assert set(health["boards"][MAC_A]["frames_per_s"]) == {"1", "4"}
            assert {"record_drops", "uptime_s"} <= set(health)
        for path in ("/client.js", "/worker.js"):
            status, headers, body = await loop.run_in_executor(None, fetch, base + path)
            assert status == 200 and headers["Access-Control-Allow-Origin"] == "*"
            assert "javascript" in headers["Content-Type"] and body == (web / path[1:]).read_bytes()
        for path in ("/nope.js", "/", "/../secret.txt", "/%2e%2e/secret.txt"):
            status, headers, _ = await loop.run_in_executor(None, fetch, base + path)
            assert status == 404 and headers["Access-Control-Allow-Origin"] == "*"
    finally:
        srv.close()
        await srv.wait_closed()


@arun
async def test_device_to_slots_and_reopen():
    slots = Slots()
    pipe = Pipeline(slots)
    master, slave = os.openpty()
    path = os.ttyname(slave)
    task = asyncio.create_task(read_device(path, pipe, reopen_s=0.05))
    try:
        await settle()
        os.write(master, b"\x00junk" + bytes.fromhex(RECORDS[0]["hex"]) + bytes.fromhex(RECORDS[3]["hex"]))
        await settle()
        assert set(slots.boards) == {"aa:bb:cc:dd:ee:10", "aa:bb:cc:dd:ee:11"}
        assert slots.bad_frames == 0
    finally:
        task.cancel()
        os.close(master)
        os.close(slave)


def test_pipeline_counts_bad_frames_and_drops():
    slots = Slots()
    pipe = Pipeline(slots)
    bad = bytearray(bytes.fromhex(RECORDS[0]["hex"]))
    bad[30] ^= 1
    pipe.feed(bytes(bad) + bytes.fromhex(RECORDS[0]["hex"]))
    assert slots.record_drops == 1 and slots.boards
