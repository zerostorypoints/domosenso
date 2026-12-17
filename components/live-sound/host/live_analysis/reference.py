"""The reference signal (SPEC-095): the player's music before the amplifier and the room, captured on
the screen host, as chroma per 2 s slot of the landscape.

Today a Roon zone plays into an ALSA loopback (snd-aloop); the analysis reads its capture side. A
loopback's two sides share one format, and whichever opens first sets it, so the capture opens
only while the playback side is RUNNING, with the playback's format, rate and channels read from
/proc/asound, and closes with it: Roon is never held to a rate the analysis chose. Any other device
(SPEC-095 part D: an audio interface on the amplifier's pre-out) is read all the time, at the
format given. `arecord` reads it, so the host needs no new Python package.
"""
import logging
import os
import re
import subprocess
import threading
import time
from pathlib import Path

import numpy as np

from .reference_chroma import SILENCE_DBFS, SLOT_S, PcmChroma

RING_S = 900.0
SILENT_AFTER_S = 10.0        # under -60 dBFS (or no data) this long with the playback open: silent
LEVEL_FRESH_S = 3.0          # a level older than this is no level
DIED_WITHIN_S = 2.0          # a capture that ends this soon after its start ...
RETRY_AFTER_S = 10.0         # ... is tried again only after this
GUARD_S = 0.002              # how often the guard reads the playback's state (a /proc read)
PIPE_BYTES = 1 << 20         # Linux F_SETPIPE_SZ: room for about 2.7 s at 96 kHz S32 stereo
F_SETPIPE_SZ = 1031
log = logging.getLogger("live_analysis.reference")
SLOT_READY_S = 1.6           # a slot is complete once its last frame (1.5 s long) has ended
READ_BYTES = 1 << 20
DEFAULT_CAPTURE = {"format": "S32_LE", "rate": 48000, "channels": 2}
_SAMPLE = {"S16_LE": ("<i2", 2 ** 15), "S32_LE": ("<i4", 2 ** 31), "S24_LE": ("<i4", 2 ** 23),
           "FLOAT_LE": ("<f4", 1.0)}


def parse_device(device: "str | None") -> "tuple[str, int, int] | None":
    """`hw:Loopback,1,0` or `hw:CARD=Loopback,DEV=1,SUBDEV=0` -> (card, device, subdevice)."""
    if not device:
        return None
    m = re.fullmatch(r"(?:plug)?hw:(?:CARD=)?([^,]+)(?:,(?:DEV=)?(\d+))?(?:,(?:SUBDEV=)?(\d+))?", device.strip())
    if not m:
        return None
    return m.group(1), int(m.group(2) or 0), int(m.group(3) or 0)


def card_index(proc_root: Path, card: str) -> "int | None":
    if card.isdigit():
        return int(card)
    try:
        for line in (proc_root / "cards").read_text().splitlines():
            m = re.match(r"\s*(\d+)\s+\[(\S+)\s*\]", line)
            if m and m.group(2) == card:
                return int(m.group(1))
    except OSError:
        pass
    return None


def playback_params(proc_root: Path, card: str, pcm: int, sub: int = 0) -> "dict | None":
    """The playback substream's format while it is RUNNING; None otherwise."""
    idx = card_index(proc_root, card)
    if idx is None:
        return None
    base = proc_root / f"card{idx}" / f"pcm{pcm}p" / f"sub{sub}"
    try:
        if "RUNNING" not in (base / "status").read_text().split("\n", 1)[0]:
            return None
        hw = dict(re.findall(r"^(\w+):\s*(\S+)", (base / "hw_params").read_text(), flags=re.M))
        return {"format": hw["format"], "rate": int(hw["rate"]), "channels": int(hw["channels"])}
    except (OSError, KeyError, ValueError):
        return None


class _Arecord:
    """`arecord` raw, its pipe drained by a thread: a pipe left full between the analysis' polls makes
    arecord block, its ALSA buffer overrun and audio go missing without a word."""

    def __init__(self, device: str, params: dict, cmd: "list[str] | None" = None) -> None:
        self.p = subprocess.Popen(
            cmd or ["arecord", "-q", "-D", device, "-t", "raw", "-f", params["format"], "-r", str(params["rate"]),
                    "-c", str(params["channels"])], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        try:
            import fcntl
            fcntl.fcntl(self.p.stdout.fileno(), F_SETPIPE_SZ, PIPE_BYTES)
        except (ImportError, OSError):
            pass                         # not Linux: the thread alone keeps the pipe empty
        self._buf = bytearray()
        self._lock = threading.Lock()
        threading.Thread(target=self._drain, name="reference-capture", daemon=True).start()

    def _drain(self) -> None:
        fd = self.p.stdout.fileno()
        while True:
            try:
                part = os.read(fd, 65536)
            except OSError:
                return
            if not part:
                return
            with self._lock:
                self._buf += part

    def read(self, nbytes: int) -> bytes:
        with self._lock:
            out = bytes(self._buf[:nbytes])
            del self._buf[:nbytes]
        return out

    @property
    def ended(self) -> bool:
        return self.p.poll() is not None

    def release(self) -> None:
        """At once: SIGKILL closes the PCM when the process dies, with no drain or wait (SPEC-095 C1)."""
        self.p.kill()

    def close(self) -> None:
        self.p.terminate()
        try:
            self.p.wait(1.0)
        except subprocess.TimeoutExpired:
            self.p.kill()


class Reference:
    def __init__(self, device: "str | None", wall=time.time, proc_root: Path = Path("/proc/asound"),
                 spawn=_Arecord, capture: "dict | None" = None, guard_s: "float | None" = GUARD_S) -> None:
        self.device = device or None
        self.wall = wall
        self.proc_root = Path(proc_root)
        self.spawn = spawn
        self.capture = capture or DEFAULT_CAPTURE
        parsed = parse_device(self.device)
        self.card = parsed[0] if parsed else None
        self.loopback = bool(parsed) and parsed[0] == "Loopback"
        # a loopback's capture device 1 mirrors playback device 0, and the reverse
        self.play_pcm = (1 - parsed[1]) if self.loopback else None
        self.sub = parsed[2] if parsed else 0
        self.proc = None
        self.params: "dict | None" = None
        self.chroma: "PcmChroma | None" = None
        self.columns: "dict[int, np.ndarray | None]" = {}
        self._rest = b""
        self._next_slot: "int | None" = None
        self._quiet_since: "float | None" = None
        self._opened_at: "float | None" = None
        self._data_at: "float | None" = None      # when bytes last arrived
        self._retry_at = float("-inf")
        self.guard_s = guard_s
        self.state = "off" if self.device is None else "idle"

    @property
    def rate(self) -> "int | None":
        return self.params["rate"] if self.params else None

    # -- control -------------------------------------------------------------------------------
    def poll(self, now: "float | None" = None) -> None:
        """About once a second: follow the playback, read what arrived, close finished slots."""
        if self.device is None:
            self.state = "off"
            return
        now = self.wall() if now is None else now
        want = (playback_params(self.proc_root, self.card, self.play_pcm, self.sub) if self.loopback
                else self.capture)
        if self.proc is not None and getattr(self.proc, "ended", False):
            if (not getattr(self.proc, "released", False) and self._opened_at is not None
                    and now - self._opened_at < DIED_WITHIN_S):
                log.warning("reference: the capture on %s ended at once; again in %.0f s", self.device, RETRY_AFTER_S)
                self._retry_at = now + RETRY_AFTER_S
            self._close()
        elif self.proc is not None and want != self.params:
            self._close()
        if want is not None and self.proc is None and now >= self._retry_at:
            try:
                self.proc = self.spawn(self.device, want)
            except OSError:
                self.proc = None
                self._retry_at = now + RETRY_AFTER_S
            else:
                self.params, self._opened_at, self._data_at = want, now, None
                if self.loopback and self.guard_s:
                    threading.Thread(target=self._guard, args=(self.proc,), name="reference-guard",
                                     daemon=True).start()
                if self.chroma is None or self.chroma.rate != want["rate"]:
                    self.chroma = PcmChroma(want["rate"])
                self._rest = b""
        if self.proc is not None:
            self._read(now)
        self._slots(now)
        self._prune(now)
        self._state(now)

    def track(self, start_wall: float) -> None:
        """A track began: its tuning is estimated again."""
        if self.chroma is not None:
            self.chroma.track_start()

    # -- output --------------------------------------------------------------------------------
    def music(self, slot: int) -> float:
        return 1.0 if self.columns.get(slot) is not None else 0.0

    def level_dbfs(self, now: "float | None" = None) -> "float | None":
        """The input's level over the last 3 s; None without a capture or without data that recent."""
        now = self.wall() if now is None else now
        if self.chroma is None or self.proc is None or self._data_at is None or now - self._data_at > LEVEL_FRESH_S:
            return None
        return self.chroma.level_dbfs()

    # -- internals -----------------------------------------------------------------------------
    def _guard(self, proc) -> None:
        """Close the capture the moment the playback leaves RUNNING. Roon tears a stream down and
        sets up the next one (another rate or bit depth) within milliseconds; a capture still open
        then holds the loopback to the old format, the setup fails and Roon drops the zone (seen
        2026-12-17). The analysis' own poll (4 per second) is far too slow for that."""
        idx = card_index(self.proc_root, self.card)
        status = self.proc_root / f"card{idx}" / f"pcm{self.play_pcm}p" / f"sub{self.sub}" / "status"
        while self.proc is proc and not getattr(proc, "closed", False) and not getattr(proc, "ended", False):
            try:
                running = "RUNNING" in status.read_text().split("\n", 1)[0]
            except OSError:
                running = False
            if not running:
                proc.released = True
                try:
                    getattr(proc, "release", proc.close)()
                except Exception:  # noqa: BLE001 - the poll closes it again
                    pass
                return
            time.sleep(self.guard_s)

    def _close(self) -> None:
        try:
            self.proc.close()
        except Exception:      # noqa: BLE001 - a dead process must not stop the analysis
            pass
        self.proc, self.params, self._rest = None, None, b""

    def _read(self, now: float) -> None:
        dtype, scale = _SAMPLE.get(self.params["format"], _SAMPLE["S32_LE"])
        ch = self.params["channels"]
        width = np.dtype(dtype).itemsize * ch
        data = self._rest
        while True:
            part = self.proc.read(READ_BYTES)
            if not part:
                break
            data += part
        if len(data) > len(self._rest):
            self._data_at = now
        usable = len(data) - len(data) % width
        self._rest = data[usable:]
        if not usable:
            return
        x = np.frombuffer(data[:usable], dtype=dtype).reshape(-1, ch).astype(float) / scale
        self.chroma.feed(x.mean(axis=1), now)

    def _slots(self, now: float) -> None:
        if self.chroma is None:
            return
        last = int((now - SLOT_READY_S) // SLOT_S) - 1
        if self._next_slot is None:
            self._next_slot = last
        for s in range(max(self._next_slot, last - 8), last + 1):
            c = self.chroma.take(s)
            if c is not None or self.proc is not None:
                self.columns[s] = c
        self._next_slot = last + 1

    def _prune(self, now: float) -> None:
        old = int((now - RING_S) // SLOT_S)
        for s in [s for s in self.columns if s < old]:
            del self.columns[s]

    def _state(self, now: float) -> None:
        if self.proc is None:
            self.state, self._quiet_since = "idle", None
            return
        level = self.level_dbfs(now)
        # no data is as silent as quiet data: arecord may be open and stalled
        if level is None or level < SILENCE_DBFS:
            self._quiet_since = now if self._quiet_since is None else self._quiet_since
        else:
            self._quiet_since = None
        # the playback is open: live (its columns follow within a slot), or silent after 10 s under -60 dBFS
        self.state = "silent" if self._quiet_since is not None and now - self._quiet_since >= SILENT_AFTER_S else "live"
