"""Type 16, rhythm (SPEC-085 §3): header v1 + 24-byte payload."""
import struct

TYPE = 16
PAYLOAD = 24
STATES = {"none": 0, "searching": 1, "locked": 2, "held": 3}


def encode(seq: int, grid: int, clock: bool, bpm: float, confidence: int, state: str,
           next_beat_tsf_us: int, period_us: int, beat_index: int, board_index: int) -> bytes:
    header = b"DS" + struct.pack("<BBBHqI", 1, TYPE, 1 if clock else 0, seq & 0xFFFF, grid, 0)
    body = struct.pack("<HBBQIIB3x", min(65535, max(0, round(bpm * 100))), max(0, min(255, confidence)),
                       STATES[state], max(0, next_beat_tsf_us), max(0, min(2 ** 32 - 1, period_us)),
                       beat_index & 0xFFFFFFFF, board_index & 0xFF)
    return header + body


def decode(body: bytes) -> "dict | None":
    if len(body) < PAYLOAD:
        return None
    bpm, conf, state, nxt, period, index, board = struct.unpack_from("<HBBQIIB", body, 0)
    names = {v: k for k, v in STATES.items()}
    return {"bpm": bpm / 100, "confidence": conf, "state": names.get(state, "none"),
            "next_beat_tsf_us": nxt, "period_us": period, "beat_index": index, "board_index": board}
