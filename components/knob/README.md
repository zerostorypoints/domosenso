# knob

A handheld round controller driven by Home Assistant (SPEC-059): a rotary knob around a 360x360
round touch screen, a haptic motor and an LED ring, for the sofa table or a stand. It is **a remote
for one room**: the Home Assistant area its device is in. Turn it for the volume or the brightness
without looking. Hold it for the launcher of its apps: Shortcuts, Media, Light, Room, Screen and Home.

The firmware is fixed and knows kinds of view: the launcher, the six apps and their subpages, the
wheels. The room's player, lights, zones, scenes, sensors and shortcuts, and the other rooms Home
shows, arrive from Home Assistant as data. The `domosenso_knob` integration builds them
(https://github.com/docere-priv/domosenso-knob). A new area needs no firmware build.

In 0.2.0 (SPEC-059 amendments 19 to 26; they replace the design of 0.1.0): the
launcher with a live preview of the highlighted app, one gesture grammar, Media with Controls, Now
playing and Sound, Light as the room's light and its zones, Room as Climate and Air quality, the
shortcuts with their icons, a battery indicator with a clean power-down, protocol v2 with `hello`,
the settings card with zones and the scene when turning on, the integration's per-room store and
the radar link. It is tested with one knob in one home.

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
- A charger or stand: the battery lasts hours, not days. On the charger Wi-Fi stays on.

## The board in brief

- **Download mode.** The power switch is the only power cycle: switch off, hold BOOT, switch on,
  release BOOT. The USB-Serial/JTAG port then shows up (`/dev/cu.usbmodem…` on macOS,
  `/dev/ttyACM…` on Linux). After a backup or a flash over USB the board stays in download mode with
  a dark screen: switch it off and on, without BOOT, to start the firmware.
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
domosenso add knob@0.2.0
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

From a catalog checkout at the component's tag (`git checkout knob/0.2.0`), in download mode:

```bash
uvx --from esphome==2026.9.1 esphome run components/knob/esphome/knob.factory.yaml --device <port>
```

When it ends (`Successfully uploaded program`, then no log lines), stop it with Ctrl+C and switch the
board off and on. The screen shows "Knob". Go on to step 4 with the knob still on USB; it needs no
Wi-Fi yet, the device file brings the home's.

The factory image is the knob firmware plus Improv over USB serial and a fallback access point. To try
the board before the home has a device file, give it the Wi-Fi: open https://web.esphome.io with the
knob on USB and choose *Connect* → the Wi-Fi (never *Install* or *Prepare for first use*, which flash
another firmware), or join the knob's own access point (`knob-<mac>`) and pick the network in its
captive portal. The node is then `knob-<mac>.local` on the network.

### 4. The device file, over USB, at once

The factory image has an open fallback access point and OTA without a password; the device file
has neither. Flash it right after the factory image, over USB too, from `<esphome_dir>`:

```bash
uvx esphome@2026.9.1 config <name>.yaml
uvx esphome@2026.9.1 run <name>.yaml --device <port>
```

Then switch the board off and on again. With the firmware running it took this flash without BOOT (one
unit, 2026-12-12); if the port does not answer, use download mode.

This flash cannot go over the air: the device file encrypts OTA with the API key, the factory image has
no key to offer, and ESPHome refuses to send the firmware in plaintext.

Every later firmware goes over the air, to `<name>.local`. The device file pulls the
firmware as a remote package at the component's tag
(`github://zerostorypoints/domosenso/components/knob/esphome/knob.yaml@knob/0.2.0`); a new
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
   component's `UPGRADE.md` pairs with the firmware (0.2.0 for knob 0.2.0).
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
- The knob's device page shows the five numbers and the start view, and the firmware's own
  entities: `sensor.<knob>_battery`, `binary_sensor.<knob>_on_charger`,
  `binary_sensor.<knob>_probably_full`, `binary_sensor.<knob>_battery_low` and
  `sensor.<knob>_battery_voltage`. (Before this release the charger state was
  `binary_sensor.<knob>_charging`; an automation on it needs the new id.)
- On the knob: hold for the launcher. Turn, and the centre shows the highlighted app's preview. In
  Media a turn moves the room player's volume. A shortcut added on the settings card appears in
  Shortcuts within a second or two.
- The knob's log (`uvx esphome@2026.9.1 logs <name>.yaml`) shows each model it gets
  (`set_model: <n> bytes`), every event it sends, and `hello` on each connection.

## Using the knob

The knob is about its own room. Its **launcher** holds the room's apps. An app may have several
**subpages**. A **wheel** (inputs, scenes) or a confirm opens over an app for a moment. Nothing is
deeper.

### The gesture grammar

The same everywhere:

| gesture | means |
|---|---|
| hold (600 ms), anywhere | the launcher; it closes any wheel |
| swipe ↓ | one level up: a wheel → its app, an app → the launcher, the launcher → back to the app it came from (nothing when the launcher was the start view) |
| swipe ← → | the next / previous subpage of the app; it stops at the ends (Screen: the screen's own next / previous view) |
| turn | the app's value (Media: the volume, Light: the brightness); in Room and Home, the next subpage; in Screen, the screen to show; in the launcher, Shortcuts and a wheel, the highlight (it wraps) |
| tap | the app's main action, or the highlighted entry |
| swipe ↑ | nothing, on purpose |

A swipe never acts: a touch that moves more than a tap does is read as a swipe, even a slow one.

### The launcher

The apps sit on a ring: Shortcuts at 12 o'clock, then clockwise Media, Light, Room, a Screen app
per screen and Home. An app with nothing behind it is not drawn, and the rest spread evenly (on a
full ring, neighbours with long names move apart a little):

- Shortcuts only with a shortcut;
- Media only with a player in the room;
- Light only with a light;
- Room only with the room's Climate & air readings;
- a Screen app for each screen the integration found and its switch allows (a Ramka, a media
  screen; at most 3), each named by its screen ("Ramka") and in its own colour. App names are never
  cut; a screen's name is cut with "…" only where a full ring has no room for it.

Each entry is its icon and its full name. The ring is calm: every icon is white, and the state
shows as brightness. Media's is white while the player plays and dimmed grey while it is paused or
off; Light's is white while any of its lights is on and dimmed grey otherwise; the others are white.
Only the highlighted entry takes its app's colour, its edge and its icon. Inside an app the header
keeps the app's colour.

**The centre previews the highlighted app.** Turn to move the highlight; the preview follows. Tap
an entry to open it; a tap on the centre, or anywhere else, opens the highlighted one. The
previews:

- Shortcuts: the first three, each with its icon;
- Media: the player's state (Playing, Paused, Off) and the volume; the title and the artist stay
  on Now playing;
- Light: the room light's brightness or "Off", its scene, and "zones on: 2" when zones are on;
- Room: the temperature and the air level;
- Screen: the screen it shows and "Rotation" or "Paused" (or "Screen off", its controls, its
  calendar);
- Home: the apartment's temperature and air.

To reach Shortcuts without looking, hold, then tap the entry at 12 o'clock.

The battery shows at the launcher's top edge (Battery and Wi-Fi, below).

**No area.** A knob whose device has no area shows Home only. The launcher's centre says "Assign
the knob to an area in Home Assistant".

### The apps

Each app has an icon and a colour. The header shows both. The value arc and the dots take the
colour. The dots count the app's subpages and hide when there is one.

- **Shortcuts:** the room's shortcuts, then the apartment's, as a wheel with an icon before each.
  Turn to highlight, tap to run. One marked "ask before starting" shows "Confirm" and runs on a
  second tap; a turn, a swipe ↓ or a hold cancels it. An automation runs with its conditions. An
  icon outside the knob's icon set draws as a generic one.
- **Media:** the room's own player only, even when another room plays. A turn sets the volume on
  every subpage. Three subpages:
  1. **Controls:** the title, the source line and the volume. Tap previous, play-pause or next. A
     tap on the source line (ending in ▼) opens the input wheel.
  2. **Now playing:** the title and the artist, large, up to two lines each, the state, and the
     track's progress (a bar with the time played and the length) when the player reports both;
     a stream shows none. A tap plays or pauses. A turn shows the volume in a box for 1.5 s.
  3. **Sound,** only when the room has an audio-sensor board: the level now, large, and min · avg ·
     max of the last 15 minutes, rolling. A calm wave behind it follows the level. The unit is
     dB SPL whenever the board has an SPL offset (calibrated or not, as the Ramka shows it), else
     dBFS. A turn shows the volume in a box for 1.5 s.
- **Light:** a subpage for the room's light, then one for each zone set on the settings card. The
  header names the target ("Light · Sofa"). On each:
  - turn = its brightness (a Hue group dims only the lamps that are on, so a scene keeps its
    balance);
  - tap = on or off. The screen changes at once; Home Assistant's state confirms it. A second tap
    within a second is ignored. On works like a Hue remote: the target's scene for turning on (a
    setting on the card), else its Hue smart scene (the time-of-day scene of its Hue group), else
    the light as it was;
  - the scene line under the brightness shows the active scene and ▼. A tap on it opens that
    target's scene wheel. A target without scenes has no line.
- **Room:** the room's Climate & air, in the levels' colours of climate-air's thresholds (as Pocket
  and the Ramka judge them; without the helpers, no colours). Two subpages:
  1. **Climate:** the temperature and the humidity, large, each with its level's dot.
  2. **Air quality,** only when the room has air readings: the verdict ("● Good / Fair / Poor") and
     each reading with its dot.
- **Screen** (one app per screen with the screen contract: the Ramka in purple, the media screen in
  pink, any other in teal; each keeps its own highlight and pause): the screen it shows,
  its icon and name, "▶ Rotation" or "⏸ Paused", and its screens as dots on the lower rim (the
  one showing filled, the highlight outlined). Turn to pick another screen: the knob shows it at
  once and asks the screen for it 0.2 s after the last detent (one call). Tap to pause or
  resume the rotation (a tap while a pick is settling sends it at once). The music's turn in a
  rotation pauses like any page. Swipe ← → steps the
  screen's own views (the next photo, plants page or air room) when it has some. While the music
  holds the screen in takeover ("Music while it plays": not pausable) a tap sends nothing and
  changes nothing; turning away still works. Off, in
  its controls or its calendar the page says so, and turn, tap and swipe do nothing.
- **Home:** read only. The apartment's overview (temperature, CO2, air, what plays where), then
  each other room's summary: "22.1° · ● Air fair" and, while something plays, "<title> · ☀ 60 %".
  Home is the only place other rooms appear.

**The wheel** (inputs and scenes): a highlight band, ✓ on the current entry, "n / total", a rail.
Turn to choose, tap to select, swipe ↓ to leave. The list wraps.

**The ring and haptics.** The ring shows the value while turning and goes out 2 s after the last
step. On USB it breathes dimly; on unplugging it shows the battery's percentage (the launcher's)
for 3 s, nothing while none is known. The knob clicks mechanically per detent. The motor pulses at either end of a range and when a shortcut runs.

### Connecting to Home Assistant

The knob says `hello` each time it connects to Home Assistant: after a reboot, after Wi-Fi comes
back, after a dropped connection. The integration answers with the model, the settings and the
values. Until a model arrives the screen says "Waiting for Home Assistant"; with no connection,
"Knob".

While the knob is not connected, the app shows "Offline", or "Connecting…" while Wi-Fi comes back.
**Controls are blocked then:** turns, taps, a wheel's selection and shortcuts do nothing, and the
value does not move. They unlock once the view shows Home Assistant's state again. The launcher,
the subpages and swipes work meanwhile.

## Screen, Wi-Fi and battery

### The screen

- **Three states**, to save the battery: active; dimmed after *Dim after* seconds without a touch
  or turn (to *Dim level*); off after *Off after* seconds (default 60, 0 = never). An *Off after*
  at or below *Dim after* skips the dimmed state.
- From dimmed or off, a touch only wakes the screen. A turn wakes it and acts at once (the volume,
  blind), while connected.
- After a wake the knob opens the *Start view*: Last used (the app used last), the Launcher, or an
  app. An app the room lacks opens the launcher.
- While the screen is off the LED ring stays dark, except its dim breath on USB and the short
  battery arc on unplugging. With the radar link on, a presence sensor also switches the screen on
  when someone comes back (the sensor off for 5 minutes or more) and off after 5 minutes of
  absence; a sensor that flaps while someone sits still does not wake it.
- **Dim level:** 1 % is the lowest backlight, a 0.3 % duty (the LEDC runs at 20 kHz with 11 bits,
  0.05 % per step), accepted on the unit. To try another duty, call
  `esphome.<node>_knob_set_screen` with `mode: duty:<per mille>` from Developer Tools (for example
  `duty:3` = 0.3 %); it holds 60 s or until the next input.

### Wi-Fi

- After *Wi-Fi off after* minutes without a touch or turn (default 15, 0 = never) the knob switches
  Wi-Fi off. Home Assistant cannot reach it then; that is expected.
- **Modem sleep while dimmed or off.** Off the charger, while the screen is dimmed or off, Wi-Fi is
  in modem sleep (`WIFI_PS_MIN_MODEM`): the radio wakes for each beacon instead of listening all
  the time. A push to a dimmed knob may wait one beacon interval (about 0.1-0.3 s); a turn or a
  touch is sent at once and switches the power save off. Active, or on the charger: none
  (`power_save_mode: none`, which ESPHome sets on each connect; knob_ui checks once a second).
- **The display sleeps while the screen is off** (DISPOFF, SLPIN; on_panel in ui.yaml). It wakes
  (SLPOUT, 120 ms, DISPON) before the backlight comes on; its frame memory is kept.
- **Light sleep while the screen is off** (amendment 22). Off the charger, with the screen off,
  the processor light-sleeps between Wi-Fi beacons; the knob stays connected and Home Assistant
  can still reach it, with a delay of up to one beacon interval. A turn or a touch wakes it (a
  turn that wakes it is also a step). The CPU runs at 160 MHz while the screen is active or on the
  charger, at 80 MHz while dimmed. The LED ring is switched off while the knob sleeps (it was dark
  then already): its driver would otherwise keep the chip awake. The config log says
  `Power management: 80-160 MHz, light sleep with the screen off`, and `Last reset:` why the
  chip last started.
- **The screen event.** The knob tells Home Assistant when its screen goes off and comes back
  (`screen`, `off` / `on`); while it is off, Sound's once-a-second pushes wait.
- Any touch or turn switches Wi-Fi on. The knob shows "Connecting…" until Home Assistant is back
  (a few seconds), then says hello and gets everything again.
- Only this timer switches Wi-Fi off. A slow reconnect keeps trying.
- **On the charger Wi-Fi stays on.** While the knob is on the charger (below) the timer does not
  switch Wi-Fi off, and plugging in switches it back on. The minutes count again from the moment
  the knob leaves the charger.
- Wi-Fi stays on during an OTA. Touch the knob before an OTA or `esphome logs` if it has been idle
  for a long time. While Wi-Fi is off the radar link cannot wake the knob.
- **Bluetooth is disabled** in the firmware (`CONFIG_BT_ENABLED: n`); nothing uses it.

### What the knob can know about its battery

Very little, honestly. Its only battery input is the system rail after the power switch (GPIO6,
halved), not the cell.

- On USB the charger regulates that rail to its own level (about 4.4 V; 4.22 V seen with a
  near-full cell). So the knob cannot see whether the cell is charging, in its last phase or full.
  The charger's status line drives only its LED.
- On battery the rail is the cell under the knob's load. It sags 20-60 mV with the screen and Wi-Fi
  (several percent in the curve's flat middle; inference).

So the knob says "On charger", never "charging", and "Probably full" only as a time estimate. The
percentage is good to about ±10 % (inference: the curve is not calibrated for this cell). Real
sensing needs hardware (the charger's status line on a free GPIO, or a fuel gauge on the cell): see
the board's note, `devices/guition-jc3636k718c.md`.

### The battery on the screen and in Home Assistant

The launcher shows the battery and its percentage at its top edge. On the charger it shows the
charger glyph alone, and the full-battery glyph once probably full. When the battery is low the
mark is red, on every screen.

Home Assistant gets four entities from the firmware (and the raw `Battery voltage`):

- **Battery** (%): the trusted percentage below. Unknown on the charger, and until the first
  sample.
- **On charger** (`device_class: battery_charging`): on USB, or the rail rising on battery.
  - On USB: the rail at 4.20 V or more on three readings in a row (15 s); off below 4.19 V on two
    in a row (10 s). The first reading at boot decides alone.
  - The rail rising: at least 20 mV in each of two 2-minute windows, with no screen or Wi-Fi change
    from 5 minutes before them (a charger with a flat cell, below 4.20 V).
  - The rail jumping (amendment 23): a reading at least 0.15 V above the average, at 3.95 V or
    more, on two readings in a row is the charger plugged in, seen within 10 s (a flat cell: 3.58 V
    to 4.05 V at once). A jump down, or the rail below 3.95 V, is it pulled out. A charger seen by
    a jump stays until then (a flat cell's rail rises too slowly for the ten-minute steady rule).
  - **After a boot with the rail at 4.0 V or more** no percentage is sampled for 10 minutes: a full
    cell on battery and a flat one on a charger read alike, and the trend needs that long.
  - **Blind spot:** a just-charged cell can stay at 4.19 V or more on battery for a while after
    unplugging (inference). Until it sags below, the knob still reads as on the charger, and a boot
    in that state reads as USB. A near-full cell on USB can read just above 4.20 V, so the margin
    is about 20 mV.
- **Probably full:** on the charger 3 hours without a break (an estimate for a cell of up to about
  1000 mAh at the charger's ~0.45 A; inference). Off when the knob leaves the charger.
- **Battery low:** at 25 %, until the charger is seen or the percentage exceeds 35 %. Notify a phone
  from it. Low reached while Wi-Fi is off (the knob asleep) switches Wi-Fi on for 2 minutes so
  Home Assistant learns it at once; the screen stays off.
- **Last reset** (diagnostic): why the chip last started, read at boot: `power on`, `brown-out` (the
  supply dipped, e.g. a weak cell under a radio peak), `deep sleep wake`, `software restart`
  (an OTA), `crash`, a watchdog.
- **Low and off the charger** Wi-Fi transmits at 15 dBm at most (ESPHome's default is 20), which
  lowers the radio's current peaks on a weak cell; the default comes back on the charger.

**The percentage is sampled in one load state.** The knob takes a sample only while the screen is
dimmed or off and the radio quiet: no event sent, no push received, no screen or Wi-Fi change for
10 s. The sample is the curve at the mean of that stretch's readings (up to the last minute, at
least 15 s). Between samples it holds.

- On battery it only falls.
- On the charger nothing is estimated.
- After unplugging, the last percentage from before the charge (unknown if there was none) is held
  for 10 minutes while the cell's surface charge settles. The next sample then replaces it. It may
  go up only after a real charge (on USB for 30 minutes or more, or the rail at 4.15 V while
  rising); otherwise it can only go down.
- Near empty (a loaded reading at 15 % or less) it falls at once, so the power-down also comes
  during a long session. Low and the power-down use this same percentage.

### The power-down when empty

- At 15 % or less for 30 s, off the charger, the knob shows "Connect the charger" for 10 s. Turns
  and touches do nothing meanwhile.
- Then it turns the ring and the backlight off, sends the display to sleep (DISPOFF, SLPIN), puts
  the haptic driver in standby and holds its outputs: the backlight low, the display's and the
  touch controller's reset high. It does not hold the ring's data line GPIO0: a strapping pin held
  low at a wake risks download mode, so a stray LED flash from the floating line is possible. Then
  it sleeps.
- A turn (GPIO1, GPIO2) or a touch (the touch interrupt, GPIO7) wakes it. A wake line already low is
  left out of that sleep.
- Woken and still at 15 % or less, it shows the message without starting Wi-Fi and watches the rail
  for 90 s. USB, or the rail rising, starts it as usual and counts as on the charger. (Rising: from
  10 s after the wake, the median of three readings at least 30 mV above its lowest since, four
  readings in a row: a charger on a flat cell.) Otherwise it sleeps again.
- To revive an empty knob, plug in the charger and touch or turn it.
- A charger plugged into a flat cell during the 40 s before the power-down may not be seen for
  about 9 minutes (below 4.20 V only the rising rule sees it), so the knob can still say "Connect
  the charger" and sleep while plugged in. It keeps charging, and a touch wakes it.

**The sleep is not off.** The rail stays on: the 12 WS2812s draw about 0.3-1 mA each even when
dark, the rail divider about 0.2 mA. So the sleep current is an estimate of 4-13 mA. It has **not
been measured**; measure it before relying on it. Do not count on a cell protection circuit either:
on 2026-11-29 the rail reached 2.56 V. A knob left empty drains the cell further in its sleep:
charge it, or switch it off with the power switch.

## Settings

Everything is in Home Assistant, not on the knob. After a reboot without Home Assistant the
firmware's defaults apply (dim after 20 s, off after 60 s, Wi-Fi off after 15 min) until it
connects.

The **Knob settings** dashboard holds one card, `custom:knob-settings-card`. Its options:
`entry_id` (optional: without it, the one loaded knob; with two knobs, give each card its
`entry_id`) and `lang` (from the render). Its groups, in the order of the knob's own priorities:

- **This knob's room** ("This knob's room: Lounge"): the area of the knob's device. Without an area
  the card says to assign one and links to the device's page.
  - Its views (Media, Light, Climate & air) decide the launcher's apps.
  - Its media player. Default: the home's rooms sensor, else the area's own.
  - Its favourite scenes, in order. None chosen: all of the area's scenes, up to 24.
  - **Light zones:** the room's light first, then the zones the Light app offers, in order: any of
    Home Assistant's lights (a Hue zone is a light group). Add, move up and down, remove; up to 6
    lights in all. A zone Home Assistant no longer has is marked and left out.
  - **Scene when turning on**, per light: what a tap activates when that light is off. Default:
    its Hue smart scene when it has one, else the last state. The choices are the room's scenes
    for the room's light, and the Hue group's scenes for a zone.
- **Shortcuts:** the room's quick actions, then the apartment's, up to 12 each. Each is one of the
  home's own automations, scripts, scenes, buttons or input buttons, with a label, an icon and "ask
  before starting". Each row says whether the knob draws its icon ("Drawn on the knob") or "Shown
  as a generic icon". The knob draws a fixed set of Material Design Icons (`icons.yaml`), any other
  as `mdi:gesture-tap`. One Home Assistant no longer has is marked *not found* and skipped.
- **Home:** the other rooms, in the order Home shows them after the apartment's overview: shown or
  hidden, up / down, their views (what each summary shows; a room with no view is not on Home) and
  their player.
- **Radar link:** a presence sensor switches the screen on and off. An unavailable sensor never
  switches it off. Off: the screen only dims.
- **Screen and steps:** the start view (each Screen app by its screen's name), the **Screens**
  (a switch per screen the integration found, on by default, with its app's colour), chosen on
  the card by the apps' names (Home Assistant's own
  dialog shows its raw values, such as `app:media`), and the integration's numbers on the knob's
  device. Each row opens Home Assistant's more-info:

  | entity | what | range | default |
  |---|---|---|---|
  | `number.<knob>_dim_after` | seconds without a touch or turn before the screen dims | 5-600 s | 20 |
  | `number.<knob>_off_after` | seconds without a touch or turn before the screen goes off; 0 = never | 0-3600 s, step 5 | 60 |
  | `number.<knob>_wi_fi_off_after` | minutes without a touch or turn (and off the charger) before Wi-Fi goes off; 0 = never | 0-1440 min, step 5 | 60 |
  | `number.<knob>_dim_level` | the dimmed backlight, mapped onto its visible range | 1-50 % | 10 |
  | `number.<knob>_active_brightness` | the backlight while in use | 10-100 % | 40 |
  | `number.<knob>_volume_step` | volume per detent | 1-20 % | 1 |
  | `number.<knob>_brightness_step` | brightness per detent | 1-25 % | 5 |
  | `select.<knob>_start_view` | the screen after a wake: `last` (Last used), `launcher`, or an app (`app:shortcuts`, `app:media`, `app:light`, `app:room`, `app:screen`, `app:home`); an unknown value reads as `last`, an app the room lacks opens the launcher | | Last used |

  Home Assistant names them after the device, so a knob in an area may get the area's name in
  front (`number.lounge_knob_dim_after`).

A change reaches the knob at once, or on its next connect. The settings are kept in
`.storage/domosenso_knob.<entry_id>` and in the config entry's options. They survive a restart and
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


## Limits

What the firmware takes (`knob_ui.h`; the integration's `const.py` holds the same numbers):

- 24 shortcuts: the room's 12, then the apartment's 12;
- 16 Home entries: the overview and 15 rooms;
- 6 light targets (the room's light and 5 zones), each with up to 24 scenes;
- 8 inputs;
- 48 characters per label. An input's name arrives whole, for `select_source`, and is cut for
  display;
- a model of at most 32768 bytes. A larger one is refused and the previous one kept; above 24576
  bytes the knob logs a warning. The integration measures the model before sending it and, above
  32768 bytes, cuts scenes, then inputs, until it fits.

Not measured yet: the delay from a detent to the player (the knob sends at most 5 values a second,
the last one trailing, and shows the value at once), and the delay of a Light tap to the Hue lamps
(the knob logs it: the event, then Home Assistant's state back).

## Troubleshooting

| what you see | why, and what to do |
|---|---|
| no USB port shows up | the board is not in download mode: power switch off, hold BOOT, switch on, release. Use a data cable. |
| OTA fails with `No route to host` on macOS while ping works | macOS Local Network privacy blocks the Python that `uvx esphome` runs: allow the terminal app in System Settings → Privacy & Security → Local Network, then run it again from that terminal. A Python started over SSH cannot get the permission: run it locally, or relay the OTA port (3232) through `/usr/bin/nc` on 127.0.0.1. Or flash over USB. |
| OTA fails with `the device did not offer encryption; refusing to send the image in plaintext` | the knob still runs the factory image: flash the device file over USB ("Install", step 4). Later updates go over the air. |
| the screen stays dark after a flash over USB | the board is still in download mode: switch it off and on, without BOOT. |
| OTA or `esphome logs` cannot reach the knob | Wi-Fi went off after inactivity: touch the knob, or put it on the charger. |
| "Knob" on the screen | not connected to Home Assistant: the node is not adopted, or Home Assistant is down. The knob sends nothing while offline. |
| "Waiting for Home Assistant" | connected, but no model: `domosenso_knob` is not added for this knob, or its release predates `hello` (reload its entry after a reboot). |
| the launcher shows Home only, "Assign the knob to an area" in the centre | the knob's device has no area: set it on the device page (the settings card links there). |
| Media, Light or Room is missing from the launcher | the room has no player, no light or no Climate & air readings, or its view is off on the settings card ("This knob's room"). |
| Screen is missing from the launcher | no screen offers the screen contract (the Ramka's `sensor.<prefix>_screen` with `screen_contract: 1`), it is unavailable, or the settings card's Screen is set to none. |
| Media has no Sound subpage | the room has no audio-sensor board, or the integration does not find its sound level sensor. |
| Room has no Air quality subpage | the room's values carry no air reading (score, CO2, PM2.5, VOC, NOx). |
| a zone is missing from Light | it is not on the settings card's Light zones, Home Assistant no longer has it, or the room already has 6 lights. |
| a tap "on" brings the wrong scene | choose the light's *Scene when turning on* on the settings card. Default: its Hue smart scene, else the last state. |
| "Update the integration (model vN, knob vM)" | firmware and integration speak different protocol versions: install the `domosenso_knob` release `UPGRADE.md` pairs with this firmware. |
| "Update the integration (model v2, knob v1)" during an update, although the firmware is the one behind | the knob is still on the old (v1) firmware and the new integration is installed: flash the knob's firmware. |
| a turn in Media changes the wrong player | Media follows the room's own player only: the area holds several players, or the player has no area. Give the home inputs' room its `media`, or choose the room's player on the settings card. |
| an input is missing from the wheel | the wheel lists the player's `source_list`, the first 8. |
| a scene is missing from the wheel | the room light's wheel lists the scenes assigned to the area (or the home inputs' room), up to 24: assign the scene to the area, or choose the favourite scenes and their order on the card. A zone's wheel lists its Hue group's scenes. |
| the battery shows no percentage | on the charger there is none; after unplugging the old one is held for 10 minutes; after a boot it waits for the first sample (screen dimmed or off, radio quiet). |
| the knob is dark and does not wake | it may be in its empty sleep: plug in the charger, then touch or turn it. |
| the screen goes dark instead of dim | raise *Dim level* (1 % is a 0.3 % duty, Measured). |

**Restore the factory firmware**, in download mode:

```bash
uvx esptool --chip esp32s3 --port <port> write-flash 0 jc3636k718c-factory.bin
```

Then switch the board off and on. Remove the knob's ESPHome device and the `domosenso_knob` entry in
Home Assistant afterwards.

## Protocol v2

The firmware and the integration agree on SPEC-059's protocol and nothing else (amendments 19 and
20). There is no v1 compatibility: a knob whose firmware and integration disagree shows "Update the
integration".

**Transport.** Four ESPHome API actions down, each with one JSON string: `<node>_knob_set_model`,
`_knob_set_values`, `_knob_set_settings`, `_knob_set_screen`. One event up,
`esphome.knob_input` with `{knob, area, view, kind, target, value}`.

**The model** (`knob_set_model`):

```
{v: 2, lang, strings,
 room:  {id, label, climate} | null,          # null: the device has no area
 apps:  ["shortcuts", "media", "light", "screen", "home"],   # the ring's order, only those with something behind them
 media?:     {entity, sources},
 sound?:     {entity, offset, unit},          # the room's audio-sensor board: Media's Sound subpage
 light?:     {targets: [{entity, label, scenes: [{id, label}], on_scene}]},   # the room's light, then its zones
 shortcuts?: [{id, label, icon, confirm}],     # the room's, then the apartment's
 screen?:    {entity, label},                  # the screen the Screen app drives; label: its name on the ring
 home:  [{id: "_home", label}, {id, label}, ...]}   # the overview, then the other rooms
```

The knob adds Room before Home when `room.climate` is true (or keeps it where `apps` lists it).
`strings` carries the knob's words in the home's language, such as `no_area`, `connecting`,
`battery_empty`, `sound_min`, the apps' names, the Screen app's state lines (`screen_running`,
`screen_paused`, `screen_music_plays`, `screen_off`, `screen_controls`, `screen_calendar`) and its
screens' names (`screen_<id>`). A word the model lacks falls back to English.

**The values** (`knob_set_values`): `{area, view, ...}`, the view's keys.

| area/view | keys |
|---|---|
| `<room>/launcher` | `summary`, `media`, `light`, `screen`, `overview`: the ring's icon colours and the centre's previews |
| `<room>/media`, `<room>/now_playing` | `media`: `{state, title, artist, source, volume}`; `now_playing` adds `position` and `duration` (whole seconds, the position as of the push) when the player has `media_duration` and `media_position`; the knob moves the bar on while playing |
| `<room>/sound` | `sound`: `{now, min, avg, max, unit, online}` (the last 15 minutes) |
| `<room>/light` | `light`: `{targets: [{on, brightness, scene}]}`, in the model's order |
| `<room>/climate`, `<room>/air` | `climate`: the readings, their levels and the verdict |
| `<room>/screen` | `screen`: `{state, paused, pausable, views, screens: [{id, label, icon}]}`, at most 8 screens; `state` one of their ids while the screen rotates, else `off`, `controls`, `calendar` or `unavailable`; `pausable` false while the music holds the screen in takeover (missing: false) |
| `_home/overview` | `overview` |
| `<other room>/carousel` | `summary`: that room's line on Home (`carousel` is the view's wire name from v1) |

**The settings** (`knob_set_settings`): `v`, `dim_after_s`, `off_after_s` (0 = never),
`wifi_off_after_min` (0 = never), `dim_level`, `active_level`, `start_view` (`last`, `launcher` or
`app:<shortcuts|media|light|room|screen|home>`), `volume_step`, `brightness_step`.

**The screen** (`knob_set_screen`): `on`, `dim` or `off` (the radar link). `duty:<per mille>` is a
development mode outside the protocol.

**The events.** `area` is the knob's room (on Home: `_home` or the other room's id). `view` is
`launcher`, `shortcuts`, `media`, `now_playing`, `sound`, `light`, `climate`, `air`, `screen`,
`carousel` or `overview`. Every light target reports `light`.

| kind | sent when | target, value |
|---|---|---|
| `turn` | a turn on Media (any subpage: view `media`) or Light | Light: the target's entity. `value`: the new 0-100, after the knob's own step |
| `tap` | a Media button, Now playing, a Light tap, a tap on Screen | `play`, `next`, `prev` (view `media`); `toggle:<entity>` (view `light`): that target on or off; `play` (view `screen`): pause or resume, not sent while the screen runs and is not `pausable` |
| `action` | a shortcut runs, a scene or an input is picked, a screen is picked on Screen | a shortcut's entity id, a scene id, `source:<name>`, or `screen:<id>` (view `screen`, 200 ms after the last detent or at a tap) |
| `swipe` | a swipe ← → on Screen while its values say `views` | `left` or `right` (view `screen`) |
| `focus` | the knob moves to another view | the new area and view; the integration pushes that view's values |
| `hello` | the knob connected to Home Assistant | `area` and `view` empty, `target` the protocol version, `"2"` |

Turns are sent at most 5 a second, with a trailing final value. Nothing is sent or queued while
offline. Every other swipe and every hold stay on the knob.

**`hello`.** The knob sends it once on every Home Assistant connection: after a reboot, a
Wi-Fi-off wake or a dropped connection. The integration answers with the model, the settings and
the values; it counts hellos within 2 s as one. Home Assistant's ESPHome integration keeps a device
with `deep_sleep:` available across a disconnect, so the knob's entities alone do not show a
reconnect. 5 s after connecting the knob says hello again, always: a knob that reconnects without a
reboot keeps its old model, so a lost first hello would otherwise go unnoticed. Without a model it
then repeats every 30 s, at most 10 times.
