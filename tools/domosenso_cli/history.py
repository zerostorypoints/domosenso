"""`domosenso history <target> --plan | --apply`: a new sensor starts with the history of the reading it
replaces.

A component that gives a home's reading a fixed entity id names it in the attributes `source` and `sign`
(-1: turned). Home Assistant keeps the old reading's long-term statistics under the old id, so a chart of
the new one would begin on the day of the installation. This command copies them, hour by hour, into the
time before the new sensor's own first statistic. It never changes an hour the new sensor has.

A counter's running sum is shifted so that it meets the new sensor's first hour: every hour's change stays
the source's. Then the whole series is raised so that it begins at 0, because Home Assistant counts the very
first sum as that hour's change; the changes of the new sensor's own hours stay as they are. A cost has no source to copy; `--cost <cost>=<energy counter>` works it out from the energy
and `--prices`, a JSON list of {start, price}, each price holding until the next.

Only the long-term statistics can be written (the hourly means behind the week, month and year charts);
Home Assistant offers no way to add recorded states. There is no undo but a backup: make one first.
"""
from __future__ import annotations

import argparse
import asyncio
import bisect
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

from domosenso_cli.cmd_deploy import confirm_production, connect as _connect, _target
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.report import Reporter

SINCE = "2000-01-01T00:00:00+00:00"
CHUNK = 1000
PAUSE = 1.0     # Home Assistant writes an import in the background
TRIES = 60
connect = _connect


def add_arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("target", help="a target named in domosenso.yaml")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--plan", action="store_true", help="show what would be filled; write nothing")
    mode.add_argument("--apply", action="store_true", help="write the statistics of the time before")
    parser.add_argument("--cost", action="append", default=[], metavar="COST=ENERGY",
                        help="a cost sensor and the energy counter it is worked out from; needs --prices")
    parser.add_argument("--prices", type=Path, help="JSON list of {start (ISO time with zone), price per kWh}")
    parser.add_argument("--confirm", metavar="HASH", help="the hash of the plan, instead of typing 'production'")


def _iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat()


async def _hours(ha, ids: list[str], unit: dict[str, str] | None = None) -> dict[str, list[dict]]:
    got = await ha.call("recorder/statistics_during_period", start_time=SINCE, statistic_ids=ids, period="hour",
                        types=["mean", "min", "max", "state", "sum"], units=unit or {})
    return {i: got.get(i) or [] for i in ids}


def _means(rows: list[dict], first: int, sign: int) -> list[dict]:
    out = []
    for r in rows:
        if r["start"] >= first or r.get("mean") is None:
            continue
        low, high = (r.get("min"), r.get("max")) if sign > 0 else (r.get("max"), r.get("min"))
        row = {"start": _iso(r["start"]), "mean": r["mean"] * sign}
        row.update({k: v * sign for k, v in (("min", low), ("max", high)) if v is not None})
        out.append(row)
    return out


def _joined(sums: list[tuple[int, float]], own: dict) -> list[dict]:
    """The running sums before the own first hour, shifted to meet it."""
    first = own["start"]
    meets = [v for t, v in sums if t <= first]
    if not meets:
        return []
    shift = (own.get("sum") or 0) - meets[-1]
    return [{"start": _iso(t), "sum": round(v + shift, 6), "state": round(v + shift, 6)} for t, v in sums if t < first]


def _prices(path: Path) -> tuple[list[int], list[float]]:
    try:
        rows = sorted((int(datetime.fromisoformat(r["start"]).timestamp() * 1000), float(r["price"]))
                      for r in json.loads(path.read_text()))
    except (OSError, ValueError, KeyError, TypeError) as e:
        raise DomosensoError(f"{path}: needs a JSON list of {{start, price}}: {e}") from e
    if not rows:
        raise DomosensoError(f"{path}: no prices")
    return [t for t, _ in rows], [p for _, p in rows]


def _cost(rows: list[dict], prices: tuple[list[int], list[float]], path: Path) -> list[tuple[int, float]]:
    starts, values = prices
    rows = [r for r in rows if r.get("sum") is not None]
    if rows and rows[0]["start"] < starts[0]:
        raise DomosensoError(f"{path}: the prices begin at {_iso(starts[0])}, the energy at {_iso(rows[0]['start'])}")
    out, spent = [], 0.0
    for before, r in zip([None, *rows], rows):
        if before is not None:
            spent += max(0.0, r["sum"] - before["sum"]) * values[bisect.bisect_right(starts, r["start"]) - 1]
        out.append((r["start"], spent))
    return out


async def make_plan(ha, costs: list[str], prices_file: Path | None) -> tuple[list[dict], list[str], list[str]]:
    """([{id, source, note, meta, stats}], ids without a statistic of their own yet, what is left out and why)."""
    known = {m["statistic_id"]: m for m in await ha.call("recorder/list_statistic_ids")}
    wanted = []
    for s in await ha.call("get_states"):
        a = s.get("attributes") or {}
        source = a.get("source")
        if a.get("component") and isinstance(source, str) and source in known and source != s["entity_id"]:
            wanted.append((s["entity_id"], source, -1 if a.get("sign") == -1 else 1))
    pairs = []
    for c in costs:
        cost, sep, energy = c.partition("=")
        if not sep or prices_file is None:
            raise DomosensoError("--cost needs <cost sensor>=<energy counter> and --prices <file>")
        if energy not in known or not known[energy].get("has_sum"):
            raise DomosensoError(f"--cost: {energy} has no statistics of a counter")
        pairs.append((cost, energy))
    prices = _prices(prices_file) if pairs else None
    fills, waiting, skipped = [], [], []
    for entity, source, sign in [*sorted(wanted), *((c, e, 0) for c, e in pairs)]:
        meta = known.get(entity)
        own = (await _hours(ha, [entity]))[entity] if meta else []
        if not own:
            waiting.append(entity)
            continue
        # Home Assistant converts between units of one class only. A price has none, so a price in another
        # unit would be copied with its number as it is.
        units = [m.get("statistics_unit_of_measurement") for m in (known[source], meta)]
        if sign and units[0] != units[1] and not (meta.get("unit_class") and known[source].get("unit_class") == meta["unit_class"]):
            skipped.append(f"{entity}: {source} is in {units[0]}, not {units[1]}")
            continue
        # A cost is worked out per kWh; a reading is asked for in the new sensor's unit.
        unit_class = meta.get("unit_class") if sign else "energy"
        unit = meta.get("statistics_unit_of_measurement") if sign else "kWh"
        rows = (await _hours(ha, [source], {unit_class: unit} if unit_class and unit_class != "unitless" else None))[source]
        if not sign:
            stats = _joined(_cost(rows, prices, prices_file), own[0])
        elif meta.get("has_sum"):
            stats = _joined([(r["start"], r["sum"] * sign) for r in rows if r.get("sum") is not None], own[0])
        else:
            stats = _means(rows, own[0]["start"], sign)
        if stats:
            fills.append({"id": entity, "source": source, "note": "" if sign else " at the prices of then", "stats": stats, "meta": {
                "statistic_id": entity, "source": "recorder", "name": None, "has_sum": bool(meta.get("has_sum")), "mean_type": meta.get("mean_type", 0),
                "unit_of_measurement": meta.get("statistics_unit_of_measurement"), "unit_class": meta.get("unit_class")}})
    return fills, waiting, skipped


async def _written(ha, fill: dict) -> bool:
    first = int(datetime.fromisoformat(fill["stats"][0]["start"]).timestamp() * 1000)
    for _ in range(TRIES):
        rows = (await _hours(ha, [fill["id"]]))[fill["id"]]
        if rows and rows[0]["start"] <= first and len(rows) > len(fill["stats"]):
            return True
        await asyncio.sleep(PAUSE)
    return False


async def _run(args: argparse.Namespace, rep: Reporter) -> int:
    target = _target(HomeConfig.load(args.home), args.target)
    async with connect(target) as ha:
        fills, waiting, skipped = await make_plan(ha, args.cost, args.prices)
        for why in skipped:
            rep.line("skipped", why)
        for entity in waiting:
            rep.line("waiting", f"{entity} (its first hourly statistic is written after the next full hour)")
        for f in fills:
            rep.line("fill", f"{f['id']} from {f['source']}{f['note']} {len(f['stats'])} hours since {f['stats'][0]['start'][:10]}")
        if not fills:
            rep.line("nothing to fill")
            return rep.ok()
        digest = hashlib.sha256(json.dumps([[f["meta"], f["stats"]] for f in fills], sort_keys=True).encode()).hexdigest()[:12]
        rep.line("hash", digest)
        if args.plan:
            return rep.ok()
        await confirm_production(digest, args.confirm, args.target, rep.json_mode, "history")
        # One sensor is finished before the next begins, so a stop in between leaves at most one of them half done.
        for f in fills:
            for i in range(0, len(f["stats"]), CHUNK):
                await ha.call("recorder/import_statistics", metadata=f["meta"], stats=f["stats"][i:i + CHUNK])
            if not await _written(ha, f):
                raise DomosensoError(f"{f['id']}: the imported hours did not appear")
            first = f["stats"][0]
            if first.get("sum"):
                await ha.call("recorder/adjust_sum_statistics", statistic_id=f["id"], start_time=first["start"],
                              adjustment=-first["sum"], adjustment_unit_of_measurement=f["meta"]["unit_of_measurement"])
            rep.line("filled", f"{f['id']} {len(f['stats'])} hours")
    return rep.ok()


def run(args: argparse.Namespace, rep: Reporter) -> int:
    return asyncio.run(_run(args, rep))
