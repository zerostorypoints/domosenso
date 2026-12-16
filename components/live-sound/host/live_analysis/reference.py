"""The reference signal (SPEC-095): the player's music before the amplifier and the room, captured on
the screen host, as chroma per 2 s slot of the landscape.

Today a Roon zone plays into an ALSA loopback (snd-aloop); the analysis reads its capture side. A
loopback's two sides share one format, and whichever opens first sets it, so the capture opens
only while the playback side is RUNNING, with the playback's format, rate and channels read from
/proc/asound, and closes with it: Roon is never held to a rate the analysis chose. Any other device
(SPEC-095 part D: an audio interface on the amplifier's pre-out) is read all the time, at the
format given. `arecord` reads it, so the host needs no new Python package.
"""
import os
import re
import subprocess
import time
from pathlib import Path

import numpy as np

from .reference_chroma import SILENCE_DBFS, SLOT_S, PcmChroma

RING_S = 900.0
SILENT_AFTER_S = 10.0        # under -60 dBFS this long with the playback open: silent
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
    """`arecord` raw on a non-blocking pipe."""

    def __init__(self, device: str, params: dict) -> None:
        self.p = subprocess.Popen(
            ["arecord", "-q", "-D", device, "-t", "raw", "-f", params["format"], "-r", str(params["rate"]),
             "-c", str(params["channels"])], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        os.set_blocking(self.p.stdout.fileno(), False)

    def read(self, nbytes: int) -> bytes:
        try:
            return os.read(self.p.stdout.fileno(), nbytes) or b""
        except (BlockingIOError, OSError):
            return b""

    @property
    def ended(self) -> bool:
        return self.p.poll() is not None

    def close(self) -> None:
        self.p.terminate()
        try:
            self.p.wait(1.0)
        except subprocess.TimeoutExpired:
            self.p.kill()


class Reference:
    def __init__(self, device: "str | None", wall=time.time, proc_root: Path = Path("/proc/asound"),
                 spawn=_Arecord, capture: "dict | None" = None) -> None:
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
        if self.proc is not None and (want != self.params or getattr(self.proc, "ended", False)):
            self._close()
        if want is not None and self.proc is None:
            try:
                self.proc = self.spawn(self.device, want)
            except OSError:
                self.proc = None
            else:
                self.params = want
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

    def level_dbfs(self) -> "float | None":
        return self.chroma.level_dbfs() if self.chroma is not None and self.proc is not None else None

    # -- internals -----------------------------------------------------------------------------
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
        level = self.chroma.level_dbfs() if self.chroma is not None else None
        if level is not None and level < SILENCE_DBFS:
            self._quiet_since = now if self._quiet_since is None else self._quiet_since
        else:
            self._quiet_since = None
        # the playback is open: live (its columns follow within a slot), or silent after 10 s under -60 dBFS
        self.state = "silent" if self._quiet_since is not None and now - self._quiet_since >= SILENT_AFTER_S else "live"
