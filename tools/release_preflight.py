#!/usr/bin/env python3
"""Before a merge: would the Release workflow be able to tag every component on this commit?

Usage: uv run tools/release_preflight.py [--hold <id>]... [--changed-since <ref>]

The Release workflow runs tools/release.py only after a merge to main, so a version bump it refuses
blocks every later run until another pull request fixes it. This runs release.py's own rules, and
two that catch work merged under an already tagged version, against the local tags:

- an untagged version is higher than the newest tag;
- a changed contract (`inputs`, `provides`, `artifacts`) since the newest tag has a raised version
  and a `## <version>` heading in `components/<id>/UPGRADE.md` that release.py recognises;
- no UPGRADE.md heading calls a tagged version `(unreleased)`;
- a breaking change to a notice kind since the newest tag (`notices.breaking_changes`, SPEC-076) has a
  higher kind `revision` (a removed kind has none), a version above the tag's and the kind's id under
  the version's heading in UPGRADE.md; notices at the tag that cannot be read or do not match
  `schemas/notices.schema.json` are reported, naming the tag.

With --changed-since only the components with a change under `components/<id>/` since the merge
base with <ref> are checked: a pull request answers for what it touches (Framework checks run it
so against the base branch). Prints `ok <id> <version>` or `FAIL <id>: <reason>` per component and ends with `ok` or
`FAIL <n> refused` (exit 1). Fetch the tags first (a shallow checkout has none: every component then
reads as never released, and only the heading rule applies).
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

import yaml

from notices import breaking_changes, kinds_of, read_kinds
from release import SEMVER, contract, git, has_upgrade_entry, newest_earlier_tag

REPO = Path(__file__).resolve().parent.parent


def _version(text: str) -> tuple[int, ...]:
    return tuple(int(n) for n in SEMVER.match(text).groups())


def _upgrade_section(upgrade: Path, version: str) -> str:
    """The text under every `## <version>` heading of UPGRADE.md, up to the next `## ` heading."""
    if not upgrade.is_file():
        return ""
    heading = re.compile(rf"^##\s+{re.escape(version)}(\s|$)")
    parts, inside = [], False
    for line in upgrade.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            inside = bool(heading.match(line))
        if inside:
            parts.append(line)
    return "\n".join(parts)


def _notice_problems(catalog: Path, component_id: str, tag: str, old_manifest: dict, manifest: dict, version: str) -> list[str]:
    """Breaking changes to the component's notice kinds since `tag`: each needs a higher revision (a
    removed kind has none), a version above the tag's and its id in UPGRADE.md. A tag without notices
    has nothing to compare."""
    if "notices" not in old_manifest:
        return []
    component = catalog / "components" / component_id
    declared = old_manifest["notices"]
    definition = declared.get("definition") if isinstance(declared, dict) else None
    if not isinstance(definition, str):
        return [f"cannot read the notices at {tag}: the manifest's notices is not a mapping with a "
                f"string notices.definition ({declared!r})"]
    shown = git(catalog, "show", f"{tag}:components/{component_id}/{definition}")
    if shown.returncode:
        return [f"cannot read the notices at {tag}: tried components/{component_id}/{definition}; "
                f"check notices.definition in the manifest at that tag"]
    try:
        old = {k["id"]: k for k in kinds_of(yaml.safe_load(shown.stdout), f"{tag}:components/{component_id}/{definition}")}
    except (ValueError, yaml.YAMLError) as exc:
        return [f"cannot compare the notices with {tag}: the notices at the tag are not valid: {exc}"]
    try:
        new = {k["id"]: k for k in read_kinds(component, manifest)} if "notices" in manifest else {}
    except ValueError as exc:
        return [f"cannot compare the notices with {tag}: {exc}"]
    upgrade = component / "UPGRADE.md"
    section = _upgrade_section(upgrade, version)
    found = []
    for line in breaking_changes(old, new):
        kind_id = line.split(":", 1)[0]
        if kind_id in new and new[kind_id]["revision"] <= old[kind_id]["revision"]:
            found.append(f"{line}; raise the kind's revision above {old[kind_id]['revision']}")
        if _version(version) <= _version(tag.split("/", 1)[1]):
            found.append(f"{kind_id}: a breaking change to a notice kind needs a version above {tag.split('/', 1)[1]}")
        if not has_upgrade_entry(upgrade, version):
            found.append(f"{kind_id}: add a '## {version}' heading to components/{component_id}/UPGRADE.md and name the kind there")
        elif not re.search(rf"(?<![\w.-]){re.escape(kind_id)}(?![\w-]|\.\w)", section):
            found.append(f"{kind_id}: name the kind under '## {version}' in components/{component_id}/UPGRADE.md")
    return list(dict.fromkeys(found))


def problems(catalog: Path, component_id: str) -> list[str]:
    component = catalog / "components" / component_id
    manifest = yaml.safe_load((component / "component.yaml").read_text(encoding="utf-8"))
    version = str(manifest.get("version", ""))
    if not SEMVER.match(version):
        return [f"version {version!r} is not X.Y.Z"]
    upgrade = component / "UPGRADE.md"
    found = []

    tagged = set(git(catalog, "tag", "-l", f"{component_id}/*").stdout.split())
    if upgrade.is_file():
        for line in upgrade.read_text(encoding="utf-8").splitlines():
            match = re.match(r"^##\s+(\d+\.\d+\.\d+)\s*\(unreleased\)", line)
            if match and f"{component_id}/{match[1]}" in tagged:
                found.append(f"UPGRADE.md calls {match[1]} unreleased, but {component_id}/{match[1]} is tagged: "
                             f"date the heading, and put work merged after the tag under a new version")

    newest = newest_earlier_tag(catalog, component_id)
    if not newest:
        return found
    newest_version = newest.split("/", 1)[1]
    shown = git(catalog, "show", f"{newest}:components/{component_id}/component.yaml")
    if shown.returncode:
        return found + [f"cannot read the manifest at {newest}"]
    old_manifest = yaml.safe_load(shown.stdout)
    changed = contract(old_manifest) != contract(manifest)

    if version == newest_version:
        found += _notice_problems(catalog, component_id, newest, old_manifest, manifest, version)
        if changed:
            found.append(f"the contract changed since {newest}, but the version is still {version}: raise it")
        return found
    if f"{component_id}/{version}" in tagged:
        return found  # an older version checked out; nothing to release from here
    found += _notice_problems(catalog, component_id, newest, old_manifest, manifest, version)
    if _version(version) < _version(newest_version):
        found.append(f"version {version} is lower than the newest tag {newest}")
    elif changed and not has_upgrade_entry(upgrade, version):
        found.append(f"the contract changed since {newest}: add a '## {version}' heading (a space or the line's "
                     f"end after the version) to components/{component_id}/UPGRADE.md")
    return found


def changed_components(catalog: Path, ref: str) -> set[str]:
    base = git(catalog, "merge-base", ref, "HEAD")
    if base.returncode:
        raise SystemExit(f"FAIL cannot find the merge base with {ref}")
    names = git(catalog, "diff", "--name-only", base.stdout.strip(), "HEAD", "--", "components").stdout.split()
    return {name.split("/")[1] for name in names if name.count("/") >= 2}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--hold", action="append", default=[], help="a component not to be released yet")
    parser.add_argument("--changed-since", metavar="REF", help="check only the components changed since the merge base with REF")
    parser.add_argument("--root", type=Path, default=REPO, help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    only = changed_components(args.root, args.changed_since) if args.changed_since else None
    refused = 0
    for path in sorted((args.root / "components").glob("*/component.yaml")):
        component_id = path.parent.name
        if only is not None and component_id not in only:
            continue
        if component_id in args.hold:
            print(f"hold {component_id}")
            continue
        found = problems(args.root, component_id)
        if found:
            refused += 1
            for reason in found:
                print(f"FAIL {component_id}: {reason}")
        else:
            print(f"ok {component_id} {yaml.safe_load(path.read_text(encoding='utf-8')).get('version')}")
    if refused:
        print(f"FAIL {refused} refused")
        return 1
    print("ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
