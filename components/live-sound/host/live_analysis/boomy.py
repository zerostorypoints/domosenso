"""The bass notes the room prolongs (SPEC-088 §1): a long-term picture of the bass per board.

Any one track has its own bass line and key; over an evening of different tracks the music's
spectrum smooths out while the room's modes stay at the same notes. What still stands above its
neighbours after hours of music is the room. The module keeps, per board that sends type 2, the
levelled bass of this evening and of each of the last seven days, and stores them so a restart
loses nothing. It reads the tempo tracker's music gate (SPEC-085 §4) and never touches the network.

The thresholds are inference, to be tuned on recorded evenings (SPEC-088, open question 1).
"""
import json
import math
import os
import time
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .feed import Message, bass
from .tempo import TempoTracker

NOTE_LO, NOTE_HI = 21, 59              # MIDI A0 (27.5 Hz) … B3 (247 Hz): 39 semitones
NOTES = NOTE_HI - NOTE_LO + 1
NEIGHBOURS = 5                         # a note is levelled against the median of ±5 semitones
BOOM_DB = 3.0                          # a note this far over its neighbours booms ...
MIN_MINUTES = 20.0                     # ... once an evening (or a day) holds this much music
MIN_TRACKS = 5                         # ... from this many stretches of music,
ENOUGH_MINUTES = 60.0                  # or from this much music in fewer stretches (gapless albums)
SEGMENT_MIN_S = 30.0                   # a stretch of music shorter than this is no track
WEEK_DAYS, WEEK_MIN_DAYS = 7, 3        # the week: the last 7 days; a note booms on 3 of them
EVENING_GAP_S = 30 * 60                # 30 minutes without music ends the evening
BASS_OVER_FLOOR_DB = 10.0              # a frame counts when its bass is this far over the quiet floor
FLOOR_S = 3600.0                       # the quiet floor: the lowest per-minute bass of the last hour
MAX_STEP_S = 1.0                       # the time one frame adds, at most (a gap adds nothing)
SAVE_EVERY_S = 60.0
NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def note_name(midi: int) -> str:
    return f"{NAMES[midi % 12]}{midi // 12 - 1}"


def note_hz(midi: int) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def _note_of(hz: float) -> int:
    return int(round(69 + 12 * math.log2(hz / 440.0)))


def notes_db(bins: "list[tuple[float, float | None]]") -> "np.ndarray | None":
    """One frame's mean power per bin of each semitone A0…B3, in dB; None without any reading in
    that range. The mean, not the sum: a low semitone holds one or two 1.465 Hz bins, a high one
    a dozen, and a sum would make the wider notes "boom" whatever the room does."""
    power = np.zeros(NOTES)
    count = np.zeros(NOTES)
    for hz, db in bins:
        if hz <= 0:
            continue
        i = _note_of(hz) - NOTE_LO
        if 0 <= i < NOTES:
            count[i] += 1
            if db is not None:
                power[i] += 10 ** (db / 10)
    if not count.any() or power.sum() <= 0:
        return None
    power = np.where(count > 0, power / np.maximum(count, 1), 0.0)
    floor = power[power > 0].min() if (power > 0).any() else 1e-13
    return 10 * np.log10(np.maximum(power, floor * 1e-2))


# per note, the indices of its neighbours within ±5 semitones (−1 past the ends)
_AROUND = np.array([[j if 0 <= j < NOTES else -1 for j in range(i - NEIGHBOURS, i + NEIGHBOURS + 1) if j != i]
                    for i in range(NOTES)])


def levelled(db: np.ndarray) -> np.ndarray:
    """Each note minus the median of the notes within ±5 semitones (itself left out): a note louder
    than its neighbours stands up, a bass line loud everywhere does not."""
    return db - np.nanmedian(np.where(_AROUND >= 0, db[np.maximum(_AROUND, 0)], np.nan), axis=1)


def booming(mean: np.ndarray) -> "list[int]":
    """The notes (indices) that boom: at least 3 dB over their neighbours and a local peak; the
    loudest first."""
    idx = [i for i in range(len(mean)) if mean[i] >= BOOM_DB
           and (i == 0 or mean[i] >= mean[i - 1]) and (i == len(mean) - 1 or mean[i] >= mean[i + 1])]
    return sorted(idx, key=lambda i: -mean[i])


@dataclass
class Acc:
    """Levelled dB summed per note, the seconds of music counted and the stretches of music."""
    sums: list = field(default_factory=lambda: [0.0] * NOTES)
    frames: int = 0
    seconds: float = 0.0
    tracks: int = 0

    def add(self, lev: np.ndarray, dt: float) -> None:
        self.sums = [s + float(v) for s, v in zip(self.sums, lev)]
        self.frames += 1
        self.seconds += dt

    @property
    def minutes(self) -> float:
        return self.seconds / 60

    def mean(self) -> np.ndarray:
        return np.array(self.sums) / max(1, self.frames)

    def ready(self) -> bool:
        return self.minutes >= MIN_MINUTES and (self.tracks >= MIN_TRACKS or self.minutes >= ENOUGH_MINUTES)

    def to_json(self) -> dict:
        return {"sums": [round(s, 3) for s in self.sums], "frames": self.frames,
                "seconds": round(self.seconds, 1), "tracks": self.tracks}

    @classmethod
    def from_json(cls, d: dict) -> "Acc":
        sums = list(d.get("sums", []))
        if len(sums) != NOTES:
            raise ValueError("notes")
        return cls([float(s) for s in sums], int(d["frames"]), float(d["seconds"]), int(d["tracks"]))


@dataclass
class BoardBass:
    evening: Acc = field(default_factory=Acc)
    days: dict = field(default_factory=dict)        # "YYYY-MM-DD" → Acc
    last_music_wall: "float | None" = None
    last_frame_wall: "float | None" = None
    segment_since: "float | None" = None             # wall time the current stretch of music began
    segment_counted: bool = False
    floor_by_minute: dict = field(default_factory=dict)


def _day(wall_s: float) -> str:
    return time.strftime("%Y-%m-%d", time.localtime(wall_s))


def _notes(mean: np.ndarray, idx: "list[int]") -> list:
    return [{"note": note_name(NOTE_LO + i), "midi": NOTE_LO + i, "hz": round(note_hz(NOTE_LO + i), 1),
             "db": round(float(mean[i]), 1)} for i in idx]


class BoomyNotes:
    """Feed it the /live messages after the tempo tracker; `tick` saves now and then; read `results`."""

    def __init__(self, tempo: TempoTracker, state_dir: "str | None" = None, wall=time.time) -> None:
        self.tempo = tempo
        self.wall = wall
        self.boards: "dict[str, BoardBass]" = {}
        self.path = Path(state_dir) / "boomy.json" if state_dir else None
        self.saved_s = -math.inf
        self.updated_s: "float | None" = None
        self.load()

    # -- input -------------------------------------------------------------------------------
    def on_message(self, msg: Message, now_s: float) -> None:
        if msg.type != 2 or msg.mac.startswith("02:"):
            return
        bins = bass(msg.body)
        db = notes_db(bins) if bins else None
        if db is None:
            return
        wall = self.wall()
        b = self.boards.setdefault(msg.mac, BoardBass())
        level = 10 * math.log10(float(np.sum(10 ** (db / 10))))
        floor = self._floor(b, level, wall)
        music = self.tempo.music(msg.mac, now_s)
        self._segments(b, music, wall)
        if not music or level < floor + BASS_OVER_FLOOR_DB:
            b.last_frame_wall = wall
            return
        if b.last_music_wall is not None and wall - b.last_music_wall >= EVENING_GAP_S:
            b.evening = Acc()
        dt = 0.0 if b.last_frame_wall is None else min(MAX_STEP_S, max(0.0, wall - b.last_frame_wall))
        lev = levelled(db)
        b.evening.add(lev, dt)
        day = b.days.setdefault(_day(wall), Acc())
        day.add(lev, dt)
        b.last_music_wall = b.last_frame_wall = wall
        self.updated_s = now_s

    def tick(self, now_s: float) -> None:
        wall = self.wall()
        for b in self.boards.values():
            if b.last_music_wall is not None and wall - b.last_music_wall >= EVENING_GAP_S and b.evening.frames:
                b.evening = Acc()
            self._prune(b, wall)
        if now_s - self.saved_s >= SAVE_EVERY_S:
            self.saved_s = now_s
            self.save()

    # -- internals ---------------------------------------------------------------------------
    @staticmethod
    def _floor(b: BoardBass, level: float, wall: float) -> float:
        minute = int(wall // 60)
        mins = b.floor_by_minute
        mins[minute] = min(mins.get(minute, math.inf), level)
        for m in [m for m in mins if m < minute - FLOOR_S / 60]:
            del mins[m]
        return min(mins.values())

    def _segments(self, b: BoardBass, music: bool, wall: float) -> None:
        """A stretch of music of 30 s or more counts once as a track, in the evening and the day."""
        if not music:
            b.segment_since, b.segment_counted = None, False
            return
        if b.segment_since is None:
            b.segment_since = wall
        if not b.segment_counted and wall - b.segment_since >= SEGMENT_MIN_S:
            b.segment_counted = True
            b.evening.tracks += 1
            b.days.setdefault(_day(wall), Acc()).tracks += 1

    @staticmethod
    def _prune(b: BoardBass, wall: float) -> None:
        keep = {_day(wall - 86400 * d) for d in range(WEEK_DAYS)}
        for k in [k for k in b.days if k not in keep]:
            del b.days[k]

    # -- results -----------------------------------------------------------------------------
    def board_results(self, mac: str) -> dict:
        b = self.boards[mac]
        self._prune(b, self.wall())
        return self._results_of(b)

    def room_bass(self) -> "BoardBass | None":
        """SPEC-093 Amendment 1: the room's bass from every board that sends type 2, per note the
        median of the boards' levelled means (a note that booms at most positions is the room's; one
        board at a mode is that position's). Each stretch (the evening, each day) takes the boards
        that have it; minutes and tracks are their medians. None with fewer than 2 boards."""
        if len(self.boards) < 2:
            return None
        wall = self.wall()
        for b in self.boards.values():
            self._prune(b, wall)

        def median(accs: "list[Acc]") -> "Acc | None":
            accs = [a for a in accs if a is not None and a.frames]
            if not accs:
                return None
            frames = int(np.median([a.frames for a in accs]))
            med = np.median(np.array([a.mean() for a in accs]), axis=0)
            return Acc([float(v) * max(1, frames) for v in med], max(1, frames),
                       float(np.median([a.seconds for a in accs])), int(np.median([a.tracks for a in accs])))

        ready = [b.evening for b in self.boards.values() if b.evening.ready()]
        room = BoardBass()
        room.evening = median(ready or [b.evening for b in self.boards.values()]) or Acc()
        days = {k for b in self.boards.values() for k in b.days}
        for k in days:
            full = [b.days[k] for b in self.boards.values() if k in b.days and b.days[k].minutes >= MIN_MINUTES]
            acc = median(full or [b.days.get(k) for b in self.boards.values()])
            if acc is not None:
                room.days[k] = acc
        return room

    def _results_of(self, b: BoardBass) -> dict:
        wall = self.wall()
        ev = b.evening
        ev_mean = ev.mean()
        evening = {"notes": _notes(ev_mean, booming(ev_mean)[:5]) if ev.ready() else [],
                   "minutes": round(ev.minutes, 1), "tracks": ev.tracks, "ready": ev.ready(),
                   # every note's levelled dB, A0 first: the view's wheel (SPEC-088 §3)
                   "levels": [round(float(v), 1) for v in ev_mean] if ev.frames else None}
        daily, means, boomed = [], [], np.zeros(NOTES)
        for d in range(WEEK_DAYS - 1, -1, -1):
            key = _day(wall - 86400 * d)
            acc = b.days.get(key)
            row = {"date": key, "minutes": round(acc.minutes, 1) if acc else 0.0, "notes": []}
            if acc and acc.minutes >= MIN_MINUTES:
                m = acc.mean()
                means.append(m)
                idx = booming(m)
                boomed[idx] += 1
                row["notes"] = [note_name(NOTE_LO + i) for i in idx[:5]]
            daily.append(row)
        week = {"notes": [], "days": len(means), "daily": daily, "ready": len(means) >= WEEK_MIN_DAYS,
                "levels": None}
        if means:
            week["levels"] = [round(float(v), 1) for v in np.median(np.array(means), axis=0)]
        if week["ready"]:
            med = np.median(np.array(means), axis=0)
            idx = [i for i in booming(med) if boomed[i] >= WEEK_MIN_DAYS]
            week["notes"] = _notes(med, idx[:5])
        state = "ready" if (week["ready"] or ev.ready()) else "listening"
        top = (week["notes"] if week["ready"] else evening["notes"])[:1]
        return {"state": state, "top": top[0] if top else None, "evening": evening, "week": week,
                "needed_minutes": MIN_MINUTES}

    def excess_db(self, mac: str) -> "np.ndarray | None":
        """Per note A0-B3, how far a booming note stands over its neighbours (0 for the others):
        the week's when ready, else this evening's when ready; None before either. SPEC-092 §3b
        weights these notes down so the room's modes do not vote for the key."""
        b = self.boards.get(mac)
        if b is None:
            return None
        means = [a.mean() for a in b.days.values() if a.minutes >= MIN_MINUTES]
        if len(means) >= WEEK_MIN_DAYS:
            mean = np.median(np.array(means), axis=0)
        elif b.evening.ready():
            mean = b.evening.mean()
        else:
            return None
        out = np.zeros(NOTES)
        idx = booming(mean)
        out[idx] = np.maximum(0.0, mean[idx])
        return out

    def chosen(self) -> "str | None":
        """The board the view shows: the tempo's board when it sends type 2, else the one with the
        most music this week."""
        if not self.boards:
            return None
        if self.tempo.chosen in self.boards:
            return self.tempo.chosen
        return max(self.boards, key=lambda m: sum(a.seconds for a in self.boards[m].days.values()))

    def results(self, now_s: float) -> dict:
        mac = self.chosen()
        if mac is None:
            return {"state": "no_bass" if self.tempo.boards else "none", "board": None, "top": None,
                    "evening": None, "week": None, "boards": []}
        room = self.room_bass()
        out = self._results_of(room) if room is not None else self.board_results(mac)
        out["board"] = mac                  # the board whose live bass frames the view draws
        out["source"] = "room" if room is not None else "board"
        out["boards"] = sorted(self.boards)
        return out

    # -- the state file ----------------------------------------------------------------------
    def save(self) -> None:
        if self.path is None:
            return
        data = {"version": 1, "boards": {mac: {
            "evening": b.evening.to_json(), "last_music_wall": b.last_music_wall,
            "days": {k: a.to_json() for k, a in b.days.items()}} for mac, b in self.boards.items()}}
        tmp = self.path.with_suffix(".tmp")
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp.write_text(json.dumps(data))
            os.replace(tmp, self.path)
        except OSError:
            pass   # a full or read-only disk loses at most the last minute; the analysis goes on

    def load(self) -> None:
        if self.path is None or not self.path.exists():
            return
        try:
            data = json.loads(self.path.read_text())
            boards = {}
            for mac, d in data.get("boards", {}).items():
                boards[mac] = BoardBass(
                    evening=Acc.from_json(d["evening"]),
                    days={k: Acc.from_json(a) for k, a in d.get("days", {}).items()},
                    last_music_wall=d.get("last_music_wall"))
            self.boards = boards
        except (OSError, ValueError, KeyError, TypeError):
            self.boards = {}   # an unreadable file starts empty (SPEC-088 §1)
