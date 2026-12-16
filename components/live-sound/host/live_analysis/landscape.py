"""The track landscape (SPEC-092 §1-§2): the chosen board's bands, loudness and harmony, a column
every 2 s, for the last 15 minutes.

Reads the board the tempo module chose and its music gate (SPEC-085 §4): a 2 s column without a
single frame of music is not written. Home Assistant reads the columns merged to 4 s and 24 bands
(`results()`); the view cuts them at the track's start, which only Home Assistant knows.

Volume steps (§2): Home Assistant reports a change of the player's volume; the step is measured
from the bands (the median over 24 bands of the 3 s after minus the 3 s before) and taken out of
the cells and the loudness of every later column.

Track starts (SPEC-092 Amendment 2026-12-16): Home Assistant reports where a track began (the
player's position, read back to wall time); the key tracker starts again there, since back to back
tracks, or a pause the room still hears as music, leave no gap to tell them apart.
"""
import base64
import math
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone

import numpy as np

from .feed import Message, bands_dbfs
from .harmony import REF_KEY, Harmony, chroma_chars, tracked_keys

COLUMN_S = 2.0
RING_S = 900.0                     # 15 minutes: 450 columns
OUT_COLUMN_S = 4.0
OUT_MAX = int(RING_S / OUT_COLUMN_S)   # 225
ROOM_STALE_S = 1.0                 # SPEC-093: the room source counts as live this long after a step
ROOM_SHIFT_DB = 120.0              # room dB SPL to the cells' dBFS scale (a PDM board's offset is about 123)
AGREE_MIN_COLUMNS = 15             # SPEC-095: 30 s of 2 s columns with both keys before `agree` says anything
TRACK_AHEAD_S = 5.0                # a track start may be a little ahead of this clock (two hosts)
LOUDNESS_S = 3.0                   # the loudness of a column: the 3 s up to its end
STEP_S = 3.0                       # volume steps: the windows before and after, and the merging
STEP_FRAMES_MIN = 10               # frames each window needs (about 0.4 s)
STEP_BAND_FLOOR = -100.0           # bands this quiet on either side do not vote
STEP_BANDS_MIN = 8
CLOSE_AFTER_S = 0.5                # tick closes a column this long after its end without frames
CELL_FLOOR, CELL_STEP = -90.0, 0.5   # cells: u8 in 0.5 dB steps from -90 dBFS

# 31 third octaves from 20 Hz (1 kHz is band 17) into 24: pairs below 200 Hz (20-160 Hz, five
# pairs), one each 200 Hz-10 kHz, 12.5-20 kHz as one. (SPEC-092 says "below 40 Hz in pairs"; that
# cannot give 24, this does.)
GROUPS = [(0, 1), (2, 3), (4, 5), (6, 7), (8, 9)] + [(i,) for i in range(10, 28)] + [(28, 29, 30)]
CENTRES = np.array([1000.0 * 10 ** ((i - 17) / 10) for i in range(31)])
BANDS_HZ = [round(float(np.exp(np.mean(np.log(CENTRES[list(g)])))), 1 if CENTRES[g[0]] < 100 else 0)
            for g in GROUPS]
BANDS_HZ = [int(h) if h >= 100 else h for h in BANDS_HZ]
_GROUP_OF = np.zeros((31, len(GROUPS)))
for _j, _g in enumerate(GROUPS):
    _GROUP_OF[list(_g), _j] = 1.0 / len(_g)


def _k_weight_db(f: np.ndarray) -> np.ndarray:
    """ITU-R BS.1770's K-weighting at each band's centre, approximated: the high shelf (about
    +4 dB above 2 kHz) and the 38 Hz second-order high-pass."""
    shelf = 4.0 * f ** 2 / (f ** 2 + 1500.0 ** 2)
    fc, q = 38.0, 0.5
    hp = f ** 4 / ((fc ** 2 - f ** 2) ** 2 + (f * fc / q) ** 2)
    return shelf + 10 * np.log10(hp)


K_GAIN = 10 ** (_k_weight_db(CENTRES) / 10)


def bands24(power31: np.ndarray) -> np.ndarray:
    """31 band powers to the sensor's 24 (mean power in each group)."""
    return power31 @ _GROUP_OF


def iso(wall: float) -> str:
    return datetime.fromtimestamp(wall, tz=timezone.utc).isoformat(timespec="seconds")


def loudness_range(loudness: "list[float | None]", music: "list[float]", min_columns: int = 15) -> "int | None":
    """The range (SPEC-092 §2): the 10th to 95th percentile of the corrected loudness over the
    music columns (music share over 0.5), whole dB; None under 60 s of music (15 columns of 4 s).
    The view computes it in JS over the track's columns; this is the reference."""
    v = [x for x, m in zip(loudness, music) if x is not None and m > 0.5]
    if len(v) < min_columns:
        return None
    return int(round(float(np.percentile(v, 95) - np.percentile(v, 10))))


@dataclass
class Column:
    slot: int                          # floor(wall / 2 s)
    power: np.ndarray = field(default_factory=lambda: np.zeros(31))
    frames: int = 0
    music_frames: int = 0
    loudness: "float | None" = None    # dBFS, K-weighted, the 3 s to the column's end
    bpm: "float | None" = None
    chroma: "np.ndarray | None" = None

    @property
    def start(self) -> float:
        return self.slot * COLUMN_S

    @property
    def end(self) -> float:
        return self.start + COLUMN_S


@dataclass
class Step:
    first: float
    last: float
    level_from: "float | None"
    level_to: float


class Landscape:
    """Feed it the /live messages after the tempo tracker; `tick` about once a second; `volume`
    on a change of the player's volume; read `results`."""

    def __init__(self, tempo, excess=None, wall=time.time, reference=None) -> None:
        self.tempo = tempo
        self.reference = reference           # SPEC-095: the player's signal (reference.Reference), or None
        self._agree: "float | None" = None
        self.key_ref_now: "int | None" = None
        self.wall = wall
        self.harmony = Harmony(tempo, excess)
        self.columns: "deque[Column]" = deque()
        self.cur: "Column | None" = None
        self.board: "str | None" = None
        self.kpower: "deque[tuple[float, float]]" = deque()          # (wall, K-weighted power)
        self.recent: "deque[tuple[float, np.ndarray]]" = deque()     # (wall, 24 band powers)
        self.pending: "Step | None" = None
        self.steps: "list[dict]" = []      # {"at": wall, "db": step}
        self.level: "float | None" = None
        self.updated_s: "float | None" = None
        self.room_s: "float | None" = None   # the last room step (SPEC-093)
        self.starts: "list[float]" = []      # wall seconds where the player says a track began

    # -- input -------------------------------------------------------------------------------
    def on_message(self, msg: Message, now_s: float) -> None:
        if msg.mac.startswith("02:") or msg.type not in (1, 2):
            return
        wall = self.wall()
        if msg.mac != self.tempo.chosen:     # SPEC-093 Amendment 1: other boards' chroma and bass
            self.harmony.on_message(msg, now_s, wall)
            return
        if msg.type == 2:
            self.harmony.on_message(msg, now_s, wall)
            return
        # SPEC-093: while the room source is live, its bands make the columns; the chosen board's frames
        # still carry the harmony and the music gate
        room = self.room_s is not None and now_s - self.room_s <= ROOM_STALE_S
        if room:
            self.harmony.on_message(msg, now_s, wall)
            return
        self._add(msg.mac, 10 ** (np.array(bands_dbfs(msg.body)) / 10), self.tempo.music(msg.mac, now_s), now_s, wall, msg)

    def on_room(self, spl, floor, now_s: float) -> None:
        """A room step (SPEC-093): its dB SPL as the columns' levels, ROOM_SHIFT_DB under, so they keep the
        cells' dBFS scale (a band at its floor counts nothing)."""
        self.room_s = now_s
        chosen = self.tempo.chosen
        music = bool(chosen) and self.tempo.music(chosen, now_s)
        lv = np.where(np.isfinite(spl) & ~np.asarray(floor, dtype=bool), np.asarray(spl, dtype=float) - ROOM_SHIFT_DB, -200.0)
        self._add("room", 10 ** (lv / 10), music, now_s, self.wall(), None)

    def _add(self, source: str, power, music: bool, now_s: float, wall: float, msg) -> None:
        if self.board != source:           # another board or the room: its levels are not comparable
            self._drop_current()
            self.board = source
        slot = int(wall // COLUMN_S)
        if self.cur is not None and slot != self.cur.slot:
            self._close()
        if msg is not None:
            self.harmony.on_message(msg, now_s, wall)
        if self.cur is None:
            self.cur = Column(slot)
        self.cur.power += power
        self.cur.frames += 1
        if music:
            self.cur.music_frames += 1
        self.kpower.append((wall, float(power @ K_GAIN)))
        self.recent.append((wall, bands24(power)))
        while self.kpower and wall - self.kpower[0][0] > LOUDNESS_S:
            self.kpower.popleft()
        while self.recent and wall - self.recent[0][0] > 4 * STEP_S:
            self.recent.popleft()
        self.updated_s = now_s
        self._measure(wall)

    def tick(self, now_s: float) -> None:
        wall = self.wall()
        if self.cur is not None and wall >= self.cur.end + CLOSE_AFTER_S:
            self._close()
        self._measure(wall)
        self._prune(wall)

    def volume(self, level: float) -> "tuple[bool, str]":
        """The player's volume changed to `level` (0-1). Changes within 3 s merge into one step."""
        if not (isinstance(level, (int, float)) and math.isfinite(level) and 0.0 <= level <= 1.0):
            return False, "level must be 0-1"
        wall = self.wall()
        if self.pending is not None and wall - self.pending.last <= STEP_S:
            self.pending.last = wall
            self.pending.level_to = level
        else:
            if self.pending is not None:
                self._measure(wall, force=True)
            self.pending = Step(wall, wall, self.level, level)
        self.level = level
        return True, "measuring"

    def track(self, start: float) -> "tuple[bool, str]":
        """A track began at `start` (wall seconds), within the ring and not in the future."""
        wall = self.wall()
        if not (isinstance(start, (int, float)) and math.isfinite(start)
                and wall - RING_S <= start <= wall + TRACK_AHEAD_S):
            return False, "start must be wall seconds within the last 15 minutes"
        if start not in self.starts:
            self.starts.append(start)
        if self.reference is not None:
            self.reference.track(start)
        return True, "start"

    # -- internals ---------------------------------------------------------------------------
    def _drop_current(self) -> None:
        self.cur = None
        self.harmony.take_column()
        self.kpower.clear()
        self.recent.clear()

    def _close(self) -> None:
        col, self.cur = self.cur, None
        c = self.harmony.take_column()
        if col is None or col.music_frames == 0:
            return                          # a pause writes no column
        col.power /= col.frames
        k = [p for t, p in self.kpower if t <= col.end]
        col.loudness = 10 * math.log10(max(np.mean(k), 1e-20)) if k else None
        tempo = self.tempo.results()
        col.bpm = tempo.get("bpm")
        col.chroma = c
        self.columns.append(col)
        self._prune(col.end)

    def _prune(self, wall: float) -> None:
        while self.columns and wall - self.columns[0].end >= RING_S:
            self.columns.popleft()
        oldest = self.columns[0].start if self.columns else wall - RING_S
        self.steps = [s for s in self.steps if s["at"] >= oldest - COLUMN_S]
        self.starts = [s for s in self.starts if s >= oldest - COLUMN_S]

    def _measure(self, wall: float, force: bool = False) -> None:
        p = self.pending
        if p is None or (not force and wall < p.last + STEP_S):
            return
        self.pending = None
        before = [b for t, b in self.recent if p.first - STEP_S <= t < p.first]
        after = [b for t, b in self.recent if p.last < t <= p.last + STEP_S]
        if len(before) < STEP_FRAMES_MIN or len(after) < STEP_FRAMES_MIN:
            return
        db_b = 10 * np.log10(np.maximum(np.mean(before, axis=0), 1e-20))
        db_a = 10 * np.log10(np.maximum(np.mean(after, axis=0), 1e-20))
        keep = (db_b > STEP_BAND_FLOOR) & (db_a > STEP_BAND_FLOOR)
        if keep.sum() < STEP_BANDS_MIN:
            return
        step = float(np.median((db_a - db_b)[keep]))
        # a step against the knob's direction is the music changing, not the knob (inference)
        if p.level_from is not None and p.level_to != p.level_from \
                and math.copysign(1, step) != math.copysign(1, p.level_to - p.level_from):
            return
        self.steps.append({"at": p.first, "db": round(step, 1)})

    def offset(self, wall: float) -> float:
        """The summed volume steps before `wall`: what the knob added since the ring's start."""
        return sum(s["db"] for s in self.steps if s["at"] < wall)

    # -- results -----------------------------------------------------------------------------
    def results(self, now_s: float) -> dict:
        empty = {"board": self.board, "column_s": int(OUT_COLUMN_S), "bands_hz": BANDS_HZ,
                 "until": None, "columns": 0, "cells": "", "loudness": [], "music": [], "bpm": [],
                 "key": [], "chord": [], "chroma": "", "key_ref": [], "chroma_ref": "", "music_ref": [],
                 "harmony": "no_chroma" if self.harmony.no_chroma else "ok",
                 "volume_steps": [{"at": iso(s["at"]), "db": s["db"]} for s in self.steps],
                 "volume_level": self.level}
        cols = list(self.columns)
        starts = [int(s // COLUMN_S) for s in self.starts]
        ref = self._ref_columns(starts)                 # slot -> (chroma, key) of the player's signal
        self._agree, self.key_ref_now = None, None
        if not cols and not ref:
            return empty
        keys = tracked_keys([c.chroma for c in cols], [c.slot for c in cols], starts=starts) if cols else []
        by_slot = {c.slot: (c, k) for c, k in zip(cols, keys)}
        slots = sorted(set(by_slot) | set(ref))
        last4 = slots[-1] // 2
        first4 = max(slots[0] // 2, last4 - OUT_MAX + 1)
        self._agree = self._agreement(by_slot, ref, starts)
        if ref:
            self.key_ref_now = ref[max(ref)][1]
        cells, chroma = bytearray(), []
        loud, music, bpm, key, chord = [], [], [], [], []
        key_ref, chroma_ref, music_ref = [], [], []
        for s4 in range(first4, last4 + 1):
            members = [by_slot[s] for s in (2 * s4, 2 * s4 + 1) if s in by_slot]
            start, end = s4 * OUT_COLUMN_S, (s4 + 1) * OUT_COLUMN_S
            if ref:
                rm = [ref[s] for s in (2 * s4, 2 * s4 + 1) if s in ref]
                key_ref.append(rm[-1][1] if rm else None)
                chroma_ref.append(chroma_chars(np.mean([c for c, _ in rm], axis=0) if rm else None))
                share = len(rm) / 2
                music_ref.append(int(share) if share in (0.0, 1.0) else share)
            if not members:
                cells += bytes(len(GROUPS))
                chroma.append(chroma_chars(None))
                loud.append(None)
                music.append(0)
                bpm.append(None)
                key.append(None)
                chord.append(None)
                continue
            offs = [self.offset(c.start + COLUMN_S / 2) for c, _ in members]
            power = np.mean([c.power / 10 ** (o / 10) for (c, _), o in zip(members, offs)], axis=0)
            db = 10 * np.log10(np.maximum(bands24(power), 1e-20))
            cells += bytes(int(v) for v in np.clip(np.round((db - CELL_FLOOR) / CELL_STEP), 0, 255))
            ls = [c.loudness - o for (c, _), o in zip(members, offs) if c.loudness is not None]
            loud.append(round(float(np.mean(ls)), 1) if ls else None)
            share = round(sum(c.music_frames / c.frames for c, _ in members) / 2, 1)
            music.append(int(share) if share in (0.0, 1.0) else share)   # "1" not "1.0": bytes
            b = members[-1][0].bpm
            bpm.append(int(round(b)) if b is not None else None)
            key.append(members[-1][1])
            chord.append(self.harmony.chord_between(start, end))
            cs = [c.chroma for c, _ in members if c.chroma is not None]
            chroma.append(chroma_chars(np.mean(cs, axis=0) if cs else None))
        n = last4 - first4 + 1
        empty.update({"until": iso((last4 + 1) * OUT_COLUMN_S), "columns": n,
                      "cells": base64.b64encode(bytes(cells)).decode(), "loudness": loud,
                      "music": music, "bpm": bpm, "key": key, "chord": chord,
                      "chroma": "".join(chroma), "key_ref": key_ref, "chroma_ref": "".join(chroma_ref),
                      "music_ref": music_ref})
        return empty

    def agree(self) -> "float | None":
        """SPEC-095: of the current track's 2 s columns with both keys, the share where the room's key is
        the player's; None under 30 s of such columns (as of the last `results`)."""
        return self._agree

    def _ref_columns(self, starts: "list[int]") -> "dict[int, tuple[np.ndarray, int | None]]":
        if self.reference is None:
            return {}
        live = sorted((s, c) for s, c in self.reference.columns.items() if c is not None)
        if not live:
            return {}
        keys = tracked_keys([c for _, c in live], [s for s, _ in live], starts=starts, params=REF_KEY)
        return {s: (c, k) for (s, c), k in zip(live, keys)}

    @staticmethod
    def _agreement(by_slot: dict, ref: dict, starts: "list[int]") -> "float | None":
        since = max(starts) if starts else None
        both = [(by_slot[s][1], ref[s][1]) for s in by_slot if s in ref and (since is None or s >= since)
                and by_slot[s][1] is not None and ref[s][1] is not None]
        if len(both) < AGREE_MIN_COLUMNS:
            return None
        return round(sum(a == b for a, b in both) / len(both), 2)
