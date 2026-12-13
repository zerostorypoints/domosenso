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
    # only seq 1 was in flight; everything behind it was replaceable, so 101 never goes out
    assert sorted(seqs(slow_got)) == [1, 6, 106]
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


def test_pipeline_drops_and_counts_short_type2():
    from live_relay.records import crc16
    v = json.loads((FIX / "live_frame" / "vectors_type2.json").read_text())[0]
    payload = bytearray.fromhex(v["hex"])
    payload[19 + 9] = 206            # one bin more than the frame carries
    body = struct.pack("<Q", 1_000_000) + bytes(6) + struct.pack("<b", -60) + bytes(payload)
    head = struct.pack("<H", len(body))
    rec = b"\xa5\x5a" + head + body + struct.pack("<H", crc16(head + body))
    slots = Slots()
    Pipeline(slots).feed(rec)
    assert slots.bad_frames == 1 and slots.record_drops == 0 and not slots.boards


@arun
async def test_device_loss_reopens_and_drops_partial_record(tmp_path):
    slots = Slots()
    pipe = Pipeline(slots)
    link = tmp_path / "tty"
    master, slave = os.openpty()
    os.symlink(os.ttyname(slave), link)
    task = asyncio.create_task(read_device(str(link), pipe, reopen_s=0.05))
    try:
        await settle()
        first = bytes.fromhex(RECORDS[0]["hex"])
        os.write(master, first[:40])       # cut in the middle, then the device goes away
        await settle()
        os.close(master)
        os.close(slave)
        link.unlink()
        await asyncio.sleep(0.2)           # several failed reopens: the path is gone
        master, slave = os.openpty()
        os.symlink(os.ttyname(slave), link)
        await asyncio.sleep(0.2)
        os.write(master, bytes.fromhex(RECORDS[3]["hex"]))
        await settle()
        # the stale 40 bytes did not swallow the new record
        assert set(slots.boards) == {MAC_B} and slots.record_drops == 0
    finally:
        task.cancel()
        os.close(master)
        os.close(slave)


def test_stamps_stay_bounded_without_health():
    t = [0.0]
    slots = Slots(mono=lambda: t[0])
    f = frame_with_seq("vectors.json", 1)
    for _ in range(5000):
        put(slots, f)
        t[0] += 0.01                         # 50 s at 100/s, health() never called
    n = len(slots.boards[MAC_A].stamps[1])
    assert n <= 100 * 5 + 2                  # RATE_WINDOW worth of frames, no more


def ws_frames(raw: bytes) -> list:
    """Unmasked server-to-client binary frames of a raw byte stream (lengths up to 65535)."""
    out, i = [], 0
    while i + 2 <= len(raw):
        n, i = raw[i + 1] & 0x7F, i + 2
        if n == 126:
            n, i = struct.unpack_from(">H", raw, i)[0], i + 2
        out.append(raw[i:i + n])
        i += n
    return out


@arun
async def test_stalled_socket_keeps_delay_bounded():
    """A real client that stops reading: what the relay buffers stays a few frames and the newest still arrives.

    The client is a bare socket (the websockets client would read everything into its own queue and hide
    the stall); both socket buffers are small, as the kernel's would otherwise hold far more than the
    relay's own write limit (macOS ignores that on loopback, hence the two phases and the tolerant bound)."""
    import socket
    slots = Slots()
    srv = await server.serve("127.0.0.1", 0, slots)
    port = srv.sockets[0].getsockname()[1]
    loop = asyncio.get_running_loop()
    sock = socket.socket()
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
    sock.setblocking(False)
    await loop.sock_connect(sock, ("127.0.0.1", port))
    await loop.sock_sendall(sock, b"GET /live HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                            b"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n")
    head = b""
    while b"\r\n\r\n" not in head:
        head += await loop.sock_recv(sock, 1)
    assert b" 101 " in head.split(b"\r\n")[0]
    try:
        # Phase 1: feed until the relay's socket stops taking data (whatever the kernel holds for a
        # client that reads nothing; macOS ignores a small SO_RCVBUF on loopback and takes MBs).
        (conn,) = srv.connections
        seq = 0
        while not conn.transport.get_write_buffer_size() >= server.WRITE_LIMIT[0]:
            seq += 1
            assert seq < 30000, "the socket never filled"
            put(slots, frame_with_seq("vectors_type2.json", seq))
            await asyncio.sleep(0.0005)
        await settle()
        # Phase 2: the kernel is full, so the relay's own buffers are all that can still grow.
        total = 10500
        for seq in range(10001, total + 1):
            put(slots, frame_with_seq("vectors_type2.json", seq))
            await asyncio.sleep(0.002)
            assert conn.transport.get_write_buffer_size() <= server.WRITE_LIMIT[0] + 2 * 458
        raw = b""
        while True:
            try:
                chunk = await asyncio.wait_for(loop.sock_recv(sock, 65536), 0.5)
            except asyncio.TimeoutError:
                break
            if not chunk:
                break
            raw += chunk
        got = ws_frames(raw)
        assert seqs(got)[-1] == total            # the newest frame is what the client ends on
        late = [q for q in seqs(got) if q > 10000]
        # The relay's write buffer stayed within its limit while stalled (asserted above); of the 500
        # offered meanwhile, the kernel took what its window allowed and the rest was replaced, not queued.
        assert len(late) < 450, len(late)
    finally:
        sock.close()
        srv.close()
        await srv.wait_closed()
