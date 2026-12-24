"""Home notices contract (SPEC-076): the catalog's vocabularies and the kinds a component declares."""
from __future__ import annotations

import json
import re
from datetime import datetime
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
    declared = manifest.get("notices")
    if not isinstance(declared, dict):
        raise ValueError(f"{component_dir}: notices: the manifest needs a mapping {{version, definition}}, not {declared!r}")
    rel = declared.get("definition")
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
    return kinds_of(data, str(path))


def kinds_of(data: object, source: str) -> list[dict]:
    """The kinds of parsed `notices.yaml` data; ValueError starting with `source` when it does not match the schema."""
    schema = json.loads((SCHEMAS / "notices.schema.json").read_text())
    errors = sorted(Draft202012Validator(schema).iter_errors(data), key=lambda e: list(e.absolute_path))
    if errors:
        err = errors[0]
        where = ".".join(str(p) for p in err.absolute_path) or "<root>"
        raise ValueError(f"{source}: {where}: {err.message}")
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


def _lookup(strings: dict, key: str) -> str | None:
    """The text at a dotted key of a nested translation file, or None when it is absent or not a string."""
    node: object = strings
    for part in key.split("."):
        if not isinstance(node, dict) or part not in node:
            return None
        node = node[part]
    return node if isinstance(node, str) else None


def home_file(component_dir: Path, manifest: dict) -> dict | None:
    """What a component gives the home so a hub can know its notices: the kinds as declared and, per
    language file of the component, the texts of the keys those kinds use. None when it declares no notices.
    A key a language file lacks is left out of that language."""
    if "notices" not in manifest:
        return None
    component_dir = Path(component_dir)
    kinds = read_kinds(component_dir, manifest)
    keys = sorted({key for kind in kinds for key in text_keys(kind)})
    strings: dict[str, dict[str, str]] = {}
    for path in sorted((component_dir / "translations").glob("*.json")):
        try:
            texts = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise ValueError(f"{path}: cannot read: {exc}") from exc
        found = {key: text for key in keys if (text := _lookup(texts, key)) is not None}
        strings[path.stem] = found
    return {"component": manifest["id"], "version": manifest["version"], "kinds": kinds, "strings": strings}


def home_file_text(component_dir: Path, manifest: dict) -> str | None:
    """`home_file` as the text written into the home: sorted keys but the kinds in declaration order
    (a list keeps its order), no ASCII escapes, a trailing newline."""
    data = home_file(component_dir, manifest)
    if data is None:
        return None
    return json.dumps(data, ensure_ascii=False, sort_keys=True, indent=2) + "\n"


def _known_actions(component_dir: Path, manifest: dict, catalog: Path) -> tuple[set[str], list[str]]:
    """Ids declared in any `assistant-actions.yaml` of the catalog and in this component's own, and the
    problems reading them. A light parse, not `assistant_actions.load_actions`: that validates bindings and
    translations of the owning component, which is not this check's business."""
    manifests = [(Path(component_dir), manifest)]
    problems: list[str] = []
    for path in sorted((Path(catalog) / "components").glob("*/component.yaml")):
        try:
            data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        except (OSError, yaml.YAMLError) as exc:
            problems.append(f"{path}: cannot read: {exc}")
            continue
        if not isinstance(data, dict):
            problems.append(f"{path}: expected a mapping, not {type(data).__name__}")
            continue
        manifests.append((path.parent, data))
    ids: set[str] = set()
    for directory, data in manifests:
        declared = data.get("assistant_actions") or {}
        if not isinstance(declared, dict):
            problems.append(f"{directory / 'component.yaml'}: assistant_actions: expected a mapping {{version, definition, bindings}}")
            continue
        rel = declared.get("definition")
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
        if "quantity" in fact and fact["quantity"] not in quantities:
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


# Which responses a class takes (design, "Actions and responses"). `presented` and an alarm's
# `acknowledge` depend on the notice's attention instead of its class.
RESPONSE_CLASSES = {
    "acknowledge": ("event", "reminder", "activity"),
    "snooze": ("condition", "reminder", "suggestion"),
    "dismiss": ("condition", "suggestion"),
    "useful": ("suggestion",),
    "not_useful": ("suggestion",),
    "wrong": ("suggestion",),
    "answer": ("question",),
    "hide": ("condition",),
    "seen": ("condition",),
    "restore": ("condition", "reminder", "suggestion"),
}


def notice_id(kind: str, subject: dict) -> str:
    """`<kind>/<type>:<key>`, or just the kind when the subject is the home."""
    if subject["type"] == "home":
        return kind
    return f"{kind}/{subject['type']}:{subject['key']}"


def _moment(text: str) -> datetime | None:
    """A timestamp with an offset, or None when it cannot be parsed or has no offset."""
    try:
        moment = datetime.fromisoformat(text)
    except (TypeError, ValueError):
        return None
    return moment if moment.utcoffset() is not None else None


def _timestamp_problems(data: dict, fields: list[tuple[str, object]]) -> list[str]:
    """One problem per timestamp that matches the schema's shape but is no real moment (month 13)."""
    return [f"{name}: '{value}' is not a real date and time"
            for name, value in fields if isinstance(value, str) and _moment(value) is None]


def newer(a: dict, b: dict) -> dict:
    """The copy a consumer keeps: the later `updated`, and on equal times the higher `revision`.
    Takes validated notices; raises ValueError naming the notice when an `updated` has no offset."""
    moments = []
    for notice in (a, b):
        moment = _moment(notice.get("updated"))
        if moment is None:
            raise ValueError(f"{notice.get('id')}: updated '{notice.get('updated')}' needs a valid time zone offset")
        moments.append((moment, notice["revision"]))
    return b if moments[1] > moments[0] else a


def _schema_problems(name: str, data: dict) -> list[str]:
    schema = json.loads((SCHEMAS / f"{name}.schema.json").read_text())
    problems = []
    for err in sorted(Draft202012Validator(schema).iter_errors(data), key=lambda e: [str(p) for p in e.absolute_path]):
        where = ".".join(str(p) for p in err.absolute_path) or "<root>"
        if err.validator == "pattern" and err.schema.get("description"):
            problems.append(f"{where}: {err.instance!r} is not {err.schema['description']}")
        else:
            problems.append(f"{where}: {err.message}")
    return problems


def _action_problems(notice: dict, kind: dict) -> list[str]:
    """The notice's actions against the kind's declaration and the design's action rules."""
    declared = {a["id"]: a for a in kind.get("actions", [])}
    problems, ids = [], set()
    for action in notice.get("actions", []):
        ids.add(action["id"])
        if action["type"] == "answer" and notice["class"] != "question":
            problems.append(f"actions: an answer action is only on a question, not a {notice['class']}")
        own = declared.get(action["id"])
        if own is None:
            problems.append(f"actions: unknown action '{action['id']}', the kind does not declare it")
            continue
        for field in ("type", "action", "run", "page", "sheet"):
            if action.get(field) != own.get(field):
                problems.append(f"actions: '{action['id']}' {field} {action.get(field)!r} is not the kind's {own.get(field)!r}")
        if action.get("confirmation", "none") != own.get("confirmation", "none"):
            problems.append(f"actions: '{action['id']}' confirmation {action.get('confirmation', 'none')!r} "
                            f"is not the kind's {own.get('confirmation', 'none')!r}")
        if action["type"] == "act" and ("action" in action) == ("run" in action):
            problems.append(f"actions: act '{action['id']}' needs exactly one of action and run")
    state = notice.get("action_state")
    if state and state["id"] not in ids:
        problems.append(f"action_state: '{state['id']}' is not one of the notice's actions")
    return problems


def validate_notice(notice: dict, kinds: dict[str, dict]) -> list[str]:
    """Problems of a notice against the schema and the kind it names; empty when valid. The schema's
    problems come alone: the rules below assume its shape."""
    name = notice.get("id") if isinstance(notice, dict) and isinstance(notice.get("id"), str) else None

    def named(problems: list[str]) -> list[str]:
        return [f"{name}: {p}" for p in problems] if name else problems

    problems = _schema_problems("notice", notice)
    if problems:
        return named(problems)
    time = notice["time"]
    problems = _timestamp_problems(notice, [("since", notice["since"]), ("updated", notice["updated"]),
                                            *((f"time.{k}", time.get(k)) for k in ("due", "expires", "stale_after", "reminded_at")),
                                            *((f"facts.{i}.at", f.get("at")) for i, f in enumerate(notice.get("facts") or []))])
    if problems:
        return named(problems)
    kind = kinds.get(notice["kind"])
    if kind is None:
        return named([f"kind: unknown kind '{notice['kind']}'"])
    cls, subject = notice["class"], notice["subject"]
    facts = notice.get("facts") or []
    if notice["id"] != notice_id(notice["kind"], subject):
        problems.append(f"id does not match the kind and subject: expected '{notice_id(notice['kind'], subject)}'")
    if subject["type"] == "home" and subject["key"] != "home":
        problems.append("subject: a home subject has the key 'home'")
    if cls != kind["class"]:
        problems.append(f"class '{cls}' is not the kind's class '{kind['class']}'")
    if subject["type"] != kind["subject"]:
        problems.append(f"subject type '{subject['type']}' is not the kind's '{kind['subject']}'")
    if notice["severity"] not in kind["severity"]:
        problems.append(f"severity '{notice['severity']}' is not one the kind declares: {kind['severity']}")
    if notice["certainty"] not in kind["certainty"]:
        problems.append(f"certainty '{notice['certainty']}' is not one the kind declares: {kind['certainty']}")
    if ATTENTION.index(notice["attention"]) > ATTENTION.index(kind["attention"]):
        problems.append(f"attention '{notice['attention']}' is above the kind's ceiling '{kind['attention']}'")
    if notice["certainty"] == "hypothesis" and ATTENTION.index(notice["attention"]) > ATTENTION.index("glance"):
        problems.append(f"a hypothesis is never above glance, not '{notice['attention']}'")
    for reason in notice.get("because", []):
        if reason not in kind.get("reasons", []):
            problems.append(f"because: unknown reason '{reason}'")
    if cls in EXPIRING and not time.get("expires"):
        problems.append(f"time.expires is required for a {cls}")
    if cls in ("event", "reminder") and not notice.get("occurrence"):
        problems.append(f"occurrence is required for an {cls}" if cls == "event" else f"occurrence is required for a {cls}")
    if cls == "reminder" and not time.get("due"):
        problems.append("time.due is required for a reminder")
    if time.get("expires") and _moment(time["expires"]) < _moment(notice["since"]):
        problems.append("time.expires is before since")
    if cls in EVIDENCED and not facts:
        problems.append(f"facts must not be empty for a {cls}")
    if ("title" in notice["text"] or "body" in notice["text"]) and not facts:
        problems.append("rendered text (title, body) is only allowed with facts; otherwise use keys and vars")
    progress = notice.get("progress")
    if progress and not 0 <= progress["value"] <= progress["max"]:
        problems.append("progress: value must be between 0 and max")
    declared = {f["role"]: f.get("quantity") for f in kind.get("facts", [])}
    for fact in facts:
        if fact["role"] in declared and fact.get("quantity") != declared[fact["role"]]:
            problems.append(f"facts: '{fact['role']}' has quantity {fact.get('quantity')!r}, the kind declares {declared[fact['role']]!r}")
    problems += _action_problems(notice, kind)
    if cls == "question":
        answers = [a for a in notice.get("actions", []) if a["type"] == "answer"]
        if len(answers) != 1 or len(answers[0].get("options", [])) < 2:
            problems.append("a question needs exactly one answer action with at least two options")
    if notice.get("realert") and notice["revision"] <= 1:
        problems.append("realert is only for a revision above 1")
    return named(problems)


def validate_receipt(receipt: dict, notice: dict) -> list[str]:
    """Problems of a receipt against the schema and the notice it answers; empty when valid."""
    problems = _schema_problems("receipt", receipt)
    if not problems:
        problems = _timestamp_problems(receipt, [("at", receipt["at"]), ("until", receipt.get("until")), ("since", receipt.get("since")),
                                                 ("expected_hidden_at", receipt.get("expected_hidden_at"))])
    if problems:
        return problems
    response, cls = receipt["response"], notice["class"]
    if "since" in receipt and receipt["since"] != notice.get("since"):
        problems.append("receipt belongs to another episode")
    if "since" in receipt and receipt["revision"] != notice["revision"]:
        problems.append("receipt belongs to another revision")
    if (response == "restore" and "since" in receipt and receipt["surface"] != "hub-escalation"
            and "expected_hidden_at" not in receipt):
        problems.append("guarded restore needs expected_hidden_at")
    if receipt["id"] != notice["id"]:
        problems.append(f"id '{receipt['id']}' is not the notice's '{notice['id']}'")
    if (receipt.get("occurrence") or None) != (notice.get("occurrence") or None):
        problems.append(f"occurrence {receipt.get('occurrence')!r} is not the notice's {notice.get('occurrence')!r}")
    interrupting = notice["attention"] in ("interrupt", "alarm")
    if response == "presented":
        fits = interrupting
    elif response in ("hide", "seen"):
        fits = cls == "condition" and notice["attention"] in ("silent", "glance") and notice["severity"] != "critical"
    elif response == "mute":
        fits = True
    else:
        fits = cls in RESPONSE_CLASSES[response] or (response == "acknowledge" and notice["attention"] in ("interrupt", "alarm"))
    if not fits:
        problems.append(f"response '{response}' does not apply to a {cls} at attention '{notice['attention']}'")
    if response == "answer":
        options = [o["value"] for a in notice.get("actions", []) if a["type"] == "answer" for o in a.get("options", [])]
        if "value" not in receipt:
            problems.append("value is required for an answer")
        elif receipt["value"] not in options:
            problems.append(f"value '{receipt['value']}' is not one of the options {options}")
    elif "value" in receipt:
        problems.append("value is only for an answer")
    if "until" in receipt:
        if response != "snooze":
            problems.append("until is only for a snooze")
        elif _moment(receipt["until"]) <= _moment(receipt["at"]):
            problems.append("until must be after at")
    return problems


# --- staying in step with the component (design: "Keeping it in step with the components") ---

def _provided(entry_id: str, wanted: str) -> bool:
    """A provided id matches a wanted one; `<placeholders>` in the provided id stand for any name part."""
    if entry_id == wanted:
        return True
    if "<" not in entry_id:
        return False
    pattern = "".join("[a-z0-9_]+" if part.startswith("<") else re.escape(part) for part in re.split(r"(<[^>]*>)", entry_id))
    return re.fullmatch(pattern, wanted) is not None


def check_references(manifest: dict, kinds: dict[str, dict], catalog: Path) -> list[str]:
    """What the kinds lean on in the component's own manifest: an entity of each fact's quantity, the
    provided script of each `run`, and a `consumes` entry for each action of another component."""
    provides = manifest.get("provides") or {}
    entries = [*(provides.get("entities") or []), *(provides.get("upstream") or []), *(manifest.get("consumes") or [])]
    have = {e["quantity"] for e in entries if isinstance(e, dict) and "quantity" in e}
    scripts = [e["id"] for e in provides.get("entities") or [] if isinstance(e, dict) and isinstance(e.get("id"), str)]
    consumed = {e.get("component") for e in manifest.get("consumes") or [] if isinstance(e, dict)}
    problems = []
    for kind_id, kind in kinds.items():
        for fact in kind.get("facts", []):
            if "quantity" in fact and fact["quantity"] not in have:
                problems.append(f"{kind_id}: no entity of quantity '{fact['quantity']}' in provides.entities, "
                                f"provides.upstream or consumes (fact '{fact['role']}')")
        for action in kind.get("actions", []):
            if "run" in action and not any(_provided(s, action["run"]) for s in scripts):
                problems.append(f"{kind_id}: '{action['id']}' runs {action['run']}, which the component does not list in provides.entities")
            owner = action["action"].split(".", 1)[0] if "action" in action else None
            if owner and owner != manifest["id"]:
                if not (Path(catalog) / "components" / owner).is_dir():
                    problems.append(f"{kind_id}: '{action['id']}' calls {action['action']}, but the catalog has no component '{owner}'")
                elif owner not in consumed:
                    problems.append(f"{kind_id}: '{action['id']}' calls {action['action']}, but consumes has no entry for component '{owner}'")
    return problems


def breaking_changes(old: dict[str, dict], new: dict[str, dict]) -> list[str]:
    """One line per breaking change between two sets of kinds, each starting with the kind id.
    A kind that was `experimental` may change freely. Breaking: removing a kind, an action, a
    reason, a severity, a certainty, an answer option or a fact role; changing a class, subject, text key, fact
    quantity, action (type, action, run, page, sheet), answer option label_key or attention_legacy key; a
    weakened confirmation (confirm to none); a louder attention ceiling; a move to `experimental`."""
    lines = []
    for kind_id, before in old.items():
        if before["stability"] == "experimental":
            continue
        after = new.get(kind_id)
        if after is None:
            lines.append(f"{kind_id}: removed")
            continue
        if after["stability"] == "experimental":
            lines.append(f"{kind_id}: stability lowered from '{before['stability']}' to 'experimental'")
        for field in ("class", "subject"):
            if after[field] != before[field]:
                lines.append(f"{kind_id}: {field} changed from '{before[field]}' to '{after[field]}'")
        if ATTENTION.index(after["attention"]) > ATTENTION.index(before["attention"]):
            lines.append(f"{kind_id}: attention is louder, '{before['attention']}' to '{after['attention']}'")
        for field in ("reasons", "severity", "certainty"):
            lines += [f"{kind_id}: {field} '{value}' removed" for value in before.get(field, []) if value not in after.get(field, [])]
        for key, value in before["text"].items():
            if after["text"].get(key) != value:
                lines.append(f"{kind_id}: text {key} changed from '{value}' to {after['text'].get(key)!r}")
        facts = {f["role"]: f.get("quantity") for f in after.get("facts", [])}
        for fact in before.get("facts", []):
            if fact["role"] not in facts:
                lines.append(f"{kind_id}: fact '{fact['role']}' removed")
            elif facts[fact["role"]] != fact.get("quantity"):
                lines.append(f"{kind_id}: fact '{fact['role']}' quantity changed from {fact.get('quantity')!r} to {facts[fact['role']]!r}")
        actions = {a["id"]: a for a in after.get("actions", [])}
        for action in before.get("actions", []):
            if action["id"] not in actions:
                lines.append(f"{kind_id}: action '{action['id']}' removed")
            elif any(actions[action["id"]].get(f) != action.get(f) for f in ("type", "action", "run", "page", "sheet")):
                lines.append(f"{kind_id}: action '{action['id']}' changed")
            elif action.get("confirmation") == "confirm" and actions[action["id"]].get("confirmation", "none") != "confirm":
                lines.append(f"{kind_id}: action '{action['id']}' no longer asks for confirmation")
            elif action["type"] == "answer":
                kept = {o["value"]: o.get("label_key") for o in actions[action["id"]].get("options", [])}
                for option in action.get("options", []):
                    if option["value"] not in kept:
                        lines.append(f"{kind_id}: answer '{action['id']}' option '{option['value']}' removed")
                    elif kept[option["value"]] != option.get("label_key"):
                        lines.append(f"{kind_id}: answer '{action['id']}' option '{option['value']}' label_key changed "
                                     f"from '{option.get('label_key')}' to {kept[option['value']]!r}")
        legacy = (before.get("attention_legacy") or {}).get("key")
        if legacy and legacy != (after.get("attention_legacy") or {}).get("key"):
            lines.append(f"{kind_id}: attention_legacy key '{legacy}' changed or removed")
    return lines
