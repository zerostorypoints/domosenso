"""The floor plan document (SPEC-028): validation, its place in a dashboard config, a canonical
form for comparing and the diff `floorplan push` prints."""
from __future__ import annotations

import json
import math
import re
from pathlib import Path

from jsonschema import Draft202012Validator

from domosenso_cli.errors import DomosensoError
from domosenso_cli.schema import SCHEMAS, describe, key_path

SCHEMA_VERSION = 1
URL_PATH = "floorplan"
CARD_TYPE = "custom:floorplan-card"

MATERIALS = SCHEMAS.parent / "components" / "floorplan" / "cards" / "lib" / "materials.json"
_WALL_TOLERANCE = 0.05  # metres; the card snaps a wall to its segment within this (SPEC-044)
_BANDS = ("2.4", "5", "6")
_MAX_SAMPLES = 2000

_DECIMALS = 3  # a millimetre; finer values are drag noise and would make every push look changed


def validate(doc: dict) -> None:
    # The major is checked before the schema so a newer document gets a clear message, not a
    # string of unknown-key errors.
    major = doc.get("schema") if isinstance(doc, dict) else None
    if isinstance(major, int) and not isinstance(major, bool) and major != SCHEMA_VERSION:
        raise DomosensoError(f"schema {major} not supported")
    schema = json.loads((SCHEMAS / "floorplan.schema.json").read_text(encoding="utf-8"))
    errors = sorted(
        Draft202012Validator(schema).iter_errors(doc),
        key=lambda e: (len(e.absolute_path), key_path(e.absolute_path)),
    )
    if errors:
        raise DomosensoError(describe(errors[0]))
    _refuse_duplicates(doc)
    _check_wifi(doc)


def _refuse_duplicates(doc: dict) -> None:
    # The schema cannot say these; a duplicate would make `diff` and the card silently pick one.
    floors, points, macs = set(), set(), set()
    for floor in doc["floors"]:
        label = "-" if floor["floor_id"] is None else floor["floor_id"]
        if floor["floor_id"] in floors:
            raise DomosensoError(f"duplicate floor_id: {label}")
        floors.add(floor["floor_id"])
        areas = set()
        for room in floor["rooms"]:
            if room["area_id"] in areas:
                raise DomosensoError(f"duplicate area_id on floor {label}: {room['area_id']}")
            areas.add(room["area_id"])
        grouped = set()
        for group in floor.get("open_spaces", []):
            for area in group:
                if area not in areas:
                    raise DomosensoError(f"open space on floor {label}: {area} is not a room of the floor")
                if area in grouped:
                    raise DomosensoError(f"open space on floor {label}: {area} twice")
                grouped.add(area)
        linked = set()
        for opening in floor.get("openings", []):
            _check_opening(opening, areas, linked, label)
        for point in floor["points"]:
            # A device joined to a point (`also`) is that point's as much as its own device is.
            for key in [point_key(point), *point.get("also", [])]:
                if key in points:
                    raise DomosensoError(f"duplicate point: {key}")
                points.add(key)
            if "mac" in point:
                if not re.fullmatch(r"[0-9A-Fa-f]{2}([:-][0-9A-Fa-f]{2}){5}", point["mac"]):
                    raise DomosensoError(f"point {point_key(point)}: mac malformed")
                mac = point["mac"].lower().replace("-", ":")
                if mac in macs:
                    raise DomosensoError(f"mac linked twice: {mac}")
                macs.add(mac)


def _materials() -> dict:
    return json.loads(MATERIALS.read_text(encoding="utf-8"))["materials"]


def _check_material(material_id: str, kind: str, noun: str | None = None) -> None:
    """`kind` is what the table's `for` lists name: wall, window, door or slab."""
    known = _materials()
    if material_id not in known:
        raise DomosensoError(f"unknown material {material_id}")
    if kind not in known[material_id]["for"]:
        raise DomosensoError(f"material {material_id} does not fit a {noun or kind}")


def _near_edge(polygon: list, at: list) -> bool:
    """Whether `at` is within the wall tolerance of an edge of `polygon` (geometry.js `snapToEdge`)."""
    for (ax, ay), (bx, by) in zip(polygon, polygon[1:] + polygon[:1]):
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy
        t = 0.0 if length2 == 0 else max(0.0, min(1.0, ((at[0] - ax) * dx + (at[1] - ay) * dy) / length2))
        if math.hypot(at[0] - (ax + t * dx), at[1] - (ay + t * dy)) <= _WALL_TOLERANCE:
            return True
    return False


_MAX_SCANS = 20
_PHONE_KEYS = ("scans", "phone", "method", "spread")
_SCAN_RANGES = (("dbm", -110, 0), ("rx", 0, 10000), ("tx", 0, 10000), ("mhz", 2400, 7125))


def _check_phone_sample(index: int, sample: dict) -> None:
    """SPEC-045: what a phone's reading carries only with `source: phone`, and its scans' ranges."""
    if sample.get("source") != "phone":
        for key in _PHONE_KEYS:
            if key in sample:
                raise DomosensoError(f"sample {index}: {key} only with source phone")
        return
    if len(sample.get("scans", [])) > _MAX_SCANS:
        raise DomosensoError(f"sample {index}: more than {_MAX_SCANS} scans")
    if sample.get("spread", 0) < 0:
        raise DomosensoError(f"sample {index}: spread out of range")
    for number, scan in enumerate(sample.get("scans", [])):
        for key, low, high in _SCAN_RANGES:
            if scan.get(key) is not None and not low <= scan[key] <= high:
                raise DomosensoError(f"sample {index}: scan {number} {key} out of range")


def _check_wifi(doc: dict) -> None:
    """SPEC-044 limits the schema cannot say: material ids and what they fit, walls on room edges,
    access points that are points of their floor, ranges, outdoor rooms and the samples."""
    steering = (doc.get("wifi") or {}).get("steering_dbm")
    if steering is not None and not -90 <= steering <= -55:
        raise DomosensoError("steering_dbm out of range")
    defaults = (doc.get("wifi") or {}).get("defaults") or {}
    for material_id in defaults.values():
        _check_material(material_id, "wall")
    rooms = {room["area_id"] for floor in doc["floors"] for room in floor["rooms"]}
    outdoor = set()
    for area in (doc.get("wifi") or {}).get("outdoor") or []:
        if area not in rooms:
            raise DomosensoError(f"outdoor: {area} is not a room")
        if area in outdoor:
            raise DomosensoError(f"outdoor: {area} twice")
        outdoor.add(area)
    samples = (doc.get("wifi") or {}).get("samples") or []
    if len(samples) > _MAX_SAMPLES:
        raise DomosensoError(f"more than {_MAX_SAMPLES} samples")
    floor_ids = {floor["floor_id"] for floor in doc["floors"]}
    for index, sample in enumerate(samples):
        if sample["floor_id"] not in floor_ids:
            label = "-" if sample["floor_id"] is None else sample["floor_id"]
            raise DomosensoError(f"sample {index}: floor {label} not in the plan")
        if not -110 <= sample["dbm"] <= 0:
            raise DomosensoError(f"sample {index}: dbm out of range")
        _check_phone_sample(index, sample)
    aps = set()
    for floor in doc["floors"]:
        label = "-" if floor["floor_id"] is None else floor["floor_id"]
        if "height" in floor and not 2 <= floor["height"] <= 10:
            raise DomosensoError("height out of range")
        if "slab" in floor:
            _check_material(floor["slab"], "slab")
        for wall in floor.get("walls", []):
            _check_material(wall["material"], "wall")
            if not any(_near_edge(room["polygon"], wall["at"]) for room in floor["rooms"]):
                raise DomosensoError(f"wall on floor {label}: {wall['at']} is not on a room edge")
            if "height" in wall and wall["height"] != "half":
                x, y = wall["at"]
                raise DomosensoError(f"wall at {x:g},{y:g}: height must be half")
        # A point's own key only: the card places an access point by it and does not resolve `also`.
        keys = {point_key(point) for point in floor["points"]}
        for ap in floor.get("access_points", []):
            key = ap.get("device_id") or ap["entity_id"]
            if key not in keys:
                raise DomosensoError(f"access point on floor {label}: {key} is not a point of the floor")
            if key in aps:
                raise DomosensoError(f"access point twice: {key}")
            aps.add(key)
            bands = ap["bands"]
            if not bands or any(band not in _BANDS for band in bands):
                raise DomosensoError(f"access point {key}: bands empty or unknown")
            for band, tx in ap.get("tx", {}).items():
                if band not in bands or not -10 <= tx <= 36:
                    raise DomosensoError(f"access point {key}: tx {band} out of range")
            if "mount" in ap and not 0 <= ap["mount"] <= 5:
                raise DomosensoError("mount out of range")


def read_json(path: Path) -> dict | None:
    """A JSON object from `path`; None when the file is missing or holds no object."""
    if not path.is_file():
        return None
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise DomosensoError(f"cannot read {path}: {exc}") from exc
    return value if isinstance(value, dict) else None


def write_json(path: Path, value: dict) -> None:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    except OSError as exc:
        raise DomosensoError(f"cannot write {path}: {exc.strerror or exc}") from exc


def write_plan_file(path: Path, plan: dict) -> None:
    """The plan into the repository's file, keeping the file's `source`: the traced image lives only there."""
    kept = (read_json(path) or {}).get("source")
    write_json(path, {**without_source(plan), **({"source": kept} if kept else {})})


def without_source(doc: dict) -> dict:
    return {key: value for key, value in doc.items() if key != "source"}


def card_rooms(home_inputs: dict | None) -> list[dict]:
    """The home inputs' rooms as the card's option `rooms` (decision record of #219, agreement 11):
    each room's id, its name (one or per language), its HA area and its climate sensors; the card
    shows the name and colours the room by the selected sensor. Nothing else of the home inputs."""
    rooms = []
    for room in (home_inputs or {}).get("rooms") or []:
        item = {"id": room["id"], "name": room["name"], "area": room.get("area", room["id"])}
        if room.get("climate"):
            item["climate"] = dict(room["climate"])
        rooms.append(item)
    return rooms


def dashboard_config(doc: dict, rooms: list[dict] | None = None) -> dict:
    card = {"type": CARD_TYPE, "plan": without_source(doc)}
    if rooms:
        card["rooms"] = rooms
    return {
        "title": "Floor plan",
        "views": [{"path": "plan", "type": "panel", "cards": [card]}],
    }


def extract(dashboard_config: dict | None) -> dict | None:
    """The `plan` of the card of type CARD_TYPE, or None."""
    if not isinstance(dashboard_config, dict):
        return None
    for view in dashboard_config.get("views") or []:
        for card in (view or {}).get("cards") or []:
            if isinstance(card, dict) and card.get("type") == CARD_TYPE:
                plan = card.get("plan")
                return plan if isinstance(plan, dict) else None
    return None


def _round(value):
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        # JS writes 5.0 as 5, so an integral value must serialise the same either way.
        rounded = round(float(value), _DECIMALS) + 0.0  # + 0.0 turns -0.0 into 0.0
        return int(rounded) if rounded.is_integer() else rounded
    if isinstance(value, list):
        return [_round(item) for item in value]
    if isinstance(value, dict):
        return {key: _round(item) for key, item in value.items()}
    return value


def canonical(doc: dict) -> bytes:
    return json.dumps(_round(without_source(doc)), sort_keys=True, separators=(",", ":")).encode()


def point_key(point: dict) -> str:
    return point.get("device_id") or point["entity_id"]


def _floors(doc: dict | None) -> dict:
    return {floor["floor_id"]: floor for floor in (doc or {}).get("floors", [])}


def diff(old: dict | None, new: dict) -> list[tuple[str, ...]]:
    old_floors, new_floors = _floors(old), _floors(new)
    # Floors of the new document in its order; a floor only in the old one goes last, as all removals.
    order = list(new_floors) + [fid for fid in old_floors if fid not in new_floors]
    lines: list[tuple[str, ...]] = []
    for floor_id in order:
        label = "-" if floor_id is None else floor_id
        old_floor = old_floors.get(floor_id, {"rooms": [], "points": []})
        new_floor = new_floors.get(floor_id, {"rooms": [], "points": []})
        lines += _compare("room", "area_id", "change", old_floor["rooms"], new_floor["rooms"],
                          label, lambda r: _round(r["polygon"]))
        # A point moved (or was placed); else, with only its category override or its joined
        # devices (`also`) or router-client MAC changed, "change".
        lines += _compare("point", None, "move", old_floor["points"], new_floor["points"], label,
                          lambda p: (_round(p["x"]), _round(p["y"]), p["placed"]),
                          ("change", lambda p: (p.get("category"), p.get("also", []), p.get("mac"))))
        if _open(old_floor) != _open(new_floor):
            lines.append(("open", "change", label))
        if _openings(old_floor) != _openings(new_floor):
            lines.append(("openings", "change", label))
        if _sound(old_floor) != _sound(new_floor):
            lines.append(("sound", "change", label))
        if _wifi(old_floor, _outdoor(old), _steering(old)) != _wifi(new_floor, _outdoor(new), _steering(new)):
            lines.append(("wifi", "change", label))
    if _samples(old) != _samples(new):
        lines.append(("wifi", "samples", str(len(_samples(new)))))
    return lines


def _check_opening(opening: dict, areas: set, linked: set, label: str) -> None:
    inside = [room for room in opening["rooms"] if room is not None]
    if not inside or len(set(inside)) != len(inside):
        raise DomosensoError(f"opening on floor {label}: needs two rooms, or one and null")
    for area in inside:
        if area not in areas:
            raise DomosensoError(f"opening on floor {label}: {area} is not a room of the floor")
    kind = opening.get("kind", "door")
    if "material" in opening:
        # A fixed pane is glass in a wall like a window; a doorway has no leaf and no material.
        if kind == "opening":
            raise DomosensoError(f"material {opening['material']} does not fit a doorway")
        _check_material(opening["material"], "door" if kind == "door" else "window", kind)
    # A doorway has no leaf: nothing closes it, and nothing senses it. Fixed glass never opens.
    if kind == "opening":
        if "entity" in opening:
            raise DomosensoError(f"opening on floor {label}: a doorway has no entity")
        if opening.get("state") == "closed":
            raise DomosensoError(f"opening on floor {label}: a doorway cannot be closed")
    if kind == "fixed":
        for key in ("entity", "state"):
            if key in opening:
                raise DomosensoError(f"opening on floor {label}: fixed glass has no {key}")
    # How a leaf swings is a door's alone; it opens into one of its own sides.
    for key in ("sliding", "hinge", "opens"):
        if key in opening and kind != "door":
            raise DomosensoError(f"opening on floor {label}: only a door has {key}")
    opens = opening.get("opens")
    if opens is not None and opens not in inside and not (opens == "outside" and None in opening["rooms"]):
        raise DomosensoError(f"opening on floor {label}: opens into {opens}, not one of its sides")
    entity = opening.get("entity")
    if entity is not None:
        if entity in linked:
            raise DomosensoError(f"opening on floor {label}: {entity} on two openings")
        linked.add(entity)


def _outdoor(doc: dict | None) -> set:
    return set(((doc or {}).get("wifi") or {}).get("outdoor") or [])


def _steering(doc: dict | None):
    return ((doc or {}).get("wifi") or {}).get("steering_dbm")


def _wifi(floor: dict, outdoor: set, steering=None) -> str:
    """What the prediction reads of a floor, order left out, numbers rounded like points; `outdoor`
    the plan's outdoor rooms, of which the floor's own count; `steering` the plan's band-steering
    threshold (Amendment 4), which every floor's calibration reads."""
    keep = lambda items: sorted(json.dumps(_round(i), sort_keys=True) for i in items)  # noqa: E731
    return json.dumps({
        "height": _round(floor.get("height")), "slab": floor.get("slab"), "steering": steering,
        "outdoor": sorted(room["area_id"] for room in floor["rooms"] if room["area_id"] in outdoor),
        "walls": keep(floor.get("walls", [])),
        "access_points": keep(floor.get("access_points", [])),
        "materials": keep([o["at"], o["material"]] for o in floor.get("openings", []) if "material" in o),
    }, sort_keys=True)


def _samples(doc: dict | None) -> list:
    """The samples as a rounded, sorted list."""
    return sorted(json.dumps(_round(s), sort_keys=True) for s in ((doc or {}).get("wifi") or {}).get("samples", []))


def _openings(floor: dict) -> list:
    """A floor's openings, order left out, positions rounded like points."""
    return sorted(json.dumps({**o, "at": [_round(v) for v in o["at"]]}, sort_keys=True)
                  for o in floor.get("openings", []))


def _sound(floor: dict) -> tuple:
    """A floor's speakers (rounded like points, order left out), ceiling height, the heights of its
    points and its listening seats (SPEC-094): the sound maps' room (a point's `z` shows here, not as a
    point change)."""
    speakers = sorted((_round(s["x"]), _round(s["y"])) for s in floor.get("speakers", []))
    heights = sorted((point_key(p), _round(p["z"])) for p in floor["points"] if "z" in p)
    seats = sorted((_round(s["x"]), _round(s["y"])) for s in floor.get("listening_seats", []))
    return speakers, floor.get("ceiling"), heights, seats


def _open(floor: dict) -> list:
    """A floor's open spaces, the order inside and between groups left out."""
    return sorted(sorted(group) for group in floor.get("open_spaces", []))


def _compare(kind, id_field, changed, old_items, new_items, floor, signature, second=None):
    key = (lambda item: item[id_field]) if id_field else point_key
    old_by, new_by = {key(i): i for i in old_items}, {key(i): i for i in new_items}
    lines = []
    for name, item in old_by.items():
        if name not in new_by:
            lines.append((kind, "remove", floor, name))
        elif signature(item) != signature(new_by[name]):
            lines.append((kind, changed, floor, name))
        elif second and second[1](item) != second[1](new_by[name]):
            lines.append((kind, second[0], floor, name))
    lines += [(kind, "add", floor, name) for name in new_by if name not in old_by]
    return lines
