"""The relay's /live message, decoded (SPEC-084 §4): prefix, frame header, the parts the analyses read."""
import struct
from dataclasses import dataclass

PREFIX = 19
HEADER = 19
INT32_MIN = -(2 ** 31)
SOURCE = "02:44:53:41:00:00"   # the analysis' own source id on /publish (SPEC-085 §2)


@dataclass(frozen=True)
class Message:
    mac: str
    rx_ms: float
    age_us: "int | None"
    type: int
    flags: int
    seq: int
    grid: int
    body: bytes

    @property
    def clock(self) -> bool:
        return bool(self.flags & 1) and self.grid >= 0


def decode(buf: bytes) -> "Message | None":
    if len(buf) < PREFIX + HEADER:
        return None
    rx_ms, age = struct.unpack_from("<di", buf, 0)
    f = PREFIX
    if buf[f:f + 2] != b"DS" or buf[f + 2] != 1:
        return None
    type_, flags, seq, grid = struct.unpack_from("<BBHq", buf, f + 3)
    mac = ":".join(f"{b:02x}" for b in buf[12:18])
    return Message(mac, rx_ms, None if age == INT32_MIN else age, type_, flags, seq, grid,
                   bytes(buf[f + HEADER:]))


def bands_dbfs(body: bytes) -> "list[float]":
    """Type 1's 31 third-octave levels (dBFS × −2 on the wire; 255 = below −127)."""
    return [-b / 2 for b in body[:31]]


def onsets(body: bytes) -> "list[list[float]]":
    """Type 1's onsets: 4 blocks of 10.7 ms × 4 bands, flux in dB (1/8 dB steps), block-major."""
    raw = body[31:47]
    if len(raw) < 16:
        return [[0.0] * 4 for _ in range(4)]
    return [[raw[b * 4 + k] / 8 for k in range(4)] for b in range(4)]


def levels(body: bytes) -> "dict | None":
    """Type 4's levels (SPEC-082 Amendment 3), dB; None when the body is short."""
    if len(body) < 22:
        return None
    v = struct.unpack_from("<9h", body, 0)
    names = ("laeq", "lceq", "lcpeak", "crest", "loudness", "l90", "hum50", "hum100", "hum150")
    return {n: (None if x == -32768 else x / 10) for n, x in zip(names, v)}
