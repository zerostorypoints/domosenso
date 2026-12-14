"""python3 -m live_analysis --relay http://127.0.0.1:8124 --port 8125 [--rhythm-board <mac>]"""
import argparse
import asyncio
import logging

from .service import Analysis, run_feed, serve_results


async def main(args) -> None:
    analysis = Analysis(args.rhythm_board or None)
    srv = await serve_results(args.host, args.port, analysis)
    logging.getLogger("live_analysis").info("/analysis on %s:%d", args.host, args.port)
    await asyncio.gather(run_feed(args.relay, analysis), srv.serve_forever())


def cli() -> None:
    p = argparse.ArgumentParser(prog="live_analysis")
    p.add_argument("--relay", default="http://127.0.0.1:8124")
    p.add_argument("--port", type=int, default=8125)
    p.add_argument("--host", default="0.0.0.0", help="Home Assistant reads /analysis over the LAN")
    p.add_argument("--rhythm-board", default="", help="a board's MAC; empty: the clearest board")
    args = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    asyncio.run(main(args))


if __name__ == "__main__":
    cli()
