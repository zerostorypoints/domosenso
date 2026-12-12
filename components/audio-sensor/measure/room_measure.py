# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "websockets>=13", "sounddevice"]
# ///
"""Measure a room with its audio-sensor boards (SPEC-082 Amendment 1).

Plays a stimulus through a Home Assistant media player (the WAV is served from this machine),
records a USB reference microphone here, reads the boards' spectra over Home Assistant's websocket,
and compares them. Every subcommand prints one line per action and ends with `ok` or
`FAIL <reason>`.

    uv run room_measure.py play pink --player media_player.lounge --seconds 30
    uv run room_measure.py calibrate --player media_player.lounge --reference UMIK \
        --cal 7012345.txt --boards "Lounge · left" --anchor "Lounge · centre"

Calls to `media_player.play_media` and `media_stop` write to the home's Home Assistant, and
`--apply` sets the boards' SPL offsets: run them only with the home owner's go-ahead.
"""
from __future__ import annotations

import argparse
import asyncio
import io
import json
import math
import os
import re
import secrets
import socket
import sys
import threading
import time
import urllib.parse
import urllib.request
import wave
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np

FS = 48000

# ---- Third-octave bands, the firmware's definition (spectrum_bands.h) ----------------------------

NUM_BANDS = 31
BAND_ONE_KHZ = 17
BAND_CENTRES = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800,
                1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000]
HANN_POWER = 0.375
# Bands used for a broadband offset: 25 Hz to 16 kHz, where pink noise from a loudspeaker and both
# microphones are all trustworthy (inference; the reports show every band anyway).
BROADBAND = range(1, 30)
MIN_SNR_DB = 10.0


def band_edges() -> list[tuple[float, float]]:
    """Exact edges, as BandMap computes them: 1000 * 2^((n -/+ 0.5) / 3)."""
    out = []
    for i in range(NUM_BANDS):
        n = i - BAND_ONE_KHZ
        out.append((1000.0 * 2 ** ((n - 0.5) / 3), 1000.0 * 2 ** ((n + 0.5) / 3)))
    return out


def band_weights(nfft: int, fs: float) -> np.ndarray:
    """(NUM_BANDS, nfft/2 + 1) fractional bin weights, BandMap's rule: the share of each bin's
    width [k - 0.5, k + 0.5] * df that falls inside the band; bin 0 never counts."""
    df = fs / nfft
    k = np.arange(nfft // 2 + 1, dtype=float)
    lo_bin, hi_bin = (k - 0.5) * df, (k + 0.5) * df
    w = np.zeros((NUM_BANDS, k.size))
    for i, (lo, hi) in enumerate(band_edges()):
        w[i] = np.clip(np.minimum(hi_bin, hi) - np.maximum(lo_bin, lo), 0, None) / df
    w[:, 0] = 0
    return w


def band_mean_squares(x: np.ndarray, fs: float = FS, nfft: int = 65536,
                      bin_gain: np.ndarray | None = None) -> np.ndarray:
    """Each band's share of mean(x^2), Welch-averaged (Hann, 50 % overlap), the firmware's
    normalisation. `bin_gain` (power, per bin) corrects a microphone's response."""
    x = np.asarray(x, dtype=float)
    while nfft > len(x) and nfft > 1024:
        nfft //= 2
    if len(x) < nfft:
        x = np.pad(x, (0, nfft - len(x)))
    win = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(nfft) / nfft)
    hop = nfft // 2
    power = np.zeros(nfft // 2 + 1)
    frames = 0
    for start in range(0, len(x) - nfft + 1, hop):
        spec = np.fft.rfft(x[start:start + nfft] * win)
        power += spec.real ** 2 + spec.imag ** 2
        frames += 1
    power /= frames
    scale = np.full(power.size, 2.0)
    scale[0] = scale[-1] = 1.0
    power = power * scale / (nfft * nfft * HANN_POWER)
    if bin_gain is not None:
        power = power * bin_gain
    return band_weights(nfft, fs) @ power


def db(ms) -> np.ndarray:
    ms = np.asarray(ms, dtype=float)
    with np.errstate(divide="ignore"):
        return np.where(ms > 0, 10 * np.log10(np.maximum(ms, 1e-30)), -np.inf)


def energy_sum_db(levels_db) -> float:
    levels = np.asarray([v for v in levels_db if np.isfinite(v)])
    return float(10 * np.log10(np.sum(10 ** (levels / 10)))) if levels.size else float("nan")


# ---- Stimuli -------------------------------------------------------------------------------------

def _fade(x: np.ndarray, seconds: float, fs: int) -> np.ndarray:
    n = min(int(seconds * fs), len(x) // 2)
    if n > 0:
        ramp = 0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n)
        x[:n] *= ramp
        x[-n:] *= ramp[::-1]
    return x


def pink_noise(seconds: float, fs: int = FS, rms_dbfs: float = -20.0, seed: int = 1,
               fade: float = 2.0) -> np.ndarray:
    """Pink noise 20 Hz-20 kHz (equal power per third), RMS in the firmware's dBFS (full-scale
    square = 0 dB), faded in and out."""
    n = int(seconds * fs)
    rng = np.random.default_rng(seed)
    spec = rng.standard_normal(n // 2 + 1) + 1j * rng.standard_normal(n // 2 + 1)
    f = np.fft.rfftfreq(n, 1 / fs)
    shape = np.zeros_like(f)
    band = (f >= 20) & (f <= 20000)
    shape[band] = 1 / np.sqrt(f[band])
    x = np.fft.irfft(spec * shape, n)
    x *= 10 ** (rms_dbfs / 20) / np.sqrt(np.mean(x ** 2))
    return _fade(x, fade, fs)


def tone(freq: float, seconds: float, fs: int = FS, rms_dbfs: float = -20.0) -> np.ndarray:
    t = np.arange(int(seconds * fs)) / fs
    return _fade(np.sqrt(2) * 10 ** (rms_dbfs / 20) * np.sin(2 * np.pi * freq * t), 0.05, fs)


def log_sweep(seconds: float, f0: float = 20.0, f1: float = 20000.0, fs: int = FS,
              peak_dbfs: float = -6.0) -> np.ndarray:
    """Exponential sweep (Farina), for the capture firmware's sweep runs."""
    t = np.arange(int(seconds * fs)) / fs
    r = math.log(f1 / f0)
    x = np.sin(2 * np.pi * f0 * seconds / r * (np.exp(t * r / seconds) - 1))
    return _fade(10 ** (peak_dbfs / 20) * x, 0.01, fs)


def stimulus(kind: str, seconds: float, freq: float | None = None, fs: int = FS) -> np.ndarray:
    if kind == "pink":
        return pink_noise(seconds, fs)
    if kind == "silence":
        return np.zeros(int(seconds * fs))
    if kind == "tone":
        return tone(freq or 1000.0, seconds, fs)
    if kind == "sweep":
        return log_sweep(seconds, fs=fs)
    raise ValueError(f"unknown stimulus: {kind}")


def wav_bytes(x: np.ndarray, fs: int = FS, channels: int = 2) -> bytes:
    """16-bit PCM, the same signal on every channel (renderers take stereo most reliably)."""
    pcm = np.clip(np.round(x * 32767), -32768, 32767).astype("<i2")
    if channels > 1:
        pcm = np.repeat(pcm[:, None], channels, axis=1).reshape(-1)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(fs)
        w.writeframes(pcm.tobytes())
    return buf.getvalue()


# ---- Serving the stimulus ------------------------------------------------------------------------

class StimulusServer:
    """Serves one WAV at an unguessable path, with Range requests (renderers fetch in pieces)."""

    def __init__(self, body: bytes, host: str = "0.0.0.0", port: int = 0, advertise: str | None = None):
        self.path = f"/{secrets.token_hex(16)}.wav"
        self.bodies = {self.path: body}
        self.requests: list[str] = []
        server = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):  # quiet: the tool prints its own lines
                pass

            def _send(self, head_only: bool):
                server.requests.append(f"{self.command} {self.headers.get('Range', '-')}")
                body = server.bodies.get(self.path)
                if body is None:
                    self.send_error(404)
                    return
                size = len(body)
                start, end = 0, size - 1
                rng = self.headers.get("Range")
                m = re.fullmatch(r"bytes=(\d*)-(\d*)", rng.strip()) if rng else None
                if m and (m.group(1) or m.group(2)):
                    if m.group(1):
                        start = int(m.group(1))
                        end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
                    else:
                        start = max(0, size - int(m.group(2)))
                    if start > end or start >= size:
                        self.send_response(416)
                        self.send_header("Content-Range", f"bytes */{size}")
                        self.end_headers()
                        return
                    self.send_response(206)
                    self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                else:
                    self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Length", str(end - start + 1))
                self.end_headers()
                if not head_only:
                    try:
                        self.wfile.write(body[start:end + 1])
                    except (BrokenPipeError, ConnectionResetError):
                        pass

            def do_GET(self):
                self._send(False)

            def do_HEAD(self):
                self._send(True)

        self.httpd = ThreadingHTTPServer((host, port), Handler)
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]
        self.advertise = advertise or "127.0.0.1"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    @property
    def body(self) -> bytes:
        return self.bodies[self.path]

    @property
    def url(self) -> str:
        return self._url(self.path)

    def _url(self, path: str) -> str:
        return f"http://{self.advertise}:{self.port}{path}"

    def add(self, body: bytes) -> str:
        """Serves another WAV at its own unguessable path; returns its URL."""
        path = f"/{secrets.token_hex(16)}.wav"
        self.bodies[path] = body
        return self._url(path)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.httpd.shutdown()
        self.httpd.server_close()


def lan_address(towards_host: str) -> str:
    """This machine's address on the route to Home Assistant: the one the player can reach."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect((towards_host, 9))
        return s.getsockname()[0]


# ---- Reference microphone ------------------------------------------------------------------------

@dataclass
class CalFile:
    sens_factor: float | None
    freqs: np.ndarray
    gains_db: np.ndarray

    def bin_power_gain(self, nfft: int, fs: float = FS) -> np.ndarray:
        """Per-bin power factor that removes the microphone's response (measured minus curve)."""
        f = np.fft.rfftfreq(nfft, 1 / fs)
        lf = np.log10(np.maximum(f, 1e-3))
        curve = np.interp(lf, np.log10(self.freqs), self.gains_db)
        return 10 ** (-curve / 10)


def parse_cal_file(text: str) -> CalFile:
    """A miniDSP-style calibration file: an optional quoted header with `Sens Factor =<x>dB`, then
    `frequency dB [phase]` lines. The Sens Factor is kept for the report only: no primary source
    found ties it to an absolute level (SPEC-082 Amendment 1)."""
    sens = None
    m = re.search(r"Sens\s*Factor\s*=\s*([-+]?\d+(?:\.\d+)?)", text, re.I)
    if m:
        sens = float(m.group(1))
    freqs, gains = [], []
    for line in text.splitlines():
        parts = re.split(r"[\s,;]+", line.strip())
        if len(parts) >= 2:
            try:
                f, g = float(parts[0]), float(parts[1])
            except ValueError:
                continue
            if f > 0:
                freqs.append(f)
                gains.append(g)
    if len(freqs) < 2:
        raise ValueError("no frequency lines in the calibration file")
    order = np.argsort(freqs)
    return CalFile(sens, np.asarray(freqs)[order], np.asarray(gains)[order])


class ReferenceRecorder:
    """Records the USB measurement microphone (CoreAudio through sounddevice) into memory and
    keeps a running level for the safety stop."""

    def __init__(self, device: str, fs: int = FS):
        import sounddevice as sd  # imported here: tests and `play` need no audio device

        matches = [i for i, d in enumerate(sd.query_devices())
                   if device.lower() in d["name"].lower() and d["max_input_channels"] > 0]
        if not matches:
            raise RuntimeError(f"no input device matching {device!r}")
        self.sd = sd
        self.device = matches[0]
        self.name = sd.query_devices(self.device)["name"]
        self.fs = fs
        self.chunks: list[np.ndarray] = []
        self.level_dbfs = -math.inf
        self.peak_dbfs = -math.inf
        self.start_time = 0.0
        self.stream = None

    def _callback(self, indata, frames, time_info, status):
        x = indata[:, 0].astype(float).copy()
        self.chunks.append(x)
        ms = float(np.mean(x ** 2))
        self.level_dbfs = 10 * math.log10(ms) if ms > 0 else -math.inf
        peak = float(np.max(np.abs(x))) if x.size else 0.0
        self.peak_dbfs = max(self.peak_dbfs, 20 * math.log10(peak) if peak > 0 else -math.inf)

    def __enter__(self):
        self.stream = self.sd.InputStream(device=self.device, channels=1, samplerate=self.fs,
                                          dtype="float32", blocksize=4800, callback=self._callback)
        self.start_time = time.time()
        self.stream.start()
        return self

    def __exit__(self, *exc):
        self.stream.stop()
        self.stream.close()

    def audio(self) -> np.ndarray:
        return np.concatenate(self.chunks) if self.chunks else np.zeros(0)


# ---- Home Assistant ------------------------------------------------------------------------------

class HomeAssistant:
    def __init__(self, url: str, token: str):
        self.url = url.rstrip("/")
        self.token = token
        self.calls: list[tuple[str, str, dict]] = []

    def _request(self, method: str, path: str, body: dict | None = None):
        req = urllib.request.Request(self.url + path, method=method,
                                     data=json.dumps(body).encode() if body is not None else None,
                                     headers={"Authorization": f"Bearer {self.token}",
                                              "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read() or b"null")

    def states(self) -> list[dict]:
        return self._request("GET", "/api/states")

    def call(self, domain: str, service: str, data: dict):
        self.calls.append((domain, service, data))
        return self._request("POST", f"/api/services/{domain}/{service}", data)

    def ws_url(self) -> str:
        p = urllib.parse.urlparse(self.url)
        return urllib.parse.urlunparse(("wss" if p.scheme == "https" else "ws", p.netloc,
                                        "/api/websocket", "", "", ""))


class SpectrumListener:
    """Collects (receive time, entity, values) for the given spectrum entities over the websocket.
    Receive time, not Home Assistant's: the two clocks are not compared (the analysis window has
    seconds of margin)."""

    def __init__(self, ha: HomeAssistant, entities: list[str]):
        self.ha = ha
        self.entities = set(entities)
        self.frames: list[tuple[float, str, list[float]]] = []
        self.latest: dict[str, list[float]] = {}
        self._stop = threading.Event()
        self._ready = threading.Event()
        self.error: str | None = None
        self.thread = threading.Thread(target=lambda: asyncio.run(self._run()), daemon=True)

    async def _run(self):
        import websockets

        try:
            async with websockets.connect(self.ha.ws_url(), max_size=None) as ws:
                await ws.recv()
                await ws.send(json.dumps({"type": "auth", "access_token": self.ha.token}))
                if json.loads(await ws.recv()).get("type") != "auth_ok":
                    raise RuntimeError("websocket auth refused")
                await ws.send(json.dumps({"id": 1, "type": "subscribe_events",
                                          "event_type": "state_changed"}))
                self._ready.set()
                while not self._stop.is_set():
                    try:
                        raw = await asyncio.wait_for(ws.recv(), 0.5)
                    except asyncio.TimeoutError:
                        continue
                    msg = json.loads(raw)
                    data = (msg.get("event") or {}).get("data") or {}
                    ent = data.get("entity_id")
                    if ent in self.entities and data.get("new_state"):
                        vals = parse_spectrum(data["new_state"].get("state"))
                        if vals:
                            self.frames.append((time.time(), ent, vals))
                            self.latest[ent] = vals
        except Exception as exc:  # reported by the caller; the listener never raises into it
            self.error = str(exc)
            self._ready.set()

    def __enter__(self):
        self.thread.start()
        self._ready.wait(15)
        if self.error:
            raise RuntimeError(f"websocket: {self.error}")
        return self

    def __exit__(self, *exc):
        self._stop.set()
        self.thread.join(5)


def parse_spectrum(state) -> list[float] | None:
    if state in (None, "", "unknown", "unavailable"):
        return None
    try:
        vals = [float(v) for v in str(state).strip("()[] ").split(",")]
    except ValueError:
        return None
    return vals if len(vals) == NUM_BANDS else None


@dataclass
class Board:
    label: str
    offset_sensor: str
    spectrum: str
    offset: float | None
    calibrated: bool = False

    @property
    def helper(self) -> str:
        return "input_number." + self.offset_sensor.removeprefix("sensor.")


def discover_boards(states: list[dict]) -> list[Board]:
    """Every board's `sensor.<id_prefix>_spl_offset` (component audio-sensor, with the `spectrum`
    attribute of SPEC-080 Amendment 1); the music alias has no spectrum attribute and drops out."""
    out = []
    for s in states:
        a = s.get("attributes") or {}
        if (a.get("component") == "audio-sensor" and s["entity_id"].endswith("_spl_offset")
                and a.get("spectrum")):
            try:
                offset = float(s["state"])
            except (TypeError, ValueError):
                offset = None
            calibrated = str(a.get("calibrated", "")).lower() in ("true", "on")
            out.append(Board(a.get("label") or s["entity_id"], s["entity_id"], a["spectrum"], offset,
                             calibrated))
    return out


def select_boards(boards: list[Board], wanted: list[str] | None) -> list[Board]:
    if not wanted:
        return boards
    picked = []
    for w in wanted:
        hits = [b for b in boards if w == b.label or w == b.spectrum or w == b.offset_sensor]
        hits = hits or [b for b in boards if w.lower() in b.label.lower()]
        if len(hits) != 1:
            raise ValueError(f"board {w!r} matches {len(hits)} boards")
        picked.append(hits[0])
    return picked


# ---- Analysis ------------------------------------------------------------------------------------

def plateau(levels_db: np.ndarray, hop_s: float, floor_db: float, trim_s: float = 3.0,
            rise_db: float = 15.0) -> tuple[float, float] | None:
    """The span (seconds from the recording's start) where the reference is at least `rise_db`
    over the silence floor, shortened by `trim_s` at each end (the stimulus's fades)."""
    loud = np.flatnonzero(levels_db > floor_db + rise_db)
    if loud.size == 0:
        return None
    start, end = loud[0] * hop_s + trim_s, (loud[-1] + 1) * hop_s - trim_s
    return (start, end) if end - start >= 2.0 else None


def short_levels(x: np.ndarray, fs: int = FS, hop_s: float = 0.1) -> np.ndarray:
    n = int(fs * hop_s)
    m = len(x) // n
    if m == 0:
        return np.zeros(0)
    return db(np.mean(x[:m * n].reshape(m, n) ** 2, axis=1))


def mean_spectrum(frames: list[tuple[float, str, list[float]]], entity: str, t0: float,
                  t1: float) -> tuple[np.ndarray, int]:
    """Energy mean per band of the entity's frames in [t0, t1] (dBFS), and how many."""
    sel = [np.asarray(v) for t, e, v in frames if e == entity and t0 <= t <= t1]
    if not sel:
        return np.full(NUM_BANDS, np.nan), 0
    return db(np.mean(10 ** (np.vstack(sel) / 10), axis=0)), len(sel)


GOOD_MARGIN_DB = 25.0   # broadband noise over the room's floor that leaves every band room to pass
LOW_MARGIN_DB = 15.0
CLIP_WARN_DBFS = -6.0


def volume_advice(ref_margin: float, board_margins: dict[str, float | None], peak_dbfs: float,
                  spl: float | None = None, max_spl: float = 90.0) -> str:
    """One line telling whoever holds the volume knob what to do, from how far the noise stands
    over the silence at the reference and at each board (dB, broadband)."""
    live = {k: v for k, v in board_margins.items() if v is not None}
    parts = [f"reference {ref_margin:+.0f} dB"]
    if live:
        worst = min(live, key=live.get)
        parts.append(f"weakest board {worst} {live[worst]:+.0f} dB")
    dead = sorted(k for k, v in board_margins.items() if v is None)
    if dead:
        parts.append("no data from " + ", ".join(dead))
    if spl is not None:
        parts.append(f"{spl:.0f} dB SPL")
    detail = ", ".join(parts)
    if peak_dbfs > CLIP_WARN_DBFS or (spl is not None and spl > max_spl - 3):
        return f"TOO LOUD: turn the volume down ({detail})"
    margin = min([ref_margin, *live.values()])
    if margin < 3:
        return f"no noise heard yet: is the player playing? ({detail})"
    if margin < LOW_MARGIN_DB:
        return f"LOUDER: raise the volume ({detail}; want +{GOOD_MARGIN_DB:g})"
    if margin < GOOD_MARGIN_DB:
        return f"a bit louder if it is comfortable ({detail}; want +{GOOD_MARGIN_DB:g})"
    return f"GOOD: hold this volume ({detail})"


@dataclass
class BoardResult:
    label: str
    frames: int
    board_db: list[float]
    board_floor_db: list[float]
    reference_db: list[float]
    band_diff_db: list[float | None]
    snr_ok: list[bool]
    broadband_offset_db: float | None = None
    band_offsets_db: list[float | None] = field(default_factory=list)


def compare(label: str, frames: int, board_db: np.ndarray, board_floor_db: np.ndarray,
            ref_db: np.ndarray, ref_floor_db: np.ndarray, k_ref: float) -> BoardResult:
    """Offsets of one board against the reference. `k_ref` puts the reference on the SPL scale
    (SPL = reference dB + k_ref); with k_ref = 0 the offsets are relative only.

    spl_offset is the broadband one (energy over the bands with enough signal on both); a band's
    own correction is what is left: SPL_i = board_i + spl_offset + band_offset_i."""
    ok = ((board_db - board_floor_db) >= MIN_SNR_DB) & ((ref_db - ref_floor_db) >= MIN_SNR_DB)
    ok &= np.isfinite(board_db) & np.isfinite(ref_db)
    diff = (ref_db + k_ref) - board_db
    use = [i for i in BROADBAND if ok[i]]
    res = BoardResult(label, frames, _r(board_db), _r(board_floor_db), _r(ref_db + k_ref),
                      [round(float(d), 2) if ok[i] else None for i, d in enumerate(diff)], ok.tolist())
    if use:
        bb = energy_sum_db((ref_db + k_ref)[use]) - energy_sum_db(board_db[use])
        res.broadband_offset_db = round(bb, 2)
        res.band_offsets_db = [round(float(diff[i] - bb), 2) if ok[i] else None
                               for i in range(NUM_BANDS)]
    return res


def _r(a) -> list[float]:
    return [round(float(v), 2) if np.isfinite(v) else None for v in a]


# ---- The runs ------------------------------------------------------------------------------------

def out(line: str):
    print(line, flush=True)


@dataclass
class Session:
    """What a run needs from the outside world; tests pass fakes."""
    ha: HomeAssistant
    player: str
    advertise: str
    make_recorder: object = None   # callable(device) -> ReferenceRecorder-like context manager
    make_listener: object = None   # callable(entities) -> SpectrumListener-like context manager
    sleep: object = time.sleep


# media_player feature bits (homeassistant.components.media_player.MediaPlayerEntityFeature)
FEATURE_PAUSE = 1
FEATURE_STOP = 4096


def player_features(session: Session) -> int | None:
    for st in session.ha.states():
        if st.get("entity_id") == session.player:
            return st.get("attributes", {}).get("supported_features")
    return None


def stop_player(session: Session, server: StimulusServer) -> str:
    """Ends the stimulus with what the player offers: stop, else pause, else a short silent clip
    played over it (a UPnP renderer in Home Assistant may offer neither stop nor pause). Returns
    how it stopped."""
    features = player_features(session)
    target = {"entity_id": session.player}
    if features is None or features & FEATURE_STOP:
        try:
            session.ha.call("media_player", "media_stop", target)
            return "stop"
        except Exception as e:  # noqa: BLE001 - the silent clip still ends the noise
            out(f"warn media_stop failed: {e}")
    elif features & FEATURE_PAUSE:
        session.ha.call("media_player", "media_pause", target)
        return "pause"
    url = server.add(wav_bytes(stimulus("silence", 2.0)))
    session.ha.call("media_player", "play_media", {
        "entity_id": session.player, "media_content_id": url, "media_content_type": "music"})
    session.sleep(3.0)  # keep serving until the renderer has fetched the silence
    return "silence"


def play(session: Session, body: bytes, seconds: float, guard=None) -> list[str]:
    """Serves the WAV, starts it on the player, waits `seconds` (or until `guard()` returns a
    reason), stops the player. Returns the server's request log."""
    with StimulusServer(body, advertise=session.advertise) as server:
        out(f"serve {server.url}")
        session.ha.call("media_player", "play_media", {
            "entity_id": session.player, "media_content_id": server.url,
            "media_content_type": "music"})
        out(f"play {session.player}")
        reason = None
        failed = True
        try:
            deadline = time.time() + seconds
            while time.time() < deadline:
                reason = guard() if guard else None
                if reason:
                    break
                session.sleep(0.2)
            failed = False
        finally:
            fetched = sum(1 for r in server.requests if r.startswith("GET"))
            try:
                how = stop_player(session, server)
                out(f"stop {session.player} ({how}; {fetched} fetches of the stimulus)")
            except Exception as e:  # noqa: BLE001
                out(f"warn could not stop {session.player}: {e}: stop it by hand")
                if not failed:
                    raise
        if reason:
            raise RuntimeError(reason)
        return server.requests


def calibrate(session: Session, args) -> dict:
    states = session.ha.states()
    boards = select_boards(discover_boards(states), args.boards)
    if not boards:
        raise RuntimeError("no audio-sensor boards found (sensor.*_spl_offset with a spectrum attribute)")
    for b in boards:
        out(f"board {b.label} spectrum {b.spectrum} offset {b.offset}")
    cal = parse_cal_file(Path(args.cal).read_text(errors="replace")) if args.cal else None
    if cal:
        out(f"calfile {args.cal} points {len(cal.freqs)} sens_factor {cal.sens_factor} (not used)")

    anchor = None
    if args.anchor:
        anchor = select_boards(discover_boards(states), [args.anchor])[0]
        if anchor.offset is None:
            raise RuntimeError(f"anchor {anchor.label} has no offset")
        # An estimated offset (the calibrated flag off) would pass its error on to every board.
        if not anchor.calibrated:
            raise RuntimeError(f"anchor {anchor.label} is not calibrated: its offset is an estimate")
        if anchor not in boards:
            boards.append(anchor)

    adjust = getattr(args, "adjust", 0.0)
    # The measured part starts `latency` after the adjust phase (the player's start delay is not
    # known), so the noise carries that margin too and outlasts the measured part.
    noise_s = adjust + args.latency + args.seconds + 4 if adjust > 0 else args.seconds + 4
    body = wav_bytes(pink_noise(noise_s, rms_dbfs=args.level))
    with session.make_recorder(args.reference) as rec, \
            session.make_listener([b.spectrum for b in boards]) as listener:
        out(f"reference {getattr(rec, 'name', args.reference)}")
        out(f"silence {args.silence:g} s: keep the room quiet")
        session.sleep(args.silence)
        quiet_end = time.time()
        k_guard = args.reference_spl_offset
        ref_floor = float(np.median(short_levels(rec.audio())[5:])) if rec.audio().size else -120.0
        board_floor = {}
        for b in boards:
            fdb, n = mean_spectrum(list(listener.frames), b.spectrum, 0, quiet_end)
            board_floor[b.label] = energy_sum_db(fdb[list(BROADBAND)]) if n else None
        if adjust > 0:
            out(f"adjust {adjust:g} s: set the volume by the lines below, then leave it")
        state = {"start": None, "last": 0.0, "measure": None, "measure_level": None}

        def guard():
            now = time.time()
            if state["start"] is None:
                state["start"] = now
            if rec.peak_dbfs > -1.0:
                return "reference clipping: turn the player down"
            spl = rec.level_dbfs + k_guard if k_guard is not None else None
            if spl is not None and spl > args.max_spl:
                return f"over {args.max_spl:g} dB SPL at the reference: stopped"
            elapsed = now - state["start"]
            if state["measure"] is None and elapsed >= adjust + args.latency:
                state["measure"] = now
                state["measure_level"] = rec.level_dbfs
                out(f"measure {args.seconds:g} s: hold the volume, keep the room quiet")
            if now - state["last"] < 2.0:
                return None
            state["last"] = now
            margins = {}
            recent = [f for f in list(listener.frames) if f[0] >= now - 1.5]
            for b in boards:
                fdb, n = mean_spectrum(recent, b.spectrum, now - 1.5, now)
                floor_b = board_floor[b.label]
                margins[b.label] = (energy_sum_db(fdb[list(BROADBAND)]) - floor_b
                                    if n and floor_b is not None else None)
            if state["measure"] is None:
                out("adjust " + volume_advice(rec.level_dbfs - ref_floor, margins,
                                              rec.peak_dbfs, spl, args.max_spl))
            else:
                left = args.seconds - (now - state["measure"])
                if left <= 0:
                    if not state.get("done"):
                        state["done"] = True
                        out("measured: the volume may change now; the noise ends by itself")
                    return None
                drift = rec.level_dbfs - state["measure_level"]
                note = "" if abs(drift) < 3 else f": the level moved {drift:+.0f} dB, do not touch the volume"
                out(f"measuring {max(0, left):.0f} s left{note}")
            return None

        play(session, body, noise_s + args.latency, guard)
        session.sleep(1.0)
        audio = rec.audio()
        rec_start = rec.start_time
        frames = list(listener.frames)

    # Windows on this machine's clock: silence = the first part, pink = the reference's plateau.
    levels = short_levels(audio)
    n_quiet = max(1, int((quiet_end - rec_start - 0.5) / 0.1))
    floor = float(np.median(levels[:n_quiet])) if levels.size else -math.inf
    span = plateau(levels, 0.1, floor)
    if span is None:
        raise RuntimeError("the reference heard no pink noise: is the player on and loud enough?")
    t0, t1 = rec_start + span[0], rec_start + span[1]
    if state["measure"] is not None and adjust > 0:
        t0 = max(t0, state["measure"] + 1.0)   # the volume was still moving before
        if t1 - t0 < 3:
            raise RuntimeError("the noise ended before the measuring window: raise --seconds")
        span = (t0 - rec_start, t1 - rec_start)
    out(f"window {span[1] - span[0]:.1f} s, reference floor {floor:.1f} dBFS")

    nfft = 65536
    gain = cal.bin_power_gain(nfft) if cal else None
    seg = audio[int(span[0] * FS):int(span[1] * FS)]
    quiet = audio[int(0.5 * FS):int((quiet_end - rec_start) * FS)]
    ref_db = db(band_mean_squares(seg, nfft=nfft, bin_gain=gain))
    ref_floor_db = db(band_mean_squares(quiet, nfft=nfft, bin_gain=gain))

    # Printed so a reading of a calibrated meter (REW's SPL meter on the same microphone, Z, slow)
    # taken during the noise gives the reference offset afterwards: meter dB SPL minus this.
    ref_level = energy_sum_db(ref_db[list(BROADBAND)])
    out(f"reference level {ref_level:.1f} dBFS (25 Hz-16 kHz)")
    k_ref, k_source = 0.0, "relative"
    if args.reference_spl_offset is not None:
        k_ref, k_source = args.reference_spl_offset, "given"
    results = {}
    for b in boards:
        bdb, n = mean_spectrum(frames, b.spectrum, t0, t1)
        fdb, _ = mean_spectrum(frames, b.spectrum, rec_start, quiet_end)
        results[b.label] = (b, bdb, fdb, n)
    if anchor is not None and k_source == "relative":
        b, bdb, fdb, n = results[anchor.label]
        rel = compare(b.label, n, bdb, fdb, ref_db, ref_floor_db, 0.0)
        if rel.broadband_offset_db is None:
            raise RuntimeError(f"anchor {b.label}: no band with enough signal")
        k_ref, k_source = anchor.offset - rel.broadband_offset_db, f"anchor {anchor.label}"
        out(f"anchor {anchor.label} offset {anchor.offset:g} -> reference offset {k_ref:.2f} dB")

    report = {"date": time.strftime("%Y-%m-%dT%H:%M:%S"), "stimulus": "pink",
              "seconds": round(span[1] - span[0], 1), "reference": args.reference,
              "reference_level_dbfs": round(ref_level, 2), "reference_offset_db": round(k_ref, 2), "reference_offset_source": k_source,
              "band_centres_hz": BAND_CENTRES, "boards": []}
    for label, (b, bdb, fdb, n) in results.items():
        res = compare(label, n, bdb, fdb, ref_db, ref_floor_db, k_ref)
        entry = {"label": label, "spectrum": b.spectrum, "helper": b.helper,
                 "current_offset_db": b.offset, **res.__dict__}
        report["boards"].append(entry)
        if n == 0:
            out(f"board {label} FAIL no spectrum during the noise")
        elif res.broadband_offset_db is None:
            out(f"board {label} FAIL no band {MIN_SNR_DB:g} dB over its floor")
        else:
            kind = "spl_offset" if k_source != "relative" else "relative_offset"
            out(f"board {label} {kind} {res.broadband_offset_db:.1f} dB (now {b.offset}) "
                f"bands {sum(res.snr_ok)} frames {n}")
    return report


def band_offsets_csv(offsets: list) -> str:
    """31 corrections as the helper's CSV: one decimal, none as 0 (at most 186 characters)."""
    vals = [0.0 if v is None else round(float(v), 1) + 0.0 for v in offsets]
    if len(vals) != NUM_BANDS:
        raise ValueError(f"{len(vals)} band offsets, not {NUM_BANDS}")
    return ",".join(f"{v:.1f}" for v in vals)


def apply_offsets(ha: HomeAssistant, report: dict):
    """What `script.audio_sensor_apply_calibration` does for one board: the offset, the
    calibrated flag, a note."""
    if report["reference_offset_source"] == "relative":
        raise RuntimeError("relative offsets only: give --reference-spl-offset or --anchor to --apply")
    note = (f"pink noise vs {report['reference']} ({report['reference_offset_source']}), "
            f"{report['date'][:10]}")[:255]
    known = {st.get("entity_id") for st in ha.states()}
    for entry in report["boards"]:
        if entry["broadband_offset_db"] is None:
            continue
        prefix = entry["helper"].removeprefix("input_number.").removesuffix("_spl_offset")
        # SPEC-082 1b: the bands' own corrections, written before the offset so the two never
        # disagree for long; a band without enough signal gets none (0).
        bands_helper = f"input_text.{prefix}_band_offsets"
        if bands_helper in known:
            ha.call("input_text", "set_value", {"entity_id": bands_helper,
                                                "value": band_offsets_csv(entry["band_offsets_db"])})
            out(f"set {bands_helper}")
        else:
            out(f"skip {bands_helper}: not in Home Assistant (render audio-sensor first)")
        ha.call("input_number", "set_value",
                {"entity_id": entry["helper"], "value": entry["broadband_offset_db"]})
        ha.call("input_boolean", "turn_on", {"entity_id": f"input_boolean.{prefix}_spl_calibrated"})
        ha.call("input_text", "set_value", {"entity_id": f"input_text.{prefix}_spl_note", "value": note})
        out(f"set {entry['helper']} {entry['broadband_offset_db']}")


def make_absolute(report: dict, meter_spl: float) -> dict:
    """A relative result on the SPL scale, from a calibrated meter's reading on the reference
    microphone during the noise (REW's SPL meter, Z weighting, slow): reference offset = meter dB
    SPL minus the reference level the run printed."""
    if report["reference_offset_source"] != "relative":
        raise RuntimeError(f"already absolute ({report['reference_offset_source']})")
    k = meter_spl - report["reference_level_dbfs"]
    absolute = json.loads(json.dumps(report))
    absolute["reference_offset_db"] = round(k, 2)
    absolute["reference_offset_source"] = f"meter {meter_spl:g} dB SPL"
    absolute["meter_spl_db"] = meter_spl
    for entry in absolute["boards"]:
        if entry["broadband_offset_db"] is not None:
            entry["broadband_offset_db"] = round(entry["broadband_offset_db"] + k, 2)
        entry["band_diff_db"] = [None if d is None else round(d + k, 2) for d in entry["band_diff_db"]]
    return absolute


# ---- Command line --------------------------------------------------------------------------------

def _session_ha(args) -> HomeAssistant:
    return HomeAssistant(args.ha_url, Path(os.path.expanduser(args.token_file)).read_text().strip())


def _session(args) -> Session:
    ha = _session_ha(args)
    host = urllib.parse.urlparse(args.ha_url).hostname
    return Session(ha, args.player, args.advertise or lan_address(socket.gethostbyname(host)),
                   make_recorder=ReferenceRecorder, make_listener=lambda e: SpectrumListener(ha, e))


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--ha-url", default=os.environ.get("HA_URL", "http://homeassistant.local:8123"))
    p.add_argument("--token-file", default=os.environ.get("HA_TOKEN_FILE", "~/.ha-token"))
    p.add_argument("--advertise", help="the address the player fetches the WAV from (default: this machine's LAN address)")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("stimulus", help="write a stimulus WAV")
    s.add_argument("kind", choices=["pink", "silence", "tone", "sweep"])
    s.add_argument("--seconds", type=float, default=30)
    s.add_argument("--freq", type=float)
    s.add_argument("--out", required=True)

    s = sub.add_parser("play", help="play a stimulus on a Home Assistant media player")
    s.add_argument("kind", choices=["pink", "silence", "tone", "sweep"])
    s.add_argument("--player", required=True)
    s.add_argument("--seconds", type=float, default=30)
    s.add_argument("--freq", type=float)

    s = sub.add_parser("calibrate", help="pink noise: each board against the reference microphone")
    s.add_argument("--player", required=True)
    s.add_argument("--reference", required=True, help="part of the input device's name, e.g. UMIK")
    s.add_argument("--cal", help="the reference microphone's calibration file")
    s.add_argument("--boards", nargs="*", help="labels (or parts of them) of the boards beside the reference; default all")
    s.add_argument("--anchor", help="a board whose current SPL offset is already right: puts the reference on its scale")
    s.add_argument("--reference-spl-offset", type=float, help="dB SPL = reference dBFS + this (from a calibrator)")
    s.add_argument("--seconds", type=float, default=60)
    s.add_argument("--silence", type=float, default=10)
    s.add_argument("--adjust", type=float, default=30,
                   help="seconds of noise first, with volume advice, before the measured part")
    s.add_argument("--latency", type=float, default=8, help="extra seconds for the player's start delay")
    s.add_argument("--level", type=float, default=-20, help="pink noise RMS in dBFS")
    s.add_argument("--max-spl", type=float, default=90)
    s.add_argument("--out", default="calibration.json")
    s.add_argument("--apply", action="store_true", help="write the SPL offsets to Home Assistant")

    s = sub.add_parser("apply", help="a saved relative result on the SPL scale, from a meter reading")
    s.add_argument("report", help="calibration.json of a relative run")
    s.add_argument("--meter-spl", type=float, required=True,
                   help="dB SPL a calibrated meter read on the reference microphone during the noise")
    s.add_argument("--out", default="calibration-absolute.json")
    s.add_argument("--write", action="store_true", help="write the offsets to Home Assistant")
    args = p.parse_args(argv)

    try:
        if args.cmd == "stimulus":
            Path(args.out).write_bytes(wav_bytes(stimulus(args.kind, args.seconds, args.freq)))
            out(f"write {args.out}")
        elif args.cmd == "play":
            session = _session(args)
            play(session, wav_bytes(stimulus(args.kind, args.seconds, args.freq)), args.seconds + 2)
        elif args.cmd == "calibrate":
            session = _session(args)
            report = calibrate(session, args)
            Path(args.out).write_text(json.dumps(report, indent=1, ensure_ascii=False))
            out(f"write {args.out}")
            if args.apply:
                apply_offsets(session.ha, report)
        elif args.cmd == "apply":
            report = make_absolute(json.loads(Path(args.report).read_text()), args.meter_spl)
            Path(args.out).write_text(json.dumps(report, indent=1, ensure_ascii=False))
            out(f"reference offset {report['reference_offset_db']:.2f} dB ({report['reference_offset_source']})")
            for entry in report["boards"]:
                if entry["broadband_offset_db"] is not None:
                    out(f"plan {entry['helper']} {entry['current_offset_db']} -> {entry['broadband_offset_db']:.1f}")
            out(f"write {args.out}")
            if args.write:
                apply_offsets(_session_ha(args), report)
        out("ok")
        return 0
    except Exception as exc:  # one FAIL line, the reason, nothing else
        out(f"FAIL {exc}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
