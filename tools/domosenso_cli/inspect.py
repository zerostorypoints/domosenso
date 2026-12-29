"""Read-only installation evidence for local operators (SPEC-119)."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from .errors import DomosensoError
from .graph_sources import panel_bindings
from .inspection_files import MAX_FILE, Files
from .inspection_js import trace

ID = re.compile(r"[A-Za-z0-9_-]{1,128}")
VERSION = re.compile(r"[0-9]{1,4}\.[0-9]{1,3}\.[0-9]{1,4}(?:[-.]?(?:alpha|beta|dev|a|b|rc)\.?[0-9]{1,10})?")
# Only known version forms may reach the generated handoff.
HA_VERSION = re.compile(r"[0-9]{1,4}\.[0-9]{1,3}\.[0-9]{1,4}(?:(?:a|b|rc|\.dev)[0-9]{1,10})?")


def safe(value, pattern=ID):
    return value if isinstance(value, str) and pattern.fullmatch(value) else None


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, default=str).encode()).hexdigest()


def sidecar(path):
    if path.stat().st_size > MAX_FILE:
        raise DomosensoError("inspection sidecar too large")
    return json.loads(path.read_bytes())


def dashboards(files, lovelace, links):
    result = {}
    configs = {
        k: v.get("filename")
        for k, v in lovelace.get("dashboards", {}).items()
        if isinstance(v, dict) and v.get("filename")
    }
    for row in files.storage("lovelace_dashboards").get("items", []):
        key = safe(row.get("url_path"))
        if key and key not in configs and safe(row.get("id")):
            configs[key] = files.storage("lovelace." + row["id"]).get("config", {})
    if ".storage/lovelace" in files.raw:
        configs["lovelace"] = files.storage("lovelace").get("config", {})
    if "ui-lovelace.yaml" in files.raw and lovelace.get("mode") == "yaml":
        configs["lovelace"] = "ui-lovelace.yaml"

    def cards(node):
        if isinstance(node, list):
            for item in node:
                yield from cards(item)
        elif isinstance(node, dict):
            if str(node.get("type")).startswith("custom:ramka-"):
                yield node
            else:
                for key in ("sections", "views", "cards", "card", "elements"):
                    yield from cards(node.get(key))

    for key, source in configs.items():
        if not safe(key):
            continue
        doc = files.yaml(source) if isinstance(source, str) else source
        if not doc:
            files.unknown.add("unresolved dashboard " + key)
            continue
        panel = list(cards(doc))
        types, prefixes, bands = [], [], False
        for i, card in enumerate(panel):
            types.append("custom:" + (safe(card["type"][7:]) or "unknown"))
            if prefix := safe(card.get("prefix")):
                prefixes.append(prefix)
            climate = card.get("climate") or {}
            comfort = (climate.get("thresholds") or {}).get("comfort") or {}
            temperatures = {r.get("temperature") for r in climate.get("rooms", [])}
            if temperatures and set(comfort) - temperatures:
                files.unknown.add("check comfort bindings outside climate rooms on " + key)
            if any(
                row.get("display") == "bands"
                for section in ("air", "climate")
                for row in (card.get(section) or {}).get("trend_events", [])
            ):
                bands = True
            panel_bindings(card, "ramka", f"{key}.cards[{i}]", links)
        result[key] = {
            "cards": types,
            "prefixes": prefixes,
            "contact_bands": bands,
            "sha256": digest(doc),
            "source": safe(source, re.compile(r"[A-Za-z0-9_./-]+")) if isinstance(source, str) else "storage",
        }
    return result


def sources(files, snapshot, links):
    registry = {r["entity_id"]: r for r in files.storage("core.entity_registry").get("entities", [])}
    devices = {r["id"]: r for r in files.storage("core.device_registry").get("devices", [])}
    result = {}
    for eid, uses in sorted(links.items()):
        row = registry.get(eid) or snapshot.get("entities", {}).get(eid, {})
        device = devices.get(row.get("device_id"), {})
        result[eid] = {
            "uses": uses,
            "platform": safe(row.get("platform")),
            "area": safe(row.get("area_id") or device.get("area_id")),
            "device": digest(row["device_id"])[:12] if row.get("device_id") else None,
            "identity": digest([row.get("id"), row.get("unique_id")])[:16] if row else None,
            "evidence": "registry" if eid in registry else "snapshot" if row else "declaration",
            "disabled": bool(row.get("disabled_by") or device.get("disabled_by")) if eid in registry else None,
        }
    return result


def runtime(sample, report):
    panel = report["dashboards"].get(sample.get("dashboard"), {})
    page = sample.get("mounted")
    keys = ("dashboard", "prefix", "mounted", "variant", "registered", "available", "modules")
    if (
        sample.get("prefix") not in panel.get("prefixes", [])
        or not safe(page)
        or sample.get("variant") not in ("climateTrends", "standard", "unknown")
        or not all(isinstance(sample.get(k), list) for k in keys[-3:])
        or not set(sample["registered"]) <= report["pages"].keys()
        or not set(sample["available"]) <= set(sample["registered"])
        or not set(sample["modules"]).intersection(report["resources"])
        or page not in sample["registered"]
        or not any(p["module"] in sample["modules"] for p in report["pages"][page])
    ):
        raise DomosensoError("panel evidence incompatible with this configuration")
    known = set(report["modules"]) | set(report["optional"])
    return {**{k: sample[k] for k in keys}, "modules": sorted(known.intersection(sample["modules"]))}


def features(files, result):
    selected = result["pages"].get("climate", [])
    versions = result["versions"].get("ramka", [])

    def installed(suffix):
        return any(f"www/domosenso/ramka/{v}/cards/ng/{suffix}.js" in files.raw for v in versions)

    memory = {v["memory"] for v in result["endpoints"].values()}
    return {
        "climateTrends": "declared"
        if selected and selected[-1]["variant"] == "climateTrends"
        else "installed"
        if installed("pages/climate-trends")
        else "unknown",
        "room_summary": "installed" if installed("widgets/temperature-context") else "unknown",
        "home_memory": next(iter(memory)) if len(memory) == 1 else "mixed" if memory else "unknown",
        "contact_bands": "declared"
        if any(d["contact_bands"] for d in result["dashboards"].values())
        else "unknown",
    }


def inventory(block, files):
    # inventory.content writes a JSON-compatible literal wrapped in Jinja.
    # Never evaluate arbitrary templates, including those from an untrusted backup.
    templates = block.get("template") or []
    for group in templates if isinstance(templates, list) else [templates]:
        if not isinstance(group, dict):
            continue
        sensors = group.get("sensor") or []
        for sensor in sensors if isinstance(sensors, list) else [sensors]:
            if not isinstance(sensor, dict) or sensor.get("default_entity_id") != "sensor.domosenso_components":
                continue
            expr = sensor.get("attributes", {}).get("components")
            try:
                items = json.loads(expr.strip().removeprefix("{{").removesuffix("}}"))
                return {r["id"]: safe(r.get("version"), VERSION) or "unknown" for r in items if safe(r.get("id"))}
            except (ValueError, AttributeError, TypeError):
                files.unknown.add("unresolved component inventory")
    return {}


def inspect(path, snapshot=None, panel=None):
    files = Files(path)
    config = files.yaml("configuration.yaml")
    lovelace = config.get("lovelace") or {}
    snapshot = snapshot or {}
    if lovelace.get("resource_mode", lovelace.get("mode")) == "yaml":
        resources = lovelace.get("resources", [])
    else:
        resources = files.storage("lovelace_resources").get("items", snapshot.get("resources", []))
    result = trace(files, resources)
    result["ha_version"] = safe(
        files.raw.get(".HA_VERSION", b"").decode().strip()
        or files.meta.get("homeassistant_version")
        or snapshot.get("ha_version"),
        HA_VERSION,
    )
    result["integrations"] = {
        k.split("/")[1]: safe(json.loads(data).get("version"), VERSION) or "unknown"
        for k, data in files.raw.items()
        if re.fullmatch("custom_components/[a-z_0-9]+/manifest.json", k)
    }
    links, endpoints = {}, {}
    result["inventory"] = {}
    result["dashboards"] = dashboards(files, lovelace, links)
    home = config.get("homeassistant") or {}
    name = home.get("name")
    iid = (files.meta.get("extra_metadata") or {}).get("instance_id")
    result["installation"] = {
        "time_zone": safe(home.get("time_zone"), re.compile(r"[A-Za-z0-9_+/-]+")),
        "home": digest(name)[:12] if isinstance(name, str) else None,
        "instance": digest(iid)[:12] if iid else None,
    }
    packages = home.get("packages") or {}
    for block in (config, *packages.values()):
        if not isinstance(block, dict):
            continue
        result["inventory"].update(inventory(block, files))
        for endpoint in (block.get("domosenso_frame") or {}).get("endpoints", []):
            key = safe(endpoint.get("id"))
            if not key or key in endpoints:
                raise DomosensoError("invalid or duplicate Frame endpoint")
            memory = endpoint.get("home_memory") or {}
            enabled = memory.get("enabled")
            dashboard = endpoint.get("dashboard", "").split("?")[0].strip("/").split("/")[0]
            endpoints[key] = {
                "sha256": digest(endpoint),
                "dashboard": safe(dashboard),
                "memory": "enabled" if enabled is True else "disabled" if enabled is False else "undeclared",
                "pairs": len(memory.get("sources", [])),
                "features": [
                    k for k in ("temperature_context", "air_context", "radar", "photo_albums") if endpoint.get(k)
                ],
            }
            panel_bindings(endpoint, "domosenso_frame", key, links)
    result.update(endpoints=endpoints, sources=sources(files, snapshot, links))
    result["features"] = features(files, result)
    result["runtime"] = runtime(panel, result) if panel is not None else None
    if panel is None:
        files.unknown.add("mounted page and live availability not observed")
    result["unknown"] = sorted(files.unknown)
    return result


def read(path, snapshot=None, panel=None):
    try:
        return inspect(path, sidecar(snapshot) if snapshot else None, sidecar(panel) if panel else None)
    except DomosensoError:
        raise
    except Exception:  # noqa: BLE001 - sanitize every parser error at the CLI boundary
        # YAML and JSON exceptions may contain credentials, snippets or private host paths.
        raise DomosensoError(
            "invalid or unsupported HA input; check archive, YAML, JSON and sidecar formats"
        ) from None


def changes(before, after):
    delta = {}
    for section, old in before.items():
        new = after[section]
        if old == new:
            continue
        if isinstance(old, dict) and isinstance(new, dict):
            delta[section] = {
                k: {"before": old.get(k), "after": new.get(k)}
                for k in sorted(old.keys() | new.keys())
                if k not in old or k not in new or old[k] != new[k]
            }
        else:
            delta[section] = {"before": old, "after": new}
    return delta


def add_arguments(parser):
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--backup", type=Path, help="unencrypted HA archive or config directory")
    mode.add_argument("--compare", nargs=2, type=Path, metavar=("BEFORE", "AFTER"))
    parser.add_argument("--snapshot", type=Path, help="same-installation domosenso snapshot for a config export")
    parser.add_argument("--runtime", type=Path, help="optional observed panel evidence")


def run(args, rep):
    if args.compare:
        if args.snapshot or args.runtime:
            return rep.fail("sidecars require --backup")
        old, new = (read(path) for path in args.compare)
        delta = changes(old, new)
        rep.extra.update(changes=delta, unknown={"before": old["unknown"], "after": new["unknown"]})
        for section, rows in delta.items():
            for key, item in [(section, rows)] if not isinstance(old[section], dict) else rows.items():
                rep.line("changed", section, key, json.dumps(item, sort_keys=True))
        for label, report in (("before", old), ("after", new)):
            for issue in report["unknown"]:
                rep.line("unknown", label, issue)
        if not delta:
            rep.line("unchanged", "within inspected evidence")
    else:
        r = read(args.backup, args.snapshot, args.runtime)
        rep.extra.update(r)
        rep.line("HA", r["ha_version"] or "unknown")
        for section in (
            "installation",
            "inventory",
            "versions",
            "integrations",
            "features",
            "endpoints",
            "dashboards",
            "pages",
            "sources",
        ):
            for key, value in r[section].items():
                rep.line(section, key, json.dumps(value, sort_keys=True))
        for path, module in r["modules"].items():
            if module["origin"] in ("modified", "local"):
                rep.line(module["origin"], path)
        if r["runtime"]:
            rep.line("observed", json.dumps(r["runtime"]))
        for issue in r["unknown"]:
            rep.line("unknown", issue)
    return rep.ok()
