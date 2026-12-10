"""Home notices contract (SPEC-074): the catalog's vocabularies and the kinds a component declares."""
from __future__ import annotations

import json
from pathlib import Path, PurePosixPath

import yaml
from jsonschema import Draft202012Validator

SCHEMAS = Path(__file__).resolve().parent.parent / "schemas"

# What a notice may ask of a person, from least to most. The order is the contract.
ATTENTION = ("silent", "glance", "interrupt", "alarm")
# Classes whose notices end by expiry: they need `expires_after`.
EXPIRING = ("event", "reminder", "suggestion", "question")
# Classes that carry the evidence for what they say.
EVIDENCED = ("suggestion", "question")


def quantity_ids(catalog: Path) -> set[str]:
    """Ids of `quantities/*.yaml` under a catalog root; empty when it has no `quantities/`."""
    return {p.stem for p in (Path(catalog) / "quantities").glob("*.yaml")}


def _definition_path(component_dir: Path, manifest: dict) -> Path:
    rel = (manifest.get("notices") or {}).get("definition")
    pure = PurePosixPath(rel) if isinstance(rel, str) else None
    if not pure or pure.is_absolute() or ".." in pure.parts:
        raise ValueError(f"{component_dir}: notices: the manifest needs a component-relative notices.definition")
    return Path(component_dir) / pure


def read_kinds(component_dir: Path, manifest: dict) -> list[dict]:
    """The kinds of a component's notices file as written: the file must exist and match the schema."""
    path = _definition_path(component_dir, manifest)
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as exc:
        raise ValueError(f"{path}: cannot read: {exc}") from exc
    schema = json.loads((SCHEMAS / "notices.schema.json").read_text())
    errors = sorted(Draft202012Validator(schema).iter_errors(data), key=lambda e: list(e.absolute_path))
    if errors:
        err = errors[0]
        where = ".".join(str(p) for p in err.absolute_path) or "<root>"
        raise ValueError(f"{path}: {where}: {err.message}")
    return data["kinds"]


def text_keys(kind: dict) -> list[str]:
    """Every translation key a kind needs: its text, one per reason, answer labels. The legacy
    attention label belongs to the component that owns that attention sensor, so it is not here."""
    text = kind["text"]
    keys = [text[k] for k in ("title_key", "body_key", "short_key", "speech_key") if k in text]
    keys += [f"{text['reasons_prefix']}.{reason}" for reason in kind.get("reasons", []) if "reasons_prefix" in text]
    for action in kind.get("actions", []):
        keys += [option["label_key"] for option in action.get("options", [])]
    return keys


def _known_actions(component_dir: Path, manifest: dict, catalog: Path) -> tuple[set[str], list[str]]:
    """Ids declared in any `assistant-actions.yaml` of the catalog and in this component's own, and the
    problems reading them. A light parse, not `assistant_actions.load_actions`: that validates bindings and
    translations of the owning component, which is not this check's business."""
    manifests = [(Path(component_dir), manifest)]
    problems: list[str] = []
    for path in sorted((Path(catalog) / "components").glob("*/component.yaml")):
        try:
            manifests.append((path.parent, yaml.safe_load(path.read_text(encoding="utf-8")) or {}))
        except (OSError, yaml.YAMLError) as exc:
            problems.append(f"{path}: cannot read: {exc}")
    ids: set[str] = set()
    for directory, data in manifests:
        rel = (data.get("assistant_actions") or {}).get("definition")
        if not isinstance(rel, str):
            continue
        file = directory / rel
        try:
            definitions = yaml.safe_load(file.read_text(encoding="utf-8"))
            ids.update(a["id"] for a in definitions["actions"])
        except (OSError, yaml.YAMLError) as exc:
            problems.append(f"{file}: cannot read: {exc}")
        except (KeyError, TypeError):
            problems.append(f"{file}: expected a list of actions with ids")
    return ids, problems


def _kind_problems(kind: dict, component_id: str, quantities: set[str], actions: set[str]) -> list[str]:
    problems = []
    if not kind["id"].startswith(f"{component_id}."):
        problems.append(f"kind '{kind['id']}' must start with '{component_id}.'")
    for fact in kind.get("facts", []):
        if fact["quantity"] not in quantities:
            problems.append(f"{kind['id']}: unknown quantity '{fact['quantity']}' in fact '{fact['role']}'")
    if kind["class"] in EVIDENCED and not kind.get("facts"):
        problems.append(f"{kind['id']}: facts must not be empty for a {kind['class']}")
    if kind["class"] in EXPIRING and not kind.get("expires_after"):
        problems.append(f"{kind['id']}: expires_after is required for a {kind['class']}")
    if "hypothesis" in kind["certainty"] and ATTENTION.index(kind["attention"]) > ATTENTION.index("glance"):
        problems.append(f"{kind['id']}: a hypothesis is never above glance, not '{kind['attention']}'")
    if kind.get("reasons") and "reasons_prefix" not in kind["text"]:
        problems.append(f"{kind['id']}: reasons need text.reasons_prefix")
    seen: set[str] = set()
    answers = []
    for action in kind.get("actions", []):
        if action["id"] in seen:
            problems.append(f"{kind['id']}: duplicate action id '{action['id']}'")
        seen.add(action["id"])
        if action["type"] == "act":
            if ("action" in action) == ("run" in action):
                problems.append(f"{kind['id']}: act '{action['id']}' needs exactly one of action and run")
            elif "action" in action and action["action"] not in actions:
                problems.append(f"{kind['id']}: unknown action '{action['action']}' in act '{action['id']}'")
        elif action["type"] == "answer":
            answers.append(action)
    if kind["class"] == "question":
        if len(answers) != 1:
            problems.append(f"{kind['id']}: a question needs exactly one answer action")
        elif len(answers[0]["options"]) < 2:
            problems.append(f"{kind['id']}: the answer needs at least two options")
    elif answers:
        problems.append(f"{kind['id']}: an answer action is only on a question, not a {kind['class']}")
    return problems


def load_notices(component_dir: Path, manifest: dict, catalog: Path) -> dict[str, dict]:
    """The kinds a component declares, keyed by kind id; ValueError naming the file and the reason."""
    component_dir = Path(component_dir)
    kinds = read_kinds(component_dir, manifest)
    path = _definition_path(component_dir, manifest)
    quantities = quantity_ids(catalog)
    actions, problems = _known_actions(component_dir, manifest, Path(catalog))
    loaded = {}
    for kind in kinds:
        if kind["id"] in loaded:
            problems.append(f"duplicate kind id '{kind['id']}'")
        loaded[kind["id"]] = kind
        problems += _kind_problems(kind, manifest["id"], quantities, actions)
    if problems:
        raise ValueError(f"{path}: " + "; ".join(problems))
    return loaded
