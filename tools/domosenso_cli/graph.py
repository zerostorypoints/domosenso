"""Read-only home data map (SPEC-118). Contract links and observed bindings are distinct."""

from __future__ import annotations

import asyncio
import math
import subprocess
from datetime import UTC, datetime
from pathlib import Path

import yaml

from domosenso_cli import areas, dev_render, target_state
from domosenso_cli.build import CACHE_DIR, load_inputs, load_manifest, open_catalog
from domosenso_cli.errors import DomosensoError
from domosenso_cli.graph_sources import bindings
from domosenso_cli.ha_api import HA
from domosenso_cli.home import HomeConfig
from domosenso_cli.home_inputs import load_home_inputs
from domosenso_cli.lock import Lock
from domosenso_cli.schema import SCHEMAS
from domosenso_cli.snapshot import pick_target

ROOT = SCHEMAS.parent


def _pinned(home, lock, dev, cid):
    """Use a render or local evidence only. A remote catalog's ensure() would fetch."""
    entry = lock.components.get(cid)
    if cid in dev:
        return target_state.manifest(home, lock, dev, cid), "dev"
    if not entry:
        return {}, "unlocked"
    cached = home.root / CACHE_DIR / "components" / cid / entry.version / "component.yaml"
    marker = cached.parent.with_name(entry.version + ".commit")
    if cached.is_file() and marker.is_file() and marker.read_text().strip() == entry.commit:
        data = target_state.manifest(home, lock, dev, cid)
        if data.get("id") == cid and str(data.get("version")) == entry.version:
            return data, "cache"
    for repo in (open_catalog(home).repo, ROOT):
        if not repo.is_dir():
            continue
        result = subprocess.run(
            ["git", "--no-lazy-fetch", "-C", str(repo), "show", f"{entry.commit}:components/{cid}/component.yaml"],
            capture_output=True,
            check=False,
        )
        if not result.returncode:
            data = yaml.safe_load(result.stdout)
            if data.get("id") == cid and str(data.get("version")) == entry.version:
                return data, "lock"
    return {}, "unresolved"


def _components(manifests):
    result = {}
    for cid, m in manifests.items():
        provides = m.get("provides") or {}
        reads = m.get("consumes") or []
        upstream = provides.get("upstream") or []
        entities = provides.get("entities") or []
        quantities = {
            e["quantity"] for e in entities + upstream + reads if isinstance(e, dict) and "quantity" in e
        }
        contracts = [
            {
                k: e[k]
                for k in ("component", "id", "element", "via", "optional", "websocket", "integration")
                if k in e
            }
            for e in reads
        ]
        result[cid] = {
            "version": m.get("version"),
            "contracts": contracts,
            "reads": sorted({e["component"] for e in reads if "component" in e}),
            "external": sorted(
                {
                    e.get("websocket") or e.get("integration") or e.get("id")
                    for e in reads
                    if "component" not in e and (e.get("websocket") or e.get("integration") or e.get("id"))
                }
            ),
            "provides": len(entities),
            "upstream": len(upstream),
            "quantities": sorted(quantities),
            "notices": bool(m.get("notices")),
            "shared": bool(m.get("uses_home")),
            "integrations": sorted({i["name"] for i in m.get("integrations", [])}),
        }
    for cid, item in result.items():
        item["consumers"] = sorted(k for k, other in result.items() if cid in other["reads"])
    return result


def _effects():
    result = {}
    for path in sorted((ROOT / "kinds").glob("*.yaml")):
        data = yaml.safe_load(path.read_text())
        if data.get("effects"):
            result[path.stem] = {k: data[k] for k in ("effects", "activity", "influences") if k in data}
    return result


def _quality(state, channels, units, now, max_age):
    if not state:
        return "not-observed"
    attrs = state.get("attributes", {})
    if attrs.get("restored"):
        return "restored"
    value = state.get("state")
    if value in ("unknown", "unavailable", "no_data"):
        return value
    for channel in channels:
        if channel not in units:
            continue
        try:
            if not math.isfinite(float(value)):
                return "invalid-number"
        except (ValueError, TypeError):
            return "invalid-number"
        unit = attrs.get("unit_of_measurement")
        if unit and unit not in units[channel]:
            return "unit-mismatch"
        if not unit and channel not in ("voc", "nox"):
            return "unit-missing"
    if max_age is not None:
        try:
            then = datetime.fromisoformat(state.get("last_reported") or state["last_updated"])
            if not 0 <= (now - then).total_seconds() <= max_age:
                return "stale"
        except (KeyError, ValueError, TypeError):
            return "time-unverified"
    return "observed"


def _devices(shared, inputs, manifests, sources, states, live):
    """Report evidence and disagreement. The appliances renderer owns the merge."""
    configured = {d["id"]: d for d in inputs.get("appliances", {}).get("appliances", [])}
    result = {}
    for device in shared.get("devices", []):
        key = device["id"]
        local = configured.get(key, {})
        conflict = [
            k for k in ("kind", "area", "rated", "type") if k in device and k in local and local[k] != device[k]
        ]
        if "name" in device and "label" in local and device["name"] != local["label"]:
            conflict.append("name")
        for meter, eid in device.get("meter", {}).items():
            if meter in local.get("readings", {}) and local["readings"][meter] != eid:
                conflict.append(meter)
            uses = sources[eid]["uses"]
            if len({u["device"] for u in uses if u["path"].startswith("devices.meter.")}) > 1:
                sources[eid]["shared_meter"] = True
        if key in result:
            raise DomosensoError("duplicate home device id")
        eid = f"sensor.appliances_{key}"
        supported = manifests.get("appliances", {}).get("uses_home")
        status = "unchecked" if not live else _quality(states.get(eid), (), {}, None, None)
        result[key] = {
            "sensor": eid if supported else None,
            "conflict": conflict,
            "status": "conflict" if conflict else status if supported else "unbound",
            "rating": "typical"
            if device.get("rated", {}).get("typical")
            else "declared"
            if "rated" in device
            else "unspecified",
        }
    return result


def report(home, registry=None, *, now=None, max_age=None, extra_uses=()):
    lock = Lock.load(home.root)
    dev = dev_render.load(home.root)
    shared = load_home_inputs(home) or {}
    manifests, bases, inputs = {}, {}, {}
    for cid in sorted(set(home.components) | set(lock.components) | set(dev)):
        manifests[cid], bases[cid] = _pinned(home, lock, dev, cid)
        if cid in home.components:
            inputs[cid] = load_inputs(home.components[cid])
    components = _components(manifests)
    registry_data = registry or {}
    states = {x["entity_id"]: x for x in registry_data.get("states", [])}
    entities = {x["entity_id"]: x for x in registry_data.get("entities", [])}
    devices = {x["id"]: x for x in registry_data.get("devices", [])}
    inventory = states.get("sensor.domosenso_components", {}).get("attributes", {}).get("components")
    versions = {i["id"]: i.get("version") for i in inventory or []}
    for cid, item in components.items():
        item["basis"] = bases[cid]
        if cid in lock.components and cid not in dev:
            item["version"] = lock.components[cid].version
        if inventory is not None:
            item["inventory"] = (
                "absent" if cid not in versions else "match" if item["version"] == versions[cid] else "different"
            )
    units = {p.stem: yaml.safe_load(p.read_text())["units"] for p in (ROOT / "quantities").glob("*.yaml")}
    now = now or datetime.now(UTC)
    sources = {}
    room_areas = {r["id"]: r.get("area") or r["id"] for r in shared.get("rooms", [])}
    links = bindings(inputs, shared, manifests)
    # Private adapters can supply additional roles, never the source's value.
    for eid, role in extra_uses:
        links.setdefault(eid, []).append(role)
    for eid, uses in sorted(links.items()):
        entry = entities.get(eid, {})
        area = areas._area_of(entry, devices)
        for use in uses:
            if use.get("room"):
                expected = room_areas.get(use["room"], use["room"])
                use["area_check"] = "unverified" if not area else "match" if area == expected else "review"
        channels = {use.get("channel") for use in uses}
        status = "unchecked"
        if registry is not None:
            status = _quality(states.get(eid), channels, units, now, max_age)
            if entry.get("disabled_by"):
                status = "disabled"
        owners = {u["owner"] for u in uses if u.get("owner")}
        sources[eid] = {
            "status": status,
            "platform": entry.get("platform"),
            "area": area,
            "uses": uses,
            "owner": next(iter(owners)) if len(owners) == 1 else entry.get("platform"),
        }
    weather = inputs.get("climate-air", {}).get("outside_weather")
    if isinstance(weather, str) and weather in sources:
        derived = [eid for eid in ("sensor.outside_temperature", "sensor.outside_humidity") if eid in sources]
        sources[weather]["derived"] = derived
        for eid in derived:
            sources[eid].update(owner="climate-air", upstream=weather)
    equipment = _devices(shared, inputs, manifests, sources, states, registry is not None)
    return {
        "components": components,
        "sources": sources,
        "effects": _effects(),
        "devices": equipment,
        "registry_denied": registry_data.get("denied", []),
    }


async def _read(target):
    async with HA.for_target(target) as ha:
        registry = {"states": await ha.call("get_states"), "denied": []}
        for key, command in (
            ("entities", "config/entity_registry/list"),
            ("devices", "config/device_registry/list"),
        ):
            try:
                registry[key] = await ha.call(command)
            except DomosensoError as exc:
                if not any(code in str(exc).lower() for code in ("unauthorized", "not_allowed", "forbidden")):
                    raise
                registry["denied"].append(key)
        return registry


def add_arguments(parser):
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("target", nargs="?", help="read the target's current HA states and registries")
    mode.add_argument("--backup", type=Path, help="trace rendered panel and endpoint bindings offline")
    mode.add_argument("--catalog", action="store_true", help="describe the CLI catalog alone")
    parser.add_argument("--source", help="trace one bound entity id")
    parser.add_argument("--max-age", type=int, help="flag reports older than this many seconds")


def run(args, rep):
    if args.max_age is not None and (not args.target or args.max_age <= 0):
        raise DomosensoError("--max-age needs a target and a positive number of seconds")
    if args.backup:
        from .inspect import read

        links = read(args.backup)["sources"]
        if args.source:
            if args.source not in links:
                return rep.fail("no binding for this source")
            links = {args.source: links[args.source]}
        for eid, row in links.items():
            for use in row["uses"]:
                rep.line("source", eid, row["evidence"], row["platform"] or "-", "->", use["consumer"], use["path"])
        rep.extra["sources"] = links
        return rep.ok()
    if args.catalog and args.source:
        raise DomosensoError("--source requires a home")
    if args.catalog:
        manifests = {
            p.parent.name: load_manifest(p.parent) for p in sorted(ROOT.glob("components/*/component.yaml"))
        }
        result = {"components": _components(manifests), "effects": _effects(), "sources": {}}
    else:
        try:
            home = HomeConfig.load(args.home)
            registry = asyncio.run(_read(pick_target(home, args.target))) if args.target else None
            result = report(home, registry, max_age=args.max_age)
        except Exception:  # noqa: BLE001 - parser and HA errors can include secrets
            raise DomosensoError("cannot build graph; check home declaration, inputs, lock and target access") from None
    if args.source:
        if args.source not in result["sources"]:
            return rep.fail("no binding for this source")
        result["sources"] = {args.source: result["sources"][args.source]}
        uses = result["sources"][args.source]["uses"]
        used = {u["consumer"] for u in uses} | {u.get("owner") for u in uses}
        result["components"] = {k: v for k, v in result["components"].items() if k in used}
        kinds = {u.get("hypothesis") for u in uses}
        result["effects"] = {k: v for k, v in result["effects"].items() if k in kinds}
        result["devices"] = {k: v for k, v in result["devices"].items() if k in {u.get("device") for u in uses}}
    for denied in result.get("registry_denied", []):
        rep.line("registry-denied", denied)
    for name, device in result.get("devices", {}).items():
        rep.line("device", name, device["status"], device["rating"], ",".join(device["conflict"]) or "-")
    for cid, item in result["components"].items():
        rep.line(
            "component",
            cid,
            str(item["version"] or "-"),
            item.get("basis", "catalog"),
            "reads",
            ",".join(item["reads"]) or "-",
            "read-by",
            ",".join(item["consumers"]) or "-",
        )
    for eid, source in result["sources"].items():
        for use in source["uses"]:
            rep.line(
                "source",
                eid,
                source["status"],
                source["owner"] or "-",
                "->",
                use["consumer"],
                use["path"],
                use.get("station", "-"),
                use.get("area_check", "-"),
            )
        if source.get("derived"):
            rep.line("derived", eid, "->", *source["derived"])
    for name, kind in result["effects"].items():
        rep.line("hypothesis", name, *(f"{e['quantity']}:{e['direction']}" for e in kind["effects"]))
    rep.extra.update(result)
    return rep.ok()
