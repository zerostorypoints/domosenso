"""The room's bass curve between boards, from the music (SPEC-090).

A dual-channel transfer function, as a measuring system takes it from a speaker to a microphone, but
board to board: every type-2 window that two boards cut on the same TSF grid gives both boards' bass
as complex bins. Summed over minutes of music, S_rb / S_rr is how the bass at a board differs from the
bass at the reference board near the speakers (H1), and |S_rb|² / (S_rr · S_bb) is the coherence that
says which notes to trust. The music itself is the test signal: it needs no reference copy, only the
music to be loud enough and varied enough. Coherence measures both.

Two horizons: `now` forgets with a 10-minute time constant; `long` keeps all music since the start
and is stored, so a restart loses nothing. The module reads the tempo tracker's music gate and never
touches the network.
"""
import json
import math
import os
import struct
import time
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .boomy import NOTE_LO, NOTES, _note_of, note_hz, note_name
from .feed import BASS_FFT, BASS_NONE, BASS_RATE, Message
from .tempo import TempoTracker

MAX_HZ = 300.0                          # type 2 ends here (SPEC-082 Amendment 3)
NOW_TAU_S = 600.0                       # the `now` horizon: a 10-minute time constant
LONG_AFTER_MIN = 30.0                   # the view shows `long` once it holds this much music
READY_MIN = 10.0                        # a board's curve is ready after this much music ...
READY_COHERENT = 0.6                    # ... with this many notes at least this coherent: in a real room
READY_NOTES = 8                         # (2026-12-14, 4 boards, 12 minutes) 12-16 of 39 notes reach 0.6
                                        # and more music does not raise that, it only firms it up
TRUST = 0.8                             # a note this coherent is trusted (the peak, the delay)
DELAY_LO_HZ, DELAY_HI_HZ, DELAY_MIN_BINS = 40.0, 200.0, 8
REFERENCE_AFTER_S = 60.0                # without an input, pick the reference after this much music
MAX_BOARDS = 8                          # the attributes stay under Home Assistant's 16 KB
MAX_STEP_S = 1.0                        # the time one window adds, at most (a gap adds nothing)
PENDING_GRIDS = 4                       # a window is used once the grid has moved this far past it
SAVE_EVERY_S = 60.0
# SPEC-091, before and after: a note counts when both are this coherent, and changed past this much
COMPARE_TRUST = 0.8
CHANGED_DB = 1.5
CHANGED_MAX = 5
SPREAD_MIN_NOTES = 5


def complex_bins(body: bytes) -> "np.ndarray | None":
    """Type 2's bins as complex amplitudes (linear, relative to full scale), NaN where a bin has no
    reading. Bin k (index k−1) is k · 6000/4096 Hz. None when the body is short or has no phases."""
    if len(body) < 10:
        return None
    ref = struct.unpack_from("<b", body, 8)[0]
    n = body[9]
    if len(body) < 10 + 2 * n:
        return None
    mag = np.frombuffer(body, np.uint8, n, 10).astype(float)
    phase = np.frombuffer(body, np.int8, n, 10 + n).astype(float) * (2 * math.pi / 256)
    amp = np.where(mag == BASS_NONE, np.nan, 10 ** ((ref - mag / 2) / 20))
    return amp * np.exp(1j * phase)


BINS = int(MAX_HZ * BASS_FFT / BASS_RATE)                         # 204 bins up to 300 Hz
HZ = (np.arange(BINS) + 1) * BASS_RATE / BASS_FFT
NOTE_OF_BIN = np.array([_note_of(f) - NOTE_LO for f in HZ])
NOTE_BINS = [np.flatnonzero(NOTE_OF_BIN == i) for i in range(NOTES)]   # A0 has none: 27.5 Hz < 2 bins
DELAY_BAND = (HZ >= DELAY_LO_HZ) & (HZ <= DELAY_HI_HZ)


@dataclass
class Spectra:
    """The cross and auto spectra of one board against the reference, and the music they hold."""
    s_rb: np.ndarray = field(default_factory=lambda: np.zeros(BINS, complex))
    s_rr: np.ndarray = field(default_factory=lambda: np.zeros(BINS))
    s_bb: np.ndarray = field(default_factory=lambda: np.zeros(BINS))
    seconds: float = 0.0

    def add(self, r: np.ndarray, b: np.ndarray, dt: float, keep: float = 1.0) -> None:
        if keep < 1.0:
            self.s_rb *= keep
            self.s_rr *= keep
            self.s_bb *= keep
            self.seconds *= keep
        ok = ~(np.isnan(r) | np.isnan(b))
        self.s_rb[ok] += (b * np.conj(r))[ok]
        self.s_rr[ok] += np.abs(r[ok]) ** 2
        self.s_bb[ok] += np.abs(b[ok]) ** 2
        self.seconds += dt

    @property
    def minutes(self) -> float:
        return self.seconds / 60

    def to_json(self) -> dict:
        return {"re": [float(f"{v:.6g}") for v in self.s_rb.real], "im": [float(f"{v:.6g}") for v in self.s_rb.imag],
                "rr": [float(f"{v:.6g}") for v in self.s_rr], "bb": [float(f"{v:.6g}") for v in self.s_bb],
                "seconds": round(self.seconds, 1)}

    @classmethod
    def from_json(cls, d: dict) -> "Spectra":
        arrays = [np.array(d[k], float) for k in ("re", "im", "rr", "bb")]
        if any(a.shape != (BINS,) for a in arrays):
            raise ValueError("bins")
        re, im, rr, bb = arrays
        return cls(re + 1j * im, rr, bb, float(d["seconds"]))

    def curve(self) -> dict:
        """Per note: |H| in dB (power-averaged over the note's bins), the mean coherence; the delay
        from H's phase slope over the trusted bins between 40 and 200 Hz."""
        with np.errstate(divide="ignore", invalid="ignore"):
            h = np.where(self.s_rr > 0, self.s_rb / self.s_rr, np.nan)
            g2 = np.where(self.s_rr * self.s_bb > 0, np.abs(self.s_rb) ** 2 / (self.s_rr * self.s_bb), np.nan)
        db, coh = [], []
        for idx in NOTE_BINS:
            hp = np.abs(h[idx]) ** 2
            hp = hp[np.isfinite(hp) & (hp > 0)]
            g = g2[idx]
            g = g[np.isfinite(g)]
            db.append(round(float(10 * math.log10(hp.mean())), 1) if hp.size else None)
            coh.append(round(float(min(1.0, g.mean())), 2) if g.size else None)
        good = DELAY_BAND & np.isfinite(g2) & (g2 >= TRUST) & np.isfinite(h)
        delay = None
        if good.sum() >= DELAY_MIN_BINS:
            w = 2 * math.pi * HZ[good]
            slope = np.polyfit(w, np.unwrap(np.angle(h[good])), 1)[0]
            delay = round(float(-slope * 1000), 2)
        return {"db": db, "coherence": coh, "delay_ms": delay}


@dataclass
class BoardCurve:
    now: Spectra = field(default_factory=Spectra)
    long: Spectra = field(default_factory=Spectra)
    before: "Spectra | None" = None          # SPEC-091: `long` frozen at the mark
    after: "Spectra | None" = None           # ... and the music since


def _copy(s: Spectra) -> Spectra:
    return Spectra(s.s_rb.copy(), s.s_rr.copy(), s.s_bb.copy(), s.seconds)


def _ready(s: Spectra, curve: dict) -> bool:
    known = [g for g in curve["coherence"] if g is not None]
    return s.minutes >= READY_MIN and sum(g >= READY_COHERENT for g in known) >= READY_NOTES


def _peak(db: list, coh: list) -> "dict | None":
    best = None
    for i, (d, c) in enumerate(zip(db, coh)):
        if d is not None and c is not None and c >= TRUST and (best is None or abs(d) > abs(db[best])):
            best = i
    if best is None:
        return None
    midi = NOTE_LO + best
    return {"note": note_name(midi), "hz": round(note_hz(midi), 1), "db": db[best]}


class RoomCurve:
    """Feed it the /live messages after the tempo tracker; `tick` saves now and then; read `results`."""

    def __init__(self, tempo: TempoTracker, state_dir: "str | None" = None,
                 reference: "str | None" = None, wall=time.time) -> None:
        self.tempo = tempo
        self.wall = wall
        self.fixed_reference = reference.lower() if reference else None
        self.reference: "str | None" = self.fixed_reference
        self.boards: "dict[str, BoardCurve]" = {}
        self.seen: "set[str]" = set()                     # every board that sent type 2
        self.bass_power: "dict[str, float]" = {}          # per board, its bass during music (the pick)
        self.music_s = 0.0
        self.pending: "dict[int, dict[str, np.ndarray]]" = {}
        self.last_wall: "float | None" = None
        self.path = Path(state_dir) / "room_curve.json" if state_dir else None
        self.saved_s = -math.inf
        self.updated_s: "float | None" = None
        self.compare_since: "float | None" = None     # wall time of the mark (SPEC-091)
        self.load()

    # -- input -------------------------------------------------------------------------------
    def on_message(self, msg: Message, now_s: float) -> None:
        if msg.type != 2 or not msg.clock or msg.mac.startswith("02:"):
            return
        bins = complex_bins(msg.body)
        if bins is None or bins.size < BINS:
            return
        self.seen.add(msg.mac)
        self.pending.setdefault(msg.grid, {})[msg.mac] = bins[:BINS]
        for grid in sorted(g for g in self.pending if g <= msg.grid - PENDING_GRIDS):
            self._window(self.pending.pop(grid), now_s)

    def _music(self, now_s: float) -> bool:
        if self.reference and self.reference in self.tempo.boards:
            return self.tempo.music(self.reference, now_s)
        return any(self.tempo.music(m, now_s) for m in self.tempo.boards)

    def _window(self, window: "dict[str, np.ndarray]", now_s: float) -> None:
        wall = self.wall()
        dt = 0.0 if self.last_wall is None else min(MAX_STEP_S, max(0.0, wall - self.last_wall))
        self.last_wall = wall
        if not self._music(now_s):
            return
        self.music_s += dt
        for mac, x in window.items():
            p = np.abs(x[np.isfinite(x)]) ** 2
            self.bass_power[mac] = self.bass_power.get(mac, 0.0) + float(p.sum())
        if self.reference is None:
            if self.music_s < REFERENCE_AFTER_S or not self.bass_power:
                return
            self.reference = max(self.bass_power, key=self.bass_power.get)   # kept from now on
        r = window.get(self.reference)
        if r is None:
            return
        keep = math.exp(-dt / NOW_TAU_S)
        for mac, x in window.items():
            if mac == self.reference:
                continue
            b = self.boards.setdefault(mac, BoardCurve())
            b.now.add(r, x, dt, keep)
            b.long.add(r, x, dt)
            if b.after is not None:
                b.after.add(r, x, dt)
        self.updated_s = now_s

    def tick(self, now_s: float) -> None:
        if now_s - self.saved_s >= SAVE_EVERY_S:
            self.saved_s = now_s
            self.save()

    # -- before and after (SPEC-091) ---------------------------------------------------------
    def mark(self) -> "tuple[bool, str]":
        """Freeze every board's long curve as `before` and start `after`. Refused while no board holds
        10 minutes of music: there is no before yet. Boards under 10 minutes stay out of it."""
        boards = [b for b in self.boards.values() if b.long.minutes >= READY_MIN]
        if not boards:
            return False, "too_early"
        for b in self.boards.values():
            b.before, b.after = (_copy(b.long), Spectra()) if b.long.minutes >= READY_MIN else (None, None)
        self.compare_since = self.wall()
        self.save()
        return True, "marked"

    def clear(self) -> "tuple[bool, str]":
        for b in self.boards.values():
            b.before = b.after = None
        self.compare_since = None
        self.save()
        return True, "cleared"

    def compare(self, macs: "list[str]") -> "dict | None":
        if self.compare_since is None:
            return None
        rows, curves = [], {}
        for mac in macs:
            b = self.boards.get(mac)
            if b is None or b.before is None or b.after is None:
                continue
            cb, ca = b.before.curve(), b.after.curve()
            curves[mac] = (cb, ca)
            changed = []
            for i in range(NOTES):
                db0, db1, g0, g1 = cb["db"][i], ca["db"][i], cb["coherence"][i], ca["coherence"][i]
                if None in (db0, db1, g0, g1) or g0 < COMPARE_TRUST or g1 < COMPARE_TRUST:
                    continue
                if abs(db1 - db0) >= CHANGED_DB:
                    midi = NOTE_LO + i
                    changed.append({"note": note_name(midi), "hz": round(note_hz(midi), 1), "db": round(db1 - db0, 1)})
            changed.sort(key=lambda c: -abs(c["db"]))
            rows.append({"mac": mac, "ready": _ready(b.after, ca),
                         "before": {"db": cb["db"], "coherence": cb["coherence"]},
                         "after": {"db": ca["db"], "coherence": ca["coherence"]},
                         "changed": changed[:CHANGED_MAX]})
        spread_before, spread_after = self._spread(curves)
        after_min = max((self.boards[r["mac"]].after.minutes for r in rows), default=0.0)
        before_min = max((self.boards[r["mac"]].before.minutes for r in rows), default=0.0)
        return {"since": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(self.compare_since)),
                "state": "ready" if any(r["ready"] for r in rows) else "listening",
                "before_minutes": round(before_min, 1), "after_minutes": round(after_min, 1),
                "needed_minutes": READY_MIN, "spread_before": spread_before, "spread_after": spread_after,
                "boards": rows}

    @staticmethod
    def _spread(curves: dict) -> "tuple[float | None, float | None]":
        """How far the places' bass spreads, per note the standard deviation of the boards' dB with the
        reference at 0 dB, averaged over the notes every board trusts both before and after."""
        if not curves:
            return None, None
        notes = [i for i in range(NOTES) if all(
            c[k]["db"][i] is not None and c[k]["coherence"][i] is not None and c[k]["coherence"][i] >= COMPARE_TRUST
            for c in curves.values() for k in (0, 1))]
        if len(notes) < SPREAD_MIN_NOTES:
            return None, None
        out = []
        for k in (0, 1):
            per = [float(np.std([0.0] + [c[k]["db"][i] for c in curves.values()])) for i in notes]
            out.append(round(float(np.mean(per)), 2))
        return out[0], out[1]

    # -- results -----------------------------------------------------------------------------
    def results(self, now_s: float) -> dict:
        notes = [round(note_hz(NOTE_LO + i), 1) for i in range(NOTES)]
        boards = sorted(self.boards.items(), key=lambda kv: -kv[1].long.seconds)[:MAX_BOARDS]
        minutes = max((b.long.minutes for _, b in boards), default=0.0)
        horizon = "long" if minutes >= LONG_AFTER_MIN else "now"
        out = []
        for mac, b in sorted(boards):
            s = b.long if horizon == "long" else b.now
            c = s.curve()
            known = [g for g in c["coherence"] if g is not None]
            ready = b.long.minutes >= READY_MIN and sum(g >= READY_COHERENT for g in known) >= READY_NOTES
            out.append({"mac": mac, **c, "ready": ready, "minutes": round(b.long.minutes, 1),
                        "peak": _peak(c["db"], c["coherence"])})
        if not self.seen:
            state = "none"
        elif len(self.seen) < 2:
            state = "one_board"
        elif any(b["ready"] for b in out):
            state = "ready"
        else:
            state = "listening"
        return {"state": state, "reference": self.reference, "horizon": horizon,
                "minutes": round(minutes, 1), "needed_minutes": READY_MIN, "notes": notes, "boards": out,
                "compare": self.compare([b["mac"] for b in out])}

    # -- the state file ----------------------------------------------------------------------
    def save(self) -> None:
        if self.path is None:
            return
        data = {"version": 1, "reference": self.reference, "music_s": round(self.music_s, 1),
                "compare_since": self.compare_since,
                "boards": {mac: {"long": b.long.to_json(), "now": b.now.to_json(),
                                 **({"before": b.before.to_json(), "after": b.after.to_json()} if b.before is not None and b.after is not None else {})}
                           for mac, b in self.boards.items()}}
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
            stored = data.get("reference")
            if self.fixed_reference and stored != self.fixed_reference:
                return   # the input names another reference: the stored curves are against the old one
            boards = {mac: BoardCurve(Spectra.from_json(d["now"]), Spectra.from_json(d["long"]),
                                      Spectra.from_json(d["before"]) if "before" in d else None,
                                      Spectra.from_json(d["after"]) if "after" in d else None)
                      for mac, d in data.get("boards", {}).items()}
            self.compare_since = data.get("compare_since") if any(b.before is not None for b in boards.values()) else None
            self.boards, self.reference = boards, stored
            self.music_s = float(data.get("music_s", 0.0))
            self.seen.update(boards)
            if stored:
                self.seen.add(stored)
        except (OSError, ValueError, KeyError, TypeError):
            self.boards = {}   # an unreadable file starts empty
