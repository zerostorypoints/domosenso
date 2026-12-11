"""The target's state in the deploy plan (SPEC-055): do the entities and actions the inputs name exist?

Home Assistant does not check a deploy's inputs against its own registry: a renamed entity passes
`check_config` and fails after the restart. The plan reads the target's states and actions and names
every input value that is not there, before anything is written.

Checked: a component input its manifest declares `type: entity_id` or `type: action` (one value or
a list), and every entity the home inputs schema types (`$defs/entity`). An id derived from a slug
input is not checked (SPEC-055, open questions). A component input is required when its manifest
says `required: true`; the home inputs' entities only print the line.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from domosenso_cli import dev_render
from domosenso_cli.build import CACHE_DIR, load_inputs, load_manifest, open_catalog
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.home_inputs import load_home_inputs
from domosenso_cli.lock import Lock
from domosenso_cli.schema import SCHEMAS

KINDS = {"entity_id": "entity", "action": "action"}
ENTITY_REF = "#/$defs/entity"


@dataclass(frozen=True)
class Check:
    path: str  # `<component>.<input>`, `<component>.<input>[<n>]`, `home.<key>...`
    kind: str  # "entity" or "action"
    value: str
    required: bool


@dataclass(frozen=True)
class Missing:
    path: str
    kind: str
    value: str
    required: bool
    suggestion: str | None  # the one id on the target with the same domain and suffix


def _manifest(home: HomeConfig, lock: Lock, dev: dict[str, dict], cid: str) -> dict:
    """The manifest the component's rendered files came from: the dev render's catalog working tree,
    else the tag's extract in the home's cache (a render leaves it there), else the catalog."""
    if cid in dev:
        source = dev[cid].get("catalog")
        if not source:
            raise DomosensoError("a dev render without its catalog path; render it again with --catalog-dev")
        return load_manifest(Path(source) / "components" / cid)
    version = lock.components[cid].version
    cached = home.root / CACHE_DIR / "components" / cid / version
    if (cached / "component.yaml").is_file():
        return load_manifest(cached)
    data = yaml.safe_load(open_catalog(home).show(cid, version, "component.yaml"))
    if not isinstance(data, dict):
        raise DomosensoError(f"{cid}/{version}: component.yaml is not a mapping")
    return data


def _component_checks(cid: str, manifest: dict, inputs: dict) -> list[Check]:
    found = []
    for name, spec in (manifest.get("inputs") or {}).items():
        kind = KINDS.get(spec.get("type")) if isinstance(spec, dict) else None
        value = inputs.get(name)
        if kind is None or value in (None, "", []):
            continue
        required = spec.get("required") is True
        if isinstance(value, str):
            found.append(Check(f"{cid}.{name}", kind, value, required))
        elif isinstance(value, list):
            found += [Check(f"{cid}.{name}[{i}]", kind, v, required) for i, v in enumerate(value) if isinstance(v, str)]
    return found


def _typed_entities(schema: Any, value: Any, path: str, defs: dict) -> dict[str, str]:
    """Every string of `value` that the schema types as an entity, by its path."""
    if not isinstance(schema, dict):
        return {}
    found: dict[str, str] = {}
    ref = schema.get("$ref")
    if ref == ENTITY_REF:
        return {path: value} if isinstance(value, str) else {}
    if isinstance(ref, str) and ref.startswith("#/$defs/"):
        found.update(_typed_entities(defs.get(ref.rsplit("/", 1)[1]), value, path, defs))
    for key in ("oneOf", "anyOf", "allOf"):
        for branch in schema.get(key, []):
            found.update(_typed_entities(branch, value, path, defs))
    if isinstance(value, dict):
        properties = schema.get("properties") or {}
        for key, item in value.items():
            sub = properties.get(key, schema.get("additionalProperties"))
            found.update(_typed_entities(sub, item, f"{path}.{key}", defs))
    elif isinstance(value, list):
        for i, item in enumerate(value):
            found.update(_typed_entities(schema.get("items"), item, f"{path}[{i}]", defs))
    return found


def checks(home: HomeConfig, lock: Lock) -> tuple[list[Check], list[str]]:
    """What the plan has to find on the target, and a line for each component whose inputs could not
    be read (`<id>: <reason>`): that is a warning, never a reason to skip the others."""
    dev = dev_render.load(home.root)
    found: list[Check] = []
    unread: list[str] = []
    for cid in sorted((set(lock.components) | set(dev)) & set(home.components)):
        try:
            found += _component_checks(cid, _manifest(home, lock, dev, cid), load_inputs(home.components[cid]))
        except DomosensoError as exc:
            unread.append(f"{cid}: {exc}")
    shared = load_home_inputs(home)
    if shared is not None:
        schema = json.loads((SCHEMAS / "home-inputs.schema.json").read_text(encoding="utf-8"))
        entities = _typed_entities(schema, shared, "home", schema.get("$defs") or {})
        found += [Check(path, "entity", value, False) for path, value in sorted(entities.items())]
    return found, unread


async def read(ha) -> dict[str, set[str]]:
    """The entity ids that have a state and the actions (`<domain>.<name>`) of the target."""
    states = await ha.rest_get("/api/states")
    services = await ha.rest_get("/api/services")
    return {
        "entity": {s["entity_id"] for s in states if isinstance(s, dict) and "entity_id" in s},
        "action": {f"{d['domain']}.{name}" for d in services if isinstance(d, dict) for name in d.get("services") or {}},
    }


def _suggestion(value: str, known: set[str]) -> str | None:
    """The one id of the same domain that ends in `_<name>`: Home Assistant puts the area in front
    of a renamed device's entities."""
    domain, _, name = value.partition(".")
    near = [k for k in known if k.startswith(domain + ".") and k.endswith("_" + name)]
    return near[0] if len(near) == 1 else None


def missing(wanted: list[Check], state: dict[str, set[str]]) -> list[Missing]:
    return [Missing(c.path, c.kind, c.value, c.required, _suggestion(c.value, state[c.kind]))
            for c in wanted if c.value not in state[c.kind]]
