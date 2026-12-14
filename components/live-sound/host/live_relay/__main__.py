"""python3 -m live_relay --device /dev/ttyACM0 --port 8124"""
import argparse
import asyncio
import logging
import os
import termios
import tty

from . import server
from .frames import parse
from .records import Reader
from .slots import Slots

log = logging.getLogger("live_relay")
REOPEN_S = 2.0


class Pipeline:
    """Bytes from the gateway to the slots."""

    def __init__(self, slots: Slots) -> None:
        self.slots = slots
        self.reader = Reader()

    def reset(self) -> None:
        self.reader = Reader(self.reader.drops)

    def feed(self, data: bytes) -> None:
        for record in self.reader.feed(data):
            frame = parse(record.payload)
            if frame is None:
                self.slots.bad_frames += 1
                continue
            self.slots.put(record, frame)
        self.slots.record_drops = self.reader.drops


async def read_device(path: str, pipeline: Pipeline, reopen_s: float = REOPEN_S) -> None:
    """Read the tty through the event loop; reopen every `reopen_s` after a loss."""
    loop = asyncio.get_running_loop()
    while True:
        try:
            fd = os.open(path, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
        except OSError as e:
            log.warning("cannot open %s: %s", path, e)
            await asyncio.sleep(reopen_s)
            continue
        lost = asyncio.Event()
        try:
            if os.isatty(fd):   # a real tty must go raw, and an error there surfaces
                tty.setraw(fd, termios.TCSANOW)
            pipeline.reset()    # a partial record of the lost connection is not the start of the next

            def on_readable() -> None:
                try:
                    data = os.read(fd, 4096)
                except BlockingIOError:
                    return
                except OSError:
                    data = b""
                if not data:
                    lost.set()
                    return
                pipeline.feed(data)

            loop.add_reader(fd, on_readable)
            log.info("reading %s", path)
            await lost.wait()
            log.warning("lost %s", path)
        finally:
            loop.remove_reader(fd)
            os.close(fd)
        await asyncio.sleep(reopen_s)


async def main(args) -> None:
    slots = Slots()
    pipeline = Pipeline(slots)
    srv = await server.serve(args.host, args.port, slots)
    log.info("listening on %s:%d", args.host, args.port)
    await asyncio.gather(read_device(args.device, pipeline), srv.serve_forever())


def cli() -> None:
    p = argparse.ArgumentParser(prog="live_relay")
    p.add_argument("--device", default="/dev/ttyACM0")
    p.add_argument("--port", type=int, default=8124)
    p.add_argument("--host", default="0.0.0.0", help="the LAN address, not localhost (SPEC-084)")
    args = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    asyncio.run(main(args))


if __name__ == "__main__":
    cli()
