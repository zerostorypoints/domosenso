"""`domosenso recost <target> --from <day> --to <day> --plan | --apply`: what finished days cost, worked out again (SPEC-115).

A cost is counted at the price of its moment and never changes by itself. When a price was wrong (a supply described
wrongly, a tariff entered late), this command takes the hours of the days named: the change of the energy counter times
that hour's mean price. The price is that of the supply, now of another one (`--as`), or a list (`--prices`, as in
`history`). Then the rooms: the sum of their meters less those of other rooms behind them. The hours after keep what they
cost; their running sums move, so the first of them must be there: the last day is worked out from an hour after its end. An hour without a price is named and stays as it is.

How much of the kWh came from the sun goes the same way and in the same run, by the supply's share; a list of prices says nothing of it.

A price inside an hour is its mean, so a day worked out again may differ by a little from what was counted live. There is
no undo but a backup: make one first. What is about to be written is kept in `.domosenso/recost/<target>.json` until all
of it is: a run that was cut off is finished by the next one, before anything else.
"""
from __future__ import annotations

import argparse
import asyncio
import bisect
import hashlib
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from domosenso_cli import history
from domosenso_cli.cmd_deploy import _target, confirm_production, connect as _connect
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.report import Reporter

connect = _connect
HOUR = 3600_000
SMALL = 0.00005
COST, GREEN = "_cost", "_energy_green"
# Of each: what a supply says of a kWh, as a factor, and the word for an hour of which it said nothing.
KINDS = {COST: ("price", 1, "unpriced"), GREEN: ("green", 0.01, "unknown")}


async def _hours(ha, ids: list[str]) -> dict[str, list[dict]]:
    """Energy in kWh, whatever unit a person chose to see it in."""
    return await history._hours(ha, ids, {"energy": "kWh"})
KEPT = Path(".domosenso") / "recost"


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def add_arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("target", help="a target named in domosenso.yaml")
    parser.add_argument("--from", dest="first", required=True, metavar="DAY", help="the first day, as 2026-12-28")
    parser.add_argument("--to", dest="last", required=True, metavar="DAY", help="the last day, itself included; it must be over")
    parser.add_argument("--supply", help="only what hangs on this supply; all without it")
    parser.add_argument("--as", dest="priced_as", metavar="SUPPLY", help="take the prices of this supply instead of its own")
    parser.add_argument("--prices", type=Path, help="JSON list of {start (ISO time with zone), price per kWh} instead of a supply's prices")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--plan", action="store_true", help="show what would change; write nothing")
    mode.add_argument("--apply", action="store_true", help="write the costs")
    parser.add_argument("--confirm", metavar="HASH", help="the hash of the plan, instead of typing 'production'")


def _days(first: str, last: str, zone: ZoneInfo) -> tuple[int, int]:
    try:
        a, b = date.fromisoformat(first), date.fromisoformat(last)
    except ValueError as e:
        raise DomosensoError(f"--from and --to need days as 2026-12-28: {e}") from e
    if a > b:
        raise DomosensoError("--from is after --to")
    if b >= utcnow().astimezone(zone).date():
        raise DomosensoError(f"{last} is not over yet: only finished days can be worked out again")
    midnight = lambda d: int(datetime(d.year, d.month, d.day, tzinfo=zone).timestamp() * 1000)
    return midnight(a), midnight(b + timedelta(days=1))


def _sum_at(rows: list[dict], starts: list[int], at: int) -> float | None:
    i = bisect.bisect_right(starts, at) - 1
    return rows[i]["sum"] if i >= 0 else None


def _new_hours(rows: list[dict], span: tuple[int, int], change_of) -> tuple[list[dict], float]:
    """(the rows of the span with their new running sums, by how much the hours after them move). `change_of(before, start)`: the hour's new change, None to keep it."""
    out, moved = [], 0.0
    for before, r in zip(rows, rows[1:]):
        if not span[0] <= r["start"] < span[1]:
            continue
        change = change_of(before["start"], r["start"])
        if change is not None:
            moved += change - (r["sum"] - before["sum"])
        state = r.get("state")
        out.append({"start": history._iso(r["start"]), "sum": round(r["sum"] + moved, 6), "state": None if state is None else round(state + moved, 6)})
    return out, round(moved, 6)


def _kind(id: str) -> str:
    return next(kind for kind in KINDS if id.endswith(kind))


def _energy(id: str) -> str:
    return id.removesuffix(_kind(id)) + "_energy"


async def make_plan(ha, args) -> tuple[list[dict], list[tuple[str, str]]]:
    span = _days(args.first, args.last, ZoneInfo((await ha.call("get_config"))["time_zone"]))
    known = {m["statistic_id"]: m for m in await ha.call("recorder/list_statistic_ids")}
    things, rooms = {}, {}
    listed = history._prices(args.prices) if args.prices else None
    kinds = [COST] if listed else list(KINDS)
    for s in await ha.call("get_states"):
        a, id = s.get("attributes") or {}, s["entity_id"]
        if a.get("component") != "energy-meter" or id not in known or not any(id.endswith(kind) for kind in kinds):
            continue
        if a.get("supply"):
            things[id] = a
        elif id.startswith("sensor.energy_meter_area_"):
            rooms[id] = a
    chosen = sorted((id for id, a in things.items() if args.supply in (None, a["supply"])), key=lambda id: kinds.index(_kind(id)))
    price_ids = {} if listed else {id: f"sensor.energy_supply_{args.priced_as or things[id]['supply']}_{KINDS[_kind(id)][0]}" for id in chosen}
    ids = list(dict.fromkeys([*things, *rooms, *(_energy(id) for id in chosen), *price_ids.values()]))
    rows = {id: [r for r in got if r.get("sum") is not None or r.get("mean") is not None] for id, got in (await _hours(ha, ids)).items()}
    means = {id: {r["start"]: r["mean"] for r in rows[id] if r.get("mean") is not None} for id in price_ids.values()}
    silent: dict[tuple[str, str], set[int]] = {}

    def price_at(id: str, start: int) -> float | None:
        if listed:
            i = bisect.bisect_right(listed[0], start) - 1
            price = listed[1][i] if i >= 0 else None
        else:
            price = means[price_ids[id]].get(start)
        if price is None:
            silent.setdefault((KINDS[_kind(id)][2], str(args.prices) if listed else price_ids[id]), set()).add(start)
        return None if price is None else price * KINDS[_kind(id)][1]

    changed, plan = {}, []

    def note(id: str, new: list[dict], moved: float, old: list[dict]) -> None:
        before = next((r["sum"] for r in reversed(old) if r["start"] < span[0]), old[0]["sum"])
        was = {history._iso(r["start"]): r["sum"] for r in old}
        if any(abs(r["sum"] - was[r["start"]]) >= SMALL for r in new):
            meta, after = known[id], next((r for r in old if r["start"] >= span[1]), None)
            if after is None:
                raise DomosensoError(f"{id} has no hour after {args.last} yet: run this an hour later")
            plan.append({"id": id, "stats": new, "moved": moved, "after": {"start": after["start"], "sum": after["sum"]}, "was": was[new[-1]["start"]] - before, "now": new[-1]["sum"] - before, "meta": {
                "statistic_id": id, "source": "recorder", "name": None, "has_sum": True, "mean_type": meta.get("mean_type", 0),
                "unit_of_measurement": "kWh" if _kind(id) == GREEN else meta.get("statistics_unit_of_measurement"), "unit_class": meta.get("unit_class")}})

    for id in chosen:
        energy = rows[_energy(id)]
        starts = [r["start"] for r in energy]

        def change_of(before: int, start: int, id=id, energy=energy, starts=starts) -> float | None:
            a, b = _sum_at(energy, starts, before), _sum_at(energy, starts, start)
            if a is None or b is None:
                return None
            price = price_at(id, start)
            return None if price is None else max(0.0, b - a) * price
        new, moved = _new_hours(rows[id], span, change_of)
        if new:
            note(id, new, moved, rows[id])
            changed[id] = {int(datetime.fromisoformat(r["start"]).timestamp() * 1000): r["sum"] for r in new}
    for id, a in sorted(rooms.items()):
        members = [m for m in (a.get("memory") or {}).get("last") or {} if m in changed]
        if not members:
            continue
        sign = {m: 1 if things[m].get("area") == a.get("area") else -1 for m in members}
        old = {m: ([r["start"] for r in rows[m]], rows[m]) for m in members}

        def more(m: str, at: int) -> float:
            """How much more the member had cost at the end of that hour than was counted."""
            starts, was = old[m]
            i = bisect.bisect_right([s for s in starts if s < span[1]], at) - 1
            return changed[m][starts[i]] - was[i]["sum"] if i >= 0 and starts[i] in changed[m] else 0.0
        sums = {r["start"]: r["sum"] for r in rows[id]}

        def room_change(before: int, start: int, members=members, sign=sign, sums=sums) -> float:
            return sums[start] - sums[before] + sum(sign[m] * (more(m, start) - more(m, before)) for m in members)
        new, moved = _new_hours(rows[id], span, room_change)
        if new:
            note(id, new, moved, rows[id])
    return plan, [(word, f"{len(hours)} hours of {id} since {history._iso(min(hours))[:16]}") for (word, id), hours in sorted(silent.items())]


async def _says(ha, id: str, at: int, want: float) -> bool:
    """Whether the hour that begins at `at` comes to have the running sum `want`: Home Assistant writes in the background."""
    for _ in range(history.TRIES):
        if any(r["start"] == at and abs(r["sum"] - want) < SMALL for r in (await _hours(ha, [id]))[id]):
            return True
        await asyncio.sleep(history.PAUSE)
    return False


def _moves(change: dict) -> bool:
    return abs(change["moved"]) >= 2 * SMALL


def _keep(path: Path, plan: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_suffix(".new")
    new.write_text(json.dumps(plan))
    new.replace(path)


async def _unfinished(ha, path: Path) -> list[dict]:
    """What a run that was cut off had still to do. Its running sums are the whole truth only while nobody else moved them."""
    plan = [c for c in json.loads(path.read_text()) if c.get("step") != "done"]
    rows = await _hours(ha, [c["id"] for c in plan])
    for c in plan:
        at, was = c["after"]["start"], c["after"]["sum"]
        may = [was] + ([was + c["moved"]] if c.get("step") == "moving" else [])
        if not any(r["start"] == at and abs(r["sum"] - v) < SMALL for r in rows[c["id"]] for v in may):
            raise DomosensoError(f"{c['id']} was changed since an earlier recost was cut off. Restore the backup made before it, or delete {path} to leave the costs as they are")
    return plan


async def _write(ha, path: Path, plan: list[dict]) -> None:
    for c in plan:
        after = c["after"]
        if c.get("step") != "moving":
            for i in range(0, len(c["stats"]), history.CHUNK):
                await ha.call("recorder/import_statistics", metadata=c["meta"], stats=c["stats"][i:i + history.CHUNK])
            last = c["stats"][-1]
            if not await _says(ha, c["id"], int(datetime.fromisoformat(last["start"]).timestamp() * 1000), last["sum"]):
                raise DomosensoError(f"{c['id']}: the new hours did not appear; run the same again to finish it")
        # Moved twice would be wrong for good, so one that may have been sent is looked for first.
        if _moves(c) and not (c.get("step") == "moving" and await _says(ha, c["id"], after["start"], after["sum"] + c["moved"])):
            c["step"] = "moving"
            _keep(path, plan)
            await ha.call("recorder/adjust_sum_statistics", statistic_id=c["id"], start_time=history._iso(after["start"]),
                          adjustment=c["moved"], adjustment_unit_of_measurement=c["meta"]["unit_of_measurement"])
            if not await _says(ha, c["id"], after["start"], after["sum"] + c["moved"]):
                raise DomosensoError(f"{c['id']}: the hours after the new ones did not move; run the same again to finish it")
        c["step"] = "done"
        _keep(path, plan)
    path.unlink()


async def _run(args: argparse.Namespace, rep: Reporter) -> int:
    target = _target(HomeConfig.load(args.home), args.target)
    async with connect(target) as ha:
        path = args.home / KEPT / f"{target.name}.json"
        if path.exists():
            plan, silent = await _unfinished(ha, path), []
            rep.line("unfinished", "an earlier recost was cut off; this is the rest of it")
            if not plan:
                path.unlink()
        else:
            plan, silent = await make_plan(ha, args)
        for word, text in silent:
            rep.line(word, text)
        for c in plan:
            rep.line("recost", f"{c['id']} {len(c['stats'])} hours {c['was']:.2f} -> {c['now']:.2f} {c['meta']['unit_of_measurement']}")
        if not plan:
            rep.line("nothing to change")
            return rep.ok()
        digest = hashlib.sha256(json.dumps([[c["meta"], c["stats"], c["moved"], c["after"]] for c in plan], sort_keys=True).encode()).hexdigest()[:12]
        rep.line("hash", digest)
        if args.plan:
            return rep.ok()
        await confirm_production(digest, args.confirm, args.target, rep.json_mode, "recost")
        _keep(path, plan)
        await _write(ha, path, plan)
        for c in plan:
            rep.line("recosted", c["id"])
    return rep.ok()


def run(args: argparse.Namespace, rep: Reporter) -> int:
    return asyncio.run(_run(args, rep))
