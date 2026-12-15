"""The room's musical energy from loudness, activity and brightness (SPEC-086 §1).

A second module next to the tempo tracker: it reads the board the tempo module chose and its music
gate (SPEC-085 §4), and never touches the network. The values are mapped 0–1 by the spec's ranges;
the weights are inference, to be tuned on recordings.
"""
import math
from collections import deque

import numpy as np

from .feed import Message, bands_dbfs
from .tempo import RATE, TempoTracker

WINDOW_S = 10.0                     # the three measures' sliding window
SMOOTH_S = 5.0                      # time constant of the energy
FRAME_S = 4 / RATE                  # a type-1 frame's four blocks: the first step of a music start
W_ACTIVITY, W_LOUDNESS, W_BRIGHTNESS = 0.5, 0.3, 0.2
LOUD_LO_DB, LOUD_HI_DB = 2.0, 16.0  # LAeq over the background mapped to 0 … 1 (tuned 2026-12-14)
ACTIVE_OVER_MEDIAN_DB = 6.0         # a block is active when its onset strength tops the median by this
ACTIVE_SHARE_NONE = 0.08            # share of active blocks that counts as 0 (steady sound has some)
ACTIVE_SHARE_FULL = 0.20            # share of active blocks that counts as 1
CENTROID_LO_HZ, CENTROID_HI_HZ = 60.0, 1000.0   # power-weighted centroids sit low: bass carries the power
BAND_BELOW = 255                    # type 1's "below −127 dBFS" byte, no power to weigh
# Third-octave centres from 20 Hz: 1 kHz is band 17, ten bands to a decade.
BAND_LOG_HZ = np.array([3.0 + (i - 17) / 10 for i in range(31)])


def _unit(x: float) -> float:
    return max(0.0, min(1.0, x))


ROOM = "room"                 # the room source's centroids (SPEC-093 Amendment 1)
ROOM_STALE_S = 1.0


class EnergyMeter:
    """Feed it the same /live messages as the tempo tracker, after it; read `results(now_s)`."""

    def __init__(self, tempo: TempoTracker) -> None:
        self.tempo = tempo
        self.over: "dict[str, deque]" = {}      # per board: (time, LAeq − background)
        self.centroid: "dict[str, deque]" = {}  # per board: (time, brightness 0–1 of one frame)
        self.energy = 0.0
        self.last_s: "float | None" = None
        self.updated_s: "float | None" = None
        self.measures: "tuple[float, float, float] | None" = None

    def on_message(self, msg: Message, now_s: float) -> None:
        if msg.mac.startswith("02:"):   # derived sources (our own) never feed back
            return
        if msg.type == 4:
            board = self.tempo.boards.get(msg.mac)
            if board is not None and board.over_db is not None:
                self._push(self.over, msg.mac, now_s, board.over_db)
            return
        if msg.type != 1:
            return
        value = self._brightness_of(msg.body)
        if value is not None:
            self._push(self.centroid, msg.mac, now_s, value)
        if msg.mac != self.tempo.chosen:
            return
        self.updated_s = now_s
        if not self.tempo.music(msg.mac, now_s):
            self.measures, self.energy, self.last_s = None, 0.0, None   # the next music starts from 0
            return
        self.measures = self._measures(msg.mac, now_s)
        loudness, activity, brightness = self.measures
        target = W_ACTIVITY * activity + W_LOUDNESS * loudness + W_BRIGHTNESS * brightness
        dt = FRAME_S if self.last_s is None else max(0.0, now_s - self.last_s)
        alpha = 1 - math.exp(-dt / SMOOTH_S)
        self.energy += alpha * (target - self.energy)
        self.last_s = now_s

    def results(self, now_s: float) -> dict:
        chosen = self.tempo.chosen
        if self.measures is None or chosen is None or not self.tempo.music(chosen, now_s):
            return {"energy": None, "loudness": None, "activity": None, "brightness": None,
                    "state": "silent"}
        loudness, activity, brightness = self.measures
        return {"energy": round(_unit(self.energy), 3), "loudness": round(loudness, 3),
                "activity": round(activity, 3), "brightness": round(brightness, 3), "state": "music"}

    # -- measures ----------------------------------------------------------------------------
    @staticmethod
    def _push(store: "dict[str, deque]", mac: str, now_s: float, value: float) -> None:
        d = store.setdefault(mac, deque())
        d.append((now_s, value))
        while d and now_s - d[0][0] > WINDOW_S:
            d.popleft()

    def on_room(self, spl, floor, now_s: float) -> None:
        """A room step (SPEC-093 Amendment 1): its calibrated bands give the brightness, the room's
        balance rather than one position's; bands at the microphones' floor count nothing."""
        db = np.asarray(spl, dtype=float)
        keep = np.isfinite(db) & ~np.asarray(floor, dtype=bool)
        value = self._centroid(np.nan_to_num(db), keep)
        if value is not None:
            self._push(self.centroid, ROOM, now_s, value)

    @staticmethod
    def _brightness_of(body: bytes) -> "float | None":
        """One frame's centroid, power-weighted on a log-frequency scale, 60 Hz → 0, 1 kHz → 1."""
        db = np.array(bands_dbfs(body))
        if len(db) < 31:
            return None
        return EnergyMeter._centroid(db, np.array(list(body[:31])) < BAND_BELOW)

    @staticmethod
    def _centroid(db: np.ndarray, keep: np.ndarray) -> "float | None":
        if not keep.any():
            return None
        power = np.where(keep, 10 ** (db / 10), 0.0)
        centre = float((power * BAND_LOG_HZ).sum() / power.sum())
        lo, hi = math.log10(CENTROID_LO_HZ), math.log10(CENTROID_HI_HZ)
        return _unit((centre - lo) / (hi - lo))

    def _measures(self, mac: str, now_s: float) -> "tuple[float, float, float]":
        """(loudness, activity, brightness) over the last 10 s, each 0–1: the chosen board's loudness
        and activity, the room's brightness while the room source is live."""
        over = [v for _, v in self.over.get(mac, ())]
        loudness = _unit((float(np.mean(over)) - LOUD_LO_DB) / (LOUD_HI_DB - LOUD_LO_DB)) if over else 0.0
        room = self.centroid.get(ROOM)
        live = room and now_s - room[-1][0] <= ROOM_STALE_S
        bright = [v for _, v in (room if live else self.centroid.get(mac, ()))]
        brightness = float(np.mean(bright)) if bright else 0.5
        o = self.tempo.boards[mac].onset.window(int(WINDOW_S * RATE))
        activity = 0.0
        if len(o):
            share = float(np.mean(o > np.median(o) + ACTIVE_OVER_MEDIAN_DB))
            activity = _unit((share - ACTIVE_SHARE_NONE) / (ACTIVE_SHARE_FULL - ACTIVE_SHARE_NONE))
        return loudness, activity, brightness
