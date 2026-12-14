"""The gateway's USB record (SPEC-084 section 3), read from a byte stream that may be cut or corrupt.

A5 5A, len u16 (mac 6 + rssi 1 + rx_tsf 8 + payload), rx_tsf u64, mac 6, rssi i8, payload,
CRC-16/CCITT-FALSE u16 over len..payload; all little endian.
"""
import struct
from dataclasses import dataclass

SYNC = b"\xa5\x5a"
FIXED = 8 + 6 + 1          # what len counts besides the payload
MAX_PAYLOAD = 512          # the gateway drops a packet over 512 bytes (SPEC-084 section 3)
MAX_LEN = FIXED + MAX_PAYLOAD


def crc16(data: bytes) -> int:
    """CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF, no reflection, xorout 0."""
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


@dataclass(frozen=True)
class Record:
    rx_tsf: int
    mac: str
    rssi: int
    payload: bytes


class Reader:
    """Feed bytes as they come; get whole, CRC-checked records. Never raises on a broken stream.

    `drops` counts candidate records that failed (bad length or CRC); `skipped` the bytes
    thrown away while looking for a sync word.
    """

    def __init__(self, drops: int = 0) -> None:
        self._buf = bytearray()
        self.drops = drops
        self.skipped = 0

    def feed(self, data: bytes) -> list[Record]:
        self._buf += data
        out: list[Record] = []
        buf = self._buf
        while True:
            i = buf.find(SYNC)
            if i < 0:
                # A lone A5 at the end may be the first half of a sync word.
                keep = 1 if buf.endswith(SYNC[:1]) else 0
                self.skipped += len(buf) - keep
                del buf[:len(buf) - keep]
                break
            if i:
                self.skipped += i
                del buf[:i]
            if len(buf) < 4:
                break
            (length,) = struct.unpack_from("<H", buf, 2)
            if length < FIXED or length > MAX_LEN:
                self.drops += 1
                del buf[:2]
                continue
            total = 4 + length + 2
            if len(buf) < total:
                break
            (crc,) = struct.unpack_from("<H", buf, 4 + length)
            if crc16(bytes(buf[2:4 + length])) != crc:
                # Resync inside what we took for a record: a cut record swallows the next one's start.
                self.drops += 1
                del buf[:2]
                continue
            rx_tsf, = struct.unpack_from("<Q", buf, 4)
            mac = ":".join(f"{b:02x}" for b in buf[12:18])
            rssi, = struct.unpack_from("<b", buf, 18)
            out.append(Record(rx_tsf, mac, rssi, bytes(buf[19:4 + length])))
            del buf[:total]
        return out
