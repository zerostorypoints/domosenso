# Ramka NG far plan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ambient's Plan screen draws Ramka's own simplified floor plan, readable from 3–4 m, instead of hosting `floorplan-card`.

**Architecture:** Pure geometry and room-state functions in a new `widgets/plan-far.js` (no DOM); `pages/ambient-plan.js` loads the plan document, computes each room's state from Home Assistant's registries and draws one SVG; "Needs doing" and Outside stay.

**Tech Stack:** plain ES modules, SVG, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-10-ramka-ng-far-plan-design.md`

## Global Constraints

- Colours only through tokens (`var(--…)`, `color-mix`); no hex, no `rgb(`, no `font-size: Npx` in `cards/ng` outside `design/` (`no-raw-style.test.mjs`).
- Status on the plan is colour only, never a status word.
- Touch only `pages/ambient-plan.js`, `pages/ambient-plants-plan.test.mjs`, new `widgets/plan-far.js` + its test, translations keys under `ng.ambient.plan` if needed. No version bump. No home names in the catalog.

## Review Focus

- A plan document with no floors / no rooms / rooms without an area → the place says the plan is missing, no exception.
- An area with no temperature sensor → room drawn, name only, no value.
- `hass.entities`/`hass.devices`/`hass.areas` absent (harness, old HA) → rooms named by `area_id` made readable, no states, no crash.
- The plan document not yet loaded (WS pending or refused) → empty map tile, then draws when it arrives; a refusal shows the missing text.
- A very small room → colour only, no label overflowing into neighbours.

---

### Task 1: Geometry (`widgets/plan-far.js`)

**Files:** Create `components/ramka/cards/ng/widgets/plan-far.js`, `components/ramka/cards/ng/widgets/plan-far.test.mjs`

**Interfaces — Produces:**
- `dominantAngle(rooms: {polygon:[x,y][]}[]) -> radians` — length-weighted mode of edge angles folded into (−45°, 45°], 1° bins smoothed over ±1°.
- `straighten(rooms, angle) -> rooms` (each polygon rotated by −angle).
- `fit(rooms, w, h, pad) -> { rooms: {area_id, points:[x,y][], label:{x,y}, area:number}[], scale }` — uniform scale, centred.
- `labelPoint(polygon) -> [x,y]` — centroid when inside, else the interior point of the widest horizontal chord through the centroid's y.

- [ ] Tests: a square tilted 8° → `dominantAngle` ≈ 8° (±0.5°); `straighten` makes its edges axis-aligned; `fit` of a 10×5 m plan into 1000×400 with pad 20 → scale 72, centred; `labelPoint` of an L shape lies inside it.
- [ ] Run `node --test components/ramka/cards/ng/widgets/plan-far.test.mjs` → FAIL, implement, → PASS. Commit.

### Task 2: Room state (`widgets/plan-far.js`)

**Interfaces — Produces:** `roomStates(ctx, areaIds: string[]) -> Map<area_id, { name, temp: number|null, light: bool, co2: "raised"|"high"|null, open: bool, plant: bool, music: bool }>` and `entitiesOf(ctx, areaIds) -> string[]`.

Area of an entity: `hass.entities[id].area_id ?? hass.devices[device_id].area_id`. Name: `hass.areas[a].name`, else the id with `_` as spaces, capitalised. Temperature: `hass.areas[a].temperature_entity_id`, else the first `sensor.*` with `device_class: temperature` in the area (registry `entity_category` empty). Light: any `light.*` on. CO₂: max `sensor.*` `device_class: carbon_dioxide` → `co2Level(v, limitsOf(ctx, config.air_limits))`, good → null. Open: `binary_sensor.*` with device_class `window | opening | garage_door` on. Plant: a Ramka plant row (`plantRowsOf`) with `state: "need"` whose entity is in the area, or `plant.*` in state `problem`. Music: `media_player.*` `playing`.

- [ ] Tests with a demo hass carrying `entities`, `devices`, `areas`: each flag on and off; device-area fallback; `temperature_entity_id` wins over another sensor; no registries → names from ids, all flags false. Fail → implement → pass. Commit.

### Task 3: The page (`pages/ambient-plan.js`)

**Interfaces — Consumes:** Tasks 1–2. **Produces:** `planDocOf(config) -> doc|null` (inline `config.floorplan.config.plan`), `loadPlan(hass) -> Promise<doc|null>` (`lovelace/config`, `url_path: "floorplan"`, first `custom:floorplan-card` card's `plan`), `AMBIENT_PLAN` unchanged in shape (`available`, `title`, `mount`). `planCardConfig`/`LAYERS`/`planWaitMs` go.

Drawing (SVG in the map tile, re-drawn on resize and on update): room fill `var(--chip)`; light → `color-mix(in oklab, var(--tungsten) 22%, transparent)` over it plus a 2-unit `--tungsten` inner line; CO₂ high → `--alert` at 30 %, raised → `--raised` at 22 %; gap stroke `var(--card-bg)` 7 units. Name in `--muted`, value in `tint(temp)` (CO₂ high/raised: that colour), sizes from room box: value = clamp(28, 0.28·min(w,h), 64), name = 0.45·value; a room whose box is below 120×90 shows neither. Open: an `--out` bar (rounded, 12 thick) on each `kind: window` opening of the room (`openings[].rooms` includes it), else along the room's longest edge. Plant drop and note icons in `--tungsten` / `--text`, 34 units, below the value (or at the label point in a small room). First floor only.

- [ ] Replace the floorplan-card tests in `ambient-plants-plan.test.mjs` with: `planDocOf` reads the inline plan; a mounted screen with the demo plan draws one `polygon` per room, names and values for big rooms, a `.apl-open` bar for an open window, `.apl-light` on a lit room; no plan → the missing text; `entities` includes the registry entities read. Fail → implement → pass.
- [ ] `node --test components/ramka/cards/` all pass. Commit.

### Task 4: Look and deploy prep

- [ ] Harness screenshots 1180×820 (`?ui=ambient&screen=plan`) with the demo plan; also with the home's plan locally (scratch, not committed). Send to the owner.
- [ ] Render into the home worktree from the branch's latest commit, commit, `snapshot production`, `deploy production --plan`; show the plan; stop for the owner's typed go-ahead.
