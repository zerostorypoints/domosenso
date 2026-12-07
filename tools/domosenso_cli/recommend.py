"""`domosenso recommend`: which components the devices a home has satisfy (SPEC-009 section 2).

Read-only. Every component is read at its newest tag, as `add` would take it, never from a working
tree. A requirement is met when `--have` names its `kind` or one of its `recommend` device ids; the
device ids known are those the manifests name. `--from-ha` (SPEC-010) adds what a scan of a running
Home Assistant found, matched by the rules in `devices/` and `kinds/` at the catalog's HEAD.
"""
from __future__ import annotations

import argparse
import asyncio
import difflib
import tempfile
from pathlib import Path

import yaml

from domosenso_cli import hwscan
from domosenso_cli.build import CACHE_DIR
from domosenso_cli.catalog import Catalog, is_url
from domosenso_cli.errors import DomosensoError
from domosenso_cli.ha_api import HA, exchange_refresh_token
from domosenso_cli.home import HOME_FILE, HomeConfig
from domosenso_cli.report import Reporter
from domosenso_cli.snapshot import pick_target

# `install_path` names where cards would go; it installs nothing by itself.
NOT_AN_INSTALL = {"install_path"}


def add_arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--catalog", metavar="<path or URL>",
                        help="the catalog to read (default: the one in the home's domosenso.yaml)")
    parser.add_argument("--have", nargs="*", default=[], metavar="<device id or kind>",
                        help="the devices the home has: catalog device ids (tapo-t315) or kinds (android-tablet)")
    add_ha_arguments(parser)


def add_ha_arguments(parser: argparse.ArgumentParser, required: bool = False) -> None:
    """`--from-ha` and its token options, shared by the commands that read a running Home Assistant."""
    parser.add_argument("--from-ha", metavar="<target or URL>", required=required,
                        help="read a running Home Assistant: a target in domosenso.yaml, or a URL with a token option")
    parser.add_argument("--token-file", metavar="<file>", help="the long-lived access token for a --from-ha URL")
    parser.add_argument("--refresh-token-file", metavar="<json>",
                        help="instead of --token-file: client_id and refresh_token, exchanged for a token held in memory")


def _installs(value, skip: set) -> bool:
    if isinstance(value, dict):
        return any(_installs(v, skip) for v in value.values())
    if isinstance(value, list):
        return any(not (isinstance(item, str) and item in skip) for item in value)
    return bool(value) and not (isinstance(value, str) and value in skip)


def describes_only(manifest: dict) -> bool:
    """True for a component whose artifacts install nothing (it describes what another one reads).

    The assistant bindings template (SPEC-029) is optional metadata, not an install: a component
    that renders only that still describes."""
    artifacts = manifest.get("artifacts") or {}
    skip = {(manifest.get(key) or {}).get("bindings") for key in ("assistant", "assistant_actions")} - {None}
    skip.add("templates/assistant-actions-bindings.yaml.j2")
    return not any(_installs(v, skip) for k, v in artifacts.items() if k not in NOT_AN_INSTALL)


def _met(requirement: dict, have: set[str]) -> bool:
    return requirement["kind"] in have or bool(have & set(requirement.get("recommend", [])))


def assess(cid: str, version: str, manifest: dict, have: set[str], tested: dict[str, int | None] | None = None) -> dict:
    """`tested` maps a device id to the homes its device file says it runs in (SPEC-011 section 5)."""
    devices = manifest.get("devices") or {}
    describes = describes_only(manifest)

    def recommended(requirement: dict) -> dict:
        ids = list(requirement.get("recommend", []))
        return {"recommend": ids, "tested_homes": {d: (tested or {}).get(d) for d in ids}}

    needs = [{"kind": r["kind"], **recommended(r)} for r in devices.get("requires", []) if not _met(r, have)]
    optional = [{"feature": o.get("feature"), "kind": o["kind"], "have": _met(o, have), **recommended(o)}
                for o in devices.get("optional", [])]
    return {
        "id": cid, "version": version,
        "fits": None if describes else not needs,
        "describes": describes,
        "tested_homes": (manifest.get("tested") or {}).get("homes"),
        "needs": needs, "optional": optional,
    }


def known_tokens(manifest: dict) -> set[str]:
    devices = manifest.get("devices") or {}
    found = set()
    for requirement in [*devices.get("requires", []), *devices.get("optional", [])]:
        found.add(requirement["kind"])
        found.update(requirement.get("recommend", []))
    return found


def suggestions(token: str, known: set[str]) -> list[str]:
    """Known device ids or kinds a mistyped or guessed `--have` value probably meant: ids that share
    its vendor prefix first (`tapo-sensor` → `tapo-t315`), then close spellings."""
    close = difflib.get_close_matches(token, sorted(known), n=3, cutoff=0.6)
    prefix = token.split("-", 1)[0]
    same_vendor = sorted(k for k in known if "-" in token and k.split("-", 1)[0] == prefix)
    return list(dict.fromkeys([*same_vendor, *close]))[:3]


def device_tested(catalog: Catalog) -> dict[str, int | None]:
    """`tested.homes` of every device file at the catalog's HEAD (like the match rules, not tagged)."""
    found: dict[str, int | None] = {}
    for raw in catalog.head_files("devices").values():
        data = yaml.safe_load(raw)
        if isinstance(data, dict) and data.get("id"):
            found[data["id"]] = (data.get("tested") or {}).get("homes")
    return found


def _report(result: dict, rep: Reporter) -> None:
    name = f"{result['id']}@{result['version']}"
    homes = "unknown" if result["tested_homes"] is None else str(result["tested_homes"])
    if result["describes"]:
        rep.line("describes", name)
    elif result["fits"]:
        rep.line("fits", name, "tested-homes", homes)
    else:
        rep.line("missing", name, "tested-homes", homes, "needs", str(len(result["needs"])))
    if not result["describes"]:
        for need in result["needs"]:
            rep.line("needs", name, need["kind"], *([",".join(need["recommend"])] if need["recommend"] else []))
        for opt in result["optional"]:
            rep.line("optional", name, opt["feature"] or "-", opt["kind"], "have" if opt["have"] else "lacks",
                     *([",".join(opt["recommend"])] if opt["recommend"] else []))


def _catalog_source(args: argparse.Namespace) -> str | Path:
    if args.catalog:
        return args.catalog if is_url(args.catalog) else Path(args.catalog).expanduser().resolve()
    if not (args.home / HOME_FILE).exists():
        raise DomosensoError(f"no --catalog and no {HOME_FILE} in {args.home}")
    return HomeConfig.load(args.home).catalog_source()


def open_ha(args: argparse.Namespace) -> HA:
    """The Home Assistant `--from-ha` names; the token is read from its file and never printed."""
    refresh = getattr(args, "refresh_token_file", None)
    if refresh and args.token_file:
        raise DomosensoError("give either --token-file or --refresh-token-file")
    if refresh:
        if not is_url(args.from_ha):
            raise DomosensoError("--refresh-token-file goes with a --from-ha URL")
        path = Path(refresh).expanduser()
        return HA(args.from_ha, exchange_refresh_token(args.from_ha, path), path)
    if is_url(args.from_ha):
        if not args.token_file:
            raise DomosensoError("--from-ha with a URL needs --token-file")
        path = Path(args.token_file).expanduser()
        try:
            token = path.read_text().strip()
        except OSError as exc:
            raise DomosensoError(f"cannot read token file {path}: {exc.strerror or exc}") from exc
        return HA(args.from_ha, token, path)
    if args.token_file:
        raise DomosensoError("--token-file goes with a --from-ha URL; a target has its own token_file")
    if not (args.home / HOME_FILE).exists():
        raise DomosensoError(f"--from-ha {args.from_ha}: no {HOME_FILE} in {args.home} (give a URL and --token-file)")
    return HA.for_target(pick_target(HomeConfig.load(args.home), args.from_ha))


async def _read_ha(ha: HA) -> dict:
    async with ha:
        return await hwscan.read(ha)


def _scan(catalog: Catalog, args: argparse.Namespace, rep: Reporter, given: set[str]) -> set[str]:
    """Scan, print what was found and how it matched; the `found` tokens count as `--have`."""
    rules = hwscan.load_rules(catalog)
    ha = open_ha(args)
    result = hwscan.scan(asyncio.run(_read_ha(ha)), rules, given)
    rep.line("rules", rules.commit, "devices", str(rules.count("devices")), "kinds", str(rules.count("kinds")))
    integrations = {i for dev in result["devices"] for i in dev["integrations"]}
    rep.line("scan", "devices", str(len(result["devices"])), "integrations", str(len(integrations)))
    for certainty in ("found", "maybe"):
        for token, hit in result[certainty].items():
            rep.line(certainty, token, str(hit["count"]), "via", ",".join(hit["via"]))
    for integration, indexes in result["unmatched"].items():
        rep.line("unmatched", integration, str(len(indexes)))
    rep.extra["scan"] = result
    return set(result["found"])


def _read(catalog: Catalog, have: set[str], rep: Reporter, args: argparse.Namespace | None = None) -> int:
    given = set(have)
    if args is not None and args.from_ha:
        have = have | _scan(catalog, args, rep, given)
    known: set[str] = set()
    tested = device_tested(catalog)
    for cid in catalog.component_ids():
        version = catalog.versions(cid)[-1]
        raw = catalog.show(cid, version, "component.yaml")
        try:
            manifest = yaml.safe_load(raw)
        except yaml.YAMLError as exc:
            raise DomosensoError(f"{cid}/{version}: component.yaml is not valid YAML: {exc}") from exc
        if not isinstance(manifest, dict):
            raise DomosensoError(f"{cid}/{version}: component.yaml is not a mapping")
        known |= known_tokens(manifest)
        result = assess(cid, version, manifest, have, tested)
        rep.data.append(result)
        _report(result, rep)
    for token in sorted(given - known):
        near = suggestions(token, known)
        rep.line("unknown", token, *(["did-you-mean", ",".join(near)] if near else []))
    return rep.ok()


def run(args: argparse.Namespace, rep: Reporter) -> int:
    source = _catalog_source(args)
    have = set(args.have)
    if isinstance(source, str) and not (args.home / HOME_FILE).exists():
        # A URL needs a mirror; without a home there is nowhere of its own to keep it.
        with tempfile.TemporaryDirectory(prefix="domosenso-recommend-") as cache:
            return _read(Catalog(source, Path(cache)), have, rep, args)
    return _read(Catalog(source, args.home / CACHE_DIR), have, rep, args)
