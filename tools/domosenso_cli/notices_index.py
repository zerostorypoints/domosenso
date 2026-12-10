"""The home's index of notice kinds and strings (SPEC-077), what the notices hub and every screen read.

Each installed component that declares notices leaves `domosenso/notices/<id>.json` in the config
directory (`tools/notices.py` `home_file_text`). This module folds those files and the lock into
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
"""


def _files(home: HomeConfig) -> list[Path]:
    return sorted((home.config_dir / SOURCES).glob("*.json"))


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
    return data


def _components(home: HomeConfig, lock: Lock) -> list[dict]:
    """The components' files, sorted by id, each with the `version` the home runs: a dev render stands in
    for the lock's entry, as in the inventory; a file's own version is the last resort."""
    dev = dev_render.load(home.root)
    found = []
    for file in _files(home):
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
        kinds = json.loads((home.config_dir / WWW / "kinds.json").read_text(encoding="utf-8"))["kinds"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return kinds if isinstance(kinds, dict) else None


def _json(data) -> str:
    return json.dumps(data, ensure_ascii=False, sort_keys=True, indent=2) + "\n"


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
        kinds=json.dumps("{{ " + _literal(attribute) + " }}", ensure_ascii=False),
        producers=json.dumps("{{ " + _literal(producers) + " }}", ensure_ascii=False))
    out = {PACKAGE: package, f"{WWW}/kinds.json": _json({"notice": 1, "kinds": kinds})}
    for lang in sorted({lang for c in components for lang in c["strings"]}):
        texts = {}
        for comp in components:
            chosen = comp["strings"].get(lang, comp["strings"].get("en"))
            if chosen:
                texts[comp["component"]] = chosen
        out[f"{WWW}/{lang}.json"] = _json(texts)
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


def is_dev(home: HomeConfig) -> bool:
    return bool(dev_render.load(home.root))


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
