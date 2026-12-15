# floorplan: field notes

A floor plan of the home (SPEC-028): each floor's rooms as polygons in metres, each linked to a
Home Assistant area, and the sensors and plants at the places they stand. One card,
`floorplan-card`, draws it and edits it. The plan is the config of a storage-mode dashboard with url
path `floorplan`; the home repository keeps a copy in `domosenso/floorplan.json`, written from and
back to Home Assistant by `domosenso floorplan pull | push`.

## What it shows

- The rooms of one floor, each labelled with its area's name. A room whose area was deleted shows
  its `area_id` in italics; link it to an area in edit mode.
- A marker per point: a device (all its temperature, humidity, illuminance, moisture, CO₂ and PM2.5
  sensors show on one marker) or an entity without a device, such as a `plant.*`. With `values: true`
  (the default) the marker carries the current readings.
- **Categories** (SPEC-028 Amendment 5): every marker has the colour and shape of its device's
  category, from the catalog's `categories/` (the same for every component): plants, audio and
  media, radios and hubs (a diamond), presence and security, climate, light (a switch or dimmer is a
  square), shading, other. A theme can change a colour with `--floorplan-<id>`. A chip per category
  on the plan switches its markers off and on; the browser remembers the choice. `layers:` fixes the
  categories shown and hides the chips (the Ramka shows `[climate, plants]`).
- **Readings** sit next to their dot where they cross no wall, stay in the dot's room and cover no
  other dot or reading; when the nearest spots are taken they move farther out, with a thin line to
  their dot.
- **Roles:** what else a device senses is a ring around its dot in that category's colour: a
  Bluetooth proxy with a presence radar wired to it is a purple diamond with a red ring, a plant
  sensor or a tablet that reads temperature has a blue one. Its dot shows while any of its roles'
  layers is on, and its tooltip lists its presence and contact sensors ("Presence: Detected"). An
  appliance's door or a vacuum's camera map is not a role. The tooltip names the dot's category
  and each ring ("Also senses: Presence and security"); the layer bar explains rings once when the
  plan has one.
- **Maps** (SPEC-028 Amendment 7): with one of plants, climate, light or radio shown alone, the bar
  offers its maps (radio: the Wi-Fi maps, below). Plants: light, temperature, soil moisture; climate: temperature, humidity, CO₂; light:
  light (what the sensors measure, lamps included) and lamps (on with a glow by brightness, off
  grey). A reading's map is interpolated inside each room from that room's placed sensors, whatever
  their category; a room without one is hatched. **Now / 24 h** switches between the current
  readings and each map's figure over the last 24 hours from the recorder's hourly statistics:
  plants the coldest, brightest and driest hour, rooms the mean, CO₂ the highest. A sensor without
  statistics (no `state_class`) has no 24 h value. On the climate layer's temperature and humidity maps, a room whose area names its
  own temperature or humidity sensor (Settings → Areas) takes that sensor's value, placed or not;
  every other sensor in it (one on an amplifier, at a vent) is a spot that fades out within 1.2 m.
  Such a room is hatched while its own sensor has no value; its tooltip says "Room sensor". Fixed scales: 17–24 °C, 30–60 %, soil 10–50 %,
  400–1400 ppm, 0–20 000 lx (log). The browser remembers the map per layer and the switch.
- **Wi-Fi maps** (SPEC-044): with the radio layer shown alone, one map per band some access point
  serves (**2.4 GHz**, **5 GHz**, **6 GHz**: the strongest predicted signal per spot) and
  **Serving** (each spot in the colour of the access point that serves it on the band chosen beside
  it; where a client moving through would hand over between two, the spot is hatched).
  - **A prediction, not a measurement.** It is worked out from the access points' positions, bands,
    transmit power and mount height, the rooms' walls and the doors and windows in them, each with
    a material, and the floor height and slab. Nothing is measured: the loss per material
    (`cards/lib/materials.json`) is a prior from ITU-R P.2040 and field values, a typical wall of
    that kind, not yours. Real walls differ, so read the map as where signal is likely strong,
    weak or gone, not as dBm to the decibel. Triple low-E glazing and metal block the most; reinforced concrete and low-E glazing come next.
  - **Smoothed** (Amendment 3): straight rays alone would draw a sharp beam through every doorway and
    stair-stepped shadows behind corners; real waves bend round them. Each access point's level is
    smoothed over 0.5 m (a Gaussian, in dB) before the map picks the strongest, and the Ranges
    outlines use the same smoothed levels (pieces under 1 m are left out), so map and outlines agree.
    Calibration compares the readings with the unsmoothed prediction at their spot.
  - **Scale:** fixed, −90 to −30 dBm, with marks at −67 dBm (the usual floor for calls) and −75 dBm.
  - **Readings**: a switch on every Wi-Fi map, off until chosen (the browser remembers it, a phone
    survey too), shown when the plan has survey readings: each reading (phone, laptop or typed) as a dot
    with its dBm. A band map (and Serving) shows its band's readings only; the Confidence map and edit
    mode show every one, without the switch.
  - **Ranges** (SPEC-044 Amendment 3): a switch on the 2.4, 5 and 6 GHz maps (the browser
    remembers it). Each access point gets its Serving colour, a ring at its place with its name, and
    its outline at −67 dBm (solid) and −75 dBm (dashed) on the map's band, predicted or calibrated
    as the map is, so where access points overlap and where one reaches alone shows directly.
  - Without an access point on the plan there is no map; the bar says how to add one.
  - `wifi: false` turns the Wi-Fi maps off, and with them the Walls tool, the opening **Material**,
    the access point panel and the offer.
  - **Confidence** shows how far to trust the map on the band chosen beside it: **high** within 2 m
    of a device's reading of the access point serving that spot, **medium** where the readings
    changed what that spot's signal depends on (its access point's power, a wall's material),
    **low** where only the typical values apply.
  - With devices on the plan that report their Wi-Fi signal (calibration, below), the band maps and
    Serving get **Predicted / Calibrated** instead of Now / 24 h; **Calibrated** is the default and
    the browser remembers the choice. Without such a device there is nothing to calibrate with and
    the switch is not shown. Such a device's label reads "−52 dBm · 2.4 · <access point>" (`—` when
    the access point is not known).
- **Wall weights** (SPEC-044 Amendment 3): with Wi-Fi on (the default), the plan and every map draw
  the walls as lines, each wall once, instead of room outlines, so the differences show at a glance
  rather than as an architect's drawing. Three weights by the wall's loss at 5 GHz (after the half
  height below): **light** below 10 dB (drywall, wood, a railing, double glazing), **solid** 10 to
  25 dB (brick, thin concrete), **heavy** above 25 dB (thick concrete, low-E glazing, metal). Glass
  walls are tinted light blue, a half-height wall is dashed, an edge with no wall (an open space, a
  balcony's open side) is a faint dotted line. The widths stay the same at any zoom. A key (light,
  solid, heavy) shows in the bar wherever the walls are drawn so: the plain plan, every map and edit
  mode (a host that sets `maps: false` drops it with the maps). A card showing one room (`area`)
  draws that room's walls as the whole floor has them. A door or window on a thick wall is drawn on
  the wall's middle line, and a tap there picks the wall (Walls tool) or places the opening on it
  between its two rooms (Openings tool). `wifi: false` keeps the room outlines as before.
- **Open spaces:** rooms open to each other without doors (a living room, kitchen and hall in one)
  share their readings on the maps instead of stopping at the line between them; the walls between
  them are dashed (with Wi-Fi on: dotted, no wall). Mark them in edit mode with the **Open** tool (tap two rooms); a selected room's
  panel names what it is open to and has **Close off**.
- **Doors, windows and doorways** (SPEC-028 Amendment 9, draft): drawn in the walls, each
  optionally linked to its door or window sensor (a `binary_sensor` door, window, opening or garage
  door, or a cover): an open one is drawn open in the security colour, live, and the sensor's dot
  stands on it. Edit mode's **Doors & windows** tool adds one with a tap on a wall, slides it along
  the walls (measuring the free wall either side), and sets its kind, width and sensor; a door is
  hinged or sliding, and two buttons swap its hinge (left/right) and the side it opens into.
  **Fixed glass** is a window or glass wall that never opens; **Whole wall** stretches an opening
  across its wall. Stored as `openings` on the floor.
- **Sound maps** (SPEC-028 Amendment 8): with Audio and media shown alone, a room (or open space)
  with a placed audio sensor gets live maps: **Sound level** (dB SPL, 30–100 dB: purple for normal
  listening, red from 85 dB), **Loudness** (dB(A)),
  **Room effect** (each spot against the space's median sensor), **Bass** (the same up to 160 Hz),
  **Band** (one octave, 31.5 Hz to 16 kHz, chosen beside the map; 125 Hz by default) and **Tone**
  (bass, mids and treble as red, green and blue; grey where the balance is the space's). The map
  On a dark theme Room effect, Bass and Band are drawn in Crameri's berlin (dark middle), on a light
  one in ColorBrewer's RdBu (white middle). The map
  draws **zones**: each spot takes its nearest sensor's live value, the edges blended, and a spot
  far from every sensor fades. Nothing is modelled: what you see is what the sensors hear. Each
  sensor's marker shows its reading (`68 dB`) and ten live octave bars; one that has not reported
  for 5 s is greyed. **Live** follows the last second instead of ten. The legend says "estimated
  SPL" while a board has no calibrated offset; a board's per-band calibration (`band_offsets` on its
  offset sensor) is applied band by band. No sensor is left out by itself: one far off the others
  is its own hot or cold spot. A board that misleads is left out by hand with audio-sensor's switch
  "… left out of sound maps" (greyed, its area to its neighbours, "left out by hand: 1"). See [Sound maps: speakers, heights, calibration](#sound-maps-speakers-heights-calibration).
- Zoom with the wheel, two fingers, or the + / − / fit buttons; drag the background to pan. Nothing
  else reacts to a tap, so the card can sit on a wall tablet (the Ramka embeds it with `edit: false`);
  a tap on a room only tells a host page which room it was (`room-tap`, below).

```yaml
type: custom:floorplan-card
plan: {schema: 1, floors: [...]}   # optional: else read from the `floorplan` dashboard
floor: ground                      # optional: the floor_id to show; default the first floor
edit: true                         # false: no Edit button
values: true                       # false: markers without readings
layers: [climate, plants]          # optional: only these categories, no chips
layer_choice: one                  # with layers: a chip each, one layer at a time (the Ramka)
maps: true                         # false: no maps
sound_rt60: 0.45                   # optional: mid-band RT60 of the sound maps' room model, seconds
wifi: true                         # false: no Wi-Fi maps on the radio layer
fill: true                         # optional: as tall as the screen below the card's top
area: living_room                  # optional: that area's room alone, fitted to the card; no Edit
context: true                      # with area: the floor's other rooms faded around it
zoom: true                         # false: no wheel, pinch, pan or zoom buttons; a finger scrolls the page
chips: true                        # false: no layer chips (a host shows them: layerChips, pressLayer)
tap_tips: true                     # false: a finger's tap on a marker shows no tooltip
legend: true                       # false, a host's: no legend for its fixed sound map (it says it itself)
sound_map: effect                  # optional, for a host: the sound map fixed (spl, loudness, effect, bass, band, tone); no map buttons
sound_octave: 125                  # optional, for a host: the Band map's octave in Hz (31.5 … 16000)
sound_live: false                  # optional, for a host: the sound maps follow the last second
sound_map: modes                   # optional, for a host only: the room's modes (SPEC-087), not among the map buttons
sound_modes_look: relief           # with modes: relief (default), water (WebGL, else relief) or wind
sound_modes_height: 1.0            # with modes: the listening height the field is drawn at, m
sound_modes_fmax: 250              # with modes: the highest mode computed, Hz (100–300)
sound_turn: auto                   # optional, for a host only: the space turned, its longer side across
live_feed: http://screen.local:8124   # optional (SPEC-084): the live-sound relay; the Live map follows its frames
```

**For a host page** (the pocket's area page and floor plan view, on a phone):

- `area: <area_id>` draws the floor that holds that area's room with that room alone, the points
  standing in it or on its walls, and its doors and windows; it is fitted to the card and has no
  Edit button. An area with no room on the plan says so (status `no_area`).
- `sound_map`, `sound_octave` and `sound_live` are for a host that shows the card on a screen nobody
  touches (the media screen's Sound map view): they override the browser's own choices, the bar keeps
  only the legend, and a host may change them with `setConfig` while the card is shown without the plan
  reloading. An unknown value is ignored. `customElements.get("floorplan-card").soundKeys` lists them.
- `live_feed` (SPEC-084, with the live-sound component's relay) lets the Live map read each audio
  board's newest frame from the relay instead of waiting for Home Assistant: the card loads the relay's
  client, finds a board by the MAC of its spectrum sensor's device and applies the same calibration
  offsets as Home Assistant's data (none when the frame says the board applied them). A board the feed
  lacks, a frame older than 150 ms, or a feed that is down or cannot be loaded: that board (or all of
  them) comes from Home Assistant as without it. Only the Live map uses it, and it paints at 30 frames
  a second. A host that already holds a feed sets the property `live_source` (the opened feed): it wins,
  and the card then opens and closes no socket of its own (one socket per page; the media screen does this).
  Where a room's newest frames came from the feed its dots and lobes rise near at once (0.03 s);
  readings from Home Assistant keep their rise. A failed load of the client is tried again (0.5 s
  doubling to 8 s) while the card is on the page.
  The client is code fetched over plain HTTP from the relay and run inside Home Assistant's frontend
  with the signed-in user's rights: point `live_feed` only at a relay on the home's LAN whose files are
  root-owned ([live-sound, Trust boundary](../live-sound/README.md#trust-boundary)).
- `sound_turn: auto` (SPEC-087, the media screen's wide screen) turns the shown space by quarter
  turns so its longer side runs across. Speakers whose centroid is within a third of the long side
  of a short wall go to the left; speakers on or near a long wall (or in the middle) go to the top;
  with no speakers of its own, only the longer side goes across. The walls, the fields, the speakers, the markers and taps
  share the turned frame; text stays upright. Off while editing. A change of it reloads the plan.
- `sound_map: modes` (SPEC-087) shows the room's own tones: computed from the plan for the space of
  each audio sensor (its open space), in a worker, kept in the browser's IndexedDB per plan (the first
  load of a space takes a few seconds; the legend says so meanwhile). The boards' third-octaves drive
  them, averaged by energy across the boards of the space. A host may set the property `frame_source`
  (the boards' transport): with type-2 frames from at least 3 boards the modes are fitted to the fine
  bass, and the lead tone gets its note; type-3 events and each board's
  `sensor.<device>_reverberation_bands` (a text sensor whose state is JSON
  `{"t20":[…],"edt":[…],"n":[…]}`, the eleven octaves 16 Hz–16 kHz, `null` without events; T20, else
  EDT) replace the estimated decays. The card fires
  `floorplan-modes` (bubbling, composed, at most 10 a second) with the lead tone (`f`, `note` with the
  fine fit else null, `third` in Hz, `index` from 1, `decay` and `decaySource`, `left`: seconds until
  it is 60 dB down), every mode's `ticks` (`f`, `amp` 0–1, `index` as the lead's), the `source` (`fine` or `thirds`),
  `poorFit` (the fit's residual above half the bins' energy) and `quietLines` (the look draws the
  lead's quiet lines). Under reduced motion it draws relief at most once a second.
- For a host (SPEC-090), two methods read the plan without drawing: `modelTransfer(refMac, boardMac,
  notesHz)` gives, per note, the level the room-modes model predicts at one placed audio board against
  another, in dB (the modal sum of the speakers' drive at each board, each mode damped by its decay,
  plus the room's uniform pressure; a note is the power over its semitone), or null while unknown (the
  first call starts the solve, in the worker, cached as the modes map's); `boardPositions()` gives the
  placed audio boards' `{x, y}` by MAC. The media screen's Room curve view uses both.
- With `area`, `context: true` also draws the floor's other rooms faded (outline and name only: no
  points, readings or taps) and fits 1.5 m more on every side, so the room is seen among its
  neighbours.
- A tap on a room in view mode fires `room-tap` (`detail: {area_id}`, bubbling out of the card); a
  drag, pinch or zoom does not. Edit mode's taps are the editor's, as before.
- The card's status is its `data-status` attribute (`loading`, `none`, `unsupported`, `no_area`,
  `ready`), and a `floorplan-status` event (`detail: {status}`) fires when it changes, so a host can
  hide the card while there is no plan or no room.
- With `chips: false` the layer chips are left out; the card's `layerChips` (`[{id, name, colour,
  on}]`) lists them and `pressLayer(id)` presses one, as a tap on the chip would (the same browser
  memory). A host shows them elsewhere, in a bottom sheet.
- **On a phone** (a finger: no hover), a tap on a marker in view mode shows its tooltip, with its
  links, until the next tap; that next tap only closes it (it fires no `room-tap`), and a drag or
  pinch closes it too. A mouse keeps hover. `tap_tips: false` turns it off.
- `--floorplan-target: 44px` (a CSS variable on the card) makes the bar's buttons and the chips at
  least that big, for fingers.
- **A phone survey** (SPEC-045, Pocket's Wi-Fi survey): `survey: "phone"` shows the radio layer with
  up to 3 next spots, numbered (rooms without a reading and handover zones without one, at least
  4 m apart; no "far" spots), and the spot where the person stands. A tap in a room sets that spot
  and fires `floorplan-tap` (`detail: {floor_id, x, y}` in metres) instead of `room-tap`. The host
  draws its own panel and calls the card: `surveySpots()` (`[{floor_id, x, y, why}]`, why `handover`,
  `room` or `far`), `setSurveySpot({floor_id, x, y} | null)`, `surveySamples()` (the plan's phone readings, newest first), `focusRoom(area_id | null)` (that room as `area` with
  `context` shows it: alone, fitted, the other rooms faded; its spots, map and taps only; null shows the
  whole floor), `resolveReading({bssid, mac, mhz,
  channel})` (`{ap, band, via}`: the access point by its BSSID sensor, else the router's client
  tracker for the phone's MAC, else the band from the channel; a channel 6 GHz shares with another
  band is unclear while an access point serves 6 GHz), `predictionAt({floor_id, x, y}, ap, band)`
  (the calibrated level in dBm), and `addSamples(samples)` / `removeSample(t, phone)`, which read
  the dashboard again, change its plan's samples and save it (administrators only).

Every user can read the `floorplan` dashboard, the Ramka's kiosk user included; saving needs an
administrator (`lovelace/config/save` requires one).

### The home's rooms

When the home has shared inputs (`home_inputs:` in `domosenso.yaml`), the plan shows each room
under the home's name for it, in the dashboard's language. On the climate map, a room is coloured by
the temperature or humidity sensor the home selects for it. The HA area stays the room's identity,
and devices are still found in it by area. `floorplan push` writes them into the floor plan
dashboard, and Pocket passes them on its pages.

## Setting it up

1. `domosenso add floorplan@0.1.0`, `render`, `deploy`: installs the card as a Lovelace resource.
2. Make the plan:
   - **from an architect's plan or a photo of one**: the agent's `floorplan-from-image` skill ([`.ai/skills/floorplan-from-image/SKILL.md`](../../.ai/skills/floorplan-from-image/SKILL.md)) traces
     the rooms, asks for one known length for the scale, matches the rooms to areas, writes
     `domosenso/floorplan.json` (and keeps the image as `domosenso/floorplan/<floor>.<ext>`, in the
     home repository only), then runs `floorplan push`;
   - **by hand**: write `domosenso/floorplan.json` (`schemas/floorplan.schema.json`), then
     `domosenso floorplan push <target> --plan` to see what would change and `--apply` to write it.
     `push` creates the `floorplan` dashboard if it is missing. It replaces the whole config of
     that dashboard with one view and the card: a card added there by hand is gone after a push
     (it is in the backup, `.domosenso/floorplan/<target>-<timestamp>.json`).
3. Open the *Floor plan* dashboard in Home Assistant and place the sensors (below).

## Editing in Home Assistant

An administrator sees **Edit** (unless the card has `edit: false`). Entering edit mode puts every
device that has an area but no position just below the centre of its area's room (several in one
room on a small circle there), drawn faded (`placed: false`) until it is dragged.

| tool | what it does |
|---|---|
| Move | drag a marker (it becomes `placed: true`); drag a room corner (a corner shared with a neighbouring room moves with it, and a corner dropped within 5 cm of another room's corner or wall snaps onto it, so the walls stay shared; otherwise it lands on a 5 cm grid); double-click a wall to add a corner (on the grid along a level or plumb wall), a corner to remove it; tap a room to link it to another area or to create a new area by name |
| Split | tap two points on the walls of one room; then pick the area of the new half (or create one). The first half keeps the room's area |
| Join | tap two neighbouring rooms; the first keeps its area. Rooms join only along a shared wall |
| Listening seat | with the Audio and media layer on and an audio sensor (or a seat) on the floor: tap in a room to put its listening seat there (one per room; a tap elsewhere in the room moves it), tap the seat to take it away. Stored on the floor as `listening_seats: [{"x": 2.5, "y": 2.8}]`; the room is the one it stands in (SPEC-094) |

- The tray lists the devices not on the plan yet (no area, or an area without a room on this floor):
  every enabled device with an entity that is not a diagnostic, a computed sensor or a light group
  (a Hue room or zone), except phones, Bluetooth tags and network clients, which move. A device
  whose entities a plant names as its `sensors` is represented by the plant's point. Floorplan
  follows reading templates to their source entities when the same probe supplies every configured
  reading, including soil moisture. An automatic probe point is hidden once the pot has its own point
  on the floor. Explicit probe positions stay visible.
  An ESPHome Bluetooth proxy is represented by one point. The tray groups points by area. A plant
  without an area is grouped by the HA area named like the room the
  plants component gives it, in any of its languages (case, spaces and diacritics aside: `Hobbyraum`
  is the area `Hobby Raum`), so such a plant is also placed in that room on its own; a room naming
  no area groups under its own name, else *No room*. Tap a group to open it; drag one sensor onto the plan, or drag a group's title to
  put all of its sensors round that spot (faded, to be dragged into place one by one); while
  dragging, a faded marker with the name follows the pointer over the plan. Inside a room the items
  go by category, each with its colour. Computed sensors are those of the `template`, `statistics`,
  `min_max`, `derivative`, `integration`, `utility_meter`, `filter`, `trend`, `threshold`,
  `compensation` and `group` integrations.
- Tap a marker to choose its category when the catalog's guess is wrong; choosing what it is anyway
  removes the override (`category` on the point in the stored plan).
- **One piece of hardware, several Home Assistant devices** (an amplifier seen by its own
  integration, by Cast and by DLNA): drop the extra devices from the tray onto the marker. They
  become part of that point (`also` in the stored plan): their readings show on it, their names in
  its tooltip. The tapped point's panel lists them; **Separate** puts one back in the tray.
- **Clusters:** the devices edit mode puts down in one room, not dragged yet, show as one dot with
  their count. Tap it to open their list; drag each device from the list to where it stands (it
  leaves the cluster), or tap one to set its category. A tap elsewhere closes the list; it hides
  while you drag. Dropping a dot on another placed dot snaps it there: devices standing at one spot
  (a shelf, a rack), or too close to tell apart at the current zoom, are one dot with their list in
  the same way; zoom in to part them.
- **Dots stay inside rooms:** dragged or dropped outside every room, a dot stands on the nearest
  wall instead.
- **Links:** hovering a marker, or tapping it in edit mode, draws lines to the devices it reaches
  Home Assistant through and to those that reach it through this one (Home Assistant's
  `via_device_id`): a bulb to its bridge, a hub to its sensors, a mesh node to its satellites.
- Edit mode draws a faint 1 m grid (0.5 m when zoomed in) and shows every room's floor area under
  its name; the selected room, or the one whose corner is being dragged, shows its wall lengths.
  A sensor tapped or dragged shows its distance to its room's walls straight left, right, up and
  down. Markers show only readings, never names (a plan with many sensors would be unreadable); a
  plant, whose value is its name, is a dot. A room's name sits at the widest spot inside the room
  and shrinks (down to 9 px) to fit a narrow one.
- Hovering a sensor on the plan or in the tray shows a tooltip: its photo when it has one (a plant's
  `entity_picture` from the plants component; only a path on Home Assistant or an http(s) URL), its
  name and its readings.
  Split ends also go to the 5 cm grid along their wall.
- With more than one floor in the plan, a select switches the floor.
- Split and join change only shapes: the editor never deletes an area and never moves a device to
  another area. An area left without a room after a join stays in Home Assistant.
- **Save** reads the dashboard again first. If the plan there is not the one this page loaded (an
  edit in another tab, or a `floorplan push` since), it saves nothing and says so: reload the page
  and edit again. **Cancel** drops the unsaved edits of the plan. An area created by name in the
  editor is created in Home Assistant at once: Cancel does not remove it (delete it in Home
  Assistant's area settings if it is not wanted).

### Wi-Fi: access points and materials

In edit mode (SPEC-044):

- **Access points.** A point the rules recognise as an access point (a mesh node or router from a
  supported integration) is offered once per browser: "<name>: use as access point?" (Yes / No).
  Any other point: tap it, switch on **Access point** in its panel. The panel also sets the bands it
  serves, the **transmit power** per band (dBm; empty keeps the default) and the **height above the
  floor** (m). Stored as `access_points` on the floor.
- **Walls.** The **Walls** tool selects a wall segment with a tap; its panel sets **Wall material**:
  drywall, wood, aerated concrete block, brick, thin concrete (about 10 cm), thick reinforced
  concrete (about 25 cm), concrete, reinforced concrete, metal, a glass wall or facade (glass,
  double glazing, low-E, triple low-E, independent of any window in it), or an interior or exterior
  wall of unknown material, or a **railing** (open bars or a mesh, 2 / 3 / 3 dB). A wall two rooms
  share is interior; a wall one room has alone, or one between an indoor and an outdoor room, is
  exterior. **Thick walls:** a plan traced with the walls' real thickness leaves a gap between two
  rooms; two rooms' edges that are parallel within 10°, overlap along their length and lie at most
  0.6 m apart are one interior wall over the stretch where they overlap, charged once (with the
  material set on either edge), not two exterior walls. The rest of each edge stays as it was, except
  a piece of at most 0.6 m where such walls meet in a T, which is interior too; a room standing in
  the gap (a shaft, a duct) splits the pair where it stands. The outdoor rules apply to such a pair as
  to a shared edge. Until you say otherwise, **outer walls are
  thick concrete and inner walls thin concrete** (SPEC-044 Amendment 2): a pessimistic start for a
  masonry home. With a wall selected, two buttons use that material for all interior or all
  exterior walls (the defaults for walls nothing was set on). Stored as `walls` and
  `wifi.defaults`. These are assumptions: readings from your devices and a survey walk (below)
  validate them and move each wall type's loss per band, and the Confidence map shows where they
  did.
- **Half height.** The selected wall's **Half height** switch is for a balcony frame, a parapet or a
  staircase's balustrade: such a wall costs half its material's loss on every band (a working
  assumption: part of the signal passes over it); calibration moves the material, not the half.
  Stored as `height: "half"` on the wall's entry. An outdoor room's open edge has nothing to lower
  until a material is set.
- **Outdoor rooms.** A balcony, terrace or winter garden drawn as a room is computed and drawn like
  any room (its cells, its next spots), and is often the weakest spot of a home. Switch it on under
  **Outdoors** in the Walls tool's floor panel: its wall to the home becomes exterior, and a door or
  window between it and an indoor room is drawn and computed closed unless its sensor or its own
  state says otherwise. Its own edges no room shares (a railing) are **No wall** and cost nothing
  until you pick a material for them (glass for a winter garden). Joining, splitting or relinking
  rooms keeps the flags true to the rooms. Stored as `wifi.outdoor` (area ids).
- **Doors and windows.** The opening's panel has **Material**. A window or fixed glass: one of glass,
  double glazing (default), low-E, triple low-E; a door is wood, metal or any of the glazings (a
  glazed door); a doorway has none. A door without its own material follows the outdoor flags:
  double glazing between an indoor and an outdoor room, wood otherwise (also between two outdoor
  rooms and to the outside). Stored as `material` on the opening.
- **Floor.** With the Walls tool, the floor's **Height** (m, default 2.7) and **Floor below** (the
  slab material: a typical slab, thick reinforced concrete or reinforced concrete) are set in its
  panel; they decide how much a signal loses between floors.
- A change to walls, materials, access points, height, slab or outdoor rooms shows on the maps at once; **Save**
  and `floorplan push` write it as for any other edit.

### Wi-Fi calibration from your devices

Devices on the plan that report their own Wi-Fi signal check the prediction where they stand
(SPEC-044). The card uses each one's **mean over the last 24 hours** (the recorder's hourly
statistics; a sensor without statistics gives its current state) and finds the access point and band
it is on from its BSSID sensor, matched to an access point's BSSID sensors (`tplink_deco`), else from
the router's client tracker for its MAC address, else not at all.

- **Counted:** sensors with device class `signal_strength` in dBm from ESPHome (`wifi_signal`, with
  `wifi_info`'s BSSID), Shelly, Tasmota, WLED, TP-Link Kasa/Tapo Wi-Fi devices and the Android
  Companion app, or any such sensor whose entity id says `wi_fi` or `wifi`.
- **Not counted:** Bluetooth devices' signal strength in dBm (a RuuviTag through the `bluetooth`
  integration), the Tapo T310/T315 `signal_level` 0–3 (their sub-GHz link to the hub), Zigbee, and
  any device with a Bluetooth or Zigbee connection. The rules are data:
  `cards/lib/wifi-rules.json`.
- **Switched-off sensors.** Many integrations ship their signal sensor disabled. In edit mode an
  administrator's card lists the plan's switched-off Wi-Fi signal sensors; enable them in Settings →
  Entities and they count from their first readings. (Only edit mode reads this list: it is an
  administrator's call, so a wall tablet's or kiosk user's card never makes it.)
- **What the fit changes.** Within the uncertainty of each typical value it moves each access
  point's transmit power per band, how fast the signal falls with distance, the loss of each
  material a reading's path crosses, and one offset per device (a device's antenna reads a few dB
  high or low). Each is pulled back towards its typical value; what is left at each reading is
  spread around it within 3 m, weaker behind each wall. The same plan and readings always give the
  same map.
- **Guards.** With fewer than 5 readings on a band, only that band's transmit powers move. With
  readings in fewer than 3 rooms, the materials keep their typical losses. A reading whose access
  point is unknown is compared with the strongest predicted one at half weight. A material's loss
  fitted on one band moves its loss on the other bands by a third as much, in proportion (a
  2.4 GHz-only device still says something about 5 GHz).
- **Bands: how a reading on one band informs the others.** Every reading is on one band, the one the
  client was connected on. The fit ties a material's loss across the bands: a reading on 2.4 GHz also
  moves that wall's 5 and 6 GHz losses, in proportion to their typical values and at a third of its
  weight, and the other way round. An access point's transmit power on a band is fitted only from that
  band's own readings. So the carry-over between bands is partial and approximate: 5 and 6 GHz lose
  more in walls than 2.4 GHz, and a reading on a band tells most about that band. A band with no
  readings of its own keeps its typical transmit powers and gets only the shared wall losses.
- **Band steering (SPEC-044 Amendment 4).** A survey or phone reading on 2.4 GHz also says that 5 GHz
  at that spot was below the router's steering threshold, or the client would have stayed on 5 GHz.
  Each such reading is a ceiling on 5 GHz there: the fit lowers the 5 GHz model while its prediction
  is above the ceiling (never raises it), and the calibrated 5 GHz map is held at the ceiling around
  the spot, fading back over 3 m and less through walls (the Ranges outlines too). Typed readings and
  device sensors make no ceiling (such clients may have no 5 GHz). The threshold is **Band steering
  below** in the Walls tool's panel, −75 dBm by default (routers typically steer between −70 and
  −75 dBm; set your router's if you know it). With Readings on, the 5 GHz map shows such a spot as a
  hollow dot "≤ −75".
- **Choosing the band is the client's business.** On one network name a client joins the band the
  router steers it to (band steering), usually 5 GHz near an access point and 2.4 GHz where 5 GHz
  is weak; a phone or a laptop cannot be told which. A survey therefore collects mostly one band
  where the signal is good and the other at the edges. To measure a band on purpose the router needs
  a network name of its own for it, if it offers one. 6 GHz is measured only when an access point is
  marked as serving it (edit mode: the access point's bands) and the client supports it.
- **Survey:** a walk-around with a laptop measuring as you tap the plan refines the same maps; see
  *Survey walk* below. Survey and manual readings calibrate like device readings, and so do the
  readings of Pocket's Wi-Fi survey with a phone.

## Survey walk

`domosenso floorplan survey <target>` serves the card on this machine for a walk with a laptop
(SPEC-044), as `preview` does and reading the target read-only.

```bash
domosenso floorplan survey production        # --port <n>, --no-open, --interface <if>
```

- It serves the home's rendered card on `127.0.0.1` behind a random key, with the Wi-Fi maps and a
  **Survey** panel. The panel shows the live link: band, channel, signal (dBm) and noise.
- Tap the plan where you stand, press **I'm here**: 5 readings over about 10 s are averaged into
  one sample (the band most readings agree on). With fewer than 3 usable readings the sample is
  skipped and the panel says why.
- Samples are written to the home's `domosenso/floorplan.json` only. Nothing goes to Home Assistant
  until `floorplan push --plan` and, after the owner's go-ahead, `--apply`.
- **Suggested next spots**: up to three, in order: handover zones without a reading, rooms without
  a reading, then the spots far from any reading of their serving access point and band.
- Lines: `read <target>: ...`, `survey <url>`, `link <band> <channel> <dbm> dBm` every 30 s, per tap
  `sample <floor or -> <x> <y> <band> <dbm> dBm <access point or ->` and `wrote
  domosenso/floorplan.json`, or `sample skipped <reason>`, and `stopped` (Ctrl-C).
  It fails with `no Wi-Fi interface` (no MAC address for the interface) or `Wi-Fi is off` (no link at
  start).
- **Which operating system.** macOS: a small CoreWLAN helper is compiled with `swiftc` on first use
  (Xcode command-line tools), else `system_profiler`. Linux: `iw`. Windows: `netsh wlan show
  interfaces` (signal in % converted to dBm, an approximation; Windows 11's Band line gives 6 GHz).
  `--interface` names the Wi-Fi interface when the machine has several.
- **macOS note.** Without Location permission macOS gives no BSSID, so the serving access point
  comes from the router's client list (the laptop's MAC address in the router integration's client
  trackers, which update about every 30 s), else it stays unknown. An unknown access point counts
  at half weight in the calibration.
- **Manual readings.** In edit mode **Add reading** places a reading by hand: dBm, band and the
  access point or unknown, for example from a phone's Wi-Fi scanner.
- Sample dots show on the Confidence map and in edit mode. Survey and manual samples calibrate the
  maps like device readings.
- **Phone readings** (`source: "phone"`, SPEC-045) come from Pocket's Wi-Fi survey. They keep each
  scan the phone took (`scans`, up to 20, with SSID, BSSID, signal, noise, channel, Wi-Fi standard,
  rates and the phone's MAC as the phone gave them), the phone (`phone`), how it measured (`method`)
  and the spread of the signal (`spread`, dB). Each phone gets its own offset in the calibration,
  0 ± 4 dB, since phones report signal differently by model.

The walk:

1. Run the survey on the laptop you carry; keep it on the home's own network, not a hotspot.
2. Hold it at chest height with the lid open, in front of you, the way a phone is held on a call.
3. Start at an access point, then walk room by room. Stop about every 2 m and in every doorway.
4. At each stop: tap exactly where you stand, press **I'm here**, stand still for 10 s.
5. Visit the suggested spots, above all the handover zones between access points.
6. The laptop reports the band it is on; a mesh with one network name chooses it. To survey another
   band, rerun with a network name that has only that band, if the router offers one, or accept the
   fit's carry-over between bands.
7. Push the samples to Home Assistant (`floorplan push`), and repeat the walk after moving an access
   point or changing a wall's or window's material.

## Network traffic

With a supported router integration (`tplink_deco` today; the rules are data in
`cards/lib/wifi-rules.json`) the radio layer offers two more maps beside the Wi-Fi ones, built from
the router's clients and their live rates:

- **Traffic heat** paints the throughput (down plus up, on a log scale) around each client that is
  on the plan, and over the rooms an access point serves for a client that is not.
- **Traffic links** draws a line from each access point to its clients, one colour per link (wired,
  2.4, 5 or 6 GHz), the width and the dot growing with the rate. **Idle** shows or hides the
  clients that move almost nothing. Tapping a dot lists the client's router name, access point,
  link, rates and how it was matched.

A client is matched to a point of the plan in this order:

1. a point's **Network client** link (its MAC address), chosen in edit mode;
2. the device registry: a device whose MAC is the client's (the router integration's own device
   for the client excluded), also when it is one of a point's joined devices.

A matched point that was never dragged to a spot (it only stands for its room) does not place the
client: the client still counts as unplaced and is drawn at its access point.

**Linking a client.** In edit mode, tap a point: **Network client** lists the online clients by the
router's name; clients already linked to, or matched with, another point are marked, and choosing
one moves the link (a MAC belongs to one point). A linked client that is offline stays linked and
reads "Not seen since <time>" (the router's last report), or "Not seen" when the router has never
listed it. **Remove link** clears it.

**Same device.** Streamers and speakers are often listed twice: one integration knows the MAC, the
other (Cast, say) is the one on the plan. When the MAC belongs to a device that is not dragged onto
the plan, and exactly one placed point of the same manufacturer has no MAC of its own, that point's
panel offers "Same device as ...?". Accepting it removes the other device's undragged point and joins
it to this one in a single edit. Nothing is ever joined without that tap.

`traffic: false` in the card's configuration turns both maps and the Network client field off.

Limits: the router reports no signal strength per client, so the maps show how much, not how good;
rates refresh about every 30 seconds, and a map older than three times that says it is not live;
phones that use a private (randomised) address per network do not match a device by registry, link
them by hand.

## BLE reception map

An installation can supply a completed BLE observation as the optional sensor
`sensor.floorplan_ble_reception`. When the sensor has state `ready` and valid data for the
displayed floor, **BLE reception** appears in the Floorplan bar, including the plan opened
from the Ramka controls. This view uses the same rooms, openings and zoom as the other maps.

| Sensor attribute | Value |
| --- | --- |
| `window_start`, `window_end` | ISO 8601 observation bounds including a time zone |
| `receivers` | Area IDs of receivers included in the observation |
| `devices` | Entries with a display `label`, a `counts` object mapping receiver area IDs to non-negative integers, and an optional `provisional: true` flag |

For example, a sensor with `receivers: [living_room, office]` and
`devices: [{label: "Alex", counts: {living_room: 12}}]` shows twelve reports in the living room,
zero in the office, and hatching in rooms without an included receiver. Fill intensity uses the
same scale for each device in the observation. The map describes where the receivers were.
One transmission can be received by multiple receivers.

The optional [BLE reception recorder](../ble-reception/README.md) publishes the rolling
24-hour aggregate. Its `devices[].minutes` counts distinct minutes in which an area heard
a watch. With that data, the card shows minutes by default and offers a switch to received
reports. The recorder also reports collection coverage so the card can distinguish an
incomplete zero from a measured zero.

Expose only display labels and aggregate counts suitable for the dashboard's viewers. Keep
Bluetooth addresses, keys and individual packet logs outside Home Assistant's sensor attributes.
The source is opt-in and can be supplied by an instance's template package. Without valid data
the option is hidden. The floor plan document is independent of the source sensor.

## After editing in Home Assistant

The repository copy is now behind. Run `domosenso floorplan pull <target>` and commit
`domosenso/floorplan.json`. `push` refuses to write over a plan edited in Home Assistant since the
last `pull`, so an edit made in the browser is never lost silently.

## Editing against a real home: `preview`

A staging Home Assistant mirrors production's states but not its device registry, so categories,
joined devices and links show only what staging itself has. To place a real home's devices:

```bash
domosenso floorplan preview production        # --port <n> (default 8130), --no-open
```

- It reads the target's areas, floors, devices, entities, config entries and states once (read
  only, with the target's token file), follows its state changes, and opens a page on
  `127.0.0.1` with the home's rendered card on that data. The token never reaches the page; the
  page's URL carries a random key, without which it answers nothing. Photos under `/local/` (the
  plants') are fetched from the target's `www` folder, which needs no login.
- **Save writes `domosenso/floorplan.json`** (validated as `push` validates, the file's `source`
  kept), never Home Assistant. Review it with `git diff`, then `floorplan push <target>`.
- Creating an area from the card is refused (`refused config/area_registry/create`): the preview
  does not write to Home Assistant. Create it there, restart the preview.
- It serves the floorplan version in the lock. Without a lock entry (a `--catalog-dev` trial) it
  serves the newest version rendered, and says which when there are several: `card <version>
  newest of <n> rendered, no lock entry`.
- Lines: `read <target>: areas <n> devices <n> entities <n> states <n>`, `preview <url>`, `wrote
  domosenso/floorplan.json` per save, `refused <type>`, `stopped` (Ctrl-C).

## Sound maps: speakers, heights, calibration

The sound maps read three things from the plan in `domosenso/floorplan.json`, set by hand and sent
with `floorplan push` (`push --plan` lists them as `sound change <floor>`):

- **Speakers:** on the floor, `"speakers": [{"x": 1.5, "y": 0.4}, {"x": 3.5, "y": 0.4}]`, in metres
  like the points: the acoustic centre of each loudspeaker (a subwoofer counts as one). They face
  the centre of the room they stand in. The zones do not need them; the library's room model
  (kept for measurements) does.
- **Ceiling:** on the floor, `"ceiling": 2.5` (metres; 2.6 when left out). It sets the vertical
  modes and the room's volume.
- **Heights:** on an audio sensor's point, `"z": 1.2` (metres above the floor; 0.8 when left out).
  A board on the floor, a shelf or near the ceiling hears a different bass; the model takes it at
  its own height. The map itself is a slice at 1.1 m, a seated listener's ears.

**Calibration.** A board reports dBFS; its `sensor.<id_prefix>_spl_offset` (audio-sensor) turns it
into dB SPL, one offset per board. Until it is measured the maps use an estimate of 95 dB and say
"estimated SPL". To measure it: put a reference sound level meter (Z- or C-weighted, slow) next to
the board's microphone, play steady pink noise through the speakers at a comfortable level (70 to
80 dB), wait 10 s and read both; the offset is the meter's level minus the board's level without
offset. Type it into `input_number.<id_prefix>_spl_offset` and turn on
`input_boolean.<id_prefix>_spl_calibrated` (or, for the board the music source selects, use
`script.audio_sensor_apply_calibration`, as the audio-sensor README describes). Do it for every
board, since each board has its own offset. A board whose offset sensor lacks the
`spectrum` attribute (an audio-sensor older than SPEC-080 Amendment 1) stays on the estimate.

**Reading the fit.** `fit ±x dB` is how far the sensors disagree with the model after its level is
set; a few dB is normal. A large value on the bass or one octave says the box model misses that
room's modes there (an L-shaped room, a big sofa, an open door), or a speaker or sensor is not
where the plan puts it.

## Placing audio sensors (SPEC-094)

Where an audio sensor (audio-sensor) stands decides what it hears. The rules, per room or open
space:

- **At least 0.5 m from walls and 1 m from corners**, where the room allows. Near a wall or in a
  corner the room's modes pile the bass up: a board at the rear wall of one measured living room read
  10–13 dB high at 160–315 Hz (SPEC-093). The distances come from measurement practice (ISO 3382-2
  asks for positions away from surfaces); they were not measured here. A board that cannot stand so
  still counts: the room's dB mean and medians keep it from ruling.
- **One board within 1.5 m of the speakers**: the beat's board, whose onsets come first and clearest.
- **One board at the listening seat** (within 1 m): it hears what the listener hears.
- **Three or more boards in the room.** One works and is that position.

**The check.** Mark the seat with the Listening seat tool. In edit mode, with the Audio and media
layer on, a board's tooltip and its point panel add one line when it has something to say:
"Corner 0.4 m: its bass reads high", "Wall 0.3 m: its bass reads high", "Near the speakers: the
beat's board", "At the listening seat". A corner is where two walls meet at an inside angle under
150°; in an open space the walls the rooms share are open, not walls.

For a skill or a terminal, the same check on the plan file:

```
node components/floorplan/cards/lib/placement-cli.mjs domosenso/floorplan.json [--floor <floor_id>] [--sensor <device id>]...
```

It prints one line per board (`sensor <key> area=<area> role=<speakers|seat|room> wall_m=… corner_m=…
speaker_m=… seat_m=… notes=near_wall,in_corner`) and one per room note (`room <area> note=<code>`:
`no_speaker_board`, `no_speakers`, `few_boards`, `no_seat`). Without `--sensor`, a placed point counts
as an audio sensor when its category is set to media or it has a height (`z`); name the boards'
device ids to be sure. `-` is a distance that does not apply (no speaker or no seat in the room).

## Limits

- One floor at a time; no furniture; tapping a room in view mode does nothing (SPEC-028
  non-goals).
- A corner added on a wall shared with another room belongs to that room only: dragging it off the
  wall opens a gap the neighbour does not follow.
- The sound maps show the sensors' zones, not the sound between them: a spot between two sensors is
  a blend of theirs. `sound_rt60` is accepted but only the library's room model reads it.
- Pinch zoom has no automated test (the test DOM has no multi-touch) and has not been tried on a
  device yet; the tests cover the wheel and the buttons.
