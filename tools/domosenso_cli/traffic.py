"""`domosenso traffic` (SPEC-071 C): which entities load a running Home Assistant, whether each is recorded,
who reads it, the recorder's queue and the backups, and what to do about each busy entity.

Read-only: one `state_changed` subscription for `--seconds`, then registry, `recorder/info`, `backup/info`,
`search/related` and (outside a home) `history/history_during_period` reads. Nothing is written.
"""
from __future__ import annotations

import argparse
import asyncio
import re
import time
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from domosenso_cli import recommend, recorder
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HOME_FILE, HomeConfig
from domosenso_cli.lock import Lock
from domosenso_cli.report import Reporter

LIVE_READER_TYPES = ("automation", "script", "scene", "group")
_DIGITS = re.compile(r"\d+")
_clock = time.monotonic


def _now() -> datetime:
    return datetime.now(timezone.utc)


def add_arguments(parser: argparse.ArgumentParser) -> None:
    recommend.add_ha_arguments(parser, required=True)
    parser.add_argument("--seconds", type=float, default=60, help="how long to count state changes (default 60)")
    parser.add_argument("--top", type=int, default=25, help="entities, families and devices listed (default 25)")
    parser.add_argument("--min-rate", type=float, default=0.2,
                        help="changes per second from which an entity gets advice (default 0.2)")


def family(entity_id: str) -> str:
    """The entity id with every digit run replaced by `?`: the radar's nine gates are one family."""
    return _DIGITS.sub("?", entity_id)


def advise(rate: float, *, recorded: bool, history_read: bool, readers: int, platform: str | None,
           device: str | None, family: str, min_rate: float) -> str | None:
    """SPEC-071 C's rules, in order: keep what history readers need; exclude from history what only live
    readers (or none) use; limit at the source an ESPHome entity nobody reads; otherwise nothing."""
    if rate < min_rate:
        return None
    if history_read:
        return "keep"
    if recorded:
        return f"exclude from history {family}"
    if readers == 0 and platform == "esphome":
        return f"limit at source on {device or 'its device'}"
    return None


async def sample(ha, seconds: float) -> Counter:
    """`state_changed` events per entity over `seconds`."""
    counts: Counter = Counter()
    subscription = await ha.subscribe("state_changed")
    deadline = _clock() + seconds
    while (left := deadline - _clock()) > 0:
        event = await ha.next_event(subscription, left)
        if event is None:
            break
        entity = (event.get("data") or {}).get("entity_id")
        if entity:
            counts[entity] += 1
    return counts


def occurrences(home: HomeConfig) -> dict[str, list[str]]:
    """Entity id -> the files that name it: YAML under config_dir (not www/) and the components' inputs.
    These read the state; whether they need its history is the recorder check's business."""
    found: dict[str, list[str]] = {}
    files = list(recorder._config_files(home)) + [c.inputs for c in home.components.values() if c.inputs.is_file()]
    for path in files:
        rel = path.relative_to(home.root).as_posix() if path.is_relative_to(home.root) else str(path)
        for entity in sorted(recorder.entity_ids(recorder._read_yaml(path))):
            if rel not in found.setdefault(entity, []):
                found[entity].append(rel)
    return found


def size(n: float) -> str:
    if n <= 0:
        return "0 B"
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if n < 1000 or unit == "TB":
            return f"{n:.0f} B" if unit == "B" else f"{n:.1f} {unit}"
        n /= 1000
    return f"{n:.1f} TB"


def _backup_size(backup: dict) -> int:
    if isinstance(backup.get("size"), (int, float)):
        return int(backup["size"])
    agents = backup.get("agents") or {}
    return max((int(a.get("size") or 0) for a in agents.values() if isinstance(a, dict)), default=0)


@dataclass
class _Entity:
    id: str
    rate: float
    recorded: bool
    readers: int
    advice: str | None
    rule: str | None


async def _optional(ha, kind: str, **fields):
    try:
        return await ha.call(kind, **fields)
    except DomosensoError:
        return None


async def report(ha, home: HomeConfig | None, lock: Lock | None, seconds: float, top: int, min_rate: float,
                 rep: Reporter) -> None:
    policy = recorder.load(home) if home else None
    rules: list[recorder.Rule] = []
    history_read: set[str] = set()
    static: dict[str, list[str]] = {}
    if home:
        rules = (policy.rules if policy else []) + recorder.managed_rules(home, lock)[0]
        history_read = set(recorder.readers(home)) | {e for e, _ in (policy.keep if policy else [])}
        static = occurrences(home)
    async with ha:
        start = await _optional(ha, "recorder/info") or {}
        counts = await sample(ha, seconds)
        end = await _optional(ha, "recorder/info") or {}
        backups = await _optional(ha, "backup/info")
        registry = {e["entity_id"]: e for e in await _optional(ha, "config/entity_registry/list") or []}
        devices = {d["id"]: d.get("name_by_user") or d.get("name") or d["id"]
                   for d in await _optional(ha, "config/device_registry/list") or []}
        ranked = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
        search_loaded = True
        rows: list[_Entity] = []
        for entity, n in ranked[:top]:
            rate = n / seconds
            live = 0
            if search_loaded:
                try:
                    related = await ha.call("search/related", item_type="entity", item_id=entity) or {}
                    live = sum(len(related.get(kind) or []) for kind in LIVE_READER_TYPES)
                except DomosensoError:
                    search_loaded = False
            hits = recorder.match(entity, rules) if home else []
            if home:
                recorded = not hits
            else:
                since = (_now() - timedelta(hours=1)).isoformat()
                history = await _optional(ha, "history/history_during_period", start_time=since, entity_ids=[entity],
                                           minimal_response=True, no_attributes=True,
                                           include_start_time_state=False) or {}
                recorded = bool(history.get(entity))
            entry = registry.get(entity) or {}
            readers = len(static.get(entity, [])) + live
            advice = advise(rate, recorded=recorded, history_read=entity in history_read, readers=readers,
                            platform=entry.get("platform"), device=devices.get(entry.get("device_id")),
                            family=family(entity), min_rate=min_rate)
            rows.append(_Entity(entity, rate, recorded, readers, advice,
                                f"{hits[0].pattern} ({hits[0].source})" if hits else None))
    rep.line("total", f"{sum(counts.values()) / seconds:.2f}/s", str(len(counts)), "entities")
    for row in rows:
        rep.line("entity", row.id, f"{row.rate:.2f}/s", "recorded" if row.recorded else "excluded",
                 f"readers={row.readers}", row.advice or "-")
        rep.data.append({"entity": row.id, "rate": row.rate, "recorded": row.recorded, "readers": row.readers,
                         "advice": row.advice, "excluded_by": row.rule})
    # In a home the policy decides every counted entity; outside one only the listed entities were checked.
    recorded_of = ({entity: not recorder.match(entity, rules) for entity in counts} if home
                   else {row.id: row.recorded for row in rows})
    families: dict[str, list[str]] = {}
    for entity in counts:
        families.setdefault(family(entity), []).append(entity)
    for name, members in sorted(families.items(), key=lambda kv: (-sum(counts[e] for e in kv[1]), kv[0]))[:top]:
        states = {recorded_of[e] for e in members if e in recorded_of}
        status = "mixed" if len(states) > 1 else {frozenset({True}): "recorded", frozenset({False}): "excluded"}.get(
            frozenset(states), "-")
        rep.line("family", name, str(len(members)), f"{sum(counts[e] for e in members) / seconds:.2f}/s", status)
    by_device: Counter = Counter()
    integration: dict[str, str] = {}
    for entity, n in counts.items():
        entry = registry.get(entity) or {}
        if entry.get("device_id"):
            name = devices.get(entry["device_id"], entry["device_id"])
            by_device[name] += n
            integration.setdefault(name, entry.get("platform") or "-")
    for name, n in sorted(by_device.items(), key=lambda kv: (-kv[1], kv[0]))[:top]:
        rep.line("device", name, integration[name], f"{n / seconds:.2f}/s")
    if start or end:
        b0, b1 = start.get("backlog", 0) or 0, end.get("backlog", 0) or 0
        rep.line("recorder", "backlog", str(b0), "->", str(b1), f"({(b1 - b0) / seconds:.2f}/s)",
                 f"recording={str(bool(end.get('recording', start.get('recording')))).lower()}")
    recent = []
    if isinstance(backups, dict):
        if backups.get("state") not in (None, "idle"):
            rep.line("backup", "in progress", str(backups.get("state")))
        cutoff = _now() - timedelta(hours=24)
        for backup in sorted(backups.get("backups") or [], key=lambda b: str(b.get("date"))):
            try:
                when = datetime.fromisoformat(str(backup.get("date")))
            except ValueError:
                continue
            if when >= cutoff:
                recent.append(backup)
                rep.line("backup", str(backup.get("date")), size(_backup_size(backup)), str(backup.get("name") or "-"))
    rep.line("backups", "24h", str(len(recent)), size(sum(_backup_size(b) for b in recent)))
    if not search_loaded:
        rep.line("consumers", "live", "unchecked", "(search not loaded)")


def run(args: argparse.Namespace, rep: Reporter) -> int:
    in_home = (args.home / HOME_FILE).exists()
    home = HomeConfig.load(args.home) if in_home else None
    lock = Lock.load(home.root) if home else None
    if not in_home:
        rep.line("home", "none", "(policy and file readers skipped)")
    asyncio.run(report(recommend.open_ha(args), home, lock, args.seconds, args.top, args.min_rate, rep))
    return rep.ok()
