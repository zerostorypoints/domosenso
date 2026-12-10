# SPEC-063: music bar, a wide now-playing screen with the HiFiSync system, room and listeners

- **Status:** approved 2026-12-04 by the maintainer, as written. Drafted 2026-12-03 from a
  brainstorming session with the maintainer. **Amendment 2026-12-05, approved 2026-12-06 by the
  maintainer:** screen classes as data and a second class, a 12.3" 1920x720 touch screen on a
  Linux PC (SPEC-064 `screen-host`) driven by a browser (section "Screen classes").
  **Amendment 2026-12-10, approved 2026-12-10 by the maintainer:** component drawings on the System page as SVG from the
  HiFiSync catalog, drawn by the bar (section "Component drawings").
- **Owner's decisions** are marked *(decided)*. Calls made by the author of this spec, open to
  correction, are marked *(author's call)*.

## Goal

A new component **`music-bar`** *(name: author's call)*: a long horizontal 1920x480 touch screen
on an ESP32-P4 that stands near a stereo and shows, to people on the sofa who cannot see the
Ramka:

- **left half:** what plays, using the Ramka's `now-playing-card` elements (cover, title, artist,
  album with the service, progress with times, volume, quality, source and details line);
- **right half:** a rotation of the HiFiSync **System** page (each component of the system) and
  the HiFiSync **Room** page (the room with its placements), the same pages and order as the
  Ramka's HiFiSync music rotation, with **the people on the sofa** drawn on the Room page.

It is also the first exercise in **carrying the Ramka to another screen class**: the elements
must be portable to screens that are not a browser and not a tablet *(decided)*.

A capability that comes with it, reusable without the bar: **listeners**, a Home Assistant entity
that says how many people sit at the listening position, where they are in the room's metres and
who is in the listening spot, from a 24 GHz radar and the HiFiSync room. The Ramka's Room page
draws the same people *(decided: in this spec)*.

Placement test (`docs/PRINCIPLES.md`):

1. Home Assistant offers it? No: no non-browser screen shows a now-playing card, and nothing in
   Home Assistant maps a radar's targets onto a room's listening position.
2. A second home needs it? Yes: any home with a media player can use the bar's left half; any home
   with HiFiSync gets the right half and listeners. A component.
3. Only this home? No. The home's player, radar position and inputs stay in its instance.

## Why

- The maintainer sits on the sofa, the Ramka is not in view, and wants the track and the amplifier
  at a glance.
- The Ramka will not always run on one tablet type; its basic elements (data model, look, layout
  rules, input) must carry to other screen sizes and to devices without a browser.
- Counting people on the sofa is a test bed for the new LD2450 radar (the `dom-radary` project
  owns radars in general; this bar uses one for tests, with the owner's agreement).

## Non-goals and anti-goals

- **No data-converting subsystem** *(decided)*: the bar does not convert HiFiSync's web drawings.
  Images for screens without a browser come from HiFiSync in a form it stores for them (see
  Dependencies).
- **No frame rendering on a server** (a headless browser drawing the Ramka for the P4): it is the
  converting subsystem above, it makes the bar depend on the NAS and makes progress and touch lag.
- No "only the gear that plays" filter in this version *(decided)*: the System page shows the whole
  system. It narrows to the active signal path once HiFiSync records signal paths (Later).
- No speaker or microphone use, although the board has both.
- Anti-goal: a bar that is unreadable from the sofa. If the readability test fails at the chosen
  place, the place changes first *(decided)*, the layout second.

## Hardware

| part | what | notes |
|---|---|---|
| board | ESP32-P4-NANO-WIFI6-DB (DIVEN TECH listing, Waveshare-style P4 NANO) | listing: ESP32-P4NRW32X, rev v3 (not yet read from the chip); 2-lane MIPI-DSI FPC, CSI FPC, USB-C "USB & Power", USB-A, RJ45, speaker connector, MEMS mic, RTC connector, header pins |
| Wi-Fi | ESP32-C5-MINI-1U on the board, external antenna (seen on the unit) | the P4 has no radio; Wi-Fi through ESP-Hosted |
| panel | 8.8" 480x1920 MIPI-DSI, capacitive touch, AliExpress variant "8.8-DSI-TOUCH-A" | native portrait, used rotated to 1920x480; driver IC reported as OTA7290B (unverified); touch reported as Goodix 10-point, probably I2C 0x14 (unverified); active area roughly 218 x 55 mm |
| radar | HLK-LD2450, 24 GHz, up to 3 targets with x/y | on a UART of the P4, inside the bar's enclosure *(decided)* |

On hand 2026-12-03: the board and the LD2450 radars. The panel's order is marked completed; its
arrival is not confirmed. Without the panel the plan starts with the HA side against recorded data
and the board's bring-up steps that need no panel.

Panel as delivered (seen 2026-12-04): label "SpotPear, Dev Board, DC 5V 0.5A"; an adapter board
with one FPC connector and a separate 2-pin `GND`/`5V` power connector; in the box a 22-pin 0.5 mm
"MIPI-DSI-Cable-12cm", two longer flat cables and two 2-wire red/black power leads. The panel is
fed 5 V through its own connector from the board's 5 V and GND header pins inside the enclosure
(never the board's speaker or RTC connectors). Budget at 5 V, estimated: panel 0.5 A (label), P4
and C5 about 0.3-0.5 A, LD2450 about 0.1 A: about 1.1 A; the wall supply is USB-C 5 V / 3 A.
Whether the board's 5 V header follows USB-C VBUS directly, and the real draw, are measured at
bring-up with a USB-C meter and a multimeter.

Power and network *(decided)*: **one cable**, USB-C 5 V from a wall supply; network over Wi-Fi
through the C5. The RJ45 stays for bring-up on the bench and as the fallback if the C5 fails. The
switch near the stereo has no PoE.

Placement in the pilot *(decided)*: on the floor between the speakers, facing the listening
position about 4 m away, next to an occasional heat source; moved away while it is hot.

## Approaches

| | A. ESPHome, the knob's pattern | B. own ESP-IDF + LVGL app | C. server renders frames |
|---|---|---|---|
| how | fixed ESPHome firmware with LVGL; HA sends a model and values as JSON through ESPHome API actions; one event up | Waveshare BSP for the panel, own HA WebSocket client | headless browser on the NAS renders the Ramka; the P4 shows images |
| for | same pattern as SPEC-059; OTA, API and adoption from ESPHome; home config in YAML; a second screen class reuses the protocol | fewest hardware unknowns (BSP panel init, ESP-Hosted C5 in IDF) | full reuse of the web cards |
| against | panel init must be written for `mipi_dsi` CUSTOM; C5 in ESPHome untried; dots on the room image and LVGL at 1920x480 need some C++ | own client, token on the device, own OTA; outside the framework's pattern; every new screen starts over | the converting subsystem the owner rejected; NAS dependency; lag |

**Chosen: A** *(decided)*. If the panel or the C5 cannot be brought up in ESPHome, only that part
falls back to ESP-IDF code (an ESPHome external component carrying the vendor init, or B for the
firmware alone); the HA side and the protocol stay.

## Portability layers

What carries to another screen, and where it lives:

1. **One data model, built in Home Assistant.** The integration (Integrations) builds the
   now-playing values, the HiFiSync pages and the listeners for any screen. A screen only draws.
2. **Design tokens in one place.** The Ramka/knob palette (`knob/palette.h`: background #000, text
   #E1E1E1, muted #9AA0A6, chip #1C1F24, rail #2B2F36, accent #5B8DEF, quality colours) and the
   HiFiSync palette (`hifisync-context.js`: ink #f4ecdb, muted #b6c1ca, line #455764, accent
   #efad7a, schematic #a6bbc5, background radial #25333e to #151a20, serif "Ramka HiFiSync" /
   Fraunces). This spec only requires the bar to use these values; generating CSS variables and a C
   header from one token file is the builder's choice *(author's call: do it if cheap; not a
   requirement)*.
3. **Layouts by screen class.** The protocol names a screen class; the bar is `bar-1920x480`
   (knob: `round-360`; Ramka: tablet landscape/portrait). The model's content does not depend on
   the class; the firmware owns the layout.
4. **Input capabilities.** A screen declares `touch`, `knob` or `none`. The bar works fully with
   `none` (view only) when touch fails; presence drives wake and dim.

**Scope in 0.1.0** *(author's call)*: the HA-built model serves screens without a browser (the bar,
later others). The Ramka's `now-playing-card` keeps its own JS model and is not changed; the bar
matches its look and elements. The one piece both read in 0.1.0 is the listeners entity.
Browser screens of the music bar (the 12.3" class) are added by the amendment in "Screen classes";
they reuse the Ramka's cards and the same bar runtime, not a second model.

## Screens

Scale: a 1920x480 frame, split 960 | 960.

Mockups at full 1920x480, with sample data. The left half is the real `now-playing-card`; the right
half is drawn in HTML in the HiFiSync page's look. The firmware draws the same layout in LVGL.

| | |
|---|---|
| Playing, System page | ![Playing, System page](SPEC-063-assets/bar-system.png) |
| Playing, Room page with listeners | ![Playing, Room page with listeners](SPEC-063-assets/bar-room.png) |
| Nothing playing, someone on the sofa: dimmed, last played | ![Dimmed, last played](SPEC-063-assets/bar-dimmed.png) |
| A home without HiFiSync: the player's own readings | ![Without HiFiSync](SPEC-063-assets/bar-plain.png) |

**Left half: now playing.** The `now-playing-card` elements at 960x480, as the card lays them out
today (the brainstorming mockup ran the real card unchanged at 960x480): cover, title fitted to
one line, artist, album with the service icon, progress bar with times, volume bar with percent,
the meta line (quality, source, details such as bit depth and sample rate). Values come from the
`media_player_contract` of the `ramka` component and the home's quality/source/details sensors.

**Right half: rotation.**

- **System** page: each component of the HiFiSync system in turn, 3 s each *(decided: whole
  system)*, in the HiFiSync page's look: eyebrow (system name), component name in the serif, role,
  the component's drawing as an image from HiFiSync, and live readings from HA where the home bound
  an entity to that component (the amplifier: state, input, volume, bit/kHz, power). A component's
  state (on, standby, no data) is a badge only; it never removes the component from the rotation.
  Footer: "N of M", progress dots, the dwell.
- **Room** page: the HiFiSync room image (top view with a known metre-to-pixel transform, see
  Dependencies), the placements (left, right, subwoofer, listening), and the **listeners as dots**,
  with the count ("2 people"), how many are in the listening spot and each one's distance from it.
  For speakers and subwoofer the same measurements as the Ramka's Room page: distance to the
  listener, front wall, side wall, angle.
- Order and dwell: as the Ramka's `MusicPlaylist` (`hifisync-music.js`): pages System then Room;
  overview 4 s, component 3 s *(author's call: keep the Ramka's constants)*. Without a room in the
  snapshot, only System. Without HiFiSync (a home with HA only), the right half shows the player's
  own readings large (no drawing) *(author's call, from mockup B)*.
- A heading (the serif line) longer than two lines is not cut: it moves up one line at a time
  (1.5 s still, 0.45 s per step) until its last two lines show, which stay 2 s; its turn lasts that
  long when it is longer than the dwell, and the footer shows that time. Runs of spaces in model
  names show as one. *(Decided 2026-12-07 on the bench: a horizontal marquee cut letters at the
  edges and left the second line empty.)*

**States.**

| situation | screen |
|---|---|
| music plays | full brightness, both halves as above |
| nothing plays, someone on the sofa | dimmed (about 40 %), left half: the last album with "Last played", right half: the Room page with the listeners *(decided)* |
| nobody on the sofa | off |
| touch on a dimmed screen | full brightness for a moment *(author's call: 30 s)* |
| HA or Wi-Fi lost | last content, a small "offline" mark, then dim *(author's call)* |

## Touch *(decided: with volume)*

- Tap on the left half: play/pause. Swipe on the left half: previous/next track.
- Drag along the volume bar, or tap its ends (±1 on the player's 0-100 volume).
- **Volume guards** *(decided as proposed; values author's call, home-settable)*: one gesture
  changes volume by at most 10; a ceiling (default 60) above which only the remote raises it.
- Tap on the right half: next page or component without waiting.
- Local first, as the knob: the bar moves its own bar at once and sends an absolute value at most
  5 per second with a trailing final value; the next values from HA confirm or correct it.

## Listeners (the shared capability)

Inputs:

- the LD2450's targets (x, y in mm relative to the sensor, up to 3), from the bar's ESPHome node;
- the radar's pose in the room: x, y in metres in HiFiSync's room frame, and rotation, written once
  in the home's inputs *(decided: home config)*;
- the HiFiSync room (width, length, placements with `listening`) through the HiFiSync provider;
- the sofa zone: a rectangle around the listening placement, size in the home's inputs
  *(author's call)*.

Output: one entity, e.g. `sensor.<area>_listeners`: state = people in the sofa zone; attributes:
`people` `[{x_m, y_m, distance_to_spot_m}]` in room metres, `in_spot` count (within a radius of
the listening placement, default 0.5 m, author's call), `updated`. Rate-limited (author's call: at
most 2 updates per second). Without HiFiSync or without a pose, the count still works in radar
coordinates against a zone given in radar coordinates; the positions attribute is then absent.

Both screens only read this entity and convert metres to their pixels: the Ramka's Room page (JS,
on its 3D room) and the bar (LVGL, on the room image). Nothing is computed twice.

Presence for the screen state ("someone on the sofa") is this entity's state > 0, with a hold time
before off (author's call: 2 min).

## Integrations

| name | role |
|---|---|
| `esphome` | adopts the bar node |
| HiFiSync (`hifisync`, HACS, 0.2.0) | snapshot of the system and room through its local provider (`hass.data["hifisync"]["studio_snapshot_v1"](player)`, the same interface `domosenso_frame`'s `hifisync_bridge.py` uses, with the same sanitising and permission rules) |
| `domosenso_frame` (`domosenso-frame-ha`) | the bar's model builder, protocol handler and the listeners entity *(decided 2026-12-04)*: it already has the HiFiSync bridge with its sanitising and permissions and a radar setting, and the Ramka reads listeners from the same place. The bar is a new kind of endpoint beside the Frame app; Frame's own behaviour does not change |

## Protocol (bar, version 1)

Same shape as the knob's protocol v1 (SPEC-059), with the bar's content:

- Down, ESPHome API actions with one JSON string each: `bar_set_model` (strings, language, screen
  class, the System components with labels, roles and image URLs, the room with its transform and
  placements), `bar_set_values` (now-playing values: state, title, artist, album, service, cover
  URL, position, duration, position timestamp, volume 0-100, quality, source, details; amplifier
  readings; listeners), `bar_set_settings` (dim level, active brightness, hold times, volume step,
  per-gesture limit, ceiling, dwell), `bar_set_screen` (`on`, `dim`, `off`).
- Up, one event `esphome.bar_input` with `{bar, kind, target, value}`: `tap` (`play`, `next`,
  `prev`, `page`), `volume` (absolute 0-100, after the bar's local guards), `wake`.
- Images (cover, component drawings, room image) are fetched by the bar with `online_image` from
  HA URLs; PNG or JPEG at the size the bar asks for. The cover comes through HA's media proxy.
- Limits, size caps and versioning: as SPEC-059 (a model too large is refused, the previous one
  stays; a version mismatch shows "Update the integration").

The bar also takes the knob's protocol v2 additions as proposed in SPEC-059 (not yet approved
there): a `hello` event with the protocol version at boot and reconnect, after which HA sends the
model, settings and values; and a `screen` event when the screen goes off or comes back.

The bar's protocol has the knob's shape but is its own; `domosenso_knob` does not change.

## Firmware (0.1.0)

ESPHome 2026.9.1 (the pinned release), ESP-IDF. `mipi_dsi` model CUSTOM with the panel's init
sequence, rotation to 1920x480; LVGL; touch driver for the panel's controller; `ld2450` on a UART;
`esp32_hosted` for the C5; backlight PWM. Factory image for the first USB flash; OTA afterwards.
Flashing is a human step.

## Screen classes *(amendment 2026-12-05, approved 2026-12-06)*

**Rule** *(decided 2026-12-05)*: a further screen is added as **data**: a class descriptor and, for
a new device, its hardware file. Adding one must not need changes to the model builder, the
runtime, the panes or the protocol. Code changes are needed only for a new kind of renderer, a new
kind of transport or a new pane type, and each of those is added beside the existing ones without
changing them.

What is shared by every class:

1. **Model and values**: built once by `domosenso_frame` (`bar_model.build_model`,
   `build_values`). They already do not depend on the class or the transport; the one class-bound
   constant (`CLASS = 'bar-1920x480'` in `bar_model.py`) becomes the descriptor's id.
2. **Bar runtime**: screen state (on, dim, off), presence, volume guards and input handling, as in
   0.1.0, for every class. It hands model, values, settings and screen state to a **transport**
   and receives input from it. Transports: `esphome` (the 0.1.0 API actions and the
   `esphome.bar_input` event) and `websocket` (below). The guards apply whatever the transport.
3. **Pane types**, each implemented once per renderer and drawing into any rectangle it is given,
   not smaller than a minimum size it declares: `now-playing` (left half today), `hifisync` (the
   System and Room rotation, with listeners), `readings` (the player's own readings, the home
   without HiFiSync). The runtime picks `hifisync` or `readings` per snapshot, as 0.1.0 does.
4. **Tokens**: the palettes in "Portability layers" and one type scale.

What varies per class, a descriptor file. The descriptors are shared with SPEC-065
(`media-screen`), which already ships `classes/bar-1920x720.yaml` and `classes/bar-1920x480.yaml`
with the fields below; the music bar reads the same files and adds `panes`. Moving them to one
place both components read is the implementation's call:

```yaml
id: bar-1920x720
size: [1920, 720]          # landscape pixels as shown
renderer: web              # lvgl | web
input: touch               # touch | knob | none
diagonal_in: 12.3          # with size gives the pixel pitch
viewing_distance_m: [2, 3]
panes:
  - {type: now-playing, rect: [0, 0, 960, 720]}
  - {type: auto-right, rect: [960, 0, 960, 720]}   # hifisync or readings, chosen by the runtime
```

**Type scale from distance** *(author's call)*: text sizes are the bar's sizes multiplied by
`max(1, (d / d_bar) * (pitch_bar / pitch))`, where `d` is the far viewing distance and `pitch` the
pixel pitch in mm. The bar is the reference: 4 m, 0.113 mm. A descriptor may override the factor.
The 12.3" class (0.152 mm, 3 m) gets 1.0: the bar's pixel sizes already give letters about
35 % larger, seen from 25 % closer. SPEC-065 uses the same scale. The extra height of a 960x720 pane goes to the cover and the
drawings, not to the text. This replaces the "far layout variant" in Later.

**Renderers.**

- `lvgl`: the bar's ESPHome firmware (0.1.0). The descriptor's size, panes and scale become the
  firmware's substitutions. Another ESP32 panel is a new hardware file plus a descriptor.
- `web`: a Lovelace view rendered by `domosenso render` from the descriptor. The panes are the
  Ramka's existing cards: `now-playing-card` for `now-playing`, and the Ramka's HiFiSync music
  rotation (`cards/lib/hifisync-music.js`, with the listeners on the Room page) for `hifisync`.
  A small wrapper card places the panes by their rects, applies dim and off as an overlay, and sends
  taps and volume as bar input (below), so the guards hold on this class too. Each card takes a
  size from its rect; no card gets a class-specific branch.

**`websocket` transport** *(author's call)*: `domosenso_frame/bar/subscribe {bar}` streams the same
JSON documents as the ESPHome actions (`model`, `values`, `settings`, `screen`), and
`domosenso_frame/bar/input {bar, kind, target, value}` carries the same input as
`esphome.bar_input`. Access follows the integration's existing grants; a browser bar is a bar
entry with `transport: websocket`, without an ESPHome node.

**The 12.3" screen** (requested on the PR by a second home, 2026-12-05; built and running there,
SPEC-064):

| part | what | notes |
|---|---|---|
| panel | 12.3" IPS 1920x720, landscape, USB-C (DP alt mode) | confirmed by the home on the PR |
| touch | USB HID multitouch | confirmed by the home on the PR; senses no touch while the output is off (SPEC-064) |
| host | a Linux PC running SPEC-064 `screen-host` | cage and Chromium in kiosk mode, signed in as a dedicated HA user, showing the bar view (`KIOSK_URL` or the content list below) |
| place | 2-3 m from the sofa | — |

- Approaches for this class: **a Ramka web view in a kiosk browser** *(author's call)*. Rejected:
  the ESPHome firmware (no ESP32, the panel is a PC display); the Frame app (Android only); LVGL
  on Linux (would need its own HA client and token on the PC, the option B rejected for the bar).
- The bar view is a **content** in SPEC-065's screen content contract: it offers
  `sensor.<prefix>_screen_content` (`screen_content: 1`) with `classes` listing its web classes,
  so a `screen-host` shows it by choosing it in `input_select.<prefix>_content`, beside
  `media-screen` and the Ramka. The bar's web classes take any content whose `classes` include
  theirs (SPEC-065). On the LVGL bar the bar shows only its own panes.
- Presence: the home may have no radar. The runtime takes presence from a configured entity: the
  listeners sensor, any occupancy `binary_sensor`, or none. With none, the screen dims when nothing
  plays and goes off after the hold.
- Screen state on a `screen-host` *(author's call, answers SPEC-064 open question 4)*: the bar
  entry names the screen's `input_boolean.<prefix>`. The runtime's `off` writes it off and leaving
  `off` writes it on; `dim` stays an overlay in the page (the screen has no software dimming).
  `input_number.<prefix>_brightness` stays the home's setting, the runtime does not write it.
  Since the screen senses no touch while off, it wakes on presence or playback, not on a tap.
  Without a named helper (another browser screen), `off` is the overlay alone.
- Acceptance for the class: the descriptor alone produces the view (no code change between the bar
  and the 12.3" class beyond the web renderer and the transport); the four screens of "Screens"
  render at 1920x720 from recorded data; touch volume obeys the guards; readability check from
  3 m.

## Component drawings *(amendment 2026-12-10, approved 2026-12-10)*

The System page shows each component's drawing, as the Ramka's HiFiSync page does. Until now it
showed text only.

- **Source** *(decided 2026-12-10: "SVG z katalogu rysowane na pasku")*: HiFiSync publishes one
  drawing per catalog element as a public SVG at a stable URL, without a token, the same drawing the
  Ramka draws (`hifisync-context-drawings.js`). The SVG is self-contained (no CSS classes or
  variables, no external references), its strokes baked for a fixed box of about 470x400. URL
  pattern and the snapshot field that carries it: from the HiFiSync side session (pending).
- **Rendering:** the bar draws the SVG with LVGL's bundled ThorVG (`LV_USE_THORVG`,
  `_INTERNAL`, `VECTOR_GRAPHIC`, `CANVAS`, `FLOAT`, `MATRIX`) in its own task into an ARGB8888
  buffer in PSRAM, then swaps it into the page. Measured on the bench unit on 2026-12-07 with a
  throwaway probe: parse 27-38 ms, draw 70-90 ms per drawing, swap 0.8 ms; internal RAM peak about
  82 KB, all returned; PSRAM peak about 1.3 MB, no leak; flash about +495 KB (16 MB on the board).
- **Layout:** the copy column narrows to 400 px; the drawing sits right of it, where the Room page
  has its top view, and follows the page. A component without a drawing, a failed fetch, an SVG over
  the size cap or one that does not parse: the page as today, text only *(author's call)*.
- **Fetch** *(author's call)*: the bar fetches the URL itself over HTTP(S) and keeps each drawing in
  PSRAM for the life of the model; a new model drops drawings it no longer names. Size cap 64 KB per
  SVG *(author's call)*. No HA proxy: the drawings are public and the same for every home.
- **Protocol:** `bar_set_model` gains `drawing` (URL) per System component. Additive within v1;
  older firmware ignores it, so no version change.
- **Room:** stays the bar's own top view drawn from `widthM`, `lengthM` and placements. The room
  raster with a metre-to-pixel transform (Dependencies) is no longer needed.
- **Releases:** HiFiSync (catalog SVG), then `domosenso_frame` passes `drawing` (minor), then
  music-bar 0.2.0 (firmware). Each works without the next: no drawing means today's page.
- **Tests and acceptance:** `domosenso_frame` model tests for `drawing` present, absent and not a
  URL; firmware package test for the ThorVG flags; on the bench unit, a screenshot of every System
  page of the home's system with its drawing, one with an unreachable URL and one with a broken SVG
  (text-only page, no reset), and the heap after 30 minutes of rotation.
- **Parity:** the bar is adopted by the NAS HA only (decision 2 below); nothing for the tablet.

## Dependencies

- **SPEC-064 `screen-host`** (merged): the Linux screen device for the 12.3" class; provides
  `input_boolean.<prefix>` (power), `input_number.<prefix>_brightness` and the content list.
- **SPEC-065 `media-screen`** (merged): the screen content contract version 1 and the shared class
  descriptors. Its open question 1 (one line of text on 1920x480 at 4 m) *(author's call)*: its
  web layouts drop what they mark optional, as SPEC-065 proposes; the LVGL bar keeps its own panes
  and does not run media-screen.
- **HiFiSync images for screens without a browser** (side session "HiFiSync: rysunki sprzętu dla
  ekranów bez przeglądarki", in the `hifisync` repository): component drawings and the room as
  raster images (PNG/JPEG) at requested sizes, stored by HiFiSync for this purpose, plus for the
  room a top view (or a projection with a stated transform) with the metre-to-pixel mapping in
  metadata so a device can place a point (x_m, y_m). The bar's System and Room pages wait on it; until
  then the right half runs without drawings (the "HA only" layout).
- *(Superseded for component drawings by "Component drawings", 2026-12-10: SVG, not raster, and no
  room image.)*
- **0.1.0 does not wait for the images** *(author's call)*: it ships with the "HA only" right half
  plus the Room page drawn by the bar from the snapshot's numbers (room outline, placements,
  listeners) as simple shapes; the HiFiSync images replace them in a later release once their
  contract (endpoint, requested size, transform, how a device fetches them through HA) exists.
- **Room frame:** the snapshot's room carries `widthM`, `lengthM` and placements `xM` in [0,
  widthM], `yM` in [0, lengthM] (HiFiSync integration `core.py`); the Ramka's Room page reads `yM`
  as the distance from the front wall. The radar pose is written in this frame. Origin corner and
  axis direction are to be confirmed against HiFiSync's room editor before the pose is entered.
- **HiFiSync snapshot expiry:** the snapshot expires at most 1 h after validation; the bar shows the
  "HA only" right half while it is absent or expired.

## Inputs (home)

The player entity; quality, source and details sensors; per-component entity bindings for live
readings (at least the amplifier); the radar's pose and the sofa zone; volume ceiling and gesture
limit; language. A home's own values stay in its instance repository, not here.

## Tests and acceptance

- Bring-up on the bench, in this order, each a go/no-go recorded in the home's journal: chip
  revision read with `esptool`; the panel shows a test pattern through `mipi_dsi` CUSTOM; touch
  reports points; the C5 joins Wi-Fi in ESPHome; the LD2450 reports targets.
- The integration: model and values from a recorded snapshot and fake player states (unit tests,
  as `domosenso_knob`'s); listeners against fixed radar targets, pose and room (unit tests: a person
  at the spot, two on the sofa, one outside the zone).
- **Readability from the sofa** at the chosen place: title and artist readable, volume readable;
  record which elements are not. Failing → another place first.
- Radar at the chosen place counts 0, 1, 2 and 3 seated people correctly over a test evening;
  record misses (low furniture between the sofa and the floor-level radar).
- The Ramka's Room page shows the same dots as the bar for the same moment.
- Parity: the bar talks to the NAS HA, where the amplifier is. The standalone tablet has no
  listeners until it has its own radar (intentional gap, see Decisions closed).

## Risks

| risk | effect | check |
|---|---|---|
| P4 revision (needs v3 for this panel per the purchase research) | panel may not run; below v3 the board is replaced, no ESP-IDF workaround *(author's call)* | `esptool` chip id |
| C5 as ESP-Hosted coprocessor in ESPHome 2026.9.1 | no Wi-Fi → a second (Ethernet) cable or ESP-IDF code | bench step 4 |
| panel init (OTA7290B or the actual IC) in `mipi_dsi` CUSTOM; lane count | no picture | bench step 2, vendor BSP as reference |
| touch controller (Goodix? address?) | no touch → view-only bar | bench step 3 |
| LVGL frame rate at 1920x480 with the progress bar and rotation | stutter | measure on the bench |
| LD2450 at floor level, low furniture in between | miscounts | test evening |
| HiFiSync raster images and room transform | right half without drawings | the HiFiSync side session |
| a nearby heat source | PETG/ASA enclosure, moved when burning | — |

## Enclosure *(author's call, confirmed in conversation)*

Printed in PETG or ASA: a free-standing stand with the screen tilted back about 20-25° (it sits
below eye line), the board and radar in the base, the radar facing the sofa tilted up about
10-15°, the C5 antenna outside the metal and away from heat, one USB-C entry at the back.

## Later (not in 0.1.0)

- Narrow the System page to the gear in the active signal path, once HiFiSync records signal paths
  and can map the amplifier's active input (`media_player` attribute `source`) to components.
- The board's speaker for confirmation sounds.

## Decisions closed after the first draft

1. **Where the HA side lives** *(decided 2026-12-04)*: in `domosenso_frame`, not in a new
   integration and not in `domosenso_knob` (another author's repository).
2. **Standalone tablet parity** *(decided 2026-12-04)*: the radar is on the bar's node and only the
   NAS HA adopts it (two HAs on one node would run every touch twice). The standalone tablet does
   not show listeners until it has its own radar. This is an intentional gap, recorded in the home's
   rollout record with this decision.
