# Ramka NG: Ambient Plan read from across the room

Date: 2026-12-10. Status: proposed (short design).

## Why

Ambient's Plan screen hosts the floorplan component's own `floorplan-card`. That card is built for
editing up close: 13 px italic labels on a near-white floor, readings on small sensor dots, almost no
borders between rooms, a wall-weight legend, nothing coloured by state, and a traced plan left
tilted. From 3–4 m away almost nothing on it can be read.

## Goals

- From across the room: big room shapes, one strong reading per room, and at a glance: a light on,
  an open window, a stuffy room, a plant that needs water, music playing.
- Status is colour only, never a status word on the plan (NG rule). The "Needs doing" list beside it
  keeps its action sentences ("Air the Office").
- NG design system: tokens only, the Climate tile language (name in --muted, a large light value).

Non-goals: editing, zoom, layers, tooltips, sensor dots, maps. Controls' Plan view keeps the
floorplan card for all of that.

## Approaches

- A. A far mode for `floorplan-card` (bigger text). Smallest step, but rooms still carry no state
  and the work lies in the floorplan component.
- **B. Ramka draws its own simplified plan, "Needs doing" and Outside beside it (chosen by the
  owner).**
- C. As B, full width, no list. Bigger numbers, but nothing says what to do.

## Design (B)

- **Source:** the plan document of the floorplan component, `config.floorplan.config.plan` when given
  (harness), otherwise read once from the `floorplan` dashboard (`lovelace/config`, url path
  `floorplan`), as the card reads it. The first floor of the plan. No plan: the place says so, as today.
- **Geometry:** rooms as polygons, straightened by the plan's dominant wall angle, fitted into the
  tile with a margin; rooms separated by a gap in --bg. Pure functions in `widgets/plan-far.js`
  (straighten, fit, label point inside the polygon), tested.
- **Room ↔ entities:** by the room's `area_id`, through Home Assistant's registries (`hass.entities`,
  a device's area through `hass.devices`); the area's name from `hass.areas`. Ramka's own room ids
  need not match the plan's areas.
- **Per room, one reading:** the area's temperature sensor (`temperature_entity_id`), else the first
  temperature sensor in the area; value in the Climate tint (`climate-tint.js`). A room too small
  for a label shows only its colour.
- **State, colour only:**
  - light on in the area: room filled with a soft --tungsten;
  - CO₂ in the area past the high limit: room filled --alert, the value --alert (raised: --raised);
  - window or opening open in the area: a --out bar on that room's windows in the plan (its edge if
    the plan has none);
  - a plant in the area that needs something (Ramka's plant rows, else `plant.*` in problem): a drop
    in --tungsten;
  - a media player in the area playing: a note in --text.
- **Beside:** "Needs doing" and the Outside card, unchanged.
- Tap opens Controls (unchanged). The page's `entities` lists everything the plan reads.

## Left to the builder

Sizes of the label and value (scaled from the room's area), the icon set (from `shell/icons.js` or
the page's own SVGs). A balcony is a room like any other: its own sensor, in the same tint.

## Amendment 1 (2026-12-10, after the owner saw it live)

- **Needs doing:** the air first, then open windows, then plants; one plant is named, several make one
  line ("Look after 3 plants").
- **The tile language of Climate and Air** (the owner: the plan did not share their vibe): no card
  around the plan; each room is a tile in its own shape (walls moved in by half of `--gap`, corners
  rounded by `--r-grid`, the card's tone and hairline) with a corner glow that is its state (the
  temperature's tint; tungsten for a light on; amber/coral for CO₂, whose value takes that colour as
  on Air). The name top-left in `--text`, the value under it (weight 250, a small raised °), sizes from
  the far scale's tokens, placed in the largest upright box inside the room. A low room puts name and
  value on one line, a narrow one shows the value alone; marks (drop, note, and a bulb when CO₂ hides
  the light's glow) sit bottom right.

## Amendment 2 (2026-12-10)

The owner found the rounded tiles cartoonish and chose a line plan: no tiles, no fills, no rounded
corners; each room's walls as a thin line in `--muted`, straight and square. The glow, the type, the
layouts (stacked, one line, value alone) and the marks of Amendment 1 stay.

## Amendment 3 (2026-12-10)

The owner: the plan "is not really the one used on floor plan. Windows are missing, some rooms do
not have doors ... adapt the floor plan to the vibe of Ramka NG, but do not fundamentally change it".
So the screen draws the floorplan card's own plan, unchanged in its geometry: not straightened; every
room; its doors (hinged with their swing, sliding with their track), windows (panes and sash),
doorways and fixed glass, as the card draws them; the walls inside an open space dashed. Only the
style is Ramka NG's: walls in --muted, a door or window open by its sensor in --out, the glows, type
and marks of Amendments 1 and 2. A window without a sensor of its own, in a room none of whose
windows has one, shows open by its area's window sensor. The openings' geometry is a copy of the
floorplan card's (`widgets/plan-openings.js`): Ramka cannot import another component's files.
