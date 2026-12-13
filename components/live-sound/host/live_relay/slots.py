"""Newest frame wins (SPEC-084 section 4): one slot per (board, type) for types 1, 2, 4; type 3 queued."""
import struct
import time
from collections import deque
from dataclasses import dataclass
from typing import Callable

from .frames import INT32_MIN, Frame, age_us
from .records import Record

EVENT_QUEUE = 32
RATE_WINDOW = 5.0  # seconds a frames/s figure is averaged over


@dataclass(frozen=True)
class Update:
    mac: str
    type: int
    message: bytes   # the client message: 19-byte prefix + the frame


def message(rx_ms: float, record: Record, frame: Frame, age: "int | None") -> bytes:
    prefix = struct.pack("<di", rx_ms, INT32_MIN if age is None else age)
    prefix += bytes(int(x, 16) for x in record.mac.split(":")) + struct.pack("<b", record.rssi)
    return prefix + frame.wire


class Board:
    def __init__(self) -> None:
        self.slots: dict[int, Update] = {}                       # types 1, 2, 4
        self.events: dict[int, Update] = {}                      # type 3 by seq, oldest first
        self.stamps: dict[int, deque] = {}                       # type -> arrival times (monotonic)
        self.last_age: "int | None" = None
        self.last_rssi = 0
        self.last_seen_ms = 0.0


class Slots:
    def __init__(self, wall: Callable[[], float] = time.time, mono: Callable[[], float] = time.monotonic) -> None:
        self._wall, self._mono = wall, mono
        self.boards: dict[str, Board] = {}
        self.started = mono()
        self.record_drops = 0   # set by whoever reads the stream
        self.bad_frames = 0
        self._subscribers: list[Callable[[Update], None]] = []

    def subscribe(self, callback: Callable[[Update], None]) -> Callable[[], None]:
        self._subscribers.append(callback)
        return lambda: self._subscribers.remove(callback)

    def put(self, record: Record, frame: Frame) -> Update:
        rx_ms = self._wall() * 1000.0
        age = age_us(record.rx_tsf, frame.grid)
        update = Update(record.mac, frame.type, message(rx_ms, record, frame, age))
        board = self.boards.setdefault(record.mac, Board())
        if frame.type == 3:
            board.events[frame.seq] = update  # a retried packet with the same seq replaces itself
            while len(board.events) > EVENT_QUEUE:
                del board.events[next(iter(board.events))]
        else:
            board.slots[frame.type] = update
        now = self._mono()
        stamps = board.stamps.setdefault(frame.type, deque())
        stamps.append(now)
        while now - stamps[0] > RATE_WINDOW:   # pruned here, not only in health(): bounded memory
            stamps.popleft()
        board.last_age, board.last_rssi, board.last_seen_ms = age, record.rssi, rx_ms
        for callback in list(self._subscribers):
            callback(update)
        return update

    def health(self) -> dict:
        now = self._mono()
        boards = {}
        for mac, b in self.boards.items():
            rates = {}
            for type_, stamps in b.stamps.items():
                while stamps and now - stamps[0] > RATE_WINDOW:
                    stamps.popleft()
                rates[str(type_)] = round(len(stamps) / RATE_WINDOW, 2)
            boards[mac] = {"frames_per_s": rates, "last_age_us": b.last_age, "last_rssi": b.last_rssi,
                           "last_seen_ms": b.last_seen_ms}
        return {"boards": boards, "record_drops": self.record_drops, "bad_frames": self.bad_frames,
                "uptime_s": round(now - self.started, 1)}
