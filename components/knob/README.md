# knob

A handheld round controller driven by Home Assistant (SPEC-059): a rotary knob around a 360x360
round touch screen, a haptic motor and an LED ring, for the sofa table or a stand. It is **a remote
for one room**: the Home Assistant area its device is in. Turn it for the volume or the brightness
without looking; hold it for the launcher of its apps (Shortcuts, Media, Light, Home); look at the
launcher's centre for the room's temperature, air and what plays.

The firmware is fixed and knows kinds of view (the launcher, the apps Shortcuts, Media, Light,
Room and Home, the wheels). The room's player, light, scenes, sensors and shortcuts, and the other
rooms Home shows, arrive from Home Assistant as data, built by the `domosenso_knob` integration
(https://github.com/docere-priv/domosenso-knob). A new area needs no firmware build.

Built so far: the launcher of apps with one gesture grammar (SPEC-059 amendment 19, proposed; it
replaces 0.1.0's menu of four modes), the input and scene wheels, the shortcuts with their icons,
the settings dashboard with its card, the integration's per-room store and the radar link. It is
tested with one knob in one home.

## What you need

- **The board:** a Guition JC3636K718C, sold as a "1.85-inch knob screen" (ESP32-S3, 16 MB flash,
  round ST77916 display, CST816 touch, a detent knob, a WS2812 ring of 12 LEDs, a DRV2605L haptic
  motor, a Li-ion battery with a power switch). Parts, pins and quirks:
  [devices/guition-jc3636k718c.md](../../devices/guition-jc3636k718c.md). It is the only board of
  0.1.0.
- **Home Assistant 2026.9 or newer**, Container or Home Assistant OS, with the ESPHome integration
  and HACS.
- **A computer with `uv`** for the ESPHome CLI (`uvx esphome@2026.9.1`) and `esptool`, a USB-C data
  cable, and a clone of this catalog for the first flash.
- A charger or stand: Wi-Fi is always on, so a battery lasts hours, not days.

## The board in brief

- **Download mode.** The power switch is the only power cycle: switch off, hold BOOT, switch on,
  release BOOT. The USB-Serial/JTAG port then shows up (`/dev/cu.usbmodem…` on macOS,
  `/dev/ttyACM…` on Linux).
- **The encoder is two switches, not a quadrature encoder, and has no press.** Each detent gives one
  short pulse on GPIO1 (clockwise) or GPIO2 (anticlockwise), active low. The firmware counts them
  with its own interrupt component `knob_encoder`, a pulse-length decoder ("Measured" below);
  ESPHome's `rotary_encoder` misreads them, and polled `gpio` binary sensors lose steps while the
  display redraws. A tap on the screen is the press.
- **GPIO0 is BOOT and the LED ring's data line.** ESPHome warns about the strapping pin; the
  firmware sets `ignore_strapping_warning`. The ring stays dark while the board resets, which is
  harmless.

## Install

`domosenso` does steps 1 and 7 (`add` writes the inputs and the device file, `render` and `deploy`
the dashboard and card). A person does steps 2-6 once per knob: the backup, the flashes, the
adoption and the integration (`domosenso status` lists what is open as `integration ... (manual)`
and `esphome-secret ...` lines), and adds the dashboard entry in step 7. An agent prepares the
commands and checks the result (skill `add-component`).

### 1. Add the component

```bash
domosenso add knob@0.1.0
```

`add` writes `domosenso/knob.inputs.yaml` with one input, `nodes`: one entry per knob,
`{name, friendly_name?, area?}` (`name` is the ESPHome node name, `area` the Home Assistant area the
device sits in: the knob's room). It then writes each knob's device file once, `<esphome_dir>/<name>.yaml`, which is
the home's from then on. The device file reads `wifi_ssid`, `wifi_password` and
`api_encryption_key` from the home's ESPHome `secrets.yaml` (2.4 GHz Wi-Fi; an API key from
`openssl rand -base64 32`).

With home inputs (`domosenso.yaml` `home_inputs`), `render` also writes `packages/knob.yaml`: the
template sensor `sensor.knob_home_rooms`, whose state is the number of rooms and whose attribute
`rooms` is the home inputs' rooms list. The integration reads it when it exists, for the rooms'
order and each room's player, lights and climate sensors, with Home Assistant's other areas after
them; without it, Home Assistant's areas in registry order, each with its first player. A home whose player has no area, or whose area holds
several players, wants the home inputs (or the player setting on the card).

### 2. Back up the factory firmware

The first flash replaces the vendor's firmware as a whole, with the component's own 16 MB partition
table. Read the full flash before it, so the board can go back:

```bash
# Download mode first (above). <port> is the board's USB port.
uvx esptool --chip esp32s3 --port <port> flash-id          # expect 16MB
uvx esptool --chip esp32s3 --port <port> read-flash 0 0x1000000 jc3636k718c-factory.bin
```

Keep the 16 MB file somewhere that is backed up, outside any repository.

### 3. The first flash, over USB: the factory image

From a catalog checkout at the component's tag (`git checkout knob/0.1.0`), in download mode:

```bash
uvx --from esphome==2026.9.1 esphome run components/knob/esphome/knob.factory.yaml --device <port>
```

The factory image is the knob firmware plus Improv over USB serial and a fallback access point. Give
it the Wi-Fi: open https://web.esphome.io with the knob on USB and choose *Connect* → the Wi-Fi, or
join the knob's own access point (`knob-<mac>`) and pick the network in its captive portal. The node
is then `knob-<mac>.local` on the network.

### 4. The device file, over the air, at once

The factory image has an open fallback access point and OTA without a password; the device file
has neither. Flash it right after provisioning, from `<esphome_dir>`:

```bash
uvx esphome@2026.9.1 config <name>.yaml
uvx esphome@2026.9.1 run <name>.yaml --device knob-<mac>.local   # or the knob's IP address
```

Every later firmware goes the same way, over the air, to `<name>.local`. The device file pulls the
firmware as a remote package at the component's tag
(`github://zerostorypoints/domosenso/components/knob/esphome/knob.yaml@knob/0.1.0`); a new
component version is a new tag in that line and a new flash.

### 5. Adopt the knob in ESPHome

Settings → Devices & services → Discovered → ESPHome → the knob, with the API key from the home's
`secrets.yaml`. **"Allow the device to perform Home Assistant actions" is not needed; leave it
off.** Home Assistant 2026.9's ESPHome integration fires the knob's `esphome.knob_input` events
without it, and Home Assistant calling the knob's own actions (`knob_set_model` and the others)
never needs it. Reserve the knob's address in the router.

### 6. Install the integration through HACS

`domosenso_knob` lives in its own repository, https://github.com/docere-priv/domosenso-knob:

1. HACS → ⋮ → Custom repositories → `https://github.com/docere-priv/domosenso-knob`, type
   **Integration** → Add. Then find **Domosenso Knob** in HACS, Download, the version this
   component's `UPGRADE.md` pairs with the firmware (0.1.0 for knob 0.1.0).
   Without HACS: copy `custom_components/domosenso_knob/` of that release into the configuration's
   `custom_components/`.
2. Restart Home Assistant.
3. Settings → Devices & services → Add integration → **Domosenso Knob**, and pick the knob: the list
   shows the ESPHome devices of project `domosenso.knob`. One entry per knob.

Within a few seconds the knob leaves "Waiting for Home Assistant" and shows the launcher. Assign
the knob's device to its room (the device page → Area): without an area the knob shows Home only.

### 7. Register the settings dashboard

`domosenso render` writes `dashboards/knob-settings.<lang>.yaml` (one per language of the
component) and installs the card `custom:knob-settings-card` under
`www/domosenso/knob/<version>/` with its Lovelace resource. Add each file to the
`lovelace: dashboards:` of `configuration.yaml` (`domosenso status` prints
`missing-dashboard-entry` until it is there), for admins only, since the integration's settings
commands are:

```yaml
knob-settings:
  mode: yaml
  title: Knob settings
  icon: mdi:knob
  filename: dashboards/knob-settings.en.yaml
  show_in_sidebar: true
  require_admin: true
```

Then `domosenso deploy` (plan first, the owner's yes) restarts Home Assistant once.

### Check that it works

- `domosenso status`: the component locked, no `unclassified` line, the manual lines dealt with.
- The knob's device page shows the five numbers and the start view, `sensor.<knob>_battery`,
  `binary_sensor.<knob>_on_charger`, `binary_sensor.<knob>_probably_full`,
  `binary_sensor.<knob>_battery_low` and `sensor.<knob>_battery_voltage`. (Before this release
  the charger state was `binary_sensor.<knob>_charging`; an automation on it needs the new id.)
- On the knob: hold for the launcher, with the room's name in the centre; in Media the volume follows
  a turn on the player; a shortcut added on the settings card appears in Shortcuts within a second
  or two.
- The knob's log (`uvx esphome@2026.9.1 logs <name>.yaml`) shows each model it gets
  (`set_model: <n> bytes`) and every event it sends.

## Using the knob

The knob is about its own room. Its **launcher** holds the room's apps; an app may have several
**subpages**; a **wheel** (inputs, scenes) opens over an app for a moment. Nothing is deeper.

| gesture | always means |
|---|---|
| hold, anywhere | the launcher |
| swipe ↓ | one level up: a wheel → its app, an app → the launcher, the launcher → back to the app it came from (nothing, when the launcher was the start view) |
| swipe ← → | the previous / next subpage of the app; only Home has several today |
| turn | the app's value (Media: the volume, Light: the brightness); in Room and Home, the next subpage; the highlight in the launcher, Shortcuts and a wheel |
| tap | the app's main action, or the highlighted entry |
| swipe ↑ | nothing, on purpose |

**The launcher.** Shortcuts at 12 o'clock, then clockwise Media, Light and Home. An app with
nothing behind it is not drawn (Media without a player in the room, Light without a light,
Shortcuts without one), and the rest spread evenly. Each entry shows a live state: ♪ and the
title while the room's player plays, the light's brightness or "Off", the number of shortcuts.
Turn to highlight, tap to open. The centre shows the room's status: its name, the temperature,
the air level as a coloured dot, what plays; a tap on it opens **Room** when the room has
Climate & air readings, and does nothing otherwise. To reach Shortcuts without looking at the ring, hold, then tap the entry at 12 o'clock.

**The apps.** Each has an icon and a colour; the header shows them, the value arc and the dots take
the colour, and the dots count the app's subpages (hidden when there is one).

- **Shortcuts:** the room's quick actions, then the apartment's, as a wheel list. Turn to
  highlight, tap to run; one marked "ask before starting" wants a second tap. An automation runs
  with its conditions. Its icon is drawn when it is in the knob's icon set, else a generic one.
- **Media:** the room's own player only, even when another room plays: the title, the source, the
  volume. Tap previous, play-pause or next; **a tap on the source line (ending in ▼) opens the
  input wheel**.
- **Light:** the room's light: the brightness (a Hue room group dims only the lamps that are on, so
  a scene keeps its balance); **a tap opens the scene wheel**.
- **Room:** the room's Climate & air: the air's verdict "● Good / Fair / Poor", the temperature, the
  humidity, the air readings each with a dot in its level's colour. The levels are climate-air's
  thresholds (its helpers), as Pocket and the Ramka judge them; without them no colours.
- **Home:** read only. The apartment's overview (temperature, CO2, air, what plays where), then
  each other room's summary: "22.1° · ● Air fair" and, while something plays, "<title> · ☀ 60 %".
  Home is the only place other rooms appear.

**No area.** A knob whose device has no area shows Home only, and the launcher's centre says
"Assign the knob to an area in Home Assistant".

**The wheel** (inputs and scenes): a highlight band, ✓ on the current entry, "n / total", a scroll
rail; turn to choose, tap to select, swipe ↓ to leave. The list wraps.

**The ring and haptics.** The ring shows the value while turning and goes out 2 s after the last
step; on USB it breathes dim, unplugged it shows the battery's level for a moment. The knob clicks
mechanically per detent; the motor pulses only at either end of a range and when an action runs.

## Display and power

- **Three display states**, to save the battery: active, dimmed after *Dim after* seconds without a
  touch or turn (to *Dim level*), off after *Off after* seconds (default 60, 0 = never). An *Off
  after* at or below *Dim after* skips the dimmed state. From dimmed or off, a touch only wakes the
  screen and a turn acts at once (the volume, blind), while connected; after Wi-Fi was off it
  acts only once Home Assistant is back. After a wake the knob opens the *Start view*: Last used
  (the app used last), the Launcher, or an app; an app the room lacks opens the launcher.
  While off the LED ring stays dark, except its dim breath on USB and the short battery arc on
  unplugging. With the radar link on, a presence sensor also switches the screen on and off.
- **Wi-Fi off after inactivity:** after *Wi-Fi off after* minutes without a touch or turn (default
  60, 0 = never) the knob switches Wi-Fi off; Home Assistant shows it disconnected, which is
  expected. Any touch or turn switches Wi-Fi on; the knob shows "Connecting…" until Home Assistant
  is back (a few seconds), then gets its model, settings and values again. **Until then the
  controls are blocked**: turning, play/pause, a wheel's selection and shortcuts do nothing
  (the value does not move), and they unlock once the view shows Home Assistant's state again; the
  launcher, the apps' subpages and swipes work meanwhile. The same holds whenever the knob is offline. Wi-Fi goes
  off only by this timer: a slow reconnect keeps trying and shows "Connecting…" until connected.
  **On the charger Wi-Fi stays on**: while the knob is on the charger (below), the timer does not switch Wi-Fi off, and plugging in switches it back on if it was
  off; the minutes count again from the moment the knob leaves the charger. While Wi-Fi is off
  the radar link cannot wake the knob. Wi-Fi stays on during an OTA; touch the knob before an OTA or `esphome logs` if it has been
  idle for a long time.
- **What the knob can know about its battery.** Very little, honestly. Its only battery input is
  the system rail after the power switch (GPIO6, halved), not the cell: on USB the charger
  regulates that rail to its own level (about 4.4 V, 4.22 V seen with a near-full cell), so the
  knob cannot see whether the cell is charging, in its last phase or full; the charger's status
  line drives only its LED. On battery the rail is the cell under the knob's load, which sags
  20-60 mV with the screen and Wi-Fi (several percent in the curve's flat middle; inference). So
  the knob says "On charger", never "charging", and "Probably full" only as a time estimate; the
  percentage is good to about ±10 % (inference, the curve is not calibrated for this cell). Real
  sensing needs hardware (the charger's status line on a free GPIO, or a fuel gauge on the cell):
  see the board's note, `devices/guition-jc3636k718c.md`.
- **Battery.** Home Assistant gets four entities:
  - **Battery** (%): the trusted percentage below; unknown on the charger, and until the first
    sample.
  - **On charger** (`device_class: battery_charging`): on USB, or the rail rising on battery.
    - On USB: the rail at 4.20 V or more on three readings in a row (15 s), off below 4.19 V on two
      in a row (10 s); the first reading at boot decides alone.
    - The rail rising: at least 20 mV in each of two 2-minute windows with no screen or Wi-Fi
      change from 5 minutes before them (a charger with a flat cell, below 4.20 V).
    - **Blind spot:** a just-charged cell can stay at 4.19 V or more on battery for a while after
      unplugging (inference); until it sags below, the knob still reads as on the charger, and a
      boot in that state reads as USB. A near-full cell on USB can also read just above 4.20 V, so
      the margin is about 20 mV.
  - **Probably full**: on the charger 3 hours without a break (an estimate for a cell of up to
    about 1000 mAh at the charger's ~0.45 A; inference); off when the knob leaves the charger.
  - **Battery low**: at 20 %, until the charger is seen or the percentage exceeds 30 % (notify a
    phone from it).

  The launcher shows the battery and its percentage at its top edge; on the charger the charger
  glyph alone, and the full-battery glyph once probably full. When low the mark is red on every
  screen.
  - **The percentage is sampled in one load state.** Only while the screen is dimmed or off and
    the radio quiet (no event sent, no push received, no screen or Wi-Fi change for 10 s) does
    the knob take the curve at the mean of that stretch's readings (up to the last minute, at
    least 15 s); between samples it holds. On battery it only falls. On the charger nothing is
    estimated. After unplugging, the last percentage from before the charge (unknown if there was
    none) is held for 10 minutes while the cell's surface charge settles; the next sample then
    replaces it, also upwards only after a real charge (on USB for 30 minutes or more, or the rail
    at 4.15 V while rising), and otherwise only lowers it. Near empty (a loaded reading at 10 % or
    less) it falls at once, so the power-down also comes during a long session. Low and the
    power-down use this same percentage.
  - **Power-down.** At 10 % or less for 30 s, off the charger, the knob shows "Connect the charger"
    for 10 s (turns and touches do nothing), then turns the ring and the backlight off, sends the
    display to sleep (DISPOFF, SLPIN), puts the haptic driver in standby, holds its outputs
    (backlight low, the display's and the touch controller's reset high; not the ring's data
    line GPIO0, a strapping pin that held low at a wake risks download mode, so a stray LED
    flash from a floating line is possible) and
    sleeps. A turn (GPIO1, GPIO2) or a touch (the touch interrupt, GPIO7) wakes it; a wake line
    already low is left out of that sleep. Woken and still at 10 % or less, it shows the message
    without starting Wi-Fi and watches the rail for 90 s: USB, or the rail rising (from 10 s
    after the wake, the median of three readings at least 30 mV above its lowest since, four
    readings in a row: a charger on a flat cell), starts it as usual and counts as on the charger;
    otherwise it sleeps again. To revive an empty knob, plug in
    the charger and touch or turn it.
  - **The sleep is not off.** The rail stays on: the 12 WS2812s draw about 0.3-1 mA each even
    when dark, the rail divider about 0.2 mA, so the sleep current is an estimate of 4-13 mA. It
    has **not been measured**; measure it before relying on it. Do not count on a cell
    protection circuit either: on 2026-11-29 the rail reached 2.56 V. A knob left empty drains
    the cell further in its sleep: charge it, or switch it off with the power switch.
- **Settings live in Home Assistant**, not on the knob: after a reboot without Home Assistant the
  firmware's defaults apply (dim after 20 s, off after 60 s, Wi-Fi off after 60 min) until it
  connects.
- **Bluetooth is disabled** in the firmware (`CONFIG_BT_ENABLED: n`); nothing uses it.
- **Dim level:** 1 % is the lowest backlight, a 0.3 % duty (the LEDC runs at
  20 kHz with 11 bits, 0.05 % per step), accepted on the unit. To try another duty, call
  `esphome.<node>_knob_set_screen` with `mode: duty:<per mille>` from Developer Tools (for example
  `duty:3` = 0.3 %); it holds 60 s or until the next input.

## Settings

Everything is in Home Assistant, on the **Knob settings** dashboard: one card,
`custom:knob-settings-card` (`entry_id` optional: without it, the one loaded knob; with two knobs,
give each card its `entry_id`; `lang` from the render). Its groups, in the order of the knob's own
priorities:

- **This knob's room** ("This knob's room: Lounge"): the area of the knob's device. Its views
  (Media, Light, Climate & air) decide the launcher's apps; then its media player (Default: the
  home's rooms sensor, else the area's own) and its favourite scenes in order (none chosen: all of
  the area's scenes, up to 24). Without an area, the card says to assign one and links to the
  device's page.
- **Shortcuts:** the room's quick actions, then the apartment's, up to 12 each: one of the home's
  own automations, scripts, scenes, buttons or input buttons, with a label, an icon and "ask before
  starting". Each row says whether the knob draws its icon ("Drawn on the knob") or "Shown as a
  generic icon": the knob draws a fixed set of Material Design Icons (`icons.yaml`), any other as
  `mdi:gesture-tap`. An automation runs with its conditions. One Home Assistant no longer has is
  marked *not found* and skipped.
- **Home:** the other rooms, in the order Home shows them after the apartment's overview: shown or
  hidden, up / down, their views (what each summary shows; a room with no view is not on Home) and
  their player.
- **Radar link:** a presence sensor switches the screen on and off; an unavailable sensor never
  switches it off. Off: the screen only dims.
- **Screen and steps:** the start view, chosen on the card with the apps' names (Home Assistant's
  own dialog shows its raw values, such as `app:media`), and the integration's numbers on the
  knob's device, each row opening Home Assistant's more-info:

  | entity | what | range | default |
  |---|---|---|---|
  | `number.<knob>_dim_after` | seconds without a touch or turn before the screen dims | 5-600 s | 20 |
  | `number.<knob>_off_after` | seconds without a touch or turn before the screen goes off; 0 = never | 0-3600 s, step 5 | 60 |
  | `number.<knob>_wi_fi_off_after` | minutes without a touch or turn before Wi-Fi goes off; 0 = never | 0-1440 min, step 5 | 60 |
  | `number.<knob>_dim_level` | the dimmed backlight, mapped onto its visible range | 1-50 % | 10 |
  | `number.<knob>_active_brightness` | the backlight while in use | 10-100 % | 40 |
  | `number.<knob>_volume_step` | volume per detent | 1-20 % | 1 |
  | `number.<knob>_brightness_step` | brightness per detent | 1-25 % | 5 |
  | `select.<knob>_start_view` | the screen after a wake: `last` (Last used), `launcher`, or an app the room has (`app:shortcuts`, `app:media`, `app:light`, `app:room`, `app:home`); an unknown value reads as `last`, an app the room lacks opens the launcher | | Last used |

  Home Assistant names them after the device, so a knob in an area may get the area's name in
  front (`number.living_room_knob_dim_after`).

A change reaches the knob at once, or on its next connect. The settings are kept in
`.storage/domosenso_knob.<entry_id>` and in the config entry's options; they survive a restart and
an integration update.

## Measured

From the first unit (2026-11-28):

- **Encoder.** One active-low pulse per detent on the line of the turn's direction, 3.9-80 ms long;
  the other line shows glitches shorter than 30 us. The `knob_encoder` pulse-length decoder
  (`min_pulse` 1 ms) counted 1..10, 1..20 and 1..50 detents and back to 0 with no wrong step,
  including fast turns. A polled `gpio` binary sensor lost steps while the display redrew.
- **Battery rail.** 4.39-4.41 V on USB, 4.22 V on USB with a near-full cell, 4.06 V on the
  battery; the knob treats a rail at 4.20 V or more (sustained) as USB. The charger's status line
  is not readable, so there is no real "charging" or "full" state.
- **Backlight.** The lowest level is a 0.3 % duty, accepted on the unit 2026-11-29. The backlight light has no
  gamma (`gamma_correct: 1.0`): with ESPHome's default 2.8 a dim level of 10 % was a 0.16 % duty and
  the screen went dark. knob_ui maps levels 1-100 % onto the duties from `BACKLIGHT_MIN_DUTY`
  (knob_ui.h, 0.3 %) to 100 %; the lowest visible duty was found with
  `tools/knob_probe.py --duty-sweep` in the integration's repository (`knob_set_screen` mode
  `duty:<per mille>`, a development mode the integration never sends; it ends by itself after
  60 s).

Not measured yet: the latency of blind volume, from the detent to the player (the knob sends at
most 5 values a second, the last one trailing, and applies the value on its screen at once).

## Troubleshooting

| what you see | why, and what to do |
|---|---|
| no USB port shows up | the board is not in download mode: power switch off, hold BOOT, switch on, release. Use a data cable. |
| OTA fails with `No route to host` on macOS while ping works | macOS Local Network privacy blocks the Python that `uvx esphome` runs: allow the terminal app in System Settings → Privacy & Security → Local Network, then run it again from that terminal. A Python started over SSH cannot get the permission: run it locally, or relay the OTA port (3232) through `/usr/bin/nc` on 127.0.0.1. Or flash over USB. |
| "Knob" on the screen | not connected to Home Assistant: the node is not adopted, or Home Assistant is down. The knob sends nothing while offline. |
| "Waiting for Home Assistant" | connected, but no model: `domosenso_knob` is not added for this knob, or its release predates `hello` (reload its entry after a reboot). |
| the launcher shows Home only, "Assign the knob to an area" in the centre | the knob's device has no area: set it on the device page (the settings card links there). |
| Media or Light is missing from the launcher | the room has no player or no light, or its view is off on the settings card ("This knob's room"). |
| "Update the integration (model vN, knob vM)" | firmware and integration speak different protocol versions: install the `domosenso_knob` release `UPGRADE.md` pairs with this firmware. |
| "Update the integration (model v2, knob v1)" during an update, although the firmware is the one behind | the knob is still on the old (v1) firmware and the new integration is installed: flash the knob's firmware. |
| a turn in Media changes the wrong player | Media follows the room's own player only: the area holds several players, or the player has no area. Give the home inputs' room its `media`, or choose the room's player on the settings card. |
| an input is missing from the wheel | the wheel lists the player's `source_list`, the first 8. |
| a scene is missing from the wheel | the wheel lists the scenes assigned to the area (or the home inputs' room), up to 24: assign the scene to the area, or choose the favourite scenes and their order on the card. |
| the screen goes dark instead of dim | raise *Dim level* (1 % is a 0.3 % duty, Measured). |

**Restore the factory firmware**, in download mode:

```bash
uvx esptool --chip esp32s3 --port <port> write-flash 0 jc3636k718c-factory.bin
```

Then switch the board off and on. Remove the knob's ESPHome device and the `domosenso_knob` entry in
Home Assistant afterwards.

## Protocol v2

The firmware and the integration agree on SPEC-059's protocol and nothing else: four ESPHome API
actions down (`<node>_knob_set_model`, `_knob_set_values`, `_knob_set_settings`,
`_knob_set_screen`) and one event up, `esphome.knob_input`
(`{knob, area, view, kind, target, value}`). Version 2 (SPEC-059 amendment 19) keeps v1's
transport and scopes the model to the knob's room: `{v: 2, lang, strings, room, apps, media?,
light?, shortcuts?, home}`, `room` null when the knob's device has no area. There is no v1
compatibility: a knob whose firmware and integration disagree shows "Update the integration".

`kind` is `turn`, `tap`, `action`, `focus` or `hello`. The knob sends `hello` (area and view
empty, `target` its protocol version, `"2"`) once on every Home Assistant connection: after a
reboot, a Wi-Fi-off wake or a dropped connection; the integration answers with the model, the
settings and the values. Home Assistant's ESPHome integration keeps a device with `deep_sleep:`
available across a disconnect, so the knob's entities alone do not show a reconnect.
5 s after connecting the knob says hello again, always (a knob that reconnects without a reboot
keeps its old model, so a lost first hello would otherwise go unnoticed); without a model it
then repeats every 30 s, at most 10 times.

The firmware draws at most 24 shortcuts (the room's 12, then the apartment's 12), 16 Home entries
(the overview and 15 rooms), 24 scenes and 8 inputs, and 48 characters per label (an input's name
arrives whole, for `select_source`, and is cut for display), and takes a model of at most 32768
bytes: a larger one is refused and the previous one kept (above 24576 bytes it logs a warning). The
integration measures the model before sending it and, above 32768 bytes, cuts scenes, then inputs,
until it fits.
