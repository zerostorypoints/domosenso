# floorplan: upgrade notes

Newest first. Each entry says what changed and what a home that already runs the floor plan has to do.

## Unreleased: the listening seat and the placement check (SPEC-094)

- **Plan, additive:** a floor may carry `listening_seats: [{"x": 2.5, "y": 2.8}]`, one per room at
  most (the room is the one it stands in). Edit mode's **Listening seat** tool (shown with the Audio
  and media layer on and an audio sensor on the floor) puts, moves and removes it; the Audio and
  media layer draws it as a small seat mark.
- **Placement check, additive:** `lib/placement.js` gives each audio sensor's distance to the nearest
  wall, corner, speaker and seat, its role (speakers / seat / room) and notes; in edit mode a board's
  tooltip and point panel say it in one line. `cards/lib/placement-cli.mjs <plan.json>` prints it for
  a skill (README "Placing audio sensors").
- **What a home does:** nothing. To use it, mark the listening seat and look at the boards' lines.
  A `domosenso` command whose `schemas/floorplan.schema.json` lacks `listening_seats` refuses a plan
  file that has them (`floorplan push`).

## Unreleased: the model's room curve for a host (SPEC-090)

- **Card API, additive:** `modelTransfer(refMac, boardMac, notesHz)` returns, per note, the room-modes
  model's |p_board / p_ref| in dB between two placed audio boards (null while unknown: no plan, a board
  not placed, or the space still solving; the first call starts the solve). `boardPositions()` returns
  the placed audio boards by MAC. Nothing is drawn; the painted maps are unchanged.
- **What a home does:** nothing; the media screen's Room curve view asks its Sound map's card.

## Unreleased: the beat pulse on relief (SPEC-085)

- **Card config, additive:** `sound_modes_beat` (default false) and `display_lag_ms` (default 0).
  With the live feed and live-sound's analysis, relief's lead level brightens a little (at most 8 %)
  on each predicted beat; never more than 3 flashes a second, none under reduced motion. The
  measured wave is unchanged. Both keys are host keys (`soundKeys`): a change does not reload the plan.
- **What a home does:** nothing; the media screen sets it on its own Sound map view.

## Unreleased: the Live map on the live feed (SPEC-084)

- **Card config, additive:** `live_feed` (the live-sound relay's address, for example
  `http://screen.local:8124`). The Live map then reads each audio board's newest frame from the relay
  instead of waiting for Home Assistant; a board the feed lacks, a stale frame or a feed that is down
  or cannot be loaded falls back to Home Assistant, board by board. A failed load of the relay's
  client is tried again (0.5 s doubling to 8 s) while the card is on the page. A host that already
  holds a feed sets the property `live_source` instead (the media screen does).
- **The rise:** where a room's newest frames came from the feed, its dots and lobes rise near at once
  (0.03 s). Readings from Home Assistant rise as before (dots 0.25 s, lobes 0.12 s), so a floor plan
  without `live_feed` looks as it did. The fall is unchanged.
- **What a home does:** nothing without live-sound. With it, set `live_feed` on a standalone floor
  plan card, or `live_feed` on the media screen, which hands its feed to its plan.

## 0.8.0 (2026-12-12): sound maps on the Audio and media layer

- **Sound maps** (SPEC-028 Amendments 8–10): with Audio and media shown alone and audio sensors
  (audio-sensor) placed, the bar offers Sound level, Loudness, Room effect, Bass, Band (one octave,
  chosen beside it) and Tone, live over the sensors' room or open space, with a Live (1 s) window.
  The map is drawn as zones: each spot takes its nearest fresh sensor's value, edges blended, far
  corners faded; the relative maps compare with the room's median sensor. Each sensor shows its
  reading and octave bars. A board switched off in audio-sensor's `…_sound_map_left_out` is greyed
  and its zone goes to its neighbours. A board's per-band calibration, when its offset sensor
  carries one, is applied band by band.
- **Card config, additive:** `sound_map`, `sound_octave` and `sound_live` let a host card (the
  media screen's Sound map view) set the map; the map buttons then hide.
- **What a home does:** place the audio sensors on the plan; optionally add the speakers, the
  ceiling height and a board's height (`"z": 1.2`) to `domosenso/floorplan.json`, then
  `floorplan push`. A `domosenso` command older than this catalog refuses a plan with these keys.
  Calibrate the boards (audio-sensor README) for real SPL; uncalibrated boards run on the 95 dB
  estimate.

## 0.7.0 (SPEC-062): Household reception

- The BLE layer can show the configured household together with softer colour fills and ranges of
  60 minutes and 24 hours. Select a room to see the underlying counts and proportions.
- **What a home does:** update and reload Floorplan. Add BLE Reception 0.2.0 or later and forward
  its optional `household` attribute if the wall tablet runs a separate Home Assistant. The
  saved plan needs no migration. Older BLE reports still show their receiver diagnostics.

## 0.6.0: BLE reception (SPEC-060)

- The optional BLE reception map uses the existing room geometry in both the Home Assistant
  Floorplan card and the plan opened from the Ramka controls.
- With the [BLE reception recorder](../ble-reception/README.md), the map shows observed minutes,
  received reports and collection coverage. Static reports with counts continue to work.
- “Most receptions” highlights the room with the most reported samples in the latest completed
  minute. On a tie it shows all receiving rooms and marks the joint leaders (SPEC-061).
- **What a home does:** update Floorplan and reload its resource. Configure the optional recorder
  to enable the rolling map. The floor plan document needs no migration.

## 0.5.1 (2026-11-27): one marker per pot

- Floorplan resolves a plant's reading templates to the physical probe. A saved
  automatic probe marker is hidden when the plant is already on the floor.
  Placing a plant in the editor keeps its photo and readings together.
- **What a home does:** update and reload the dashboard. The existing plan,
  registry and history require no migration.

## 0.5.0 (2026-11-15): network traffic on the plan (SPEC-047)

Written after the tag: the `floorplan/0.5.0` tag holds this work, but its `UPGRADE.md` had no entry
for it.

- With a supported router integration (`tplink_deco`; the rules are data in
  `cards/lib/wifi-rules.json`), the **radio** layer offers two more maps beside the Wi-Fi ones:
  **Traffic heat** (down plus up around each client on the plan, or over its access point's rooms)
  and **Traffic links** (a line from each access point to its clients, by link and rate, with an
  **Idle** switch and a tap panel per client).
- A client is matched to a plan point by the point's **Network client** link (new optional
  `points[].mac` in the plan document, set in edit mode) or by a device in the registry with the
  client's MAC. A same-device suggestion is offered in edit mode, never applied by itself.
- `push --plan` prints `point change <floor> <key>` when a point's `mac` changed; `push`, `preview`
  and `survey` refuse `point <key>: mac malformed` and `mac linked twice: <mac>`.
- The router reports no signal strength per client: the maps show how much, not how good. Rates
  refresh about every 30 seconds; a map older than three times that says it is not live.
- **What a home does:** nothing. A home without a supported router sees no new maps, and a plan
  without `mac` behaves as before. `traffic: false` on the card turns both maps and the Network
  client field off. Phones with a private address per network match no registry device: link
  them by hand.

## 0.5.0 (2026-11-15): Wi-Fi coverage (SPEC-044)

- The **radio** layer shown alone carries the Wi-Fi map bar (a map per band some access point
  serves, Serving, Confidence), or the hint "No Wi-Fi access point on the plan: mark a point as an
  access point in edit mode" until one is marked. `wifi: false` on the card turns the maps off.
- Walls without a material of their own count as thin concrete inside and thick reinforced
  concrete outside. Edit mode's **Walls** tool sets a wall's material and the defaults for all
  interior or exterior walls.
- Readings from the devices' Wi-Fi signal sensors, and from `domosenso floorplan survey` (a walk
  with a laptop), calibrate the maps.
- **Thick walls** (Amendment 3): two rooms' edges parallel within 10°, overlapping and at most 0.6 m
  apart (a plan traced with wall thickness) are now one interior wall, not two exterior ones; so is
  the short piece where such walls meet in a T, and a room standing in the gap (a duct) splits the
  pair only where it stands. This
  changes the predictions of such a plan: rooms behind a traced wall get markedly stronger signal
  (a closet behind a hallway that read about −90 dBm can read −50 to −75). Readings taken before
  still calibrate; look at the maps again.
- **Every home with Wi-Fi on** (the card's default, with or without access points on the plan) now
  draws the walls as lines by weight (light, solid, heavy, with their key in the bar) instead of room
  outlines, on the plain plan and on every map, a room card (`area`) included. Unset walls read as
  thin concrete (solid) inside and thick concrete (heavy) outside. `wifi: false` on the card keeps
  the outlines as before.
- A wall can be **Half height** (`walls[].height: "half"`); the band maps have **Ranges**; new wall
  material `railing`.
- **What a home does:** nothing has to be done; the walls look different (above), set
  `wifi: false` to keep the outlines. To use the maps, mark the access points in edit mode. In a brick, drywall or timber home, set the
  walls' material, or "material unknown", in the Walls tool. Mark balconies and terraces under
  **Outdoors** in the Walls tool. Optionally walk the home with `domosenso floorplan survey`. A
  `domosenso` command older than this catalog refuses a plan with the Wi-Fi keys.

## 0.5.0 (2026-11-15): the home's rooms name and colour the plan

- `floorplan-card` takes `rooms`, the home inputs' rooms (`[{id, name, area, climate?}]`):
  - a room's name, one string or one per language (HA's language, else `en`), replaces its HA
    area's name on the plan;
  - the room's selected temperature or humidity sensor colours it on the climate map, ahead of the
    one its HA area names (Settings → Areas).

  The area id stays the key and the geometry stays the plan's.
- `domosenso floorplan push` writes `rooms` from the home's `home_inputs`, and Pocket passes them on
  its pages.
- What a home does: nothing, or `floorplan push` again to give the standalone floor plan the
  home's names.

## 0.5.0 (2026-11-15): options for a host page (a phone)

- `floorplan-card` takes `area` (that area's room alone, fitted, read-only), `zoom: false` (a fixed
  plan the page scrolls past) and `chips: false` (the layer chips shown by the host through
  `layerChips` and `pressLayer`), fires `room-tap` (`{area_id}`) for a tap on a room in view mode and
  `floorplan-status` when its status changes (also `data-status` on the card), and sizes its
  buttons by `--floorplan-target` when a host sets it. Used by the pocket's area page and floor plan view.
- A finger's tap on a marker in view mode shows its tooltip until the next tap (`tap_tips: false`
  turns it off), on the floor plan dashboard too; a mouse keeps hover.
- The scan form, `usable`, `DERIVED_PLATFORMS` and `extract` moved to `cards/lib/shared.js`
  (plan.js re-exports them); the pocket ships a verbatim copy, written and checked by
  `tools/category_index.py`.
- **What a home does:** nothing. Without the new options the card draws and behaves as before; the
  new events fire whether or not anything listens.

## 0.5.0 (2026-11-15): a room's own sensor colours it (#207)

- On the climate maps (temperature, humidity), a room whose Home Assistant area names a
  temperature or humidity sensor takes its colour from that sensor; the other sensors in the room
  are spots within 1.2 m. The room is hatched while that sensor has no value.
- **What a home does:** nothing for rooms without such a sensor: they look as before. To use it,
  set the area's temperature and humidity sensors under Settings → Areas.

## 0.5.0 (2026-11-15): doors, windows and doorways on the plan

- **Openings** (SPEC-028 Amendment 9, draft): doors, windows, doorways and fixed glass on a floor
  (`"openings": [{"kind": "door", "rooms": [a, b], "at": [x, y], "width": 0.8, "entity": …}]`),
  each optionally linked to its `binary_sensor` or `cover`. A door may say `sliding`, `hinge`
  (`left`/`right`) and `opens` (the side it opens into). The card draws them, live from a linked
  sensor, and edit mode's **Doors & windows** tool places, slides and links them. `push` prints
  `openings change <floor>`.
- **What a home does:** nothing; a plan without `openings` looks as before. Add them in edit mode
  and save, or write them into `domosenso/floorplan.json` and `floorplan push`. A `domosenso`
  command older than this catalog refuses a plan with `openings`.

## 0.4.0 (2026-11-02): component-backed assistant answers

Adds the optional version 1 assistant definition and private source bindings (SPEC-029).
Existing entities, helper values, dashboard preferences and automation actions are preserved.
The component's metadata alone does not grant the Frame app access to its data.

### What a home does

Upgrade DomoSenso tooling to a revision supporting assistant metadata **before** updating this
component; old tooling cannot install its bindings template correctly. After this version is
released, run `domosenso update floorplan --to 0.4.0` and review the normal staging/deployment plan.
Deploy the generated `domosenso/assistant/floorplan.yaml` alongside the matching inventory.
With a compatible Frame bridge, reload metadata, choose the frame in **Assistant sources**,
review the proposed sources and save the selection. Existing supported answers do not require
another APK just to change labels or thresholds. New answer types require a compatible app.

No automatic exposure or control is added. Missing metadata, permissions, fresh observations or
assessment rules produce qualified/unavailable answers. Keep old tooling and component versions
together when reverting. See [shared setup and limitations](../../docs/ASSISTANT.md).

## 0.3.1 (2026-11-02): the map's legend in the bar

The legend sat over the plan's bottom left corner and covered a room on the Ramka. It is now a
compact scale in the bar beside Now / 24 h (its ends and "no sensor in the room"; the full
sentence as its tooltip). **After the update:** `domosenso update floorplan --to 0.3.1`, deploy,
reload the browsers that show the plan (the Ramka: its reload button).

## 0.3.0 (2026-11-01): maps per layer, now or the last 24 hours

- **Maps** (SPEC-028 Amendment 7): with plants, climate or light shown alone, the bar offers their
  maps (plants: light, temperature, soil moisture; climate: temperature, humidity, CO₂; light:
  light, lamps), drawn as heat inside each room, and **Now / 24 h**: the map's figure over the last
  24 hours from the recorder's hourly statistics. `maps: false` turns them off.
- **Open spaces:** rooms open to each other without doors can be marked as one open space (edit
  mode, the **Open** tool: tap two rooms; a selected room's **Close off** takes it out). Their heat
  maps share readings, so a grouped room without a sensor is no longer hatched, and the walls
  between them are drawn dashed. Stored as `open_spaces` on the floor (`schema: 1`, optional): an
  older `domosenso` command refuses a plan that uses it, and `push` prints `open change <floor>`.
- **`fill: true`**: the card as tall as the screen below its top (the Ramka's plan view).
- With `layer_choice: one` the zoom, fit and map buttons keep their taps (`data-own-tap`): on the
  Ramka they no longer return to the controls.
- **After the update:** `domosenso update floorplan --to 0.3.0`, deploy, reload the browsers that
  show the plan. Nothing in the plan changes.

## 0.2.1 (2026-11-01): faster on a busy home

No change in what the card shows or stores. It works out its devices once per registry change
instead of on every state change in Home Assistant, redraws only the plan while a dot or the view is
dragged, builds a tooltip only when the pointer reaches something new, and lays out readings with
less work. `floorplan preview` keeps one change per entity instead of every change of the session.
**After the update:** `domosenso update floorplan --to 0.2.1`, deploy, reload the browsers that
show the plan (the card's files move to `www/domosenso/floorplan/0.2.1/`).

## 0.2.0 (2026-11-01): every device on the plan, by category; the preview against a real home

Everything since 0.1.0 (SPEC-028 Amendments 4 to 6 and their additions).

- **Every device, by category:** the editor's tray and the plan hold every placeable device, not
  only sensors, each coloured and shaped by its category from the catalog's `categories/` (plants,
  media, radio, security, climate, light, shading, other); further roles (what a device also
  senses) are rings. Layer chips switch categories on and off; `layers:` fixes them, and
  `layer_choice: one` shows one at a time with chips (the Ramka's plan view). Nothing to do: the
  card reads the categories it ships with.
- **The stored plan** (still `schema: 1`) may carry two optional keys per point: `category` (an
  override) and `also` (devices that are the same hardware). A `domosenso` command older than this
  catalog refuses a plan that uses them: run `floorplan pull | push` with this catalog's command.
  `push` prints `point change` for them.
- **`domosenso floorplan preview <target>`:** the editor against the target's real data, read-only
  towards Home Assistant; saves go to `domosenso/floorplan.json`. Use it when staging lacks the
  home's devices.
- **On the plan:** a room's unplaced devices are one dot with their list; placed dots too close to
  tell apart are one dot with a list; dots stay inside rooms; readings are laid out clear of walls,
  dots, other readings and room names, with leader lines; links to a device's hub show on hover.
- **After the update:** `domosenso update floorplan --to 0.2.0`, deploy, and reload the browsers
  that show the plan (the card's files moved to `www/domosenso/floorplan/0.2.0/`).
