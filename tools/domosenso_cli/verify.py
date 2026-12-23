"""`domosenso verify <target> --baseline <snapshot> [--day-after] [--settle <seconds>] [--no-wait]`: a
running home checked against a baseline.

SPEC-002 section 3.4. Run right after a restart, again after 10 minutes, and with `--day-after` the
next morning. Every automation and script loaded in the baseline is loaded, with the same on / off;
no entity defined in files that had a value is unavailable or unknown (except `after_restart: unknown` entries of
`domosenso/equivalence.yaml`, and then only `unknown`, and a scene the home's files make with
`scene.create`, which a restart removes); no ERROR in the system log from
configuration, templates, automations or scripts; every resource answers 200 and no two share a file
name; each kiosk profile has the language of the dashboards `configuration.yaml` loads; every entry of
`domosenso/silent.yaml` passes (`triggered_within` and `entity_fresh` only with `--day-after`); with
the home's index of notice kinds (SPEC-077), every producer it names exists and lists notices whose kind
and class the index has, and `sensor.domosenso_notice_kinds` carries the rendered kinds and revisions.
After a rollback the index is the one put back on the target, not the home's, which still has what
was taken back.
Read-only, like `snapshot`.

SPEC-055: nothing is read before Home Assistant reports `state: RUNNING` (`wait running <seconds>`
when that took a wait), and an entity that is `unknown` or `unavailable` gets the settle window to
come back before it counts (`settled <n> after <seconds>`): `--settle <seconds>`, by default
`SETTLE_S` when the target's deploy record is younger than that and 0 otherwise. `--no-wait` prints
`pending <part> <id>` for such an entity instead of waiting and ends `FAIL <n> pending`.
"""
from __future__ import annotations

import argparse
import asyncio
import posixpath
import re
import time
from fnmatch import fnmatchcase
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from domosenso_cli.cmd_home import _named_dashboard_files
from domosenso_cli.compare import EQUIVALENCE_FILE, Diff, report
from domosenso_cli.deploy import DEPLOY_ID, LOCAL_DEPLOYS, put_back, read_record, wait_for_api
from domosenso_cli.errors import DomosensoError
from domosenso_cli.ha_api import HA
from domosenso_cli.home import HomeConfig, Target
from domosenso_cli.notices_index import KINDS, parse_kinds, producer, rendered_kinds
from domosenso_cli.report import Reporter
from domosenso_cli.schema import load_validated
from domosenso_cli.snapshot import _state_class, build, load, pick_target, read_raw, target_profiles
from domosenso_cli.targets import open_target

SILENT_FILE = Path("domosenso") / "silent.yaml"
# **(inference)** The loggers an error of the home's own configuration comes from: config validation,
# setup, templates, automations, scripts, the YAML-defined helpers and Lovelace. Integration errors
# (a bridge that does not answer) are not the home's files and are left out.
LOG_SOURCES = (
    "homeassistant.config", "homeassistant.setup", "homeassistant.helpers.template",
    "homeassistant.helpers.config_validation", "homeassistant.helpers.script",
    "homeassistant.components.automation", "homeassistant.components.script",
    "homeassistant.components.template", "homeassistant.components.lovelace",
)
# `scene_id: <id>` of a `scene.create` action. Home Assistant gives such a scene no registry entry and
# no `id` attribute, like a YAML scene without an id, so only the home's files tell the two apart. A
# templated scene_id is not matched: that scene still counts as one from files.
SCENE_ID = re.compile(r"^\s*scene_id:\s*[\"']?([a-z0-9_]+)[\"']?\s*(?:#.*)?$", re.MULTILINE)
LANG_FILE = re.compile(r"\.([a-z]{2})\.ya?ml$")
# The settle window after a deploy. The first outside install saw entities come back 1 to 5 minutes
# after a restart (#49); 180 s is SPEC-055's default, `--settle` is for a home that needs longer.
SETTLE_S = 180
SETTLE_POLL_S = 5
# What a restart leaves behind for a while. An entity that is gone ("missing") is not waited for.
SETTLING = ("unknown", "unavailable")
# The time the waits take is read through these two, so a test can replace them.
_clock = time.monotonic
_sleep = asyncio.sleep


@dataclass
class Waits:
    """What the waits did: seconds until RUNNING, the entities that came back and when the last did,
    and with `--no-wait` the ones that were not waited for."""
    running_s: float = 0.0
    settled: list[str] = field(default_factory=list)
    settled_s: float = 0.0
    pending: list[Diff] = field(default_factory=list)


def _runnables(part: str, base: dict, now: dict, compare_state: bool = True) -> list[Diff]:
    """Loaded or not, and for automations their on/off (a switched-off automation is a failure). A
    script's on/off only says whether it is running right now, so scripts are checked for loading
    only, as `compare` does."""
    out = []
    for eid, was in sorted(base.items()):
        if not was["loaded"]:
            continue
        cur = now.get(eid)
        if cur is None or not cur["loaded"]:
            out.append(Diff(part, eid, "not-loaded", "missing" if cur is None else f"state {cur['state']}"))
        elif compare_state and cur["state"] != was["state"]:
            out.append(Diff(part, eid, "state-changed", f"{was['state']} → {cur['state']}"))
    return out


def _created_scenes(config_dir: Path) -> set[str]:
    """The scenes the home's own files create at run time (`scene.create`), as entity ids."""
    return {f"scene.{m}" for path in sorted(config_dir.rglob("*.yaml")) if path.is_file()
            for m in SCENE_ID.findall(path.read_text(errors="replace"))}


def _entities(base: dict, now: dict, may_be_unknown: set[str], created: set[str] = frozenset()) -> list[Diff]:
    out = []
    for eid, was in sorted(base.items()):
        if was["state_class"] != "available" or eid.split(".", 1)[0] in ("automation", "script"):
            continue  # automations and scripts are checked as such above
        if not was.get("from_files", True):
            continue  # a deploy changes files only; an integration's device going away is the house
        cur = now.get(eid)
        if cur is None and eid in created and was.get("unique_id") is None:
            continue  # made by scene.create; it lives in memory until the next restart
        if cur is None:
            out.append(Diff("entities", eid, "newly-unavailable", "missing"))
        elif cur["state_class"] == "unknown" and any(fnmatchcase(eid, pattern) for pattern in may_be_unknown):
            continue
        elif cur["state_class"] != "available":
            out.append(Diff("entities", eid, "newly-unavailable", cur["state_class"]))
    return out


def _log(errors: list[dict]) -> list[Diff]:
    out = []
    for entry in errors:
        name = entry.get("name") or ""
        if not any(name == src or name.startswith(src + ".") for src in LOG_SOURCES):
            continue
        message = entry.get("message")
        first = message[0] if isinstance(message, list) and message else str(message or "")
        out.append(Diff("log", name, "log-error", first.splitlines()[0] if first else ""))
    return out


async def _resources(ha: HA, resources: list[dict]) -> list[Diff]:
    out = []
    by_name: dict[str, list[str]] = {}
    for r in resources:
        url = r["url_no_query"]
        by_name.setdefault(posixpath.basename(url), []).append(url)
        if url.startswith("/"):  # served by this Home Assistant; a CDN URL is not ours to probe
            status = await ha.http_status(url)
            if status != 200:
                out.append(Diff("resources", url, "resource-missing", f"HTTP {status}"))
    for name, urls in sorted(by_name.items()):
        if len(urls) > 1:
            out.append(Diff("resources", name, "resource-duplicate", ", ".join(sorted(urls))))
    return out


def _profiles(home: HomeConfig, profiles: dict[str, dict]) -> list[Diff]:
    if not profiles:
        return []
    sink = Reporter(json_mode=True)  # collects the `unchecked` lines instead of printing them
    files = _named_dashboard_files(home, sink)
    if files is None:
        return [Diff("profiles", name, "profile-language", "unchecked: " + " ".join(sink.lines[-1][1:]))
                for name in sorted(profiles)]
    langs = {f: m.group(1) for f in sorted(files) if (m := LANG_FILE.search(f))}
    if not langs:
        return []
    out = []
    loaded = ", ".join(f"{f} ({lang})" for f, lang in langs.items())
    for name, profile in sorted(profiles.items()):
        language = profile.get("language")
        if language is None:
            out.append(Diff("profiles", name, "profile-language", f"no language in the profile; dashboards {loaded}"))
        elif language not in langs.values():
            out.append(Diff("profiles", name, "profile-language", f"profile {language}; dashboards {loaded}"))
    return out


def _time(value) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        t = datetime.fromisoformat(value)
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def _hours(now: datetime, then: datetime) -> float:
    return (now - then).total_seconds() / 3600


def _silent(entries: list[dict], current: dict, states: dict[str, dict], day_after: bool, now: datetime) -> list[Diff]:
    out = []
    for entry in entries:
        eid = entry["entity"]
        runnable = current["automations"].get(eid) or current["scripts"].get(eid)
        for check in entry["checks"]:
            failed = None
            if check == "loaded_on":
                if runnable is None or not runnable["loaded"]:
                    failed = f"loaded_on: {'missing' if runnable is None else 'not loaded'}"
                elif eid.startswith("automation.") and runnable["state"] != "on":
                    failed = f"loaded_on: state {runnable['state']}"
            elif "triggered_within" in check and day_after:
                hours = check["triggered_within"]
                last = _time((runnable or {}).get("last_triggered"))
                if last is None:
                    failed = f"triggered_within {hours:g} h: never triggered"
                elif _hours(now, last) > hours:
                    failed = f"triggered_within {hours:g} h: last triggered {last.isoformat()} ({_hours(now, last):.1f} h ago)"
            elif "entity_fresh" in check and day_after:
                sensor, max_age = check["entity_fresh"]["entity"], check["entity_fresh"]["max_age"]
                state = states.get(sensor)
                # A sensor whose value is a time (a backup's) is as old as that time; any other, as its last update.
                then = (_time(state.get("state")) or _time(state.get("last_updated"))) if state else None
                if then is None:
                    failed = f"entity_fresh {sensor}: {'missing' if state is None else 'no time to measure'}"
                elif _hours(now, then) > max_age:
                    failed = f"entity_fresh {sensor} {max_age:g} h: {_hours(now, then):.1f} h old"
            if failed:
                out.append(Diff("silent", eid, "silent-failed", failed))
    return out


def restored_kinds(home: HomeConfig, target: Target) -> dict[str, dict] | None:
    """The kinds a target runs again after its newest deploy was put back, from its own `kinds.json`
    ({} when it has none); None when no deploy was put back, and when the target's index cannot be
    read or is lost: then the home's rendered index is what the target should run."""
    if not (home.root / LOCAL_DEPLOYS / target.name).is_dir():
        return None
    try:
        io = open_target(target)
        record = read_record(io)
        last = record.get("deploy_id") if record else None
        if record and not (isinstance(last, str) and DEPLOY_ID.match(last)):
            return None
        if not put_back(home, target.name, last):
            return None
        data = io.read(KINDS)
    except DomosensoError:
        return None
    if data is None:  # lost, when the record says a deploy wrote it: not a target without notices
        return None if record and KINDS in record["files"] else {}
    return parse_kinds(data)


def _notices(home: HomeConfig, states: dict[str, dict],
             restored: dict[str, dict] | None = None) -> tuple[list[Diff], int]:
    """SPEC-077: the running producers and index against the home's rendered index of kinds, and how many
    producers were checked. A home without an index has nothing to compare; one whose `kinds.json` is
    there but does not read as an index is reported. `restored` stands in for the home's index after a
    rollback (`restored_kinds`): the home's still has the component that was taken back."""
    running = ((states.get("sensor.domosenso_notice_kinds") or {}).get("attributes") or {}).get("kinds")
    index = rendered_kinds(home) if restored is None else restored
    if index is None:
        path = home.config_dir / KINDS
        if path.exists():
            rel = path.relative_to(home.root).as_posix() if path.is_relative_to(home.root) else str(path)
            return [Diff("notices", rel, "index-unreadable", "index unreadable: run domosenso render")], 0
        return [], 0
    if not index and not (restored is not None and running):  # running: the rollback's restart did not happen
        return [], 0
    out = []
    producers = sorted({producer(k["component"]) for k in index.values()
                        if isinstance(k, dict) and isinstance(k.get("component"), str)})
    for eid in producers:
        state = states.get(eid)
        if state is None:
            out.append(Diff("notices", eid, "producer-missing", "does not exist in Home Assistant"))
            continue
        if state.get("state") in ("unavailable", "unknown"):
            out.append(Diff("notices", eid, "producer-unavailable", "unavailable"))
            continue
        notices = (state.get("attributes") or {}).get("notices")
        if not isinstance(notices, list):
            out.append(Diff("notices", eid, "notices-not-a-list", "no notices list"))
            continue
        for notice in notices:
            kind = notice.get("kind") if isinstance(notice, dict) else None
            if not isinstance(kind, str):
                out.append(Diff("notices", eid, "notice-without-kind", "notice without a kind"))
                continue
            name = notice.get("id") if notice.get("id") is not None else "?"
            if kind not in index:
                out.append(Diff("notices", eid, "kind-not-in-index", f"{name}: kind {kind} not in the index"))
            elif notice.get("class") != index[kind].get("class"):
                out.append(Diff("notices", eid, "class-differs",
                                f"{name}: class {notice.get('class')}, index says {index[kind].get('class')}"))
    rendered = {kid: k.get("revision") if isinstance(k, dict) else None for kid, k in index.items()}
    if not isinstance(running, dict) or {kid: k.get("revision") if isinstance(k, dict) else None
                                         for kid, k in running.items()} != rendered:
        out.append(Diff("notices", "sensor.domosenso_notice_kinds", "index-differs",
                        "index in Home Assistant differs from the rendered one: deploy" if restored is None else
                        "index in Home Assistant differs from the one put back on the target: "
                        "restart Home Assistant"))
    return out, len(producers)


def _entries(home: HomeConfig, rel: Path, schema: str) -> list[dict]:
    data = load_validated(home.root / rel, schema, missing_ok=True)
    return list((data or {}).get("entries") or [])


def _may_be_unknown(home: HomeConfig) -> set[str]:
    return {e["id"] for e in _entries(home, EQUIVALENCE_FILE, "equivalence") if e.get("after_restart") == "unknown"}


async def check(
    ha: HA, baseline: dict, home: HomeConfig, day_after: bool,
    kiosk_profiles: dict[str, dict] | None = None, now: datetime | None = None,
    restored: dict[str, dict] | None = None,
) -> tuple[list[Diff], dict[str, int]]:
    """The failures and, per part, how many things were checked."""
    now = now or datetime.now(timezone.utc)
    may_be_unknown = _may_be_unknown(home)
    silent = _entries(home, SILENT_FILE, "silent")
    raw = await read_raw(ha)
    current = build(raw, kiosk_profiles)
    states = {s["entity_id"]: s for s in raw["states"]}
    notices, notices_checked = _notices(home, states, restored)
    diffs = [
        *_runnables("automations", baseline["automations"], current["automations"]),
        *_runnables("scripts", baseline["scripts"], current["scripts"], compare_state=False),
        *_entities(baseline["entities"], current["entities"], may_be_unknown, _created_scenes(home.config_dir)),
        *_log(current["errors"]),
        *await _resources(ha, current["resources"]),
        *_profiles(home, current["profiles"]),
        *_silent(silent, current, states, day_after, now),
        *notices,
    ]
    sizes = {
        "automations": sum(1 for a in baseline["automations"].values() if a["loaded"]),
        "scripts": sum(1 for s in baseline["scripts"].values() if s["loaded"]),
        "entities": sum(1 for e in baseline["entities"].values() if e["state_class"] == "available"),
        "log": len(current["errors"]),
        "resources": len(current["resources"]),
        "profiles": len(current["profiles"]),
        "silent": len(silent),
        "notices": notices_checked,
    }
    return diffs, sizes


async def verify(
    ha: HA, baseline: dict, home: HomeConfig, day_after: bool,
    kiosk_profiles: dict[str, dict] | None = None, now: datetime | None = None,
) -> list[Diff]:
    return (await check(ha, baseline, home, day_after, kiosk_profiles, now))[0]


async def settle(ha: HA, baseline: dict, home: HomeConfig, diffs: list[Diff], window: float, waits: Waits,
                 wait: bool = True) -> list[Diff]:
    """`diffs` after the settle window: an entity that had a value in the baseline and is `unknown`
    or `unavailable` is read again every `SETTLE_POLL_S` until it has a value or `window` is over.
    Only `/api/states` is read again. Without `wait` such an entity goes to `waits.pending` instead."""
    first = {d.id: d for d in diffs if d.kind == "newly-unavailable" and d.detail in SETTLING}
    if not first or window <= 0:
        return diffs
    if not wait:
        waits.pending = [Diff(d.part, d.id, "pending") for d in first.values()]
        return [d for d in diffs if first.get(d.id) is not d]
    may_be_unknown = _may_be_unknown(home)
    created = _created_scenes(home.config_dir)
    waiting = dict(first)
    start = _clock()
    while waiting and (left := window - (_clock() - start)) > 0:
        await _sleep(min(SETTLE_POLL_S, left))
        states = {s["entity_id"]: s for s in await ha.rest_get("/api/states")}
        now = {eid: {"state_class": _state_class(states[eid].get("state"))} for eid in waiting if eid in states}
        still = {d.id: d for d in _entities({eid: baseline["entities"][eid] for eid in waiting}, now, may_be_unknown, created)}
        if len(still) < len(waiting):
            waits.settled += sorted(set(waiting) - set(still))
            waits.settled_s = _clock() - start
        waiting = still
    # In the order `check` gave them, each with what it was at the last read.
    return [waiting[d.id] if first.get(d.id) is d else d for d in diffs if first.get(d.id) is not d or d.id in waiting]


def add_arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("target", help="a target declared in domosenso.yaml")
    parser.add_argument("--baseline", type=Path, required=True, metavar="<snapshot>",
                        help="the snapshot taken before the change")
    parser.add_argument("--day-after", action="store_true",
                        help="also check triggered_within and entity_fresh of silent.yaml")
    parser.add_argument("--settle", type=float, metavar="<seconds>",
                        help="how long an entity that is unknown or unavailable may take to come back "
                             f"(default: {SETTLE_S} when the target's last deploy is younger than that, else 0)")
    parser.add_argument("--no-wait", action="store_true",
                        help="print `pending <part> <id>` for such an entity instead of waiting")


def default_settle(target: Target) -> float:
    """`SETTLE_S` when the target's deploy record (`.domosenso/deployed.json`) names a deploy that
    began less than `SETTLE_S` ago, else 0: a verify long after the restart has nothing to wait for.
    The id is the only time the record has, and it is the deploy's start, so a deploy that itself
    took longer gets no window by default. A record that cannot be read gives 0 as well: verify
    passed without one before, and must not fail for it now."""
    try:
        deploy_id = (read_record(open_target(target)) or {}).get("deploy_id")
    except DomosensoError:
        return 0
    if not isinstance(deploy_id, str) or not DEPLOY_ID.match(deploy_id):
        return 0
    began = datetime.strptime(deploy_id, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
    return SETTLE_S if abs((datetime.now(timezone.utc) - began).total_seconds()) < SETTLE_S else 0


async def _run(home: HomeConfig, target: Target, baseline: dict, day_after: bool, window: float, wait: bool,
               rep: Reporter):
    waits = Waits()
    async with HA.for_target(target) as ha:
        waits.running_s = await wait_for_api(ha, clock=_clock, sleep=_sleep)
        if waits.running_s:
            rep.line("wait", "running", f"{waits.running_s:.0f}")
        diffs, sizes = await check(ha, baseline, home, day_after, await target_profiles(home, target, ha),
                                   restored=restored_kinds(home, target))
        diffs = await settle(ha, baseline, home, diffs, window, waits, wait)
    if waits.settled:
        rep.line("settled", str(len(waits.settled)), "after", f"{waits.settled_s:.0f}")
    return diffs, sizes, waits


def run(args: argparse.Namespace, rep: Reporter) -> int:
    home = HomeConfig.load(args.home)
    baseline = load(args.baseline)
    target = pick_target(home, args.target)
    window = default_settle(target) if args.settle is None else args.settle
    diffs, sizes, waits = asyncio.run(_run(home, target, baseline, args.day_after, window, not args.no_wait, rep))
    rep.data.append({
        "failed": [asdict(d) for d in diffs],
        "settled": waits.settled,
        "pending": [asdict(d) for d in waits.pending],
        "wait_running_s": round(waits.running_s),
        "settled_after_s": round(waits.settled_s),
    })
    report(rep, sizes, [*diffs, *waits.pending], [])
    if diffs:
        return rep.fail(f"not verified: {len(diffs)} failed")
    if waits.pending:
        return rep.fail(f"{len(waits.pending)} pending")
    rep.line("verified")
    return rep.ok()
