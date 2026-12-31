# ramka: field notes

What a home needs to know beyond `component.yaml` and the comments in `templates/package.yaml.j2`.
Breaking changes and the steps for an existing home: [UPGRADE.md](UPGRADE.md).

## Notice centre

In NG, tap a routine outline or the dashboard bell to see current notices.
Hide a reminder until the episode ends, snooze it for 15 minutes or open its
source. Use Undo or Show again under Hidden to bring it back. The change
applies across screens using the same Home Assistant. Older hubs show the
original actions. Dismiss still counts toward a kind's strikes.

Send history queries the local Recorder on demand. Choose the last 24 hours
or seven days and expand a Plants send to inspect its stages. Select the period
again to refresh. At most 50 attempts are shown. Each channel has a separate
entry. Missing history and completed actions cannot establish delivery.

## Ambient on NG screens

In Settings, enable rotation on each screen and select pages in the desired order.
For example, choose Overview, Climate, Air, Status, Plants, Photos and Plan.
Keep the separate shared show or choose photos between screens. The latter
draws from one album per pass on this screen. With All albums, photos in
`2030/Lake` and `2030/Hills` belong to different draws. A manually selected
parent still includes its descendants. With two breaks, five photos give
two then three, four give two then two, and one to three form a single break.
The breaks follow Air and Plants when both are interior stops. Otherwise
they split the information screens into thirds where possible. Normal steps last 20 s. Each plant
group and each picture keeps its configured time. What Overview shows is chosen on
its own card in Settings, whatever the list holds.

## The home's rooms (shared home inputs)

With `home_inputs:` in `domosenso.yaml`, the Ramka can leave out `lights`, `climate`, `outside`,
`air`, `weather`, `covers` and the status contacts and locks: it takes them from the home's rooms,
as Pocket and the floor plan do (`templates/_home.jinja`). A list the Ramka's inputs give still
wins. See `UPGRADE.md`, "rooms from the shared home inputs".

## Air stations in one room

Start with the existing air mapping or list. One group can stand alone, for example
`air: {co2: sensor.bedroom_co2}`. If device assignments cannot distinguish groups,
give each a stable key in the Ramka list. Keep the room ID independent of the label.

```yaml
air:
  - {label: Window, room: office, station: window, co2: sensor.window_co2, pm2_5: sensor.window_pm}
  - {label: Desk, room: office, station: desk, pm2_5: sensor.desk_pm, voc: sensor.desk_voc}
```

Use lowercase letters a–z, digits and underscores. Each key is unique in this profile.
Keep assignments disjoint. A key neither grants access nor selects a default. NG offers
a choice when several stations report the same reading. A station with no confirmed
room keeps its source history. Resolve conflicting areas in HA or correct the room in
the input and render again. An assistant endpoint needs its own authorized mapping.

## Timers and Frame settings in Ramka NG

Configure existing HA helpers in `timers` as for Classic. Controls shows one compact
launcher. Select a helper and 5, 10 or 20 minutes. The header shows the nearest
running deadline, or a paused timer, plus the number of others. Tap it on any page
to pause, resume, cancel or replace a run. Enter whole hours, minutes and seconds
for a custom time from one second to 24 hours. Blank fields count as zero.
For an active or paused helper, choose Replace, then a preset or custom time.
Confirm the new duration or keep the existing run. NG rechecks the HA state
before replacing it. A changed or unreadable run requires a fresh selection.
The HA read and start are separate operations, so simultaneous writes can race.

With the existing Frame HA timer mapping, a confirmed completion opens over
Dashboard or Ambient. Dismiss it or start another minute. Idle alone never raises
an alarm. A browser can opt in to foreground sound in the timer dialog. Frame
keeps Android sound and offline delivery. Compatible hosts expose their existing
panel under Settings. Other browsers do not show a native shortcut. No input,
assistant grant or helper change is required.

## Controls in Ramka NG

Controls uses the existing screen settings and inputs. A configured timer, action,
printer or dishwasher can also make the page available on its own. In landscape,
the appliances and player stay together, beside lights and the column for
covers, actions and timers. The floor plan switch, calendar shortcut and
notification centre use the existing pages and sheets.

- Set `status.printer.stage`, `layer` and `layers` if Home Assistant cannot discover
  those entities on the printer device. Tap the printer for its current job
  and the history from the same Home Assistant.
- Tap a completed dishwasher awaiting assignment to go straight to the
  shared unload dialog. The Status page retains the full detail sheet.
- With hidden or unavailable light groups, All lights off targets only the
  reachable visible groups. A configured all-off scene is used when every
  configured light group is available on that screen.
- With covers and a `wind_sensor`, the card reports a wind warning or missing
  telemetry. Home Assistant remains responsible for automation and interlocks.

## A panel without music or calendars

Leave out `media_player` (or set it to null/empty text) to omit player controls, the now-playing
view and the `music_back` player-start trigger. `music_visual` is inactive without a player. The
shared media-state helpers and helper-only `music_default` policy remain for the ambient/screen
policy; media-playing stays false.

In Ramka NG, a TV app or a source without a cover (Netflix on the TV input) shows the same picture
as the media screen: media-screen's `source_logos`, read from its `sensor.<prefix>_listening`
(SPEC-068; the media screen of Ramka's player first), compared without case against the player's
`app_name`, its title and its source. The catalog ships no logos. Without media-screen or a logo for
the app, the card shows a music note and the source's short name.

Leave out `calendar`, set it to null/empty text, or use `calendar: []` to omit the agenda,
calendar buttons and `show_calendar` script. Either source can be used independently. The
settings and preview retain their pages with a “not configured” notice for absent sources.
Configured player/calendar inputs keep their current behavior. Weather still needs its own
binding or the shared home inputs; `outside` sensor bindings are separate from the forecast.

A fictional minimum is `tests/fixtures/ramka-minimal.yaml`. Validate it with
`INPUTS=tests/fixtures/ramka-minimal.yaml tools/ha-check.sh ramka`. The fixture binds no real
hardware and does not prove sensor reception or physical controls.

## HiFiSync on the music pages

Set `hifisync_music: true` in the Ramka inputs to add System and Room to the live
Lovelace music view. Use a paired DomoSenso Frame app and Frame HA 0.5.0
with the `domosenso_frame/lovelace_music` command. Select the same
registered player in Ramka and Frame Studio, and enable System and Room for
that panel. The HiFiSync connector in that Home Assistant instance supplies
the read-only system and room data.

With a music bar, set the input `hifisync_listeners` to the `sensor.<bar id>_listeners` entity of the
Frame HA integration 0.7.0 or newer (needs `hifisync_music: true`); the render passes it to the card. The Room page then draws a dot
for each person in `people` (room metres, the same frame as the speakers) and the line "N on the sofa"
when the count is at least one. A count without `people` shows the line only; an unavailable entity
shows neither.

Once the linked data arrives during playback, the display opens the whole
System for four seconds. It then highlights each component for three seconds,
keeping the rest of the equipment visible. Speakers and subwoofers of one
model share a turn. Room opens with a four-second overview, followed by three
seconds per component with a saved position. When a pair has two saved
positions, they are highlighted and measured together. Each position shows
the saved angle when available and distances derived from the room and
listening position. The original Now Playing
section follows for 15 seconds. A system without a room goes directly from
System to Now Playing.

Use the music tabs or swipe from an area outside an active control. Room
interaction holds rotation for 30 seconds after the last interaction. When
playback stops, the original ambient or control pages take over. If the app
is unpaired, the connector is unavailable, or the panel has no matching
player, the original Now Playing section is still available.

The music drawings use the HiFiSync procedural model. To regenerate them,
use a clean HiFiSync checkout at the commit in the generated module header,
with its locked dependencies installed. From the catalog run
`node tools/build_hifisync_drawings.mjs <HiFiSync checkout> --context`.

## Setting up the tablet

Step by step, with every Android and Companion app setting and what to switch off, on the tested
TCL tablet: [docs/tablet-setup.md](../../docs/tablet-setup.md).

## Photos

How the photos page draws a folder and its photos, where the event names and dates come from, and
who can open the files: [PHOTOS.md](PHOTOS.md).

### The Folder integration (0.27.0)

The rendered package has no `sensor: - platform: folder` since 0.27.0: Home Assistant 2026.11 moved
the Folder integration to the UI and stops reading its YAML in 2027.5.0. With `photo_dir` set, add it
once in Home Assistant, Settings → Devices & services → Add integration → Folder:

- **Path to the folder**: the value of `photo_dir`, for example `/config/www/ramka`;
- **Filter**: `*/*.jp*g`.

`photo_dir` must be in `homeassistant.allowlist_external_dirs` (the entry refuses to load
otherwise). The sensor is named after the folder's last path component (`sensor.ramka` for
`/config/www/ramka`), the id the photo index automation listens to; if Home Assistant gives it a
suffix (`_2`) because the id is taken, rename it back. The sensor only speeds up the caption index
after a change: without it the index still rebuilds at start and every 15 minutes. Home Assistant
2026.10 and earlier have no Folder entry in the UI; there the index runs on those two triggers alone.

## The tablet

- Android with the Home Assistant Companion app, signed in as its own Home Assistant user. Grant
  the app *Modify system settings* and *Display over other apps*, set the lock screen to None, and
  turn the app's own *Keep screen on* **off**: with it on, the panel never sleeps.
- **Companion app 2026.6.5 can get stuck awake.** It applies *Keep screen on* to the window only when
  the page is created or resumed, so a wake with `command_screen_on: keep_screen_on` leaves a flag
  that the later `release` cannot clear. The package therefore never sends `keep_screen_on`: it
  wakes with `release` and a long `command_screen_off_timeout`. To unstick a tablet: screen off,
  `command_launch_app` with the Android Settings package, then the Home Assistant app again.
  2026.8.4 applies the preference live.
- **`command_webview` opens a new hidden copy of the app on every call.** The package wakes with
  `command_launch_app` and reloads the page through `input_button.<prefix>_reload`
  (corner-taps-card's `reload:` option). `kiosk_reload` exists only in the iOS app.
- The tested TCL tablet stops charging at 80 % by itself and holds there on mains, so no smart plug
  is needed to protect the battery. With `alert_notify`, `<prefix>_charger_failed` fires after the
  charger type reads `none` or the battery is under 20 % for 30 minutes.
- The Companion app has no camera or microphone; a camera needs another app (the free IP Webcam
  serves only while it is on screen).
- **Lux behind glass is low.** The tested tablet's light sensor reads 0–1 in the dark, 2–6 under
  lamps and 5–12 in daylight (0.2.2–0.3.0, Home Assistant 2026.9.2). A 50 lux "daylight" threshold
  never fires.
- The tested tablet is 1100 × 720 CSS pixels at device pixel ratio 2 (`devices/tcl-9469x.yaml`). Judge a
  layout from screenshots at that size on staging; a desktop browser pane is not a faithful tablet.
- **Screen sizes (0.2.0).** The `screen` input takes the tablet's CSS viewport from `domosenso probe`.
  The one tested layout fits 1024–1280 × 720–800 CSS px: every page shot on staging at both corners
  (2026-10-22, desktop Chromium at DPR 2, header hidden as kiosk-mode does). Below about 1000 px wide
  the view drops to two columns and the controls scroll; a portrait tablet needs a layout of its own.
- German status words are cut off on the status page at 1100 × 720 ("Eingefah…", "Geschlos…"); seen
  on staging 2026-10-22, already so in 0.1.2.

## Choosing the wake application (0.14.0)

`tablet_wake_package` selects the already-installed Android dashboard application. Omit it to
keep Companion (`io.homeassistant.companion.android`), or set `com.domosenso.frame` for the native
Frame app. Companion remains signed in with its existing system-setting and overlay permissions:
it delivers screen commands even when a different application displays the dashboard.

The default preserves the Companion importance check. For a different package, the existing wake
script sends its launcher intent unconditionally, since Companion's importance cannot describe
another app. It brings the existing task forward; no new periodic launch loop is added. An absent
app or Android denying a background launch is a setup failure, not a reason to launch Companion.
Use one wake policy owner; keep a separate native radar policy disabled when HA owns the screen.
Radar, brightness, sleep delays and HA's live settings are unchanged. Configure this installation
input, render and review the normal deployment plan; never hand-edit the generated package.

## Dashboards and cards

- A YAML dashboard does not refresh on a page that is already open: press the reload button
  (`input_button.<prefix>_reload`) after a dashboard or resource change.
- Home Assistant removes a card that hides itself while its `connectedCallback` runs, so
  `disconnectedCallback` fires first and listeners added afterwards are never removed; every
  dashboard rebuild then adds one more. `corner-taps-card` and `photo-frame-card` keep one set of
  listeners per page for that reason.
- `/local/` files are cached for 31 days. A new version of the cards goes to a new
  `www/domosenso/ramka/<version>/` directory and the resources' URLs change in place. Every render
  also gives the resources and the cards' static imports a `?v=` of the whole version directory,
  so a dev render at the same path reaches the browser too; a dynamic `import()` appends the
  importer's own query.
- Day stepping in the agenda must use calendar dates, not 24-hour steps: on the day the clocks go
  back a 24-hour step shows one day twice (`agenda-card.test.mjs` covers it).

## Gestures on the rotation (SPEC-026)

| on the rotation | does |
|---|---|
| tap anywhere but the corners | the controls (as before) |
| swipe up / down | the next / previous page; the cycle restarts there |
| swipe left / right | the next / previous view of the page on screen: plant pages, the photos of the series, round; the page's time restarts. Climate, air and status have one view and ignore it |
| Exit on the controls (radar toggle's row) | tap: `exit_left`, the Overview with the sidebar; long press: the Ramka with kiosk-mode off (0.13.0; the top corners before) |
| bottom-right corner | pause: the page and its view stay; a play button shows there, and a tap on it resumes with the page's full time |

- **A pause holds the page and its view** (2026-12-07): no plant page, photo or air room turns while
  paused. A sideways swipe steps to the next or previous view and keeps the pause.
  (`script.<prefix>_paused_views`, which turned them from 2026-12-05, does nothing in 0.37.0 and goes
  in 0.38.0.)
- **The pause is Home Assistant state**, `input_boolean.<prefix>_paused`, not the browser's: the loop,
  its watchdog and every return to ambient read it. While paused, swipes change the view and keep the
  pause; the controls (a tap, the near zone) come and go and give back the paused page as it was.
- **A pause ends** when the screen goes off (mode `off`, the radar's off delay; automation
  `<prefix>_pause_end`, which also puts the rotation back on its first page) and with a swipe up on
  the controls (the rotation from its first page). It survives a restart of Home Assistant.
- **The music face comes back the same way.** A swipe up on the controls shows the rotation instead
  of the now-playing card while the player plays; a swipe down, the player starting from silence,
  or nobody at the Ramka any more (automation `<prefix>_music_default`: the near zone left for the
  controls' hold, the screen off, or a restart with nobody there) gives the music back. So a swipe up lasts while someone stands
  at the Ramka: stepping back shows the music again whenever the player plays.
- **Plant pages turn in Home Assistant** since SPEC-026 (`input_number.<prefix>_plants_page`,
  plants-card's `page:`), so a swipe and the pause reach them; the card's own timer remains for a
  dashboard without `page:`.
- **The photo series is kept** in `sensor.<prefix>_photo_series` (`photos`, `index`). The photos
  stage continues a series that is not over, also one left by a vertical swipe, and picks a new one
  when it is.
- The bottom-right target is there only while the rotation shows (mode `ambient`, music view off),
  so it covers nothing on the controls, the calendar or the music.
- **With "Controls on approach" on** (`input_boolean.<prefix>_near_enabled`), a hand within
  `near_cm` brings the controls up, and the corner goes with the rotation: the pause is then reached
  only from beyond `near_cm`, or with approach off (Settings, Controls).

## Screen contract (SPEC-026, amendment of 2026-12-05)

For a remote such as the knob: `sensor.<prefix>_screen` says what the Ramka shows and what it can be
told to show; `script.<prefix>_screen_show` shows it.

- **State**: an ambient page (`climate`, `air`, `plants`, `photos`, `status`), `music` while the
  now-playing card shows, else the mode (`off`, `controls`, `calendar`).
- **Attributes**: `component: ramka`, `screen_contract: 1`, `label` (the Ramka's name), `area`
  (the radar's area, null if it has none), `screens` (`[{id, label, icon}]`: the pages in the
  rotation, then `music` while a player plays and "Now playing while music plays" is on), `paused`
  (the rotation stands still; false while the music holds the screen in takeover, whatever the
  hidden page's pause), `pausable` (a pause works now: every page, and the music's turn in the
  rotation music mode; false for the music in takeover and for off, controls, calendar), `views`
  (true when a sideways step has somewhere to go: several plant pages, the photos, several air
  rooms; false while the now-playing card shows).
- **`script.<prefix>_screen_show`** with `screen: <id>`: only while the rotation shows (mode
  `ambient`); an id not in `screens` does nothing. A page is shown paused (the loop stays still, the
  music's turn or face is ended; the photos show the series' photo, a new series when it is over); `music` shows the now-playing card (in the rotation music mode,
  paused on it). `pause`, `resume` and `view_step` are the other half of the contract; the pause
  also works on the music's turn (SPEC-054 amendment 1).

## Screen content (SPEC-065)

`sensor.<prefix>_screen_content` announces the Ramka's dashboard as content another screen can show
(state the Ramka's name; attributes `screen_content: 1`, `component: ramka`, `label`, `path`
`/<dashboard_path>`, `classes` empty: any size). A screen such as screen-host lists it beside the
media screen.

## Air reading history with events

NG Air shows a window's state beside CO₂ for a single-contact band.
When Recorder confirms the opening and has a fresh baseline, the card shows
the change since opening. With [Home Memory](https://github.com/zerostorypoints/domosenso-frame-ha/blob/main/docs/home-memory.md)
enabled on the same Home Assistant, the card also shows the mean change
after 15 minutes across at least three complete observations in 30 days.
A rise counts just as a fall does. These are observed changes and cannot
establish what caused them. Live readings work without the integration.

Tap any Air tile to chart its reading alongside the available readings for that room. Tiles with
an event overlay show a layers icon. Add `trend_events` to the Ramka inputs using the same
format as [Pocket's reading pairs](../pocket/README.md#pair-a-reading-with-events). Match the
exact reading entity and use `bands` for a contact or `track` for process stages. Tap a reading
to change the chart while keeping the 4 h or 24 h range. The line and event marks share the same
time axis. Tap or focus a segment to see its state and time interval. The arrows also reach
intervals too short to tap directly. The chart closes after
45 seconds without interaction or when the Ramka leaves ambient mode. Closing the chart reveals
the current view of the ambient rotation.

The paired Climate charts and the Ambient Air curves also draw `bands`. Add one rule set
per measurement to `trend_events`. For example, to compare a window with room temperature,
humidity and CO₂, use each of those three sensor ids as a separate `measurement` with the
same contact and rules. Each chart uses its own time scale. Climate can show a week or month
of statistics even if Recorder only has a few days of contact history. Only known open
intervals are shaded. A blank interval by itself does not prove the window was closed.
Render the NG dashboard again and refresh its card resources to pick up the bindings.

Home Assistant Recorder must keep the measurement and the event sources named in the rules.
Each Ramka reads history from its own Home Assistant. Missing states appear as gaps, including
when a source is recorded only by a separate Home Assistant.

## Power meters with history (0.28.0)

`power_meters` lists the home's power meters (smart plugs, a meter on a hi-fi strip or a desk). The
now-playing view shows each meter's live draw side by side where the mains card was, with its
voltage underneath when the meter reports one. A meter without a reading keeps its tile with a dash.

```yaml
power_meters:
  - {label: Hi-fi, power: sensor.hifi_strip_power, voltage: sensor.hifi_strip_voltage}
  - {label: Desk, power: sensor.desk_plug_power}
trend_events:
  - measurement: sensor.desk_plug_power      # the meter's power entity
    label: 3D printer
    display: track
    rules:
      - {state: printing, when: {sensor.printer_print_status: [printing]}}
      - {state: preparing, when: {sensor.printer_print_status: [prepare, heating]}}
      - {state: paused, when: {sensor.printer_print_status: [pause]}}
      - {state: idle, when: {sensor.printer_print_status: [idle, finish, failed]}}
```

Tap a meter to open the Air page's full-screen chart on its power for the last 24 hours. The same
4 h and 24 h buttons, the 45-second idle close and the close on leaving ambient apply (see the Air
section above). Every meter's power, then every meter's voltage, can be picked in the chart.
`trend_events` is the list the Air tiles read: an item whose `measurement` is a meter's `power`
draws its bands or track under that meter's chart, and its tile shows the layers icon. The state
values in the rules are the source sensor's own states; check them in Developer tools → States.

`power_meters` replaces `mains`: with both set, the render fails. To move a home that has `mains`,
list that meter first in `power_meters` with its `voltage`, then remove `mains`. The voltage keeps
its history in the chart; the card no longer draws the hour's voltage line next to the values.

## Energy and cost of metered devices (0.33.0, SPEC-066)

The power tiles, the status power tiles and the printer's print list show energy and, with a price,
its cost; the dishwasher's cycle detail and claim summary show the cost of a cycle. Put each metered
device in Home Assistant's Energy preferences (Settings → Energy → Individual devices). A power tile
uses the meter whose power sensor in those preferences (`stat_rate`) is its power entity, which tells
the channels of a multi-channel plug apart; without one, the meter on the same device as the power
entity. It shows the energy and cost of the range it displays. Set the price in the home inputs:

```yaml
energy:
  price: sensor.electricity_price      # state: a price per energy unit, e.g. CHF/kWh
  loads:                               # a device on a shared meter (optional)
    - {id: printer, label: 3D printer, meter: sensor.desk_plug_energy, activity: sensor.printer_print_status}
```

A printer in `status.printer` gets the energy and cost of each print when its `entity` equals a
load's `activity`. Without `price`, the grid source's price in Energy preferences is used when the
grid has exactly one import (either the older `flow_from` list or the unified grid sources Home
Assistant 2026.x migrates to); otherwise only the energy is shown, with "No electricity price set"
under the chart's range. The cards read Home Assistant's websocket API (`energy/get_prefs`,
`recorder/statistics_during_period`, `history/history_during_period`): Recorder must keep the power
sensor's history and the meters' long-term statistics for the 7 and 30 day ranges. `energy/get_prefs`
needs no admin; when Energy was never configured Home Assistant answers `not_found` ("No prefs"),
which the cards treat as no meter. When the preferences cannot be read at all, no energy is shown
and no note either.

## Dishwasher tile

Enable the optional tile on the Status page with a Dishwasher Duty entry and the appliance
state sensor. Select eligible Home Assistant persons in Dishwasher Duty. The wall display
gets the labels from those person entities and sends the selected entity ID to Duty.

```yaml
status:
  dishwasher:
    entity: sensor.dishwasher
    claimable: binary_sensor.dishwasher_duty_claimable
    cycles: sensor.dishwasher_duty_total_cycles
    program: sensor.dishwasher_program
    duration: sensor.dishwasher_elapsed_time
    remaining: sensor.dishwasher_remaining_time
    water: sensor.dishwasher_water
    energy: sensor.dishwasher_energy
    highlight_person: person.alex
```

The telemetry mappings and `phase` are optional. `remaining` is the estimate in minutes shown
on the tile while the appliance runs; with `duration` (the elapsed time) as well, a bar under it
fills with the share done, elapsed / (elapsed + remaining). Both read minutes, hours or seconds by
their unit. The cycle view names the program chosen for the run, also when the appliance has reset
it (`no_program`, `none`) by the time the cycle ends. A claim of the current cycle sends its
`cycle_id` whenever the Duty version takes one (a remote Duty entry requires it), asking Home
Assistant when the browser's list of actions does not say. The icon moves briefly every five seconds when the browser
allows motion. Set `running_state` when the appliance reports
a running state other than `in_use`. Match Duty's source sensor to the same appliance state
sensor. The current cycle can be claimed on all supported Duty versions. Historical
assignment requires the `dishwasher_duty.claim_past_cycle` action from
[Dishwasher Duty PR #10](https://github.com/Jo-Highness/dishwasher_duty/pull/10).
The Controls screen also shows a compact dishwasher shortcut below Calendar when present.
Both shortcuts open the same full-screen view. The existing Status hold keeps the
view open, and closing it from Controls resumes the normal Controls timeout.
Set `highlight_person` to optionally show a heart next to an eligible person. The monthly
race counts each confirmed participant once on the unload day in Home Assistant's
time zone. Older records use the assignment date. The finish time describes the wash.
The timestamp in cycle details records when the assignment was written.
Use the arrows in Statistics to see the podium for an earlier month. The podium shows
shared places on a tie. A successful assignment plays a brief celebration
when the browser allows motion.
Classic and NG keep the selected cycle open after an unload. The monthly number counts
each participant once, including when Duty splits the credit. During the sharing window
the pending participation stays separate from the confirmed number. A failed read blocks
further decisions until a refresh succeeds.

In NG, Status and Controls open the cycle directly when the appliance is idle and
Duty is available. Earlier unassigned cycles are available in History. Select the
people who unloaded together, then confirm once. Tapping again removes a selection.
Cancel, closing or switching tabs discards a draft. To correct a saved result, edit
the selected people and confirm. To withdraw it, choose Undo unload and confirm.
An empty cleaning cycle has a separate action and awards nobody.

Full editing requires `dishwasher_duty.set_unload` advertised by the local entry
and by the recording server for a remote display. An older server still accepts
one confirmed participant at a time through its existing actions. A current
overnight wash defaults to today's unload date. History defaults an unassigned
earlier run to the day its wash ended. Use the date field to change the day
between the finish and today. Editing the people keeps the recorded day.

The panorama shows the current monthly counts.
To personalize the illustration and confirmation after an unload, add an
optional map to the existing dishwasher settings in the Ramka inputs:

```yaml
status:
  dishwasher:
    # Keep the existing appliance and Duty sensor bindings here.
    rewards:
      person.alex: {scene: rockets, message: "Great job, Alex!"}
      person.sam: {scene: rainbow}
```

Use the local HA person IDs on each display, including any aliases on a
remote Duty entry. Scenes are `rockets`, `sweets`, `rainbow` and `strength`.
A message is plain text in the home's language. Missing messages use the
translated thank-you. Unmapped participants get stars. The map neither
enrols people nor changes credit. Re-render Ramka after changing it.
Replay draws the scene locally. Reduced motion shows a still image. Empty
loads have no reward. Classic ignores the setting.

NG Statistics uses the same themes on the monthly podium. Tied leaders
share first place and a combined background. The next place after two
leaders is third. Counts reflect recorded participations in the Home
Assistant time zone. A change of leaders observed while the dialog is
open animates on the current month's podium. Browsing past months keeps
the illustration still. This presentation adds no service calls or storage.

For empty loads, install a Duty build advertising `mark_empty` and `undo_empty` in
`get_statistics.cycle_actions` on the recording HA and any remote HA, then update
the dashboard. No additional input is required. An empty run stays in History with
its measurements and no participant. Undo returns it to the unassigned list.
Withdrawal of a pending participation also requires cycle-scoped `cancel_claim`.
Older servers keep the existing claim controls. Roll back the dashboard first and
retain the compatible Duty build while there are empty records.

History shows a monthly calendar with daily leaders' initials. Select a day to open a recorded
cycle or assign an unclaimed one. Older unclaimed cycles that can still be assigned also
appear alongside the calendar, including when they belong to a different month.

### Tiled Controls and grouped Status

Set `controls_layout: tiles` to use the Home, Awnings and Lights sections with square device
buttons. The garage and any other configured action preserve their confirmation settings.
Light tiles toggle the room. The Home section uses the same appliance bindings as Status.
Set `status.grouped: true` to show Devices, Awnings, Access and Lights together on Status.

```yaml
controls_layout: tiles
status:
  grouped: true
  printer:
    entity: sensor.printer_print_status
    remaining: sensor.printer_remaining_time
    progress: sensor.printer_print_progress
    task: sensor.printer_task_name
```

The printer tile shows the current state, estimate and progress while a print is active. Under the
percentage it shows the printer's stage in Home Assistant's words ("Calibrating extrusion"), and the
layer ("Layer 8 of 21") once it prints. The stage and layer entities are found on the status entity's
device (Bambu Lab translation keys `stage`, `current_layer`, `total_layers`); `stage`, `layer` and
`layers` name them where that finds none. The dishwasher tile shows the same lines: the share done,
the programme phase (`phase`) and the remaining time. A paused printer or dishwasher shows its tile in
the warning colour with the share done and the time on one line.
Tap it to open the read-only print history for that Bambu Lab device. With a `task` entity,
Recorder supplies recent completed or failed jobs when the printer's local file cache is empty.
The history fills the screen width and groups prints by the day they ended, newest first. Each day
has a 00–24 axis with a block per print whose start is known, and one row per print with its time
range, duration, energy and cost. A job the printer reports as cancelled (Bambu Lab print error
`0300_400C` on the same device's `print_error` entity, within two minutes of `failed`) shows as
cancelled, not failed.

## Mains card and status power tiles with history (0.29.0)

The mains card on the now-playing view (`mains`) opens the same chart on a tap: on the voltage when
the tap lands on the voltage or its line, else on the power, for the last 24 hours; the chart
switches between the two. The card looks as before. The status page's power tiles (`status.power`)
open the chart too, with every other `status.power` meter to switch to. While a status tile's chart
is open the rotation holds the status page (`script.<prefix>_status_trend_open`, ended by
`timer.<prefix>_status_trend`), as the Air page's chart holds its room. A meter can be in both
places: as `mains` (or in `power_meters`) with the music, in `status.power` on the status page.

A `trend_events` item whose `measurement` is the mains power or voltage, or a `status.power` entity,
draws its bands or track under that chart and puts the layers icon on the card or tile:

```yaml
status:
  power:
    - {entity: sensor.desk_plug_power, label: Desk}
trend_events:
  - measurement: sensor.desk_plug_power
    label: 3D printer
    display: track
    rules:
      - {state: printing, when: {sensor.printer_print_status: [printing]}}
      - {state: idle, when: {sensor.printer_print_status: [idle, finish, failed]}}
```

## Music visual

With `music_visual: spectrum` or `level` (0.4.0) the now-playing view draws the room's music in its
wave strip: audio-sensor's `ambient-wave-card`, reading the aliases of the board marked
`music: true` (`sensor.music_spectrum` with `sensor.music_spl_offset`, or `sensor.music_level`).

- **Switching.** `input_boolean.<prefix>_music_live` (Live visualization, SPEC-025 amendment 1)
  turns the visual on; off, the now-playing card draws Ramka's own classic wave and creates no
  visual card (its `visual.live`). A fresh switch is off, and the seed and "Reset to defaults" turn
  it off: a home starts on Classic. `input_select.<prefix>_music_visual` holds the input's visual
  first, then the other (`spectrum`, `level`; no `classic`), and says which one Live shows; any
  other state draws the own wave too. The input only turns the feature on. Neither helper has
  `initial:`, so the choice survives a restart. Both are set in Home Assistant (the switch on the
  settings dashboard's Music page, the visual on its Live visualization sub-view), not on the
  tablet: the Controls page has no visual tile.
- **Loudness.** `input_boolean.<prefix>_music_loudness` (Live visualization sub-view, the
  Visualization widget) shows `sensor.music_level` in dB, rounded, in the strip's top right corner,
  small, in the palette's colour for that level (the visual's own colour range): the card's
  `loudness`. Off by default; hidden while the level has no number and while the strip falls back to
  the classic wave.
- **Without audio-sensor.** Ramka's render cannot read another component's inputs, so it does not
  check that the aliases exist. Without them the card falls back to the classic wave with an info
  icon; while `ambient-wave-card` is not loaded at all, the now-playing card draws its own wave.
- **The look is live.** Every option of the two visual configs names a helper (Live settings
  below): the flavour per kind (`input_select.<prefix>_music_spectrum_flavour`, `_level_flavour`),
  the palette, rise, fall, line width, tilt, the neutral and hot dB per kind and the redraw rate
  (`fps`: how often the browser draws, which cannot make the data newer; no settings page shows
  it, so it stays at its starting value, 30, unless changed in Home Assistant). The card reads their states on every update, so a change shows on the tablet at once.
  `music_visual_options` gives their starting values, key by key, for example
  `{level: {flavour: tide}, line_width: 3}`; absent keys take the card's defaults (spectrum `dune`,
  level `centre`, 30 to 70 dB SPL, the `series` palette, rise 200 ms, fall 4 s, 30 fps), the line
  Ramka's 2.8 px, the width of its own wave in that strip. The render checks them: a flavour of the
  other kind, a palette other than `zones`, `series` or `calm` (a palette of colour stops cannot be a
  select option), a number outside its helper's range, or hot not above neutral fails it.
- **What the card does with an unusable state:** `unknown` or `unavailable` (only while a helper
  does not exist yet) gives that option's card default, so the line falls to the card's 4 px. A hot
  set at or below neutral on the settings page is not stopped there: the visual shows the kind's
  default pair (30 to 70 dB) until it is corrected.
- Try flavours on the Ramka's settings, Music (Preview) before writing them down.
- The visual moves while `binary_sensor.<prefix>_media_playing` is on, as the wave does.

### Response profile (0.9.0)

The design and its reasons, with what was tried and dropped: SPEC-024
(`.ai/specs/SPEC-024-2026-10-31-music-response-profiles.md`).

A response profile sets how the visual reacts: rise, fall, hold, tilt and a six-range EQ. It does
not change the colour range: the neutral and hot dB values stay the user's own helpers whichever
profile is on, as do flavour and palette. `input_select.<prefix>_music_template` picks one. **Every
profile is editable and keeps its own values**:

- `custom`: the helpers above (`input_number.<prefix>_music_{rise_ms,fall_s}`,
  `input_boolean.<prefix>_music_tilt`) plus `input_number.<prefix>_music_hold_s` and
  `input_number.<prefix>_music_eq_{sub,bass,low_mid,mid,presence,air}` (−18…+12 dB, flat at first).
  Their ids are those of the Custom profile before the templates were editable, so a home's tuning stays.
- `behind_speakers`, `lively`, `calm`, `analyser`: ten helpers each,
  `input_number.<prefix>_music_<id>_{rise_ms,fall_s,hold_s,eq_sub,eq_bass,eq_low_mid,eq_mid,eq_presence,eq_air}`
  and `input_boolean.<prefix>_music_<id>_tilt`, with Custom's ranges. They start at the catalog's
  values for the template (the table in `templates/package.yaml.j2`); `behind_speakers` starts from
  the home's `fitted` EQ once that is not flat, else its `behind_speakers` EQ.

Only the user, the seed and the reset, and the EQ loader below write a profile's helpers; choosing a
profile writes none. `sensor.<prefix>_music_look` carries the selected profile (attributes rise,
fall, hold, tilt, eq, read from that profile's own helpers, each falling back to the profile's
starting value while its helper is unavailable) in the card's `look` shape; a select state that is
no entry id is Custom. Every ambient-wave-card of the visual (the now-playing view, the settings
preview) binds it with `look:`, next to its helper bindings, which the card reads while the sensor
is unavailable.

- **EQ presets.** `input_select.<prefix>_music_eq` loads a preset's six gains into the selected
  profile's EQ (`script.<prefix>_music_load_eq`, field `preset`; an id that is no preset writes
  nothing and logs a warning), then returns to `—`, no preset: one select serves every profile. The catalog carries `flat`, the WLED-derived curves, `bass_light`,
  `voices` and `sparkle`; `behind_speakers` is one measurement, a sensor on an amplifier between the
  speakers against the listening position (sub −5, bass −10, low mids −3, mids 0, presence +3,
  air +2 dB), and `half_match` half of it (−2, −5, −1, 0, +2, +1): a starting point, not this
  room's curve. `fitted` is flat until set. The input `music_eq_presets` replaces any of the three
  with the home's own curve, for example `{fitted: {bass: -6, air: 2}}` (a curve replaces the
  catalog's as a whole, a key left out is 0, so `{behind_speakers: {}}` makes it flat; an unknown
  preset or key, or a value outside −18…+12, fails the render). `fitted` comes from a pink-noise
  calibration: a profile's EQ adjusted until the bands sit level at 50–75 % of the window, the
  values copied into the input. Why each preset and profile is what it is: SPEC-024; where to put
  the sensor: audio-sensor's README, "Placement".

## Live settings

Since 0.4.0 every behaviour setting of the Ramka is a helper its automations and cards read live;
none has an `initial:` (Home Assistant would reset it at every restart), each is restored across
restarts. **Settings live only in Home Assistant**: the tablet's Controls page keeps only the
approach toggle it has had since 0.1.0.

| part | helpers | group |
|---|---|---|
| General | `input_boolean.<prefix>_near_enabled`, `input_number.<prefix>_{off_delay_s,brightness_min,brightness_max,near_cm,near_s,controls_hold_s,lux_max}` | presence_display |
| General | `input_select.<prefix>_theme_mode`, `input_boolean.<prefix>_settings_advanced` | pages |
| each view | `input_boolean.<prefix>_page_{climate,air,plants,photos,status,calendar,music}` | pages |
| Plants (with `plants`, 0.7.0) | `input_number.<prefix>_{plants_per_page,plants_page_s}` | plants |
| Climate (with `climate`, 0.9.0) | `input_number.<prefix>_climate_slots`; the widgets, `sensor.<prefix>_climate_rooms`, `input_boolean.<prefix>_climate_thresholds` and `input_select.<prefix>_climate_color_neutral` are group climate | climate_slots |
| Air (with `air`) | `input_boolean.<prefix>_air_<reading>`, `input_number.<prefix>_air_<reading>_{raised,high}` (the score's `_{fair,poor}`), `input_select.<prefix>_air_color_{good,fair,poor}` (0.9.0) | air |
| Music (with `music_visual`) | `input_select.<prefix>_music_{visual,palette,spectrum_flavour,level_flavour}`, `input_number.<prefix>_music_{rise_ms,fall_s,line_width_px,spectrum_neutral_db,spectrum_hot_db,level_neutral_db,level_hot_db,fps}`, `input_boolean.<prefix>_music_tilt` | music_visual |
| Music look (with `music_visual`, 0.9.0) | `input_select.<prefix>_music_{template,eq}`, `input_number.<prefix>_music_{eq_sub,eq_bass,eq_low_mid,eq_mid,eq_presence,eq_air,hold_s}` | music_look |
| Music profiles (with `music_visual`, 0.9.0) | per template (`behind_speakers`, `lively`, `calm`, `analyser`): `input_number.<prefix>_music_<id>_{rise_ms,fall_s,hold_s,eq_sub,eq_bass,eq_low_mid,eq_mid,eq_presence,eq_air}`, `input_boolean.<prefix>_music_<id>_tilt` | music_profiles |

- **Defaults.** The catalog's: approach on, off delay 300 s, brightness 16 to 204, near 100 cm for
  1 s, controls hold 5 s, full brightness at 200 lx, theme `dark`, every page on, Advanced off; the
  music values above. `settings_defaults` overrides the General ones for a home, for example
  `{off_delay_s: 600}`; an unknown key, a value outside its helper's range or `brightness_min` above
  `brightness_max` fails the render. The templates' fallbacks (`| int(…)`, `| float(…)`) are the
  same values.
- **Seeding.** The automation `<prefix>_settings_seed` runs at every start. While
  `input_boolean.<prefix>_settings_seeded` is off it hands `script.<prefix>_settings_reset` the
  groups that are still untouched and turns the flag on. A group is untouched when each of its
  numbers is `unknown`, `unavailable` or at its own minimum, which is what Home Assistant gives a
  helper without `initial:` and without a restored state (the sliders of issue #51). The
  presence_display group needs all seven numbers so; the pages group is new in 0.4.0 and is seeded
  whenever the flag is off; the music_visual group needs its four dB helpers at 0 and is also seeded
  after the flag is on, for a home that adds `music_visual` later; music_look (Custom's EQ and hold)
  and music_profiles (the templates' numbers) likewise, so a home that had the profiles before they
  were editable gets the templates' values at its next start. The number of Climate widgets has its own flag,
  `input_boolean.<prefix>_climate_slots_seeded`: its minimum (1) is also a home's choice, so it is
  seeded once, while the flag is off and the number is at 1 (or whenever it is `unknown`). **A home that already runs the
  Ramka keeps its tuning**: its numbers are not all at their minimum, so neither they nor the
  booleans of that group are touched; it gets every page switch on and the music defaults.
- **Reset.** `script.<prefix>_settings_reset` writes the defaults again. Field `page` (`general`, a
  view, `controls`, and with `music_visual` `music_sensor`, the music sensor's sub-view) limits it to that page's helpers, field `groups` (`presence_display`, `pages`,
  `music_visual`, `music_look`, `music_profiles`, …) to those groups; with both, the helpers in both; with neither, every helper and
  `input_boolean.<prefix>_ambient_music` too. It never touches audio-sensor's music source or
  calibration: a measurement is not a preference. The one audio-sensor helper it sets, while it is
  there, is the sensor update rate (`input_select.audio_sensor_music_spectrum_rate`, to `normal`),
  with page `music_sensor` or with neither field (Music's own Reset leaves it).
- **Sensor update rate.** The music sensor's sub-view shows audio-sensor's update rate (`eco`,
  `normal`, `fast`, an (i) telling what each does) while the selected board has one
  (`binary_sensor.music_source_rate`). `<prefix>_music_watching` keeps
  `input_boolean.audio_sensor_music_watching` on while any Ramka's music view is on, and `fast`
  applies only then; audio-sensor's README ("Latency and update rate") has the profiles.
- **Page switches.** `input_boolean.<prefix>_page_<view>` takes a view out live; the render is the
  outer limit (a view the render left out stays out whatever its switch says). The ambient pages:
  `sensor.<prefix>_ambient_pages` lists the rendered pages whose switch is on, in rotation order;
  the loop, the swipes and swipe up step through that list. It is never empty: with every switch off
  it lists the first rendered page and its attribute `all_off` is `true`. A page switched off while
  it shows leaves at the end of its stage (at most 50 s, the photos), or at once with a swipe.
  Music off: `binary_sensor.<prefix>_music_view` stays off, so ambient shows the rotation while the
  player plays. Calendar off: the calendar buttons on the controls hide and
  `script.<prefix>_show_calendar` does nothing.
- **Theme mode.** `input_select.<prefix>_theme_mode` (`dark`, `light`) sets the server's default
  theme, `ramka-dark` or `ramka-light` (`themes/ramka.yaml`), through the automation
  `<prefix>_theme_mode` at start and on every change. That reaches every browser and user whose
  profile theme is "Backend-selected", on every dashboard, not only the tablet; the Ramka's views
  carry no theme of their own. A user who wants another look picks a theme in the profile. The
  two themes hold one mode each (`modes: {dark: …}`, `modes: {light: …}`, the series colours): the
  frontend forces a single-mode theme into that mode and draws its own defaults of it, whatever the
  browser's dark-mode setting (`themes/ramka.yaml` names the frontend version). That an open page
  follows a change without a reload is inference until staging shows it (SPEC-021).

## Settings page

The "Ramka settings" dashboard (`dashboards/ramka-settings.<lang>.yaml`, one per language the home
renders) changes every live setting from Home Assistant. It is for admins: a YAML dashboard cannot
restrict itself, so the home's `configuration.yaml` entry does, with `require_admin: true`, and it
stays out of the kiosk user's sidebar. Add it by hand (the catalog does not render
`configuration.yaml`); until it is there `domosenso status` prints `missing-dashboard-entry
dashboards/ramka-settings.<lang>.yaml`.

```yaml
lovelace:
  dashboards:
    ramka-settings:                  # the URL path needs a hyphen
      mode: yaml
      filename: dashboards/ramka-settings.en.yaml   # or .de / .pl
      title: Ramka settings
      icon: mdi:tune-vertical
      show_in_sidebar: true
      require_admin: true
```

- **Pages**, in this order: General, Climate, Air, Plants, Photos, Status, Calendar, Controls,
  Music, About. Every page but About starts with a short header (SPEC-024): the page's title (the tab's own
  name, as its tooltip shows it), then what its view shows, what it is for
  and when it is on the screen (the ambient rotation for Climate to Status, the calendar button for
  Calendar, a hand near the tablet for Controls, the playing media player for Music); General's
  explains the Ramka as a whole. With `preview_dashboard` (the default) the header ends with a link to the preview
  tab of the same path (General: the preview's first tab); `preview_paths` names the preview
  dashboard per language when it is not at `ramka-preview`. Every view's page (Climate to Music,
  Controls aside, which has none) has its view's switch at the top (with a note while it is off),
  and every page but About ends with "Reset to defaults" for that page; General's resets every
  setting. Each asks for a confirmation. Each page also lists its render-time inputs read-only with
  this render's values (General: the screen size; Controls: the radar, the player, the awnings and
  the lights).
- **Controls** (0.9.0, SPEC-024): when the controls come up. In Basic "Controls on approach"
  (`input_boolean.<prefix>_near_enabled`), in Advanced the near distance and time and how long the
  controls stay up; these were General's. Its Reset sets these four.
- **Basic and Advanced.** The Advanced cards (General: lux for full brightness; Controls: near
  distance and hold, controls hold; Music: the flavours, line width, the profile settings and the
  colour range; Photos: the albums;
  Air: the limits; Climate: the rooms) show while "Show advanced settings"
  (`input_boolean.<prefix>_settings_advanced`) is on; it sits on General and on every page with
  Advanced parts (Controls, Music, Photos, Air, Climate).
- **Open the Ramka view** (General): the tablet's dashboard in this browser, header and sidebar
  shown (`/<path>/ramka?disable_km`), in the page's language when `dashboard_paths` maps it, else
  `dashboard_path`. A desktop browser lays out the view for its own window, not the tablet's
  1100 × 720, so it shows the values, not the tablet's exact layout.
- **Language** (General): render-time. Each language is its own Ramka dashboard, and the tablet
  shows the one it opens (the tablet user's default dashboard, or the Companion app's start page);
  General says so. A live switch waits for the spike (SPEC-021, "language, a spike first"), which
  has not run on the tested tablet yet.
- **Photos**: photos per series (5), the time per photo (10 s), the photos before one comes again (1000), the folder levels in the caption
  (1, 2, 3 or all; 1 shows the photo's folder only, SPEC-057) and, in Advanced, the albums (their
  own section, in the right column next to Basic; the render-time inputs and Reset below): a
  summary of the choice and Choose albums, which opens the album picker, a dialog listing every
  folder of `photo_dir` that holds photos at some depth, as a tree (ticking a folder chooses
  everything inside it; unticking one inside leaves the ones above it ticked). Each folder shows how many
  photos it holds with the folders inside it, `38 / 78` where some are left out. It filters by the folder's path (showing each match with its parents),
  shows all, the ticked or the unticked albums, sorts siblings by the date at the start of the name (`DD.MM.YYYY`, a span
  `DD.MM-DD.MM.YYYY`, `YYYY-MM-DD`, `YYYY`; else a year anywhere) or by name, and selects or deselects
  every album shown at once (Select all, Deselect all). Ticks are a draft: Save writes them once, Cancel or Escape drops them.
  "All albums" is every album, later ones too; under it every box shows ticked, and unticking a few
  keeps the others as a choice of their own. Unticking "All albums" brings back the ticks from before
  it; a choice saves only with an album ticked. The list follows the folder: the photo index sends it
  after each run (at start, every 15 minutes). The choice is kept by `sensor.<prefix>_photo_albums`
  over a restart; a chosen album whose folder is gone stays ticked, marked "not found", and is skipped
  until it is back.
- **Colours** (SPEC-024). Every colour a setting picks comes from one list, the Ramka's named colours
  (`cards/lib/colours.js`): green, teal, blue, light blue, purple, pink, magenta, amber, orange,
  red, grey, each a series colour of the Ramka's theme, so it follows the theme mode. A select
  stores the colour's id. Every colour choice shows the colour itself: the value and each choice
  of its list have the colour's dot in front (the climate picker's swatch), the names in the page's
  language. The settings page's colour selects are `custom:ramka-colour-select-row`
  (`cards/colour-select-row.js`, an entities-card row: entity, name and the page's `lang`; a pick
  calls `input_select.select_option`), the Custom widget's dialog has the same list
  (`cards/lib/colour-list.js`). The list opens as an overlay below the value (above it without
  room, scrolling when long, over the cards without moving them): a tap opens it and picks, a tap
  elsewhere or a scroll closes it; by keyboard an arrow, Enter or Space opens it, the arrows, Home
  and End move, Enter or Space picks, Escape closes only the list.
- **Climate** (widgets: SPEC-024): in Advanced, the number of widgets (`input_number.<prefix>_climate_slots`, 1 to 20,
  default 10), the switch **Threshold-based colours** (`input_boolean.<prefix>_climate_thresholds`,
  default off), next to it **Neutral colour** (`input_select.<prefix>_climate_color_neutral`, a named
  colour, default green) and one row per widget (`climate-rooms-card`). Every row is a widget of a type,
  chosen in the dropdown of its header; a new row is Empty:
  - **Temperature**: a temperature sensor and a humidity sensor;
  - **Air quality**: a CO₂ sensor and a PM2.5 sensor;
  - **Custom**: any two sensors with a reading: a unit, a state class (`measurement`, `total`,
    `total_increasing`) or a number for a state, so a score without a unit (an indoor air quality
    score) can be picked;
  - **Empty**: an empty tile on the Ramka, the size of the others, so widgets can be placed where
    they should sit in the grid; empty rows at the end are left out.

  Each reading is picked with Home Assistant's entity picker, which searches as you type, of the
  sensors with a reading of the type's device class (`temperature`, `humidity`, `carbon_dioxide`,
  `pm25`; every sensor with a reading when the home has none of that class); a plain dropdown if the
  picker cannot be loaded. A new type keeps the name and the readings that fit it. Each row's
  **Settings** opens a dialog (a modal over the page; Escape, a tap beside it or Cancel close it):
  a Temperature widget's comfort ranges (temperature 20 to 24 °C and humidity 40 to 60 % unless
  set), kept in the widget; an Air quality widget's limits, which are the Air page's own helpers
  (`input_number.<prefix>_air_{co2,pm2_5}_{raised,high}`, fair from and poor from, a change shows
  on the Air page too; a reading without them, as in a home whose `air` input lacks it, is said to
  be not set up); a Custom widget's colour, a dropdown of the named colours or Neutral (the neutral
  colour, its dot that colour), stored as the colour's id (a theme slot number stored by the build before reads as its
  colour, and the next save stores the id). The order changes by dragging a row by its handle
  (mouse, touch or pen: pointer events, so it works on the tablet and a phone) or with the row's up
  and down buttons (keyboard, screen readers); the picker is a plain ordered list, not the Ramka's
  grid.

  The tiles and both 7-day charts follow the rows: the n-th widget with a reading (empty ones
  skipped) in series colour n, in its tile's main value, the picker's dot and its chart lines (also
  when an earlier widget has no second reading), outside last; Air quality widgets have no chart
  lines (CO₂ and PM2.5 are no temperature or humidity). The series colours are the theme's
  without its threshold colours (blue, amber, red, orange, light blue): slots 4, 5, 6, 9, 11, 10 in
  turn. With **Threshold-based colours** on, the tiles colour by the thresholds instead: a
  Temperature widget's temperature and humidity blue below their range, the neutral colour within,
  red above; an Air quality widget's CO₂ and PM2.5 in the Air page's colours, good, fair or poor by
  the Air page's limits, so the Ramka and the Air page agree; a Custom widget's main value in its
  chosen colour, else the neutral colour. The chart lines keep the series colours, and the layout is the same either way. A
  reading shows its sensor's unit (without one, a Temperature widget's °C and %, an Air quality or
  Custom widget's none), an empty name becomes the sensor's area. Fewer widgets than
  filled rows deletes nothing: the widgets beyond are kept but not shown on the Ramka, and the
  picker says how many there are, with a button to remove them. The rows are kept by
  `sensor.<prefix>_climate_rooms` (attribute `rooms`: up to twenty widgets, each
  `{type, label, main, extra, ...}` or `{type: empty, spacer: true}`, never an empty one at the end;
  state: how many have a reading); an entry from before the types reads as Temperature when its
  main sensor is a temperature, else Custom, and is stored so at the next save. The defaults (and
  the reset) are the first ten of `climate`, Temperature widgets of their temperature and humidity.
- **Air**: a switch per configured reading (off leaves its tile out, the others share the room)
  and, in Advanced, the two limits of each where its colour changes, "… fair from" and "… poor
  from" (the score: "fair below", "poor below"; the helpers keep their ids,
  `input_number.<prefix>_air_<reading>_{raised,high}`); the defaults are those in "Dashboards and
  cards". An unusable limit keeps the default. Also in Advanced, the three colours:
  **Good colour** (the neutral one), **Fair colour** and **Poor colour**
  (`input_select.<prefix>_air_color_{good,fair,poor}`, named colours, default green, amber, red),
  read live by the air-card and by the Climate page's Air quality widgets; reset and seeded with
  the other Air settings.
- **Calendar by URL** (Calendar): links to Home Assistant's own add flows for an ICS link
  (`remote_calendar`) or a CalDAV account (`caldav`, see `components/calendar`), and the step after:
  the new `calendar.*` entity into `calendar`, a render and a deploy. Entering the URL or a password
  is a human step in Home Assistant.
- **Not configured.** A view the render left out (`climate`, `air`, `plants`, `photo_dir` absent,
  or `status_page: false`) shows only a note naming its input and the way to add it: the inputs
  file, `domosenso render ramka` and a deploy. Without `music_visual` the Music page keeps the
  now-playing switch and says the same of the visual.
- **Preview** (Live visualization): the now-playing card's two visual configs, bound to the same
  helpers but without `active`, so they draw while nothing plays; while Live is on the one the
  visualization select names shows; with Live off a note says the Ramka draws Classic, as it does
  in a home without audio-sensor (its music source select unavailable), where the card's element
  does not exist. Each is 63 px high, the strip on the 1100 × 720 tablet, and
  as wide as the page: on a desktop browser or the tablet that is the strip's own proportion; on a
  phone the strip is narrower at the same height.
- **Music page layout** (0.9.0, SPEC-025 amendment 1): the page switch, the **Live
  visualization** switch and "Live visualization ›", the way to its sub-view (shown with the switch
  off too, so the visual can be set up first); while the switch is off a note says the Ramka shows
  the Classic wave. Then the render-time inputs and the Reset (the two switches).
- **Live visualization** (0.9.0, SPEC-025 amendment 1): a sub-view of Music
  (`/<settings path>/music-live`, `subview: true`: no tab; its back arrow returns to Music), every
  setting of the visual. Two conditions drive it, V (Live is on: the visual needs a sensor) and A
  (V, and the selected sensor has the visual's ability). In order: the Preview across both columns,
  with the fallback notice (none while Live is off); the **Music sensor** widget, always: the source
  select (audio-sensor's, hidden in a home without it), a line naming the sensor's abilities and
  "Sensor settings ›" (to the sub-view below, while a sensor is selected that has an update rate or
  a calibration); the **Visualization** widget, with V: the mode (spectrum or level, an (i) saying
  what each draws), the spectrum's flavour (dune, halo, bars, and the home's own
  `music_visual_options` flavour if it is another; the level has no flavour row), the Loudness switch and the Advanced
  switch; the **Colour range** (Advanced and A); **Advanced: response profile** (Advanced and A),
  one card: the profile select with its (i), then the selected profile's rise, fall, hold, tilt,
  the EQ preset select and the six EQ gains (the EQ with the spectrum only). The line width, the
  palette and the redraw rate have no row. Its Reset (`page: music_live`) sets the visual's
  settings, every profile and the colour range.
- **Music sensor** (0.9.0, SPEC-025): a sub-view of Live visualization
  (`/<settings path>/music-sensor`, `subview: true`: no tab; its back arrow returns to Live
  visualization), the selected board's own settings. A
  header with the board's area and its abilities; the Live visualization preview; the update rate with
  `rate`; the mic gain, read only, while a sensor is selected and its gain reads (it hides on
  `unavailable` and `unknown`); the Calibration with `calibration`, below it; a Reset of the update rate only, with `rate`. The paths come from
  `settings_paths` (default `ramka-settings`), as the preview's links. The rule for later features:
  a setting of the sensor itself goes here, with its ability; a setting of a visual goes on Live
  visualization, with V and A.
- **Response profile** (Live visualization, 0.9.0): the profile select has an (i) at its end
  (`custom:ramka-info-select-row`, `cards/info-select-row.js`): hovering with a mouse shows the
  selected profile's purpose, best use and why / when (translated; the select shows the ids) in a
  floating tooltip beside the (i) (below it, above when there is no room, kept inside the window,
  over the cards without moving them), a tap pins it open on a tablet or phone, a tap elsewhere,
  Escape or a scroll closes it. Under it, in the same card, the rows of the selected profile
  (conditional rows on the select; Custom also for a state that is no template id): rise, fall, hold, tilt, the EQ preset
  select (with an (i) that tells what the selected preset does, its best use, why / when, and its
  curve, "Curve: sub −5 dB, bass −10 dB, …", built at render time from the preset table with the
  home's `music_eq_presets`; a flat one says so, and `fitted` that it is flat until set), and the six EQ ranges. The Colour range grid holds the
  four neutral and hot dB values, which no profile changes. The sub-view's "Reset to default"
  restores everything on it, every profile included.
- **Calibration** (the music sensor's sub-view, with `calibration`): the offset in use with
  "calibrated" or "estimate", the note, the procedure, the measured offset and note inputs and
  "Apply the calibration" (`script.audio_sensor_apply_calibration`); the mic gain (read only:
  changing it is a flash) is its own row above. Ramka's render cannot see audio-sensor, so these
  rows follow its ability sensors, which a home without audio-sensor does not have (a missing
  entity reads unknown or unavailable in a visibility condition: hidden either way). No reset
  touches the calibration: a measurement is not a preference.
- **Music strip** (SPEC-043, the music sensor's sub-view, with audio-sensor's `strip` ability):
  `light.music_strip` (on/off, brightness and style in Home Assistant's more-info), **Strip uses the
  Ramka palette** (`input_boolean.<prefix>_music_strip_palette_sync`, off by default: on, every
  change of the music palette goes to the strip through `script.audio_sensor_music_strip_palette`)
  and a link to the board's device page for the strip's other settings, which the Ramka does not
  rebuild. Hidden while the selected sensor has no strip; the sub-view's Reset turns the sync off.
- **Option values** (`dune`, `series`, `dark`) read as they are: helper options are English, and a
  YAML `input_select` has no translated labels.
- **The standing rule, for implementers:** every Ramka extension updates the settings dashboard in
  the same change. A new behaviour gets its live setting on its view's page, Basic or Advanced,
  belongs to one page and one group, and is covered by the page's reset and the global one;
  `tests/test_ramka_render.py::test_every_setting_is_on_a_page_and_reset` fails on a helper that is
  neither a named state helper nor on a page, and on one on a page that the reset does not set.

## Notices on the classic Ramka (0.42.0)

The dashboard renders `custom:notices-card` once in its first section (SPEC-083). With the notices hub
(its state, a numeric `kinds_index`, the strings of the user's language loaded: Home Assistant's
profile language, not the dashboard's) it draws five places;
without it, nothing.

| place | shown while | answers |
|---|---|---|
| pill, top zone's right half | mode `ambient`, notices at `glance` and none at `interrupt` | a tap brings the controls and the centre |
| button, top right | mode `controls` (hidden on the plan) | opens the centre |
| centre, full screen | open and mode `controls` | Later (`snooze`), Dismiss (`dismiss`), Show again (`restore`, hub 0.2.0), Show {page}, Details |
| banner, top | mode `ambient`, a notice at `interrupt` | OK (`acknowledge`: the notice becomes the pill), Show {page} |
| full screen | any mode, a notice at `alarm` | Acknowledge (`acknowledge`: it becomes the banner), Show {page} (acknowledges first) |

- The ambient screens (Climate, Air, Plants, Photos, Status, the music player and the HiFiSync view)
  have a 48 px top zone whether a notice shows or not, so nothing on the page moves when one appears
  (SPEC-083). `corner-taps-card`'s `zone` (`{entity, states}`; the dashboard sets
  `input_select.<prefix>_mode` / `[ambient]`) turns it on: `--ramka-zone-h: 48px` on the document root,
  48 px more top padding on the view in the same frame, and the first section floated out of the grid. Each
  ambient screen's flexible card subtracts `var(--ramka-zone-h, 0px)` (Climate shares it: its rooms and
  its two charts give up 24 px each), so the screens begin at 56 px and end 8 px above the bottom. The zone holds no control, reading or label of the page; the photo layer
  and the HiFiSync view still fill the screen. Its left half shows a quiet title (18 px, grey, one
  line, taps pass through) that the screen's card publishes (`cards/lib/ramka-zone.js`, key
  `zone_title`): the date on Climate (`clock-weather-card`, whose own date line goes), the room on Air
  (`air-card`, whose title row goes), "Plants · 2 / 3 · to tend: 1" on Plants (`plants-card`, whose strip
  keeps only its dots); Status, Photos and the music screens have none. The calendar, the controls, the
  preview's frames and a dashboard whose `corner-taps-card` has no `zone` are as before. Outside kiosk
  mode (Home Assistant's header, a docked sidebar) the title, the pill and the weather banner follow the
  view's box, which `corner-taps-card` measures when the zone turns on, on resize and on navigation
  (`--ramka-zone-x`, `-y`, `-w`, `-r`). In the HiFiSync view the page name follows the product name in
  the zone's left half ("HiFiSync · System") and never moves; without the zone its header is as before.
- The pill sits in the zone's right half: 40 px high, 4 px from the top and 16 px from the right edge,
  its text 20 px, its touch target the zone's 48 px. It shows only on the ambient pages and the button
  (also top right) only on the controls, so they never meet. A long text grows it leftwards, at most half
  the screen less 32 px, and ends in an ellipsis. Its outline and icon take the severity colour of what
  it shows (several notices: the highest among them), as the banner and the centre's chip do. A home
  that sets `corner-taps-card`'s optional `right` (a top-right target leaving the kiosk dashboard; the
  Ramka's own dashboard sets none) has that 72 px target over the pill's right end: a tap there leaves
  the dashboard instead of opening the centre. The notice banner (72 px) covers the zone; while it shows
  the zone's title and the weather banner are hidden (outside kiosk mode the banner would not reach them).
- Several notices that are all `info` read "N notices" under the info icon, not "N alerts" under the
  warning triangle.
- While the pill shows, its box is published to the page as `--ramka-notice-pill-w` (how far from the
  screen's right edge it reaches, with a 12 px gap) and `--ramka-notice-pill-h` (its bottom edge and the
  gap) on the document root; both are absent otherwise. They are measured again whenever the pill's box
  changes size, and each change raises the window event `domosenso-notice-pill`. Without the zone the
  music view's HiFiSync header reads the width and keeps its page name left of the pill; with the zone
  nothing in the catalog reads them.
- The pill and the banner are opaque black, so a page title or the music view's logo under them does not
  show through. The button is always compact (44 px, the bell with the count as a badge), with or without
  the weather warnings button beside it; its accessible name says "Notices" and the count. In the centre
  the title and Close stay while the list scrolls, a fade at its lower end says more lines follow, and an
  active line's chip takes the notice's severity colour (critical red, warning amber, info neutral). Lines
  of one kind at the same level and severity read in natural order ("Sensor 2" before "Sensor 10", in the
  user's language); otherwise the centre keeps the hub's order. Their text is white whatever Home
  Assistant's theme.
- Show {page} calls `script.<prefix>_notice_open` with the page: it leaves the controls (hold timer
  cancelled, the music face off, mode `ambient`) and calls `script.<prefix>_screen_show`, only while the
  tablet shows the classic Ramka and only for a page among the `screens` of `sensor.<prefix>_screen`.
  When a queued `script.<prefix>_show_controls` lands between the mode and the page, it runs once more.
- While a press waits for the hub (up to 30 s) its response button is disabled. In the centre and the
  banner Show stays enabled; on the full screen Show acknowledges first, so Acknowledge and Show both
  wait while the press does. A rejected call or a timeout is said in the place for 6 s. Close, Show and Details in the
  centre do not restart the controls' hold; the centre closes when the hub mode is lost. The classic
  Ramka sends no `presented` receipts, so the hub's daily cap does not count its banners.
- The wake: `sensor.<prefix>_notice_demand` is `none`, `interrupt` or `alarm`, the highest `hub.attention`
  among the hub's notices that are not hidden (attribute `count`: those at `interrupt` or above).
  Automation `<prefix>_notice_wake` turns mode `off` into `ambient` and runs `script.<prefix>_screen_on`
  when it rises or `count` grows; from `none` only when `none` had lasted 10 s (a template reload
  re-creates the demand at `none` for a moment: no wake; nor a new notice within 10 s of the last one
  leaving). If nobody has been present for
  `off_delay_s` at the end of that delay (a radar that is `unavailable` or `unknown` counts as nobody),
  the mode is not `controls` and the demand is not `alarm`, it sleeps the screen again with
  `<prefix>_presence_off`'s steps: a banner lights an empty room for that long. When someone the radar
  misses taps the woken screen into the controls, the wake stops there: the controls time out to
  `ambient` and the screen stays lit until the radar next reads `off` for `off_delay_s`. An automation
  reload during that wait ends the run the same way (as it does for a pending `<prefix>_presence_off`). On the classic Ramka an `alarm` holds the screen: `<prefix>_presence_off` does not sleep it and
  sleeps it `off_delay_s` after the demand leaves `alarm` when nobody is present; after a start
  `<prefix>_reconcile_after_start` wakes the screen for it as for someone present (an `interrupt` from
  before the start wakes nothing). While the hub entity is unavailable or unknown the demand keeps its
  last state and count, with no time limit: under an alarm the screen stays lit until the hub returns,
  Home Assistant restarts or the template entities reload, also after Acknowledge on that screen; a
  missing hub gives `none`. Under Ramka NG an alarm notice holds nothing.
- The card and the demand read the hub alike but for one thing: the card needs the strings file of the
  user's language (`/local/domosenso/notices/<lang>.json`), the demand does not. With that file missing
  (a 404, a language the kind index did not write) the card draws nothing while the package still wakes
  the screen, and holds it lit for an `alarm`. The same holds for a card built during a hub outage until
  the hub returns.
- The weather cards step aside per family: when the hub's strings have a `weather` entry the weather
  banner draws nothing, the warnings button is hidden, the warnings list opens only from a weather
  notice's Details in the centre, and `input_select.<prefix>_weather_banner` has no effect. Without a
  `weather` entry both stay beside the notices card: the weather banner in the zone's left half (4 px
  from the top, 40 px high, after the zone's title, which is then capped at 40 % of the half; hidden while
  the notice banner shows),
  the warnings
  button left of the notices button; without the hub both are as before, the banner in the zone where
  there is one.
- Known gap: the Ramka's own three kinds (charger, open contact, rinse aid) are produced only with the
  `ng` input. A home with only the classic Ramka gets none of them from the hub.

### The full-screen notice (0.42.0)

`custom:notices-card` shows a notice at attention `alarm` over every page, with the timer alarm's beeps
in runs of 300 s while the page is visible. What a browser cannot do, so a device check stays manual:

- play before the first touch after a page load: a reload after a deploy leaves the screen silent until
  it is touched (the full screen says so);
- play while the page is hidden;
- choose the volume stream of an alarm;
- wake a sleeping screen: the package's automation `<prefix>_notice_wake` does that.

The page has one sound for its notices cards: after Home Assistant rebuilds the dashboard on a page
already touched, the new card plays at once.

On a device, check that the sound comes after a reload without a touch in the Companion app's WebView
and in Frame's, that a notice at `interrupt` or `alarm` lights a dark screen, that an `interrupt` lets an
empty room's screen sleep again after `off_delay_s`, and that an alarm keeps it
lit.

## Ramka NG (preview)

Ramka NG is a second frontend for the Ramka, next to today's one (SPEC-072). It is a calmer,
redesigned dashboard on one custom card, `custom:ramka-app`, for a wall tablet or an iPad in the
hand. Today's Ramka is not changed or retired, and each screen can go back to it. The design is in
`docs/superpowers/specs/2026-12-07-ramka-ng-design.md`. This is a preview: off by default, and
without the `ng` input nothing changes.

### What it is

One shell, two modes:

- **Ambient**, for reading from a distance: few, large things, no rail. It is what the screen shows
  while nobody uses it.
- **Dashboard**, for a person at the screen: a rail on the left with the pages, a header with the
  page's title and its views, the attention pill.

A tap anywhere on Ambient opens the Dashboard (a card opens its own page, the pill its item); the
screen goes back to Ambient after the time set in *Back to Ambient*. Both modes have a landscape and
a portrait layout (1100 × 720, 1280 × 800, 1180 × 820 and 820 × 1180), and every screen draws from
the same Home Assistant helpers, so a wall tablet and an iPad show the same home.

### Ambient

The layout follows the screen's placement:

- **Across the room** (`far`): Inside (the rooms' temperature with today's range and the curve of
  the day), Outside on its sky with the weather, the CO₂ of each room, the event on now, the player
  while it plays, the photo.
- **Near the sofa** and **in the hand** (`near`, `hand`): the screen's room in more detail, its air,
  the other rooms in a strip, the event, the player and the photo.
- **Empty**: a screen whose config has no room sensor shows the photo, the weather, the event on now
  and the player.

Ambient's screens, each built to be read from across the room:

| screen | shows |
|---|---|
| `overview` | the layout above |
| `climate` | every room as a tinted tile with its range and the curve of the day, the outside on its sky; left and right step to one room |
| `air` | one or two rooms: the CO₂ large with its last 12 hours and the other readings; three or more: CO₂ by room |
| `plants` | groups of up to six plants, including the final partial group |
| `plan` | the configured floor plan |
| `photos` | the shared series or short breaks from one local album per pass |
| `calendar` | today's and the next days' events |
| `appliances` | the washers, dryers, dishwashers, speakers, air conditioners and TVs: every room at once, left and right each room ([below](#appliances-0550-spec-101)) |
| `energy` | the energy at this moment, as on the page Energy |
| `energy_installation`, `energy_forecast` | the wiring and the solar forecast, each where the page Energy has that view |

**Gestures on Ambient**: swipe up or down for the next or previous screen of the rotation list; swipe
left or right for the views of the screen on show (one room on Climate, the next photo on Photos,
the HiFiSync views on the music). Tap a full-screen Ambient photo or the clock to return to
Dashboard Home in one step, in both separate and interleaved mode. Tap the overview thumbnail
to enlarge that picture. Open Photos from the Dashboard rail for the dedicated slideshow.
A swipe restarts the rotation's timer.

`status` is no screen of Ambient since 0.64.0; the page Status stays in the Dashboard.

**Rotation is opt-in** (*Turn through screens* in Settings, `input_boolean.<p>_ng_<s>_rotate`): on,
Ambient normally gives each screen 20 s. Plants stays for at least 20 s and finishes
every group. In the optional interleaved mode each photo gets its configured time after loading.
A stalled load times out after 12 s. The screen list lives in `input_text.<p>_ng_<s>_rotation` (first value
`overview,climate,air,photos`; `calendar` can be added). Off, Ambient stays on one screen, and the
swipes still move through the same list. A list without `overview` starts with its first screen.

**The overview has its own list** (0.84.0, SPEC-111): *Overview* in Settings chooses its parts for this screen: `photos`, `climate` (the temperature), `weather`, `air`,
`music`, `calendar` and `status` (the shortcuts to a machine that needs attention: one of `appliances` that has to be emptied and is done, paused or in error, and what only `status` knows). All are listed; those the home has not or the layout cannot show are greyed out.
Near the sofa the weather is a line of the temperature card and goes with it. `input_text.<p>_ng_<s>_overview_hidden` holds the parts left out; empty shows every part. The music is a low card that shows while the
player plays and for ten minutes of a pause. An overview with nothing to show gives way to the list's first other screen; as the only screen it shows every part.

**Pause** (0.71.0, SPEC-111 amendment 1): while the screens turn, a button in the header, left of Controls, keeps the one on show, without a
time limit. What a screen turns by itself goes on: the photos of the show, or in interleaved mode those of the break on screen, over and over.
Neither the music nor an appliance takes a paused screen. A swipe still changes the screen, and the new one
stays. The pause is the browser's own, so each screen has its own; it ends with the button, a reload, or when the tablet's screen goes off or *Turn through screens* is switched off.

**Music takeover** (`input_select.<p>_music_mode`, the same helper as today's Ramka): with
`takeover`, while the player plays, Ambient's music screen (the cover, the track and its progress,
the quality line, the visual, and with HiFiSync the system and the room in turn) stands in for the
screen on show; when it stops, Ambient goes back to the screen it left. A swipe up or down leaves the
music until the player stops. With `rotation`, `music` joins the rotation list while the player
plays. A tap opens the Music page.

**Per screen** (0.64.0, SPEC-111): *Music in Ambient* in Settings (`input_select.<p>_ng_<s>_music_mode`) is `takeover`, `rotation`
or `off` for that screen alone. Its first value `home` follows the home's helper above, and shows nothing while the home's Music page is
switched off. A screen with `local: true` keeps the choice in its own browser.

### Dashboard

The rail lists the pages this home's inputs give (a page with nothing to show is left out):

| page | shows | views |
|---|---|---|
| Home | the screen's room: climate, air, its music, its lights and blinds, the other rooms, the event on now | |
| Controls | the player, the lights with *All lights off*, blinds and awnings, actions, timers | Switches, Plan (the floorplan component's card, when it is installed) |
| Climate | the temperature chart with the outside band, the rooms with the week's range, humidity, pressure | 24 h, 7 days (the header's switch) |
| Air | the readings with sparks, the chart with the limits and trend events, the rooms | 24 h, 4 h (the header's switch) |
| Appliances | washers, dryers and dishwashers as they work ([below](#appliances-0550-spec-101)) | one per Area |
| Music | the player across the page, the volume, the quality line, the visual | Now playing, System and Room (with HiFiSync) |
| Photos | the photo across the page, its caption, *Stay here*, *Next event* | the previous and next photo |
| Plants | the plants and their moisture, hydroculture apart | its pages, when the plants need more than one |
| Status | one tile per contact, lock, cover, power reading, the dishwasher and the printer; a tap opens its sheet | |
| Calendar | today with its events and the to-do list, the next six days | |
| Settings | this screen's settings, below | |

In Ambient, one or two plants get larger photos when space allows. Their soil moisture
charts use up to 24 hours of five-minute Recorder means, spanning the available samples
from the second point onward. Gaps over ten minutes break the curve. The first and last
labels are local sample times and means. The headline percentage is the current reading.
Larger collections keep the seven-day hourly chart. Dashboard cards retain their own range.
Hydroculture plants have no soil chart.

**Gestures in the Dashboard**: the rail changes the page; swipe left or right steps the page's views
(Controls, Music, Photos, Plants); Climate and Air change their range with the header's switch.
Opening a page or a view never switches anything; a tap on one control calls one service.

### Settings, per screen

Settings on the rail holds the screen's own settings. Each writes one of the screen's helpers, so it
is the same on every device that opens the screen; the settings dashboard's "Ramka NG" page shows
the same helpers.

| setting | values | first value |
|---|---|---|
| This screen (placement) | across the room, near the sofa, in the hand | the input's `placement` |
| Back to Ambient | never, 30 s, 1 min, 5 min, on its stand | 1 min; on its stand for `hand` |
| When someone walks up (approach) | open Controls, open Home, stay in Ambient | Controls |
| Controls on this screen | the lights, covers and player of the inputs; a device unticked is hidden on this screen | every device |
| Turn through screens (rotation) | off, or every 20 s through the chosen screens | off; overview, climate, air, photos |
| Overview | what the overview shows: photo, temperature, weather, air, music, calendar, machines that need attention; greyed out when the home or the screen has nothing for it | every part |
| Appliances: in Ambient (with `appliances`) | by the list, while active, in front | by the list |
| Appliances: motion (with `appliances`) | full, calm, none | full |
| Look: theme | dark, light | dark |
| Look: look | sharp, editorial, warm | sharp |
| Look: typeface | Geist (shipped with the Ramka), system, a home's own (the system face for now) | Geist |
| Frontend (the tablet screen only) | Today's Ramka (`classic`), Ramka NG (`ng`) | `classic` |
| This device | open this screen on this device, Forget | nothing remembered |
| Exit | tap: the Overview; hold: this dashboard without kiosk mode | |

- *When someone walks up* uses the tablet's presence sensor (`binary_sensor.<p>_near`) and only
  opens a page, never switches. A handheld has no presence sensor: it opens when picked up and tapped.
- *On its stand* reads the screen's `stand` sensor: `Charging` or `Full` is Ambient, lifted off is the
  Dashboard.
- A `?look=` URL parameter wins over the look helper.
- *This device* is kept in the browser's local storage, on this device only: the NG dashboard then
  opens this screen whichever view it starts on (iOS starts at the dashboard's first view). `?screen=here`
  on the URL shows the view of the URL instead, for a desktop preview.

### Alerts

`sensor.<p>_attention` holds the items now needing a person, in the order they started. The pill in
the header shows the first one or their count; a tap opens its page or sheet, and the rail marks the
pages with an item. Sources:

- `air_<room>`: a room's CO₂ above the air policy's high limit (opens Air);
- `weather`: `binary_sensor.weather_warning` on (the warnings sheet);
- `charger`: the tablet's charger alert, 30 minutes after it started (the status sheet);
- `plant_<id>`: a plant below its `min_moisture` (opens Plants);
- `contact_<id>`: a `status.contacts` item with `open_limit` open that many minutes (opens Status);
- `dishwasher`: done, and its `status.dishwasher.rinse_aid` entity low (opens Status).

Coral is used for these and for nothing else.

### Notices (0.41.0)

The Ramka raises three kinds of home notice (SPEC-076, SPEC-078), declared in `notices.yaml`; the
notices hub (component `notices`) reads them from `sensor.ramka_notices`. The entity id is the hub's
carrier, `sensor.<component id>_notices`, whatever the home's `prefix`. Only the Ramka's own sources
become notices; the CO₂ in a room, a dry plant and the weather are raised by `climate-air`, `plants`
and `weather` from their own limits.

| kind | rule | subject | severity | text vars | facts |
|---|---|---|---|---|---|
| `ramka.charger` | the `charger` item: no charger or under 20 %, after 30 minutes | device `tablet` | warning | `battery` | `battery`, `charger` (states of the tablet's sensors) |
| `ramka.contact_open` | a `contact_<id>` item: a `status.contacts` item with `open_limit`, open that many minutes | device, the contact's object id | info | `name`, `minutes` | `state` (the contact) |
| `ramka.dishwasher_rinse_aid` | the `dishwasher` item: finished, its `rinse_aid` entity low | device `dishwasher` | info | none | `state` (the rinse aid entity) |

- Every notice is at attention `glance` and opens the Status page (`open` action, page `status`).
- With `ng` the producer sits in the trigger block of `sensor.<p>_attention` and runs the same rules
  with the same delays, so a notice's `since` is its attention item's and it shows when the item
  does. It keeps the start of each cause in its attribute `started` (notice id: time), read back
  through `this`; a restored entry counts only when it is a time with a time zone that parses,
  otherwise the evaluation's time. A notice whose cause ended leaves the list and its entry goes.
- Each evaluation (on start, every minute, and when a source of the attention sensor changes) sets
  `updated`; `stale_after` is ten minutes later.
- A contact's label is the home's text and stays text: it cannot open a template.
- Without `ng` there are no attention rules: the sensor is still rendered, with an empty list, so
  the hub does not report it missing.
- `sensor.<p>_attention` is unchanged and keeps serving homes without the hub.
- With the hub, Ramka NG's pill, rail dots and attention list read the hub (config keys `notices`,
  `notices_respond`, `notices_strings`): the list becomes the notice centre with active, quiet and
  hidden notices. The Dashboard bell always opens the centre, including when it is empty or
  a single notice links straight to a page. Tap the bell again from that page to return.
  Ambient keeps its existing attention policy. A non-alarm condition offers Later (15 minutes)
  and Dismiss. A hidden notice offers Show again if the hub supports it. Lines identify the
  source, start time and translated reasons (`because`). A response the hub rejects or does not show within 30 seconds
  gives the line its buttons back and says so in a toast.
- Dismiss counts as a strike at the hub (as does `not_useful`; Later does not). When a kind's strikes
  reach the hub's `strikes` input (default 3), the kind is `silent` for good: its notices no longer
  light the pill or a rail dot and stand in the centre's Quiet part, under the bell,
  until `script.domosenso_notice_set_policy` is called for the kind, which clears its strikes. A
  `critical` notice is not lowered by strikes (`components/notices/README.md`).
- While the hub's strings hold no entry for the component that owns a family of legacy items, those
  items stay in hub mode, after the hub's notices and without Later or Dismiss: the CO₂ items
  (`climate-air`), the plant items (`plants`), the weather item (`weather`), the charger, contact and
  dishwasher items (`ramka`).
- The producers judge their owners' lists: a room the Ramka's `air` list watches but whose home room
  gives no `air.co2`, or a plant the Ramka lists but the plants component has no `min_moisture` for,
  raises nothing once its owner's producer is present. Check both lists when adding the hub.
- Without the hub, Ramka NG changes only here: the weather attention item opens the `warnings` sheet
  (the wind level, then the official warnings), which it named before and nothing registered; the
  plant item's icon is the leaf, not the alert triangle; an item whose page is not available on that
  screen has no Show button, and alone in the pill it opens the list; the list's buttons are 44 px tall
  (they were about 43).
- During the weather producer's 15-minute hold the `warnings` sheet, with neither a wind line nor a
  warning, shows the hub's weather notices (title and body).

### Photos

Ramka NG shows today's photo series: the picker (`photo_dir`, the albums on the settings dashboard),
`image.<p>_photo`, `sensor.<p>_photo_series`, the index file. The series is one per home, so the
wall and the iPad show the same photo.

- **The pace is Home Assistant's**: automation `<p>_ng_photo_tick` steps the series every
  `input_number.<p>_photo_s` seconds while the tablet opens Ramka NG and the Ramka is not off. Under
  `classic`, today's loop paces it and the tick does nothing. A swipe calls `script.<p>_ng_photo_step`;
  past the last photo a new series starts, as today.
- **Captions** follow today's rules: the event from the index file, or the folders of the photo's
  path by the caption levels (Photos, *Folder levels in the caption*), and the date.
- **Settings → Photo captions** controls each display separately. Show the album title,
  date and camera details (EXIF) independently. Use *Text colour → Auto* for a mix of bright
  and dark images. Adjust edge shading and the shadow on small text separately.
  Existing displays keep their appearance. See [Photos](PHOTOS.md#the-caption).
- **The card matches the photo's shape**: the overview's photo card shows the next photo of the
  series whose shape fits it (a tall card a portrait photo, a wide card a landscape one) and fills the
  card. The Photos page and Ambient's photo screen show the photo whole over a blurred copy.
- *Stay here* stops the screen's rotation on the photos; *Next event* starts a new series.

### Setting it up

1. **Inputs.** Add `ng` to the ramka inputs (the demo home's, `examples/demo-home/inputs/ramka.yaml`):

   ```yaml
   ng:
     enabled: true
     screens:
       - {id: wall, label: Living room wall, placement: far, room: living_room, tablet: true}
       - {id: ipad, label: iPad, placement: hand, room: living_room, stand: sensor.ipad_battery_state}
   ```

   - `id`: a slug (`[a-z0-9_]+`), unique; it is the view's path. `label` defaults to the id,
     title-cased.
   - `placement`: `far` (across the room), `near` (by the sofa) or `hand` (held).
   - `room`: an `id` of the home's rooms (`home.inputs.yaml`); Home and Ambient near the sofa are
     about it.
   - `tablet`: true on at most one screen, the component's tablet (radar, wake, brightness, the
     screen contract). Only that screen has the Frontend setting.
   - `stand`: optional; for an iPad, the iOS Companion app's battery state sensor
     (`sensor.<device>_battery_state`), whose `Charging` or `Full` means it sits on its stand.

   `catalog_check` and the render refuse an invalid `ng` with a message. Without `ng`, or with
   `enabled: false`, the render is byte for byte today's: no NG entity, no NG file.
2. **Render** (`domosenso render ramka`). It writes `dashboards/ramka-ng.<lang>.yaml` (one panel view
   per screen, path `<screen>`) and `dashboards/ramka-start.<lang>.yaml` (each screen's start page),
   adds the NG helpers, automations and `sensor.<p>_attention` to the package, a "Ramka NG" page to
   the settings dashboard and a view per screen to the preview dashboard.
3. **Register the dashboards** in `configuration.yaml` (below).
4. **Deploy** (`deploy <target> --plan`, then `--apply`). The first start seeds each screen's helpers
   once (automation `<p>_ng_seed`); a restart does not reset them.
5. **Reload the tablet**: press `input_button.<p>_reload` once the tablet has reconnected after the
   restart (a press before that is lost).
6. **Set each device's start page, once, by hand** (nothing writes it):
   - **Android tablet** (Companion or the Frame app): sign in as the kiosk user and make *Ramka start*
     (`ramka-start-<lang>`) that user's default dashboard. It opens the dashboard's first view, the
     first screen of `ng.screens`, so list the tablet's screen first.
   - **iPad**: open `/ramka-ng-<lang>/<screen>` in Safari, Share → *Add to Home Screen*, then in the
     app Settings → *This device* → *Open this screen on this device*. The home-screen app starts at
     the default dashboard: make Ramka NG the iPad's default dashboard (Profile → Dashboard), and
     *This device* opens its screen from there.
7. **Switch the tablet**: Settings → Frontend → Ramka NG (below).

### Registering the dashboards

The catalog does not render `configuration.yaml`: add the dashboards by hand, one entry each per
language the home renders. The url paths are the ones the start card and the reload use,
`ramka-ng-<lang>` and `ramka-start-<lang>`, with the language even for `en`. Unlike the settings
dashboard they are not for admins only: the kiosk user opens them. The settings and preview
dashboards (`ramka-settings`, `ramka-preview`, see "Settings page" and "Preview dashboard") carry
the NG settings page and the NG views; a home that runs the Ramka has them already. Until an entry is
there `domosenso status` prints `missing-dashboard-entry dashboards/<file>`, with a suggested entry
whose url path you replace with these.

```yaml
lovelace:
  dashboards:
    ramka-ng-en:                     # /ramka-ng-<lang>/<screen>
      mode: yaml
      filename: dashboards/ramka-ng.en.yaml
      title: Ramka NG
      icon: mdi:tablet-dashboard
      show_in_sidebar: false
    ramka-start-en:                  # /ramka-start-<lang>/<screen>, a screen's start page
      mode: yaml
      filename: dashboards/ramka-start.en.yaml
      title: Ramka start
      icon: mdi:tablet
      show_in_sidebar: false
```

Both dashboards hide the header and sidebar for every user (`kiosk_mode: {kiosk: true}`), not only
`kiosk_user`: iOS *Add to Home Screen* drops `?kiosk` from the URL. An admin gets Home Assistant's
header back with `?disable_km` on the URL (kiosk-mode's own escape), or with a long press on Exit in
Settings. Today's Ramka keeps its `kiosk_user` block.

### Switching, both ways

The tablet screen's `input_select.<p>_ng_<s>_frontend` says which frontend it opens: `classic`
first, so enabling `ng` changes nothing on the tablet until it is switched. Switch it in either place:

- Ramka NG's Settings → **Frontend**;
- the settings dashboard's **Ramka NG** page, the tablet screen's *Frontend* row. Today's Ramka has
  no switch of its own: go back from Ramka NG's Settings, or from this page.

Automation `<p>_ng_frontend_switch` then presses `input_button.<p>_reload`, and the tablet's page
goes to its start page, `/ramka-start-<lang>/<tablet screen>` (today's Ramka through corner-taps-card's
`reload_path`, Ramka NG through `ramka-app`'s `start_path`), and reloads there, so the start card
opens the frontend the setting now holds. Ramka NG also leaves by itself when it sees the setting
leave `ng`. A press of the reload button after a deploy takes the same way. A screen without the
setting (every screen but the tablet's) always opens Ramka NG.

While the tablet runs Ramka NG, today's automations that move the mode to Controls or Calendar, the
page loops and the music turn step aside, and `<p>_ng_photo_tick` paces the photos. Presence, wake,
brightness and the charger alert keep working for both frontends. The screen contract
(`sensor.<p>_screen`, `script.<p>_screen_show`) reports and opens Ramka NG's pages, so the knob,
Pocket and the remotes keep working.

### The preview dashboard's NG views

With `ng`, the preview dashboard has one view per screen, path `ng-<screen>`: the screen's
`custom:ramka-app` in a frame of its size (the tablet's `screen`, 1100 × 720 by default; 1180 × 820
for a `hand` screen). They read the live helpers but never move the real screen: their taps stay in
the preview, and they have no reload, start page or frontend helper.

### Troubleshooting

- **"Ramka NG helpers are missing: deploy the package, then reload"**, with the missing ids: the
  dashboard is newer than the package. Deploy the package (or restart after it), then press the reload
  button.
- **A device keeps opening another screen's view**: *This device* remembers a screen in that
  browser. Settings → This device → *Forget*, or *Open this screen on this device* on the right one.
  A remembered id that is no screen any more is forgotten by itself.
- **The start page opens today's Ramka although Frontend is Ramka NG**: the start card waits up to 5 s
  for the frontend helper after a load; a helper not there yet (Home Assistant still starting, or not
  seeded yet after the first deploy) sends it to `classic`. Wait for Home Assistant to finish
  starting and press the reload button.
- **A screen added to `ng.screens` later** has no values in its helpers: press its Reset on the
  settings dashboard's Ramka NG page once.
- **A dashboard change does not show**: a YAML dashboard does not refresh an open page; press the
  reload button.

### Not there yet

- An Ambient Plants screen (`plants` in the rotation list is skipped); Plants is a Dashboard page.
- Frame Studio integration: the widgets take plain config, so they can be registered there later.
- A home's own typeface (`own` falls back to the system face).
- Screen contracts for screens other than the tablet.

### Screenshot check

`node tools/ramka_ng_browser_check.mjs --out <dir>` takes screenshots of the NG screens of the demo
home.

### Energy (0.54.0, SPEC-100)

With `energy: true` and the component `energy` installed, Ramka NG has the page Energy (with a second electricity meter in `energy`'s input `meters` also
*Sources* (0.56.0): both meters side by side, and with `installation_diagram: true` and the component `installation-diagram`
*Installation* (0.56.0): the home's wiring, with `energy`'s input `forecast` *Forecast* (0.60.0, `energy` 0.5.0): what the sun should give,
by day and hour, with its input `tariffs` *Tariff* (0.80.0, `energy` 0.14.1): whether the home's tariff pays, and with `energy_devices: true` (0.56.0, `energy` 0.3.0) *Usage* (*Devices* before 0.68.0): what uses the
most now, today, this week and this month: the devices of Home Assistant's Energy settings and the machines of `appliances`, or by room since 0.72.0). It opens on a
picture of what flows where now, what electricity costs and what the appliances do; a tap leads to the details: the
advice, the cost, the use by source over 24 hours or 7 days, and the battery. Each screen remembers which of the two
it shows (`input_boolean.<prefix>_ng_<s>_energy_details`). Ambient's rotation can show the picture as its page `energy`. The Status page leads with the advice over the full width, then the main source and what the home
takes from each source. A reading `sensor.energy_*` under `status.power` charts its day in the colours of the
sources. The page and the tiles work nothing out; signs, prices and the advice are the component's.

### A screen that several devices open (0.54.0)

Opened on a phone, the Ramka keeps its pages and fits its shell: the menu at the bottom with four pages and More, views and rooms in one row
that scrolls, one bell, and every page as one column (SPEC-108). The wiring diagram and the floor plan open over the whole screen, where they can be enlarged. The app made for a phone is the component `pocket`.

`local: true` on a screen of `ng.screens` keeps page, mode and settings on each device, in its browser, so two phones
do not turn each other's page. Nothing in the home moves such a screen: no presence, no approach, no assistant, no
stand. It returns to Ambient by itself after the time in its settings. A phone
stays where it is (0.66.0), unless that time was chosen on it. A wall tablet with a presence sensor needs a
screen of its own without `local`.

### Optional five-day forecast and satellite radar

#### Full-screen weather (SPEC-106)

Add `weather_widget` to an existing screen under `ng.screens` in the Ramka inputs.
Its views are then the page Weather of the dashboard (0.60.0), and Settings offers them for Ambient's rotation.
Keep its id and other settings. This example shows two independent screens.
The wall can show all three views. The desk offers a compact three-day forecast.

```yaml
ng:
  enabled: true
  screens:
    - id: wall
      placement: far
      weather_widget:
        city: Central
        views: [weather, radar, clouds]
        entity: sensor.hourly_forecast
        days: 5
        current: true
        night: true
        precipitation: true
        lat: 48.14
        lon: 11.58
        zoom: 2.5
        places: [[48.29, 11.48, North], [48.02, 11.41, South]]
        history: true
        cloud_history: true
        # The map under the rain; draw it first ("The map under the rain radar"). Without it a dry day shows town names on an empty card.
        # background: {url: /local/home-maps/radar-1.webp, credit: "© OpenMapTiles © OpenStreetMap"}
    - id: desk
      placement: near
      weather_widget:
        city: Central
        entity: sensor.hourly_forecast
        days: 3
        night: false
        precipitation: false
```

1. For a forecast, set up the [hourly sensor](#hourly-forecast-source) below. Use
   the same location and HA time zone for the observations, forecast and map.
   For maps alone choose `views: [radar, clouds]` and omit the hourly sensor.
   With `radar`, ask whether the home wants [the map under the rain](#the-map-under-the-rain-radar) and draw it.
2. Render Ramka, install the new cards and dashboard, then reload the screen.
3. In the NG Settings rotation section select the desired views. Enable automatic
   rotation or swipe vertically to change screens. Select only Weather to leave it
   full-screen. Tap a date or swipe sideways for another day. Existing rotations
   are preserved. Removing a view from Settings stops loading it on future visits.
4. To remove the widget, deselect its entries, remove the mapping, render and reload.

| Option | Meaning and default |
| --- | --- |
| `city` | Required label. Use a public place name. |
| `views` | Available rotation entries. Defaults to `[weather]`. Also accepts `radar` and `clouds`. |
| `entity` | Required for weather. HA timestamp sensor with hourly data in Celsius. |
| `days` | 1 to 5 future days, starting tomorrow. Defaults to 5. |
| `current`, `night`, `precipitation` | Independent switches, all on by default. Current conditions use the existing HA weather entity. For a different area turn off `current`. |
| `lat`, `lon` | Required for maps. Decimal degrees, latitude −84 to 84 and longitude −178.5 to 178.5. Coverage depends on the provider. |
| `zoom` | Crop around the selected point from 1 (default) to 5. It holds for both maps and keeps the original observation resolution: a satellite pixel covers one to three kilometres in central Europe, so a close crop shows the clouds as blocks on a large screen. Look at both views before choosing. |
| `places` | Optional list of latitude, longitude and label triples. Crowded or off-screen labels are skipped. |
| `history`, `cloud_history` | Animate up to two hours of available rain and cloud observations respectively. Both default to false. |
| `background` | The map under the rain, `{url, credit}`; needs zoom 2–5. **Without it the radar has no map**: only rain and town names on an empty card, which on a dry day looks broken. [How to draw it](#the-map-under-the-rain-radar). |

The browser requests map imagery only for the views it opens. RainViewer sees the
tile area and EUMETSAT the satellite extent. Labels stay local. Keep provider credits visible.
Check usage terms and regional coverage below. Use a town centre instead of a private address.
This also works without indoor sensors. No added HA helpers, accounts or scripts are needed
for rotation. A missing feed is labelled. No precipitation measurement is inferred from a missing scan.

#### The map under the rain radar

One picture of the area, kept in the home: rivers, lakes, forests, built-up areas, main roads and borders in colours that leave the
rain the strongest. The catalog's tool draws it from OpenStreetMap data for the point and the `zoom` (2 to 5) of a screen's
`weather_widget`. It needs Chrome, and the internet once: OpenFreeMap sees the area of the tiles, unpkg.com serves the drawing library,
and neither gets the point. From the home repository:

```bash
uv run --project <catalog> python <catalog>/tools/radar_map.py home-assistant/www/home-maps/radar-1.webp --screen wall
```

1. Look at the picture, then name it in `background: {url: /local/home-maps/radar-1.webp, credit: "© OpenMapTiles © OpenStreetMap"}`.
   The credit is a condition of the data's licences.
2. Add `www/home-maps/*.webp` to `local:` in `domosenso.yaml`, so that the deploy carries it. Render.
3. Another `lat`, `lon` or `zoom` needs a new picture under a new name (`radar-2.webp`): browsers keep the old file for weeks.
   Screens with different points or scales need a picture each.

A picture that does not load leaves the radar as it is without one. The picture's middle is the chosen point, and Home Assistant
serves `/local/` without a login: another reason for a town centre instead of the address, or for asking the owner.
A map of your own works too; its projection is described [below](#hourly-forecast-source).

#### Existing JavaScript registrations

Choose one method per page id. Remove old weather registrations when switching to the mapping
so they cannot override the per-screen settings. For a custom layout, the original factories remain
available. Load a **home-owned** Lovelace module after the Ramka app. Import
`registerPage` from the same version of `cards/ng/shell/pages.js` as the app and the two factories
from `cards/ng/pages/ambient-weather.js` and `cards/ng/pages/ambient-radar.js`. For example,
in that module, with the public town centre and nearby labels chosen by the household:

```js
registerPage("ambient-weather", forecastPage({ city, entity: "sensor.hourly_forecast" }));
registerPage("ambient-radar", radarPage({ city, lat, lon, places: nearby }));
```

Append `weather,radar` to the existing screen rotation helper in HA. Keep the existing entries.
Neither page is registered by default. Each point in `nearby` is a triple of latitude, longitude
and label. Use central European locations within the Meteosat footprint and local radar coverage.
Remove the two entries and module to revert. When updating, change the module imports to the new
card version and reload the client. Never overwrite managed files.

For an indoor Climate view with paired temperature and humidity charts, import the
following after the NG app in the dashboard module. This replaces the Climate pages
for the module's session. Omit the block to keep the default layout.

```js
import { climateTrends } from "./cards/ng/pages/climate-trends.js";
import { WIDGETS } from "./cards/ng/widgets/index.js";
import * as inside from "./cards/ng/widgets/inside-far.js";
registerPage("ambient-climate", climateTrends(true));
registerPage("climate", climateTrends(false));
WIDGETS["inside-far"] = {
  mount: (host, ctx, opts) => inside.mount(host, ctx, { ...opts, showHumidity: true }),
};
```

Pair temperature and humidity entities in each `climate.rooms` entry. The far
overview averages available humidity readings in `rooms`. Use `climate.pressure`
for an optional pressure strip. Include those sensors in Recorder with measurement
statistics. Ambient shows 24 hours per room. Swipe sideways to change rooms.
The dashboard also offers 7 and 30 days. Lines show five-minute means for the
day and hourly means for longer periods, with measured extremes below.
The axis begins at the first available interval and respects missing data.
The dashboard uses the existing HA connection and stores no separate history.

For two automatic stops, replace the combined radar registration with these two pages
and include `radar,clouds` in the HA rotation. They share the same requests and cache.
The first shows precipitation over the local map when configured, the second shows
only the satellite scan. Each shows its own timestamp, without layer controls.

```js
const maps = radarPage({ city, lat, lon, places: nearby, detail });
registerPage("ambient-radar", maps.rain);
registerPage("ambient-clouds", maps.clouds);
```

Set `history: true` on `radarPage` to loop up to two hours of observed precipitation
on the separate rain page. The timestamp advances in local time and pauses at the latest
observation. Missing scans are skipped. The cloud page has a separate option.
History uses up to 13 sets of four map tiles, reusing unchanged scans from memory.
Check [RainViewer usage terms](https://www.rainviewer.com/api.html) before enabling it.
This public API is for personal or educational use. Keep the provider attribution visible.

Set `cloudHistory: true` to replay the last two available hours of [GeoColour](https://view.eumetsat.int/productviewer/productDetails/mtg_fd%3Argb_geocolour?v=default)
on the cloud page. This uses up to 13 regional images at ten-minute intervals, ending
about 40 minutes behind real time. Scans are cached independently of radar. One good
image is shown as a still. The interactive map stays on the latest scan. Keep the
EUMETSAT and NASA credits visible.

Omit `detail` for radar tiles with town labels alone. If the satellite image is unavailable,
the cloud page reports missing data. It never substitutes a terrain map.

#### Hourly forecast source

Use a timestamp sensor in HA with an `hourly` attribute in the shape returned by
[Open-Meteo](https://open-meteo.com/en/docs). For a personal installation, the following is a
minimal example. Merge into existing sections. Set the coordinates and timezone to the area
chosen for the map. A failed request retains the last valid data. Check provider terms before
using a hosted or commercial service.

```yaml
template:
- triggers:
  - trigger: homeassistant
    event: start
  - trigger: time_pattern
    minutes: "/5"
    id: scheduled
  - trigger: event
    event_type: refresh_hourly_forecast
  conditions:
  - condition: template
    value_template: >-
      {{ trigger.id != 'scheduled' or
         state_attr('sensor.hourly_forecast', 'last_fetch_ok') != true or
         as_timestamp(now()) - as_timestamp(states('sensor.hourly_forecast'), 0) >= 1740 }}
  actions:
  - action: rest_command.fetch_hourly_forecast
    response_variable: result
    continue_on_error: true
  - variables:
      data: >-
        {{ result.content.hourly if result is defined and result.status == 200 and
           result.content is mapping and result.content.hourly is mapping else {} }}
      valid: >-
        {{ data.time is defined and data.time | length >= 152 and
           data.time | length == data.temperature_2m | count and
           data.time | length == data.precipitation_probability | count and
           data.time | length == data.weather_code | count }}
  sensor:
  - name: Hourly forecast
    unique_id: hourly_forecast
    default_entity_id: sensor.hourly_forecast
    device_class: timestamp
    state: "{{ now().isoformat() if valid else this.state | default('unknown') }}"
    attributes:
      hourly: "{{ data if valid else this.attributes.hourly | default({}) }}"
      last_fetch_ok: "{{ valid }}"
rest_command:
  fetch_hourly_forecast:
    url: "https://api.open-meteo.com/v1/forecast?latitude=48.14&longitude=11.58&hourly=temperature_2m,weather_code,precipitation_probability,cloud_cover&forecast_days=8&timezone=Europe%2FBerlin&timeformat=unixtime"
    timeout: 20
```

The hourly chart opens at the start of the current hour in Home Assistant’s time zone.
It rolls forward on the hour and shows twelve consecutive hours across midnight and
clock changes. The headline describes that same window. Tap a day or swipe sideways
for its daytime hours. Tap **Now** to return to the rolling forecast. Daytime shows the highest
temperature and highest hourly chance of precipitation from 08:00 to 20:00. Each bar uses a
fixed 0–100% scale. The 08:00 slot uses the [Open-Meteo](https://open-meteo.com/en/docs)
probability for the hour ending at 09:00. A missing hour leaves the daily chance blank (—).
Night shows the minimum
from 20:00 to the next 08:00 in the HA time zone. Missing readings are shown as dashes.
The header also uses the screen's existing current weather in Celsius.

The map client requests a regional [EUMETView](https://view.eumetsat.int/) MTG GeoColour
scan about 40 minutes behind the clock to allow for processing, and the latest
[RainViewer](https://www.rainviewer.com/api/weather-maps-api.html) radar composite.
These providers receive the client's IP and the map region. No HA credentials are sent.
The two times are independent. Tap the radar button to compare with the satellite alone.
A missing radar layer is labelled separately and does not imply dry weather.

For a sharper local view, pass `detail: { url, zoom, credit, label, places }` to the radar
factory. Use a licensed square map of the area, stored on HA. Include its attribution in
`credit`. An optional short `label` names the centre, and `places` lists nearby towns in order
of priority. The image must be centred on the same coordinates in Web Mercator (EPSG:3857).
Its projected side in metres must equal `2 * Math.PI * 6378137 / (64 * zoom)`, with zoom
between 2 and 5. For example, 2.5 shows about 250,469 projected metres across. Use at least
2048 pixels per side. The satellite button switches back to the wider view. The close view
softens radar edges for visibility without adding echoes where no precipitation was detected.
The radar layer still has its original measurement resolution.

### Appliances (0.55.0, SPEC-101)

With `appliances: true` and the component [`appliances`](../appliances/README.md) installed, Ramka NG shows washers, dryers,
dishwashers, speakers, air conditioners and TVs as machines that move as they work. It finds every `sensor.appliances_<id>` by itself; what a machine
does, and when it counts as done, is that component's rule. Without the input nothing of this is rendered.

**One view per Area.** The machines of one Area of Home Assistant share a view, in the order of the inputs. Each
carries its Area's name. Machines without an Area stand under "Unassigned", the last view. The rail has one entry. The
row of rooms or a swipe left or right leads to the others. To show
only some Areas on a screen, by their ids:

```yaml
ng:
  screens:
    - {id: kitchen, placement: far, room: kitchen, appliance_areas: [kitchen, unassigned]}
```

**The whole home.** With machines in more than one Area the page opens with all of them on one screen. What works stands in
front in large tiles, at most five: the one that draws the most first and largest, beside it a fault and a load that is done, then the
others by what they draw. What does not work is a list below, a line each. Where nothing works all devices are tiles of one
size, on a phone the list. A large tile has at the left the name with what the device does under it, the watts, and a row of numbers, each
over its name: the end or the start, the cost of 24 hours. At its right is the picture, in the middle of the height; behind it is a light, the stronger the more the device draws. In a low
tile the numbers stand beside the watts; where there is no room for all, the last give way. What an hour costs is in the device's window. At its foot a quiet wave shows the last 24 hours (0.85.0): when the device ran,
about how long and how much beside its other runs; it runs over the whole width, faintly in front of the picture, and its right edge is now. It needs `readings.power` with the Recorder's statistics; standby is a low band. Without any meter in the home the
time left or the state is what stands in large.

A device that starts takes its place by what it draws, one that stops leaves, and the others keep their order; it changes when one draws
clearly more than the one before it (1.3 times as much and 30 W on top), or when the first works no longer. A device at work counts with the most it drew in the last two minutes, so that a heater that goes on and off by the
seconds does not send its tile to and fro. They travel there, but for the motion `still` and where the device asks for reduced
motion. While a finger is down nothing moves. Up to four pictures move here too, more stand still. A tap on a device is the same as
in its room.

**The row of rooms.** With more than one Area a row of large buttons stands above both the whole home and each room: "Whole
home" and the rooms, each with what matters most in it, the one on show filled. It is the way into a room and the way back,
always in the same place. The head of a room's card leads there too. On a screen up to 700 px high, or where the names need the room, the
buttons say the name alone, in more than one row if need be. A screen with one Area opens with that Area and has no such row.

**One screen per Area.** Every device of the Area is on that one screen, with its picture. Up to three are all large and moving. More
than three are shown like the whole home: what is on in front, the others in the list; where nothing is on, all are tiles of one size.

- On is what runs, is paused, waits for its delayed start, reports a fault or can be emptied.
- The largest words are the time left when the end is known, else the phase or the state, or "Can be emptied". What a
  machine does not report is left out.
- A machine that is switched on has light inside and on its display; one that is off is dark. A plug tells the difference
  only with `on_above` in the inputs of `appliances`; without it the machine says "Not running".
- `power` among a machine's `readings` stands beside its state on the page and its tiles, a dash where there is none (0.72.0); `voltage` and `current` are in its window, and in Ambient with the power.
- One or two machines alone in their Area have room for more: under each stands, large and with its name, what it draws,
  or without a meter the program, the temperature and the spin or the door. A machine with `power` also shows its power
  since the start with the most and the least it drew, and with `energy` (Wh, kWh or MWh) what the run has used. One
  without a meter shows the course of its program: what it did when, by the phases it tells, and what is left. All of it
  comes from the Recorder's history; a sensor the Recorder leaves out has none. Among
  three a machine with a meter keeps a small line with its most and least; the bar of one without shows those parts.
- While a door stands open, all large machines of that room are drawn in the scale that leaves room for it.
- Ambient has a rule of its own with fewer words: up to three that are on stay large however many machines there are,
  more become tiles, and those at rest are named in one line.

**In Ambient**, per screen in Settings (*In Ambient*, `input_select.<p>_ng_<s>_appliances_mode`):

| value | the machines come |
|---|---|
| `list` (first value) | only when `appliances` is among the chosen screens: one screen with every room and every device; a swipe left or right shows one room after the other |
| `active` | an Area joins the screens while something in it is active. If Ambient does not turn, it is one swipe up from the first screen. While Ambient turns through a list with `appliances`, that screen shows it already |
| `takeover` | an active Area stands in for the screen on show, as the music does; with the music or a second Area they take turns every 20 s |

Active is as "on" above, but a finished load only for 2 hours. A swipe up or down sends a takeover away until a machine's
state changes; a new phase does not bring it back. None of the three switches the rotation on or wakes a dark screen. A
tap on a device opens its window over the screen, which closes by itself a minute after the last touch; a tap beside the devices opens the page. The screen itself has no control.

**A device's window** (0.57.0, SPEC-105). A tap on a machine, here or on the page Energy, opens its window: its name, what it does and its numbers with their names,
its picture as it works at the left, on a phone above, and a tab for each of its aspects. Only those it has are there; with one there is no row of tabs. The window keeps one height.

| tab | there when | shows |
|---|---|---|
| Control | the inputs of `appliances` name buttons or settings, or it is an air conditioner, a TV or a floor heating with its thermostat | see below |
| Media | it is a speaker | cover, title, transport and volume; bass, treble and loudness where named; the way to the page Music where that page plays it |
| Energy | `energy` 0.4.0 is installed and it has a power sensor or an energy counter | its power now and today, kWh of this or the last run, today, this week and this month, voltage, current |
| Measurements | it measures temperature, humidity, water or its compressor | each with its value; without `energy` the electrical readings too |

*Charts in Home Assistant* opens the page History with the entities of the tab. A device that is only a meter, entered in Home Assistant's
Energy settings, has the same window from the page Energy. A machine whose counter stands only in those settings shows its kWh there, not when
opened from Appliances: name the counter under `readings` too.

**Control.** For the roles its inputs name, the tab Control has:

- **Start** (while the machine is ready), **Pause** (running, or waiting for its delayed start), **Resume** and
  **Cancel program** (paused) act only when held for one second, with a finger, the mouse, Enter or Space. A short tap
  only says so. A command is sent once and never repeated by itself; for up to 30 s the tab waits for the machine to
  answer, then says that it has not confirmed.
- Program, temperature, spin and the delay can be changed while the machine is ready: a tap opens the list, a second
  one chooses. A setting named as a `sensor` can only be read. Program, temperature and
  spin stay in sight with their values, where these are known, while the machine works; the delay is shown while it is ready.
- If the machine does not report its remote control as on, the tab says to switch it on there and offers none of these.
- What the inputs of `appliances` name is there on every screen with the page, for everyone who can touch it. A screen
  that is only to show gets `appliance_control: false` (default true):

  ```yaml
  ng:
    screens:
      - {id: hall, placement: far, appliance_control: false}
  ```

  It then sends a machine nothing and offers no button and no choice; program, temperature, delay and readings can still be
  read. This locks the screen's own surface. It is no permission of Home Assistant: the same user can press the
  machine's entities elsewhere, and another screen without the key still controls it.
  A misspelt key of a screen, or this one without a value, stops the render, since the control would stay on.

**Motion** (`input_select.<p>_ng_<s>_appliances_motion`): `full`, `calm` (the drum turns, no water, foam or mist; a
dishwasher stands still) or `still`. A device that asks for reduced motion gets `still`. A screen that draws fewer
than 20 frames a second for 5 seconds goes from `full` to `calm`, and after 5 more such seconds to `still`. Settings goes
on showing what was chosen; choosing another value, the tablet's screen going off and on, or a reload gives it back. At
most three machines move, on the whole home and in a room of more than three up to four, and none while the page is hidden, the tablet's screen is off or a sheet is open; the picture in a device's window moves.
A TV's light, an oven's glow, and the steam and bubbles of a hob, a kettle and a coffee machine are moved by the browser itself and count among neither: on a screen too slow for them choose `calm`, where they stand.
On a screen with both `tablet: true` and `local: true` only the user named in `kiosk_user` counts as the tablet; phones there
go on while it sleeps. Without `kiosk_user` nothing tells the tablet from a phone, and its machines move on behind a dark
panel that still shows the page. Set `kiosk_user` there, or let the panel itself sleep, which hides the page.

**Not tested yet**: the hold in Safari and on an iPad, or with a screen reader; a command to a real machine; the page on
a real wall tablet, that is its look from a distance and its speed and memory over hours. The tests ran in Chrome
on a computer, with touches sent by a script.

Known limits: a machine taken out of the inputs stays on an open page as "No connection" until its entity is deleted in
Home Assistant or the page is reloaded. A command under way is known only to the page that sent it: a reload forgets it,
and another screen sees only the machine's state. Two machines of one kind need a `label` each.

### Speakers

A speaker (`kind: speaker` in the inputs of `appliances`, with its `player`) stands in its Area beside the machines. It shows
what plays, by whom, from where and how loud, as its `media_player` tells; its cone moves while it plays, in a beat of its own,
because Home Assistant does not know the music's. A tap opens Ramka's Music page when that page controls the same player
(`media_player`), else a sheet without controls. A speaker has no run: it never comes in front in Ambient, a pause is no reason
to come and look, and a room of nothing but speakers comes only with all the rooms (`appliances` in the list).

### TVs

A TV (0.63.0, SPEC-110; `kind: tv` in the inputs of `appliances`, with its `player`) says whether it is on and which app or input it shows. It never
says a title: what somebody watches is theirs. Its screen has a slow play of light, no picture of what runs, and is black when it is off.
Its window has on and off (held for a second), volume, sound, play or pause, and the app or input, each only where the player has it. On is
offered only where the integration can wake the TV; one that does not answer within 30 seconds is told as not confirmed. It brings no Ambient screen by itself.

### Air conditioners

An air conditioner (0.59.0, SPEC-106; `kind: air_conditioner` in the inputs of `appliances`, with its `climate`) shows its mode, the room's
temperature and, while it is on, the target. In an automatic mode the word is what the unit does, where its entity says so. Its flap opens and
air flows below it: teal when it cools or dries, amber when it heats. Without a power sensor no power is shown, only the kWh of its counter.

The tab **Control** offers what the `climate` entity has, and nothing else:

- **Turn on** and **Turn off** act when held for one second. Turn on names the mode it starts in, the last one or the one chosen under *Mode
  when turned on*, and sends that mode: with Home Assistant's own `climate.turn_on` a unit may start heating.
- **Temperature**, while it is on: minus and plus by the unit's own step within its limits. Taps add up and are sent once, shortly after the last;
  taps made while another command waits for its answer follow it once it is confirmed, unless the window is closed before.
  A range of two targets is shown and not set.
- **Mode** and, while it is on, **Fan speed** take two taps. Swing and presets are not offered.

A command counts once the entity confirms it, within 30 seconds, and is never repeated by itself. A unit in its maker's cloud may take longer: the
note then says to look at the unit. It brings no Ambient screen by itself, like a speaker.

### Devices that tell little (0.68.0, SPEC-112)

A device of the home inputs (`devices`) that nothing tells the work of has the state `no_data`: the page says "State unknown", and never that it does not work. What a meter
shows of it is there. Its window says what would tell its state. Ambient leaves it out, and nothing of it is waited for.

A kind this version does not know is shown by its name with a plain icon, on or off where its sensor says so.

A `cooker` says that it works and that it is done, from its power alone; the food in its picture turns for "works" and tells no heat, speed or step.

An `oven`, a `hob`, a `kettle` and a `coffee_machine` do the same: the lit oven with its dish, the pot on a zone, the water, the full cup and the steam mean only "it draws power". Which zone is on, how hot anything is
and whether the water boils nobody knows, and "Not running" does not say that it has cooled down. A `fridge` is always on: "Cooling" while its compressor works, else "At rest". It
is never counted among what does not run, does not come forward when it cools and is not in Ambient; its open door is told on the page. A `floor_heating` and a `water_heater` are counted as a fridge is, but come forward on the whole home while they heat: "Heating" while they draw
power, else "At rest". The glowing cable and the warm water mean only that; how warm the water is nobody knows. A floor heating that names its thermostat tells
the floor's temperature and is set from its window, also while its power meter is out of reach. Ramka switches none of the others.

A `battery` (0.80.0) does the same: "Charging", "Giving power" or "At rest", with what it takes or, by `readings.flow`, what it gives. Its window and its display say how full it is, by `readings.level`; without that they are empty.

A `printer_3d` (0.84.0, SPEC-121) says "Preparing", "Printing", how long it still takes, how far it is and at which layer; without an end the time follows from `print.remaining`, and with neither the percent stands in its
place. Its bed sinks and its print grows by the printer's own percent, cut at the nozzle; where nobody tells one, half a print stands for it. The window has a tab *Print* with the job, the stage and the print history
(as `status.printer`; with `status.energy` also the energy of each print), and pauses, resumes and, from a pause, cancels a print where the inputs name the buttons. Tested with invented data only.

### What a room draws (0.72.0, SPEC-117)

Beside the name of an open room stands what it draws now, by `sensor.energy_meter_area_<area>_power` of `energy-meter` (0.2.0), and on the whole home `sensor.energy_home_power`; nothing where the
entity is missing or silent, "at least" while one of the room's meters is. Ramka adds nothing up: the sum may be more than the tiles say, as a meter that several devices share sees also what no
tile can tell. With `energy: true` and `energy_devices: true` a tap opens Energy > Usage on its rooms (`energy/rooms`), where that is taken apart.

### The machines' pictures

`cards/ng/art/appliances/` holds the washer, the dryer, the dishwasher, the speaker, the air conditioner, the TV and an invented cooking processor, oven, hob, kettle, coffee machine (automatic, with a portafilter, and that with its grinder), fridge, battery, floor heating, hot water tank and 3D printer as layers (bodies with a clear
opening, the speaker's cone, drum, laundry, foam, the inside of the dishwasher). The widget `cards/ng/widgets/appliance.js` turns the
drum, tumbles the laundry and draws water, mist, spray, air, the reflection on the glass and the display's digits.

- The pictures are AI-generated, with OpenAI's image generation. They show no brand and no existing product, and were
  then cut, scaled and packed by a script, which also cut single garments and folds out of the heap of laundry and
  the spray arms out of the dishwasher, and smeared the drum and the laundry for the spin. `geometry.js` comes from the same script. Neither is edited by hand.
- They are published under the catalog's licence (Apache-2.0) as far as rights in them exist. OpenAI's terms
  leave the output to the person who made it, who may publish it but may not pass it off as made by a human:
  [terms of use](https://openai.com/policies/row-terms-of-use/), [for Europe](https://openai.com/policies/eu-terms-of-use/)
  (in force since 1 and 16 January 2026, read on 25 December 2026).
- To look at one state: `cards/ng/testing/harness.html?appliances=wash,dry,spray&motion=full&fps`, served from
  the root of the catalog over http.

## Preview dashboard

The render also writes the "Ramka preview" dashboard (`dashboards/ramka-preview.<lang>.yaml`, one
per language; `preview_dashboard` defaults to true, 0.9.0), to look at every screen one by one
and change its settings without waiting for the rotation; the live Ramka (or "Open the Ramka view"
on the settings' General page) stays the live view. With `preview_dashboard: false` the template
renders empty and no file is written. The `lovelace:` entry is the home's; until it is there,
`domosenso status` prints `missing-dashboard-entry` for each language's file. It is for admins,
like the settings dashboard (SPEC-024):

```yaml
lovelace:
  dashboards:
    ramka-preview:
      mode: yaml
      filename: dashboards/ramka-preview.en.yaml   # or .de / .pl
      title: Ramka preview
      icon: mdi:monitor-eye
      show_in_sidebar: true
      require_admin: true
```

- **Views**: one per screen the component has, always, in this order: the ambient pages in the
  rotation's order (climate, air, plants, photos, status), then the calendar, the controls and the
  now-playing screen (with the music visual when `music_visual` is set). Each has the title, icon
  and path of its settings page.
- **A screen the home does not have** (`climate`, `air`, `plants` or `photo_dir` absent,
  `status_page: false`) shows no frame, only "Not set up in this home: needs the input `<input>`"
  and the link to its settings page.
- **A screen switched off** by its page switch (`input_boolean.<prefix>_page_<view>` off) shows the
  frame with a banner over it, "This view is switched off", and the link to its settings page, while
  the switch is off (a conditional card). The controls have no switch.
- **Same cards.** `templates/ramka-preview.lang.yaml.j2` extends the Ramka dashboard's template and
  calls its screen blocks (`music`, `climate`, `air`, `plants`, `photos`, `status`, `calendar`,
  `controls`), so a screen cannot look different here. With `preview` set the blocks leave out
  their section visibility, count the card heights from `screen`'s height instead of the viewport,
  and the photo layer (`contained: true`) stays in the frame. No kiosk mode, corner taps, presence
  or rotation: the cards read the live helpers, whatever the tablet shows.
- **The frame**: `custom:screen-frame-card` lays the sections out as the sections view does on the
  tablet (three view columns, a section spanning `column_span` of them; 12 grid columns per view
  column, 56 px rows, 8 px gaps and padding) in a box of `screen` (width x height CSS px), scaled
  down as a whole in a narrower browser. Under it a link to the screen's settings page,
  `/<settings path>/<view>`; `settings_paths` names the settings dashboard per language when it is
  not at `ramka-settings` (the settings dashboard's way to its music sensor sub-view reads it too). A card's own `visibility` is applied for the conditions the Ramka uses
  (`state` with `state` / `state_not`, `numeric_state`, `and`, `or`, `not`; any other counts as
  met): the controls' player tiles and the unavailable twins follow the live states. A card with
  its own `height` keeps it; grid rows only size the cards without one (the calendar's agenda-card,
  one row in `grid_options`, is as tall as the screen). The photo caption still sizes itself from
  the browser's width (`vw`).

## About page

The settings dashboard's last page (SPEC-023) says what the home runs, read-only:

- **Components**: the lock's (`sensor.domosenso_components`, written by the `domosenso` command
  into `packages/domosenso.yaml`) and any other Domosenso component Home Assistant shows (a rendered
  file's stamp, a board flashing a catalog firmware); a board that reports another version than its
  device file pins says so.
- **Related components**: the integrations whose entities the components really use, core or HACS,
  their version and, for HACS, a newer one.
- **Devices**: the devices behind those entities, model, firmware, the hub they connect through, and
  their status (red when unavailable, or when the device's own connection sensor is off).

Names link to their page: a component to domosenso.org, a device the catalog knows to its device
page, an integration to its documentation. A device or integration the catalog does not know is
listed all the same, without a link.

The lists come from `shell/domosenso_discover.py`, which reads Home Assistant's own registries
inside the container (read-only), at start, nightly at 04:10 and on **Refresh**. Its result is
`sensor.<prefix>_discovery`, kept out of the recorder. What the registries cannot say, a home writes
in `<config_dir>/domosenso_discovery.yaml` (add it to `local:` in `domosenso.yaml`):

```yaml
# Entity ids the home's own templates build at runtime: a template entity whose definition
# contains a `when` string uses every id matching `match` (and the `also` ids built from its groups).
rules:
  - when: [amp_active]           # a macro in the home's custom_templates/
    match: 'binary_sensor[.]amp_(?P<d>.+)_present$'
    also: ['sensor.amp_{d}_source']
# Links Home Assistant does not record, by device id (Settings → Devices, the id in the URL): a
# Bluetooth sensor and the ESPHome proxy that relays it.
declared_links:
  - {device: <the sensor's device id>, via: <the proxy's device id>}
```

The links come from `shell/domosenso_catalog.json`, which ships with the Ramka
(`tools/catalog_index.py`): a device added to the catalog is linked after the next Ramka update.

## Behaviour

- **The ambient pages** (climate, air, plants, photos, status) are each optional: a page is in the
  rotation when its input is given (`climate`, `air`, `plants`, `photo_dir`), and status unless
  `status_page: false` (0.3.0), and while its page switch is on (0.4.0, Live settings). The loop and
  the swipes step only through the pages that are there;
  `input_select.<prefix>_ambient` keeps all five options (FROZEN), and a render that leaves no page
  fails. The times are fixed: climate 30 s, air 15 s, five photos of 10 s, status 15 s; plants take
  `plants_page_s` per page for at most two pages (0.7.0; 10 s with the defaults and up to four
  plants, 20 s from five, when the list page follows the tiles, 0.8.0); one pass is their sum (130 s with all five before 0.7.0). The package's comments still quote 130 s and the
  status stage whichever pages a home has.
- **Why `status_page: false`**: the status page is read-only. A home whose controls screen already
  shows its lights and covers, and that has no doors, power or locks to list, gains nothing from it
  in the rotation.

- **The `off` view is a black page that ignores taps** (seen on 0.2.2–0.3.0, Home Assistant
  2026.9.2; the dashboard's tap rule still covers only `ambient`, `controls` and `calendar`). The
  radar's presence wakes it. With no radar behind the `radar` input, the tablet's power button is
  the only way to light the screen, and the page stays black until the home's stand-in for the radar
  reports presence ([#54](https://github.com/zerostorypoints/domosenso/issues/54)).
- **`off_delay_s`**: the radar loses people who sit still, so a short delay sends the screen off
  and back on many times a day. In the first home 120 s gave 40 to 50 such offs a day; 300 s cut
  the short offs by 40 % and the median ambient stretch went from 2.3 to 9.6 minutes.
- After a Home Assistant restart an open tablet page gets its forecast back by itself: the clock
  card subscribes again when the page reconnects and when the weather entity is back, and retries
  (10 s, 30 s, 60 s, then every 5 min) until the weather integration answers with days (0.3.1). No reload automation is needed.
- After a Home Assistant restart the screen follows the room again without anyone walking past
  (0.10.1): once the radar reports presence, `<prefix>_reconcile_after_start` wakes a frame restored
  `off` in a used room, or sleeps a lit frame in an empty one after `off_delay_s`.
- A reload of the scripts stops the running ambient loop; the watchdog automation restarts it
  within five minutes. Template entities reload with `template.reload`.
- After a change to the input_select options, restart Home Assistant rather than reloading them
  (UPGRADE.md, 0.1.0).

## Screen client check (0.37.0, SPEC-070)

The Companion app's local push channel (the WebSocket the app keeps to Home Assistant) carries
every screen command. When Android kills the app's process under memory pressure the channel
goes, `notify.mobile_app_*` raises "not connected to local push notifications", and the app's
sensors may still look fresh. `binary_sensor.<prefix>_screen_client_problem` is set by what
actually happens to a command: `script.<prefix>_screen_on` and a probe that sends
`command_update_sensors` (the app refreshes its sensors; nothing shows on the screen). Home
Assistant cannot restart the app; when it comes back, by itself or by hand, the next probe clears
the problem and wakes a frame that presence left dark.
While it is on, the clock card's condition line says the screen cannot wake and since when, so
someone who touches a dark tablet learns why. No second Home Assistant is needed for that; a
home that has one can watch the sensor there as well.

## Reviewing reminders

Opening an individual plant from its NG reminder marks that episode reviewed.
Opening the centre, changing pages or showing a list leaves reminders alone.
Both centres offer an explicit review button and left swipe to hide on routine
rows. The bell remains available after the last marker disappears. Restore an
entry in Hidden or use Undo in NG. These changes affect screens on the same HA.
Alarms retain their own controls.
