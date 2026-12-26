#!/usr/bin/env python3
"""Render a component's Jinja templates for one instance.

Every templates/**/*.j2 renders to <out>/<same path without .j2>.
*.lang.yaml.j2 renders once per language to <name>.<lang>.yaml.
Other (plain) templates render once, with lang = "en".
A template whose output is only whitespace writes no file: an optional output (ramka's preview
dashboard) renders empty when its input is off.

Delimiters: the renderer uses [[ ... ]] for expressions, [% ... %] for blocks
and [# ... #] for comments. The default {{ }} and {% %} are left alone because
the files rendered here are Home Assistant YAML full of its own Jinja
templates; those pass through byte-identical, while [[ ... ]] still substitutes
inside them, e.g. "{{ is_state('input_select.[[ inputs.prefix ]]_mode', 'on') }}".

A nested YAML flow list needs spaces, `[ [ 80 ] ]`: `[[80]]` would read as an
expression, so a `[[` followed by anything but a letter or underscore is an error.

Template globals: t(key), inputs, lang, fail(message), component (id, version: the manifest's;
SPEC-023). A component that declares `uses_home` also gets `home` (the home's shared inputs, None when a
`uses_home: "optional"` component runs in a home without them) and room_name(room), the room's name in the
rendering language (a plain string as is; else the language, then en, then the only value). Filter: yaml (a YAML-safe scalar).
An input whose value is null counts as absent (`is defined` is false), at every depth.

--stamp puts a first line on every file written:
    # Rendered by Domosenso from <component>@<short commit of the catalog> — do not edit
with "-dirty" after the commit when the component directory has uncommitted changes.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import yaml
from jinja2 import BytecodeCache, Environment, FileSystemLoader, StrictUndefined, TemplateError, Undefined

from catalog_check import check_weather_widget, flatten

DEFAULT_LANGS = ["en", "de", "pl"]
LANG_SUFFIX = ".lang.yaml.j2"


def _is_iso_timestamp(value: object) -> bool:
    """A quoted, zoned ISO timestamp accepted by both Python and the card."""
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])",
        value,
    ):
        return False
    try:
        return datetime.fromisoformat(value).tzinfo is not None
    except ValueError:
        return False


class RenderError(Exception):
    pass


# `home` not passed at all: the globals stay undefined, so a template that uses them fails loudly.
_NO_HOME = object()


class _MemoryBytecodeCache(BytecodeCache):
    """Compiled templates kept for the process. Every environment is built with the same syntax and
    a new one per render and language, so without it each render compiles every template again;
    Jinja checks the source checksum, so an edited template is compiled afresh."""

    def __init__(self) -> None:
        self._code: dict[str, bytes] = {}

    def load_bytecode(self, bucket) -> None:
        code = self._code.get(bucket.key)
        if code is not None:
            bucket.bytecode_from_string(code)

    def dump_bytecode(self, bucket) -> None:
        self._code[bucket.key] = bucket.bytecode_to_string()


_BYTECODE_CACHE = _MemoryBytecodeCache()


def yaml_scalar(value) -> str:
    """JSON is valid YAML: quotes and escapes any string safely, keeps diacritics."""
    if isinstance(value, Undefined):
        value._fail_with_undefined_error()  # names the missing input
    try:
        return json.dumps(value, ensure_ascii=False, default=str)
    except TypeError as exc:
        raise RenderError(f"yaml filter cannot serialise {value!r}: {exc}") from exc


def drop_none(value):
    """A copy without the mappings' None-valued keys, at every depth: `key: null` reads as absent."""
    if isinstance(value, dict):
        return {k: drop_none(v) for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [drop_none(v) for v in value]
    return value


def _load_translations(component_dir: Path, lang: str) -> dict[str, object]:
    path = component_dir / "translations" / f"{lang}.json"
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise RenderError(f"{path}: {exc}") from exc
    if not isinstance(data, dict):
        raise RenderError(f"{path}: top level must be an object")
    return flatten(data)


def duplicate_room_id(data: dict) -> str | None:
    """The first room id that repeats in a home inputs mapping, or None. Shared by this module's CLI
    and `domosenso_cli.home_inputs`, which already imports this module (so no cycle)."""
    seen: set[str] = set()
    for room in data.get("rooms", []):
        if room["id"] in seen:
            return room["id"]
        seen.add(room["id"])
    return None


# The id of the Outside pseudo-area (the pocket card builds it from `outside`): no room may take it.
RESERVED_ROOM_ID = "outside"


def room_id_problem(data: dict) -> str | None:
    """What is wrong with a home inputs mapping's room ids ("rooms: ..."), or None."""
    repeated = duplicate_room_id(data)
    if repeated is not None:
        return f"rooms: duplicate id {repeated}"
    if any(room["id"] == RESERVED_ROOM_ID for room in data.get("rooms", [])):
        return f"rooms: id {RESERVED_ROOM_ID} is reserved for the outside area; name the room otherwise"
    return None


def _room_name(room: dict, lang: str) -> str:
    name = room["name"]
    if isinstance(name, str):
        return name
    if lang in name:
        return name[lang]
    if "en" in name:
        return name["en"]
    if len(name) == 1:
        return next(iter(name.values()))
    raise RenderError(f"room {room.get('id')!r}: name has no {lang} or en value")


def _make_env(
    component_dir: Path, inputs: dict, lang: str, en: dict, current: dict, root: str = "templates",
    home: dict | None | object = _NO_HOME,
) -> Environment:
    def t(key: str):
        if key in current:
            return current[key]
        if key in en:
            return en[key]
        raise RenderError(f"translation key {key!r} is missing in {lang} and en")

    env = Environment(
        loader=FileSystemLoader(str(component_dir / root)),
        bytecode_cache=_BYTECODE_CACHE,
        undefined=StrictUndefined,
        keep_trailing_newline=True,
        variable_start_string="[[",
        variable_end_string="]]",
        block_start_string="[%",
        block_end_string="%]",
        comment_start_string="[#",
        comment_end_string="#]",
    )
    def fail(message: str):
        # A template refuses inputs it cannot render well (ramka: a screen no tested layout fits).
        raise RenderError(message)

    env.filters["yaml"] = yaml_scalar
    env.tests["iso_timestamp"] = _is_iso_timestamp
    env.globals.update(t=t, inputs=inputs, lang=lang, fail=fail)
    if home is not _NO_HOME:
        env.globals.update(home=home, room_name=lambda room: _room_name(room, lang))
    return env


# `[[` followed (after optional whitespace, possessively) by anything but a letter
# or underscore in any script: a literal, not an expression.
_LITERAL_AFTER_OPEN = re.compile(r"\[\[\s*+(?![^\W\d])")


def _check_nested_list_literals(env: Environment, name: str) -> None:
    source = env.loader.get_source(env, name)[0]
    match = _LITERAL_AFTER_OPEN.search(source)
    if match:
        number = source.count("\n", 0, match.start()) + 1
        raise RenderError(
            f"line {number}: '[[' starts an expression here, not a YAML list; "
            "write a nested YAML list as `[ [ \u2026 ] ]`"
        )


def stamp_line(component_dir: Path) -> str:
    """The first line --stamp writes, naming the component and the catalog commit."""
    component_dir = Path(component_dir).resolve()
    manifest = component_dir / "component.yaml"
    cid = (yaml.safe_load(manifest.read_text(encoding="utf-8")) or {}).get("id") if manifest.is_file() else None

    def git(*args):
        result = subprocess.run(["git", "-C", str(component_dir), *args], capture_output=True, text=True)
        if result.returncode:
            raise RenderError(f"--stamp needs {component_dir} in a git repository: {result.stderr.strip()}")
        return result.stdout.strip()

    sha = git("rev-parse", "--short", "HEAD")
    if git("status", "--porcelain", "--", "."):
        sha += "-dirty"
    return f"# Rendered by Domosenso from {cid or component_dir.name}@{sha} — do not edit\n"


def _render(env: Environment, name: str, dest: Path, stamp: str = "") -> Path | None:
    try:
        _check_nested_list_literals(env, name)
        text = env.get_template(name).render()
    except (TemplateError, RenderError) as exc:
        raise RenderError(f"{name}: {exc}") from exc
    except (TypeError, ValueError) as exc:
        exc.add_note(name)  # the library raises it unchanged; the CLI names the file
        raise
    if not text.strip():
        dest.unlink(missing_ok=True)  # an earlier render's file must not outlive its input
        return None
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(stamp + text, encoding="utf-8")
    return dest


def render_component(
    component_dir: Path,
    inputs: dict,
    out_dir: Path,
    langs: list[str] = DEFAULT_LANGS,
    stamp: bool = False,
    stamp_text: str | None = None,
    home: dict | None | object = _NO_HOME,
) -> list[Path]:
    """`stamp_text` is written verbatim as the first line of every file (the caller includes the newline)
    and wins over `stamp`: the `domosenso` command writes its own form of the stamp. `home` is the home's
    shared inputs for a component that uses them (None: it may do without); left out, templates have no `home`."""
    component_dir, out_dir = Path(component_dir), Path(out_dir)
    first_line = stamp_text if stamp_text is not None else stamp_line(component_dir) if stamp else ""
    if isinstance(home, dict):
        home = drop_none(home)
    templates_dir = component_dir / "templates"
    names = sorted(p.relative_to(templates_dir).as_posix() for p in templates_dir.rglob("*.j2"))
    en = _load_translations(component_dir, "en")
    manifest_file = component_dir / "component.yaml"
    manifest = (yaml.safe_load(manifest_file.read_text(encoding="utf-8")) or {}) if manifest_file.is_file() else {}
    # SPEC-090: a null station would silently discard explicit identity during normalization.
    if manifest.get("id") == "ramka" and isinstance(inputs, dict):
        air = inputs.get("air")
        if isinstance(air, dict) and "station" in air:
            raise RenderError("ramka: air.station needs the air list form")
        if isinstance(air, list):
            for i, group in enumerate(air):
                if isinstance(group, dict) and "station" in group and group["station"] is None:
                    raise RenderError(f"ramka: air[{i}].station needs a key or must be omitted")
        # SPEC-101: `appliance_control:` without a value would be dropped and leave the control on, a misspelt key without one
        # would go unseen. On the other keys no value means the same as no key.
        ng = inputs.get("ng")
        if isinstance(ng, dict) and ng.get("enabled") and isinstance(ng.get("screens"), list):
            for i, screen in enumerate(ng["screens"]):
                if isinstance(screen, dict) and "weather_widget" in screen:
                    errors = check_weather_widget(screen["weather_widget"], f"ng.screens[{i}].weather_widget")
                    if errors:
                        raise RenderError("ramka: " + "; ".join(errors))
                for key, value in screen.items() if isinstance(screen, dict) else ():
                    if value is None and key not in ("id", "label", "placement", "room", "tablet", "stand", "local", "appliance_areas"):
                        raise RenderError(f"ramka: ng.screens[{i}].{key} needs a value or must be omitted")
    inputs = drop_none(inputs)  # so that `is defined` in a template means "the home gave a value"
    if home is _NO_HOME and manifest.get("uses_home") is True:
        raise RenderError(f"{manifest.get('id')}: uses_home is true but no home inputs were given")
    if home is _NO_HOME and manifest.get("uses_home") == "optional":
        home = None
    envs = {}
    for lang in set(langs) | {"en"}:
        current = en if lang == "en" else _load_translations(component_dir, lang)
        envs[lang] = _make_env(component_dir, inputs, lang, en, current, home=home)
        envs[lang].globals["component"] = {"id": manifest.get("id"), "version": manifest.get("version")}

    written: list[Path] = []
    for name in names:
        if name.endswith(LANG_SUFFIX):
            stem = name[: -len(LANG_SUFFIX)]
            for lang in langs:
                written.append(_render(envs[lang], name, out_dir / f"{stem}.{lang}.yaml", first_line))
        else:
            written.append(_render(envs["en"], name, out_dir / name[: -len(".j2")], first_line))
    return [path for path in written if path is not None]


_PLACEHOLDER = re.compile(r"<([a-z_]+)>")


def render_device_files(component_dir: Path, inputs: dict) -> list[tuple[str, str]]:
    """The ESPHome device files of `artifacts.esphome.devices` (SPEC-015): `(file name, text)` per item of
    the list input `each`, the template rendered with `item` and `component` (`id`, `version`) besides the
    usual globals, and `<field>` in `file` replaced by that item's field. Without `each` (one device per
    home, SPEC-084's gateway) exactly one file: `item` is the component's inputs, a missing one taking
    its `default` from the manifest, and `<field>` takes a top-level input."""
    component_dir = Path(component_dir)
    manifest = yaml.safe_load((component_dir / "component.yaml").read_text(encoding="utf-8")) or {}
    devices = ((manifest.get("artifacts") or {}).get("esphome") or {}).get("devices")
    if not devices:
        return []
    inputs = drop_none(inputs)
    each = devices.get("each")
    if each is None:
        # The file is written once and named from an input: an input the home left out takes the
        # manifest's default (SPEC-084: gateway_name), as `domosenso add` documents it.
        declared = manifest.get("inputs") or {}
        defaults = {k: d["default"] for k, d in declared.items()
                    if isinstance(d, dict) and d.get("default") is not None and k not in inputs}
        labelled = [("inputs", defaults | inputs)]
    else:
        items = inputs.get(each)
        if items is None and ((manifest.get("inputs") or {}).get(each) or {}).get("default") == []:
            # An optional list of nodes (awnings: only a home on its ESPHome firmware has one, SPEC-058).
            items = []
        if not isinstance(items, list):
            raise RenderError(f"input {each!r} must be a list: it names the ESPHome device files")
        labelled = [(f"{each}[{n}]", item) for n, item in enumerate(items)]
    en = _load_translations(component_dir, "en")
    template = Path(devices["template"])
    env = _make_env(component_dir, inputs, "en", en, en, root=template.parent.as_posix())
    env.globals["component"] = {"id": manifest.get("id"), "version": manifest.get("version")}
    written: list[tuple[str, str]] = []
    for label, item in labelled:
        if not isinstance(item, dict):
            raise RenderError(f"{label} must be a mapping")

        def field(match: re.Match, item=item, label=label) -> str:
            value = item.get(match.group(1))
            if not isinstance(value, str) or not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", value):
                raise RenderError(f"{label}.{match.group(1)} must be a slug for {devices['file']}")
            return value

        name = _PLACEHOLDER.sub(field, devices["file"])
        try:
            _check_nested_list_literals(env, template.name)
            text = env.get_template(template.name).render(item=item)
        except (TemplateError, RenderError) as exc:
            raise RenderError(f"{template}: {exc}") from exc
        written.append((name, text))
    names = [name for name, _ in written]
    if len(set(names)) != len(names):
        raise RenderError(f"two items of {each} give the same device file name")
    return written


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("component_dir", type=Path)
    parser.add_argument("--inputs", type=Path, required=True, help="YAML file with the instance inputs")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--home-inputs", type=Path, help="YAML file with the home's shared inputs (for uses_home components)")
    parser.add_argument("--lang", default=",".join(DEFAULT_LANGS), help="comma-separated languages")
    parser.add_argument("--stamp", action="store_true",
                        help="first line of every file: '# Rendered by Domosenso from <component>@<commit> — do not edit'")
    args = parser.parse_args(argv)
    try:
        inputs = yaml.safe_load(args.inputs.read_text(encoding="utf-8")) or {}
        if not isinstance(inputs, dict):
            raise RenderError(f"{args.inputs}: top level must be a mapping")
        langs = [x.strip() for x in args.lang.split(",") if x.strip()]
        home = _NO_HOME
        if args.home_inputs is not None:
            from domosenso_cli.errors import DomosensoError  # lazy: the package imports this module
            from domosenso_cli.schema import load_validated
            try:
                home = load_validated(args.home_inputs, "home-inputs")
            except DomosensoError as exc:
                raise RenderError(f"home-inputs: {exc}") from exc
            problem = room_id_problem(home)
            if problem is not None:
                raise RenderError(f"home-inputs: {problem}")
        written = render_component(args.component_dir, inputs, args.out, langs, stamp=args.stamp, home=home)
    except (RenderError, OSError, ValueError, TypeError, yaml.YAMLError) as exc:
        notes = getattr(exc, "__notes__", [])
        print(f"error: {notes[0] + ': ' if notes else ''}{exc}", file=sys.stderr)
        return 1
    for path in written:
        print(path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
