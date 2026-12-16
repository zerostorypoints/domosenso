"""python3 -m live_analysis --relay http://127.0.0.1:8124 --port 8125 [--rhythm-board <mac>]
[--state-dir <dir>] [--room-curve-reference <mac>] [--room-average mean_db|power] [--room-weights mac=w,...]
[--reference-device hw:Loopback,1,0]"""
import argparse
import asyncio
import logging
import os
import signal

from .service import Analysis, run_feed, run_reference, serve_results


async def main(args, analysis: Analysis) -> None:
    srv = await serve_results(args.host, args.port, analysis)
    logging.getLogger("live_analysis").info("/analysis on %s:%d", args.host, args.port)
    await asyncio.gather(run_feed(args.relay, analysis), run_reference(analysis), srv.serve_forever())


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
    p.add_argument("--room-average", default=os.environ.get("ROOM_AVERAGE", "mean_db"), choices=("mean_db", "power"),
                   help="SPEC-093: how the room source combines the boards per band")
    p.add_argument("--room-weights", default=os.environ.get("ROOM_WEIGHTS", ""),
                   help="SPEC-093: mac=weight,... (default 1 each)")
    p.add_argument("--reference-device", default=os.environ.get("REFERENCE_DEVICE", ""),
                   help="SPEC-095: the capture device with the player's signal (e.g. hw:Loopback,1,0); empty: none")
    args = p.parse_args()
    weights = {}
    for part in filter(None, args.room_weights.split(",")):
        mac, _, w = part.partition("=")
        weights[mac.strip()] = float(w)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    analysis = Analysis(args.rhythm_board or None, state_dir=args.state_dir or None,
                        room_reference=args.room_curve_reference or None,
                        room_average=args.room_average, room_weights=weights,
                        reference_device=args.reference_device or None)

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
