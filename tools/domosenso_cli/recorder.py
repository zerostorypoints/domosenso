"""The home's recorder policy (SPEC-071): rule files named by `recorder:` in `domosenso.yaml`, merged in
order into `<config_dir>/packages/domosenso_recorder.yaml`, an ordinary Home Assistant recorder package.

Several instances of one home (a server and a wall tablet, each with its own `domosenso.yaml`) share a
rule file by naming it. A rule file may sit above the home root, never outside the git repository: the
deploy carries only the rendered package, so a rule must be reviewable with the change that uses it.
"""
from __future__ import annotations

import fnmatch
import json
import re
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

import yaml

from domosenso_cli import notices_index
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.lock import Lock
from domosenso_cli.schema import load_validated

PACKAGE = "packages/domosenso_recorder.yaml"  # under config_dir
STAMP = "# Rendered by Domosenso from domosenso.yaml (recorder) — do not edit\n"
KINDS = ("entity_globs", "entities", "domains", "event_types")
# Written unquoted only when it starts with a letter or digit: a leading `*`, `?`, `!`, `[` or `-`
# means something else to YAML.
_PLAIN = re.compile(r"^[a-z0-9][a-z0-9_.*?\[\]!-]*$")
_ENTITY = re.compile(r"^([a-z_]+)\.[a-z0-9_]+$")
SCALARS = ("purge_keep_days", "commit_interval", "auto_purge", "auto_repack", "db_url", "db_max_retries",
           "db_retry_wait", "keep_days")
# The entity domains of Home Assistant's core platforms: a string in a component's inputs that looks
# like `<one of these>.<object id>` is an entity the component reads.
ENTITY_DOMAINS = frozenset({
    "air_quality", "alarm_control_panel", "automation", "binary_sensor", "button", "calendar", "camera",
    "climate", "conversation", "counter", "cover", "date", "datetime", "device_tracker", "event", "fan",
    "group", "humidifier", "image", "input_boolean", "input_button", "input_datetime", "input_number",
    "input_select", "input_text", "lawn_mower", "light", "lock", "media_player", "notify", "number",
    "person", "remote", "scene", "schedule", "script", "select", "sensor", "siren", "stt", "sun", "switch",
    "text", "time", "timer", "todo", "tts", "update", "vacuum", "valve", "wake_word", "water_heater",
    "weather", "zone",
})
# Sensor platforms and cards that draw on recorded history (SPEC-071 B).
HISTORY_PLATFORMS = frozenset({"statistics", "history_stats", "derivative", "trend", "filter", "utility_meter",
                               "integration"})
HISTORY_CARDS = frozenset({"history-graph", "statistics-graph"})
_SKIP_DIRS = {"www", ".storage", "custom_components", "deps", "tts", "blueprints"}


@dataclass(frozen=True)
class Rule:
    kind: str  # one of KINDS
    pattern: str
    source: str  # the rule file as domosenso.yaml names it, "component <id>", or "notices index"


@dataclass
class Policy:
    rules: list[Rule] = field(default_factory=list)
    keep: list[tuple[str, str]] = field(default_factory=list)  # (entity id, source)
    unrecorded_ok: set[str] = field(default_factory=set)
    purge_keep_days: int | None = None
    commit_interval: int | None = None
    dups: list[tuple[Rule, Rule]] = field(default_factory=list)  # (repeat, the first occurrence)


def match(entity_id: str, rules: list[Rule]) -> list[Rule]:
    """The rules that keep `entity_id` out of the recorder, as Home Assistant's entity filter decides:
    an exact id, the domain before the dot, or an fnmatch glob on the whole id, case-sensitive."""
    domain = entity_id.split(".", 1)[0]
    found = []
    for rule in rules:
        if rule.kind == "entities" and rule.pattern == entity_id:
            found.append(rule)
        elif rule.kind == "domains" and rule.pattern == domain:
            found.append(rule)
        elif rule.kind == "entity_globs" and fnmatch.fnmatchcase(entity_id, rule.pattern):
            found.append(rule)
    return found


def _repository(root: Path) -> Path:
    try:
        out = subprocess.run(["git", "-C", str(root), "rev-parse", "--show-toplevel"],
                             capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError) as exc:
        raise DomosensoError(f"recorder rules need the home in a git repository: {root}") from exc
    return Path(out).resolve()


def _read_rules(path: Path, rel: str) -> dict:
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8")) if path.is_file() else None
    except (yaml.YAMLError, UnicodeDecodeError) as exc:
        raise DomosensoError(f"recorder rule {rel}: not valid YAML: {exc}") from exc
    if not path.is_file():
        raise DomosensoError(f"recorder rule {rel}: not found")
    if raw is None:
        return {}
    if isinstance(raw, dict) and "include" in raw:
        raise DomosensoError(f"recorder rule {rel}: include is not supported, exclusions only (SPEC-071)")
    try:
        return load_validated(path, "recorder-rules")
    except DomosensoError as exc:
        raise DomosensoError(f"recorder rule {rel}: {exc}") from exc


def load(home: HomeConfig) -> Policy | None:
    """The merged policy, or None when `domosenso.yaml` has no `recorder:`."""
    if home.recorder is None:
        return None
    repo = _repository(home.root)
    policy = Policy(purge_keep_days=home.recorder.get("purge_keep_days"),
                    commit_interval=home.recorder.get("commit_interval"))
    first: dict[tuple[str, str], Rule] = {}
    for rel in home.recorder["rules"]:
        path = (home.root / rel).resolve()
        if not path.is_relative_to(repo):
            raise DomosensoError(f"recorder rule outside the repository: {rel}")
        data = _read_rules(path, rel)
        for kind in KINDS:
            for pattern in (data.get("exclude") or {}).get(kind) or []:
                rule = Rule(kind, pattern, rel)
                if (kind, pattern) in first:
                    policy.dups.append((rule, first[(kind, pattern)]))
                    continue
                first[(kind, pattern)] = rule
                policy.rules.append(rule)
        policy.keep += [(entity, rel) for entity in data.get("keep") or []]
        policy.unrecorded_ok |= set(data.get("unrecorded_ok") or [])
    return policy


def _item(value: str) -> str:
    """Unquoted only when YAML reads it back as the same string (not a bool, null, number or alias)."""
    if _PLAIN.match(value):
        try:
            if yaml.safe_load(value) == value:
                return value
        except yaml.YAMLError:
            pass
    return json.dumps(value)


def content(policy: Policy) -> bytes:
    """The package: the scalars set in domosenso.yaml and each exclusion followed by its rule file."""
    lines = [STAMP.rstrip("\n"),
             "# The home's recorder policy (SPEC-071): edit the rule files that domosenso.yaml names,",
             "# then `domosenso render`. Each exclusion names the rule file it comes from.",
             "recorder:"]
    if policy.purge_keep_days is not None:
        lines.append(f"  purge_keep_days: {policy.purge_keep_days}")
    if policy.commit_interval is not None:
        lines.append(f"  commit_interval: {policy.commit_interval}")
    own = [r for r in policy.rules if not r.source.startswith("component ")]
    if own:
        lines.append("  exclude:")
        for kind in KINDS:
            rules = [r for r in own if r.kind == kind]
            if rules:
                lines.append(f"    {kind}:")
                lines += [f"      - {_item(r.pattern)}  # {r.source}" for r in rules]
    return ("\n".join(lines) + "\n").encode()


class _TolerantLoader(yaml.SafeLoader):
    """Home Assistant's own tags (`!include`, `!secret`, ...) read as None: a scan, not a load."""


_TolerantLoader.add_multi_constructor("!", lambda loader, suffix, node: None)


def _read_yaml(path: Path):
    try:
        return yaml.load(path.read_text(encoding="utf-8"), Loader=_TolerantLoader)  # noqa: S506 - SafeLoader subclass
    except (yaml.YAMLError, UnicodeDecodeError, OSError):
        return None


def _config_files(home: HomeConfig):
    """The YAML files under config_dir a scan reads: not www/, .storage, custom integrations."""
    if not home.config_dir.is_dir():
        return
    for path in sorted(home.config_dir.rglob("*.yaml")):
        rel = path.relative_to(home.config_dir)
        if rel.parts and rel.parts[0] in _SKIP_DIRS:
            continue
        yield path


def _managed_paths(lock: Lock, home: HomeConfig | None = None) -> dict[str, str]:
    """Managed file (relative to the home root) -> its component: the lock's, and with `home` the files a
    `--catalog-dev` render wrote (`.domosenso/dev-render.json`, SPEC-019 B)."""
    found = {rel: cid for cid, entry in lock.components.items()
             for rel, record in entry.files.items() if record.layer == "managed"}
    if home is not None:
        from domosenso_cli import dev_render
        for cid, entry in dev_render.load(home.root).items():
            found.update({rel: cid for rel, f in entry["files"].items() if f.get("layer", "managed") == "managed"})
    return found


def _own_packages(home: HomeConfig) -> dict[str, str]:
    """The packages the command writes itself that may carry a `recorder:` block, relative to the home
    root -> the source their rules name: the index of notice kinds (SPEC-077)."""
    return {(home.config_dir / notices_index.PACKAGE).relative_to(home.root).as_posix(): "notices index"}


def managed_rules(home: HomeConfig, lock: Lock) -> tuple[list[Rule], dict[str, str]]:
    """The `recorder: exclude:` lists the components' managed packages and the command's own packages
    already ship, each Rule's source `component <id>` or the package's name; and the recorder scalars the
    components set, scalar -> component."""
    rules: list[Rule] = []
    scalars: dict[str, str] = {}
    sources = {rel: f"component {cid}" for rel, cid in _managed_paths(lock, home).items()} | _own_packages(home)
    for rel, source in sorted(sources.items()):
        path = home.root / rel
        if path.suffix != ".yaml" or not path.is_file():
            continue
        data = _read_yaml(path)
        block = data.get("recorder") if isinstance(data, dict) else None
        if not isinstance(block, dict):
            continue
        for kind in KINDS:
            rules += [Rule(kind, pattern, source) for pattern in (block.get("exclude") or {}).get(kind) or []]
        if source.startswith("component "):
            scalars.update({key: source.removeprefix("component ") for key in SCALARS if key in block})
    return rules, scalars


def _strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from _strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from _strings(item)


def entity_ids(value) -> set[str]:
    """Every string in `value` that is an entity id of a core domain."""
    found = set()
    for text in _strings(value):
        m = _ENTITY.match(text)
        if m and m.group(1) in ENTITY_DOMAINS:
            found.add(text)
    return found


def _card_entities(card: dict) -> set[str]:
    found = set()
    for key in ("entity", "entities"):
        value = card.get(key)
        items = value if isinstance(value, list) else [value]
        for item in items:
            if isinstance(item, str):
                found.add(item)
            elif isinstance(item, dict) and isinstance(item.get("entity"), str):
                found.add(item["entity"])
    return found


def _history_reads(data) -> set[str]:
    """Entities a YAML document reads history of: the history sensor platforms, `utility_meter:`
    entries and history/statistics graph cards, wherever they are nested."""
    found = set()
    if isinstance(data, dict):
        if isinstance(data.get("platform"), str) and data["platform"] in HISTORY_PLATFORMS:
            found |= {v for k in ("entity_id", "source") for v in [data.get(k)] if isinstance(v, str)}
        if isinstance(data.get("type"), str) and data["type"] in HISTORY_CARDS:
            found |= _card_entities(data)
        meters = data.get("utility_meter")
        if isinstance(meters, dict):
            found |= {m["source"] for m in meters.values() if isinstance(m, dict) and isinstance(m.get("source"), str)}
        for value in data.values():
            found |= _history_reads(value)
    elif isinstance(data, list):
        for item in data:
            found |= _history_reads(item)
    return found


def readers(home: HomeConfig) -> dict[str, list[str]]:
    """Entity id -> who reads its history: `component <id>` for every entity a component's inputs name,
    the file (relative to the home root) for the history platforms and cards under config_dir."""
    found: dict[str, list[str]] = {}
    for cid, entry in sorted(home.components.items()):
        if entry.inputs.is_file():
            for entity in entity_ids(_read_yaml(entry.inputs)):
                found.setdefault(entity, []).append(f"component {cid}")
    for path in _config_files(home):
        for entity in sorted(_history_reads(_read_yaml(path))):
            found.setdefault(entity, []).append(path.relative_to(home.root).as_posix())
    return found


def _label(rule: Rule) -> str:
    return f"({rule.source})"


def check(home: HomeConfig, lock: Lock, policy: Policy) -> list[tuple[str, ...]]:
    """The static checks of SPEC-071 B. Returns the `dup` report lines; raises DomosensoError naming every
    offender of the first failing check."""
    managed = _managed_paths(lock, home)
    own_packages = {(home.config_dir / PACKAGE).relative_to(home.root).as_posix(), *_own_packages(home)}
    hand = [path.relative_to(home.root).as_posix() for path in _config_files(home)
            if path.relative_to(home.root).as_posix() not in managed
            and path.relative_to(home.root).as_posix() not in own_packages
            and isinstance(data := _read_yaml(path), dict) and "recorder" in data]
    if hand:
        raise DomosensoError(f"recorder: configured by hand in {', '.join(hand)}: move it into the rule files")
    component_rules, scalars = managed_rules(home, lock)
    twice = [f"{key} (component {scalars[key]})" for key in ("purge_keep_days", "commit_interval")
             if key in scalars and getattr(policy, key) is not None]
    if twice:
        raise DomosensoError(f"recorder: set twice: {', '.join(twice)}")
    lines: list[tuple[str, ...]] = [("dup", repeat.pattern, repeat.source, _label(first)) for repeat, first in policy.dups]
    by_key = {(r.kind, r.pattern): r for r in component_rules}
    lines += [("dup", r.pattern, r.source, _label(by_key[(r.kind, r.pattern)]))
              for r in policy.rules if (r.kind, r.pattern) in by_key]
    rules = policy.rules + component_rules
    kept = [f"{entity} by {hit.pattern} {_label(hit)}" for entity, _ in policy.keep for hit in match(entity, rules)[:1]]
    if kept:
        raise DomosensoError(f"recorder: kept history excluded: {'; '.join(kept)}")
    read = [f"{entity} by {hit.pattern} ({', '.join(who)})"
            for entity, who in sorted(readers(home).items()) if entity not in policy.unrecorded_ok
            for hit in match(entity, rules)[:1]]
    if read:
        raise DomosensoError(f"recorder: history read but excluded: {'; '.join(read)}")
    return lines


def path(home: HomeConfig) -> Path:
    return home.config_dir / PACKAGE


def is_stamped(target: Path) -> bool:
    try:
        with target.open(encoding="utf-8") as f:
            return f.readline() == STAMP
    except (OSError, UnicodeDecodeError):
        return False


def expected(home: HomeConfig, lock: Lock) -> bytes | None:
    """The package as the rule files give it now (after the static checks), None without `recorder:`."""
    policy = load(home)
    if policy is None:
        return None
    check(home, lock, policy)
    return content(policy)


def write(home: HomeConfig, lock: Lock, force: bool) -> list[tuple[str, ...]]:
    """Render the package: the `dup` lines, then `write`, `same` or `remove` with its path from the root.
    Without `recorder:` a stamped package is removed and anything else under that name left alone; with
    it, a file there without the stamp is refused unless `force`."""
    target = path(home)
    dest = target.relative_to(home.root).as_posix()
    policy = load(home)
    try:
        if policy is None:
            if target.is_file() and is_stamped(target):
                target.unlink()
                return [("remove", dest)]
            return []
        lines = check(home, lock, policy)
        wanted = content(policy)
        if target.is_file() and not is_stamped(target) and not force:
            raise DomosensoError(f"not managed, differs: {dest}")
        if target.is_file() and target.read_bytes() == wanted:
            return [*lines, ("same", dest)]
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(wanted)
    except OSError as exc:
        raise DomosensoError(f"cannot write {dest}: {exc.strerror or exc}") from exc
    return [*lines, ("write", dest)]


# --- `domosenso recorder check` (SPEC-071 B, live) ---

def add_arguments(parser) -> None:
    from domosenso_cli import recommend
    parser.add_argument("action", choices=("check",))
    recommend.add_ha_arguments(parser, required=True)


async def live_check(ha, home: HomeConfig, lock: Lock, policy: Policy) -> tuple[list[tuple[str, ...]], list[tuple[str, ...]]]:
    """(report lines, failure lines) for the policy against the entities `ha` has now. Read-only."""
    async with ha:
        states = await ha.rest_get("/api/states")
    entities = sorted({s["entity_id"] for s in states if isinstance(s, dict) and "entity_id" in s})
    component_rules, _ = managed_rules(home, lock)
    rules = policy.rules + component_rules
    lines: list[tuple[str, ...]] = []
    for rule in rules:
        if rule.kind == "event_types":
            continue
        hits = [e for e in entities if match(e, [rule])]
        lines.append(("rule", rule.pattern, str(len(hits)), "entities", rule.source) if hits
                     else ("unused", rule.pattern, rule.source))
    live = set(entities)
    failures: list[tuple[str, ...]] = []
    for entity, _ in policy.keep:
        for hit in match(entity, rules)[:1]:
            failures.append(("kept", entity, "by", hit.pattern))
    for entity, who in sorted(readers(home).items()):
        if entity in live and entity not in policy.unrecorded_ok:
            for hit in match(entity, rules)[:1]:
                failures.append(("read", entity, "by", hit.pattern, f"({', '.join(who)})"))
    return lines, failures


def run(args, rep) -> int:
    import asyncio

    from domosenso_cli import recommend
    home = HomeConfig.load(args.home)
    policy = load(home)
    if policy is None:
        raise DomosensoError("no recorder: in domosenso.yaml")
    lines, failures = asyncio.run(live_check(recommend.open_ha(args), home, Lock.load(home.root), policy))
    for line in lines:
        rep.line(*line)
    for line in failures:
        rep.line("FAIL", *line)
    return rep.fail(f"{len(failures)} failed") if failures else rep.ok()
