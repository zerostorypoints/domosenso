#!/usr/bin/env python3
"""Validate the Domosenso catalog: manifests, artifact paths, translations, scenes, devices, kinds, categories.

Usage: uv run tools/catalog_check.py [--catalog DIR] [--strict]

Exits 1 on any error, and with --strict on any warning as well.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator

REPO = Path(__file__).resolve().parent.parent
SCHEMAS = REPO / "schemas"

# What a scene may ask of the Ramka (the wall tablet). Other tools and tests import these.
RAMKA_MODES = ["off", "ambient", "controls", "calendar"]
RAMKA_PAGES = ["climate", "air", "plants", "photos", "status"]

LANGUAGES = ["en", "de", "pl"]
SOURCE_LANGUAGE = "en"


def _schema_errors(schema_name: str, data, label: str) -> list[str]:
    schema = json.loads((SCHEMAS / f"{schema_name}.schema.json").read_text())
    validator = Draft202012Validator(schema)
    errors = []
    for err in sorted(validator.iter_errors(data), key=lambda e: list(e.absolute_path)):
        where = ".".join(str(p) for p in err.absolute_path) or "<root>"
        errors.append(f"{label}: {where}: {err.message}")
    return errors


def _load_yaml(path: Path):
    """Return (data, error). Error is a message when the file is unreadable or not YAML."""
    try:
        return yaml.safe_load(path.read_text(encoding="utf-8")), None
    except (OSError, yaml.YAMLError) as exc:
        return None, f"{path}: cannot read: {exc}"


CATALOG_REPO_URL = "https://github.com/zerostorypoints/domosenso"


class _EsphomeLoader(yaml.SafeLoader):
    """Reads an ESPHome file for its structure: `!secret`, `!include` and friends are kept as text."""


_EsphomeLoader.add_multi_constructor("!", lambda loader, suffix, node: loader.construct_scalar(node)
                                     if isinstance(node, yaml.ScalarNode) else None)


def _load_esphome(path: Path):
    try:
        return yaml.load(path.read_text(encoding="utf-8"), Loader=_EsphomeLoader)
    except (OSError, yaml.YAMLError):
        return None  # ESPHome's own check owns invalid YAML


def _esphome_project_version(path: Path) -> str | None:
    data = _load_esphome(path)
    esphome = data.get("esphome") if isinstance(data, dict) else None
    project = esphome.get("project") if isinstance(esphome, dict) else None
    return str(project["version"]) if isinstance(project, dict) and "version" in project else None


def _import_url_tag(path: Path) -> str | None:
    """The tag after the last `@` of dashboard_import's package_import_url."""
    data = _load_esphome(path)
    section = data.get("dashboard_import") if isinstance(data, dict) else None
    url = section.get("package_import_url") if isinstance(section, dict) else None
    return str(url).rpartition("@")[2] if isinstance(url, str) and "@" in url else None


def _external_component_refs(path: Path) -> list[str]:
    """The `ref` of every git external_components source in the file that points at this repository."""
    data = _load_esphome(path)
    items = data.get("external_components") if isinstance(data, dict) else None
    refs = []
    for item in items if isinstance(items, list) else []:
        source = item.get("source") if isinstance(item, dict) else None
        if isinstance(source, dict) and source.get("type") == "git" and \
                str(source.get("url", "")).removesuffix(".git").rstrip("/") == CATALOG_REPO_URL:
            refs.append(str(source.get("ref")))
    return refs


def _esphome_source_files(component_dir: Path) -> list[str]:
    """Discover source YAML without traversing ESPHome downloads/builds or tool caches.

    No Git index is needed: catalog fixtures and copied release trees use the same check.
    Explicit manifest paths are added separately and remain checked even if hidden.
    """
    sources = []
    for directory, directories, files in os.walk(component_dir / "esphome"):
        directories[:] = [name for name in directories if not name.startswith(".") and name != "__pycache__"]
        for name in files:
            if name.endswith(".yaml") and not name.startswith("."):
                sources.append((Path(directory) / name).relative_to(component_dir).as_posix())
    return sources


def _catalog_root(component_yaml: Path) -> Path:
    # <catalog>/components/<id>/component.yaml
    return component_yaml.resolve().parent.parent.parent


def flatten(data, prefix: str = "") -> dict[str, object]:
    """Nested JSON object -> {"a.b.c": leaf}."""
    flat: dict[str, object] = {}
    if isinstance(data, dict):
        for key, value in data.items():
            path = f"{prefix}.{key}" if prefix else str(key)
            flat.update(flatten(value, path))
    else:
        flat[prefix] = data
    return flat


def _load_translation(path: Path):
    """Return (flat dict | None, error | None)."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except OSError as exc:
        return None, f"{path}: cannot read: {exc}"
    except json.JSONDecodeError as exc:
        return None, f"{path}: invalid JSON: {exc}"
    if not isinstance(data, dict):
        return None, f"{path}: top level must be an object"
    return flatten(data), None


def _artifact_paths(artifacts: dict) -> list[tuple[str, str, bool]]:
    """(label, path, repo_relative). Paths holding <placeholders> are checked by their directory."""
    out: list[tuple[str, str, bool]] = []
    esphome = artifacts.get("esphome") or {}
    for pkg in esphome.get("packages") or []:
        out.append(("artifacts.esphome.packages", pkg["file"], False))
    if esphome.get("factory"):
        out.append(("artifacts.esphome.factory", esphome["factory"], False))
    if esphome.get("instance"):
        out.append(("artifacts.esphome.instance", esphome["instance"], True))
    if esphome.get("devices"):
        out.append(("artifacts.esphome.devices.template", esphome["devices"]["template"], False))
    for key in ("ha_blueprints", "ha_packages", "dashboard_cards", "templates", "shell", "themes"):
        for item in artifacts.get(key) or []:
            out.append((f"artifacts.{key}", item, False))
    if artifacts.get("ha_instance"):
        out.append(("artifacts.ha_instance", artifacts["ha_instance"], True))
    for item in artifacts.get("services") or []:
        if isinstance(item, str):
            out.append(("artifacts.services", item, False))
        elif item.get("kind") == "host":  # SPEC-064: the tree and its install script
            root = item["root"].rstrip("/")
            out.append((f"artifacts.services.{item['name']}", root, False))
            out.append((f"artifacts.services.{item['name']}", f"{root}/{item['install']}", False))
        else:
            for rel in service_files(item):
                out.append((f"artifacts.services.{item['name']}", rel, False))
    return out


RAMKA_NG_PLACEMENTS = ["far", "near", "hand"]
# The same list as in components/ramka/templates/_ng.jinja.
RAMKA_NG_SCREEN_KEYS = ["id", "label", "placement", "room", "tablet", "stand", "local", "appliance_areas", "appliance_control", "weather_widget"]
_SLUG = re.compile(r"^[a-z0-9_]+$")
_ENTITY_ID = re.compile(r"^[a-z0-9_]+\.[a-z0-9_]+$")


def check_weather_widget(spec, where: str) -> list[str]:
    """SPEC-106. Check before rendering drops nulls or serialises the screen."""
    if not isinstance(spec, dict):
        return [f"{where}: expected a mapping"]
    flags = {"current", "night", "precipitation", "history", "cloud_history"}
    keys = flags | {"city", "views", "entity", "days", "lat", "lon", "zoom", "places", "background"}
    errors = [f"{where}.{k}: unknown weather option" for k in spec if k not in keys]

    def text(v):
        return isinstance(v, str) and bool(v.strip())

    def between(v, low, high):
        return type(v) in (float, int) and low <= v <= high

    def coordinates(lat, lon):
        # The 2x2 radar footprint must fit in the Mercator tile range at z7.
        return between(lat, -84, 84) and between(lon, -178.5, 178.5)

    if not text(spec.get("city")):
        errors.append(f"{where}.city: give a location label")
    for key in flags.intersection(spec):
        if not isinstance(spec[key], bool):
            errors.append(f"{where}.{key}: expected true or false")
    views = spec.get("views", ["weather"])
    if (not isinstance(views, list) or not views or any(v not in ("weather", "radar", "clouds") for v in views)
            or len(set(views)) != len(views)):
        return errors + [f"{where}.views: choose weather, radar or clouds without duplicates"]
    if "weather" in views or "entity" in spec:
        if not isinstance(spec.get("entity"), str) or not re.fullmatch(r"sensor[.][a-z0-9_]+", spec["entity"]):
            errors.append(f"{where}.entity: expected an hourly sensor")
    if type(spec.get("days", 5)) is not int or not 1 <= spec.get("days", 5) <= 5:
        errors.append(f"{where}.days: expected an integer from 1 to 5")
    if ("radar" in views or "clouds" in views or "lat" in spec or "lon" in spec) and not coordinates(
            spec.get("lat"), spec.get("lon")):
        errors.append(f"{where}: give lat (-84 to 84) and lon (-178.5 to 178.5)")
    places = spec.get("places", [])
    if not isinstance(places, list) or any(
            not isinstance(p, list) or len(p) != 3 or not coordinates(*p[:2]) or not text(p[2]) for p in places):
        errors.append(f"{where}.places: expected a list of [latitude, longitude, label]")
    minimum = 2 if "background" in spec else 1
    if not between(spec.get("zoom", 1), minimum, 5):
        errors.append(f"{where}.zoom: expected a number from {minimum} to 5")
    if "background" in spec:
        bg = spec["background"]
        if ("radar" not in views or not isinstance(bg, dict) or set(bg) != {"url", "credit"}
                or not text(bg["credit"]) or not text(bg["url"]) or ".." in bg["url"]
                or not re.fullmatch(r"/local/[a-zA-Z0-9_./-]+[.](png|jpg|jpeg|webp)", bg["url"])):
            errors.append(f"{where}.background: supply a local radar image under /local/ and credit")
    return errors


def check_ramka_ng(inputs: dict, rooms: list[str] | None = None) -> list[str]:
    """Errors in the ramka input `ng` (SPEC-072); `rooms` are the home's room ids, None skips that check."""
    ng = inputs.get("ng")
    if not ng:
        return []
    errors: list[str] = []
    seen: set[str] = set()
    tablets = 0
    for n, screen in enumerate(ng.get("screens") or []):
        where = f"ng.screens.{n}"
        errors += [f"{where}.{key}: not a key of a screen ({', '.join(RAMKA_NG_SCREEN_KEYS)})" for key in screen if key not in RAMKA_NG_SCREEN_KEYS]
        if "weather_widget" in screen:
            errors += check_weather_widget(screen["weather_widget"], f"{where}.weather_widget")
        sid = screen.get("id")
        if not isinstance(sid, str) or not _SLUG.match(sid):
            errors.append(f"{where}.id: '{sid}' is not a slug ([a-z0-9_]+)")
        elif sid in seen:
            errors.append(f"{where}.id: duplicate screen id '{sid}'")
        else:
            seen.add(sid)
        if screen.get("placement") not in RAMKA_NG_PLACEMENTS:
            errors.append(f"{where}.placement: '{screen.get('placement')}' is not one of {RAMKA_NG_PLACEMENTS}")
        if screen.get("tablet"):
            tablets += 1
        stand = screen.get("stand")
        if stand is not None and not (isinstance(stand, str) and _ENTITY_ID.match(stand)):
            errors.append(f"{where}.stand: '{stand}' is not an entity id")
        if not isinstance(screen.get("local", False), bool):
            errors.append(f"{where}.local: '{screen.get('local')}' is not true or false")
        if not isinstance(screen.get("appliance_control", True), bool):
            errors.append(f"{where}.appliance_control: '{screen.get('appliance_control')}' is not true or false")
        areas = screen.get("appliance_areas") or []
        # An id of digits alone is a number in YAML.
        if not (isinstance(areas, list) and all(isinstance(a, (str, int)) and not isinstance(a, bool) and _SLUG.match(str(a)) for a in areas)):
            errors.append(f"{where}.appliance_areas: '{areas}' is not a list of area ids")
        room = screen.get("room")
        if room is not None and rooms is not None and room not in rooms:
            errors.append(f"{where}.room: '{room}' is not a room of the home")
    if tablets > 1:
        errors.append(f"ng.screens: tablet is true on {tablets} screens, at most one allowed")
    return errors


def service_files(service: dict) -> list[str]:
    """The files a `container` service puts into a home (SPEC-015): compose file, the files built or
    mounted with it, the env example. A `firmware` service has none."""
    if service.get("kind") != "container":
        return []
    return [service["compose"], *(service.get("files") or []), *([service["env_example"]] if service.get("env_example") else [])]


def _notice_example_errors(comp_dir: Path, kinds: dict) -> list[str]:
    """Problems of the example notices a component documents in `notices/examples/*.json`."""
    from notices import validate_notice
    errors = []
    for file in sorted((comp_dir / "notices/examples").glob("*.json")):
        try:
            example = json.loads(file.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            errors.append(f"{file}: cannot read: {exc}")
            continue
        errors += [f"{file}: {problem}" for problem in validate_notice(example, kinds)]
    return errors


def _quantity_errors(path: Path, data: dict, root: Path) -> list[str]:
    """Quantities named on provided and consumed entries that the catalog's `quantities/` lacks."""
    if not (root / "quantities").is_dir():
        return []
    from notices import quantity_ids
    known = quantity_ids(root)
    entries = [("provides.entities", e) for e in (data.get("provides") or {}).get("entities") or []]
    entries += [("consumes", e) for e in data.get("consumes") or []]
    return [f"{path}: {where}: unknown quantity '{e['quantity']}' on '{e.get('id')}' (no quantities/{e['quantity']}.yaml)"
            for where, e in entries if isinstance(e, dict) and "quantity" in e and e["quantity"] not in known]


def check_component(path: Path) -> list[str]:
    path = Path(path)
    data, err = _load_yaml(path)
    if err:
        return [err]
    errors = _schema_errors("component", data, str(path))
    if errors:
        return errors
    comp_dir = path.parent
    if data["id"] != comp_dir.name:
        errors.append(f"{path}: id '{data['id']}' does not match directory '{comp_dir.name}'")
    root = _catalog_root(path)
    for label, rel, repo_relative in _artifact_paths(data["artifacts"]):
        base = root if repo_relative else comp_dir
        target = base / rel
        if "<" in rel:
            target = target.parent
        if not target.exists():
            errors.append(f"{path}: {label}: path does not exist: {rel}")
    # The tag a package pulls its external components from is the component's own version; it is a
    # literal in the file (a remote package cannot take a substitution there), so it is checked here.
    esphome = data["artifacts"].get("esphome") or {}
    tag = f"{data['id']}/{data['version']}"
    package_files = [pkg["file"] for pkg in esphome.get("packages") or []]
    factory_file = esphome.get("factory")
    # Local !include packages and additional factory variants are part of the same release.
    # Scan the firmware tree too, so extracting a shared package cannot hide a stale ref.
    firmware_files = sorted(set(package_files + ([factory_file] if factory_file else []) +
                                _esphome_source_files(comp_dir)))
    uses_catalog_components = False
    for rel in firmware_files:
        if (comp_dir / rel).is_file():
            for ref in _external_component_refs(comp_dir / rel):
                uses_catalog_components = True
                if ref != tag:
                    errors.append(f"{path}: {rel}: external_components ref '{ref}' must be '{tag}' (the manifest's version)")
    # The project version is what a flashed board reports, and a home reads it to know which release
    # the board runs, so every package that has one follows the manifest (a remote package cannot
    # take a substitution). Widened from firmware with external components only: bermuda-presence's
    # proxy still said 0.1.0 at 0.2.1, so its boards could not be told apart (2026-10-30).
    for rel in firmware_files:
        if (comp_dir / rel).is_file():
            found = _esphome_project_version(comp_dir / rel)
            if found is not None and found != data["version"]:
                errors.append(f"{path}: {rel}: esphome.project.version '{found}' must be '{data['version']}' (the manifest's version)")
    # A firmware that ships its own external components is released as one unit with them, so its
    # factory image's import URL names the same tag. Narrow on purpose: other components' factory
    # images are not checked.
    if uses_catalog_components:
        for rel in firmware_files:
            if (comp_dir / rel).is_file():
                found = _import_url_tag(comp_dir / rel)
                if found is not None and found != tag:
                    errors.append(f"{path}: {rel}: dashboard_import package_import_url tag '{found}' must be '{tag}' (the manifest's version)")
    install = data["artifacts"].get("install_path")
    if install and install.split("/")[2] != data["id"]:
        errors.append(f"{path}: artifacts.install_path: '{install}' must be www/domosenso/{data['id']}/<version>/")
    if not install and any(c.endswith(".js") for c in data["artifacts"].get("dashboard_cards") or []):
        errors.append(f"{path}: artifacts.install_path: required with JavaScript dashboard_cards")
    if data.get("photo") and not (root / data["photo"]).exists():  # from the catalog root, like a device's
        errors.append(f"{path}: photo: path does not exist: {data['photo']}")
    for group in ("requires", "optional"):
        for n, item in enumerate(data["devices"].get(group) or []):
            for device_id in item.get("recommend") or []:
                if not _exists_device(root, device_id):
                    errors.append(f"{path}: devices.{group}.{n}.recommend: unknown device '{device_id}' "
                                  f"(no devices/{device_id}.yaml)")
    en, en_err = _load_translation(comp_dir / "translations" / f"{SOURCE_LANGUAGE}.json")
    if en is None:
        errors.append(f"{path}: description_key '{data['description_key']}' cannot be resolved: {en_err}")
    elif data["description_key"] not in en:
        errors.append(f"{path}: description_key '{data['description_key']}' is not in translations/en.json")
    if "assistant" in data:
        from assistant_contract import load_definition
        try:
            load_definition(comp_dir, data, strict_translations=True)
        except ValueError as exc:
            errors.append(f"{path}: {exc}")
    if "assistant_actions" in data:
        from assistant_actions import load_actions
        try:
            load_actions(comp_dir, data, strict_translations=True)
        except ValueError as exc:
            errors.append(f"{path}: {exc}")
    errors += _quantity_errors(path, data, root)
    if "notices" in data:
        from notices import check_references, load_notices
        try:
            kinds = load_notices(comp_dir, data, root)
        except ValueError as exc:
            errors.append(str(exc))
        else:
            errors += [f"{path}: {problem}" for problem in check_references(data, kinds, root)]
            errors += _notice_example_errors(comp_dir, kinds)
    return errors


def install_dir(manifest: dict) -> str | None:
    """artifacts.install_path with <version> filled in, e.g. www/domosenso/ramka/0.1.0/ (None without one)."""
    install = (manifest.get("artifacts") or {}).get("install_path")
    return install.replace("<version>", manifest["version"]) if install else None


def install_files(component_dir: Path, manifest: dict) -> list[str]:
    """What goes under install_dir, as paths from the component directory: every file in the
    directories that hold the dashboard cards (with their lib/), and translations/*.json. Tests
    (*.test.mjs) and test helpers (testing/) stay behind."""
    component_dir = Path(component_dir)
    cards = [c for c in (manifest.get("artifacts") or {}).get("dashboard_cards") or [] if c.endswith(".js")]
    roots = sorted({Path(c).parts[0] for c in cards})
    files = set()
    for top in roots:
        for f in (component_dir / top).rglob("*"):
            rel = f.relative_to(component_dir)
            if f.is_file() and "testing" not in rel.parts and not f.name.endswith(".test.mjs"):
                files.add(rel.as_posix())
    if cards:
        files |= {f.relative_to(component_dir).as_posix() for f in (component_dir / "translations").glob("*.json")}
    return sorted(files)


# Home Assistant serves /local/ for 31 days without asking again, and a module's relative imports drop
# the `?v=` of the URL it was loaded from. So the files of a version directory are imported with that
# version's hash, or a browser keeps an old lib/ module or translation next to a new card whenever the
# same path gets new contents (a dev render, a tag rendered after one). A dynamic import() appends its
# importer's own query instead (`new URL(import.meta.url).search`), so the two give the same URL.
_RELATIVE_IMPORT = re.compile(r"""(\b(?:from|import)\s*)(["'])(\.\.?/[^"'?#\s]+)\2""")
VERSION_LENGTH = 8
# Part of the hash: how the files are written. A card URL a browser holds from before the imports were
# versioned (a dev render's hash of the same files) must not come back with other contents.
_WRITTEN_AS = "imports versioned\n"


def install_version(component_dir: Path, manifest: dict) -> str:
    """The `?v=` of a component's installed files: a hash of the path and contents of every file
    install_files lists, as they are in the catalog, and of how `versioned` writes them."""
    component_dir = Path(component_dir)
    listing = _WRITTEN_AS + "".join(f"{rel}\0{hashlib.sha256((component_dir / rel).read_bytes()).hexdigest()}\n"
                      for rel in install_files(component_dir, manifest))
    return hashlib.sha256(listing.encode()).hexdigest()[:VERSION_LENGTH]


def versioned(rel: str, content: bytes, version: str) -> bytes:
    """An installed file as it is written: a JavaScript module's relative static imports and re-exports
    get `?v=<version>`; every other file, and a specifier that has a query already, is left as it is."""
    if not rel.endswith((".js", ".mjs")):
        return content
    text = _RELATIVE_IMPORT.sub(lambda m: f"{m[1]}{m[2]}{m[3]}?v={version}{m[2]}", content.decode("utf-8"))
    return text.encode("utf-8")


def _translation_values(key, value, anchor_keys=()):
    if key in anchor_keys:
        return value if isinstance(value, list) else None
    if key.startswith("meta.assistant.") and key.endswith(".examples"):
        if isinstance(value, list) and 1 <= len(value) <= 3 and all(
            isinstance(item, str) and 1 <= len(item) <= 300 for item in value
        ):
            return value
        return None
    return [value] if isinstance(value, str) else None


def check_translations(component_dir: Path) -> tuple[list[str], list[str]]:
    """Errors: invalid JSON, a key in de/pl that en lacks, ß in de. Warnings: a key en has that de/pl lack."""
    component_dir = Path(component_dir)
    tdir = component_dir / "translations"
    errors: list[str] = []
    warnings: list[str] = []
    en, en_err = _load_translation(tdir / f"{SOURCE_LANGUAGE}.json")
    if en is None:
        return [en_err], []
    anchor_keys = set()
    manifest, _ = _load_yaml(component_dir / 'component.yaml')
    if isinstance(manifest, dict) and 'assistant' in manifest:
        from assistant_contract import load_definition
        try:
            definitions, _ = load_definition(component_dir, manifest)
            anchor_keys = {cap['client']['anchors_key'] for cap in definitions['capabilities'] if 'client' in cap}
        except ValueError:
            pass  # check_component reports the invalid declaration; lists still fail below.
    owned = _notice_keys(component_dir, manifest) if isinstance(manifest, dict) and "notices" in manifest else set()
    for key, value in en.items():
        if _translation_values(key, value, anchor_keys) is None:
            errors.append(f"{tdir / 'en.json'}: {key}: value must be a string (assistant examples: 1–3 bounded strings)")
    for lang in LANGUAGES:
        if lang == SOURCE_LANGUAGE:
            continue
        file = tdir / f"{lang}.json"
        if not file.exists():
            warnings.append(f"{file}: missing, every key falls back to en")
            continue
        flat, err = _load_translation(file)
        if flat is None:
            errors.append(err)
            continue
        for key, value in flat.items():
            if key not in en:
                errors.append(f"{file}: key '{key}' is not in en.json")
            strings = _translation_values(key, value, anchor_keys)
            if strings is None:
                errors.append(f"{file}: {key}: value must be a string (assistant examples: 1–3 bounded strings)")
            elif lang == "de" and any("ß" in text for text in strings):
                errors.append(f"{file}: {key}: Swiss Standard German writes 'ss', never 'ß'")
        for key in en:
            if key not in flat and key not in owned:
                warnings.append(f"{file}: key '{key}' missing, falls back to en")
    if isinstance(manifest, dict) and "notices" in manifest:
        errors += _notice_translation_errors(component_dir, manifest, tdir)
    return errors, warnings


def _notice_keys(component_dir: Path, manifest: dict) -> set[str]:
    """The translation keys the declared notice kinds own; empty when the declaration is invalid."""
    from notices import read_kinds, text_keys
    try:
        return {key for kind in read_kinds(component_dir, manifest) for key in text_keys(kind)}
    except ValueError:
        return set()  # check_component reports the invalid declaration.


def _notice_translation_errors(component_dir: Path, manifest: dict, tdir: Path) -> list[str]:
    """Every key a declared kind needs (SPEC-076) must be in en, de and pl: missing in de or pl is an error."""
    from notices import read_kinds, text_keys
    try:
        kinds = read_kinds(component_dir, manifest)
    except ValueError:
        return []
    errors = []
    for lang in LANGUAGES:
        file = tdir / f"{lang}.json"
        flat, err = _load_translation(file)
        if flat is None and file.exists():
            continue  # unreadable: reported above.
        for kind in kinds:
            for key in text_keys(kind):
                if key not in (flat or {}):
                    errors.append(f"{file}: {key}: notice text of kind '{kind['id']}' is missing")
    return errors


def _exists_component(catalog: Path, component_id: str) -> bool:
    return (catalog / "components" / component_id / "component.yaml").is_file()


def _exists_device(catalog: Path, device_id: str) -> bool:
    return (catalog / "devices" / f"{device_id}.yaml").is_file()


def check_scene(path: Path, catalog: Path) -> list[str]:
    path, catalog = Path(path), Path(catalog)
    data, err = _load_yaml(path)
    if err:
        return [err]
    errors = _schema_errors("scene", data, str(path))
    if errors:
        return errors
    if data["id"] != path.stem:
        errors.append(f"{path}: id '{data['id']}' does not match file name '{path.stem}'")
    for cid in data["components"]:
        if not _exists_component(catalog, cid):
            errors.append(f"{path}: components: unknown component '{cid}'")
    for did in data["devices"]:
        if not _exists_device(catalog, did):
            errors.append(f"{path}: devices: unknown device '{did}'")
    for entity in data.get("attributes") or {}:
        if entity not in data["states"]:
            errors.append(f"{path}: attributes: '{entity}' has attributes but no state in states")
    tablet = data["tablet"]
    if tablet:
        if tablet["mode"] not in RAMKA_MODES:
            errors.append(f"{path}: tablet.mode '{tablet['mode']}' is not one of {RAMKA_MODES}")
        if "page" in tablet:
            if tablet["mode"] != "ambient":
                errors.append(f"{path}: tablet.page is only valid with mode 'ambient', not '{tablet['mode']}'")
            if tablet["page"] not in RAMKA_PAGES:
                errors.append(f"{path}: tablet.page '{tablet['page']}' is not one of {RAMKA_PAGES}")
    return errors


def check_device(path: Path, catalog: Path | None = None) -> list[str]:
    """Schema; with `catalog`, also the component it belongs to and its translation keys."""
    path = Path(path)
    data, err = _load_yaml(path)
    if err:
        return [err]
    errors = _schema_errors("device", data, str(path))
    if errors:
        return errors
    if data["id"] != path.stem:
        errors.append(f"{path}: id '{data['id']}' does not match file name '{path.stem}'")
    if "tablet" in data and data["component"] != "ramka":
        errors.append(f"{path}: tablet: only a device of component ramka carries a tablet profile")
    if catalog is not None:
        catalog = Path(catalog)
        if not _exists_component(catalog, data["component"]):
            errors.append(f"{path}: component: unknown component '{data['component']}'")
        else:
            en, en_err = _load_translation(
                catalog / "components" / data["component"] / "translations" / f"{SOURCE_LANGUAGE}.json"
            )
            if en is None:
                errors.append(f"{path}: translation keys cannot be resolved: {en_err}")
            else:
                for field in ("description_key", "does_key"):
                    if data[field] not in en:
                        errors.append(f"{path}: {field} '{data[field]}' is not in the component's en.json")
    if data.get("photo") and catalog is not None and not (catalog / data["photo"]).exists():
        errors.append(f"{path}: photo: path does not exist: {data['photo']}")
    if "dimensions" in data:
        errors += check_dimensions(path, data, catalog)
    return errors


# SPEC-040: a letter on a drawing is a single-character <text> element.
DRAWING_KEY = re.compile(r"<text\b[^>]*>\s*([A-Z])\s*</text>")


def check_dimensions(path: Path, data: dict, catalog: Path | None) -> list[str]:
    """Keys unique, `checked` not in the future, and (with `catalog`) the drawing names exactly the keys."""
    import datetime

    errors = []
    dims = data["dimensions"]
    keys = [item["key"] for item in dims["items"]]
    if len(set(keys)) != len(keys):
        errors.append(f"{path}: dimensions: duplicate key")
    today = datetime.date.today()
    for item in dims["items"]:
        try:
            if datetime.date.fromisoformat(item["checked"]) > today:
                errors.append(f"{path}: dimensions.{item['key']}: checked {item['checked']} is in the future")
        except ValueError:
            errors.append(f"{path}: dimensions.{item['key']}: checked is not a date")
    expected = f"devices/dimensions/{data['id']}.svg"
    if dims["drawing"] != expected:
        errors.append(f"{path}: dimensions.drawing: expected {expected}")
    elif catalog is not None:
        drawing = Path(catalog) / dims["drawing"]
        if not drawing.is_file():
            errors.append(f"{path}: dimensions.drawing: path does not exist: {dims['drawing']}")
        else:
            drawn = DRAWING_KEY.findall(drawing.read_text(encoding="utf-8"))
            if sorted(drawn) != sorted(keys):
                errors.append(f"{path}: dimensions: drawing letters {sorted(drawn)} differ from keys {sorted(keys)}")
    return errors


def manifest_kinds(catalog: Path) -> set[str]:
    """Every `kind` a manifest names under `devices.requires` or `devices.optional`."""
    kinds = set()
    for manifest in Path(catalog).glob("components/*/component.yaml"):
        data, _ = _load_yaml(manifest)
        devices = data.get("devices") if isinstance(data, dict) else None
        for group in ("requires", "optional"):
            for item in (devices or {}).get(group) or []:
                if isinstance(item, dict) and isinstance(item.get("kind"), str):
                    kinds.add(item["kind"])
    return kinds


def check_kind(path: Path, catalog: Path) -> list[str]:
    """Schema, file name, and a kind some manifest names (SPEC-010: `kinds/<kind>.yaml`)."""
    path = Path(path)
    data, err = _load_yaml(path)
    if err:
        return [err]
    errors = _schema_errors("kind", data, str(path))
    if errors:
        return errors
    if data["id"] != path.stem:
        errors.append(f"{path}: id '{data['id']}' does not match file name '{path.stem}'")
    # A kind with effects is itself consumed by the graph, even in a home
    # without a catalog component for the appliance (SPEC-118).
    for effect in data.get("effects", []):
        quantity = effect["quantity"]
        if not (catalog / "quantities" / f"{quantity}.yaml").is_file():
            errors.append(f"{path}: unknown quantity '{quantity}' in effects")
    if "effects" not in data and data["id"] not in manifest_kinds(catalog):
        errors.append(f"{path}: no manifest names kind '{data['id']}' under devices")
    return errors


def check_quantity(path: Path, catalog: Path) -> list[str]:
    """Schema and file name (SPEC-076: `quantities/<id>.yaml`)."""
    path = Path(path)
    data, err = _load_yaml(path)
    if err:
        return [err]
    errors = _schema_errors("quantity", data, str(path))
    if errors:
        return errors
    if data["id"] != path.stem:
        errors.append(f"{path}: id '{data['id']}' does not match file name '{path.stem}'")
    return errors


def check_category(path: Path, catalog: Path) -> list[str]:
    """Schema, file name, and the kinds and devices it names (SPEC-028 Amendment 5: `categories/<id>.yaml`)."""
    path = Path(path)
    data, err = _load_yaml(path)
    if err:
        return [err]
    errors = _schema_errors("category", data, str(path))
    if errors:
        return errors
    if data["id"] != path.stem:
        errors.append(f"{path}: id '{data['id']}' does not match file name '{path.stem}'")
    for key, directory in (("kinds", "kinds"), ("devices", "devices")):
        for ref in data.get(key, []):
            if not (Path(catalog) / directory / f"{ref}.yaml").is_file():
                errors.append(f"{path}: {key} names '{ref}', which is not in {directory}/")
    return errors


def scenes_for(catalog: Path) -> dict[str, list[str]]:
    """Component or device id -> ids of the scenes that reference it, derived from the scene files."""
    index: dict[str, list[str]] = {}
    scenes_dir = Path(catalog) / "scenes"
    if not scenes_dir.is_dir():
        return index
    for file in sorted(scenes_dir.glob("*.yaml")):
        data, _ = _load_yaml(file)
        if not isinstance(data, dict):
            continue
        scene_id = data.get("id", file.stem)
        for key in ("components", "devices"):
            items = data.get(key)
            for item in items if isinstance(items, list) else []:
                if not isinstance(item, str):
                    continue  # check_scene reports it; the index only holds ids
                scenes = index.setdefault(item, [])
                if scene_id not in scenes:
                    scenes.append(scene_id)
    return {k: sorted(v) for k, v in index.items()}


def check_catalog(catalog: Path) -> tuple[list[str], list[str]]:
    catalog = Path(catalog)
    errors: list[str] = []
    warnings: list[str] = []
    if not (catalog / "components").is_dir():
        return [f"{catalog}: no components/ directory (wrong --catalog path?)"], []
    for manifest in sorted((catalog / "components").glob("*/component.yaml")):
        errors += check_component(manifest)
        t_err, t_warn = check_translations(manifest.parent)
        errors += t_err
        warnings += t_warn
    for sub, check in (("scenes", lambda p: check_scene(p, catalog)), ("devices", lambda p: check_device(p, catalog)),
                       ("kinds", lambda p: check_kind(p, catalog)),
                       ("quantities", lambda p: check_quantity(p, catalog)),
                       ("categories", lambda p: check_category(p, catalog))):
        directory = catalog / sub
        if directory.is_dir():
            for file in sorted(directory.glob("*.yaml")):
                errors += check(file)
    # SPEC-072: the `ng` of every example home's ramka inputs; rooms are checked where the home's rooms
    # are known (the NG dashboard render), not here.
    for inputs_file in sorted(catalog.glob("examples/*/inputs/ramka*.yaml")):
        data = yaml.safe_load(inputs_file.read_text(encoding="utf-8")) or {}
        if isinstance(data, dict):
            errors += [f"{inputs_file}: {e}" for e in check_ramka_ng(data)]
    return errors, warnings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--catalog", type=Path, default=REPO, help="catalog root (default: this repository)")
    parser.add_argument("--strict", action="store_true", help="warnings fail the check too")
    args = parser.parse_args(argv)
    errors, warnings = check_catalog(args.catalog)
    for message in errors:
        print(f"ERROR   {message}")
    for message in warnings:
        print(f"WARNING {message}")
    print(f"{len(errors)} error(s), {len(warnings)} warning(s)")
    if errors or (args.strict and warnings):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
