"""The frame (SPEC-084 section 1): header v1, and the version 0 spike frame decoded as type 1."""
import struct
from dataclasses import dataclass

HEADER = 19
SIZES = {1: 66, 2: 439, 3: 35, 4: 41}
V0_SIZE = 45
INT32_MIN = -(2 ** 31)
INT32_MAX = 2 ** 31 - 1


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


def parse(payload: bytes) -> "Frame | None":
    """None for anything the relay must ignore: bad magic, unknown version or type, wrong length."""
    if len(payload) < 3 or payload[:2] != b"DS":
        return None
    version = payload[2]
    if version == 1:
        if len(payload) < HEADER:
            return None
        _, type_, flags, seq, grid, send_tsf = struct.unpack_from("<BBBHqI", payload, 2)
        if SIZES.get(type_) != len(payload):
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
    """rx_tsf minus the frame's start (floor(grid x 128000 / 6) us), clamped to i32; None without a clock.

    The clamp keeps INT32_MIN free as the wire's "unknown": a real age never reaches it.
    """
    if grid < 0:
        return None
    age = rx_tsf - (grid * 64000) // 3
    return max(INT32_MIN + 1, min(INT32_MAX, age))
