"""The frame (SPEC-084 section 1): header v1, and the version 0 spike frame decoded as type 1."""
import struct
from dataclasses import dataclass

HEADER = 19
SIZES = {1: 66, 2: 439, 3: 35, 4: 41}
# Derived types (SPEC-085 §2): frames a host analysis publishes on /publish, never a board's.
# The relay checks only the header; each derived type's readers check its own length.
DERIVED = range(16, 32)
V0_SIZE = 45
INT32_MIN = -(2 ** 31)
INT32_MAX = 2 ** 31 - 1
# A plausible age at the relay. Outside it the board's TSF is in another epoch (it roamed to another
# access point on the same channel, or the gateway's AP rebooted): the age means nothing.
AGE_MIN_US = -500_000
AGE_MAX_US = 5_000_000


@dataclass(frozen=True)
class Frame:
    version: int
    type: int
    flags: int
    seq: int
    grid: int
    send_tsf: int
    body: bytes   # after the 19-byte header
    wire: bytes   # the whole frame in version 1 form (a v0 frame is re-encoded)


def _v1(type_: int, flags: int, seq: int, grid: int, send_tsf: int, body: bytes) -> bytes:
    return b"DS" + struct.pack("<BBBHqI", 1, type_, flags, seq, grid, send_tsf) + body


def parse(payload: bytes, derived: bool = False) -> "Frame | None":
    """None for anything the relay must ignore: bad magic, unknown version or type, too short.

    A payload longer than its type's size is accepted (SPEC-084 section 1: new fields go at the end).
    `derived`: parse a /publish frame instead: only types 16-31, header of 19 B, any body. A board's
    path never accepts a derived type, and /publish never a board's (SPEC-085 §2).
    """
    if derived:
        if len(payload) < HEADER or payload[:2] != b"DS" or payload[2] != 1:
            return None
        _, type_, flags, seq, grid, send_tsf = struct.unpack_from("<BBBHqI", payload, 2)
        if type_ not in DERIVED:
            return None
        return Frame(1, type_, flags, seq, grid, send_tsf, bytes(payload[HEADER:]), bytes(payload))
    if len(payload) < 3 or payload[:2] != b"DS":
        return None
    version = payload[2]
    if version == 1:
        if len(payload) < HEADER:
            return None
        _, type_, flags, seq, grid, send_tsf = struct.unpack_from("<BBBHqI", payload, 2)
        size = SIZES.get(type_)
        if size is None or len(payload) < size:
            return None
        # type 2 carries its bin count (payload byte 9): 10 bytes, then magnitude and phase per bin
        if type_ == 2 and len(payload) < HEADER + 10 + 2 * payload[HEADER + 9]:
            return None
        return Frame(1, type_, flags, seq, grid, send_tsf, bytes(payload[HEADER:]), bytes(payload))
    if version == 0:
        if len(payload) != V0_SIZE:
            return None
        seq, grid, send_tsf, _proc = struct.unpack_from("<BiIH", payload, 3)
        bands = bytes(payload[14:45])
        # The spike counted 2 048-sample hops; the grid unit is 1 024 samples. -1 stays unknown.
        grid = grid * 2 if grid >= 0 else -1
        flags = 1 if grid >= 0 else 0
        body = bands + bytes(16)
        return Frame(0, 1, flags, seq, grid, send_tsf, body, _v1(1, flags, seq, grid, send_tsf, body))
    return None


def age_us(rx_tsf: int, grid: int) -> "int | None":
    """rx_tsf minus the frame's grid time (floor(grid x 128000 / 6) us; grid marks the frame's end).

    None (sent as INT32_MIN, "unknown") without a clock, or when the age is implausible (outside
    -0.5 s ... +5 s): the board's TSF is then in another epoch than the gateway's.
    """
    if grid < 0:
        return None
    age = rx_tsf - (grid * 64000) // 3
    if not AGE_MIN_US <= age <= AGE_MAX_US:
        return None
    return age
