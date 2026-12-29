"""Bindings for SPEC-118. Read known fields only. An arbitrary string, secret,
service, template or label that happens to look like an entity is not a source.
"""

from __future__ import annotations

import json
import re

from domosenso_cli import notices_index, target_state
from domosenso_cli.schema import SCHEMAS

ENTITY = re.compile(r"[a-z][a-z0-9_]*\.[a-z0-9_]+")
CHANNELS = ("temperature", "humidity", "co2", "pm2_5", "voc", "nox", "score", "pressure", "battery")
METER = ("energy", "power", "voltage", "current", "compressor")
STATUS = (
    "entity",
    "remaining",
    "progress",
    "stage",
    "layer",
    "layers",
    "task",
    "history_entity",
    "cycles",
    "claimable",
    "program",
    "phase",
    "duration",
    "water",
    "energy",
    "rinse_aid",
    "power",
)


def rows(value):
    return value if isinstance(value, list) else [value] if isinstance(value, dict) else []


def bindings(inputs, shared, manifests=None):
    """One source, possibly several roles. Paths describe configuration, not execution."""
    manifests = manifests or {}
    links = {}

    def add(cid, path, entity, **context):
        if not isinstance(entity, str) or not ENTITY.fullmatch(entity):
            return
        role = {"consumer": cid, "path": path, **{k: v for k, v in context.items() if v}}
        uses = links.setdefault(entity, [])
        if role not in uses:
            uses.append(role)

    schema = json.loads((SCHEMAS / "home-inputs.schema.json").read_text())
    for path, entity in target_state._typed_entities(schema, shared, "home", schema["$defs"]).items():
        add("home", path, entity)

    for cid, values in inputs.items():
        manifest = manifests.get(cid, {})
        for check in target_state._component_checks(cid, manifest, values):
            if check.kind == "entity":
                add(cid, check.path, check.value)
        if "notices" in manifests and manifest.get("notices"):
            add("notices", "notice-index", notices_index.producer(cid), owner=cid)
        for contract in manifest.get("consumes", []):
            if contract.get("component") == "notices" and "notices" in inputs:
                add(cid, "hub", contract.get("id"), owner="notices")
        if cid in ("ramka", "energy") and manifest.get("uses_home"):
            energy = shared.get("energy", {})
            add(cid, "home.energy.price", energy.get("price"))
            if cid == "ramka":
                for i, load in enumerate(energy.get("loads", [])):
                    for key in ("activity", "meter"):
                        add(cid, f"home.energy.loads[{i}].{key}", load.get(key), role="load")
        if cid == "energy":
            for group in ("power", "today"):
                for key, eid in values.get(group, {}).items():
                    add(cid, f"{group}.{key}", eid)
            for device in values.get("appliances", []):
                add(cid, "appliances.entity", device.get("entity"), device=device.get("id"))
        if cid == "energy-meter":
            for meter in values.get("meters", []):
                for key, eid in meter.get("source", {}).get("entities", {}).items():
                    add(cid, f"meters.source.entities.{key}", eid, device=meter.get("id"))
        if cid == "installation-diagram":
            for block in values.get("blocks", []):
                for part in block.get("power", {}).get("sum", []):
                    add(cid, "blocks.power.sum", part.get("entity"), device=block.get("id"))
                add(cid, "blocks.level", block.get("level"), device=block.get("id"))
        if cid == "climate-air":
            add(cid, "climate-air.outside_weather", values.get("outside_weather"))
        if cid == "plants":
            for i, plant in enumerate(values.get("plants", [])):
                if not isinstance(plant, dict):
                    continue
                chosen = plant.get("sources", {}).get(plant.get("active_source"), plant)
                for key in ("moisture", "conductivity", "brightness", "temperature", "battery"):
                    add(cid, f"plants[{i}].{key}", chosen.get(key))
                add(cid, f"plants[{i}].entity", plant.get("entity"))
        if cid == "bermuda-presence":
            for key in ("phones", "tablets"):
                for entity in values.get(key, {}):
                    add(cid, key, entity)
        if cid == "lights":
            for row in values.get("rooms", []):
                add(cid, "rooms.group", row.get("group"))
            for entity in values.get("battery_sensors", []):
                add(cid, "battery_sensors", entity)
        if cid == "watchdog":
            for rule in values.get("ignore", []):
                if isinstance(rule, dict):
                    add(cid, "ignore", rule.get("entity"), role="policy")
        if cid in ("ramka", "climate-air", "pocket"):
            for group in ("air", "climate", "outside"):
                for i, point in enumerate(rows(values.get(group))):
                    if not isinstance(point, dict):
                        continue
                    for channel in CHANNELS:
                        add(
                            cid,
                            f"{cid}.{group}[{i}].{channel}",
                            point.get(channel),
                            room=point.get("room"),
                            station=point.get("station"),
                            channel=channel,
                        )
            if manifest.get("uses_home"):
                for i, room in enumerate(shared.get("rooms", [])):
                    if cid == "ramka":
                        for key in ("lights", "covers", "contacts", "locks"):
                            overrides = (values.get("status") or {}) if key in ("contacts", "locks") else values
                            if key in overrides or key not in room:
                                continue
                            items = room[key] if isinstance(room[key], list) else [room[key]]
                            for j, item in enumerate(items):
                                entity = item if isinstance(item, str) else item.get("entity")
                                add(cid, f"home.rooms[{i}].{key}[{j}]", entity, room=room["id"])
                    for group in ("climate", "air"):
                        # A panel's explicit list replaces the whole default list.
                        if cid == "ramka" and group in values:
                            continue
                        for channel in CHANNELS:
                            add(
                                cid,
                                f"home.rooms[{i}].{group}.{channel}",
                                room.get(group, {}).get(channel),
                                room=room["id"],
                                channel=channel,
                            )
                if cid in ("ramka", "pocket") and "outside" not in values:
                    for key in ("temperature", "humidity"):
                        add(cid, f"home.outside.{key}", shared.get("outside", {}).get(key), channel=key)
                if cid in ("ramka", "pocket") and "weather" not in values:
                    add(cid, "home.weather", shared.get("weather"))
            for i, event in enumerate(rows(values.get("trend_events"))):
                add(cid, f"trend_events[{i}].measurement", event.get("measurement"))
                for rule in event.get("rules", []):
                    for key in rule.get("when", {}):
                        add(cid, f"trend_events[{i}].when", key, measurement=event.get("measurement"))
        if cid == "ramka":
            for key in ("presence", "distance"):
                add(cid, f"radar.{key}", values.get("radar", {}).get(key))
            cal = values.get("calendar")
            for item in cal if isinstance(cal, list) else [cal]:
                add(cid, "ramka.calendar", item)
            status = values.get("status", {})
            for section in ("printer", "dishwasher", "contacts", "locks", "power"):
                for i, row in enumerate(rows(status.get(section))):
                    for key in STATUS:
                        kind = "3d-printer" if (section, key) == ("printer", "entity") else None
                        add(cid, f"status.{section}[{i}].{key}", row.get(key), hypothesis=kind)
            for key in METER:
                add(cid, f"mains.{key}", values.get("mains", {}).get(key))
            for entity in values.get("media_details", []):
                add(cid, "media_details", entity)
        if cid in ("ramka", "lights"):
            for group in ("covers", "lights", "timers", "presence_rooms"):
                for i, row in enumerate(rows(values.get(group))):
                    if isinstance(row, dict):
                        for key in ("entity", "group", "presence", "illuminance", "distance"):
                            add(cid, f"{group}[{i}].{key}", row.get(key))
        if cid == "appliances":
            for device in values.get("appliances", []):
                for key in ("state", "player", "climate", "power", "door", "phase", "program"):
                    add(
                        cid,
                        f"appliances.{key}",
                        device.get(key),
                        device=device["id"],
                        hypothesis="air-conditioner" if key == "climate" else None,
                    )
                if isinstance(device.get("power"), dict):
                    add(cid, "appliances.power", device["power"].get("entity"), device=device["id"])
                for key in METER:
                    add(cid, f"readings.{key}", device.get("readings", {}).get(key), device=device["id"])

    # SPEC-112 owns the merge and conflict checks. Never match by label or meter.
    for device in shared.get("devices", []):
        cid = "appliances" if "appliances" in inputs else "home"
        for key in METER:
            add(cid, f"devices.meter.{key}", device.get("meter", {}).get(key), device=device["id"])
    return links


def panel_bindings(config, consumer, path, links):
    """Trace rendered card and Bridge slots. Never search arbitrary values for entity-like text."""
    slots = set(CHANNELS + METER) | {
        "entity", "window", "measurement", "weather", "outside", "radar", "presence",
        "distance", "outdoor_pm2_5", "station_pm2_5", "temp_low", "temp_high",
        "humidity_low", "humidity_high", "hum_low", "hum_high", "raised", "high", "image", "rotation",
    }

    structured = {
        "calendar": {"entities"},
        "media": {"player", "service_sensor", "quality_sensor", "source_sensor", "details"},
        "printer": set(STATUS),
        "dishwasher": set(STATUS),
    }

    def add(eid, field):
        if isinstance(eid, str) and ENTITY.fullmatch(eid):
            use = {"consumer": consumer, "path": field}
            uses = links.setdefault(eid, [])
            if use not in uses:
                uses.append(use)

    def visit(value, field, key=""):
        if isinstance(value, dict):
            for name, child in value.items():
                if key in ("when", "windows", "comfort", "power"):
                    add(name, field)
                    if key in ("comfort", "power") and isinstance(name, str) and ENTITY.fullmatch(name):
                        visit(child, field + "." + name)
                elif isinstance(name, str) and re.fullmatch(r"[a-zA-Z0-9_-]+", name):
                    if name in structured.get(key, ()):
                        for index, item in enumerate(child) if isinstance(child, list) else [(None, child)]:
                            suffix = "" if index is None else f"[{index}]"
                            add(item, field + "." + name + suffix)
                    elif name in slots or key == "helpers":
                        add(child, field + "." + name)
                    visit(child, field + "." + name, name)
        elif isinstance(value, list):
            for i, child in enumerate(value):
                visit(child, f"{field}[{i}]", key)

    visit(config, path)
