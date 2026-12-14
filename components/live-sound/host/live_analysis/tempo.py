"""Tempo and beat from the boards' onsets (SPEC-085 §4).

Time runs in **blocks** of 512 samples at 48 kHz (10.67 ms, 93.75 a second) on the boards' shared
grid: block q ends at sample q × 512 from TSF 0, so a beat at block q is at q × 32000/3 µs on the TSF
line. A type-1 frame whose end is grid step g (1 024 samples) carries blocks 2g−3 … 2g.
"""
import math
from dataclasses import dataclass, field

import numpy as np

from . import rhythm_frame
from .feed import Message, bands_dbfs, levels, onsets

RATE = 48000 / 512                 # blocks a second
US_PER_BLOCK = 32000 / 3
CAP = 1024                         # blocks kept per board, ~10.9 s
WINDOW = 750                       # the tempo's 8 s
BPM_MIN, BPM_MAX, BPM_PRIOR = 60.0, 200.0, 120.0
WEIGHTS = (1.0, 1.0, 0.6, 0.3)     # < 150 Hz, 150–800 Hz, 0.8–4 kHz, > 4 kHz: kick and snare first
MIN_DATA_S = 3.0
LOCK_AT, UNLOCK_AT = 128, 64       # confidence, 0–255
# Quiet music in a room: the onset line is noisy and its confidence no higher than a beatless
# room's (both 50–90), but each window's own estimate stays on the tempo, while noise's wanders off
# within 7.5 s. Raw estimates within ±2 % for 10 s lock at a lower confidence and let go at a lower one.
STEADY_S, STEADY_TOL, STEADY_LOCK_AT, STEADY_UNLOCK_AT = 10.0, 0.02, 48, 32
LOCK_HOLD_S, UNLOCK_HOLD_S = 4.0, 2.0
HELD_S = 4.0                       # a pause this short keeps the lock
SILENT_AFTER_S = 1.0               # no type-1 frame this long: no music
MUSIC_OVER_BACKGROUND_DB = 6.0    # LAeq this far over the room's background starts the music
MUSIC_END_DB = 3.0                # ... and only a stretch below this ends it:
MUSIC_END_S = 5.0                 # quiet music dips to the background between phrases
# The board's L90 covers 60 s, so a minute of steady music becomes its own "background". The room's
# background is the lowest L90 of the last hour instead, and never above a quiet room's 45 dB, so
# the analysis started during music still hears it.
BACKGROUND_S, BACKGROUND_MAX_DB = 3600.0, 45.0
FALLBACK_MUSIC_DBFS = -70.0        # without type 4: the frame's level must pass this
CHOOSE_EVERY_S, CHOOSE_GAIN = 30.0, 10 ** (3 / 20)
PHASE_SPAN = 4.0                   # seconds of cumulative score the phase comb reads
ALPHA = 0.9                        # cumulative score's memory (Davies & Plumbley; BTrack)


def bpm_to_lag(bpm: float) -> float:
    return 60.0 * RATE / bpm


class Line:
    """One board's values per block, a ring of CAP blocks; blocks never written read 0."""

    def __init__(self) -> None:
        self.v = np.zeros(CAP)
        self.last = None          # newest block index written
        self.count = 0            # blocks since the line started (capped use)

    def put(self, q: int, value: float) -> None:
        if self.last is None:
            self.last = q - 1
        if q <= self.last - CAP:
            return
        if q > self.last:
            gap = min(q - self.last - 1, CAP)
            for i in range(gap):
                self.v[(self.last + 1 + i) % CAP] = 0.0
            self.count += q - self.last
            self.last = q
        self.v[q % CAP] = value

    def get(self, q: int) -> float:
        if self.last is None or q > self.last or q <= self.last - CAP:
            return 0.0
        return float(self.v[q % CAP])

    def window(self, n: int) -> np.ndarray:
        n = min(n, CAP, self.count)
        if self.last is None or n <= 0:
            return np.zeros(0)
        idx = np.arange(self.last - n + 1, self.last + 1) % CAP
        return self.v[idx]


@dataclass
class Board:
    mac: str
    index: int
    onset: Line = field(default_factory=Line)
    score: Line = field(default_factory=Line)
    clock: bool = False
    last_frame_s: float = -math.inf
    last_grid: int = -1
    level_dbfs: float = -math.inf
    levels_s: float = -math.inf
    music_by_levels: bool = False
    over_db: "float | None" = None   # the last LAeq minus the room's background (type 4)
    low_since: "float | None" = None
    l90_by_minute: dict = field(default_factory=dict)


def tempo_from_onsets(x: np.ndarray) -> "tuple[float, float] | None":
    """(period in blocks, confidence 0–255) from an onset line, or None when it is flat."""
    if len(x) < 4 * bpm_to_lag(BPM_MIN):
        return None
    x = np.maximum(x - x.mean(), 0.0)
    if not x.any():
        return None
    n = 1 << int(math.ceil(math.log2(2 * len(x))))
    spec = np.fft.rfft(x, n)
    ac = np.fft.irfft(spec * np.conj(spec), n)[: len(x)]
    lo, hi = int(math.ceil(bpm_to_lag(BPM_MAX))), int(math.floor(bpm_to_lag(BPM_MIN)))
    lags = np.arange(lo, hi + 1)
    prior = np.exp(-0.5 * (np.log2(lags / bpm_to_lag(BPM_PRIOR))) ** 2)
    score = ac[lags] * prior
    k = int(np.argmax(score))
    if score[k] <= 0:
        return None
    coarse = lags[k] + _parabola(score, k)
    # Refine on the multiples of the period: a lag of m periods is m times as precise.
    ms, ts = [], []
    for m in range(1, 5):
        c = coarse * m
        a, b = int(math.floor(c - 2)), int(math.ceil(c + 2))
        if a < 1 or b >= len(ac) - 1:
            break
        j = a + int(np.argmax(ac[a:b + 1]))
        ms.append(m)
        ts.append(j + _parabola(ac, j))
    period = float(np.dot(ms, ts) / np.dot(ms, ms)) if ms else coarse
    med = float(np.median(ac[lags]))
    ratio = float(ac[lags[k]] / med) if med > 0 else 3.0
    confidence = max(0.0, min(255.0, (ratio - 1.0) / 2.0 * 255.0))
    return period, confidence


def _parabola(y: np.ndarray, k: int) -> float:
    if k <= 0 or k >= len(y) - 1:
        return 0.0
    a, b, c = float(y[k - 1]), float(y[k]), float(y[k + 1])
    d = a - 2 * b + c
    return 0.0 if d >= 0 else max(-0.5, min(0.5, 0.5 * (a - c) / d))


class TempoTracker:
    """Feed it the /live messages (`on_message`) and call `tick` about once a second; both return
    the type-16 frames to publish (bytes, header included)."""

    def __init__(self, rhythm_board: "str | None" = None) -> None:
        self.fixed = rhythm_board.lower() if rhythm_board else None
        self.boards: dict[str, Board] = {}
        self.chosen: "str | None" = None
        self.chosen_at = -math.inf
        self.period: "float | None" = None   # blocks
        self.pending: "tuple[float, float] | None" = None   # (period, since)
        self.conf = 0.0
        self.raw: "list[tuple[float, float]]" = []   # (time, each window's own period)
        self.state = "none"
        self.high_since: "float | None" = None
        self.low_since: "float | None" = None
        self.lost_since: "float | None" = None
        self.next_q: "float | None" = None
        self.disagree_since: "float | None" = None
        self.beat_index = 0
        self.seq = 0
        self.last_none_emit = -math.inf
        self.last_s = -math.inf

    # -- input -------------------------------------------------------------------------------
    def on_message(self, msg: Message, now_s: float) -> "list[bytes]":
        if msg.type == 4:
            board = self._board(msg.mac)
            lv = levels(msg.body)
            if lv and lv["laeq"] is not None and lv["l90"] is not None:
                board.over_db = lv["laeq"] - self._background(board, lv["l90"], now_s)
                self._levels(board, board.over_db, now_s)
            return []
        if msg.type != 1 or msg.mac.startswith("02:"):   # derived sources (our own) never feed back
            return []
        board = self._board(msg.mac)
        board.clock, board.last_frame_s, board.last_grid = msg.clock, now_s, msg.grid
        e = sum(10 ** (b / 10) for b in bands_dbfs(msg.body))
        board.level_dbfs = 10 * math.log10(e) if e > 0 else -math.inf
        if msg.grid < 0:
            return []
        for i, flux in enumerate(onsets(msg.body)):
            q = 2 * msg.grid - (3 - i)
            o = sum(w * f for w, f in zip(WEIGHTS, flux))
            board.onset.put(q, o)
            board.score.put(q, self._cumulative(board, q, o))
        self.last_s = now_s
        self._choose(now_s)
        if msg.mac != self.chosen:
            return []
        return self._update(board, now_s)

    def tick(self, now_s: float) -> "list[bytes]":
        """Notices silence (no frames) and sends the once-a-second frame while there is no music."""
        out = []
        board = self.boards.get(self.chosen) if self.chosen else None
        if board is None or now_s - board.last_frame_s > SILENT_AFTER_S:
            # the pause began with the last frame, not with this tick
            self._music_lost(now_s, board.last_frame_s if board else now_s)
        if self.state == "none" and now_s - self.last_none_emit >= 1.0:
            self.last_none_emit = now_s
            out.append(self._frame(board))
        return out

    # -- internals ---------------------------------------------------------------------------
    def _board(self, mac: str) -> Board:
        if mac not in self.boards:
            self.boards[mac] = Board(mac, len(self.boards))
        return self.boards[mac]

    def _cumulative(self, board: Board, q: int, o: float) -> float:
        p = self.period or bpm_to_lag(BPM_PRIOR)
        best = 0.0
        for tau in range(int(round(0.75 * p)), int(round(1.25 * p)) + 1):
            w = math.exp(-0.5 * (5.0 * math.log(tau / p)) ** 2)
            best = max(best, w * board.score.get(q - tau))
        return (1 - ALPHA) * o + ALPHA * best

    def _contrast(self, board: Board) -> float:
        x = board.onset.window(int(10 * RATE))
        if len(x) < MIN_DATA_S * RATE or x.mean() <= 0:
            return 0.0
        return float(x.std() / x.mean())

    def _choose(self, now_s: float) -> None:
        if self.fixed:
            self.chosen = self.fixed
            return
        if self.chosen not in self.boards:
            self.chosen = next(iter(self.boards))
        if now_s - self.chosen_at < CHOOSE_EVERY_S and self.chosen_at > -math.inf:
            return
        cands = [b for b in self.boards.values() if b.clock and b.onset.count >= MIN_DATA_S * RATE]
        if not cands:
            return
        best = max(cands, key=self._contrast)
        cur = self.boards[self.chosen]
        if best.mac != cur.mac and self._contrast(best) > CHOOSE_GAIN * self._contrast(cur):
            self.chosen = best.mac
            self._reset_lock()
        self.chosen_at = now_s

    def _background(self, board: Board, l90: float, now_s: float) -> float:
        minute = int(now_s // 60)
        mins = board.l90_by_minute
        mins[minute] = min(mins.get(minute, math.inf), l90)
        for m in [m for m in mins if m < minute - BACKGROUND_S / 60]:
            del mins[m]
        return min(min(mins.values()), BACKGROUND_MAX_DB)

    def _levels(self, board: Board, over_db: float, now_s: float) -> None:
        """Music with hysteresis: starts 6 dB over the background, ends after 5 s under 3 dB over it."""
        board.levels_s = now_s
        if over_db > MUSIC_OVER_BACKGROUND_DB:
            board.music_by_levels, board.low_since = True, None
        elif over_db >= MUSIC_END_DB:
            board.low_since = None
        elif board.music_by_levels:
            if board.low_since is None:
                board.low_since = now_s
            if now_s - board.low_since >= MUSIC_END_S:
                board.music_by_levels, board.low_since = False, None

    def _music(self, board: Board, now_s: float) -> bool:
        if now_s - board.last_frame_s > SILENT_AFTER_S:
            return False
        if now_s - board.levels_s <= 3.0:
            return board.music_by_levels
        return board.level_dbfs > FALLBACK_MUSIC_DBFS

    def music(self, mac: str, now_s: float) -> bool:
        """The music gate for other modules (the energy meter): False for a board never heard."""
        board = self.boards.get(mac)
        return board is not None and self._music(board, now_s)

    def _reset_lock(self) -> None:
        self.state = "none" if self.state == "none" else "searching"
        self.high_since = self.low_since = None
        self.raw = []
        self.next_q = None
        self.beat_index = 0

    def _music_lost(self, now_s: float, since: "float | None" = None) -> None:
        if self.state in ("locked", "held"):
            if self.lost_since is None:
                self.lost_since = now_s if since is None else since
            if now_s - self.lost_since < HELD_S:
                self.state = "held"
                return
        self.state = "none"
        self.period = None
        self.pending = None
        self.conf = 0.0
        self.raw = []
        self.high_since = self.low_since = self.lost_since = None
        self.next_q = None
        self.beat_index = 0

    def _update(self, board: Board, now_s: float) -> "list[bytes]":
        if not self._music(board, now_s):
            self._music_lost(now_s)
            if self.state == "held":
                self._roll(board.onset.last)
                return [self._frame(board)]
            return []
        self.lost_since = None
        if self.state == "none":
            self.state = "searching"
        est = tempo_from_onsets(board.onset.window(WINDOW))
        if est is None:
            return [self._frame(board)]
        period, conf = est
        self.raw.append((now_s, period))
        self._tempo(period, now_s)
        dt = 1.0 / 23.4
        self.conf += (conf - self.conf) * min(1.0, dt / 2.0)
        self._lock(now_s)
        self._phase(board, now_s)
        return [self._frame(board)]

    def _tempo(self, period: float, now_s: float) -> None:
        if self.period is None:
            self.period = period
            return
        rel = abs(period - self.period) / self.period
        if rel < 0.01:
            self.period += 0.1 * (period - self.period)
            self.pending = None
            return
        if self.pending is None or abs(period - self.pending[0]) / self.pending[0] > 0.02:
            self.pending = (period, now_s)
            return
        need = 1.0 if rel < 0.04 else 2.0
        if now_s - self.pending[1] >= need:
            self.period = period
            self.pending = None

    def _steady(self, now_s: float) -> bool:
        raw = self.raw = [(t, p) for t, p in self.raw if now_s - t <= STEADY_S]
        if not raw or now_s - raw[0][0] < STEADY_S - 0.5:
            return False
        ps = np.array([p for _, p in raw])
        med = float(np.median(ps))
        return bool(np.all(np.abs(ps - med) <= STEADY_TOL * med))

    def _lock(self, now_s: float) -> None:
        steady = self._steady(now_s)
        if self.state in ("searching", "none"):
            if steady and self.conf >= STEADY_LOCK_AT:
                self.state = "locked"
                self.beat_index = 0
                self.low_since = None
            elif self.conf >= LOCK_AT:
                self.high_since = self.high_since if self.high_since is not None else now_s
                if now_s - self.high_since >= LOCK_HOLD_S:
                    self.state = "locked"
                    self.beat_index = 0
                    self.low_since = None
            else:
                self.high_since = None
            return
        self.state = "locked"
        if self.conf < (STEADY_UNLOCK_AT if steady else UNLOCK_AT):
            self.low_since = self.low_since if self.low_since is not None else now_s
            if now_s - self.low_since >= UNLOCK_HOLD_S:
                self.state = "searching"
                self.high_since = None
        else:
            self.low_since = None

    def _phase(self, board: Board, now_s: float) -> None:
        p = self.period
        n = board.score.last
        c = board.score.window(int(PHASE_SPAN * RATE) + int(p) + 2)
        if len(c) < 2 * p:
            return
        base = n - len(c) + 1
        phis = np.arange(0, int(math.ceil(p)))
        total = np.zeros(len(phis))
        k = 0
        while True:
            pos = n - phis - k * p - base
            if pos.min() < 0:
                break
            total += np.interp(pos, np.arange(len(c)), c)
            k += 1
        if k == 0:
            return
        j = int(np.argmax(total))
        phi = phis[j] + _parabola(total, j)
        pred = n - phi + p
        while pred <= n:
            pred += p
        if self.next_q is None:
            self.next_q = pred
            self.disagree_since = None
            return
        old = self.next_q
        self._roll(n)
        near = self.next_q + round((pred - self.next_q) / p) * p
        d = pred - near
        if abs(d) < 0.2 * p:
            self.next_q = near + 0.3 * d
            self.disagree_since = None
        else:
            self.disagree_since = self.disagree_since if self.disagree_since is not None else now_s
            if now_s - self.disagree_since >= 1.0:
                self.next_q = pred
                self.disagree_since = None
        while self.next_q <= n:
            self.next_q += p
        passed = round((self.next_q - old) / p)
        if passed > 0 and self.state == "locked":
            self.beat_index += passed

    def _roll(self, n: "int | None") -> None:
        if self.next_q is None or self.period is None or n is None:
            return
        while self.next_q <= n:
            self.next_q += self.period

    def _frame(self, board: "Board | None") -> bytes:
        self.seq += 1
        active = self.state != "none" and self.period is not None
        bpm = 60.0 * RATE / self.period if active else 0.0
        nxt = int(round(self.next_q * US_PER_BLOCK)) if active and self.next_q is not None else 0
        period_us = int(round(self.period * US_PER_BLOCK)) if active else 0
        return rhythm_frame.encode(
            self.seq, board.last_grid if board else -1, bool(board and board.clock), bpm,
            int(round(self.conf)), self.state, nxt, period_us, self.beat_index,
            board.index if board else 255)

    def results(self) -> dict:
        board = self.boards.get(self.chosen) if self.chosen else None
        locked = self.state in ("locked", "held") and self.period is not None
        return {
            "component": "live-sound",
            "bpm": round(60.0 * RATE / self.period, 1) if locked else None,
            "confidence": round(self.conf / 255, 2),
            "state": self.state,
            "board": board.mac if board else None,
        }
