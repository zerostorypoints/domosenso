"""Chroma from the reference's PCM (SPEC-095): the player's clean signal, mixed to mono, decimated
to about 11-12 kHz, one 12-class chroma per 2 s slot of the landscape.

Long frames (16384 points, about 1.5 s) because a semitone at 55 Hz is 3.3 Hz: shorter frames put
the bass between bins. Bins from 55 Hz to 2 kHz go to the nearest semitone, in full within 25 cents
and less to 0 at 50; bins under 110 Hz count half (a bass line would otherwise name every key by its
roots). A track's tuning (cents off A = 440 Hz) is estimated from its spectral peaks and applied
once 20 s of it were heard; a track start resets it.
"""
import math
from collections import deque

import numpy as np

SLOT_S = 2.0
TARGET_MAX_HZ = 12000.0
FRAME = 16384
HOP = 4096
LO_HZ, HI_HZ, HALF_UNDER_HZ = 55.0, 2000.0, 110.0
FULL_CENTS, ZERO_CENTS = 25.0, 50.0
SILENCE_DBFS = -60.0
TUNING_AFTER_S = 20.0
PEAKS_PER_FRAME = 5
LEVEL_KEPT_S = 12.0


def decimation(rate: int) -> int:
    """The integer factor that brings `rate` to at most 12 kHz, as near it as integers allow."""
    return max(1, math.ceil(rate / TARGET_MAX_HZ))


def _lowpass(rate: int, factor: int) -> np.ndarray:
    """A windowed-sinc low-pass at 0.4 of the decimated Nyquist; taps grow with the factor."""
    taps = 32 * factor + 1
    fc = 0.4 * (rate / factor / 2) / rate
    n = np.arange(taps) - (taps - 1) / 2
    h = 2 * fc * np.sinc(2 * fc * n) * np.hamming(taps)
    return h / h.sum()


class PcmChroma:
    def __init__(self, rate: int) -> None:
        self.rate = int(rate)
        self.factor = decimation(self.rate)
        self.fs = self.rate / self.factor
        self.h = _lowpass(self.rate, self.factor)
        self._tail = np.zeros(len(self.h) - 1)
        self._phase = 0
        self._dec = np.zeros(0)
        self._dec_end = None                       # wall time of the last decimated sample
        self.freqs = np.fft.rfftfreq(FRAME, 1 / self.fs)
        self.window = np.hanning(FRAME)
        self._band = (self.freqs >= LO_HZ) & (self.freqs <= HI_HZ)
        self.tuning_cents = 0.0
        self._map(0.0)
        self._acc: "dict[int, list]" = {}          # slot -> [chroma sum, frames, mean-square sum]
        self._levels: "deque[tuple[float, float]]" = deque()
        self.track_start()

    # -- input ---------------------------------------------------------------------------------
    def feed(self, mono: np.ndarray, wall_end: float) -> None:
        """Float samples in [-1, 1] at `rate`, the last one at `wall_end`."""
        x = np.asarray(mono, dtype=float)
        if not len(x):
            return
        self._levels.append((wall_end, float(np.mean(x ** 2))))      # the input's level, before the filter
        while self._levels and wall_end - self._levels[0][0] > LEVEL_KEPT_S:
            self._levels.popleft()
        buf = np.concatenate([self._tail, x])
        y = np.convolve(buf, self.h, mode="valid")
        kept = y[self._phase::self.factor]
        self._phase = (self._phase - len(y)) % self.factor
        self._tail = buf[-(len(self.h) - 1):]
        self._dec = np.concatenate([self._dec, kept])
        self._dec_end = wall_end
        while len(self._dec) >= FRAME:
            frame = self._dec[:FRAME]
            t_end = wall_end - (len(self._dec) - FRAME) / self.fs
            self._frame(frame, t_end - FRAME / 2 / self.fs)
            self._dec = self._dec[HOP:]

    def track_start(self) -> None:
        """A new track: its tuning is estimated again."""
        self._tune_sum = 0j
        self._tune_since = None
        if self.tuning_cents:
            self.tuning_cents = 0.0
            self._map(0.0)

    # -- output --------------------------------------------------------------------------------
    def take(self, slot: int) -> "np.ndarray | None":
        """The slot's chroma as shares (sum 1), or None: no frame, or quieter than -60 dBFS."""
        a = self._acc.pop(slot, None)
        for s in [s for s in self._acc if s < slot - 4]:
            del self._acc[s]                       # slots nobody asked for
        if a is None or a[1] == 0:
            return None
        if 10 * math.log10(max(a[2] / a[1], 1e-20)) < SILENCE_DBFS or a[0].sum() <= 0:
            return None
        return a[0] / a[0].sum()

    def level_dbfs(self, seconds: float = 3.0) -> "float | None":
        if not self._levels:
            return None
        last = self._levels[-1][0]
        ms = [m for t, m in self._levels if t > last - seconds]
        return round(10 * math.log10(max(float(np.mean(ms)), 1e-20)), 1)

    # -- internals -----------------------------------------------------------------------------
    def _map(self, cents: float) -> None:
        f = np.where(self._band, self.freqs, 440.0)
        semis = 12 * np.log2(f / 440.0) - cents / 100.0
        dev = np.abs(semis - np.round(semis)) * 100.0
        w = np.clip((ZERO_CENTS - dev) / (ZERO_CENTS - FULL_CENTS), 0.0, 1.0)
        w = np.where(self.freqs < HALF_UNDER_HZ, 0.5 * w, w)
        self._w = np.where(self._band, w, 0.0)
        self._cls = (np.round(semis).astype(int) + 9) % 12

    def _frame(self, frame: np.ndarray, t: float) -> None:
        ms = float(np.mean(frame ** 2))
        power = np.abs(np.fft.rfft(frame * self.window)) ** 2
        c = np.bincount(self._cls, weights=power * self._w, minlength=12)[:12]
        a = self._acc.setdefault(int(t // SLOT_S), [np.zeros(12), 0, 0.0])
        a[0] += c
        a[1] += 1
        a[2] += ms
        if 10 * math.log10(max(ms, 1e-20)) >= SILENCE_DBFS:
            self._tune(power, t)

    def _tune(self, power: np.ndarray, t: float) -> None:
        if self._tune_since is None:
            self._tune_since = t
        p = np.where(self._band, power, 0.0)
        peaks = np.flatnonzero((p[1:-1] > p[:-2]) & (p[1:-1] >= p[2:])) + 1
        for k in peaks[np.argsort(p[peaks])[::-1][:PEAKS_PER_FRAME]]:
            a, b, c = np.log(power[k - 1:k + 2] + 1e-30)
            d = 0.5 * (a - c) / (a - 2 * b + c) if a - 2 * b + c else 0.0
            f = (k + d) * self.fs / FRAME
            cents = (1200 * math.log2(f / 440.0)) % 100.0
            self._tune_sum += p[k] * complex(math.cos(2 * math.pi * cents / 100), math.sin(2 * math.pi * cents / 100))
        if t - self._tune_since >= TUNING_AFTER_S and self._tune_sum:
            cents = round(math.atan2(self._tune_sum.imag, self._tune_sum.real) / (2 * math.pi) * 100.0, 1)
            if abs(cents - self.tuning_cents) >= 1.0:
                self.tuning_cents = cents
                self._map(cents)
