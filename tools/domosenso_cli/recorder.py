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

from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.schema import load_validated

PACKAGE = "packages/domosenso_recorder.yaml"  # under config_dir
STAMP = "# Rendered by Domosenso from domosenso.yaml (recorder) — do not edit\n"
KINDS = ("entity_globs", "entities", "domains", "event_types")
_PLAIN = re.compile(r"^[a-z0-9_.*?\[\]!-]+$")


@dataclass(frozen=True)
class Rule:
    kind: str  # one of KINDS
    pattern: str
    source: str  # the rule file as domosenso.yaml names it, or "component <id>"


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
    return value if _PLAIN.match(value) else json.dumps(value)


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
