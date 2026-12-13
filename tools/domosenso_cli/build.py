"""Turn a component, as it is at its tag, into the files of a home and write them.

`plan_outputs` renders and collects every file a component puts into the home (in memory, with the
destination relative to the home root); `write_outputs` applies them under the ownership rules of
SPEC-002 section 1.4: a managed file edited by hand is refused, a file the lock gives to another
component is refused, a file nobody owns is taken over only when its bytes already equal the output.
"""
from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

import yaml

from assistant_actions import compile_actions, load_actions
from assistant_contract import compile_profile, load_definition, parse_bindings, split_runtime_profile
from assistant_metadata import compile_metadata
from catalog_check import install_dir, install_files, install_version, service_files, versioned
from domosenso_cli import dev_render, stamps
from domosenso_cli.catalog import Catalog
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import ComponentEntry, HomeConfig
from domosenso_cli.home_inputs import load_home_inputs
from domosenso_cli.lock import FileRecord, Lock
from notices import home_file_text
from domosenso_render import LANG_SUFFIX, RenderError, render_component, render_device_files

CACHE_DIR = Path(".domosenso") / "cache"
INSTANCE_DIR = "instance/"
BLUEPRINTS = "ha/blueprints/"
SHORT_SHA = 12


@dataclass
class Output:
    dest: str  # relative to the home root, POSIX form
    content: bytes
    from_: str  # the source inside the component
    layer: str = "managed"
    mode: int | None = None  # 0o755 for a script the catalog keeps executable (a host service's install.sh)


def sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def open_catalog(home: HomeConfig) -> Catalog:
    return Catalog(home.catalog_source(), home.root / CACHE_DIR)


def git_short_head(path: Path) -> str:
    """The commit a catalog working tree is on, for the stamp of a `--catalog-dev` render."""
    done = subprocess.run(["git", "-C", str(path), "rev-parse", f"--short={SHORT_SHA}", "HEAD"], capture_output=True)
    if done.returncode != 0:
        raise DomosensoError(f"{path} is not a git repository with a commit: {done.stderr.decode().strip()}")
    return done.stdout.decode().strip()


def git_head_date(path: Path) -> str:
    """The date of a catalog working tree's HEAD, YYYY-MM-DD: a dev render's release date (SPEC-023)."""
    done = subprocess.run(["git", "-C", str(path), "log", "-1", "--format=%cs", "HEAD"], capture_output=True)
    if done.returncode != 0:
        raise DomosensoError(f"{path} is not a git repository with a commit: {done.stderr.decode().strip()}")
    return done.stdout.decode().strip()


def load_manifest(component_dir: Path) -> dict:
    path = Path(component_dir) / "component.yaml"
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as exc:
        raise DomosensoError(f"{path}: {exc}") from exc
    if not isinstance(data, dict):
        raise DomosensoError(f"{path}: expected a mapping at the top level")
    return data


def load_inputs(entry: ComponentEntry) -> dict:
    try:
        data = yaml.safe_load(entry.inputs.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise DomosensoError(f"inputs file for {entry.id} not found: {entry.inputs}") from None
    except (OSError, yaml.YAMLError, UnicodeDecodeError) as exc:
        raise DomosensoError(f"inputs file {entry.inputs}: {exc}") from exc
    if data is None:
        return {}
    if not isinstance(data, dict):
        raise DomosensoError(f"inputs file {entry.inputs}: expected a mapping at the top level")
    return data


def resource_urls(component_dir: Path) -> list[str]:
    """The Lovelace resources (type module) the component's cards need, each with the version
    directory's `?v=` (the one their imports carry, catalog_check.install_version)."""
    manifest = load_manifest(component_dir)
    target = install_dir(manifest)
    if not target:
        return []
    www = target.removeprefix("www/")
    version = install_version(component_dir, manifest)
    return [f"/local/{www}{c}?v={version}" for c in (manifest.get("artifacts") or {}).get("dashboard_cards") or []
            if c.endswith(".js")]


def _config_prefix(home: HomeConfig) -> str:
    return _dir_prefix(home, home.config_dir, "config_dir")


def _dir_prefix(home: HomeConfig, directory: Path, name: str) -> str:
    relative = Path(os.path.relpath(directory, home.root))
    if relative.parts[:1] == ("..",):
        raise DomosensoError(f"{name} {directory} is outside the home {home.root}")
    return "" if relative == Path(".") else relative.as_posix() + "/"


def is_dashboard_template(name: str) -> bool:
    """A template rendered per language (`*.lang.yaml.j2`) has labels: it is a dashboard; so is a
    template named `dashboard*`, as before."""
    return Path(name).name.endswith(LANG_SUFFIX) or Path(name).name.startswith("dashboard")


def _template_destination(entry: ComponentEntry, key: str, lang: str | None) -> str:
    """Where a rendered template goes, relative to config_dir. `key` is the template's output name:
    `package.yaml`, `dashboard.<lang>.yaml`, ..."""
    chosen = entry.outputs.get(key)
    if chosen is None:
        # Home Assistant names a package after its file and refuses a hyphen in that name, so a
        # package file carries the id with underscores (as tools/ha-check.sh installs it).
        package = entry.id.replace("-", "_")
        if key == "package.yaml":
            chosen = f"packages/{package}.yaml"
        elif key == "dashboard.<lang>.yaml":
            chosen = f"dashboards/{entry.id}.<lang>.yaml"
        elif key.endswith(".<lang>.yaml"):
            # Any other language template has labels too, so it is a dashboard (ramka's settings).
            chosen = f"dashboards/{key}"
        else:
            chosen = f"packages/{package}_{key}"
    return chosen.replace("<lang>", lang) if lang else chosen


def _read(component_dir: Path, rel: str) -> bytes:
    try:
        return (component_dir / rel).read_bytes()
    except OSError as exc:
        raise DomosensoError(f"{component_dir.name}: cannot read {rel}: {exc.strerror or exc}") from exc


def plan_outputs(
    home: HomeConfig,
    entry: ComponentEntry,
    component_dir: Path,
    version: str,
    sha: str,
    instance: bool = False,
    dirty: bool = False,
) -> list[Output]:
    component_dir = Path(component_dir)
    cid = entry.id
    manifest = load_manifest(component_dir)
    if manifest.get("version") != version:
        raise DomosensoError(f"{cid}/{version}: component.yaml says version {manifest.get('version')}")
    if "assistant" in manifest:
        try:
            load_definition(component_dir, manifest)
        except ValueError as exc:
            raise DomosensoError(f"{cid}: {exc}") from exc
    if "assistant_actions" in manifest:
        try:
            load_actions(component_dir, manifest)
        except ValueError as exc:
            raise DomosensoError(f"{cid}: {exc}") from exc
    artifacts = manifest.get("artifacts") or {}
    prefix = _config_prefix(home)
    outputs: list[Output] = []

    def add(rel_dest: str, content: bytes, from_: str, layer: str = "managed") -> None:
        outputs.append(Output(prefix + rel_dest, content, from_, layer))

    templates_dir = component_dir / "templates"
    names = sorted(p.relative_to(templates_dir).as_posix() for p in templates_dir.rglob("*.j2")) if templates_dir.is_dir() else []
    if "assistant_actions" not in manifest:
        names = [n for n in names if n != "assistant-actions-bindings.yaml.j2"]
    wanted = [n for n in names if instance or not n.startswith(INSTANCE_DIR)]
    home_kwargs = {}
    if manifest.get("uses_home"):
        shared = load_home_inputs(home)
        # "optional" passes None through: the templates test `home` themselves
        if shared is None and manifest["uses_home"] is True:
            raise DomosensoError(f"{cid}: uses home inputs, but domosenso.yaml names no home_inputs")
        home_kwargs["home"] = shared
    if wanted:
        with tempfile.TemporaryDirectory() as scratch:
            source = _renderable_copy(component_dir, Path(scratch) / "src", instance)
            out = Path(scratch) / "out"
            try:
                render_component(
                    source, load_inputs(entry), out, entry.langs,
                    stamp_text=stamps.stamp(cid, version, sha[:SHORT_SHA], dirty), **home_kwargs,
                )
            except RenderError as exc:
                raise DomosensoError(f"{cid}: render failed: {exc}") from exc
            except (TypeError, ValueError, OSError, yaml.YAMLError) as exc:
                notes = getattr(exc, "__notes__", [])
                raise DomosensoError(f"{cid}: render failed: {notes[0] + ': ' if notes else ''}{exc}") from exc
            for name in wanted:
                if name.endswith(LANG_SUFFIX):
                    stem = name[: -len(LANG_SUFFIX)]
                    produced = [(f"{stem}.<lang>.yaml", lang, f"{stem}.{lang}.yaml") for lang in entry.langs]
                else:
                    plain = name[: -len(".j2")]
                    produced = [(plain, None, plain)]
                for key, lang, rendered in produced:
                    if not (out / rendered).is_file():
                        continue  # rendered empty: an optional output its inputs leave out
                    content = (out / rendered).read_bytes()
                    if f"templates/{name}" == (manifest.get("assistant") or {}).get("bindings"):
                        try:
                            bindings = parse_bindings(content)
                            profile = compile_profile(component_dir, manifest, bindings, version, sha, dirty)
                            metadata = compile_metadata(component_dir, manifest, bindings, version, sha, dirty)
                        except ValueError as exc:
                            raise DomosensoError(f"{cid}: {exc}") from exc
                        legacy, runtime = split_runtime_profile(profile)
                        for directory, artifact in (("assistant", legacy), ("assistant-runtime", runtime),
                                                    ("assistant-metadata", metadata)):
                            if artifact is None:
                                continue
                            encoded = (stamps.stamp(cid, version, sha[:SHORT_SHA], dirty) + "\n" +
                                       yaml.safe_dump(artifact, allow_unicode=True, sort_keys=False)).encode("utf-8")
                            add(f"domosenso/{directory}/{cid}.yaml", encoded, manifest["assistant"]["definition"])
                    elif f"templates/{name}" == (manifest.get("assistant_actions") or {}).get("bindings"):
                        try:
                            profile = compile_actions(component_dir, manifest, yaml.safe_load(content), version, sha, dirty)
                        except ValueError as exc:
                            raise DomosensoError(f"{cid}: {exc}") from exc
                        encoded = (stamps.stamp(cid, version, sha[:SHORT_SHA], dirty) + "\n" +
                                   yaml.safe_dump(profile, allow_unicode=True, sort_keys=False)).encode("utf-8")
                        add(f"domosenso/assistant-actions/{cid}.yaml", encoded, manifest["assistant_actions"]["definition"])
                    elif name.startswith(INSTANCE_DIR):  # the home's own once written: no stamp, it is not "do not edit"
                        text = stamps.body(content.decode("utf-8")).encode("utf-8")
                        add(_instance_destination(rendered), text, f"templates/{name}", "instance")
                    else:
                        add(_template_destination(entry, key, lang), content, f"templates/{name}")

    if "notices" in manifest:
        # JSON has no comment line for a stamp; the lock's sha256 record is what tracks it
        try:
            notices_text = home_file_text(component_dir, manifest)
        except ValueError as exc:
            raise DomosensoError(f"{cid}: {exc}") from exc
        add(f"domosenso/notices/{cid}.json", notices_text.encode("utf-8"), manifest["notices"]["definition"])

    target = install_dir(manifest)
    if target:
        version_query = install_version(component_dir, manifest)
        for rel in install_files(component_dir, manifest):
            add(f"{target}{rel}", versioned(rel, _read(component_dir, rel), version_query), rel)
    for key in ("shell", "themes"):
        for rel in artifacts.get(key) or []:
            add(f"{key}/{Path(rel).name}", _read(component_dir, rel), rel)
    for rel in artifacts.get("ha_blueprints") or []:
        if not rel.startswith(BLUEPRINTS):
            raise DomosensoError(f"{cid}: blueprint {rel} is not under {BLUEPRINTS}<domain>/")
        add(f"blueprints/{rel[len(BLUEPRINTS):]}", _read(component_dir, rel), rel)

    if instance:
        outputs.extend(_esphome_devices(home, entry, component_dir, manifest))
        for service in artifacts.get("services") or []:
            # A container service's files go to services/<name>/ at the home's root, the home's own
            # from then on (SPEC-015); a plain path is a tag from before SPEC-015 and is left alone.
            if isinstance(service, dict) and service.get("kind") == "host":
                # SPEC-064: a host service's whole tree, folders kept: it is installed on another machine.
                root = component_dir / service["root"]
                for path in sorted(p for p in root.rglob("*") if p.is_file() and "__pycache__" not in p.parts):
                    rel = path.relative_to(component_dir).as_posix()
                    # the catalog's executable bit goes along: the README runs `sudo ./install.sh`
                    executable = path.stat().st_mode & 0o111
                    outputs.append(Output(f"services/{service['name']}/{path.relative_to(root).as_posix()}",
                                          _read(component_dir, rel), rel, "instance", 0o755 if executable else None))
            elif isinstance(service, dict):
                for rel in service_files(service):
                    outputs.append(Output(f"services/{service['name']}/{Path(rel).name}",
                                          _read(component_dir, rel), rel, "instance"))

    seen: dict[str, str] = {}
    for output in outputs:
        if output.dest in seen:
            raise DomosensoError(f"{cid}: {seen[output.dest]} and {output.from_} both go to {output.dest}")
        seen[output.dest] = output.from_
    return sorted(outputs, key=lambda o: o.dest)


def _esphome_devices(home: HomeConfig, entry: ComponentEntry, component_dir: Path, manifest: dict) -> list[Output]:
    """The thin ESPHome device files of `artifacts.esphome.devices`, one per item, into esphome_dir."""
    devices = ((manifest.get("artifacts") or {}).get("esphome") or {}).get("devices")
    if not devices:
        return []
    try:
        rendered = render_device_files(component_dir, load_inputs(entry))
    except RenderError as exc:
        raise DomosensoError(f"{entry.id}: render failed: {exc}") from exc
    prefix = _dir_prefix(home, home.esphome_dir, "esphome_dir")
    return [Output(prefix + name, text.encode("utf-8"), devices["template"], "instance") for name, text in rendered]


def _renderable_copy(component_dir: Path, destination: Path, instance: bool) -> Path:
    """Just what the renderer reads (templates, translations, the manifest for the `component` global);
    `templates/instance/` only for an instance
    render, so that a template of the home's own layer cannot fail a managed render for want of an input."""
    templates = component_dir / "templates"
    has_actions = "assistant_actions" in load_manifest(component_dir)

    def ignore(directory: str, names: list[str]) -> list[str]:
        skipped = []
        if Path(directory) == templates:
            if not instance:
                skipped.append(INSTANCE_DIR.rstrip("/"))
            if not has_actions:
                skipped.append("assistant-actions-bindings.yaml.j2")
        return skipped

    shutil.copytree(templates, destination / "templates", ignore=ignore)
    if (component_dir / "translations").is_dir():
        shutil.copytree(component_dir / "translations", destination / "translations")
    shutil.copy2(component_dir / "component.yaml", destination / "component.yaml")
    return destination


def _instance_destination(rendered: str) -> str:
    """`instance/<path>` renders into the home at `<path>` under config_dir."""
    return rendered[len(INSTANCE_DIR):]


def write_outputs(
    home: HomeConfig, lock: Lock, cid: str, outputs: list[Output], force: bool = False, dev: bool = False
) -> list[tuple[str, str]]:
    """Write `outputs`; returns `("write"|"same"|"dev", dest)` per file. Nothing is written when any file is refused.

    A file that differs from the lock (or has no lock record) is replaced only when it is this
    component's own dev output: its sha256 equals what the dev-render inventory recorded for it
    (SPEC-019 B), so a second dev render and a later render from the tag both replace it, while a file
    edited after the dev render is refused as `hand-edited`. A file the inventory does not name is
    replaced when it has no lock record and its first line is this component's own dirty stamp, or,
    in a dev render, when it has a lock record and that stamp; otherwise it is refused (`not managed,
    differs` without a record, `hand-edited` with one). `dev` (a `--catalog-dev` render) reports `dev`
    instead of `write` for a file it replaces that differs from the lock. Ownership by another
    component is always refused."""
    entry = lock.components.get(cid)
    records = entry.files if entry else {}
    dev_files = own_dev_files(home, cid)
    plan: list[tuple[str, Output]] = []
    for output in outputs:
        other = lock.owner(output.dest)
        if other is not None and other != cid:
            raise DomosensoError(f"owned by {other}: {output.dest}")
        path = home.root / output.dest
        if path.exists() and not path.is_file():
            raise DomosensoError(f"not a file: {output.dest}")
        action = "write"
        if path.is_file():
            try:
                current = path.read_bytes()
            except OSError as exc:
                raise DomosensoError(f"cannot read {output.dest}: {exc.strerror or exc}") from exc
            if current == output.content:
                action = "same"
            else:
                record = records.get(output.dest)
                digest = sha256(current)
                off_lock = record is None or digest != record.sha256
                if off_lock and not force:
                    recorded = dev_files.get(output.dest)
                    if recorded is not None:
                        if recorded != digest:
                            raise DomosensoError(f"hand-edited: {output.dest}")
                    elif record is None:
                        if not _own_dirty_stamp(current, cid):
                            raise DomosensoError(f"not managed, differs: {output.dest}")
                    elif not (dev and _own_dirty_stamp(current, cid)):
                        raise DomosensoError(f"hand-edited: {output.dest}")
                if dev and off_lock:
                    action = "dev"
        plan.append((action, output))
    for action, output in plan:
        if action != "same":
            path = home.root / output.dest
            try:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(output.content)
                if output.mode:
                    path.chmod(output.mode)
            except OSError as exc:
                raise DomosensoError(f"cannot write {output.dest}: {exc.strerror or exc}") from exc
    return [(action, output.dest) for action, output in plan]


def file_sha(path: Path) -> str:
    try:
        return sha256(path.read_bytes())
    except OSError as exc:
        raise DomosensoError(f"cannot read {path}: {exc.strerror or exc}") from exc


def own_dev_files(home: HomeConfig, cid: str) -> dict[str, str]:
    """dest -> sha256 of each managed file the last `--catalog-dev` render of `cid` wrote."""
    files = dev_render.load(home.root).get(cid, {}).get("files", {})
    return {dest: f.get("sha256") for dest, f in files.items() if f.get("layer") == "managed"}


def _own_dirty_stamp(content: bytes, cid: str) -> bool:
    first = content.split(b"\n", 1)[0].decode("utf-8", errors="replace")
    found = stamps.parse(first)
    return found is not None and found.dirty and found.cid == cid


def parse_spec(spec: str) -> tuple[str, str]:
    """`<id>@<version>` as given on the command line."""
    cid, at, version = spec.partition("@")
    if not at or not cid or not version or "@" in version:
        raise DomosensoError(f"expected <id>@<version>, got {spec!r}")
    return cid, version


def file_records(home: HomeConfig, outputs: list[Output]) -> dict[str, FileRecord]:
    """The lock's record of each file as it is on disk."""
    return {o.dest: FileRecord(sha256((home.root / o.dest).read_bytes()), o.from_, o.layer) for o in outputs}
