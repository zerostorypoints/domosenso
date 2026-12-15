"""The room source (SPEC-093 Part A): one spectrum for the music views from all boards.

Each board's type 1 bands, calibrated with the offsets Home Assistant pushes (the board's SPL offset plus
its 31 band offsets, SPEC-082 1b), are combined per grid step into type 17. The default is the mean in
dB: measured on 2026-12-15, an energy average was ruled by the rear boards' bass (room modes), which
pushed the treble out of the bars' window. Per band, a board at its own noise floor (within 3 dB of its
2nd percentile over the last hour) is left out; where every board is at its floor the band is flagged, so
a view draws nothing there instead of a microphone's self-noise (the Atom's 34 dB at 16 kHz).

A step is sent once every fresh board's frame for it has arrived, or 60 ms after its first frame: a
late frame is dropped, not waited for. A board with no frame for 1 s is out until it sends again; a
board without offsets is left out (uncalibrated, it would be 18 dB off). With one board, the room is
that board.
"""
import json
import math
import os
import struct
from collections import deque

import numpy as np

from .feed import Message, bands_dbfs, levels

TYPE = 17
BODY = 40
BANDS = 31
NONE = 255
WAIT_S = 0.060
STALE_S = 1.0
FLOOR_WINDOW_S = 3600.0          # an hour holds the pauses between tracks: 10 min of music would be its quiet part
FLOOR_SAMPLE_S = 1.0             # one frame a second per board goes into its floor history
FLOOR_REFRESH_S = 10.0
FLOOR_PERCENTILE = 2.0
FLOOR_MIN_SAMPLES = 30           # under this, no floor yet: nothing is left out
FLOOR_MARGIN_DB = 3.0
LEVEL_S = 10.0                   # the room level for Home Assistant: the energy mean of the last 10 s
HOP_S = 2048 / 48000             # one type 1 per hop; frames without the shared clock bucket by arrival
# IEC 61672 A-weighting at the 31 third-octave centres, 20 Hz to 20 kHz
A_WEIGHT = np.array([-50.5, -44.7, -39.4, -34.6, -30.2, -26.2, -22.5, -19.1, -16.1, -13.4, -10.9, -8.6, -6.6,
                     -4.8, -3.2, -1.9, -0.8, 0.0, 0.6, 1.0, 1.2, 1.3, 1.2, 1.0, 0.5, -0.1, -1.1, -2.5, -4.3,
                     -6.6, -9.3])
MODES = ("mean_db", "power")
LAEQ_NONE = 0xFFFF
CREST_FRESH_S = 3.0              # a board's type 4 crest counts this long (type 4 comes once a second)


def encode(seq: int, grid: int, clock: bool, spl: np.ndarray, floor: np.ndarray, boards: int,
           laeq: "float | None" = None) -> bytes:
    """Header v1 (SPEC-084) + 40 bytes: 31 × round(dB SPL × 2) (255 none), floor bitmask u32, boards,
    the room's LAeq × 10 u16 (0xFFFF none; Amendment 1), 2 reserved."""
    header = b"DS" + struct.pack("<BBBHqI", 1, TYPE, 1 if clock else 0, seq & 0xFFFF, grid, 0)
    bands = bytes(NONE if not math.isfinite(v) else max(0, min(254, round(v * 2))) for v in spl)
    mask = 0
    for i, f in enumerate(floor):
        if f:
            mask |= 1 << i
    la = LAEQ_NONE if laeq is None or not math.isfinite(laeq) else max(0, min(LAEQ_NONE - 1, round(laeq * 10)))
    return header + bands + struct.pack("<IBH2x", mask, max(0, min(255, boards)), la)


def decode(body: bytes) -> "dict | None":
    if len(body) < 36:
        return None
    spl = [math.nan if b == NONE else b / 2 for b in body[:BANDS]]
    mask, boards = struct.unpack_from("<IB", body, BANDS)
    la = struct.unpack_from("<H", body, 36)[0] if len(body) >= 38 else LAEQ_NONE
    return {"spl": spl, "floor": [bool(mask >> i & 1) for i in range(BANDS)], "boards": boards,
            "laeq": None if la == LAEQ_NONE else la / 10}


class _Board:
    def __init__(self) -> None:
        self.seen_s = -math.inf
        self.history: "deque[tuple[float, np.ndarray]]" = deque()
        self.sampled_s = -math.inf
        self.floor: "np.ndarray | None" = None
        self.floor_s = -math.inf
        self.crest: "tuple[float, float] | None" = None   # (time, crest dB) from type 4


class Room:
    """Feed it the /live messages; it returns the type 17 frames to publish. `set_offsets` from Home
    Assistant; `results` for /analysis."""

    def __init__(self, mode: str = "mean_db", weights: "dict | None" = None, state_dir: "str | None" = None,
                 on_step=None) -> None:
        self.mode = mode if mode in MODES else "mean_db"
        self.weights = {k.lower(): float(v) for k, v in (weights or {}).items()}
        self.state_dir = state_dir
        self.on_step = on_step                 # called with (spl, floor, now_s) per step sent: the landscape
        self.offsets: "dict[str, np.ndarray]" = {}
        self.boards: "dict[str, _Board]" = {}
        self.pending: "dict[int, dict]" = {}  # step key -> {"first": now, "clock": bool, "frames": {mac: spl}}
        self.sent_key: "int | None" = None
        self.seq = 0
        self.levels: "deque[tuple[float, float]]" = deque()
        self.last: "dict | None" = None
        self.updated_s: "float | None" = None
        self._load()

    # -- Home Assistant ------------------------------------------------------------------------
    def set_offsets(self, mac: str, offset, bands) -> "tuple[bool, str]":
        """The board's SPL offset and its 31 band offsets (a band without a value counts 0)."""
        mac = str(mac or "").lower()
        if len(mac) != 17 or mac.count(":") != 5:
            return False, "mac must be aa:bb:cc:dd:ee:ff"
        try:
            base = float(offset)
            per = [float(x) if str(x).strip() not in ("", "None", "nan") else 0.0 for x in bands]
        except (TypeError, ValueError):
            return False, "offset and bands must be numbers"
        if not math.isfinite(base) or len(per) != BANDS or not all(math.isfinite(x) for x in per):
            return False, f"offset and {BANDS} bands needed"
        self.offsets[mac] = base + np.array(per)
        self._save()
        return True, "stored"

    # -- input ---------------------------------------------------------------------------------
    def on_message(self, msg: Message, now_s: float) -> "list[bytes]":
        if msg.mac.startswith("02:"):
            return []
        if msg.type == 4:
            lv = levels(msg.body)
            if lv and lv["crest"] is not None and msg.mac in self.offsets:
                self.boards.setdefault(msg.mac, _Board()).crest = (now_s, lv["crest"])
            return []
        if msg.type != 1:
            return []
        cal = self.offsets.get(msg.mac)
        if cal is None:
            return []
        db = np.array(bands_dbfs(msg.body), dtype=float)
        spl = np.where(db <= -127.0, np.nan, db + cal)     # 255 on the wire: below -127 dBFS, or none
        b = self.boards.setdefault(msg.mac, _Board())
        b.seen_s = now_s
        self._learn_floor(b, spl, now_s)
        key = msg.grid if msg.clock else int(now_s // HOP_S)
        out = self._flush(now_s)
        if self.sent_key is not None and key <= self.sent_key and msg.clock:
            return out                          # late: its step was sent
        step = self.pending.setdefault(key, {"first": now_s, "clock": msg.clock, "frames": {}})
        step["frames"][msg.mac] = spl
        fresh = {m for m, x in self.boards.items() if now_s - x.seen_s <= STALE_S}
        if fresh <= set(step["frames"]):
            out += self._send(key, now_s)
        return out

    def tick(self, now_s: float) -> "list[bytes]":
        return self._flush(now_s)

    # -- internals -----------------------------------------------------------------------------
    def _flush(self, now_s: float) -> "list[bytes]":
        out = []
        for key in sorted(self.pending):
            if now_s - self.pending[key]["first"] >= WAIT_S:
                out += self._send(key, now_s)
        return out

    def _learn_floor(self, b: _Board, spl: np.ndarray, now_s: float) -> None:
        if now_s - b.sampled_s >= FLOOR_SAMPLE_S:
            b.sampled_s = now_s
            b.history.append((now_s, spl))
            while b.history and now_s - b.history[0][0] > FLOOR_WINDOW_S:
                b.history.popleft()
        if now_s - b.floor_s >= FLOOR_REFRESH_S and len(b.history) >= FLOOR_MIN_SAMPLES:
            b.floor_s = now_s
            b.floor = np.nanpercentile(np.array([h for _, h in b.history]), FLOOR_PERCENTILE, axis=0)

    def combine(self, frames: "dict[str, np.ndarray]") -> "tuple[np.ndarray, np.ndarray]":
        """Per band: the boards above their floor, in dB mean or power mean, weighted; the floor flag
        where none is above. Exposed for the tests."""
        macs = list(frames)
        m = np.array([frames[k] for k in macs])                      # boards × 31
        w = np.array([self.weights.get(k, 1.0) for k in macs])[:, None] * np.ones_like(m)
        above = np.isfinite(m)
        for i, k in enumerate(macs):
            f = self.boards[k].floor if k in self.boards else None
            if f is not None:
                above[i] &= ~(m[i] <= f + FLOOR_MARGIN_DB)
        floor = ~above.any(axis=0) & np.isfinite(m).any(axis=0)
        use = np.where(above.any(axis=0)[None, :], above, np.isfinite(m))   # a floor band: all boards' value
        ww = np.where(use, w, 0.0)
        tot = ww.sum(axis=0)
        with np.errstate(invalid="ignore", divide="ignore"):
            if self.mode == "power":
                p = np.where(use, 10 ** (np.nan_to_num(m, nan=-200.0) / 10), 0.0)
                spl = 10 * np.log10((ww * p).sum(axis=0) / tot)
            else:
                spl = (ww * np.nan_to_num(m, nan=0.0)).sum(axis=0) / tot
        spl = np.where(tot > 0, spl, np.nan)
        return spl, floor

    def level_power(self, frames: "dict[str, np.ndarray]") -> float:
        """The energy mean over the boards of each board's A-weighted power (all bands with a value)."""
        per = [np.nansum(10 ** ((v + A_WEIGHT) / 10)) for v in frames.values() if np.isfinite(v).any()]
        return float(np.mean(per)) if per else 0.0

    def crest(self, now_s: float) -> "float | None":
        """The median of the fresh boards' crest factors (type 4): a property of the music."""
        c = [b.crest[1] for b in self.boards.values() if b.crest and now_s - b.crest[0] <= CREST_FRESH_S]
        return round(float(np.median(c)), 1) if c else None

    def _send(self, key: int, now_s: float) -> "list[bytes]":
        step = self.pending.pop(key, None)
        if step is None or not step["frames"]:
            return []
        for k in [k for k in self.pending if k < key]:
            self.pending.pop(k)                 # older steps are not sent after a newer one
        self.sent_key = key
        spl, floor = self.combine(step["frames"])
        n = len(step["frames"])
        self.seq += 1
        # Amendment 1: the level is the energy mean over the boards of each board's A-weighted level
        # (ISO 3382-2's spatial average); the bands' shape stays the dB mean
        p = self.level_power(step["frames"])
        laeq = 10 * math.log10(p) if p > 0 else None
        frame = encode(self.seq, key if step["clock"] else -1, step["clock"], spl, floor, n, laeq)
        self.levels.append((now_s, p))
        while self.levels and now_s - self.levels[0][0] > LEVEL_S:
            self.levels.popleft()
        self.last = {"boards": sorted(step["frames"]), "floor": int(floor.sum())}
        self.updated_s = now_s
        if self.on_step is not None:
            self.on_step(spl, floor, now_s)
        return [frame]

    def results(self, now_s: float) -> dict:
        live = self.updated_s is not None and now_s - self.updated_s <= STALE_S
        p = [x for t, x in self.levels if now_s - t <= LEVEL_S]
        level = round(10 * math.log10(sum(p) / len(p)), 1) if live and p and sum(p) > 0 else None
        return {"state": "live" if live else ("no_offsets" if not self.offsets else "none"), "mode": self.mode,
                "level_db": level, "boards": (self.last or {}).get("boards", []) if live else [],
                "floor_bands": (self.last or {}).get("floor") if live else None,
                "crest": self.crest(now_s) if live else None,
                "calibrated": sorted(self.offsets)}

    def _path(self) -> "str | None":
        return os.path.join(self.state_dir, "room_offsets.json") if self.state_dir else None

    def _save(self) -> None:
        path = self._path()
        if not path:
            return
        try:
            tmp = path + ".tmp"
            with open(tmp, "w") as f:
                json.dump({k: [round(float(x), 3) for x in v] for k, v in self.offsets.items()}, f)
            os.replace(tmp, path)
        except OSError:
            pass

    def _load(self) -> None:
        path = self._path()
        if not path or not os.path.exists(path):
            return
        try:
            with open(path) as f:
                data = json.load(f)
            self.offsets = {k: np.array(v, dtype=float) for k, v in data.items() if len(v) == BANDS}
        except (OSError, ValueError):
            self.offsets = {}
