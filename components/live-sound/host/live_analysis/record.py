"""Record /live to a file and replay it (SPEC-085 §1): frames carry levels, never audio.

File: per message, f64 receipt time (monotonic s) · u32 length · the message's bytes.
"""
import argparse
import asyncio
import struct
import time
from pathlib import Path
from typing import Iterator

from websockets.asyncio.client import connect

from .service import _ws_url


async def record(relay: str, seconds: float, out: Path) -> int:
    n = 0
    end = time.monotonic() + seconds
    with out.open("wb") as f:
        async with connect(_ws_url(relay, "/live"), compression=None) as live:
            while (left := end - time.monotonic()) > 0:
                try:
                    data = await asyncio.wait_for(live.recv(), left)
                except asyncio.TimeoutError:
                    break
                if isinstance(data, bytes):
                    f.write(struct.pack("<dI", time.monotonic(), len(data)) + data)
                    n += 1
    return n


def read(path: Path) -> Iterator["tuple[float, bytes]"]:
    raw = path.read_bytes()
    i = 0
    while i + 12 <= len(raw):
        t, n = struct.unpack_from("<dI", raw, i)
        i += 12
        if i + n > len(raw):
            return
        yield t, raw[i:i + n]
        i += n


def replay(path: Path, analysis) -> "list[tuple[float, bytes]]":
    """Feed a recording to an Analysis as fast as it goes, on the recording's own clock."""
    now = [0.0]
    analysis.clock = lambda: now[0]
    out, last_tick = [], None
    for t, data in read(path):
        now[0] = t
        if last_tick is None or t - last_tick >= 1.0:
            last_tick = t
            out += [(t, f) for f in analysis.tick()]
        out += [(t, f) for f in analysis.on_bytes(data)]
    return out


def cli() -> None:
    p = argparse.ArgumentParser(prog="live_analysis.record")
    p.add_argument("--relay", default="http://127.0.0.1:8124")
    p.add_argument("--seconds", type=float, default=600)
    p.add_argument("--out", type=Path, required=True)
    a = p.parse_args()
    print(f"{asyncio.run(record(a.relay, a.seconds, a.out))} messages to {a.out}")


if __name__ == "__main__":
    cli()
