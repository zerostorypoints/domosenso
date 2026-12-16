"""The analysis service (SPEC-085 §1): /live in, derived frames out on /publish, /analysis for HA."""
import asyncio
import json
import logging
import math
import time
from http import HTTPStatus
from urllib.parse import parse_qs

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve as ws_serve
from websockets.datastructures import Headers
from websockets.exceptions import ConnectionClosed, InvalidHandshake, InvalidURI
from websockets.http11 import Response

from .feed import SOURCE, decode
from .boomy import BoomyNotes
from .energy import EnergyMeter
from .landscape import Landscape
from .reference import Reference
from .room import Room
from .room_curve import RoomCurve
from .tempo import TempoTracker

log = logging.getLogger("live_analysis")
SOURCE_BYTES = bytes(int(x, 16) for x in SOURCE.split(":"))
RETRY_MAX_S = 8.0


class Analysis:
    """The modules behind one interface: each takes messages and ticks, and returns frames."""

    def __init__(self, rhythm_board: "str | None" = None, clock=time.monotonic,
                 state_dir: "str | None" = None, room_reference: "str | None" = None,
                 room_average: str = "mean_db", room_weights: "dict | None" = None,
                 reference_device: "str | None" = None) -> None:
        self.clock = clock
        self.reference = Reference(reference_device)        # SPEC-095: off without a device
        self.tempo = TempoTracker(rhythm_board)
        self.energy = EnergyMeter(self.tempo)
        self.boomy = BoomyNotes(self.tempo, state_dir)
        self.room_curve = RoomCurve(self.tempo, state_dir, room_reference)
        self.landscape = Landscape(self.tempo, self.boomy.excess_db, reference=self.reference)
        self.room = Room(room_average, room_weights, state_dir, on_step=self._on_room)
        self.updated_s = None

    def _on_room(self, spl, floor, now_s: float) -> None:
        self.landscape.on_room(spl, floor, now_s)
        self.energy.on_room(spl, floor, now_s)

    def on_bytes(self, data: bytes) -> "list[bytes]":
        msg = decode(data)
        if msg is None or msg.mac == SOURCE:   # our own frames come back on /live: skip them
            return []
        now = self.clock()
        out = self.tempo.on_message(msg, now)   # first: type 4 sets the board's over_db the meter reads
        self.energy.on_message(msg, now)
        self.boomy.on_message(msg, now)
        self.room_curve.on_message(msg, now)
        self.landscape.on_message(msg, now)
        if out:
            self.updated_s = self.clock()
        return out + self.room.on_message(msg, now)

    def tick(self) -> "list[bytes]":
        now = self.clock()
        self.boomy.tick(now)
        self.room_curve.tick(now)
        self.landscape.tick(now)
        return self.tempo.tick(now) + self.room.tick(now)

    def tick_room(self) -> "list[bytes]":
        """SPEC-093: the room's steps whose last board is late go out 60 ms after their first frame."""
        return self.room.tick(self.clock())

    def results(self) -> dict:
        tempo = self.tempo.results()
        tempo["age_ms"] = None if self.updated_s is None else round((self.clock() - self.updated_s) * 1000)
        now = self.clock()
        energy = self.energy.results(now)
        energy["age_ms"] = None if self.energy.updated_s is None else round((now - self.energy.updated_s) * 1000)
        boomy = self.boomy.results(now)
        boomy["age_ms"] = None if self.boomy.updated_s is None else round((now - self.boomy.updated_s) * 1000)
        room = self.room_curve.results(now)
        room["age_ms"] = None if self.room_curve.updated_s is None else round((now - self.room_curve.updated_s) * 1000)
        landscape = self.landscape.results(now)
        landscape["age_ms"] = None if self.landscape.updated_s is None else round((now - self.landscape.updated_s) * 1000)
        room_avg = self.room.results(now)
        room_avg["age_ms"] = None if self.room.updated_s is None else round((now - self.room.updated_s) * 1000)
        contrast = {mac: self.tempo._contrast(b) for mac, b in self.tempo.boards.items()}
        room_avg["check"] = self.room.check(now, contrast)
        r = self.reference
        reference = {"state": r.state, "device": r.device, "rate": r.rate, "level_dbfs": r.level_dbfs(),
                     "key": self.landscape.key_ref_now if r.state == "live" else None,
                     "agree": self.landscape.agree()}
        return {"tempo": tempo, "energy": energy, "boomy": boomy, "room_curve": room, "landscape": landscape,
                "room": room_avg, "reference": reference}


async def run_reference(analysis: Analysis) -> None:
    """SPEC-095: the reference follows the loopback four times a second, whether or not the relay is up:
    after the player closes the loopback (a new sample rate), the capture must let go of it before the
    player opens it again, or the loopback holds the player to the old rate."""
    if analysis.reference.device is None:
        return
    while True:
        try:
            analysis.reference.poll()
        except Exception:      # noqa: BLE001 - the reference must never stop the analysis
            log.exception("reference")
        await asyncio.sleep(0.25)


def _ws_url(relay: str, path: str) -> str:
    base = relay.rstrip("/")
    if base.startswith("http"):
        base = "ws" + base[4:]
    return base + path


async def run_feed(relay: str, analysis: Analysis) -> None:
    """Read /live, publish what the modules return; reconnect with back-off 0.5 → 8 s."""
    delay = 0.5
    while True:
        try:
            async with connect(_ws_url(relay, "/live"), compression=None, max_queue=64) as live, \
                    connect(_ws_url(relay, "/publish"), compression=None) as pub:
                log.info("connected to %s", relay)
                delay = 0.5

                async def ticker():
                    # every 50 ms for the room's late steps (SPEC-093), once a second for the rest
                    n = 0
                    while True:
                        await asyncio.sleep(0.05)
                        n += 1
                        frames = analysis.tick() if n % 20 == 0 else analysis.tick_room()
                        for frame in frames:
                            await pub.send(SOURCE_BYTES + frame)

                tick_task = asyncio.create_task(ticker())
                try:
                    async for data in live:
                        if isinstance(data, bytes):
                            for frame in analysis.on_bytes(data):
                                await pub.send(SOURCE_BYTES + frame)
                finally:
                    tick_task.cancel()
        except (OSError, ConnectionClosed, InvalidHandshake, InvalidURI) as e:
            log.warning("relay %s: %s; again in %.1f s", relay, e, delay)
        await asyncio.sleep(delay)
        delay = min(RETRY_MAX_S, delay * 2)


def _response(status: HTTPStatus, body: bytes, content_type: str) -> Response:
    headers = Headers([("Content-Type", content_type), ("Content-Length", str(len(body))),
                       ("Cache-Control", "no-cache"), ("Connection", "close"),
                       ("Access-Control-Allow-Origin", "*")])
    return Response(status.value, status.phrase, headers, body)


async def serve_results(host: str, port: int, analysis: Analysis):
    """/analysis: the newest value of each analysis as JSON (SPEC-085 §1)."""

    def process_request(connection, request):
        path, _, query = request.path.partition("?")
        if path == "/analysis":
            # compact: the landscape alone is about 15 KB with 15 minutes of columns
            return _response(HTTPStatus.OK, json.dumps(analysis.results(), separators=(",", ":")).encode(),
                             "application/json")
        # SPEC-092 §2: Home Assistant reports a change of the player's volume; the step is measured.
        if path == "/landscape/volume":
            try:
                level = float(parse_qs(query).get("level", [""])[0])
            except ValueError:
                level = math.nan
            ok, why = analysis.landscape.volume(level)
            return _response(HTTPStatus.OK if ok else HTTPStatus.BAD_REQUEST,
                             json.dumps({"ok": ok, "result": why}).encode(), "application/json")
        # SPEC-092 Amendment 2026-12-16: Home Assistant reports where a track began (wall seconds)
        if path == "/landscape/track":
            try:
                start = float(parse_qs(query).get("start", [""])[0])
            except ValueError:
                start = math.nan
            ok, why = analysis.landscape.track(start)
            return _response(HTTPStatus.OK if ok else HTTPStatus.BAD_REQUEST,
                             json.dumps({"ok": ok, "result": why}).encode(), "application/json")
        # SPEC-093: Home Assistant pushes a board's calibration: mac, offset, bands (31, comma-separated)
        if path == "/room/offsets":
            q = parse_qs(query)
            # SPEC-094: calibrated=false (the board's flag off) takes it out of the room
            calibrated = q.get("calibrated", ["true"])[0].strip().lower() not in ("false", "off", "0")
            ok, why = analysis.room.set_offsets(q.get("mac", [""])[0], q.get("offset", [""])[0],
                                                q.get("bands", [""])[0].split(","), calibrated)
            return _response(HTTPStatus.OK if ok else HTTPStatus.BAD_REQUEST,
                             json.dumps({"ok": ok, "result": why}).encode(), "application/json")
        # SPEC-091: Home Assistant's rest_command marks "before" and ends the comparison. GET, because
        # the websockets server parses GET only; both are idempotent enough (a second mark replaces).
        if path in ("/room_curve/mark", "/room_curve/clear"):
            ok, why = analysis.room_curve.mark() if path.endswith("mark") else analysis.room_curve.clear()
            return _response(HTTPStatus.OK if ok else HTTPStatus.CONFLICT,
                             json.dumps({"ok": ok, "result": why}).encode(), "application/json")
        return _response(HTTPStatus.NOT_FOUND, b"not found\n", "text/plain")

    async def handler(ws):   # never reached: every request is answered over HTTP
        await ws.close()

    return await ws_serve(handler, host, port, process_request=process_request)
