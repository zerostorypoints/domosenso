"""The home's index of notice kinds and strings (SPEC-077), what the notices hub and every screen read.

Each installed component that declares notices leaves `domosenso/notices/<id>.json` in the config
directory (`tools/notices.py` `home_file_text`). This module folds those of the files the lock or a dev
render records (a file nothing records is left out, and `status` lists it as unclassified) into
`packages/domosenso_notice_kinds.yaml` (`sensor.domosenso_notice_kinds`) and the JSON files under
`www/domosenso/notices/` (`kinds.json`, one `<lang>.json` per language). The index is a pure function
of those files, the lock and `.domosenso/dev-render.json`, so `status` and `deploy` check it without
the catalog; `add`, `adopt`, `render` and `update` write it again. Like the inventory it belongs to the
command, not to a component. A home without a component that declares notices has none of it.
"""
from __future__ import annotations

import json
from pathlib import Path

from domosenso_cli import dev_render
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.inventory import STAMP, _literal
from domosenso_cli.lock import Lock

PACKAGE = "packages/domosenso_notice_kinds.yaml"  # under config_dir
WWW = "www/domosenso/notices"  # under config_dir
KINDS = f"{WWW}/kinds.json"
SOURCES = "domosenso/notices"  # under config_dir: one file per component, written by render
STALE = "notices index out of date: run domosenso render"
# What a screen needs of a kind in the entity's attribute; the files carry the kind whole.
_ATTRIBUTE = ("revision", "class", "subject", "attention", "severity", "stability")

_TEMPLATE = """\
# sensor.domosenso_notice_kinds: the kinds of notices the components of this home declare (SPEC-077).
# Written by `domosenso` from domosenso/notices/*.json and the lock; `render` writes it again.
template:
  - sensor:
      - default_entity_id: sensor.domosenso_notice_kinds
        unique_id: domosenso_notice_kinds
        name: Domosenso notice kinds
        icon: mdi:bell-cog-outline
        state: "{count}"
        attributes:
          component: domosenso
          kinds: {kinds}
          producers: {producers}

# The index is what the components declare, not history, and above 16 kB of attributes the Recorder
# warns at each start: kept out of it here, so a home with a producer and no hub keeps it out too.
recorder:
  exclude:
    entities:
      - sensor.domosenso_notice_kinds
"""


def preflight(home: HomeConfig, lock: Lock, replacing: list[str]) -> None:
    """Check untouched producers before a command can change any managed output or lock entry."""
    for path in _files(home, lock, dev_render.load(home.root), replacing):
        _read(home, path)


def _files(home: HomeConfig, lock: Lock, dev: dict[str, dict], replacing=()) -> list[Path]:
    """The components' notices files that the lock or a dev render records: a file a component left
    behind (taken out by hand, or rendered to a version without notices) does not count."""
    recorded = {rel for cid, entry in lock.components.items() if cid not in dev and cid not in replacing
                for rel in entry.files}
    recorded |= {rel for cid, entry in dev.items() if cid not in replacing for rel in entry.get("files", {})}
    directory = home.config_dir / SOURCES
    missing = sorted(rel for rel in recorded if Path(rel).match(f"{SOURCES}/*.json")
                     and ((home.root / rel).parent != directory or not (home.root / rel).is_file()))
    if missing:
        raise DomosensoError(f"missing notices source: {', '.join(missing)}. Run domosenso render")
    return [file for file in sorted((home.config_dir / SOURCES).glob("*.json"))
            if file.is_relative_to(home.root) and file.relative_to(home.root).as_posix() in recorded]


def _carried(value) -> bool:
    """Whether the attribute's Jinja literal can carry `value` (`inventory._literal`'s types)."""
    if isinstance(value, (bool, int, str)):
        return True
    if isinstance(value, list):
        return all(_carried(v) for v in value)
    if isinstance(value, dict):
        return all(isinstance(k, str) and _carried(v) for k, v in value.items())
    return False


def _read(home: HomeConfig, file: Path) -> dict:
    rel = file.relative_to(home.root).as_posix() if file.is_relative_to(home.root) else str(file)
    try:
        data = json.loads(file.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise DomosensoError(f"{rel}: cannot read: {exc}") from exc
    if (not isinstance(data, dict) or data.get("component") != file.stem or not isinstance(data.get("version"), str)
            or not isinstance(data.get("kinds"), list) or not isinstance(data.get("strings"), dict)):
        raise DomosensoError(f"{rel}: not a component's notices file "
                             f"(needs component {file.stem!r}, version, kinds, strings)")
    kinds_ok = all(isinstance(k, dict) and isinstance(k.get("id"), str) for k in data["kinds"])
    strings_ok = all(isinstance(texts, dict) and all(isinstance(v, str) for v in texts.values())
                     for texts in data["strings"].values())
    if not kinds_ok or not strings_ok:
        raise DomosensoError(f"{rel}: not a component's notices file (kinds need ids, strings need texts)")
    for kind in data["kinds"]:
        for name in _ATTRIBUTE:
            if name in kind and not _carried(kind[name]):
                raise DomosensoError(f"{rel}: kind {kind['id']!r}: {name} is not text, a whole number, true or false, "
                                     f"or a list or mapping of them: {kind[name]!r}")
    return data


def _components(home: HomeConfig, lock: Lock) -> list[dict]:
    """The components' files, sorted by id, each with the `version` the home runs: a dev render stands in
    for the lock's entry, as in the inventory; a file's own version is the last resort."""
    dev = dev_render.load(home.root)
    found = []
    for file in _files(home, lock, dev):
        data = _read(home, file)
        cid = data["component"]
        if cid in dev:
            version = str(dev[cid].get("version", ""))
        elif cid in lock.components:
            version = lock.components[cid].version
        else:
            version = data["version"]
        found.append({**data, "version": version})
    return found


def producer(component: str) -> str:
    """The entity a component's notices are published on."""
    return f"sensor.{component.replace('-', '_')}_notices"


def rendered_kinds(home: HomeConfig) -> dict[str, dict] | None:
    """The kinds of the home's rendered `kinds.json`; None when the home has no index (or an unreadable one)."""
    try:
        return parse_kinds((home.config_dir / KINDS).read_bytes())
    except OSError:
        return None


def parse_kinds(data: bytes) -> dict[str, dict] | None:
    """The kinds of a `kinds.json`; None when it does not read as an index."""
    try:
        kinds = json.loads(data.decode("utf-8"))["kinds"]
    except (ValueError, KeyError, TypeError):
        return None
    return kinds if isinstance(kinds, dict) else None


def _json(data) -> str:
    return json.dumps(data, ensure_ascii=False, sort_keys=True, indent=2) + "\n"


def _scalar(template: str) -> str:
    """The template as a YAML double-quoted scalar: JSON, with the characters YAML reads as line breaks
    (NEL, LINE SEPARATOR, PARAGRAPH SEPARATOR) escaped, which JSON leaves as they are."""
    text = json.dumps(template, ensure_ascii=False)
    return text.replace("\u0085", "\\u0085").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def expected(home: HomeConfig, lock: Lock) -> dict[str, str]:
    """Path relative to config_dir -> content; empty when no component declares notices."""
    components = _components(home, lock)
    if not components:
        return {}
    kinds: dict[str, dict] = {}
    attribute: dict[str, dict] = {}
    for comp in components:
        for kind in comp["kinds"]:
            kinds[kind["id"]] = {**kind, "component": comp["component"], "version": comp["version"]}
            attribute[kind["id"]] = {"component": comp["component"], "version": comp["version"],
                                     **{k: kind[k] for k in _ATTRIBUTE if k in kind}}
    producers = sorted(producer(c["component"]) for c in components if c["kinds"])
    kinds = dict(sorted(kinds.items()))
    attribute = dict(sorted(attribute.items()))
    # The attribute is a template whose result Home Assistant parses; the whole template goes out as a
    # JSON string, which is a valid YAML double-quoted scalar.
    package = STAMP + _TEMPLATE.format(
        count=len(kinds),
        kinds=_scalar("{{ " + _literal(attribute) + " }}"),
        producers=_scalar("{{ " + _literal(producers) + " }}"))
    out = {PACKAGE: package, KINDS: _json({"notice": 1, "kinds": kinds})}
    for lang, texts in language_files(components).items():
        out[f"{WWW}/{lang}.json"] = _json(texts)
    return out


def language_files(components: list[dict]) -> dict[str, dict]:
    """lang -> the `<lang>.json` content, `{component id: {key: text}}`, from the components' notices
    files (as `tools/notices.py` `home_file` gives them). Every key falls back to en on its own: a
    language file has every key the en file has."""
    out = {}
    for lang in sorted({lang for c in components for lang in c["strings"]}):
        texts = {}
        for comp in components:
            chosen = {**comp["strings"].get("en", {}), **comp["strings"].get(lang, {})}
            if chosen:
                texts[comp["component"]] = chosen
        out[lang] = texts
    return out


def present(home: HomeConfig) -> list[str]:
    """The index files on disk, relative to config_dir."""
    found = [PACKAGE] if (home.config_dir / PACKAGE).is_file() else []
    return found + sorted(p.relative_to(home.config_dir).as_posix() for p in (home.config_dir / WWW).glob("*.json"))


def is_stale(home: HomeConfig, lock: Lock) -> bool:
    """The files on disk are not what `expected` gives."""
    wanted = expected(home, lock)
    if sorted(wanted) != present(home):
        return True
    return any((home.config_dir / rel).read_bytes() != text.encode("utf-8") for rel, text in wanted.items())


def write(home: HomeConfig, lock: Lock) -> list[str]:
    """Write the index as the files and the lock give it, delete the files of an earlier index no longer
    expected (and an empty notices directory). Returns the paths it changed, relative to the home root."""
    wanted = expected(home, lock)
    changed: list[str] = []
    try:
        for rel, text in wanted.items():
            target = home.config_dir / rel
            if target.is_file() and target.read_bytes() == text.encode("utf-8"):
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(text.encode("utf-8"))
            changed.append(target.relative_to(home.root).as_posix())
        for rel in present(home):
            if rel not in wanted:
                (home.config_dir / rel).unlink()
                changed.append((home.config_dir / rel).relative_to(home.root).as_posix())
        directory = home.config_dir / WWW
        if directory.is_dir() and not any(directory.iterdir()):
            directory.rmdir()
    except OSError as exc:
        raise DomosensoError(f"cannot write the notices index: {exc.strerror or exc}") from exc
    return changed
