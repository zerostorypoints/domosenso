# SPEC-028: Floor plan: rooms and sensor positions (floorplan 0.1.0, a `domosenso floorplan` command, ramka)

- Status: approved 2026-11-01 by the maintainer
- Source: the maintainer's design, approved 2026-11-01:
  [docs/superpowers/specs/2026-11-01-floorplan-design.md](../../docs/superpowers/specs/2026-11-01-floorplan-design.md).
  This spec states the contract; the why and the next project (light and heat map) are there.
- Decisions this spec adds to the design are marked **Decision**; inference is marked as such.

## Goal

A home gets:

1. its rooms as polygons in metres, each linked to a Home Assistant area, one plan per floor;
2. a position for each sensor that measures a place (temperature, humidity, light, soil, air,
   plants), placed by dragging on a zoomable plan in Home Assistant;
3. the plan made from an architect's plan or a photo of one, traced by the agent during onboarding
   (or later), the image kept only in the home repository;
4. the plan in the home repository, written from and back to Home Assistant by one command;
5. optionally, the plan on the Ramka as a second view of the controls, reached with a sideways swipe.

Non-goals (from the design): the light and heat map, DLI, "where to place" (next spec); automations
or templates by position; tapping a room; walls, doors, windows, furniture; several floors at once
(doors, windows and doorways: Amendment 9).

## Devices

None required. Points come from devices the home already has. Verified on one home: Mi Flora plant
sensors, room thermometers, an air monitor *(the shape is verified; the editor is not built yet)*.

## Integrations

Core only: `frontend`/`lovelace` (a storage-mode dashboard), the area and floor registries. No
custom integration, no HACS.

**Decision:** the plan is the config of a storage-mode Lovelace dashboard with url path
`floorplan`, created by `domosenso floorplan push` (the CLI already creates storage dashboards:
`probe`). Writing needs an administrator (`lovelace/config/save` carries `@websocket_api.require_admin`,
verified in HA 2026.9.2's `components/lovelace/websocket.py` on 2026-11-01). Every user can read it (`lovelace/config`), the Ramka's kiosk user included.

## The plan document (`schemas/floorplan.schema.json`)

```json
{
  "schema": 1,
  "floors": [{
    "floor_id": "ground",                         // HA floor id, or null in a home without floors
    "rooms":  [{"area_id": "living_room", "polygon": [[0,0],[5.4,0],[5.4,7.6],[0,7.6]]}],
    "points": [
      {"device_id": "a1b2…", "x": 0.6, "y": 0.8, "placed": true},
      {"entity_id": "plant.monstera", "x": 2.7, "y": 3.8, "placed": false}
    ]
  }],
  "source": {"image": "domosenso/floorplan/ground.jpg", "metres_per_px": 0.0123, "rotation_deg": 0,
             "offset_px": [40, 30]}                // only in the home repository's file; optional
}
```

- Coordinates in metres, origin top left, y down. A room's name is its area's name (never stored).
- A point is a `device_id` (all of the device's point entities show on it) or an `entity_id` (an
  entity without a device, e.g. a `plant.*`). Its room is the polygon it stands in, computed, not
  stored.
- `placed: false`: put at its area's room centre by the editor, not yet dragged. **Decision:** any
  consumer that interpolates readings ignores unplaced points.
- Point entities: `device_class` temperature, humidity, illuminance, moisture, carbon_dioxide, pm25,
  and `plant.*`. **Decision:** a home adds others by dragging them from the tray's search.
- Stored in the dashboard config as the `plan` key of the one `custom:floorplan-card` in its one
  view. The repository file is the same document with `source`.

## Inputs (floorplan 0.1.0)

None required. **Decision:** the component has no inputs in 0.1.0; it ships cards and a skill. A
home adds it with `domosenso add floorplan@0.1.0` and creates the plan with the skill or
`domosenso floorplan push`.

## Provides

**floorplan 0.1.0**

| surface | level | note |
|---|---|---|
| `schemas/floorplan.schema.json`, `schema: 1` | stable | a breaking change bumps `schema`; readers refuse an unknown major |
| dashboard url path `floorplan` | stable | storage mode; one view, one `custom:floorplan-card` |
| `custom:floorplan-card`, config `plan` (the document; optional, without it the card reads the `floorplan` dashboard, Amendment 1), `floor` (floor_id to show), `edit` (`true`: edit button shown to admins; default `true`), `values` (`true`: current readings on points; default `true`) | stable | `edit: false` for embedding (the Ramka) |
| card behaviour: zoom (wheel, pinch, + / − / fit), pan; edit mode: drag points (sets `placed: true`), drag / add / remove room corners, split a room by a line, join two rooms, link a room to an area or create one; a tray of point entities without a position; save with `lovelace/config/save` | — | split and join change only shapes; never deletes an area or moves a device between areas |
| skill `floorplan-from-image` (installed by `install_skills.py`), called by `onboard-home` | stable (its name) | traces rooms from an image or SVG, asks one known length for the scale, matches areas, writes `domosenso/floorplan.json` and `domosenso/floorplan/<floor>.<ext>`, then `floorplan push` |

**The `domosenso floorplan` command** (COMPATIBILITY, the `domosenso` command)

| command | lines |
|---|---|
| `floorplan pull <target> [--out <file>]` | `read floor <id> rooms <n> points <m>` per floor, `wrote <file>` (default `domosenso/floorplan.json`; keeps the file's `source`) |
| `floorplan push <target> (--plan \| --apply [--confirm <hash>])` | `dashboard create floorplan` (when missing), `room add\|change\|remove <floor> <area_id>`, `point add\|move\|remove <floor> <device or entity id>`, `area missing <area_id>`, `hash <hash>`; apply: `backup <file>` (`.domosenso/floorplan/<target>-<timestamp>.json`), `pushed`; `nothing to push` |

- `FAIL` reasons: `schema <n> not supported`, `area missing: <ids>` (a room's area is not in HA;
  push refuses), `the plan changed: its hash is now <hash>, not <given>`, `not confirmed`, and
  **Decision:** `changed on target since pull: <n> rooms, <m> points` when the target's plan differs
  from the last `pull` recorded in `.domosenso/floorplan/<target>.pulled.json` (pull first; no
  silent overwrite of a drag made in HA).
- Production: `push production --apply` asks for the word `production`, or `--confirm <hash>`, as
  `deploy` does. `deploy` is unchanged.
- `domosenso.yaml`: nothing new. `status` is unchanged: it walks only `config_dir` and `esphome_dir`,
  and `domosenso/floorplan.json` and `domosenso/floorplan/*` sit beside `domosenso/<id>.inputs.yaml`
  (home repository layout in COMPATIBILITY, ADDITIVE-ONLY; Amendment 1).

**ramka (next minor after SPEC-026)**, only when `floorplan: true` and the dashboard exists

| id | level | note |
|---|---|---|
| input `floorplan` (boolean, default `false`) | stable | |
| `input_boolean.<prefix>_controls_plan` | stable | on while the controls show the plan; turned off whenever the mode leaves `controls` |
| `corner-taps-card` swipe rule `left` / `right` on the controls page | stable | SPEC-026's thresholds; toggles the helper. **Reverses SPEC-026's non-goal** "sideways swipes on the controls", for this case only |
| controls dashboard: the plan view embeds `custom:floorplan-card` with `edit: false`, reading the plan from `lovelace/config` `floorplan` | — | a tap anywhere returns to the controls |

Consumes (ramka): the `floorplan` dashboard and the schema above.

## Artifacts and ownership

| artifact | layer |
|---|---|
| `www/domosenso/floorplan/<version>/cards/*.js`, translations | managed |
| the `floorplan` storage dashboard in HA (`.storage/lovelace.floorplan`) | not a file the deploy carries; written by `floorplan push` and the editor |
| `domosenso/floorplan.json`, `domosenso/floorplan/<floor>.<ext>` | instance (home repository) |
| `.domosenso/floorplan/` (backups, the last pull) | not committed |

The architect's plan never goes to Home Assistant (the maintainer: keep it for later changes, it
need not be visible). Verified 2026-11-01: HA 2026.9.2's `ImageServeView` (`/api/image/serve/`)
has `requires_auth = False`, so an uploaded plan would be readable without a login.

## Compatibility

- New component and command: additive. COMPATIBILITY gains the `floorplan` command's lines, the
  schema, the card, the instance files.
- ramka: additive (`floorplan` defaults to `false`); the SPEC-026 non-goal is narrowed, recorded as
  an amendment there. Needs SPEC-026 merged first.
- `UPGRADE.md` for ramka; `README.md` for floorplan (setup with the skill, editing, pull and push).

## Tests

- pytest: `tests/test_floorplan_schema.py` (valid and invalid documents, unknown `schema`),
  `tests/test_cli_floorplan.py` with `tests/fakes.py` (pull writes the file and keeps `source`;
  push plan lines for add / change / remove / move; missing area fails; the changed-on-target guard;
  dashboard created when missing; backup written; production confirm).
- `node --test`: `floorplan-card.test.mjs` (point-in-polygon room, zoom keeps the point under the
  cursor, drag sets `placed: true`, split and join, unplaced points at room centres, edit hidden
  for non-admins and with `edit: false`, save payload equals the document), `no-literals.test.mjs`.
- ramka: `corner-taps-card` left / right on controls; the helper reset on leaving controls;
  `ha-check ramka` with `floorplan: true`.
- `catalog_check --strict`, `ha-check floorplan`.
- Staging of the home that asked: its hand-drawn plan converted by the skill, pushed, dragged on a
  phone, pulled back equal; the Ramka swipe on the tablet simulator.

## Out of scope

The design's non-goals; the overlay layer API other components will draw with (**Decision:**
specified with the light and heat map, its first user, not here; the Ramka needs only the card).

## Open questions

- Pinch zoom inside the Companion app's webview on the Ramka: the plan view is read-only, so zoom
  there is a nice-to-have *(inference)*.

## Amendment 1 (planning)

Rulings made while planning the implementation (2026-11-01); they replace the text above where they
differ.

- **SPEC-026 is merged and released (ramka 0.9.0).** The Ramka view is not blocked; it goes into
  the next Ramka minor, released separately.
- **`status` needs no change.** It walks only `config_dir` and `esphome_dir`; the floorplan files
  sit beside `domosenso/<id>.inputs.yaml`, which it does not list either. The sentence "`status`
  classifies ..." is withdrawn; COMPATIBILITY's home repository layout lists the files.
- **`plan` is optional on `floorplan-card`.** Without it the card reads the `floorplan` dashboard
  (`lovelace/config`, `url_path: floorplan`) and takes the plan from its card; the Ramka uses it
  this way and needs no copy of the plan.
- **`corner-taps-card` already takes `left` / `right`** in a swipe rule (SPEC-026), so the Ramka
  change is in templates only.
- **The overlay layer API** that other components will draw with is deferred to the light and heat
  map spec, its first user.
- **The dashboard is created with `allow_single_word: true`**: Home Assistant requires a hyphen in
  a dashboard url path otherwise (verified in HA 2026.9.2, `lovelace/dashboard.py`).

## Amendment 2 (final review)

Rulings from the final review of the implementation (2026-11-01); they replace the text above where
they differ.

- **No tray search in 0.1.0.** The tray lists only the candidates of the point entities above
  (`device_class` temperature, humidity, illuminance, moisture, carbon_dioxide, pm25, and
  `plant.*`). Adding other entities by a search in the tray is deferred to a later minor of the
  component; the Decision under "Point entities" waits for it.
- **`floorplan push --apply` replaces the whole `floorplan` dashboard config** with one view and
  one card. Anything added to that dashboard by hand is gone after a push; it is in the backup
  (`.domosenso/floorplan/<target>-<timestamp>.json`, written when the dashboard had a saved config).
- **`push` reads the dashboard again after the confirm.** A save in the card while the plan was
  shown or `production` was typed ends the command with `changed on target since pull`, and the
  backup is taken from that second read.
- **An area created from the card is written at once** (`config/area_registry/create`) and stays
  after Cancel; Cancel only drops the plan's unsaved edits.
- **Coordinates are kept to a millimetre** (3 decimals) by the card and compared at that precision
  by the command.
- **A plan with a duplicate `floor_id`, a duplicate `area_id` on one floor, or a point key used
  twice is invalid**, beyond what the schema says.

## Amendment 3 (staging feedback)

Editor changes asked for by the maintainer after a trial on a staging Home Assistant (2026-11-01):
the tray was too long to use (about 40 entries, most of them computed sensors) and room shapes
were hard to draw to size. No new card config key; the stored document is unchanged.

- **Computed entities are not candidates.** An entity whose registry entry has a `platform` in
  `template`, `statistics`, `min_max`, `derivative`, `integration`, `utility_meter`, `filter`,
  `trend`, `threshold`, `compensation` or `group` is left out of the tray and of a device's marker;
  `plant.*` stays whatever its platform, and an entity without a registry entry stays.
- **The tray is grouped by room**: the candidate's area, else for a plant the plants component's
  `domosenso_room` (or its `domosenso_rooms` entry for the dashboard language), else a "No room"
  group, last. A plant room whose name equals an area group's name (ignoring case and accents)
  joins that area's group. Groups are collapsible and start collapsed when there is more than one; the card
  remembers which are open. Dragging a group's summary onto the plan puts all its sensors round the
  drop point on a 0.3 m circle with `placed: false`; a tap opens or closes it.
- **Entering edit mode spreads** the sensors it puts in one room on a 0.3 m circle (by key) instead
  of stacking them, centred 0.6 m below the room's centroid when the room is at least 2 m tall (else
  on the centroid), so the room's name and area stay readable; still `placed: false`.
- **A dropped room corner snaps to a 5 cm grid** when it did not join another room's corner or wall
  (shared walls win). An added corner and the ends of a split go to the grid along their wall, and
  only where that keeps them inside it (a level or plumb wall). Sensor points do not snap.
- **Edit mode draws a faint grid** (1 m; 0.5 m once that is 24 px on screen) and **dimensions**:
  every room's floor area under its name (1 decimal, m²) and, for the selected room or the room
  whose corner is dragged, each wall's length along the wall (2 decimals, m), live while dragging.
  Numbers use the dashboard language's decimal separator. View mode shows neither.

## Amendment 4 (staging feedback, second round)

Card changes asked for by the maintainer during the staging trial (2026-11-01). No new card config
key; the stored document is unchanged.

- **A tray drag shows where it goes.** While a sensor or a group is dragged from the tray, a faded
  marker with its name follows the pointer over the plan. The tray is not selectable, so a text
  selection or a native drag cannot take the pointer away.
- **Markers show readings only, never names.** A plan with many sensors would be unreadable; a
  plant, whose value is its name, is a dot. The name is in the tooltip.
- **A tooltip on hover** over a marker or a tray item: the photo (the first `entity_picture` among
  the point's entities, shown only when it is a path on Home Assistant or an http(s) URL), the name
  and the readings.
- **A tapped or dragged sensor shows its distance to its room's walls**, straight left, right, up and
  down, each with a dashed line and its length (2 decimals, m). No absolute coordinates: a distance
  to a wall can be checked with a tape.
- **A room's name sits at the widest horizontal run inside the room** (inside an L-shaped room too)
  and shrinks from 14 px down to 9 px to fit a narrow room; the floor area sits under it.
- **A plant without an HA area gets the area named like its room** in any language the plants
  component gives (`domosenso_room`, `domosenso_rooms`), ignoring case, spaces and diacritics. The
  tray groups it under the area's own name and entering edit mode places it in that room, so a
  plant's room is entered once, as the HA area. A room naming no area keeps Amendment 3's label group.

## Amendment 5 (every device on the plan: categories, colours, links)

- Status: approved 2026-11-01 by the maintainer. Source: the maintainer, 2026-11-01:
  categorise the sensors and devices (Bluetooth proxies, radios, audio, lights, switches), link
  those that belong together, colour the dots by category, so that everything can be placed.
- For floorplan **0.2.0** (stages 1 and 2 below) and **0.3.0** (stage 3). Replaces "Point entities"
  and Amendment 2's first ruling where they differ.

### Candidates: every device that has a place

- A **device** is a candidate when it is enabled, not a service, and has at least one enabled entity
  in a category below. An entity without a device is a candidate when it is a `plant.*` or matches a
  category. Amendment 3's computed platforms stay out.
- **Never candidates:** devices whose entities are only `device_tracker`, `person` or diagnostics;
  `mobile_app` devices (phones move); Bluetooth tags known only by their address (no name, no
  model). They may show later as live presence, not as points.
- **One point per physical device.** A device without enabled entities is never a point. An ESPHome
  Bluetooth proxy shows in the registry as the ESPHome node plus a device of the `bluetooth`
  integration (the adapter, no entities, `via_device_id` the node, its own `bluetooth` connection;
  the two MACs differ). Verified on a real home's registry, HA 2026.9.2, 2026-11-01: the adapter is
  no point, and a node with such a child is `radio`.
- **A plant's sensor joins the plant.** The core `plant` integration names its sensors in the
  `sensors` attribute (`{"moisture": "sensor.…", "temperature": "sensor.…", …}`, verified on the
  same home); a device whose entities are listed there is not a point of its own, the plant is.

### Categories and colours

First match wins. The rules live in the component (`cards/lib/categories.js`), read off the entity
domain, `device_class` and the registry; nothing is written per home.

| id | colour (CSS variable, default) | rule | marker |
|---|---|---|---|
| `plants` | `--floorplan-plants`, green | `plant.*`, or a device with `moisture` and `conductivity` sensors | circle |
| `climate` | `--floorplan-climate`, blue | `climate.*`, or `device_class` temperature, humidity, illuminance, carbon_dioxide, pm25, pm10, volatile_organic_compounds, pressure | circle |
| `light` | `--floorplan-light`, yellow | `light.*` that is not a group (no `entity_id` list attribute; Hue rooms and zones also carry `is_hue_group`, verified); a device with only `event` / `button` / `remote` entities beside such lights (a switch or dimmer) | circle; a switch is a square |
| `security` | `--floorplan-security`, red | `lock.*`, `camera.*`, `alarm_control_panel.*`, a model named `*motion*` (its motion entity may be disabled), `binary_sensor` motion, occupancy, presence, door, window, opening | circle |
| `radio` | `--floorplan-radio`, purple | a device other devices name as `via_device_id` (a hub, a bridge, a mesh main node), except when its children are only light groups; an ESPHome node with a `bluetooth` adapter child; a `tplink_deco` or other mesh access point | diamond |
| `media` | `--floorplan-media`, teal | `media_player.*` | circle |
| `shading` | `--floorplan-shading`, brown | `cover.*` | circle |
| `other` | `--floorplan-other`, grey | appliances (`vacuum`, `lawn_mower`, the `miele` and `home_connect` integrations), tried before `security` (order 45) because appliances report a door, a lid or a camera map; and the fallback for any other candidate (power meters, printers) | circle |

- A point may override its category: optional `category` (one of the ids) on a point in the stored
  document. The editor sets it from the tooltip.
- **Layers:** a chip per category above the plan switches its points on and off, with the colour as
  legend; the choice is kept per browser. New card config `layers` (list of ids, default all) fixes
  the layers for an embedding: the Ramka's plan view uses `[climate, plants]`.
- The tray groups by room as before; inside a group, items are ordered by category with a coloured
  dot.

### Links

| kind | from | stored | drawn |
|---|---|---|---|
| `via` | the registry (`via_device_id`): a sensor and its hub, a light and its bridge, a mesh satellite and its main node | no | a thin line when either end is hovered or selected |
| `controls`, `powers` | the maintainer, in the editor: a radio and the covers it drives, a power meter and what it feeds, a relay and its heating zone | yes: `links` on a floor, `[{"from": <point key>, "to": <point key>, "kind": "controls"}]` | the same, dashed |
| `heard_by` (0.3.0) | live: a Bluetooth sensor and the proxy that hears it best | no | dotted, on a `radio` point's hover; *(inference: the advertisement source is readable over the websocket; to verify)* |

- Edit mode gains a **Link** tool: tap one point, then another, pick the kind; tap a line to remove
  it. A link whose end is no longer on the plan is dropped on save.

### Compatibility

- `schemas/floorplan.schema.json` stays `schema: 1`: `category` on a point and `links` on a floor are
  optional additions. The schema lists them, so a 0.1.0 `domosenso floorplan push` (which validates
  with `additionalProperties: false`) refuses a document that uses them; the command and the
  schema ship together, and floorplan 0.1.0's card ignores both keys. COMPATIBILITY: the schema row
  gains the two keys (ADDITIVE-ONLY).
- `custom:floorplan-card` gains config `layers` (additive). The Ramka passes its new input
  `floorplan_layers` (default `[climate, plants]`; the maintainer's home lists every category, "this
  view as a second in the controls") in its next minor.
- `push` and `pull` lines gain `link add|remove <floor> <from> <to> <kind>`.

### Stages

1. **0.2.0, part 1:** the candidates and categories above, colours, layer chips, the tray by category,
   the `category` override.
2. **0.2.0, part 2:** one point per physical device, a plant's sensor joined to its plant, `via`
   links drawn.
3. **0.3.0:** the Link tool and stored `links`, `heard_by`.

### Tests

- `categories.test.mjs`: each rule with a fictional registry (the demo home); first match wins; a
  group light, a phone, a bare Bluetooth address are not candidates.
- `plan.test.mjs`: an ESPHome node and its entity-less `bluetooth` adapter give one `radio` point; a
  plant's sensor device (named in its `sensors`) joins the plant;
  `links` survive a save and lose an end that left the plan.
- `floorplan-card.test.mjs`: marker colour and shape per category; layers hide points; `layers`
  config; `via` line on hover; the Link tool (0.3.0).
- pytest: the schema accepts `category` and `links`, refuses an unknown category or kind; `push`
  lines for links.
- Staging of the home that asked: every device placeable, the categories read right, the links
  match the hardware.

### Out of scope

People's live positions; a radio coverage map; automations by position; walls, doors, windows
(doors, windows and doorways: Amendment 9).

### Addition: categories are catalog-wide (the maintainer, 2026-11-01)

"If we invent an ontology or a metadata connection here, model it at the system level so it can be
used in every place of the system." The categories are not the card's: they are catalog data beside
`kinds/` (SPEC-010), and the card, the CLI and later components read the same definitions.

- **`categories/<id>.yaml`**, validated by `schemas/category.schema.json` and by `catalog_check`:
  `id`, `order` (lower is tried first), `names` (en, de, pl), `colour` (the default of the CSS
  variable `--floorplan-<id>`; other cards may use the same variable), `marker` (`circle`, `square`,
  `diamond`), `placeable` (default `true`; `false` for things that move: phones, tags), `fallback`
  (the one category for whatever matched nothing), `hub` (`true`: a device other enabled devices
  name as `via_device_id`), `kinds` and `devices` (ids under `kinds/` and `devices/`: a device their
  `match:` rules recognise is in this category), `match` (SPEC-010 rules, the same fields, plus
  `only_entity_domain`: every entity of the device is in these domains, and `marker`: this rule's
  marker instead of the category's).
- **A device's category:** the point's `category` override; else the first category by `order` whose
  `kinds` or `devices` rules, own `match` rules, or `hub` test match the device; else the fallback.
  An entity without a device is tested alone (its integration is its platform).
- **One rule engine, two languages:** `tools/domosenso_cli/categories.py` (with SPEC-010's
  `hwscan.matches`) and the card's `lib/categories.js` implement it; `tests/fixtures/category-cases.json`
  holds devices and their expected category, run by pytest and by `node --test`, so both agree.
- **The card ships a generated copy:** `tools/category_index.py` writes
  `components/floorplan/cards/lib/categories.json` (the categories with their kinds' and devices'
  rules resolved); `--check` fails when it is stale (pytest runs it), like the Ramka's catalog index.
- **The card reads device integrations as SPEC-010 does:** `config_entries/get` (no admin needed,
  verified in HA 2026.9.2's `components/config/config_entries.py`) gives each config entry's
  domain; a device's integrations are the domains of its `config_entries`.
- COMPATIBILITY: the category ids and the file's fields are a contract (ADDITIVE-ONLY: a new
  category or field is additive; renaming or removing an id is breaking, since plans store ids).
- Not in stage 1: awnings driven by one radio device are its entities, so they share its point; a
  point per entity of a device is for a later stage. One appliance seen by several integrations (an
  amplifier as itself, a Cast and a DLNA renderer) is several devices in the registry, so several
  points; merging them is stage 2's "one point per physical device".
- Checked on a real home's registry (112 devices, 2026-11-01): the rules sort it as the table says;
  12 phones and tags and 8 plant sensors (joined to their plants) are not points.

### Stage 2 as built (2026-11-01)

- **No automatic merging beyond entity-less devices.** On a real home's registry no two placeable
  devices share a MAC address or a serial number: every shared MAC pairs a device with its own
  network-client entry (a tracker only, never a point), and the three registry devices of one
  amplifier (its own integration, Cast, DLNA) share no identifier. Which devices are one piece of
  hardware is the home's knowledge, so the plan stores it.
- **`also` on a device point** (`schemas/floorplan.schema.json`, optional, only with `device_id`):
  the ids of other devices that are the same hardware. They are keys of that point (the duplicate
  check counts them; `push` prints `point change` when they change), their readings show on its
  marker and their names in its tooltip, and they are neither in the tray nor placed again.
- **Joining:** a device dropped from the tray onto a marker (within 10 px) joins that point; the
  tapped point's panel lists its joined devices, each with **Separate**, which puts it back in the
  tray. A plant (an entity) cannot be joined or carry joined devices.
- **`via` links:** the registry's `via_device_id` between devices on the plan (a device joined to a
  point counts for it) is drawn as a line from the point that is hovered, dragged or (in edit mode)
  tapped to its hub, or from a hub to every device behind it. Not stored.

## Amendment 6 (`domosenso floorplan preview`: edit against a real home, read-only)

- Status: approved 2026-11-01 by the maintainer ("Go"). Source: the maintainer, 2026-11-01:
  "an option to connect to prod HA, so I can check against real data"; staging as it is stays the
  mode for a home that starts without sensors.
- Why not staging: staging mirrors production's states, not its device registry, and copying the
  registry cannot work, since Home Assistant drops devices whose integration is not set up there
  *(inference from the registry's orphan cleanup; not tried)*. Categories, joining and links
  (Amendment 5) need the registry.

### The command

```
domosenso floorplan preview <target> [--port <n>] [--no-open]
```

- Starts a page on `127.0.0.1` (default port 8130; never another interface) and opens it unless
  `--no-open`. The page runs the home's rendered card
  (`<config_dir>/www/domosenso/floorplan/<locked version>/`, what a deploy carries; a
  `--catalog-dev` render is fine) with the target's real data, and stops on Ctrl-C.
- **Read-only towards Home Assistant.** At start it reads, over the target's websocket with its
  `token_file`: `get_config` (language), `config/area_registry/list`, `config/floor_registry/list`,
  `config/device_registry/list`, `config/entity_registry/list`, `config_entries/get`, `get_states`;
  then it subscribes to `state_changed` and passes new states to the page. Nothing is written to
  Home Assistant. The token stays in the command: the page never sees it.
- **The plan is the repository's** `domosenso/floorplan.json`. The page's save writes it there
  (validated as `push` validates; the file's `source` is kept); the person reviews the diff in git
  and pushes with `floorplan push`. Without the file the command fails as `push` does.
- **The page's `hass`** is built from those reads in the frontend's shapes the card uses (`states`,
  `entities` with `device_id`, `platform`, `area_id`, `entity_category`, `hidden`, `original_name`;
  `devices`, `areas`, `floors`, `language`, `user.is_admin: true`), and its `callWS` answers
  `lovelace/config` (url path `floorplan`: the file's plan in a one-card dashboard),
  `lovelace/config/save` (writes the file), `config_entries/get` (from the read). Any other call
  (creating an area) is refused with the message that the preview does not write to Home
  Assistant; the card shows it as a refused edit.
- **Photos:** a state's `entity_picture` under `/local/` (a plant's photo) is a file of the target's
  `www` folder, which Home Assistant serves without a login; the page asks the preview for it and
  the preview fetches it from the target, with no token. Any other path is not fetched.
- **Local safety.** The page's URL carries a random key; the server answers nothing without it, so
  another page in the browser cannot read the home's data or write the file.
- **Lines:** `read <target>: areas <n> devices <n> entities <n> states <n>`, `preview <url>`,
  `wrote domosenso/floorplan.json` per save, `refused <type>` per refused call, `stopped`; `FAIL`
  reasons: those of `push` for the file, `no floorplan card rendered: <path>` (render first),
  `port <n> in use`, and the target's connection failures as `snapshot` prints them.

### Compatibility, tests

- Additive: a new action of `floorplan`; COMPATIBILITY's `floorplan` row gains it. No card change:
  the page feeds the card the config and `hass` it already takes.
- pytest with `tests/fakes.py`: the reads build the expected `hass` shapes (disabled entities and
  devices left out, `hidden_by` as `hidden`); a save writes the file, keeps `source`, refuses an
  invalid plan and a request without the key; a refused call returns an error and writes nothing;
  the server binds 127.0.0.1 only; nothing but reads reaches the fake Home Assistant.
- By hand: `floorplan preview production` on the home that asked, every device placeable, a save
  shown by `git diff`, then `floorplan push staging --plan`.

### Out of scope

Writing to Home Assistant from the preview (areas, the dashboard); the Ramka's view; more than one
browser editing at once (the last save wins, as two tabs on the dashboard would).

### Addition: clusters of unplaced devices (the maintainer, 2026-11-01)

With a real home in the preview, edit mode put about 20 devices of one room on a 0.3 m circle,
covering each other. The maintainer: break them down into a list of devices under one dot.

- Two or more **unplaced** points (`placed: false`) in one room, of the layers shown, are drawn as
  one dot with their count at their mean position; placed points and a room's lone unplaced point
  keep their own markers. Hovering the dot names its devices.
- In edit mode a tap on the dot opens the list of its devices beside it (each with its category's
  dot, by name). Dragging a device out of the list moves it like a marker (it becomes `placed:
  true` and leaves the cluster); a tap picks it (its panel and distances). The list stays open
  while the cluster has two or more devices; a tap elsewhere closes it. Dragging the dot pans.
- View mode draws the same dots and does nothing on a tap (the design's "nothing to tap").
- While a device is dragged the list is hidden; it comes back after the drop while the cluster
  still has two or more devices.
- A registry link to a device inside a cluster ends at the cluster's dot, one line per dot, with the
  names of the linked devices in it written there (a sensor's hub not placed yet reads as such).
- **Stacks** (the maintainer: a dot dragged onto another should snap and make a combined list): a dot
  dropped within 10 px of another placed dot takes its exact position; placed dots closer than 14 px
  on screen to one another (single linkage, at the current zoom) are one dot with their count and
  list, like a room's cluster, so no dot hides under another; zooming in parts them, dragging one out
  of the list unstacks it. (A real plan had a lamp 7 mm off two others, hidden under their dot.) (A device dropped from the tray onto a marker still joins it as the same hardware.)
- **Dots stay inside rooms** (the maintainer: no leaving the room outlines, at most snapped to the
  wall): a dot dragged, dropped from the tray or from a list outside every room stands on the
  nearest point of a room's walls, while dragging and after. Moving into another room is fine.
- No change to the stored document.

### Addition: a device has roles, not one category (the maintainer, 2026-11-01, "Yes, build roles")

A radar wired to a Bluetooth proxy (an LD2410C on an ESPHome Atom) is entities of the proxy's
device, so the proxy's one category, `radio`, hid it: no presence on the dot, none in its layer.

- **Roles:** its category (the first that matches, as before), then every further category marked
  `extra_role: true` whose rules match it, by `order`. Only what a device senses is a further role
  (`security`, `climate`): every Bluetooth proxy also has a status LED as a `light` entity, which
  must not read as a light. A rule marked `extra_role: false` gives its category only, never a
  further role: on a real home a dryer's and a dishwasher's door and a robot vacuum's lid and camera
  map read as presence (security's door, window, opening and lock/camera/alarm rules are so marked;
  motion, occupancy and presence count). Checked on that home: the two proxies with radars and the
  motion sensor get the presence role, the plant sensors and the wall tablet a climate role, the
  appliances none. The first is its category as before (colour, shape, the point's `category`
  override replaces it); the others are its further roles. `tools/domosenso_cli/categories.py`
  `roles_of` and the card's `rolesOf` give the list; `category_of` / `categoryOf` stay its first.
  Shared cases name the expected roles where a device has several.
- **On the plan:** a further role is a ring around the dot in that role's colour (two at most). A
  layer shows a dot when any of its roles is switched on; the chips list every role on the plan.
- **Explained** (the maintainer: "add explainers to what each ring means"): the tooltip names the
  dot's category and, per ring, "Also senses: <role>" with a ring in its colour; the layer bar adds
  "ring: what else a device senses" when any dot on the plan has one (en, de, pl).
- **Presence in the tooltip:** a device's `binary_sensor` entities of the classes the `security`
  rules name (motion, occupancy, presence, door, window, opening) show in its tooltip with their
  name and state; the marker itself still shows only the point readings.
- COMPATIBILITY: the categories row gains roles (ADDITIVE-ONLY); the stored document is unchanged.

### Addition: readings laid out clear of walls and each other (the maintainer, 2026-11-01)

On a real home the readings under the dots ran over walls and over one another. Each marker's
readings now take the spot round their dot with the lowest cost (`cards/lib/labels.js`): spots
below, above, right, left, diagonal, and below or above starting or ending at the dot, in eight rings from 12 px out (four until Amendment 7: a map's three-line labels in a crowded row ran over each other); the cost counts crossing a
wall (1000), leaving the dot's room (500), covering a label placed before (200 each) or a dot or
cluster (100 each) or a room's name (200), then the ring. Readings that had to leave the first ring get a thin leader line
to their dot. In view mode the readings are laid out first and a room's name they or a dot would
cover moves to the first free corner of its room, inset (`placeNames`); with none free it stays in
the middle. Edit mode keeps names in the middle, where the floor area sits under them, and readings
keep clear of them (on a real home the names of two small bathrooms and a corridor sat under
readings). Sizes are estimated (13 px text, 0.55 em a character, 15 px a line), not measured.

### Addition: the Ramka's plan view, one layer at a time (the maintainer, 2026-11-01)

"The read-only Ramka floor plan view should have layers that I can switch, only one at once."

- `custom:floorplan-card` config `layer_choice: one` (with `layers`): a chip per listed category,
  exactly one shown, the first at the start; the browser remembers the last choice
  (`localStorage`, per browser). Tapping the chosen chip keeps it.
- **`data-own-tap`**: an element so marked handles its own taps. `corner-taps-card` (the Ramka's
  "a tap anywhere") ignores a tap whose composed path passes through one; the floor plan's chips
  carry it in this mode. Any card may use it.
- The Ramka's input `floorplan_layers` (default `[climate, plants]`) lists the chips; the
  maintainer's home lists all eight categories.

## Amendment 7 (maps per layer, now or the last 24 hours; the Ramka's plan fills its screen)

- Status: approved 2026-11-01 by the maintainer ("Approve"). Source: the maintainer, 2026-11-01, after the plan view ran on the
  Ramka: "the room view should be using the screen more effectively", "the fit and zoom buttons
  don't work", "inside the plants view we can change the heatmaps; plants should give me three
  parameters, like the sensors", then "light and climate should get similar modes; we should be
  able to switch between aggregated and current values (check how we implement this for plants)".
  Mockups with a real home's plan and readings, in that home's repository:
  `docs/superpowers/specs/2026-11-01-floorplan-mockups/plan-views.html`.
- This brings in part of the next project the design names (light and heat map); DLI, a
  time-of-day slider and "where to place" stay out (below).

### Maps

- The layers `plants`, `climate` and `light` each get **maps**, one shown at a time:

  | layer | maps (first is the default) | 24 h figure per map |
  |---|---|---|
  | `plants` | light, temperature, soil moisture | brightest, coldest, driest |
  | `climate` | temperature, humidity, CO₂ | mean, mean, highest |
  | `light` | light, lamps | brightest, none |

  Why these figures: a plant suffers from its coldest hour and its driest soil and needs its
  brightest hours (light is zero every night; the plants component keeps `illuminance max 24h` for
  the same reason); a room is judged by its mean, its air by its worst CO₂.
- A map of a reading (`device_class` temperature, illuminance, moisture, humidity,
  carbon_dioxide) is **interpolated inside each room** from that room's placed points with the
  reading, by inverse distance squared on a 0.15 m grid; walls stop it (no room borrows another's
  readings). A room with no such point is hatched. Unplaced points never count (as the base spec
  decides). The sources are every placed point with the reading, whatever its category: on the
  plants' light map a room thermometer with a light sensor counts.
- **Fixed scales**, so two days compare: temperature 17–24 °C, humidity 30–60 %, soil moisture
  10–50 %, CO₂ 400–1400 ppm, light 0–20 000 lx on a log scale. A legend names the map, now or the
  24 h figure, and the ends of the scale. *(0.3.1: the legend is a compact scale in the bar, its
  sentence a tooltip; on the plan it covered a room on the Ramka.)* *(The ranges are the mockup's, set by eye from one home;
  a component's own bands, such as a plant's, are not used for the map.)*
- **Labels** on a map: a plant shows its three readings (temperature, light, soil), any other point
  the readings it has of temperature, humidity, CO₂ and light; the shown map's reading is first and
  bold. The light layer shows light only. The label layout is the one of the readings addition.
- **Lamps** (light layer): each placed device of category `light` with a `light` entity (a group,
  one whose state has an `entity_id` list, left out) is a dot: on, with a glow sized by brightness;
  off, grey. Its label: the brightness in %, or "off". No heat is drawn.
- The light layer's two maps answer two questions (the maintainer, 2026-11-01: "what is on and how
  much vs what is measured"): **Lamps** is what the home emits, **Light** what its sensors measure,
  daylight and lamps together. No map separates daylight from lamp light (a sensor under a lamp
  reads the lamp; filtering that needs the history).
- **Now / 24 h**: one switch beside the maps. "Now" shows the states. "24 h" shows, per point
  entity, the map's figure over the last 24 hours from `recorder/statistics_during_period`
  (`period: hour`, `types: [mean, min, max]`; the call the Ramka's plants card already makes as the
  kiosk user), fetched when switched on and again every 30 minutes while on. An entity without
  statistics (no `state_class`) has no 24 h value and is left out of that map. The lamps map has no
  24 h figure: the switch is hidden there (hours on would need the history).
- Where: the map and time switches show when exactly one of these three layers is shown (always
  with `layer_choice: one`; with chips, when only that layer is on). Edit mode shows no map.
  The browser remembers the map per layer and the switch (`localStorage`, like the layers).
  They carry `data-own-tap` with `layer_choice: one`.
- Card config `maps` (boolean, default `true`): `false` draws no maps and no switches (0.2 behaviour).

### The Ramka's plan view

- **Zoom and fit** *(cause by inference, to be confirmed on the tablet simulator first)*: the
  + / − / fit buttons do not carry `data-own-tap`, so `corner-taps-card` takes their tap as a tap
  on the page and goes back to the controls. With `layer_choice: one` the whole bar of the card
  carries it.
- **Filling the screen**: card config `fill: true` sizes the card to the rest of the viewport below
  its top (`window.innerHeight` minus its top, minus 8 px), kept on resize; `fit` then uses the whole
  card. The Ramka's template sets `fill: true` instead of
  `grid_options: {rows: 8}`. The bar is one row of chips and, under it, one row of maps, time and
  zoom.

### Versions, compatibility

- floorplan 0.2.1 → 0.3.0: card config `maps`, `fill` (ADDITIVE-ONLY); the bar's `data-own-tap`.
  No change to the document or the command. The card's `card behaviour` row and COMPATIBILITY's
  `floorplan-card` row gain maps and the switch.
- ramka 0.10.0 → 0.11.0: the plan view sets `fill: true` and needs floorplan 0.3.0; `UPGRADE.md`
  says so. Nothing for a home to change.
- Translations (en, de, pl): the map names, "Now", "24 h" with each figure ("brightest", "coldest",
  "driest", "mean", "highest"), "Lamps", "off", the legend's "no sensor in the room".

### Tests

- `node --test`: interpolation stays inside a room and hatches a room without a source; a
  point's reading counts on another layer's map; the 24 h figure per map (min, max, mean) from a
  fake `statistics_during_period` answer; an entity without statistics is left out; lamps: a group
  left out, glow only when on; the switch hidden on lamps; map and switch remembered; the bar's
  buttons carry `data-own-tap` with `layer_choice: one`; `fill` sets the height from the viewport;
  `maps: false` draws none.
- ramka: `ha-check ramka` with `floorplan: true`; on the tablet simulator, + / − / fit zoom without
  leaving the plan, the plan fills the screen at 1100 × 720, a sideways swipe still returns.
- Staging of the home that asked, then the Ramka.

### Out of scope

Daily light integral (DLI), a time-of-day slider, history beyond 24 hours, hours a lamp was on,
"where to place a sensor"; the desktop side panel of the mockups (a list of plants and rooms);
using a component's own bands as a map's scale.

### Open questions

- The scales' ranges *(set by eye from one home)*.
- Whether "Now" at night should fall back to the 24 h light map on the plants layer, since every
  light map is dark at night *(not proposed; the switch is one tap)*.

### Addition: open spaces (the maintainer, 2026-11-01; approved 2026-11-01, "Do 028")

"These rooms are one open space without doors; we should be able to mark groups of rooms like
that, because it affects the heat maps." On the maintainer's home six rooms of one floor (living,
kitchen, dining, hall, stairs, corridor) are open to each other, and the maps stopped heat at every
line between them and hatched those of them without a sensor of their own.

- **Document** (`schema: 1`, a new optional key, ADDITIVE-ONLY): `floors[].open_spaces`, a list of
  groups, each a list of two or more `area_id`s of rooms on that floor; an area is in one group at
  most. A plan whose group names an area that is not a room of the floor, repeats an area, or has a
  group of fewer than two is invalid: `push`, `pull` and `preview` refuse it as they refuse any
  invalid plan; the card, which checks no more than the schema version, uses only the groups that
  hold (`openSpaces`) *(as built: the card never refused an invalid plan)*. As with 0.2.0's optional keys, a `domosenso` command older than this catalog
  refuses a plan that uses it.
- **Heat:** a room of a group is interpolated from the placed samples of every room of its group,
  by inverse distance squared in a straight line (the openings between them are not modelled); so a
  grouped room without a sensor of its own takes the group's heat instead of being hatched. A group
  with no sample is hatched. Rooms in no group: as before (walls stop heat). Each room's cells stay
  clipped to the room.
- **Drawing:** where two rooms of one group face each other (parallel walls within 0.3 m that
  overlap along their length), those walls are drawn dashed and lighter, in view and edit mode: the
  plan shows what is open.
- **Editing:** a fourth tool beside move, split and join, **Open**: tap two rooms and they are in one
  open space (a room already in one brings its group along; two groups merge). The area panel of a
  selected room in a group names the rooms it is open to and has **Close off**, which takes the room
  out of its group (a group left with one room goes). Joining two rooms keeps the joined room in
  either's group (both groups merge); splitting a grouped room keeps both halves in it; linking a
  room to another area renames it in its group. All in en, de, pl.
- **Command:** `push --plan` prints `open change <floor>` when a floor's groups differ from the
  target's; `pull` keeps them; `FAIL` reasons gain `open space on floor <id or ->: <reason>`.
- **Version:** part of floorplan 0.3.0 (not released yet); COMPATIBILITY's schema row gains
  `open_spaces`; `UPGRADE.md` 0.3.0 says how to mark one.
- **Tests:** schema and `floorplan_doc` validation (unknown area, repeat, a group of one);
  `push --plan` line; the heat of a grouped room without a sensor comes from its group's samples,
  an ungrouped neighbour's does not; facing walls of a group drawn dashed; the Open tool's taps,
  Close off, and join / split / link keeping groups; staging of the home that asked, its six rooms
  marked and the maps looked at.
- **Out of scope:** doorways and partly open walls, heat through a door left open, openness between
  floors (stairs to an upper floor), path distance round a corner of an L-shaped open space
  *(straight-line distance is my call; on the home that asked, a corner of the corridor is the only
  place it would differ)*.

## Amendment 8 (sound maps on the Audio and media layer, fitted to every audio sensor of a space)

- Status: draft 2026-12-11, for the maintainer's approval. Source: the maintainer, 2026-11-01:
  "visualize the SPL on the floor plan … two modes: dominant frequencies and loudness", then, after
  a first prototype that radiated from the sensor, "it looks like the sensor would be a source of
  audio wave, while it only records the room response … I am still interested in how to visualize
  the room response for the played music". A first draft (2026-11-02, one sensor per space) was
  built as a prototype on branch `claude/floorplan-sound-map` and run on a real home with one audio
  sensor; it was shelved before review. This draft replaces it, after SPEC-080 let a home place
  several audio-sensor boards in one area: the map is now driven by every sensor of the space at
  once, and the model is fitted to them.
- A feasibility study behind it (sparse microphones are below spatial Nyquist above ~63 Hz;
  corners and ceilings over-read bass; sound radiates from the speakers) lives in that home's
  repository, not here.
- Placement test: Home Assistant has no spatial view of sound (1); any home with audio-sensor
  boards and a floor plan can use it (2): **the floorplan component**. The speakers' positions, the
  ceiling and the sensors' heights are the home's, in its plan document.
- What it is for: understanding how the room shapes the music (where the bass piles up, where it
  cancels, how the level falls off), not decoration. Step 1 shows **level** only; phase, arrival
  times and the real wave need synchronised raw audio and are a later spec (Out of scope).

### Maps

- The `media` layer gets six maps, shown when it is the one layer shown, live (no Now / 24 h; the
  switch is hidden on them):

  | map (id) | what | scale |
  |---|---|---|
  | **Sound level** (`spl`) | dB SPL, all bands | 30–100 dB in magma by hearing level (2026-12-12; was 30–90 evenly, where 70 dB looked red): dark under 50 dB, purples for normal listening (60–75), red at 85 dB, pale at 100 |
  | **Loudness** (`loudness`) | A-weighted | 20–85 dB(A), viridis |
  | **Room effect** (`effect`) | each spot against the space's median sensor, all bands | ±10 dB, diverging (±6 until 2026-12-12: a front board 9 dB under the middle saturated) |
  | **Bass** (`bass`) | the same, the bands up to 160 Hz | ±10 dB, diverging |
  | **Tone** (`tone`) | the balance of bass (to 160 Hz), mids (to 2 kHz) and treble per spot as red, green and blue: each group against the space's mean in it, minus the three's mean (±6 dB full colour), lit by the spot's level against the space's mean (−9 dB dim, +9 dB full); grey where the balance is the space's | key: three swatches |
  | **Band** (`band`) | one octave against the space's mean in that octave; a chooser of the ten octaves 31.5, 63, 125, 250, 500 Hz, 1, 2, 4, 8, 16 kHz (each the energy sum of its three third-octaves), default 125 Hz | ±10 dB, diverging |

  **Colours by theme** (the maintainer, 2026-12-12: the white middle glared on the black media screen):
  on a dark theme (`hass.themes.darkMode`) Room effect, Bass and Band use Crameri's **berlin** (nine
  samples from cmcrameri: light blue, near-black middle, light pink), so a spot like the room's middle
  sinks into the card and only differences glow; a light theme keeps ColorBrewer's RdBu.

  **Per-band calibration** (2026-12-12, audio-sensor SPEC-082 1b): a board's offset sensor may carry
  `band_offsets`, 31 dB values; each band reads `dBFS + offset + band_offsets[band]`. None, a wrong
  count or a bad value: the offset alone.

  On every sound map each audio sensor carries **ten live octave bars** under its marker (31.5 Hz to
  16 kHz, its own reading): the space's loudest octave at full height, 40 dB below it at the foot.
  Diverging is blue–white–red. The browser remembers the map and the octave (`localStorage`, like
  the other maps).
- **Where:** each space that holds a placed audio sensor: its room, or every room of its open space
  (Amendment 7); one field per space. Other rooms are hatched ("no audio sensor in the room").
- **Audio sensor:** a placed point whose device (or a device in its `also`) has a `sensor.*_spectrum`
  entity whose state is 31 comma-separated third-octave levels in dBFS (audio-sensor's spectrum).
  A point outside every room of the space is not in its fit.
- **Offset to dB SPL:** the `sensor.*_spl_offset` with `attributes.component: audio-sensor` whose
  `attributes.spectrum` is that spectrum entity's id (SPEC-080 Amendment 1); one board, one offset,
  however many boards share an area. **Decision:** no lookup by area (five boards in one area
  would share the first offset found). Without a match, or at 0, the README's estimate of 95 dB, and
  the sensor's marker and the legend say "estimated SPL". `attributes.calibrated: true` drops the
  note for that sensor.
- **Readings:** per sensor, the card keeps a **10 s window** of the spectra it received and averages
  them **by energy, weighted by time** (each spectrum counts until the next one arrives, the newest
  until now): the map moves slowly whatever the board's Spectrum rate select says (the Ramka sets it
  to fast while its music view is open; the card never changes it). A **Live** chip on every sound
  map shortens the window to **1 s**, so the levels follow the programme (a film's effects); the
  spatial pattern stays the model's. The choice is kept in the browser. A sensor is **fresh** while its
  newest spectrum is **under 5 s** old (`last_reported`, else `last_updated`); a stale sensor, one
  that is `unavailable`, or one whose state is not 31 numbers leaves the fit, and the map draws from
  the rest. With no fresh sensor in a space, no field, and the legend says so.

### Model and fit (`lib/sound.js`, pure)

- **Sources are the speakers** (`floors[].speakers`), never the sensors: the sensors only sample the
  field. **Without speakers on the floor, no field:** the space shows its sensors' points with their
  readings and a hint to place the speakers. *(The 2026-11-02 draft let the sensors stand in for the
  speakers; the map then radiated from the microphones, which is what the maintainer asked to
  avoid.)*
- **Pattern** per third-octave band b, `F_b(x)`: the model's energy at x relative to the space's
  mean, computed once per plan, speakers, sensors, heights and options (not per frame). A blend of
  - **modes** of a box fitted to the space (x along its longest wall, the extent of its rooms, the
    height `floors[].ceiling`, default 2.6 m), all speakers driving them in phase at 0.9 m, each mode
    damped by the band's decay (δ = 6.91/T), the band's mean |p|² over five frequencies; and
  - the **statistical** field: each speaker's direct sound, half the power each, beaming forward
    (none at 200 Hz, 85 % of a cardioid from 4 kHz) towards the centre of the room it stands in,
    plus the reverberant field 4/R (Hopkins–Stryker), R from Sabine with the space's area, the
    ceiling and its box's walls;

  modes alone up to 160 Hz (**regime** `modal`), statistical alone from 400 Hz (`statistical`),
  log-blended between (`blend`). RT60 0.45 s mid-band (card option `sound_rt60`), 1.35× below
  100 Hz down to 0.9× above 3 kHz. The map is a slice at 1.1 m (seated ears); each sensor's own
  factor `A_ib` is taken at its own height, `points[].z`, default 0.8 m.
- **Fit**, per band b, over the fresh sensors i with energy `E_ib` (dB SPL after the offset):
  1. **Level:** `dB S_b = Σ w_i (dB E_ib − dB A_ib) / Σ w_i`, the weighted least-squares fit in dB
     of `S_b · A_ib` to the readings; `A_ib` is floored at a tenth of the mean, so a sensor in a
     modelled null cannot blow the level up. Weight `w_i = 0.5` for a sensor within **1.0 m** of a
     speaker (in the plan), else 1: it stands in the direct field, where an error in a speaker's
     position or aim costs most. **Outliers:** with three or more sensors heard in a band, one whose
     `dB E_ib − dB A_ib` lies more than **6 dB** from the others' weighted median leaves that band's
     fit (no level, no residual, no correction); a sensor left out in most of its bands is greyed on
     the map with its reading and residual still shown, and the legend counts it ("left out: 1"). A
     board with a wrong gain then cannot bend the level and paint the room around itself.
  2. **Residual:** `r_ib = dB E_ib − dB(S_b · A_ib)`, spread over the space with a Gaussian kernel
     around each sensor, `k_i(x) = exp(−(d_i/ρ_b)²)`, `ρ_b ≈ c/(4 f_b)` (a quarter wavelength,
     c = 343 m/s), clamped to 0.5 m and to 1.5 m or the space's longest side, whichever is shorter (one board must not colour half the room): `R_b(x) = Σ k_i r_ib / (Σ k_i + 0.5)`,
     which fades to 0 away from the sensors.
  **Owner's ruling (2026-12-12):** the sensors calibrate the model; they do not paint it. The map
  draws the fitted model alone, `R_b = 0`, at **one opacity** over the space (steps 2 and 4 are
  kept as functions, not drawn): a halo around each sensor read as the sound coming from the
  sensors. A sensor's disagreement shows as its marker's residual and the legend's fit.
  **Zones (owner's ruling, 2026-12-12, supersedes the drawing of the model below).** Two point
  speakers through a room model did not look like the room to its owner, nor did a model
  corrected around each sensor. The map draws no model: each spot of the space takes the live
  value of its **nearest fresh sensor**, the edges blended over **0.35 m** (each sensor weighted
  `exp(−(d_i − d_min)/0.35 m)`), and the colour fades from **2.5 m** beyond the nearest sensor to
  **25 %** at **4.5 m**, so a far corner is not painted with confidence. Speakers are not needed
  for it. A sensor's value per map: its reading weighted by the map's bands (dB); on the relative
  maps against the mean energy of the space's fresh sensors; on Tone each of its three groups
  against that group's mean over the sensors, its level against the overall mean. Markers show
  the reading alone (no residual); the legend shows "estimated SPL" while a board is uncalibrated
  and "no level" in silence. **No sensor is left out by itself** (the maintainer, 2026-12-12, after two tries of a 6 dB rule
  on the zones: it read the room's real spread — 20 dB between a sensor beside a speaker and the far
  corners — as faults, and the median it measured against jumped, so half the room recoloured at
  random). The relative maps (Room effect, Bass, Band, Tone) are each sensor's level against the
  **median** of the heard sensors: a sensor far off the others shows as its own hot or cold spot and
  moves nobody else's colour. A board that misleads is left out **by hand**: audio-sensor's
  `input_boolean.<prefix>_sound_map_left_out`, carried on the board's offset sensor as `left_out`;
  its zone goes to its neighbours, it has no part in the median, its marker is greyed with its
  reading, and the legend says "left out by hand: 1". The fit, the outlier rule and the live-tuned model below stay in the
  library for the measurement work (sweeps, calibration) but are not drawn.
  **The live-tuned model (owner-approved 2026-12-12).** The pattern is split per band into four
  parts, each normalised as before so that their plain sum is today's `F_b`: the **left** and the
  **right** speaker's direct sound, the **room sound** (the reverberant term `4/R_b`, even over the
  space) and, where the band is modal, the **resonances**. The sensors set the parts' strengths:
  - Per octave group (the ten octaves' three third-octaves; the lowest third-octave joins the
    first), three gains in dB against the room sound, `u = (left, right, resonances)`, fitted by
    least squares in dB over the group's bands and the sensors in the fit (the level `S_b` profiled
    out per band, the outlier rule applied first), with a prior pulling each gain to 0 dB
    (penalty `(u/6 dB)²` per gain, against the squared dB residuals: the data must outweigh it, so
    a gain the sensors barely see stays near 0 dB) and each bounded to ±12 dB. A part a
    group does not have (no resonances above 400 Hz) keeps 0 dB. Fewer than three sensors heard:
    every gain stays 0 dB, today's model.
  - The gains describe the room, so they move slowly: refitted at most once a second and followed
    with a 10 s time constant; the level `S_b` is fitted to the tuned pattern on every frame and
    follows the programme.
  - The legend adds, from the octaves 250 Hz–4 kHz (where both speakers' direct sound is modelled),
    the mean left-over-right balance and the mean direct-over-room-sound gain: "L/R +1.2 dB ·
    direct −2.0 dB".
  3. **Field:** `dB L_b(x) = dB S_b + dB F_b(x) + R_b(x)`; each map weights and sums the bands as
     before (Z, A-weighting, the bass bands, one octave), absolute or against the space's mean.
  4. **Confidence** per cell and band: `Σ k_i / (Σ k_i + 0.5)`, times 1 (statistical), 0.8 (blend)
     or 0.6 (modal), floored at 0.15 inside the space; a map's confidence is its bands' mean weighted
     by their energy there. **The field's opacity fades with it**: where no sensor is near and the
     model is weak, the map is faint rather than confidently coloured.
  - One sensor alone: the residual is spread around it only and the level is the single-sensor
    scale of the first draft. All bands silent (energy 0): no level, no field, never `−∞`.
  *(The kernel's shape, the 0.5 in the denominators, the regime factors and the 0.15 floor are
  starting values chosen for the tests on synthetic rooms; they may be tuned without a new
  amendment as long as the tests below hold.)*

### Drawing and legend

- One field per space, 0.15 m cells, painted at most 25 times a second onto a canvas behind the
  plan, clipped to the space's rooms, which let it show through. The plan's SVG is not rebuilt
  per frame; sound entities stay out of its value stamp. Speakers are drawn as small squares.
- **Sensor markers** show the sensor's reading on the shown map and its residual against the model
  (e.g. `68 dB · +2.1`); a sensor out of the fit (stale, unavailable) is drawn greyed, without a
  reading.
- **Legend:** the map, its scale, and the fit: its RMS residual over the fresh sensors (`fit ±2.1
  dB`) and, on the Band map, the octave's regime (`modal`, `blend`, `statistical`); "estimated SPL"
  when any sensor of the space has no calibrated offset; "place the speakers on the plan" without
  speakers.

### Document and command

- **Document** (`schema: 1`, new optional keys, ADDITIVE-ONLY):
  - `floors[].speakers`: a list of `{x, y}` in metres, the floor's loudspeakers;
  - `floors[].ceiling`: metres, > 0, the floor's ceiling height (default 2.6 for the model);
  - `points[].z`: metres, > 0, a point's height above the floor (default 0.8; read only by the sound
    maps; whether it stays under the ceiling is not checked).
  A `domosenso` command older than this catalog refuses a plan that uses them, as with earlier
  optional keys.
- **Command:** `push --plan` prints `sound change <floor>` when a floor's speakers or ceiling, or the
  height of any of its points, differ from the target's (positions rounded like points). **Decision:** a point's `z` is
  reported here, not as `point change`, because only the sound maps read it.
- Speakers are set in `domosenso/floorplan.json` and pushed; placing them in the card's edit mode
  is not part of this amendment (Out of scope).

### Consumes

- audio-sensor: `sensor.*_spectrum` (31 third-octave dBFS levels), `sensor.<prefix>_spl_offset` with
  attributes `component`, `spectrum`, `calibrated` (SPEC-080 and its Amendment 1). Read only.

### Versions, compatibility

- The next floorplan version, the maintainer's call (no version is bumped with this amendment).
  COMPATIBILITY's schema row gains `speakers`, `ceiling` and `z`; the floorplan command row the push
  line `sound change`; the card's config `sound_rt60`. All additive: a plan without them reads as
  before, and the media layer without an audio sensor shows no map.
- Needs an audio-sensor that sets `spectrum` on its offset sensors (SPEC-080 Amendment 1) for a
  calibrated reading; with an older audio-sensor the maps run on the estimate. `UPGRADE.md` says so.
- README: placing the speakers, the ceiling and the sensors' heights; calibrating each board's
  offset against a reference meter with pink noise.
- Translations (en, de, pl): the map names, the octaves, the regimes, "fit ±{db} dB", "estimated
  SPL", "place the speakers on the plan", "no audio sensor in the room".

### Tests

- `lib/sound.test.mjs`: spectrum parsing; the offset found by the spectrum attribute (two boards in
  one area, two offsets); the estimate without one; room constants; treble loudest in front of the
  speakers and not at a sensor behind them; bass peaks and nulls around a zero mean; a sensor's
  height changes its modal factor; regime per band; no speakers, no field; half weight near a
  speaker; one sensor reproduces the single-sensor map; a sensor that agrees with the model leaves
  no correction; a loud sensor lifts its neighbourhood, not the far side; confidence fades with
  distance and keeps its floor; silence gives no level and no `−∞`; the window averages by time,
  not by frame count, and forgets after 10 s; a stale or unavailable sensor leaves the fit; open
  spaces as one field.
- `floorplan-card.test.mjs`: every placed sensor of an open space feeds one field; a sensor outside
  the space is not in its fit; no speakers draws the points and the hint; the Band map's ten
  octaves; the legend's fit and regime; a marker's reading and residual.
- `test_cli_floorplan.py`, `test_floorplan_schema.py`: the `sound change` line; `speakers`,
  `ceiling` and `z` accepted, a `z` or `ceiling` of 0 or a string refused.
- A real home's prototype: several boards in one open space, the maps looked at against what is
  heard there, the fit's RMS residual per band noted in that home's repository.

### Out of scope

- The real wave: phase, arrival times, source localisation; synchronised capture between boards
  (they are not synchronised; the 10 s window makes steady music comparable without a shared clock,
  and nothing in the fit assumes simultaneous readings to better than one window).
- A per-board frequency-response calibration (the offset is broadband); firmware changes.
- Room modes of an irregular room beyond its box, furniture, doors to other rooms; impulse-response
  measurements (RT60, C50/C80) per position; a field across several spaces or floors.
- A frame-by-frame picture of the music: only the level lives, the pattern is static per band.
- Placing speakers and setting heights in the card's edit mode.

### Open questions

- Speakers in edit mode (a draggable point kind), a speaker's height and aim.
- Whether the fit's starting values (kernel, regime factors) hold on more than one room *(verified
  on synthetic rooms only, once built)*.
- Whether a box fitted to an open space of several rooms is good enough below 160 Hz; the residual
  and its RMS show how much it is not *(inference)*.

## Amendment 9 (openings: doors, windows and doorways on the plan, linked to their sensors)

- Status: draft 2026-11-03, for the maintainer's approval. Source: the maintainer, 2026-11-03:
  "what happens to doors and windows? Should we include them into the floor plan? I have the
  proximity sensors, which I want to connect with some of them … Does any of them has a concept of
  doors / windows or object?".
- Lifts the non-goal "walls, doors, windows" (Devices, Out of scope) for doors, windows and
  doorways only; walls stay the rooms' edges, furniture stays out.

### Why one concept

Home Assistant has no door or window object: its registries know entity → device → area → floor,
and a door exists only as an entity's device class (`binary_sensor` `door`, `window`, `opening`,
`garage_door`; `cover` `door`, `window`, `garage`, `gate`, …; `lock`). A sensor belongs to one
area, a door joins two rooms, and no registry holds where it is. Floor-plan cards in the community
(an SVG drawn by hand with shapes bound to entity ids, or icons over an image) keep the geometry in
the drawing and the link by hand. The plan document already holds the geometry of the home, so an
opening is a piece of a room's wall in the document, linked to its entity there. The card draws it
now; later readers are the climate and security layers (a window open, the open doors at a
glance).

### Document

`floors[].openings` (`schema: 1`, new optional key, ADDITIVE-ONLY), a list of:

| key | | meaning |
|---|---|---|
| `kind` | `door`, `window`, `opening`, `fixed` | default `door`; an `opening` is a doorway without a leaf (an arch, a passage), always open; `fixed` is glass that never opens (a fixed window, a glass wall), always closed |
| `rooms` | `[a, b]` or `[a, null]` | the two rooms it joins (area ids of the floor), or a room and the outside |
| `at` | `[x, y]` | its centre in metres, on the rooms' shared wall (or the room's outer wall) |
| `width` | metres | default 0.8 for a door or a doorway, 1.0 for a window or fixed glass |
| `state` | `open`, `closed` | when nothing is linked or the entity is unavailable; default `open` between two rooms, `closed` to the outside |
| `entity` | `binary_sensor.*` or `cover.*` | optional; the opening's live state |
| `sliding` | `true` | a door only: it slides along the wall instead of swinging |
| `hinge` | `left`, `right` | a door only: its hinge, seen from the side it opens into, facing it (DIN 107); a sliding door slides towards it; default `left` |
| `opens` | an area id of `rooms`, or `outside` | a door only: the side it opens into; default its first room |

- **Live state:** a `binary_sensor` `on` is open, `off` closed; a `cover` `open`, `opening` or a
  position above 0 is open, `closed` or `closing` closed; anything else (`unavailable`, `unknown`,
  no such entity) falls back to `state`, and the opening is drawn as unknown.
- **Validation** (`push`, `preview`): `rooms` are rooms of the floor, two different ones or one and
  `null`; an `opening` has no `state: closed` and no `entity`; `fixed` has no `state` or `entity`;
  only a door has `sliding`, `hinge` and `opens`, and `opens` is one of its rooms (or `outside`
  when it has one); an entity's domain is `binary_sensor` or `cover`; one entity on one opening at
  most. Whether the entity exists and has a fitting device class is the card's to show, not the
  command's to refuse (it reads no registry).
- **Command:** `push --plan` prints `openings change <floor>` when a floor's openings differ from
  the target's (order left out, positions rounded like points).

### Card

- **Drawing** (`lib/openings.js`, pure; drawn over the walls in view and edit mode): a gap in the
  wall the opening's width wide, with a jamb at both ends; an open door's leaf from its hinge into
  the side it opens into with a dashed quarter arc of its swing, a closed door's leaf in the gap,
  lighter than the wall; a sliding door's leaf beside its dotted track (closed: across the gap;
  open: past its hinge end, over the wall); a window's two panes and its sash along the wall; fixed
  glass two fainter panes; a doorway the gap alone. A linked one that is open is drawn in
  `security`'s colour, otherwise in the walls' colour; a linked one whose sensor does not answer is
  dashed. Its tooltip: the kind, the sensor's name, the state. A linked sensor's point is drawn on
  its opening (matched by the entity, or the entity's device), and in edit mode it is not dragged
  off it; the document's point keeps its position.
- **Edit mode:** a **Doors & windows** tool: a tap on a wall (within 12 px) adds a door there (on
  the grid along the wall; the rooms are the wall's room and a room sharing the wall within
  0.05 m, else the outside); a tap on an opening selects it, a drag slides it along the walls (its
  rooms follow the wall it lands on). The panel sets the **Kind**, the width (metres), the state
  without a sensor and the **Sensor**; a door's **Type** (hinged or sliding) and two buttons,
  **⇄ Left/right** (its hinge, or where it slides) and **⇅ Other side** (the side it opens into);
  **Whole wall** stretches it across the free wall it stands on. While an opening is selected or
  dragged, two dashed lines along its wall measure the free wall from each of its ends to the
  nearest corner or junction (a corner of any room on that wall), in metres. The **Sensor** list:
  the `binary_sensor` door, window, opening and garage-door entities and the door, window, garage
  and gate covers, those of its rooms' areas first; a sensor already on another opening moves to
  this one. A doorway's and fixed glass's panels have the kind and the width only. **Remove**
  deletes it.

### Versions, compatibility

- The next floorplan version, the maintainer's call (no version is bumped with this amendment).
  COMPATIBILITY's schema row gains `openings`; the push line `openings change`.

### Tests

- `test_cli_floorplan.py`: `openings change`; refused rooms, a closed doorway, a doorway with an
  entity, a foreign entity domain, an entity twice, an unknown key, fixed glass with a state, a
  window with a hinge, a door opening into a side it does not have. `lib/openings.test.mjs`: the
  defaults, live state of each entity kind and the fallback, where an opening sits on its wall, its
  hinge and side, the free wall either side, add, slide, set, remove. `floorplan-card.test.mjs`:
  the drawing of each kind and state, a linked point drawn on its opening, the tool's add, panel,
  slide, hinge, side, sliding, whole wall and remove.

### Out of scope

- Window heights and sills; locks as openings (a `lock` stays a point); tilt (a window ajar counts
  as open).
- Proximity or distance sensors as door sensors: such a sensor becomes one through a threshold
  template in Home Assistant (a `binary_sensor` with device class `door`), linked like any other.

### Open questions

- Whether `kind: opening` replaces open spaces (Amendment 7) for rooms joined by a full-width
  passage, or both stay.

## Amendment 10 (a host fixes the sound map: `sound_map`, `sound_octave`, `sound_live`)

- Status: draft 2026-12-12, for the maintainer's approval. Source: the maintainer, 2026-12-12,
  asking for the media screen's own room as a sound map view, its map chosen in Home Assistant
  (SPEC-067 Amendment 2). Today the sound map, the Band map's octave and Live are each browser's
  own choice (`localStorage`); a host that shows the card on a screen nobody touches needs to set
  them from its own settings.
- **Card config** (all optional, ADDITIVE-ONLY):

  | key | value | effect |
  |---|---|---|
  | `sound_map` | `spl`, `loudness`, `effect`, `bass`, `band`, `tone` | the media layer's map is this one; the bar offers no map buttons, no octave chooser and no Live chip, only the legend; nothing is read from or written to `localStorage` for it |
  | `sound_octave` | one of the ten octaves in Hz (`31.5` … `16000`) | the Band map's octave; else the stored one, else 125 Hz |
  | `sound_live` | `true` / `false` | the 1 s window instead of 10 s; else the stored choice |

  An unknown `sound_map` or `sound_octave` is ignored (the card falls back to the stored choice and
  the buttons), never an error: a host's helper may carry an option a newer catalog added.
  A new config (`setConfig` again with another value) takes effect at once without rebuilding the
  plan: a host changes them while the card is shown.
- **For a host:** the card class carries `static soundKeys = ["sound_map", "sound_octave", "sound_live"]`
  (a host probes it before relying on the keys).
- With `area` set the field covers that area's room alone (its open space's other rooms are not in
  the field and their sensors leave it, as with any point outside the shown rooms), and the octave
  bars and legend stay as on the full plan.
- **Tests** (`floorplan-card.test.mjs`): `sound_map` shows that map and no map buttons; an unknown
  value falls back; `sound_octave` sets the Band map's octave; `sound_live` sets the window; a
  second `setConfig` changes the map without a new plan; `localStorage` is not written.
- **Versions:** the next floorplan version, the maintainer's call. COMPATIBILITY's card config row
  gains the three keys. README: the keys, for a host such as the media screen.

## Amendment 11 (the Live sound map: the room, the speakers and the sensors, each in its own form)

- Status: draft 2026-12-12, for the maintainer's approval. Source: the maintainer, 2026-12-12, after
  three prototypes of the media screen's Sound map view: the zone maps are clear but "static-lazy"; a
  loud, busy part of a track should show more motion, a calm one less, attractive "but not wrong".
  Picked on the prototype: the room model's bass as dots coloured by note, every 12 cm; the speakers'
  directivity as lobes; each sensor as a ring of its own level; no flashing.
- **An exception to the zones ruling (Amendment 8), for this map alone, the maintainer's call
  (2026-12-12): "from the model, as the prototype".** The other six maps keep the zones. The Live map
  says what it is: the sensors set the levels, the model sets where the bass piles up.
- **Approaches weighed:** (A, chosen) three forms by origin over one colour scheme; (B) the zones
  with faster ballistics: honest but still five patches, no "where the bass is"; (C) travelling
  waves from the speakers: the sound crosses the room in 15 ms, the boards report every 85 ms,
  so a drawn wave would be invented; (D) one heat map of the model (the earlier SPL/Tone maps):
  rejected by the maintainer, a palette that is not the screen's.

### The map

- `live` in `SOUND` (after `tone`, legend "Live", pl "Na żywo", de "Live"); on the Audio and media
  layer as the other maps, and in `sound_map` (Amendment 10). It needs speakers on the floor; a
  space without them draws nothing but the sensors' rings.
- **Three layers, one clock.** Each sensor's newest frame (the board's `fast` rate while watched),
  not the 1 s/10 s window; per band the room's level `S_b` is `fitBands` over those frames (the
  outlier rule as on the fit). What the map shows eases towards it in dB (below), painted at most
  25 times a second, as the other maps.
  - **The room: bass dots.** A hexagonal lattice every **0.12 m** inside the space (rows 0.104 m
    apart, every other row offset by half a step), clipped to its walls. At each dot the bass
    energy `e = Σ_{b ≤ 315 Hz} S_b · F_b(dot)`, `F_b` the model's pattern (`soundGrid`'s, at the
    dots: `soundDots`, computed once per space, kept for the page as the zone grids). Radius
    `r = r_max · s^1.2`, `s = clamp(2^((10·log10 e − 94)/10), 0, 1)` (Stevens: area follows
    loudness in sones; 94 dB the full dot), `r_max` half the step (the loudest dots touch);
    below 0.35 px not drawn. Colour by **note**: the energy centroid of the dot's bands, from
    31.5 Hz to 100 Hz and up, between the scheme's `low` and `high` colours, blended in OKLCH
    (hue the short way round) in 33 steps. One opacity (0.92).
  - **The speakers: lobes.** Per speaker its power pattern over angle in the bands from 400 Hz
    (`beaming`: none in the bass, most of a cardioid in the treble), weighted by `S_b`, as a closed
    curve around the speaker; reach in each direction `3 m · clamp(2^((L − 86)/10), 0, 1)`, `L` the room's
    level in those bands (dB SPL) weighted by the speaker's radiation that way. Each speaker faces
    away from the wall it stands at (the nearest wall's inward normal). Filled with `fill` at the scheme's
    fill opacity, stroked with `high`, clipped to the space. The speaker's square in `high`.
  - **The sensors: rings.** At each sensor a ring whose radius is its own level (all bands, dB SPL)
    on the same 2^((L − 94)/10) rule, `ink`; attack 40 ms, release 20 dB/s. A **hit**: the board's
    rise above 400 Hz (dB summed over the bands, frame to frame) above 1.7 times its running mean
    plus 8 dB, the board louder than 45 dB, at most one per 250 ms, adds a still ring (0.7 s, fading, not moving outwards), only while the
    **activity** is above 0.05.
- **The scale follows the room, partly (the maintainer, 2026-12-12, on the screen: at 66 dB the dots
  were specks).** The full levels above (94 dB dots, 86 dB lobes, 92 dB rings) are moved 60 % of the
  way towards the room's own level of that layer, followed over 8 s both ways and never under 50 dB.
  A living room at 66 dB then shows dots of about 0.4 of the step, a drop at 88 dB of 0.8; a sudden
  loud passage fills them at once while the scale catches up. Followed all the way, a calm verse and a
  loud chorus ended the same size. **Second look from the sofa (2026-12-12):** the bass did not show on the dots
  and the speakers faced each other. The dots now follow 70 % less 3 dB (about 0.55 of their largest
  at 61 dB, a +6 dB kick near full), rise in 0.25 s and fall in 1 s, and the largest dot is 0.8 of the
  step (neighbours merge into a patch: 12 cm is 8 px on the bar); a stereo pair faces the listener,
  square to the line between the speakers. **Third look (2026-12-12):** at 72 dB the dots were full everywhere and one
  colour. The dots now follow the room all the way (full 8 dB over its bass: the mean dot about half its
  largest at any volume). Measured, the room's dots hold bass centroids between bands 5 and 10, so the
  fixed note scale put nearly all at its top: the scale now stretches 65 % over the notes the dots hold
  now (10th to 90th percentile, eased over 1.5 s) and keeps 35 % of a fixed 40–125 Hz scale. The notes
  span at least 140° of hue at an OKLCH chroma of at least 0.11; the speakers take the hue opposite the
  notes' middle, so a lobe never reads as bass. **Fourth look (2026-12-12), the maintainer's pick from three side by side:**
  the dots are grey by default (`sound_colors.notes: grey`): the note shows as lightness alone (darker
  low, lighter high; reversed on a light field), and colour is left to the speakers, which take the
  cover's tint. `fixed` (violet to yellow, whatever the cover) and `cover` (the cover's two colours)
  stay as options: next to each other dots of different hues read as noise from the sofa. **Fifth look (2026-12-12):** dark patches in the middle, and the speakers
  still blended with the dots. Measured, the model's bass at two of five sensors stood 2–4 dB off the
  boards, steadily: each sensor's error (measured less modelled bass, followed over 10 s, at most
  ±8 dB) is spread over the room by inverse distance (0.6 m softening) and scales every dot's energy,
  so at a sensor the map says what its board says and the model only shapes the room between them.
  The speakers' reach no longer veils the dots: it recolours the dots under it in the speakers'
  colour (OKLCH chroma 0.17) and has a solid edge. **Sixth look (2026-12-12):** the middle's dark bands did not look natural.
  The model's box has hard walls and one tone per mode, so its nodes are straight lines up to 10 dB
  deep; a room's furniture, open walls, damping and the many tones of a third-octave fill and blur
  them. The bass pattern is smoothed over the lattice (a Gaussian of 0.25 m) and compressed below each
  band's mean by a soft knee to at most 6 dB (x dB under becomes 6·(1 − e^(−x/6))), which puts its
  10th to 90th percentile at about 7–8 dB, the spread the boards measure; the sensors' modelled bass is
  read from the softened dots around them, so the boards' fit and the dots agree. **Seventh look (2026-12-12):** grey dots are lit by their loudness, not the
  note: a dot's lightness follows its radius (darkest at nothing, lightest at the largest dot), so a
  node is small and dim and a loud spot large and bright, one reading twice; `fixed` and `cover` keep
  colour by note. **Eighth look (2026-12-12):** the kiosk's frame rate fell from 53 to 25 with
  every dot visible (its software raster, not the script: 4 ms of script a frame), and the half-circles
  were hard to see. The dots are filled as one path per colour, the Live map paints at most 30 times a
  second, and each speaker's reach has a faint wash (alpha 0.14) and a two-tone edge: a 7 px rim in the
  text colour under a 3.5 px line in the speakers' colour. **Ninth look (2026-12-12):** a near-grey cover (#c2bcbd) gave red speakers
  because the tint's chroma was raised to 0.17. The speakers now take the tint as it is (its hue and
  chroma, lightness moved to read on the field); a tint under 0.04 chroma gives white speakers on a dark
  field, black on a light one, and the grey dots stay off both ends (OKLCH lightness 0.32–0.78 on dark,
  0.8–0.38 on light). The media screen's live bars fall at 30 dB/s (was 12). The notes keep 0.3 of OKLCH lightness from the field (darker on a
  light screen).
- **Motion follows the music, never the beat (WCAG 2.3.1).** Displayed energies ease in dB:
  dots up 0.35 s / down 1.2 s, lobes 0.12 s / 0.5 s, rings 40 ms / 20 dB/s; the dots' opacity
  never changes. **Activity** `a = clamp((p − 0.4)/1.2) · (0.25 + 0.75 · clamp((L₃ − 62)/26))`,
  `p` the sone-weighted mean |Δ band dB| per frame over 3 s, `L₃` the 3 s level: a quiet intro
  ≈ 0, a verse ≈ 0.5, a drop ≈ 0.9; it gates the hit rings. Measured on the prototype's 80 s
  programme: no more than 0.05 opposing swings of ≥ 10 % luminance a second in any section
  (the drop was 2 a second before the easing). With `prefers-reduced-motion`: every layer eases
  over 3 s both ways and no hit rings.
- **Colours: a scheme, not a ramp.** `ink`, `ink2`, `ink3`, `low`, `high`, `fill`, `fill_alpha`,
  `field`, from the host (config below) or, without one, from the theme: `primary-text-color`,
  `secondary-text-color`, `divider-color`, `primary-color` (both `low` and `high`, lightness apart
  by 0.25 in OKLCH), `card-background-color`.
- **Legend:** "Live", the fit's calibration note as on the other maps; no scale (the dots are not
  read as numbers; the markers keep their reading and octave bars).

### Card config (ADDITIVE-ONLY)

| key | value | effect |
|---|---|---|
| `sound_colors` | `{ink, ink2, ink3, low, high, fill, fill_alpha, field}` (hex; `fill_alpha` 0–1) | the Live map's scheme; missing keys from the theme |

`soundKeys` gains `sound_colors`; a new value applies at once, as the other keys.

### Library (pure, tested)

`lib/sound.js`: `soundDots(polys, speakers, sensors, opts, step = 0.12)` (the lattice, `F_b` for the
bass bands at each dot, every band at each sensor for `fitBands`, each speaker's facing) and
`radiation(b, cos)`. `lib/live.js`: `ease(cur, target, dt, up, down)` (in dB), `dotRadius`,
`noteCentroid`, `noteScale(low, high)` (33 OKLCH steps), `themeScheme`, `liveScheme`, `lobe(S)`,
`ActivityMeter`, `HitMeter`.

### Tests

- `sound.test.mjs`: the lattice's spacing and offset, nothing outside the walls; `F_b`'s mean
  over the dots is 1; a louder `S_b` gives larger dots, a lower centroid the `low` colour; the
  OKLCH scale's ends are the given colours; `ease` reaches 63 % of a step in `up` seconds; the
  lobe is round in the bass and forward in the treble; `activity` ≈ 0 on a steady tone, high on
  a programme with large changes; **a flash test**: the prototype's programme through the
  ballistics gives ≤ 3 flashes a second in every section (the WCAG limit; the target is far under).
- `floorplan-card.test.mjs`: `sound_map: live` draws the three layers' canvas and no zone image;
  `sound_colors` changes the colours without a new plan; without speakers only the rings.
- A real home's prototype: the media screen's Sound map view on Live, from 2–3 m, a quiet and a
  loud track.

### Out of scope

- Phase, arrival times and intensity: they need the boards' clocks in step (audio-sensor, a
  separate spec). The Live map then may add the speakers' measured direct sound.
- The Live map in the floor plan's own 24 h history.
