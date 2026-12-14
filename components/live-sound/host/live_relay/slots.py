"""Newest frame wins (SPEC-084 section 4): one slot per (board, type) for types 1, 2, 4; type 3 queued."""
import struct
import time
from collections import deque
from dataclasses import dataclass
from typing import Callable

from .frames import AGE_MAX_US, AGE_MIN_US, INT32_MIN, Frame, age_us
from .records import Record

EVENT_QUEUE = 32
CLOCK_FRESH_S = 1.0   # SPEC-085 §2: without a gateway record this recent a derived frame's age is unknown
RATE_WINDOW = 5.0  # seconds a frames/s figure is averaged over


@dataclass(frozen=True)
class Update:
    mac: str
    type: int
    message: bytes   # the client message: 19-byte prefix + the frame


def message(rx_ms: float, record: Record, frame: Frame, age: "int | None") -> bytes:
    return _message(rx_ms, record.mac, record.rssi, frame, age)


def _message(rx_ms: float, mac: str, rssi: int, frame: Frame, age: "int | None") -> bytes:
    prefix = struct.pack("<di", rx_ms, INT32_MIN if age is None else age)
    prefix += bytes(int(x, 16) for x in mac.split(":")) + struct.pack("<b", rssi)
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
        self.refused = 0                 # /publish messages refused (not a derived type, malformed)
        self.publishers: dict[str, int] = {}   # source id -> connections that published it
        self._clock: "tuple[int, float] | None" = None   # the gateway's newest rx_tsf, its monotonic receipt
        self._subscribers: list[Callable[[Update], None]] = []

    def subscribe(self, callback: Callable[[Update], None]) -> Callable[[], None]:
        self._subscribers.append(callback)
        return lambda: self._subscribers.remove(callback)

    def put(self, record: Record, frame: Frame) -> Update:
        rx_ms = self._wall() * 1000.0
        self._clock = (record.rx_tsf, self._mono())
        age = age_us(record.rx_tsf, frame.grid)
        return self._store(record.mac, record.rssi, frame, rx_ms, age)

    def derived_age(self, grid: int) -> "int | None":
        """A derived frame's age (SPEC-085 §2): the gateway's clock line carried forward by the
        monotonic clock, against the header's grid. None without a record in the last second."""
        if self._clock is None or grid < 0:
            return None
        rx_tsf, at = self._clock
        since = self._mono() - at
        if since > CLOCK_FRESH_S:
            return None
        age = rx_tsf + int(since * 1_000_000) - (grid * 64000) // 3
        return age if AGE_MIN_US <= age <= AGE_MAX_US else None

    def put_derived(self, source: str, frame: Frame) -> Update:
        """A frame from /publish: its source id stands for the board's MAC, rssi 0."""
        return self._store(source, 0, frame, self._wall() * 1000.0, self.derived_age(frame.grid))

    def _store(self, mac: str, rssi: int, frame: Frame, rx_ms: float, age: "int | None") -> Update:
        update = Update(mac, frame.type, _message(rx_ms, mac, rssi, frame, age))
        board = self.boards.setdefault(mac, Board())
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
        board.last_age, board.last_rssi, board.last_seen_ms = age, rssi, rx_ms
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
                "publishers": dict(self.publishers), "refused": self.refused,
                "uptime_s": round(now - self.started, 1)}
