# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "websockets>=13", "pyyaml"]
# ///
"""The key benchmark of the reference signal (SPEC-095 Tests).

`run` plays each track of a list through a Roon zone in Home Assistant (found by browsing the
library by titles), lets it play, then saves the analysis service's landscape for that stretch.
`score` reads those files and scores the live keys against the published ones; with `--fit` it
replays the tracker on the saved player chroma over a grid of settings. Every subcommand prints one
line per action and ends with `ok` or `FAIL <reason>`.

    uv run key_benchmark.py run --tracks tracks.yaml --zone media_player.lounge \
        --analysis-url http://screen-host:8125 --out bench/
    uv run key_benchmark.py score bench/ [--fit]

The track list (YAML): one entry per track,
    - path: [Library, Artists, Some Artist, Some Album, "1. Some Song"]   # browse titles, in order
      key: Cm                    # the published key: tonic, "m" for minor
      modulations: [[245, Db]]   # optional: seconds into the track, the new key
      start_s: 0                 # optional: seek before measuring (a late modulation)
      play_s: 80                 # optional

`run` plays music in the home (`media_player.play_media`, `media_seek`): only with the owner's
go-ahead. The landscape keeps 15 minutes, so each track is saved right after it played.
"""
from __future__ import annotations

import argparse
import asyncio
import datetime as dt
import json
import os
import sys
import time
import urllib.request
from collections import Counter
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "host"))
from live_analysis import harmony  # noqa: E402

NAMES = harmony.NAMES
# MIREX key scoring: same key 1, a fifth 0.5, relative 0.3, parallel 0.2
CLOSE = {"fifth": 0.5, "relative": 0.3, "parallel": 0.2}


def code(key: str) -> int:
    """'Cm' → 12, 'Eb' → 3, 'F#' → 6."""
    minor = key.endswith("m")
    tonic = key[:-1] if minor else key
    flats = {"Db": "C#", "Eb": "D#", "Gb": "F#", "Ab": "G#", "Bb": "A#"}
    return NAMES.index(flats.get(tonic, tonic)) + (12 if minor else 0)


def relation(guess: "int | None", truth: int) -> "str | None":
    """How a guessed key stands to the true one: same, fifth, relative, parallel or None (wrong)."""
    if guess is None:
        return None
    if guess == truth:
        return "same"
    gt, gm, tt, tm = guess % 12, guess >= 12, truth % 12, truth >= 12
    if gm == tm and (gt - tt) % 12 in (5, 7):
        return "fifth"
    if gm != tm and ((not tm and gt == (tt + 9) % 12) or (tm and gt == (tt + 3) % 12)):
        return "relative"
    if gm != tm and gt == tt:
        return "parallel"
    return None


def columns(landscape: dict, t0: float, t1: float) -> "list[tuple[float, int | None, np.ndarray | None]]":
    """The landscape's columns that lie wholly inside [t0, t1] (wall seconds): (seconds after t0,
    key_ref, chroma_ref). A column that began before t0 holds the last track's end."""
    n, step = landscape["columns"], landscape["column_s"]
    until = dt.datetime.fromisoformat(landscape["until"]).timestamp()
    keys = list(landscape.get("key_ref") or [])
    chroma = harmony.chroma_from_chars(landscape.get("chroma_ref") or "")
    keys = [None] * (n - len(keys)) + keys
    chroma = [None] * (n - len(chroma)) + chroma
    out = []
    for i in range(n):
        end = until - (n - 1 - i) * step
        if t0 <= end - step and end <= t1:
            out.append((end - t0, keys[i], chroma[i]))
    return out


def truth_at(track: dict, s: float) -> int:
    """The published key at s seconds into the track."""
    key = code(track["key"])
    for at, k in track.get("modulations") or []:
        if s >= at:
            key = code(k)
    return key


def score_track(track: dict, cols: list, previous: "int | None") -> dict:
    """One track's numbers: the first key's delay, the key carried at the end and how it stands to
    the published one, the share of right columns, a carried-over key, each modulation's delay."""
    start = float(track.get("start_s") or 0)
    first = next((s for s, k, _ in cols if k is not None), None)
    late = [k for s, k, _ in cols if k is not None and s >= (cols[-1][0] / 2 if cols else 0)]
    carried = Counter(late).most_common(1)[0][0] if late else None
    truth_end = truth_at(track, start + (cols[-1][0] if cols else 0))
    shown = [(s, k) for s, k, _ in cols if k is not None]
    right = sum(1 for s, k in shown if k == truth_at(track, start + s))
    early = [k for s, k, _ in cols if k is not None and s <= 20]
    carried_over = previous is not None and previous != code(track["key"]) and previous in early[:2]
    mods = []
    for at, k in track.get("modulations") or []:
        rel = at - start
        hit = next((s - rel for s, kk, _ in cols if s >= rel and kk == code(k)), None)
        mods.append({"at": at, "key": k, "delay_s": hit})
    return {"first_s": first, "carried": harmony.name(carried), "carried_code": carried, "relation": relation(carried, truth_end),
            "right_share": right / len(shown) if shown else 0.0, "carried_over": carried_over, "modulations": mods}


def summary(rows: "list[dict]") -> dict:
    """The SPEC-095 targets over all tracks."""
    n = len(rows) or 1
    same = sum(r["relation"] == "same" for r in rows)
    close = sum(r["relation"] is not None for r in rows)
    firsts = sorted(r["first_s"] for r in rows if r["first_s"] is not None)
    mods = [m["delay_s"] for r in rows for m in r["modulations"]]
    mirex = sum(1.0 if r["relation"] == "same" else CLOSE.get(r["relation"], 0.0) for r in rows) / n
    return {"tracks": len(rows), "right": same / n, "right_or_close": close / n, "mirex": mirex,
            "median_first_s": float(np.median(firsts)) if firsts else None,
            "no_first_key": len(rows) - len(firsts),
            "carried_over": sum(r["carried_over"] for r in rows),
            "modulations_within_20s": f"{sum(d is not None and d <= 20 for d in mods)}/{len(mods)}"}


def replay(cols: list, params: "harmony.KeyParams") -> list:
    """The tracker run again on the saved chroma; each 4 s column fed as two 2 s slots."""
    chromas, slots = [], []
    for i, (_, _, c) in enumerate(cols):
        chromas += [c, c]
        slots += [2 * i, 2 * i + 1]
    keys = harmony.tracked_keys(chromas, slots, params=params)
    return [(s, keys[2 * i + 1], c) for i, (s, _, c) in enumerate(cols)]


# --- run -------------------------------------------------------------------------------------

class HA:
    def __init__(self, url: str, token: str):
        self.url, self.token = url.rstrip("/"), token

    def state(self, entity: str) -> dict:
        req = urllib.request.Request(f"{self.url}/api/states/{entity}",
                                     headers={"Authorization": f"Bearer {self.token}"})
        return json.load(urllib.request.urlopen(req, timeout=20))

    def call(self, service: str, data: dict) -> None:
        req = urllib.request.Request(f"{self.url}/api/services/{service}", data=json.dumps(data).encode(),
                                     headers={"Authorization": f"Bearer {self.token}",
                                              "Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=30).read()

    async def play_path(self, zone: str, path: "list[str]") -> str:
        """Browse the zone's library by titles (a Roon browse key lives only until the next browse,
        so the play goes out right after the last step) and play the item found."""
        import websockets
        ws_url = self.url.replace("http", "ws", 1) + "/api/websocket"
        async with websockets.connect(ws_url, max_size=None) as ws:
            await ws.recv()
            await ws.send(json.dumps({"type": "auth", "access_token": self.token}))
            await ws.recv()
            n, item = 0, None
            for step in [None] + list(path):
                if step is not None:
                    hits = [c for c in res.get("children") or [] if c["title"] == step]
                    if not hits:
                        raise LookupError(f"not found: {step!r}")
                    item = hits[0]
                    if step == path[-1]:
                        break
                n += 1
                msg = {"id": n, "type": "media_player/browse_media", "entity_id": zone}
                if item:
                    msg.update(media_content_type=item["media_content_type"], media_content_id=item["media_content_id"])
                await ws.send(json.dumps(msg))
                res = json.loads(await ws.recv())["result"]
            n += 1
            await ws.send(json.dumps({"id": n, "type": "call_service", "domain": "media_player", "service": "play_media",
                                      "target": {"entity_id": zone},
                                      "service_data": {"media_content_type": item["media_content_type"],
                                                       "media_content_id": item["media_content_id"]}}))
            reply = json.loads(await ws.recv())
            if not reply.get("success"):
                raise RuntimeError(json.dumps(reply.get("error")))
            return item["title"]


def analysis(url: str) -> dict:
    return json.load(urllib.request.urlopen(url.rstrip("/") + "/analysis", timeout=20))


def cmd_run(args) -> int:
    import yaml
    tracks = yaml.safe_load(Path(args.tracks).read_text())
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    ha = HA(args.ha_url, Path(os.path.expanduser(args.token_file)).read_text().strip())
    for i, t in enumerate(tracks, 1):
        name = " / ".join(t["path"][-2:])
        dest = out / f"{i:02d}.json"
        if dest.exists() and not args.again:
            print(f"keep {dest.name} {name}")
            continue
        try:
            asyncio.run(ha.play_path(args.zone, t["path"]))
        except Exception as e:  # one track missing does not end the run
            print(f"skip {name}: {e}")
            continue
        deadline = time.time() + 30
        while time.time() < deadline and ha.state(args.zone)["state"] != "playing":
            time.sleep(0.5)
        if t.get("start_s"):
            time.sleep(2)
            ha.call("media_player/media_seek", {"entity_id": args.zone, "seek_position": t["start_s"]})
        t0 = time.time()
        time.sleep(float(t.get("play_s") or args.play_s))
        t1 = time.time()
        land = analysis(args.analysis_url)["landscape"]
        dest.write_text(json.dumps({"track": t, "t0": t0, "t1": t1, "landscape": land}))
        cols = columns(land, t0, t1)
        r = score_track(t, cols, None)
        print(f"played {dest.name} {name}: published {t['key']}, shown {r['carried']} ({r['relation']}), "
              f"first {r['first_s']} s")
    if args.stop:
        ha.call("media_player/media_pause", {"entity_id": args.zone})
    print("ok")
    return 0


def load(folder: Path) -> list:
    return [json.loads(p.read_text()) for p in sorted(folder.glob("[0-9][0-9].json"))]


def evaluate(runs: list, params: "harmony.KeyParams | None") -> "tuple[list[dict], dict]":
    rows, previous = [], None
    for r in runs:
        cols = columns(r["landscape"], r["t0"], r["t1"])
        if params is not None:
            cols = replay(cols, params)
        row = score_track(r["track"], cols, previous)
        row["track"] = " / ".join(r["track"]["path"][-2:])
        row["published"] = r["track"]["key"]
        rows.append(row)
        previous = row["carried_code"]
    return rows, summary(rows)


def cmd_score(args) -> int:
    runs = load(Path(args.folder))
    if not runs:
        print("FAIL no runs")
        return 1
    rows, s = evaluate(runs, None)
    for r in rows:
        print(f"track {r['track']}: published {r['published']}, shown {r['carried']} ({r['relation']}), "
              f"first {r['first_s']} s, right {r['right_share']:.0%}"
              + (", carried over" if r["carried_over"] else "")
              + "".join(f", modulation {m['key']} after {m['delay_s']} s" for m in r["modulations"]))
    print("live " + json.dumps(s))
    if args.fit:
        best = None
        base = harmony.REF_KEY
        for beta in (2.0, 3.0, 4.0, 6.0, 8.0):
            for show_p in (0.6, 0.7, 0.8, 0.9):
                for hold in (2, 3, 4, 6):
                    p = harmony.KeyParams(beta, base.clarity_full, base.change_p, base.fifth_cost, show_p,
                                          min(base.first_p, show_p), hold, base.gap_columns, base.profile)
                    _, fs = evaluate(runs, p)
                    rank = (fs["mirex"], -(fs["median_first_s"] or 999))
                    print(f"fit beta={beta} show_p={show_p} hold={hold} " + json.dumps(fs))
                    if best is None or rank > best[0]:
                        best = (rank, p, fs)
        print(f"best {best[1]} " + json.dumps(best[2]))
    print("ok")
    return 0


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--tracks", required=True)
    r.add_argument("--zone", required=True)
    r.add_argument("--analysis-url", required=True)
    r.add_argument("--out", required=True)
    r.add_argument("--play-s", type=float, default=80)
    r.add_argument("--again", action="store_true", help="play tracks already saved")
    r.add_argument("--stop", action="store_true", help="pause the zone at the end")
    r.add_argument("--ha-url", default=os.environ.get("HA_URL", "http://homeassistant.local:8123"))
    r.add_argument("--token-file", default=os.environ.get("HA_TOKEN_FILE", "~/.ha-token"))
    s = sub.add_parser("score")
    s.add_argument("folder")
    s.add_argument("--fit", action="store_true")
    args = p.parse_args(argv)
    return cmd_run(args) if args.cmd == "run" else cmd_score(args)


if __name__ == "__main__":
    sys.exit(main())
