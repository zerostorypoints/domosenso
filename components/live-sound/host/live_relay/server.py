"""HTTP and WebSocket side of the relay (SPEC-084 section 4): /live, /health and the web files."""
import asyncio
import json
import mimetypes
import socket
from collections import deque
from http import HTTPStatus
from pathlib import Path
from typing import Awaitable, Callable

from websockets.asyncio.server import serve as ws_serve
from websockets.exceptions import ConnectionClosed
from websockets.datastructures import Headers
from websockets.http11 import Response

from .slots import EVENT_QUEUE, Slots, Update

CORS = "Access-Control-Allow-Origin"
WEB_DIR = Path(__file__).parent / "web"
# websockets' send() returns once the bytes are in its write buffer (64 KiB high water by default),
# so a slow client would hold seconds of stale frames there and "newest wins" would never apply.
# High 2 KiB / low 1 KiB: about four type-1 frames; send() then waits and later frames replace the
# pending one. The accepted socket's send buffer is shrunk for the same reason (the kernel's would
# hold far more than the write buffer).
WRITE_LIMIT = (2048, 1024)
SNDBUF = 4096


class Client:
    """What one browser has not been sent yet: at most one message per (board, type), the newest.

    While `send` is awaiting (a slow socket), newer frames for a key replace the pending one; type 3
    events are queued (32 per board). A client whose `send` returns at once is offered one message
    at a time and so sees every frame.
    """

    def __init__(self, send: Callable[[bytes], Awaitable[None]]) -> None:
        self._send = send
        self._pending: dict[tuple[str, int], bytes] = {}
        self._events: dict[str, deque] = {}
        self._wake = asyncio.Event()

    def offer(self, update: Update) -> None:
        if update.type == 3:
            queue = self._events.setdefault(update.mac, deque(maxlen=EVENT_QUEUE))
            queue.append(update.message)
        else:
            self._pending[(update.mac, update.type)] = update.message
        self._wake.set()

    def _next(self) -> "bytes | None":
        """The next message to send, picked only now so a newer frame can still replace what waits.

        Type 1 first (the critical one), then the other types, then the queued events."""
        for want_first in (True, False):
            for key in list(self._pending):
                if (key[1] == 1) == want_first:
                    return self._pending.pop(key)
        for mac, queue in self._events.items():
            if queue:
                return queue.popleft()
        return None

    async def run(self) -> None:
        try:
            while True:
                message = self._next()
                if message is None:
                    self._wake.clear()
                    await self._wake.wait()
                    continue
                await self._send(message)
        except ConnectionClosed:
            return


def _response(status: HTTPStatus, body: bytes, content_type: str) -> Response:
    headers = Headers([("Content-Type", content_type), ("Content-Length", str(len(body))),
                       ("Cache-Control", "no-cache"), ("Connection", "close")])
    return Response(status.value, status.phrase, headers, body)


async def serve(host: str, port: int, slots: Slots, web_dir: "Path | None" = None):
    """Start the server; returns the websockets server (await `.serve_forever()`, or close it)."""
    root = Path(web_dir if web_dir is not None else WEB_DIR).resolve()

    async def handler(ws) -> None:
        sock = ws.transport.get_extra_info("socket")
        if sock is not None:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, SNDBUF)
        client = Client(ws.send)
        unsubscribe = slots.subscribe(client.offer)
        sender = asyncio.create_task(client.run())
        try:
            async for _ in ws:   # nothing is expected from a browser; this only notices the close
                pass
        except ConnectionClosed:
            pass
        finally:
            unsubscribe()
            sender.cancel()

    def process_request(connection, request):
        path = request.path.split("?", 1)[0]
        if path == "/live":
            return None
        if path == "/health":
            body = json.dumps(slots.health()).encode()
            return _response(HTTPStatus.OK, body, "application/json")
        target = (root / path.lstrip("/")).resolve()
        if path != "/" and target.is_file() and root in target.parents:
            kind = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if kind in ("application/javascript", "text/javascript"):
                kind = "text/javascript; charset=utf-8"
            return _response(HTTPStatus.OK, target.read_bytes(), kind)
        return _response(HTTPStatus.NOT_FOUND, b"not found\n", "text/plain")

    def process_response(connection, request, response):
        response.headers[CORS] = "*"
        return None

    return await ws_serve(handler, host, port, process_request=process_request,
                          process_response=process_response, compression=None, write_limit=WRITE_LIMIT)
