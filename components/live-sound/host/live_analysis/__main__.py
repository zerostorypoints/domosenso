"""python3 -m live_analysis --relay http://127.0.0.1:8124 --port 8125 [--rhythm-board <mac>]
[--state-dir <dir>] [--room-curve-reference <mac>]"""
import argparse
import asyncio
import logging
import os
import signal

from .service import Analysis, run_feed, serve_results


async def main(args, analysis: Analysis) -> None:
    srv = await serve_results(args.host, args.port, analysis)
    logging.getLogger("live_analysis").info("/analysis on %s:%d", args.host, args.port)
    await asyncio.gather(run_feed(args.relay, analysis), srv.serve_forever())


def cli() -> None:
    p = argparse.ArgumentParser(prog="live_analysis")
    p.add_argument("--relay", default="http://127.0.0.1:8124")
    p.add_argument("--port", type=int, default=8125)
    p.add_argument("--host", default="0.0.0.0", help="Home Assistant reads /analysis over the LAN")
    p.add_argument("--rhythm-board", default="", help="a board's MAC; empty: the clearest board")
    p.add_argument("--state-dir", default=os.environ.get("STATE_DIRECTORY", ""),
                   help="where the boomy notes keep their week (systemd's StateDirectory); empty: in memory")
    p.add_argument("--room-curve-reference", default=os.environ.get("ROOM_CURVE_REFERENCE", ""),
                   help="the board near the speakers the room curve compares the others with (SPEC-090); "
                        "empty: the board with the most bass")
    args = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    analysis = Analysis(args.rhythm_board or None, state_dir=args.state_dir or None,
                        room_reference=args.room_curve_reference or None)

    def stop(*_):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, stop)   # systemd stops with SIGTERM: save the week first
    try:
        asyncio.run(main(args, analysis))
    finally:
        analysis.boomy.save()
        analysis.room_curve.save()


if __name__ == "__main__":
    cli()
