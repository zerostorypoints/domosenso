# ramka: upgrade notes

Newest first. Each entry says what changed and what a home that already runs the Ramka has to do.

## 0.85.1 (2026-12-31) · The photos no longer make a backup fail

Nothing to do. A Home Assistant backup that packed the config folder while the Ramka changed its photos could fail as a whole:
`Error adding .../www/ramka/@series/<name>.jpg.tmp to tarfile: [Errno 2] No such file or directory`.

- What the photo scripts later remove or rename now lies in folders named `__pycache__`, which Home Assistant's and
  the Supervisor's backup leave out at any depth: the copies for the screen in `<photo_dir>/@series/__pycache__/`, the stand-ins
  for long paths in `<photo_dir>/@ramka-long/__pycache__/`, and every temporary file. The copies and stand-ins
  in the old places go by themselves within the first two series; a backup that runs in just that moment can still fail once.
- Without `photo_source`, a photo on screen whose path is longer than 255 characters can be missing after the update until the next series.
- A `.tmp` file that a run cut short left in an old place stays there; it does no harm and can be deleted.
- A backup therefore no longer holds the copies. After a restore the next series makes them again; until then, or while
  the NAS is off, the photos page has none. Your own photos under `photo_dir` are in the backup as before.
- The error is also gone, for every program, with Supervisor 2026.12.5 or later, which passes over a file that has gone. Check that
  your last automatic backup succeeded, under Settings > System > Backups.

## 0.85.0 (2026-12-31) · The last 24 hours behind a device's words (SPEC-101)

Nothing to do. A large tile of Appliances, on the page and in Ambient, has a quiet wave at its foot: when the device ran in the last 24 hours, about how long, and how much it drew beside its other runs.

- It runs over the whole width of the tile, faintly in front of the picture; its right edge is now. It has no axis and no number; the height goes by the root of the power, so a long wash at 150 W is seen beside its heating.
- Only a device with `readings.power` has it, whose sensor the Recorder keeps statistics of (`state_class: measurement`). Standby is a low band; the lines of the list have none.
- A device that is switched on and does not work has a white dot before its name in the list, beside the word "On". Take `appliances` 0.13.0 with it: it tells that of what cooks, and a coffee machine that keeps warm no longer runs.
- One question to the Recorder for all devices, at most every five minutes.
- New: a picture for a coffee machine of the `type` `portafilter_grinder` (`appliances` 0.13.0), an espresso machine with its grinder beside it.
- The cup under every coffee machine is a small one of porcelain that stands on the tray, in place of the tall glass.

## 0.84.0 (2026-12-30) · Overview, appliances and Editorial fixes

### The overview has its own list of cards (SPEC-111)

Restart Home Assistant after the deploy: there is a new helper per screen. Ambient's overview no longer follows the list of the screens that turn: Settings has a card *Overview*, where
each screen chooses what its overview shows.

- Every part is on at first, so cards come back that were gone because their screen was not in the list, and a machine that needs attention shows its shortcut.
- All seven parts are listed; those the home or the screen has nothing for are greyed out. Near the sofa and in the hand the weather is the outside line of the temperature card and goes with it.
- The music is new there: a low card with the cover, the title and the artist while the player plays. With *Music in Ambient* on takeover the music screen still covers the overview.
- On the page Home, a home without a `weather` entity no longer has the empty line "Outside —" on the room's temperature card.
- *Next event* moved from *Turn through screens* to this card. An event that was hidden stays hidden. The helper `input_select.<prefix>_ng_<s>_event_preview` stays, but only its `hide` is
  still read, until something is chosen on the new card. An automation that sets it should write `calendar` to `input_text.<prefix>_ng_<s>_overview_hidden` instead.
- An overview that is not in the list of screens is no longer shown first: Ambient starts with the list's first screen. Tick *Overview* there to keep it.

### What needs somebody comes from Appliances, and a 3D printer is one of them (SPEC-121)

With `appliances_page` the overview's part *Machines that need attention* names a washer, dryer, washer-dryer, dishwasher or 3D printer of the component `appliances` that is done, paused or in
error; before it knew only the dishwasher and the printer under `status`, and was greyed out elsewhere. "Done" goes when the door was opened, without a known door after two hours. A tap opens the device's window.

- Who does not want it takes the part out under Settings > Overview, for each screen.
- Dishwasher Duty's question who unloaded stays, in place of the same dishwasher's "done".
- New: the kind `printer_3d` (`appliances` 0.12.0) with percent, time left and layer, a picture whose print grows with the percent, and a window with the print history. While `appliances` has a printer, the
  overview leaves `status.printer` out; it named a print that merely runs, this one does not. The Status page is as it was.

### Numbers with names, a window with a picture, whole rooms (SPEC-101, SPEC-105)

On the page Appliances:

- A large tile says under the name what the device does and at the bottom its numbers in a row, each over its name: the hour it ends or, where the end is not known, the hour it began, and the
  cost of 24 hours. What an hour costs, and the small sun beside it, are in the device's window.
- A device's window has its picture, as it works, beside its tabs, on a phone above them, and the same numbers with what it draws. A setting that is not known and cannot be chosen is not shown.
- A room of more than three devices is shown like the whole home: what works in large tiles, every other device in a list with its picture. Its tiles no longer have the power's line
  since the start; with `energy` the window has today's line. A room of up to three stays as it was.

### Weather's marks in the look Editorial

In Editorial the button *Now* of the hourly weather is filled again while it is on, and the point on the radar's time line has its edge.

### The photo's window over Ambient's overview

The window that opens from the photo on the overview has a background in the look Editorial too, where the page showed through around the photo, and its buttons look
like Ramka's in every look: *Photos* and *Close*, at the right.

## 0.80.1 (2026-12-29) · Photos: a folder stays ticked when one inside it is unticked

Restart Home Assistant after the deploy and reload the settings page. The choice is kept. In the album
picker (Settings > Photos):

- Unticking a folder leaves the ones above it ticked. Before, a folder's own photos went away with the
  only folder inside it, or with any of several. Where that happened, tick the folder again.
- Each folder shows how many photos it holds; "38 / 78" where some are left out.

Going back to an older version, a folder with some left out shows all of its photos again.

## 0.80.0 (2026-12-29) · Does the tariff pay, and the home battery (SPEC-116)

Nothing to do. A home whose `energy` 0.14.1 has the input `tariffs` gets the view *Tariff* on the page Energy; without it nothing changes.

A `battery` of `appliances` 0.11.0 stands on the page Appliances with its picture: "Charging", "Giving power" or "At rest", with what it takes or gives. Its window is as full as the
battery and its display says how full, once its entry names `readings: {level: sensor.energy_battery_level}`. Like a fridge it does not come forward and is not in Ambient.

## 0.77.0 (unreleased) · What works comes forward (SPEC-101, SPEC-112)

Nothing to do. On the page Appliances:

- The whole home no longer has a card per room. What works stands in front in large tiles, what draws the most first; the rest is a list below. The Area is a caption, and the row of rooms leads to
  the rooms, where every device keeps its place. A tile no longer has its power's line since the start: the device's window has it.
- The pictures of all devices stand in the middle of their place, here, in a room and in Ambient.
- A TV on the whole home is "On"; its app is told in its room and its window.
- What draws clearly more than the device before it (1.3 times as much and 30 W on top) takes its place at once; the most of the last two minutes counts.
- With `appliances` 0.10.0 a `floor_heating` and a `water_heater`: "Heating" or "At rest", with their power. Like a fridge they are not in Ambient's rotation.
- What a device draws is the largest text of its card, coloured while it works. Below it stands what that costs an hour and, new, what the device cost in the last 24 hours; the open room and the whole
  home have both beside their names. The 24 hours are read from the Recorder's statistics of the cost counters: in the first day of a counter they are what it has counted since it began.
- An Area always has its own name. One with only washers and dryers was called "Laundry" before.
- A `floor_heating` whose entry in `appliances` 0.10.0 names its thermostat (`climate`) shows the floor's temperature and the set one, and its window sets it.
- In Ambient a tap on a device opens its window there, no longer the page. It closes by itself a minute after the last touch. A tap beside the devices opens the page as before.

## 0.76.0 (unreleased) · A small sun (SPEC-115)

Nothing to do. Where `energy-meter` 0.5.0 counts what came from the sun, the page Appliances has a small sun beside the cost of a device, of the open room and of the home: full, half or
empty. A device's window (`energy` 0.13.0) says the share of its run. A home without it looks as before.

## 0.72.0 (unreleased) · What a device and a room draw and cost, and virtual meters (SPEC-117, SPEC-115)

Nothing to do. Where `energy-meter` 0.4.0 counts costs, the page Appliances says what a device costs an hour below what it draws, and what the open room or the whole home does beside
its name. A device's window has the cost of its run (`energy` 0.11.0). A home without costs looks as before.

On the page Appliances of Ramka NG:

- Every device says its own power beside its state, in whole watts, or "—" where no meter measures it alone. Voltage, current and the share of its full power are no longer on
  its card or tile; its window has them, and Ambient is as before.
- An open room is called by its name. With `energy-meter` 0.2.0 and a room's sum, that stands beside the name, "at least" where one of its meters is missing and "—" in a room that
  has none; the whole home has the home's use there. With `energy` 0.8.0 a tap on it opens Energy > Usage > Rooms (`energy/rooms`).
- With `energy-meter` 0.3.0 a device's window and curve come from its virtual meter; a run from before it is read at the plug.

## 0.71.0 (2026-12-29) · A pause for Ambient's screens (SPEC-111)

Nothing to do: no new input or helper. While Ambient of Ramka NG turns through its screens, a pause button stands in the header, left of Controls. The screen on show
then stays until the button is pressed again; its photos go on changing, and neither music nor an appliance takes the screen. The pause belongs to that one
browser. It also ends with a reload, and when the tablet's screen goes off or the turning is switched off.

## 0.70.0 (2026-12-29) · The solar forecast and its past (SPEC-114)

Nothing to do. With `energy` 0.7.0 the view Forecast goes back in time by day, week and month. In Ambient it has no switch, as nothing there takes a touch.

## 0.69.0 (2026-12-28) · Photo captions and legibility in NG (SPEC-113)

Old dashboards keep their appearance. To add the controls, render and deploy the updated
Ramka package, NG dashboard and card resources together. Check the HA configuration,
restart HA to create the per-screen selectors and reload the dashboard. With `photo_dir`,
look in **Settings → Photo captions**. The title and date start visible, camera details off,
text light and both shading options standard. No reimport is needed.

## 0.68.0 (2026-12-28) · One list of a home's devices (SPEC-112)

Nothing to do. With `appliances` 0.6.0 and `energy` 0.6.0:

- The view *Devices* of the Energy page is called *Usage*, so that *Devices* is one page. It names the machines without a meter under its list.
- A device of the home inputs that nothing tells the work of stands on the page Appliances as "State unknown". Ambient leaves it out.
- A kind this version has no picture of is shown by its name with a plain icon; before, it was missing without a word.
- Where a device's full power is known (`rated`), its tile and its window say how much of it is drawn now.
- New kinds with their own pictures: `cooker` (a cooking processor), `oven`, `hob`, `kettle`, `coffee_machine` (two, by its `type`) and `fridge`. Ramka only shows them.

## 0.67.0 · Photos: none twice in a while, and large folders come less often

Restart Home Assistant after the deploy: there is a new helper, `input_number.<prefix>_photo_repeat`. It starts at 1000. What changes on the photos page:

- A photo does not come again for a set number of photos: Settings > Photos > "A photo comes again after".
- A folder comes by the square root of its photos, so one large trip no longer fills the page: 1200 photos come about 3.5 times as often as 100.
- A folder with too few photos is followed by the next one in the same series, also in Ambient with photos between the screens.
- With `photo_source`, the same shot saved in a second file (another name, size, rotation or folder) is passed over.
- With Ramka NG, a restart of Home Assistant begins a new series; the last photos of the one before came a second time.

The photos already shown are kept. See [PHOTOS.md](PHOTOS.md#how-the-draw-works).

## 0.66.0 (2026-12-27) · Ramka NG at phone sizes (SPEC-108)

Nothing to do; the tablet stays as it is. Take `energy` 0.5.4 with it for the Energy page. On a phone, whether narrow (under 600 px) or on its side:

- The menu is at the bottom, four pages and More. On its side it stays at the left, with the same five entries.
- The views of a page and the rooms of Appliances stand in one row that scrolls sideways. The header has one bell, with its count.
- A screen with `local: true` no longer goes back to Ambient by itself on a phone, unless that was chosen on it.
- The card keeps inside a phone's safe areas, so its page no longer slides under Home Assistant's bar.
- Every page is one column that scrolls, with cards as high as their content; nothing is cut or laid over something else.
- A device's window scrolls as a whole; its tabs no longer leave only a strip for the values.
- The wiring diagram and the floor plan have a button for the full screen. There the diagram is moved with one finger and enlarged with two.

## 0.65.0 (2026-12-27) · Photos straight from a NAS (SPEC-109)

Nothing to do. A home whose photos lie on a NAS can leave them there: mount the share in Home Assistant with an account that
may only read, set `photo_source: /media/<name>` beside `photo_dir`, render and restart. See [PHOTOS.md](PHOTOS.md#photos-that-stay-on-a-nas).

## 0.64.0 · Ambient: all rooms, the wiring, the forecast, the music per screen

Nothing has to be done. What changes on a screen that already runs:

- `appliances` in the list of Ambient's screens is one screen with every room and every device, also those with only a speaker or a TV.
  A swipe left or right shows one room after the other. It was a screen per room before.
- Settings offers *Music in Ambient* per screen: in front, in the rotation, or not at all. Until somebody chooses, the home's setting holds
  (`input_select.<p>_music_mode`). The new helper `input_select.<p>_ng_<s>_music_mode` comes with the package: restart Home Assistant.
- Settings offers Energy's Installation and Forecast as screens of Ambient, where the page Energy has them. Neither is chosen by itself.
- Status is no screen of Ambient any more. A stored list may still name it: it is passed over, and the overview keeps its shortcuts.

## 0.63.0 · TV

Nothing to do. 0.61.0 and 0.62.0 were not released. A TV stands among the appliances once `appliances` 0.5.0 has one in its inputs. Its card shows whether it is on and
its app or input, never a title; its window turns it on and off and sets volume, sound, playback and source.

- Whoever can use this screen can then switch it. `appliance_control: false` at a screen leaves the values and takes the buttons away.
- With the component `energy` take 0.5.3 too.

## 0.60.0 (2026-12-27) · The solar forecast on the Energy page, a page Weather

Nothing to do. With `energy` 0.5.0 and its input `forecast` the Energy page has one more view, Forecast (SPEC-107): what the
sun should give over the coming days, by hour, and today's forecast beside what was made.

A screen with `weather_widget` has its views also as the page Weather in the dashboard's rail, without a further input. Which of them
Ambient turns through stays as chosen in Settings. Their figures are light now, as all of Ramka NG's.

## 0.59.0 (2026-12-26) · Air conditioner

Nothing to do. An air conditioner stands among the appliances once `appliances` 0.3.0 has one in its inputs. Its card shows the mode, the
room's temperature and the target; its window turns it on and off and sets mode, temperature and fan.

- Whoever can use this screen can then switch it. `appliance_control: false` at a screen leaves the values and takes the buttons away.
- With the component `energy` take 0.4.1 too.

## 0.58.0 · Full-screen weather (SPEC-106), indoor climate and plant charts

NG Air and Overview keep the hourly curve when a reading returns within one
minute. The detailed chart still shows the gap. Time above the CO₂ limit restarts
after any interruption. No configuration change is needed.

Existing rotations stay unchanged. To opt in to weather, set `weather_widget` on each
chosen NG screen, [configure the source](README.md#full-screen-weather-spec-106), render,
reload and select the views in Settings. Existing JavaScript factories remain available.
Remove any custom registrations for the same views before switching to this configuration.
Deselect the views and remove the mapping to revert.

The optional [Climate module](README.md#full-screen-weather-spec-106) pairs temperature
and humidity readings using Recorder statistics. Keep the existing Climate view by
omitting the custom registration.

Ambient automatically gives one or two plants larger photos when space allows and
plots up to 24 hours of soil moisture from the first two five-minute samples.
Larger collections keep their seven-day charts. No plant configuration changes are required.

## 0.57.0 (2026-12-26) · One window for each device

Nothing to do. A device opens the same window from Appliances and from Energy, with a tab for each of its aspects: Control, Media,
Energy, Measurements. Only the tabs it has something for are there.

- A speaker opens its window too, also the one the page Music plays; a row in it leads to Music.
- Energy needs `energy` 0.4.0. Without `energy` the electrical readings stand under Measurements.
- A speaker's bass, treble and loudness need `appliances` 0.2.0 with the entities named there.
- Volume down and up also work for a player that only takes a level, as a Sonos does.

## 0.56.0 (unreleased) · Sources, Installation and Devices on the Energy page

Three optional views; without their inputs nothing changes.

*Sources* shows both electricity meters side by side where the component `energy` 0.3.0 has a second one (its input `meters`).

With `installation_diagram: true` and the component `installation-diagram` the page has *Installation*, the home's
wiring as a diagram.

With the component `energy` 0.3.0 and `energy_devices: true` the Energy page has *Devices*: the devices with a meter of
their own, largest first, now, today, this week and this month, and what has no meter. Enter the devices in Home
Assistant: Energy in the sidebar, ⋮ > Edit dashboard, Individual electrical devices.

## 0.55.0 (2026-12-26) · NG Appliances page

Optional. Install the component `appliances` 0.1.0, map the machines in its inputs and set `appliances: true` here: Ramka NG
gets the page Appliances and an Ambient screen, with washers, dryers and dishwashers that move as they work. Without
the input nothing changes but the check of the screens' keys (below); Classic has no such page. Render and deploy both together, restart Home Assistant
and refresh the dashboard.

What to know before you switch it on ([README](README.md#appliances-0550-spec-101)):

- The page finds the machines by itself, one screen per Area of Home Assistant. Set the machines' Areas there; one
  without an Area stands under "Unassigned". `appliance_areas` on a screen of `ng.screens` limits what it shows.
- In Ambient nothing appears by itself: *In Ambient* stands on *By the list*, and `appliances` is not in the list. Change
  either per screen in Settings.
- **Every screen with the page can control a machine**: start and stop it by a hold of one second if the inputs of `appliances` name
  its `buttons`, and change its program, temperature, spin and delay if they name a `select` or `delay`, also without `buttons`.
  For a view that only shows, set `appliance_control: false` on the screen in `ng.screens`: it then sends a machine nothing,
  whatever those inputs name. This locks the screen, not Home Assistant: whoever is signed in there can still use the entities.
- **A key of `ng.screens` that Ramka does not know now stops the render**, with or without `appliances`; before, it was passed over. The message
  names the key and the known ones: `id`, `label`, `placement`, `room`, `tablet`, `stand`, `local`, `appliance_areas`,
  `appliance_control`. Correct or remove it. `appliance_control:` without a value is refused too.
- *Back to Ambient* has the new choice *Never* (`off` of `input_select.<p>_ng_<s>_back`), with or without `appliances`: for a tablet or a computer
  somebody works at. Nothing changes until it is chosen.
- Two helpers per screen are new: `input_select.<p>_ng_<s>_appliances_mode` and `input_select.<p>_ng_<s>_appliances_motion`.

Not tested yet: the hold in Safari and on an iPad, commands on a real machine, and the page on a real wall tablet,
neither its look from a distance nor its speed over hours. It was tested in Chrome on a computer.

To revert, remove the input, render and deploy. The component `appliances` can stay.

## 0.54.0 (2026-12-25) · NG Energy page

Optional. Install the component `energy` 0.1.0 and set `energy: true`: Ramka NG gets
the page Energy with its cards (which source feeds the home, what electricity costs,
whether now is a good moment for a load), and the Status page leads with the advice and
the sources. Name `sensor.energy_*` readings under `status.power` for tiles that chart
their day in the colours of the sources. Render and deploy both together and refresh the
dashboard. Without the input there is no such page; Classic never has one.

Four things change on every Ramka NG screen. Ambient is never black: when the list leaves the overview no card, the
list's next screen stands in for it, or all its cards. The dashboard's language wins over the user's profile. Below 560 px the
header wraps and leaves out the sentence, the weather and the clock. A device that remembers a screen ("This device")
from now on also starts Home Assistant with Ramka, unless the profile or the home names a dashboard; "Forget" in the
settings undoes it.

A home that ran a development render of 0.54.0 moves its `power_flow` to the input
`power` and `today` of `energy`; the old input fails the render. The tiles' charts read
the new entities and fill during the first day; the page's chart keeps its history.

A Ramka NG screen that several devices open: `local: true` on it (`ng.screens`) keeps page,
mode and settings on each device; without it they stay shared, as a wall tablet with a
presence sensor needs. Presence, approach and the stand do not move a local screen.

## 0.53.0 (2026-12-18) · Reviewing reminders

Install Notices 0.4.0, render and reload the dashboard resources and translations.
The review action is omitted with older Hubs. Plants 0.9.0 can additionally
coordinate watering reminders with the phone when configured.

## 0.52.0 (2026-12-18) · Notice centre

A routine indicator opens the centre. Hide, snooze and restore work across
screens of one Home Assistant. NG adds a Plants send history tab. Classic
uses the same response rules. Older hubs keep the previous actions.

Update Notices, Plants and Ramka together. Render the whole home to rebuild
the notice index and language files, deploy the generated packages and cards,
restart Home Assistant and refresh the dashboard. No new service to install.
Earlier sends cannot be reconstructed from the active notice list.

## 0.51.0 · Confirm a dishwasher unload

Refresh the dashboard. No new inputs are needed. For group selection, edits,
unload dates and undo, update Dishwasher Duty on the recording HA first and on
any remote display next. The action list in `get_statistics` must include
`set_unload`. Older versions retain the single-person path with confirmation.
The widget now reports the current machine. Use History for missed unloads.
Both Classic and NG use the same unload day in History and Statistics. Only
NG adds the selection editor. Existing entries keep their assignment dates.
Older dashboards do not use
explicit unload dates when grouping totals. Reverting the dashboard does
not remove the ledger. The rainbow scene now includes a cat and a dog.

## 0.50.0 · NG dishwasher panorama and window comparisons

Refresh the dashboard after updating. Status and Controls show the monthly
unload counts on the cycle screen. Statistics combines the leading
participants’ illustrations on the monthly podium. No input or integration change is required.
Optionally set `status.dishwasher.rewards` in the Ramka inputs to choose an
illustration and a message for each local person ID. See the dishwasher tile
section of the README. Classic and Duty's recording rules are unchanged.
To revert, remove the optional map, restore the previous Ramka version and
refresh the dashboard. Duty keeps the history.

NG Air reads an existing single-contact CO₂ trend band. Live readings
continue to work without Frame. For a 30-day comparison, optionally
enable Home Memory on the HA that owns the sensors and allow the wall
user to read the pair. No new Ramka input is required. Rolling back
the dashboard leaves observations on that HA.

## 0.49.0 · NG notices and compact Ambient screens

Refresh the dashboard after updating. The Dashboard bell opens the notice
centre in every inbox state. Show again requires a Hub that advertises
`restore`. Compact weather and room tiles adapt to available space.
Interleaved photos with All albums now group by the actual photo folder
so neighbouring trips in one year stay separate. Explicit selections and
the shared series are unchanged. Tap a full-screen Ambient photo to return
to Dashboard Home. Only the overview thumbnail opens a larger preview.
The Photos page remains available from the rail. No input or permission changes. To revert,
restore the previous component and refresh the dashboard.

## 0.48.0 · Custom times in NG

Refresh the dashboard after updating. The timer dialog accepts custom times and
asks before replacing a running or paused timer. It uses the existing helper
and HA permissions. No configuration or Classic changes. Restore the previous
component version and refresh to roll back.

## 0.47.0 · Ambient preferences (SPEC-091)

No input changes. Existing screens keep their list and rotation switch.
NG adds optional per-screen photo mode and event preview selectors when their
sources exist. They default to the separate show and following Calendar.
To revert, select Separate show, restore the previous list and set the
preview to follow Calendar before restoring the previous release.

## 0.46.0 (2026-12-16) · NG timers and Frame controls

No input or grant changes. In NG, tap the timer in Controls to pick a duration.
An active timer moves to the header, including in Ambient. Tap it to manage
the run. Completion alerts require the existing Frame HA timer mapping.
Compatible Frame apps move their panel into Settings while NG is available.
Older apps keep the native launcher. Classic remains available. Refresh the
dashboard after upgrading. Restore the previous component tag to roll back.

## 0.45.0 (2026-12-16) · Air sources in NG

Existing profiles need no edits. NG stops filling missing readings and scores from
other rooms. When several groups compete, check their HA device and area assignments.
If needed, save the old profile, add optional `station` keys to the Ramka `air` list
as shown in the README and render again. A key stays local to this profile.
To roll back, restore the old inputs together with the previous managed version.
Classic controls and shared threshold helpers retain their meaning.

## 0.44.0 (2026-12-16): shared dishwasher results and Ramka NG Controls

Classic and NG keep the selected cycle open after an unload and show the monthly
participation count. A shared unload can still be pending. With a compatible
Dishwasher Duty installation, a cleaning run can be marked empty and undone.
It stays in the history without earning credit.

In NG, Controls brings together the dishwasher, printer, player, lights, covers,
actions and timers. A timer, action or visible appliance can make the page
available on its own. Check the visible groups before using All lights off.
A wind warning or unavailable reading requires a configured wind sensor.
Home Assistant continues to enforce the cover automations.

**For an existing home** run `domosenso update ramka --to 0.44.0`, deploy the
rendered package, dashboards and versioned resources together, then reload the
display. The update preserves the current frontend. To opt into NG, follow
[Ramka NG setup](README.md#ramka-ng-preview) and keep the start page for
switching back. No new required inputs.

For shared Duty, update the authority before its clients and verify the same
active cycle and totals on each. Empty and undo require the corresponding
actions in the statistics response. Keep the compatible authority and its
ledger when rolling back a display.

## 0.43.0 (2026-12-14): the awnings' wind message is a notice, not a row

With `wind_sensor` set, the dashboard added a heading row ("Wind: awnings rolled in") above every
ambient page and the controls while the sensor was on. The pages are laid out to fill the screen, so
that row pushed the bottom of each page off it (64 px of the climate page's charts), and since 0.42.0
it stood under the top zone's date as a second heading.

In a home with the notices hub the row is gone. The awnings component raises `awnings.wind` from
0.6.0, and the notices card shows it in the top zone and on the controls like any other notice. A home
without the hub keeps the row as before.

**To do in a home with the hub and `wind_sensor`:** update `awnings` to 0.6.0 together with this
version. With an older awnings there is no wind message on the screen.

## 0.42.2 (2026-12-14): Turn off leaves the screen where it was

A tap on **Turn off**, **+1 min**, the sound badge or the dimmed background of the timer alarm no
longer counts as a tap on the page as well. Before, the same tap also ran the dashboard's tap rule,
so dismissing an alarm on the ambient pages brought up the controls. The countdown pill still opens
the controls, as it did. Nothing to change in a home; re-render and deploy.

## 0.42.1 (2026-12-14): Turn off closes the timer alarm at once

A tap on **Turn off** or **+1 min** in the full-screen timer alarm, or on the timer tile, ends the
alarm on that screen with the tap. Before, the dialog stayed until the card next read Home
Assistant's receipt: up to five seconds on a Frame tablet, longer while Home Assistant was busy, with
the sound already off, so it took a second tap to believe it. Inside Frame the card now also reads the
receipt one second after the tap instead of at its next five-second poll. A browser acknowledgement
that Home Assistant refuses brings the alarm back; a later run of the same timer rings as before.
The alarm and the tile on one screen close together; another screen showing the same alarm still
closes when it reads the receipt.

Nothing to do after `update`: no new entity, input or resource.

## 0.42.0 (2026-12-11): the classic Ramka reads the notices hub

A new card, `custom:notices-card` (`cards/notices-card.js`, a new Lovelace resource), draws the home's
notices from the notices hub on the classic Ramka (SPEC-083). On the ambient pages a pill in the right
half of the ambient top zone (below) names the one active notice at attention `glance` by
its icon and short text, or says "N alerts" for several; its outline and icon take the severity colour
(info neutral, warning amber, critical red; several: the highest), as the banner and the centre's chip
do. It is 40 px high, 4 px from the top and 16 px from the right edge, its text 20 px; its touch target
is the zone's full 48 px. A long text grows it leftwards, at most half the screen less 32 px, and ends in
an ellipsis. A tap brings up the controls and asks for the centre. The pill shows only on the ambient pages and the
notices button only on the controls, so the two never meet at the top right. A home whose
`corner-taps-card` sets the optional `right` (the Ramka's own dashboard sets none) has that 72 px
top-right target over the pill's right end: a tap there leaves the dashboard. On the controls a 44 px bell button
at the top right carries the count of active notices as a badge in the alert colour, grey without a
count when nothing needs attention; it is this compact button with or without the weather warnings
button beside it (a labelled one covered a header tile's text), and its accessible name says "Notices"
and the count. The pill and the notice banner are opaque black, so a page title or the music view's
logo under them does not show through. The pill draws in
a layer of the page body (`data-ramka-notices="top"`, z-index 9860), above the music view and the
weather banner, under the timer; the layers' order is `cards/lib/layers.js`. The card draws only in
the hub mode of SPEC-078 (the hub's state, a numeric `kinds_index`, the strings of the card's language
loaded): a home without the hub sees none of the notice surfaces. The ambient top zone (below) changes
every home's ambient screens, with the hub or without.

The pill and the button open the notice centre: full screen over the controls, in its own body layer
(`data-ramka-notices="centre"`, z-index 9870), the hub's notices in three parts (Needs attention,
Quiet, Hidden), an empty part left out, in the hub's order except that lines of one kind at the same
level and severity read in natural order ("Sensor 2" before "Sensor 10"; Ramka NG's list shares the
rule). A line offers Show {page} when the screen has the notice's page
(`script.<prefix>_notice_open`), Details when it names the `warnings` sheet (the window event
`domosenso-ramka-sheet`, which hands over to the weather warnings list), and, for a notice of class
`condition` whose own attention is not `alarm`, Later (`snooze`) and Dismiss (`dismiss`); a hidden line
says until when and offers Show again (`restore`) on a hub that has it (notices 0.2.0, attribute
`responses`). The answers go through `script.domosenso_notice_respond` with the surface; a pressed
line waits up to 30 s for the hub, and a rejected call or a timeout is said in the line for 6 s. The
centre closes by its Close button, by Show and Details, and when the mode leaves the controls; opened
from the pill, it waits up to 3 s for the controls. Every tap in it keeps the controls up.

A notice at attention `interrupt` shows as a banner instead of the pill: full width at the top of the
ambient pages (72 px, in the pill's body layer), bordered in the notice's severity colour, with its
icon, title and body, "+N" for the other active notices, Show {page} when the screen has its page, and
OK. OK sends `acknowledge`; the hub (notices 0.2.0) lowers the notice one level per acknowledgement, so
it becomes the pill. OK waits for the hub as a centre line does (30 s, a failure said for 6 s); a tap on
the text or on "+N" acts as the pill.

A notice at attention `alarm` takes the whole screen, in any mode, in its own body layer
(`data-ramka-notices="alarm"`, z-index 10010, above the timer and the corners): a red flashing veil with
the notice's title, body and start, "+N" for the other alarms, Show {page} when the screen has its page,
and Acknowledge; there is no Dismiss. Acknowledge sends `acknowledge` (the hub lowers the alarm one level,
to the banner) and waits for the hub as OK does; Show sends `acknowledge`, then opens the page. While it
shows on a visible page the timer alarm's three beeps play in runs of 300 s; they stop when the alarm is
acknowledged or ends, when the page is hidden and when the card leaves the page. A browser plays only
after a touch: the page's first touch and any touch of the full screen unlock the sound, and until then
the full screen says "Sound is off on this screen. Touch it to turn the sound on." When Home Assistant
rebuilds the dashboard, the new card takes over the layers and an Acknowledge already sent keeps the new
card's buttons waiting, so one alarm is never lowered twice by a double tap; a card the editor previews
hands the layers back when it closes, and a page already touched keeps its sound. While the hub's entity
is unavailable or unknown, an alarm already on the full screen stays with "data out of date" and its
sound; Acknowledge then only hides it on that screen until the hub is back. No component raises an
`alarm` notice yet.

Several notices that are all `info` read "N notices" under the info icon instead of "N alerts" under
the warning triangle (new key `card.notices.notices_count`).

The ambient screens get a 48 px top zone of their own, whether a notice shows or not, so nothing on the
page moves when one appears. While the mode is `ambient`, `corner-taps-card` (new optional key `zone:
{entity, states}`, which the dashboard sets to `input_select.<prefix>_mode` / `[ambient]`) sets
`--ramka-zone-h: 48px` on the document root, adds 48 px to the view's top padding in the same frame, and
floats the first section (its cards draw nothing in the grid; before, its 16 px row and the gap after it
pushed every ambient screen 24 px past the bottom of the screen). The flexible card of each ambient
screen subtracts `var(--ramka-zone-h, 0px)` from its height. The zone holds no control, reading or label
of the page: in its left half a quiet title (18 px, grey, one line, at most half the screen less 32 px,
taps pass through), in its right half the pill. The title comes from the screen's card
(`cards/lib/ramka-zone.js`; new optional key `zone_title`): on the Climate page the date
(`clock-weather-card` with `zone_title: true`; its own date line goes), on the Air page the room
(`air-card`, `zone_title: <label>`, also for a single room with a label; its title row goes), on the
Plants page "Plants · 2 / 3 · to tend: 1" (`plants-card`, `zone_title: Plants`; the strip keeps its
dots, each plant's state and the page's place, and drops the page counter and the counts). The status,
photo and music screens have no title; the photo layer and the HiFiSync view still fill the screen.
In the HiFiSync view the page name now follows the product name in the zone's left half
("HiFiSync · System") and no longer moves with the pill; the weather banner starts after it. Without the
zone (Ramka NG, a dashboard without `zone`) its header is as before and keeps its page name left of the
pill (`--ramka-notice-pill-w`, which `notices-card` still publishes while the pill shows). While the
notice banner shows, the zone's title and the weather banner are hidden. The calendar, the controls, the preview dashboard's
frames and a dashboard whose `corner-taps-card` has no `zone` are as before. Outside kiosk mode the
title, the pill and the weather banner sit in the zone below Home Assistant's header and beside a docked
sidebar (`corner-taps-card` measures the view's box when the zone turns on, on resize and on navigation).

The flexible card's height before and after, at 1100x720 and 1280x800 (the classic dashboard in Home
Assistant 2026.9, header hidden; the wind heading off):

| Screen | Card | Before | After |
| --- | --- | --- | --- |
| Climate | `rooms-card` | 256 / 336 | 232 / 312 |
| Climate | the two charts (`line-style-card`) | 248 / 248 | 224 / 224 |
| Air | `air-card` | 448 / 528 | 400 / 480 |
| Plants | `plants-card` | 704 / 784 | 656 / 736 |
| Status | `status-card` | 704 / 784 | 656 / 736 |
| Music (player) | `now-playing-card` | 448 / 528 | 400 / 480 |
| Photos | `photo-frame-card` (the whole screen) | unchanged | unchanged |
| Calendar | `agenda-card` | 704 / 784 | unchanged |

With the zone, `now-playing-card` keeps its side padding above the art and below its last row (the
source row, or the volume row without one), the art centred in the card's height; its wave strip gives
way first when the rows need more height than the card has. Without the zone the card is as before.

Before, each ambient screen began 32 px from the top and ran 24 px past the bottom; now it begins at
56 px and ends 8 px above the bottom. On Climate the rooms and the charts share the zone, 24 px each, so
the rooms' type shrinks by about 9 % instead of 21 % (the charts take `height:` with `rows: auto`, the
inner `statistics-graph` keeps `rows: 4` and fills it; `line-style-card`'s new optional key `height`). The
other fixed cards keep their height (the Climate clock 184 px). With the awnings' wind heading up (56 px and its gap), the screens run 64 px past the
bottom, as the heading did before (88 px with the old 24). A home whose own card sits in the classic
dashboard's ambient sections can subtract `var(--ramka-zone-h, 0px)` from its height. Nothing to do.

The two weather cards step aside per family. Given the hub's `notices` and `notices_strings` (the same
keys as the notices card), `weather-banner-card` and `weather-warnings-card` read the hub's strings:
while they are not loaded, or without the keys, both behave as before. When the strings hold an entry
for `weather` (its producer is the hub's), the banner draws nothing and the warnings button is gone;
the Details button of a weather notice raises the window event `domosenso-ramka-sheet`
(`{sheet: "warnings"}`), and the warnings card opens its list on it, on the controls and outside
`hide_when`. When the strings lack `weather`, both stay: the banner stays in the zone's left half (4 px
from the top, 40 px high, its text 20 px, after the zone's title, which is then capped at 40 % of the
half so the warning keeps the rest; hidden while the notice banner shows), and the warnings button sits 72 px from the right edge, left of the notices button.
Without the zone the banner stays at 16 px, as before.

The dashboard renders `custom:notices-card` once, in its first section, with the keys `notices`,
`notices_respond`, `notices_strings`, `surface`, `mode`, `keep`, `open`, `screens`, `sheets` and, with
`floorplan`, a `hide_when` that hides the button while the plan is up; both weather cards get `notices`
and `notices_strings`. The preview dashboard renders none of them and is unchanged. The package gains
`script.<prefix>_notice_open` (field `page`: only while the tablet shows the classic Ramka and the page
is among the `screens` of `sensor.<prefix>_screen`, it cancels the controls' hold timer, turns the music
face off, selects mode `ambient` and calls `script.<prefix>_screen_show`, once more if a controls call
landed in between), `sensor.<prefix>_notice_demand`
(`none`, `interrupt` or `alarm`: the highest `hub.attention` among the hub's notices that are not hidden;
attributes `component` and `count`, the notices at `interrupt` or above) and the automation
`<prefix>_notice_wake`: when the demand rises or `count` grows, while the tablet shows the classic Ramka,
mode `off` becomes `ambient` and `script.<prefix>_screen_on` lights the screen. A rise from `none` counts
only when `none` had lasted 10 s: a template reload re-creates the demand, which reads `none` for a moment
and then rises again, and wakes nothing; neither does a new notice within 10 s of the last one leaving. When nobody has been present for `off_delay_s` at the end of that delay (a radar
that is `unavailable` or `unknown` counts as nobody), the mode is not `controls` and the demand is not
`alarm`, the screen sleeps again with `<prefix>_presence_off`'s own steps, so a banner lights an empty
room for that delay and then waits for the next wake; someone who leaves during it leaves the screen to
`<prefix>_presence_off`. When someone the radar misses taps the woken screen into the controls, the wake
stops there: the controls time out to `ambient` and the screen stays lit until the radar next reads
`off` for `off_delay_s`. An automation reload during the wait ends the run the same way, as it does for a
pending `<prefix>_presence_off`. On the classic Ramka a notice at `alarm`
holds the screen lit: `<prefix>_presence_off` does not sleep it and sleeps it `off_delay_s` after the
demand leaves `alarm` when nobody is present. After a Home Assistant start, `<prefix>_reconcile_after_start`
wakes the screen for an `alarm` as for someone present (an `interrupt` that was there before the start
wakes nothing). While the hub entity is unavailable or unknown the demand keeps its last state and count, with no time limit: under an alarm the screen stays lit until the hub returns, Home Assistant restarts or the template entities reload, also after Acknowledge on that screen (which sends nothing during the outage). Under Ramka NG an alarm notice holds nothing.

Known gap: the Ramka's own three kinds (`ramka.charger`, `ramka.contact_open`,
`ramka.dishwasher_rinse_aid`) are produced only with the `ng` input. A home that runs only the classic
Ramka gets none of them from the hub, so neither the pill nor the centre shows them. The classic Ramka
sends no `presented` receipts, so the hub's daily cap does not count its banners. The card needs the
strings file of the user's language, the demand does not: with that file missing (a 404, a language the
kind index did not write) the card draws nothing while the package still wakes the screen and holds it
lit for an `alarm`.

Dismiss in the centre counts as a strike at the hub, as on Ramka NG (Later does not). Once a kind's
strikes reach the hub's `strikes` input (default 3), the kind is `silent`: its notices leave the pill and
the banner and stand only in the centre's Quiet part, until `script.domosenso_notice_set_policy` is
called for the kind (a policy event clears its strikes). A `critical` notice is not lowered by strikes.
While `weather` produces notices for the hub, the weather banner and warnings button are gone, so a
`weather.warning` silenced this way shows nowhere but in the centre's Quiet part.

Ramka NG's centre says a line hidden until its cause ends with the classic Ramka's words: "Hidden until
the problem clears" (de "Ausgeblendet, bis das Problem vorbei ist", pl "Ukryte, dopóki problem nie
ustąpi"); it said "Hidden until it ends".

The watchdog's four kinds (watchdog 0.1.0) get an icon each in the pill, the banner and the centre:
`watchdog.silent` `mdi:timer-sand`, `watchdog.unavailable` `mdi:lan-disconnect`, `watchdog.battery_low`
`mdi:battery-alert-variant-outline`, `watchdog.watched` `mdi:shield-alert-outline`; before, they drew the
severity's icon. Ramka NG draws the battery one as its battery line icon and the other three as before.

### What a home does

- Upgrade order: notices 0.2.0 and weather 0.5.0 before ramka 0.42.0 or in the same `update`. With a hub
  of 0.1.0 the centre offers no Show again and an acknowledged alarm drops straight to the pill; with
  weather 0.4.0 a red warning stays at `glance`.
- `update`, `render` and deploy; the installer adds the Lovelace resource of `cards/notices-card.js`.
  Without the `notices` component nothing else changes: the card draws nothing, the weather cards are
  as before and `sensor.<prefix>_notice_demand` stays `none`.
- With the hub, nothing else is needed. While `weather` (0.5.0) produces notices, the weather banner's
  helper `input_select.<prefix>_weather_banner` has no effect: the hub's notices replace the banner, and
  the warnings list opens only from a weather notice's Details in the centre.
- A red weather warning is now a banner and lights a dark screen for `off_delay_s` when nobody is
  there (weather 0.5.0, attention `interrupt`). A home that does not want that lowers it with the hub's quiet hours or with
  `script.domosenso_notice_set_policy` (`kind: weather.warning`, `attention: glance`).
- Sound has limits a browser sets. Nothing plays before the first touch after a page load, so after a
  deploy or reload the screen stays silent until someone touches it; nothing plays in a hidden page; a
  page cannot choose the alarm's volume stream. Until the first touch the full screen says "Sound is off
  on this screen. Touch it to turn the sound on." The page has one sound for all its notices cards: after
  Home Assistant rebuilds the dashboard on a page already touched, the new card plays at once. Check on the device, after a reload without a touch, in the Companion app's
  WebView and in Frame's; check that an `interrupt` and an `alarm` light a dark screen, that the screen sleeps
  again after `off_delay_s` in an empty room for an `interrupt`, and that an alarm keeps it lit.

## 0.41.1 (2026-12-13): the Ramka NG settings fit a portrait screen

- On a portrait screen (820 px wide) the NG settings page kept two columns of cards about 300 px
  wide: the segments for this screen, back to Ambient, when someone walks up and the look ran past
  their cards, up to 86 px in English and 122 px in Polish, and in the right-hand column past the
  screen's edge. With the System or the home's own font, wider than Geist, more so. The page now has
  two columns only while a card is at least 420 px wide, else one; a row of buttons that still
  cannot hold its labels (a longer translation, a wider font) wraps inside its card. Landscape
  layouts are unchanged.
- What a home does: `update ramka`, render and deploy. Nothing to change in the inputs.

## 0.41.0 (2026-12-11): the Ramka's charger, open contacts and rinse aid as home notices

The Ramka raises its first home notices (SPEC-076, SPEC-078), only for the three sources it owns. It
declares three kinds in `notices.yaml` (stability `experimental`), with their `notice.charger.*`,
`notice.contact_open.*` and `notice.dishwasher_rinse_aid.*` texts in English, German and Polish. The
package gains `sensor.ramka_notices`, the producer the notices hub reads; its id is the hub's
carrier, `sensor.<component id>_notices`, whatever the home's `prefix`. With `ng` it sits in the
trigger block of `sensor.<prefix>_attention` and runs the same rules with the same delays, so a
notice starts and shows with its attention item:

- `ramka.charger` (device `tablet`, severity `warning`): no charger or under 20 %, after 30 minutes.
  Text var `battery`; facts the battery level and the charger type, as states.
- `ramka.contact_open` (device, the contact's object id, severity `info`): a `status.contacts` item
  with `open_limit`, open that many minutes. Text vars `name` (the contact's label) and `minutes`;
  fact the contact's state.
- `ramka.dishwasher_rinse_aid` (device `dishwasher`, severity `info`): finished with its `rinse_aid`
  entity low (only with one). Fact the rinse aid entity's state.

All are at attention `glance` and open the Status page. A notice whose cause ended leaves the list.
CO₂ in a room, a dry plant and the weather are not Ramka notices: `climate-air`, `plants` and
`weather` raise them from their own limits. Without `ng` the Ramka has no such rules: the sensor is
still rendered, with an empty list, so the hub does not report it missing. The sensor is excluded
from the Recorder. `sensor.<prefix>_attention` renders exactly as before and keeps serving homes
without the hub.

With the hub, the CO₂ notice fires at climate-air's `input_number.climate_air_co2_poor`, not at the
Ramka's `input_number.<prefix>_air_co2_high`; both default to 1200 ppm, so a home that changed one
sees the pill at the other value. The Ramka's Air page still colours by its own helper. A dry plant's
notice follows the plant's `min_moisture` in `domosenso_bands`, while a Ramka that lists plants in
its own inputs judges its attention item by the `min_moisture` given there.

With the notices hub, Ramka NG's pill, rail dots and attention list read the hub: the list becomes the
notice centre (active, quiet and hidden notices), where a condition offers Later (the hub's 15-minute
snooze) and Dismiss, and a line names its reasons (a red warning reads differently from a yellow one).
A response the hub rejects or does not show within 30 seconds says so in a toast.

- **Dismiss counts as a strike** at the hub (as does a `not_useful` response; Later does not). Once a
  kind's strikes reach the hub's `strikes` input (default 3), the kind is `silent`: its notices no
  longer light the pill or a rail dot and stand in the centre's Quiet part, reached by the bell when no
  pill shows, until `script.domosenso_notice_set_policy` is called for the kind (a policy event clears
  its strikes). A `critical` notice is not lowered by strikes.
- **A family whose owner is missing keeps its legacy items.** In hub mode, while the hub's strings
  hold no entry for `climate-air`, `plants`, `weather` or `ramka`, that component's legacy attention
  items stay (the CO₂ items, the plant items, the weather item; the charger, contact and dishwasher
  items), counted by the pill and listed after the hub's notices, without Later or Dismiss.
- **The producers judge their owners' lists.** A room the Ramka's `air` list watches but whose home
  room gives no `air.co2`, or a plant the Ramka lists but the plants component has no `min_moisture`
  for, raises nothing once its owner's producer is present. Check both lists when adding the hub.

Without the hub, Ramka NG changes in these places only:

- the weather attention item opens the `warnings` sheet (the wind level, then the official warnings),
  which it named before and nothing registered;
- the plant item's icon is the leaf, not the alert triangle;
- an item whose page is not available on that screen has no Show button, and alone in the pill it
  opens the list;
- the list's buttons are 44 px tall (they were about 43).

### What a home does

- `update`, `render` and deploy. Without the `notices` component nothing reads the new sensor.
- A home with the hub that wants the CO₂ notice at the Ramka's value sets
  `input_number.climate_air_co2_poor` to it.
- A home adding the hub checks that the rooms and plants the Ramka watches are also its owners'
  (a room's `air.co2` in the home inputs, a plant's `min_moisture` in plants).

## 0.40.0 (2026-12-11): the timer tile fits the Home group; Ramka NG Plants, Plan and TV logos

### The timer tile fits its place

- In the Home group the tile has half a section, about 170 px on a tablet, and its one row
  (▼, the duration, ▲, Start) was cut after the first arrow: no ▲ and no Start, the name shortened
  to "Mi…". Below 470 px the tile now lays its controls in two columns: ▲ over ▼ (Pause or Resume
  over Cancel while it runs) beside the value over Start (+1 min, or "Paused"). Ringing, +1 min and
  Turn off share the foot. Wider places keep the one-row layout.
- Resume showed a dot instead of its play icon (the primary button's padding squeezed it), and a
  hidden button could still show; both fixed in every width.
- What a home does: render and deploy. No new inputs or entities.

### Ramka NG Ambient Plants and Plan screens (design v15)

- Two new Ambient screens for the rotation, each offered on the Settings page only when the home
  has its source:
  - `plants`: a tile per plant, those that need something first. The big line is "Water now" or
    what the plant needs, in amber, else when it wants water next. The soil moisture of the last
    7 days runs along the foot. Six a page; more pages turn by themselves and on a swipe.
  - `plan` (with `floorplan`): the floorplan component's own card, the plan the home keeps in Home
    Assistant, with its climate, light, plants, media and security layers at once, for looking only
    (no Edit, zoom or chips). Beside it, "Needs doing" in words (a room's CO₂ past high, a plant that
    needs something, an open window or door of the Status page) and Outside.
- What a home does: render and deploy, then tick Plants or Plan under "Turn through screens" on
  the Ramka's Settings page. No new inputs or entities.

### Ramka NG shows the home's logo for a TV app

- In Ramka NG, a track without a cover (Netflix on the TV input) shows media-screen's picture for its
  app or source (its `source_logos`, read from `sensor.<prefix>_listening`) in Music, Ambient's music
  screen, Controls and the mini card. The source line names the
  source as a person does ("Apple TV", not "Amplifier · TV (Apple TV)"), from the player's own source
  when there is no `media_source_sensor`.
- Air: the fill under the curve follows the line itself (the hourly mean) and covers the whole area
  under it for the hours past a limit; an hour's max no longer colours a line that stays under it.
- What a home does: render and deploy. The logos come from media-screen (0.3.0 or newer); a home
  without it keeps the music note.

## 0.39.2 (2026-12-09): the weather banner over the music view, the sound button beside its tabs

- The weather banner was hidden while HiFiSync showed its System or Room page: the banner sat inside
  the dashboard (z-index 5), the music view is a layer of the page body (9800, its tabs 9801).
  `custom:weather-banner-card` now draws on the page in its own layer of the page body (9850), above
  the music view and under the timer's layer (9900), whose alarm covers it. In the preview's frames
  (`screen-frame-card`) it stays in the frame, as before.
- In a browser (not Frame), the timer's "enable sound here" button ran into the HiFiSync tabs at
  the bottom centre. While the tabs are shown, the pill and the button now end before them and the
  button wraps.
- What a home does: `update ramka`, render and deploy. Nothing to change in the inputs.

## 0.39.1 (2026-12-09): the timer shows over the music view

- While the HiFiSync music view was up, it covered the timer pill and the full-screen alarm: the view
  is a layer of the page body (z-index 9800), the timer card sat inside the dashboard (z-index 5).
  `custom:timer-status-card` now draws the pill and the alarm in its own layer of the page body,
  above the music view.
- What a home does: `update ramka`, render and deploy. Nothing to change in the inputs.

## 0.39.0 (2026-12-08): the timer is a tile set with arrows, and its alarm is heard (SPEC-073)

- New card `custom:timer-tile-card`: each timer of the `timers` input is a tile, set with ▼/▲
  (1 min steps to 10 min, 5 min to an hour, 15 min to 3 h), with Start, Pause, Resume, Cancel and
  +1 min. No digits are typed. It replaces the core `tile` with its hh:mm:ss dialog: in the tiles
  layout it sits in the Home group, the size of the appliance tiles; in the classic layout it stays
  under the Timers heading. The tile remembers the last duration started on each screen.
- `custom:timer-status-card` is now one pill on the pages without the tile (hidden while the
  controls show) and a full-screen alarm with Turn off and +1 min on every page when a run ends.
  A tap on the pill runs `script.<prefix>_show_controls`. Browser sound is three beeps every
  1.2 s for at most five minutes (was one tone for 30 s).
- Frame: a Frame that offers `badgeHandoff` hands its badge to the Ramka's pill and rings in the
  foreground when no alarm frame is designated. With an older Frame the Ramka hides its pill, so
  there is still one indicator, and the alarm behaves as before until Frame is updated.
- What a home does: `update ramka`, render and deploy; the new card is a new Lovelace resource
  (`timer-tile-card.js`), so a home that lists the Ramka's resources by hand adds it. A home that
  linked to a timer's core tile finds the timer tile in its place.

## 0.38.0 (2026-12-08): Ramka NG preview

- New optional input `ng` adds a second frontend, Ramka NG (SPEC-072), next to today's Ramka: an
  Ambient for reading from across the room (overview, Climate, Air, Photos, Calendar, the music
  takeover) and a Dashboard for a person at the screen (Home, Controls, Climate, Air, Music, Photos,
  Plants, Status, Calendar, Settings), on a wall tablet and on an iPad in the hand. It is a preview,
  off by default. The README's "Ramka NG (preview)" describes every screen, setting and gesture.
- **Without `ng` nothing changes**: the render is byte for byte today's. The NG cards are installed
  and their two Lovelace resources registered in every home, unused until a dashboard places them.
- **To try it**, in a home that runs the Ramka:
  1. Add `ng` to the ramka inputs with one item per screen: `id`, `placement` (`far`, `near`,
     `hand`), `room` (an id of the home's rooms), `tablet: true` on the wall tablet's screen, and for
     an iPad optionally `stand:` its Companion battery state sensor.
  2. Render, and register `ramka-ng-<lang>` and `ramka-start-<lang>` under `lovelace: dashboards:` in
     `configuration.yaml` (mode yaml, `dashboards/ramka-ng.<lang>.yaml` and
     `dashboards/ramka-start.<lang>.yaml`; the README's "Registering the dashboards" has the entries);
     `domosenso status` prints `missing-dashboard-entry` until they are there.
  3. Deploy. The first start seeds each screen's helpers (`<prefix>_ng_<screen>_*`) once; then press
     `input_button.<prefix>_reload` once the tablet has reconnected.
  4. Set each device's start page once, by hand: the tablet's kiosk user's default dashboard to
     *Ramka start* (its first view is the first screen, so list the tablet's first); an iPad opens
     Ramka NG and chooses its screen under Settings → This device.
  5. Switch the tablet with Frontend (`classic` or `ng`) in Ramka NG's Settings or on the settings
     dashboard's "Ramka NG" page. The tablet starts on `classic`, so nothing changes on it before
     that. Going back is the same setting.
- A frontend switch presses `input_button.<prefix>_reload` (automation `<prefix>_ng_frontend_switch`)
  and the tablet's page reloads through its start page, `/ramka-start-<lang>/<tablet screen>`: with
  a tablet screen, today's dashboard's corner-taps card gets `reload_path`, so a reload button press
  after a deploy also passes through the start page.
- While the tablet runs Ramka NG, today's mode movers, page loops and music turn step aside and
  `<prefix>_ng_photo_tick` paces the photos; presence, wake, brightness and the screen contract serve
  both frontends.
- New optional inputs read by Ramka NG only: `status.contacts[].open_limit` (minutes),
  `status.dishwasher.rinse_aid` and `status.dishwasher.power`.
- A screen added to `ng.screens` after the first seed has no values in its helpers yet: press its
  Reset on the settings dashboard's "Ramka NG" page once to give them their first values.

## 0.37.1 (2026-12-08): the timer badge loads in a browser

- Fix: in 0.37.0 the timer badge (`custom:timer-status-card`) failed in every browser with
  "Illegal invocation": its timer controller called the browser's timer functions as methods of
  its own object. Home Assistant showed an error card in its place, drawn by the Ramka's floating
  first section in the top-left corner, behind the other cards. Nothing to do: update and reload
  the dashboard.

## 0.37.0 (2026-12-07): screen client check (SPEC-070), a pause holds the view

- `binary_sensor.<prefix>_screen_client_problem` (device class problem) says whether the Companion
  app accepted the last command sent to it. When its local push channel is gone, every
  `notify.mobile_app_*` call raises ("not connected to local push notifications") while its sensors
  keep reporting, so the screen cannot wake and nothing else shows it.
- `script.<prefix>_screen_on` records the result; its commands moved to
  `script.<prefix>_screen_send`. A failed send no longer stops the calling automation: only a
  delivered one answers `sent: true` (the startup retry waits for it, as before). The near
  movement automation now shows the controls even while the screen cannot wake; the screen wakes
  on them when the client is back.
- A probe sends `command_update_sensors` every 5 minutes and two minutes after a start. After a
  failure it probes every 30 s for 10 minutes. When the client is back and the frame is not `off`,
  the screen wakes, so a screen left dark by presence lights up on its own.
- With `alert_notify`: an alert after 15 minutes without the client, and one when it is back.
- On the wall: while the problem is on, the clock's condition line (the now-playing card and the
  Climate page) says "Screen won't wake" in the error colour, ahead of a weather
  warning, and the line below starts with "since 14:38". The screen is dark at that moment, so the line is read by whoever touches the
  tablet: it says why it did not wake. It needs no NAS or second Home Assistant.
- New optional input `screen_client: {probe_minutes, retry_minutes, alert_minutes}`.
- A pause (the bottom-right corner, or a remote's `screen_show`) holds the page and the view on
  screen: the plant pages, the series' photos and the air rooms no longer turn while paused. A
  sideways swipe still steps to the next or previous view and keeps the pause. Takes back the
  behaviour of 0.31.0 below.
- Deprecated: `script.<prefix>_paused_views` stays and does nothing; 0.38.0 removes it. The field
  `ticker` of `script.<prefix>_view_step` is ignored, also until 0.38.0. Automation
  `<prefix>_paused_views` is gone.

**Every home**: render, deploy (a new version directory holds the cards), restart Home Assistant
(new script, automations and template entity), reload the tablet. No input changes. HA cannot restart the Companion app or Android; a client that does not
come back still needs a hand on the tablet, and the alert says so. Then delete `automation.<prefix>_paused_views` under Settings → Entities, where
Home Assistant lists it as no longer provided.

## 0.36.0 (2026-12-07): print history by day, live stage on the appliance tiles

- The printer's history dialog fills the screen width. Prints are grouped by the day they ended
  (today, yesterday, then the weekday and date), each day with a 00–24 axis showing when the
  printer worked and the day's energy and cost.
- Each row shows the print's time range and duration, and energy and cost in their own columns.
  The header shows the number of prints and the total energy and cost.
- A print stopped from the printer, the Bambu Handy app or Home Assistant shows as "Cancelled"
  instead of "Failed". The card reads the printer's `print_error` entity (code `0300_400C`) from
  Recorder; without that entity, or when Recorder does not have it, such prints stay "Failed".

- The printer and dishwasher tiles show the share done a little smaller, the live stage under it
  (the printer's stage, or its layer while it prints; the dishwasher's programme phase) and the
  remaining time. A paused appliance shows in the warning colour. A print stopped by the user shows
  as "Cancelled" on the tile as soon as the printer reports it.

**Every home**: render, deploy (a new version directory holds the cards), reload the tablet. No
input changes: a Bambu Lab printer's stage and layer entities are found on its device. Another
printer integration can name them with the new optional `status.printer` inputs `stage`, `layer`
and `layers`.

## 0.35.0 (2026-12-06): dishwasher progress, program name and exact claims

- The running dishwasher tile shows a bar with the share done when its `duration` (elapsed time)
  and `remaining` readings both report; without either, the tile looks as before.
- The cycle view names the program chosen for the run. It no longer shows the appliance's idle
  value (`no_program`, `none`) that some appliances report as soon as the cycle ends, and it finds a
  program chosen before the start.
- A claim of the current cycle asks Home Assistant whether the Duty `claim` action takes
  `cycle_id` when the browser's list of actions does not say, and sends it if so. A wall tablet
  whose list was out of date sent claims without it, which a remote Duty entry refuses.
- With `controls_layout: tiles`, the dishwasher and printer tiles among the controls carry the
  home's `energy` settings (0.33.0, SPEC-066) like the status card does. Their dialogs showed no
  energy or cost before.

**Every home**: render, deploy (a new version directory holds the cards), reload the tablet. No
input changes.

## 0.34.0 (2026-12-06): the HiFiSync Room page shows who sits on the sofa

The Room page draws one dot per person the music bar sees, at the position HiFiSync gives them in
the room, and a line under the heading, "2 on the sofa", while at least one person is counted. The
page reads `sensor.<bar id>_listeners` that the Frame HA integration publishes
([README](README.md#hifisync-on-the-music-pages)); the new optional input `hifisync_listeners`
names it and the render puts it into the card's `hifisync_music` block. Without it the Room page
looks as before.

- **Every home**: render, deploy (a new version directory holds the cards), reload the tablet.
  Nothing changes until the input is set.
- **A home with a music bar and `hifisync_music: true`**: set `hifisync_listeners:
  sensor.<bar id>_listeners` in the Ramka inputs and render. While the entity has the count but no
  positions (the pose snapshot expired), the line shows and the dots do not.

## 0.33.0 — energy and cost of metered devices

Additive (SPEC-066). The power and status tiles show the energy and cost of a meter's range, and the
printer and dishwasher views show the cost of each run. Nothing renders differently until a meter is
in Energy preferences; no helper, entity or package change. Render, deploy and reload the dashboards.

- **Meters**: add each metered device in Settings → Energy → Individual devices. A power tile
  gets energy when its power entity is that meter's power sensor there (`stat_rate`), or else is on
  the same Home Assistant device as one of those meters.
- **Price**: set `home.energy.price` in the home inputs to an entity whose state is a price per
  energy unit (unit `<currency>/kWh`, also `Wh`, `MWh`, or a subunit such as `ct`). Without it the
  grid source's price from Energy preferences is used when it has exactly one; otherwise energy is
  shown without cost.
- **Devices on a shared meter**: declare them under `home.energy.loads` (`id`, `label`, `meter`,
  `activity`, optional `active`, `finished`, `estimate`). The Ramka subtracts the load's idle baseline
  and shows the run's own energy. A `status.printer` whose entity equals a load's `activity` gets
  the cost of each print.
- **Hand-made cost sensors**: once the meter is in Energy preferences and the price is set, remove
  the home's own cost template sensors, utility meters and the cards that showed them.
- **Needs**: Recorder must keep the power sensor's history and long-term statistics for the 7 and
  30 day ranges. `energy/get_prefs` needs no admin; without Energy configured Home Assistant
  answers "No prefs" and the cards show no energy (the print list says no meter is set).

## 0.32.0 — the Ramka as screen content

New `sensor.<prefix>_screen_content` (SPEC-065, the screen content contract v1): the Ramka's dashboard
(`/<dashboard_path>`) as content a screen can list and show. No input and no setting changes; render
and deploy, reload Home Assistant's templates.

## 0.31.1 — match dishwasher claims to the selected cycle

Ramka sends the cycle ID for a current assignment when Dishwasher Duty advertises the
optional `cycle_id` field. A change to the open cycle can then invalidate a delayed claim.
The open History and Statistics views refresh when the Duty timeline changes on another
screen. Deploy the regenerated Ramka files and reload the dashboard.

## 0.31.0 — the screen contract, a pause keeps the views turning

New `sensor.<prefix>_screen` and `script.<prefix>_screen_show` ([README](README.md#screen-contract-spec-026-amendment-of-2026-12-05)),
and `pause` now also works on the now-playing card's turn in the rotation music mode (`resume`
ends a paused turn, and so does the player stopping). No input and no setting changes.
A pause (the corner, or a remote's `screen_show`) now holds the page, not its views: a paused
photos, plants or air page goes on turning its photos, plant pages or rooms (`script.<prefix>_paused_views`).

- **Every home**: render, deploy, reload Home Assistant's templates and scripts (a restart is not
  needed for the new entities, but the templates and automations change). No action.

## 0.30.0 — dishwasher history and tiled Controls

- **Dishwasher**: configure Dishwasher Duty against the Home Assistant appliance-state sensor
  and its eligible people. Bind the operation state, claimable state and cycle counter under
  `status.dishwasher`. Optional program, phase and consumption entities fill in cycle details.
  The appliance tile and its calendar, historical assignments and monthly podium share the
  integration's saved timeline. Historical assignments require the `claim_past_cycle` service.
- **Tiled Controls and grouped Status**: set `controls_layout: tiles` and `status.grouped: true`
  to opt in. `status.printer` adds a printer tile and history. When a dishwasher is configured,
  its tile opens the same view from Status and tiled Controls.
- **Existing Dishwasher Duty installations**: keep the integration entry and its saved history
  across the Ramka update. Deploy the regenerated Ramka package and dashboards together with the
  versioned frontend resources, then reload the tablet.

## 0.29.0 (2026-12-03): mains card and status power tiles open their history

The mains card and the status page's power tiles (`status.power`) open the Air page's chart on a
tap: 24 hours (4 h on a button) of the power, with the voltage or the other status meters to switch
to. `trend_events` items whose `measurement` is one of those entities draw under the chart
([README](README.md#mains-card-and-status-power-tiles-with-history-0290)). While a status tile's
chart is open the rotation holds the status page: with a status page and `status.power`, the package
adds `timer.<prefix>_status_trend` and `script.<prefix>_status_trend_open` (the Air page's hold, for
this page). The mains card looks as before; `power_meters` (0.28.0) is unchanged.

- **Every home**: render, deploy, restart Home Assistant (the status page's timer and script are
  new when the home has `status.power`), reload the tablet. No inputs change.

## 0.28.0 (2026-12-03): power meters with history charts

New optional input `power_meters` (`list[{label, power, voltage?, room?}]`): the now-playing view
shows every meter's live draw side by side where the mains card was, and a tap opens that meter's
power history for 24 hours in the Air page's chart (4 h on a button), with the other meters' power
and voltage to switch to. `trend_events` items whose `measurement` is a meter's `power` draw under
its chart, for example a 3D printer's stages ([README](README.md#power-meters-with-history-0280)).
The new card is `cards/power-card.js`, a new Lovelace resource the update installs.

- **A home with `mains`, no change wanted**: nothing to do; the mains card renders as before.
- **A home with `mains` that adds meters**: move the mains meter into `power_meters` as the first
  item, with its `voltage`, and delete `mains`. Both set fail the render with
  `ramka: mains and power_meters both set`. The hour's voltage line next to the values goes; the
  voltage history is in the chart.
- **Every home**: render, deploy (the new resource is added), reload the tablet. No helpers or
  automations change.

## 0.27.0 (2026-12-03): the photo folder sensor is a UI entry

The rendered package no longer has the `sensor: - platform: folder` block for `photo_dir`. Home
Assistant 2026.11 shows the repair "The Folder YAML configuration is being removed" for it (the YAML
stops working in 2027.5.0) and has already imported it into a Folder config entry; the entity keeps
its id under that entry. `allowlist_external_dirs` stays required: the entry checks it at every start.

- **A home on Home Assistant 2026.11 or later that ran an earlier Ramka with `photo_dir`**: update and
  restart. Check that Settings → Devices & services → Folder has an entry for `photo_dir` with the
  filter `*/*.jp*g` and that its sensor has the id the photo index automation names (the last path
  component of `photo_dir`, for example `sensor.ramka`). The repair goes away after the restart.
- **A new home, or one whose Home Assistant has no imported entry**: add the Folder integration in
  the UI with path = `photo_dir` and filter `*/*.jp*g` ([README](README.md#the-folder-integration-0270)).
- **Home Assistant 2026.10 or earlier**: nothing to add (it has no Folder entry in the UI). The
  caption index rebuilds at start and every 15 minutes, no longer at once on a change one level down.

## 0.26.1 (2026-12-01): full-screen air trends

Air details fill the screen. The rotation holds the room while the chart is open and
resumes there after closing. A manual pause is kept. An event track shows its configured
name and the current status from Home Assistant, independently of the selected history range.

Apply the regular Ramka update and restart Home Assistant to load the new rotation helper.
Existing air readings and event rules carry over.

## 0.26.0 (2026-12-01): air reading charts with events

Tap an Air tile to chart that reading over 4 or 24 hours. The other available
room readings are selectable in the same view. A layers icon identifies a tile
with an event overlay. Use the optional `trend_events` input to put a contact's
open periods or a device's stages on the measurement's time axis.
Vertical swipe gestures in Controls switch views without scrolling the dashboard.
When Controls extend below the viewport, briefly hold a finger before dragging
to scroll to them.

Use the normal Ramka update. Existing inputs still work. For an overlay,
copy the applicable Pocket pair into the Ramka inputs and make sure the local
Home Assistant Recorder keeps both the reading and the event sources.
See [Air reading history with events](README.md#air-reading-history-with-events).

## 0.25.0

The optional HiFiSync music pages use the current HiFiSync equipment and room
drawings. The display starts with the whole System, highlights each component
for three seconds, then shows the whole Room and each placed component for
three seconds. Speaker and subwoofer pairs share their turn and show both
saved positions. After the last placement, the existing Now Playing card
returns. Use the normal Ramka component update. Frame HA 0.5.0 or later
continues to supply the projection for the existing pair and player mapping.
`<prefix>` is the home's `prefix` input.

## 0.24.0 (2026-11-22): a photo folder tree (SPEC-057)

### A photo folder tree

The photos page reads a folder tree under `photo_dir`. Nothing to do for a flat folder: captions,
albums and the draw stay as they were.

- **Folder levels in the caption**, a new setting on the Photos page (`input_select.<prefix>_photo_caption_levels`:
  `1`, `2`, `3`, `all`; `1` by default and after the reset): the caption names the photo's folder
  and, from 2 up, the folders above it (`Lisbon › Day 1`).
- **The album picker shows every folder with photos at some depth as a tree**; a choice is a folder
  path and includes everything inside it; any folder inside a ticked one can be left out on its
  own (its parents then show partly ticked). Choices made before (top-level names) keep working.
- **The draw takes turns level by level**: the top-level folders, then the folders inside the one
  drawn, and so on (PHOTOS.md). A nested tree's shares change; a flat one draws as before. The
  rotation file `.ramka_rotation.json` takes a new shape: the top-level cycle carries over, the rest
  starts anew once.
- Photos whose path is longer than the 255 characters of `input_text.<prefix>_photo` are shown
  through a short stand-in in `<photo_dir>/@ramka-long/` (a hard link, else a copy), made and
  cleaned up by the picker and the index.

## 0.23.0

### Dangerous weather from the weather component

With `weather` at the release that brings SPEC-056 and its amendment 1 (`sensor.weather_wind_level`,
`binary_sensor.weather_warning`, `sensor.weather_warnings` and `input_number.weather_wind_*`), the
Ramka shows the wind and the official weather warnings:

- **Clock line:** from breezy, the wind part reads the level, speed and direction ("Breezy,
  32 km/h SW", ", gusts 49" when a gust is known) instead of "wind 32 km/h"; calm keeps today's text.
- **Controls: the warnings list.** While `binary_sensor.weather_warning` is on (strong wind, a gale
  or any official warning, yellow and up), a "Weather warnings" button floats at the top right of
  the controls, with the number of official warnings in the most severe one's icon and colour. A
  tap opens a list of every warning (type icon, level colour, the feed's event and headline, until
  when) and the wind level with speed and gusts; a tap on the backdrop or Close closes it, and so
  does leaving the controls. Its taps are its own (`data-own-tap`) and each one keeps the controls
  up as a tap on them does; a drag on it is no swipe (`corner-taps-card` now also leaves
  `data-own-swipe` elements' drags alone). This shows whatever the banner's setting.
- **Weather banner, off by default:** a floating indicator at the top left of the ambient pages (on
  the now-playing screen over the artwork), not over the controls: the most severe warning
  ("Orange warning: Thunderstorm · until 22:00 · +1") in its level's colour with its type's icon,
  or the wind level ("Strong wind · 45 km/h SW"). It says its full text for 30 s, then only its
  icon (or nothing, or the text always) until the warnings or the wind level change.
  General's Weather section sets it: `input_select.<prefix>_weather_banner` (off, icon, hide,
  always; **off first and the default**, so a home that updates sees nothing new until it turns it
  on) and `input_number.<prefix>_weather_banner_s`, seeded once.
- **Climate page:** with the banner on, the warning goes into the weather widget instead: the most
  severe warning (or the strong/gale wind level) takes the condition's line in its level's colour,
  without an icon, and the condition moves to the line below; the card keeps its height. The
  floating banner stays off the Climate page.
- **Settings, General page:** a Weather section with the three wind thresholds (km/h), Home
  Assistant helpers of the weather component, not on the Ramka's resets; and the banner's two
  settings.

Nothing to do in the inputs. Update `weather` first: without its entities (no weather component,
or an older one) nothing of this shows and the dashboards behave as before. Two new cards, so two
new Lovelace resources: `custom:weather-banner-card` and `custom:weather-warnings-card`; both float
(position: fixed) and take no row, so the screens keep their full height. While the awnings' wind
sensor (`wind_sensor`) is on, their own heading shows instead of the banner, as before. The
preview frames show the banner over the ambient screens but the Climate page, and the warnings
button over the controls, whatever the tablet's mode. Official warnings need the weather
component's `warnings` input (its UPGRADE.md).

## 0.22.1

### The only transport button fills its row

With `media_service_sensor` set, the music view hides Previous and Next while the source has no
skip (`media_service_no_skip`, default `Spotify`). The Pause or Play button left on its own now
takes the whole row above the volume instead of a third of it, and keeps its third when the skip
buttons are shown. Nothing to do: `update` renders the new dashboard.

## 0.22.0

### Photos in rotation cycles

The photos page no longer draws one event folder at random. It goes round the albums (the
top-level folders of `photo_dir`) in cycles: every album once per cycle, in random order, never
the same album twice in a row. Inside an album its events take turns the same way, and inside an
event the series show the photos not yet shown, each still with the Photos page's count of photos.
So an album with many events is not shown more often than one with a single event, and every
photo of a big album comes round.

The picker keeps its cycles in `.ramka_rotation.json` next to `photo_dir` and removes the old
`.ramka_last_pick` on its first draw. Nothing to do: the first series after the update starts the
first cycle.

### Now playing in the rotation

A new setting on the Ramka Settings' **Music** page decides how the now-playing card shares the wall
while the player plays (only with a `media_player`):

- **Now playing on the wall** (`input_select.<prefix>_music_mode`): `takeover`, **the default and
  first option**, is today's behaviour: the now-playing card stays on ambient, and the swipes on the
  controls switch between it and the rotation. `rotation`: the rotation keeps running and the
  now-playing card is one more view of it, once per pass, after the last page and before the first.
  A swipe up on the card ends its turn early (the rotation goes on with the first page).
- **Now playing time** (`input_number.<prefix>_music_turn_s`, 10-600 s, default 30, seeded once):
  how long the card stays each pass in rotation mode.

Both are on the Music page's reset; `settings_defaults` accepts `music_mode` and `music_turn_s`. New
entities: `input_boolean.<prefix>_music_turn` (the card's turn, internal state),
`script.<prefix>_music_turn`, automations `<prefix>_music_turn_start` and `<prefix>_music_turn_end`.
`binary_sensor.<prefix>_music_view` keeps its id and meaning. Nothing to do: a home that updates
stays on takeover until it chooses rotation.

## 0.21.1

On the regular dashboard, selecting a speaker, zooming or moving the Room
illustration pauses music page rotation. After 30 seconds of inactivity, the
remaining Room page time resumes. A manual page change clears the pause.
Existing HiFiSync configuration and dashboard layouts need no migration.

## 0.21.0

### Optional HiFiSync System and Room in the regular music view

Existing dashboards need no migration unless you want to enable HiFiSync. The
Ramka keeps the current Now Playing, ambient pages and controls. An older or
unpaired bridge, a missing link or unavailable data leaves Now Playing usable.

Install DomoSenso Frame for Home Assistant 0.5.0 with the Lovelace music command
and the packaged Studio 0.2.7 drawing renderer, and HiFiSync for Home Assistant
0.2.0 or later. Preserve the existing paired panel and its saved layout. In
Frame Studio's Music Sources, select the same HA player as the Ramka and enable
**Show System and Room** for that panel. Configure the HiFiSync site and token
in the HiFiSync integration. Set `hifisync_music: true` in the Ramka inputs,
then run `domosenso update ramka --to 0.21.0` and deploy through the usual
path. For YAML-managed Lovelace resources use the URLs from the new lock.
Reload the dashboard after the release assets and bridge are available. See
[HiFiSync on the music pages](README.md#hifisync-on-the-music-pages).

## 0.20.0

### Plant recommendations and list layout

The plant list fits the name, room and recommendations inside each row on a full tablet page.
The number of plants that need attention sits next to the page counter. Light recommendations
use the recorded 24-hour maximum when available, falling back to Home Assistant's plant peak
when the installation has no usable statistic.

Existing plants, thresholds and history need no migration.

### Plants in hydroculture (SPEC-048)

The plants card judges a plant with the plants component's `domosenso_medium: hydroculture` (or
`medium: hydroculture` on a `plants:` list item) on light and temperature: no water or fertiliser
bar, no moisture line, and "Hydroculture · water by the gauge" in place of watered / water in.
Nothing to do; a home without such plants sees no change.

### The music strip's palette (SPEC-043)

With `music_visual`, the music sensor sub-view shows audio-sensor's music strip while the selected
sensor has one, and `input_boolean.<prefix>_music_strip_palette_sync` (off) pushes the music palette
to it. A home without a strip sees no change. Update audio-sensor with it: the rows read its
`binary_sensor.music_source_strip`.

## 0.19.0 (2026-11-07): an Air page per room (SPEC-042)

The `air` input may now be a list of rooms, each `{label, room?, score?, co2?, pm2_5?, voc?, nox?}`
with at least one reading. With more than one room, the Air page gets a page per room, titled with
its label and showing only that room's readings and charts. The ambient loop shows each room for
`input_number.<prefix>_air_page_s` (5–30 s, default 15; Air, Advanced on the settings page) and the
sideways swipes step through the rooms, as they do through the plant pages. The switches, the limits
and the colours stay one set for all rooms. With the shared home inputs, every room with air now gets
a page; before, only the first one did.

What a home does: nothing, while `air` stays one set of readings: it renders as before. To add a
room, turn `air` into a list:

```yaml
air:
  - {label: Dining, score: sensor.dining_air_quality_score, co2: sensor.dining_air_carbon_dioxide}
  - {label: Bedroom, co2: sensor.bedroom_co2}
```

Then `domosenso render ramka` and deploy. Two helpers appear: `input_number.<prefix>_air_page_s` and
`input_number.<prefix>_air_page`.

For every home: a lone reading on the air-card now takes both rows, as large as the score, and a lone
24-hour chart below it the full width (SPEC-042).

## 0.18.0 (2026-11-07): reading age for managed plant sources

Plants with the new opt-in measurement bindings show the age of the last
valid report and mark stale readings on tiles and lists. The visible age
prioritizes soil moisture. The reading label exposes the other values and
ages in its details. The moisture chart can include the previous Recorder
series before the plant's migration cutoff. Existing plants work without
changes. See the [plants upgrade notes](../plants/UPGRADE.md).

## 0.17.0 (2026-11-07): rooms from the home inputs, panels without a player or calendars, the screen after a restart

### Rooms from the shared home inputs

The Ramka declares `uses_home: optional`. When the home has shared inputs (`home_inputs:` in
`domosenso.yaml`), each of these inputs falls back to them if the Ramka's own file leaves it out:
- `lights`: each room's lights, labelled with the room's name or the light's own name;
- `climate`: each room with climate, labelled with the room's name;
- `outside` and `weather`;
- `air`: the first room with air (every room with air since 0.19.0);
- `covers`: each room's listed covers;
- `status` contacts and locks: each room's listed ones.

An input the Ramka's file gives wins, unchanged, so a home that keeps its lists sees nothing
change. Colours and the wall's layout stay the Ramka's.

What a home does: nothing now. To move:
1. Make sure `home.inputs.yaml` names the same entities.
2. Remove the Ramka's own `lights`, `climate`, `outside`, `air` and `weather` one at a time, running
   `domosenso render` after each.
3. Before deploying, `domosenso compare` a snapshot from before against one from after.

The labels then come from the room's name, so a light or widget whose label differed from its
room's name needs `{entity, name}` in the home inputs.

### Thresholds from climate-air (`thresholds: climate-air`, optional)

With `thresholds: climate-air` (and the climate-air component installed), the wall reads climate-air's
helpers, the same thresholds Pocket reads:
- the Air page's and the Climate page's air limits read `input_number.climate_air_<reading>_{fair,poor}`;
- with the home inputs, each room's comfort range reads
  `input_number.climate_air_<room>_{temp,humidity}_{low,high}`, matched by the room's temperature
  sensor. The widget editor changes those helpers, and the widget keeps no copy of the range.
- The settings page's air limits change climate-air's helpers.
- The Ramka's own `input_number.<prefix>_air_*` helpers stay for this release and follow climate-air's
  (automation `<prefix>_air_limits_follow_climate_air`), for automations that still read them. They
  go in the next release.

What a home does:
1. Before switching, run `domosenso thresholds <target>`. It reads the running home and lists each
   limit and comfort range as `equal` or `conflict`, the Ramka's value beside climate-air's. Set
   climate-air's helper to the value the household chose (Settings → Comfort ranges in Pocket, or
   the helper itself), and run it again until it ends `ok`. A render never resolves a conflict:
   seed-once does not overwrite a helper that exists.
2. Set `thresholds: climate-air`, then `render`.
3. `compare` a snapshot from before against one from after. The Ramka's air helpers keep their ids
   (they now follow climate-air's), so the snapshots compare without new `equivalence.yaml` entries.

`own` (the default) changes nothing.

### Panels without a player or calendars

`media_player` is optional. Omit it or use null/empty text to leave out music cards and player
commands; the shared media-state helpers stay, with media-playing false. Without a player,
`music_visual` is inactive; the `music_back` player-start trigger and music-watching automation
are omitted. The helper-only `music_default` policy remains.

`calendar` is optional and accepts an empty list, null or empty text. Without calendars there is
no agenda, calendar control or `show_calendar` script. Settings/preview explain the missing
binding. A player without calendars and calendars without a player both work. Existing
configured homes need no input changes and retain the same rendered output. Weather remains
required through the Ramka inputs or the shared home inputs.

### The kiosk user's person is marked

With `kiosk_user`, the package marks `person.<the kiosk user as a slug>` with `person_role: kiosk`
(`homeassistant: customize`), so Pocket's Safety leaves the wall tablet's account out of "Who is
home". Nothing to do; a kiosk user named with characters beyond letters, digits, spaces and hyphens
may not match its person, which is then simply not marked.

### Startup screen policy and safe unavailable controls

After Home Assistant starts, radar reconciliation reapplies the actual Android screen policy
even when the restored mode helper already says the frame is on or off. Android's saved screen
timeout can disagree with HA's last persisted helper after an interrupted shutdown. Presence
wakes the screen while preserving an active controls/calendar view; absence still waits the
configured delay before sleeping it. No new inputs or migration are required. Render and verify
a restart from a short Android screen timeout with presence detected, including an arrival
during the initial absence delay. That arrival now interrupts the startup wait and wakes the
screen immediately rather than leaving the OS asleep behind a restored ambient helper.
If Companion's local push connection is still reconnecting, startup retries delivery every
five seconds, for up to 24 attempts. It stops at the first successful send, does not send wake
commands while presence is absent, and reports an error if a present room exhausts the bound.
The wake script returns a receipt only after its notification sequence completes. Busy or
guard-skipped calls therefore cannot prematurely end startup retries. Existing callers can
continue ignoring the optional response.
`tools/check-ramka-startup.sh`, included in the full checks, exercises the rendered actions in
the pinned HA script engine with a late, permanently unavailable and returning test client.

Controls now show labelled inert buttons when a configured media player, calendar, cover or
light is absent, unknown or unavailable, instead of native missing-entity warnings. Associated
per-device actions hide until that dependency returns. Service tap buttons also reject missing
or unavailable explicit entity targets, including an incomplete group, and update when states
recover. A present scene with an unknown first-activation timestamp remains usable. Aggregate
light commands use the same target-aware tap button. No integration or device is added by this
fallback: missing bindings still need their actual integration before controls work.

## 0.16.0 (2026-11-05)

### Shortcuts on the controls

The new optional `actions` input puts one-tap buttons on the controls: a `button`, `input_button`,
`script` or `scene` each, under the awnings (or in a column of their own without `covers`). Each
asks Home Assistant's own confirmation before it acts, unless the item sets `confirm: false`; a
greyed twin shows while the entity is unavailable. Nothing to do: without `actions` the dashboard
renders as before (SPEC-034).

## 0.15.0 (2026-11-04)

### Optional shared timers

The new `timers` input defaults to empty. Selected helpers add standard HA timer tiles to Controls and
an unobtrusive cross-view countdown badge. Existing controls, settings and radar behavior remain.
`ramka.current_time` uses the closed `ha_clock` runtime source in a separate private
`domosenso/assistant-runtime/ramka.yaml` artifact. Older bridges ignore this directory; the legacy
Ramka read artifact retains its previous definitions and text. Upgrade the bridge to enable time
answers and timer commands.

### The music view comes back after a swipe up

A swipe up on the controls hid the now-playing card until the player next started from silence: a
pause, a restart of Home Assistant or a whole evening of music did not bring it back. The new
automation `<prefix>_music_default` turns `input_boolean.<prefix>_ambient_music` back on when
nobody is at the Ramka any more: the near zone left for `controls_hold_s`, the screen off, or a
restart of Home Assistant with nobody there. So
stepping back from the Ramka shows the music again whenever the player plays. Nothing to do:
render and deploy bring the automation.

### Live music loudness

With `music_visual`, a **Loudness (dB)** switch on the Live visualization sub-view
(`input_boolean.<prefix>_music_loudness`, off by default) shows the level in dB in the strip's
top right corner. This requires the audio-sensor 0.4.0 card with its `loudness` option. Older cards
ignore the option. Turn it on in the settings after the update.

## 0.14.0: choose the application restored on wake

Adds optional `tablet_wake_package` (SPEC-030). Existing homes need no changes: the default keeps
Companion and its foreground check. A home displaying Frame sets `tablet_wake_package:
com.domosenso.frame` in its Ramka inputs and updates/renders through the normal deployment flow.
The selected application must already be installed. Companion still handles the screen commands.
No pairing, mappings, helper preferences, brightness or radar delays are reset. Validate an actual
sleep/wake cycle on the tablet; short-cycle tests do not prove recovery from long Doze/process death.

## 0.13.0 (2026-11-02): an Exit button instead of the top corners

The two invisible targets in the top corners are gone: they sat over the floor plan's bar (its
layer chips and zoom) and nobody found them without being told. The way out is an **Exit**
button on the controls, in the radar toggle's row (the toggle is now 8 columns of 12, the
controls no taller): a tap opens `exit_left` (default `/lovelace/0`, the Overview with the
sidebar), a long press (600 ms) opens the Ramka dashboard with kiosk-mode off
(`dashboard_path?disable_km`). The pause corner (bottom right), the gestures and the reload
button are unchanged. `tap-button-card` gains `navigate` and `hold_navigate`.

### What a home does

Nothing in its inputs: `exit_left` and `dashboard_path` keep their meaning. `domosenso update
ramka --to 0.13.0`, deploy, press the reload button. Anyone who used the corners now opens the
controls (a tap anywhere) and taps Exit.

## 0.12.0 (2026-11-02): component-backed assistant answers


Adds the optional version 1 assistant definition and private source bindings (SPEC-029).
Existing entities, helper values, dashboard preferences and automation actions are preserved.
The component's metadata alone does not grant the Frame app access to its data.

### What a home does

Upgrade DomoSenso tooling to a revision supporting assistant metadata **before** updating this
component; old tooling cannot install its bindings template correctly. After this version is
released, run `domosenso update ramka --to 0.12.0` and review the normal staging/deployment plan.
Deploy the generated `domosenso/assistant/ramka.yaml` alongside the matching inventory.
With a compatible Frame bridge, reload metadata, choose the frame in **Assistant sources**,
review the proposed sources and save the selection. Existing supported answers do not require
another APK just to change labels or thresholds. New answer types require a compatible app.

No automatic exposure or control is added. Missing metadata, permissions, fresh observations or
assessment rules produce qualified/unavailable answers. Keep old tooling and component versions
together when reverting. See [shared setup and limitations](../../docs/ASSISTANT.md).

## 0.11.0 (2026-11-01): the plan view fills the screen

Includes 0.10.1. Needs the `floorplan` component 0.3.0 or newer (`fill`, and its bar's
`data-own-tap`); with an older one the plan keeps 8 rows and zoom returns to the controls.

- With `floorplan: true` the plan view is as tall as the screen below its top instead of 8 rows,
  and its zoom, fit and map buttons work without returning to the controls. The maps (plants:
  light, temperature, soil moisture; climate; light) come with floorplan 0.3.0.
- **After the update:** `domosenso update ramka --to 0.11.0` and `update floorplan --to 0.3.0`,
  deploy, press the Ramka's reload.

## 0.10.1 (2026-11-01): the screen follows the room after a restart

- **Fixed (#52):** wake and sleep fired only on changes of the radar's presence, and a restart hides
  the change (the state restores before the automations load). A frame restored `off` stayed dark
  with someone in the room; one restored lit stayed lit all night in an empty room. The new
  automation `<prefix>_reconcile_after_start` re-checks once Home Assistant has started and the
  radar reports `on` or `off`: presence `on` and mode `off` wakes it to ambient; presence `off` that
  holds for `off_delay_s` sleeps it, with the same conditions and actions as
  `<prefix>_presence_on` / `<prefix>_presence_off`.
- **Renders** `automation.<prefix>_reconcile_after_start` (additive); no input changes.
- **To do:** nothing; render and deploy. The deploy's own restart is the first one it handles.

## 0.10.0 (2026-11-01): the floor plan as a second view of the controls

Needs the `floorplan` component (0.2.0 or newer) for the plan; without `floorplan: true` the render
is what 0.9.0 rendered, apart from `corner-taps-card` leaving `data-own-tap` elements' taps alone.

### The floor plan as a second view of the controls (SPEC-028)

- **New, optional:** `floorplan: true` in the Ramka's inputs. On the controls, a sideways swipe
  switches to the floor plan (the `floorplan` component's card, read-only) and back; a tap on the
  plan, a swipe up or down, or the controls closing returns to the controls. Default `false`: the
  render is byte-for-byte what it was.
- **To use it:** add the `floorplan` component (`domosenso add floorplan@<version>`) and push the
  plan (`domosenso floorplan push`); the card's Lovelace resource comes with that component, the
  Ramka renders none. Without the dashboard the card shows its own no-plan message.
- **Renders** `input_boolean.<prefix>_controls_plan` (starts off), `script.<prefix>_controls_plan_toggle`
  and the automation `<prefix>_controls_plan_reset`; `script.<prefix>_show_controls` also turns the
  helper off. Press the Ramka's reload after the deploy.
- **Layers:** the plan offers the categories in the new input `floorplan_layers` (ids under the
  catalog's `categories/`; default `[climate, plants]`, SPEC-028 Amendment 5) as chips, one shown at
  a time, the first at the start; the tablet remembers the last one. A tap on a chip switches the
  layer (`corner-taps-card` leaves elements marked `data-own-tap` alone); a tap anywhere else on the
  plan still goes back to the controls. List more to offer more, e.g.
  `[plants, media, radio, security, climate, light, shading, other]`.

## 0.9.0 (2026-11-01): pause and the views of a page, the music source contract, live settings

Everything merged since 0.8.0, in one release. Each part below says what changed and, where a home
has something to do, what. All of them come with `domosenso update ramka` and a deploy (the cards
move to `www/domosenso/ramka/0.9.0/`); press the Ramka's reload afterwards.

### Pause and the views of a page (SPEC-026)

- **New:** the bottom-right corner of the rotation pauses it (a play button resumes), and sideways
  swipes step through the plant pages and the photos of the series. Nothing to do: the next render
  and deploy bring the helpers, scripts, the sensor and the automation `<prefix>_pause_end`.
  `input_boolean.<prefix>_paused` starts off.
- **Plant pages** are now turned by the ambient loop through `input_number.<prefix>_plants_page`
  (plants-card's new `page:` option) instead of the card's own timer; the page index the card kept
  in the browser (`localStorage`) is no longer read on the Ramka. Each pass still shows at most two
  pages of `plants_page_s` and the next pass continues.
- **The photos stage** now keeps its series in `sensor.<prefix>_photo_series` and picks through
  `script.<prefix>_photo_series_new`; a series left part-way (a swipe, a pause) is continued.
- **After a deploy** press the reload button (`input_button.<prefix>_reload`) so the tablet loads the
  new cards; without it the old corner-taps card has no pause corner and ignores sideways swipes.

### The music source contract (SPEC-025)

- **Live visualization (amendment 1).** A new switch, `input_boolean.<prefix>_music_live`, turns
  the music visual on; off, the Ramka draws the Classic wave. It is off by default (no `initial:`;
  the seed and "Reset to defaults" turn it off), so every home starts on Classic.
  `input_select.<prefix>_music_visual` holds `spectrum` and `level` only, the input's first:
  `classic` is no option any more. A restored `classic` state is not an option, so Home Assistant
  takes the first one, which is harmless while Live is off. The now-playing card reads the switch
  (`visual.live`), as the previews do.
- **The Music page is slim.** It has the page switch, the Live visualization switch and "Live
  visualization ›", the way to a new sub-view (`/<settings path>/music-live`, no tab, its back
  arrow returns to Music) that holds everything of the visual: the preview, the music sensor (its
  select, its abilities and "Sensor settings ›"), the Visualization (the mode and the spectrum's
  flavour, with Live on), the colour range and "Advanced: response profile", one card with the
  profile select and the selected profile's rows (Advanced, with an active visual). The music
  sensor's sub-view now returns to Live visualization. The palette and the line width have no row
  any more (their helpers and bindings stay); the level has no flavour row.
- **Flavours.** `input_select.<prefix>_music_spectrum_flavour` offers `dune`, `halo` and `bars`,
  `_level_flavour` `centre`, each with the home's own `music_visual_options` flavour first when it
  is another one. A flavour picked on the settings page that is no option now falls to the first
  option (the home's default) at the next restart.
- **Reset**: `script.<prefix>_settings_reset` takes `page: music_live`, the visual's settings (the
  visual, the flavours, palette, line width, the profiles, the EQ and the colour range); Music's
  own Reset sets the page switch and the Live switch.
- **The music sensor's settings move to a sub-view, "Music sensor settings"**
  (`/<settings path>/music-sensor`, a Home Assistant sub-view: no tab, its back arrow returns to
  Live visualization), reached by "Sensor settings ›" in Live visualization's Music sensor widget
  while the selected sensor has an update rate or a calibration. It holds the Calibration section
  (from the Music page) and the sensor update rate (from Music, Advanced), each shown with the
  board's ability, the mic gain while it reads, the Live visualization preview and a Reset of the
  update rate. The Music page's Advanced "Music sensor" card is gone; the music source select is
  in Live visualization's Music sensor widget.
- **Reset**: `script.<prefix>_settings_reset` takes `page: music_sensor` (with `music_visual`), which
  sets only `input_select.audio_sensor_music_spectrum_rate` to `normal`, while it exists. Music's
  own Reset no longer touches the rate; the global Reset still does.
- **`settings_paths`** (the preview dashboard's input) now also gives the settings dashboard's own
  links: the way to the sub-view and its back arrow, `/ramka-settings/` by default.
- The settings dashboard validates `settings_paths` only with `music_visual`; the preview dashboard
  validates it whenever it is rendered.
- The visual's mode row is an info row: its (i) says what Spectrum and Level draw and what data
  each needs.
- Translations: new keys `ui.settings.music_sensor_settings`, `ui.settings.music_sensor_page`,
  `ui.settings.music_sensor_reset`, `ui.settings.music_sensor_none`,
  `ui.settings.music_sensor_rate_{normal,eco,fast}`, `ui.settings.header.music_sensor`,
  `ui.settings.music_sensor_abilities`, `ui.settings.music_sensor_no_data`,
  `ui.settings.music_ability_{spectrum,level,rate,calibration}`,
  `ui.settings.music_notice_{no_sensor,no_spectrum,no_level,offline}`,
  `ui.settings.music_visual_{spectrum,level}`, `ui.settings.music_visual_mode`,
  `ui.settings.music_live`, `ui.settings.music_live_link`, `ui.settings.music_live_page`,
  `ui.settings.music_live_off`, `ui.settings.header.music_live` and
  `ui.settings.music_profile_widget` (en, de, pl); `ui.settings.music_profile_settings` is gone.

#### What a home does

- A home whose settings dashboard is not at `ramka-settings` sets `settings_paths` to it (per
  language), then renders.
- A home that showed spectrum or level turns Live visualization on once (Music page), and picks
  the visual again on its sub-view if the select fell to the first option.

### A measured Behind speakers curve, the preview dashboard by default

SPEC-024.

- **Behind speakers and Half match are no longer flat.** The catalog's EQ presets `behind_speakers`
  (sub −5, bass −10, low mids −3, mids 0, presence +3, air +2 dB) and `half_match` (−2, −5, −1, 0,
  +2, +1) are one measurement: a sensor on an amplifier between the speakers against the listening
  position, and half of it. A starting point; `fitted` stays flat until set. The Behind speakers
  profile starts from that curve (or from `fitted` once it is not flat); the preset's name no longer
  says "flat until set", and its tooltip names the curve.
- **`music_eq_presets` replaces a curve as a whole**: a key left out is 0, as the input always said;
  with the catalog's curves no longer flat, a home's `{behind_speakers: {bass: -6}}` is that one cut
  and nothing else.
- **`preview_dashboard` defaults to true**: a home without the input now gets
  `dashboards/ramka-preview.<lang>.yaml` rendered, and the settings pages' headers link to it.
- Translations: `ui.settings.music_template_behind_speakers_why`, `ui.settings.music_eq_behind_speakers`,
  `ui.settings.music_eq_behind_speakers_why` and `ui.settings.music_eq_half_match_why` change (en,
  de, pl); no new keys.

#### What a home does

- A home that relied on the flat default and wants it keeps it with
  `music_eq_presets: {behind_speakers: {sub: 0, bass: 0, low_mid: 0, mid: 0, presence: 0, air: 0}}`
  (or `{behind_speakers: {}}`), then a render. The new curve reaches the Behind speakers profile's
  own helpers only through the seed of a fresh helper or the Music page's Reset; a home whose
  helpers were seeded flat picks the preset in that profile's EQ preset select or resets the Music
  page to get it.
- **The EQ preset select rests on `—`** (no preset): a choice loads into the selected profile and
  the select returns to `—`, so a profile's card never shows another profile's preset and the same
  preset can be chosen again. The "Apply the selected preset" button is gone, and with it
  `ui.settings.music_eq_load` and `ui.settings.music_eq_load_action`. A script that read the select's
  state as the profile's preset reads `—` now; one that calls `script.<prefix>_music_load_eq` passes
  `preset`.
- The preview: add its `lovelace:` entry with `require_admin: true` (README, "Preview dashboard")
  and deploy (a restart for the entry; the preview's resource `cards/screen-frame-card.js`). Until
  the entry is there, `domosenso status` prints `missing-dashboard-entry dashboards/ramka-preview.<lang>.yaml`
  for each language. A home that does not want it sets `preview_dashboard: false` and renders.
  `domosenso update` removes the preview files it no longer renders; a plain `render` only reports
  them (`stale dashboards/ramka-preview.<lang>.yaml`) and leaves them, unlocked. Delete them by hand
  then: a home that lists `dashboards/*.yaml` under `local:` would otherwise deploy them as its own.

### Colour dots in the colour choices, readings without a unit, the albums' column

SPEC-024.

- **Colour dots**: every colour choice shows the colour: the value and each choice of the list have
  the colour's dot in front, the climate picker's swatch, the names in the page's language. The
  settings page's four colour selects (`input_select.<prefix>_air_color_{good,fair,poor}`,
  `input_select.<prefix>_climate_color_neutral`) become the new row
  `custom:ramka-colour-select-row` (`cards/colour-select-row.js`, a new Lovelace resource; entity,
  name, `lang`), which selects with `input_select.select_option`; the Custom widget's dialog has the
  same list (new module `cards/lib/colour-list.js`), Neutral with the neutral colour's dot. The list
  is an overlay (a tap, or an arrow, Enter or Space on the keyboard); Escape closes only the list.
- **Readings without a unit**: the climate picker (Home Assistant's entity picker and the plain
  dropdown) offers a sensor with a unit, a state class (`measurement`, `total`,
  `total_increasing`) or a number for its state, so a score without a unit (an indoor air quality
  score) can be a Custom widget's reading; Temperature and Air quality keep their device classes.
  The widgets' own sensor is never offered. On the Ramka an Air quality or Custom widget's reading
  without a unit shows none (it showed °C or %); a Temperature widget keeps °C and %.
- **Photos page**: the albums are their own section, in the right column next to Basic; the
  render-time inputs and Reset below.
- No new texts (the colours' names are the `card.colours.*` of the release before).

#### What a home does

- Render and deploy: the deploy adds the resource `cards/colour-select-row.js` (`deploy --plan`
  prints `resource create`). Nothing else changes in a home's state.

### Named colours for Air and Climate, fair / poor, page titles

SPEC-024.

- **One colour list**: the Ramka's named colours (`cards/lib/colours.js`: green, teal, blue, light
  blue, purple, pink, magenta, amber, orange, red, grey), each a series colour of the Ramka's theme,
  so it follows the theme mode. Every colour setting below picks from it and stores the colour's id.
- **Air page colours** (with `air`): `input_select.<prefix>_air_color_good` (the neutral one),
  `_air_color_fair` and `_air_color_poor`, in the Air page's Advanced card after the limits,
  defaults green, amber, red; group `air` (reset with the Air page, seeded while the air numbers are
  untouched; a fresh select starts at its default). The air-card colours its levels from them; its
  theme variables `--air-good`, `--air-raised`, `--air-high` are no longer read. Red is now the
  theme's red (`--graph-color-3`, `#ff7a5c` dark) rather than the air-card's own `#ff6b5c`.
- **Fair and poor**: the Air page's limits read "CO₂ fair from / poor from" (PM2.5, VOC and NOx the
  same; the score keeps "fair below / poor below"), the air-card's own level words are good, fair,
  poor, and PM2.5's and the indexes' labels on the Ramka "fair" and "poor". The helper ids stay
  `input_number.<prefix>_air_<reading>_raised` / `_high`.
- **Climate**: an Air quality widget's colours, with threshold-based colours on, are the Air page's
  three, so both views agree. New `input_select.<prefix>_climate_color_neutral` ("Neutral colour",
  Climate, Advanced, next to "Threshold-based colours", default green, group `climate`): a
  Temperature widget within its range and a Custom widget without a colour of its own (it was the
  theme's text colour). Below (blue) and above (red) are unchanged.
- **Custom widget colour**: the dialog's radio buttons become a dropdown of the named colours
  (names in the page's language) plus Neutral; the widget stores the id (`color: teal`). A colour
  stored as a theme slot number by the build before reads as its colour (4 teal, 5 purple, 6 pink,
  9 green, 11 magenta, 10 grey), in the cards and in `script.<prefix>_climate_rooms_set`, and the
  next save stores the id: no choice is lost.
- **Page titles**: every settings page's header starts with the page's title (the tab's name,
  as its tooltip shows it), then the description and the preview link.
- **Translations**: new `card.colours.*`, `ui.settings.air_color_{good,fair,poor}`,
  `ui.settings.climate_color_neutral`; `card.air.level.{raised,high}` become `.fair`, `.poor`,
  `card.climate_rooms.{raised,high_from}` become `.fair_from`, `.poor_from`,
  `ui.air.{pm,index}_{raised,high}` become `_fair`, `_poor`; `card.climate_rooms.colour` is gone
  (en, de, pl).

#### What a home does

- Render and deploy (new module `cards/lib/colours.js`, no new resource). The four selects start at
  their defaults. A theme or dashboard that set `--air-good`, `--air-raised` or `--air-high` picks
  the colours on the Air page instead.

### Settings page headers, the Controls page, every screen in the preview

SPEC-024.

- **Headers**: every settings page but About starts with a short text: what its view shows, what
  it is for and when it is on the screen (General: the Ramka as a whole). With `preview_dashboard`
  it links to the preview's tab of the same path; the new input `preview_paths` (the preview
  dashboard's URL path per language, default `ramka-preview`) names it.
- **Controls page** (`/<settings path>/controls`, between Calendar and Music): "Controls on
  approach" (Basic), near distance, near time and how long the controls stay up (Advanced) move
  here from General, the same helpers with the same values. The settings reset's `page` field takes
  `controls`, which resets these four; `page: general` no longer does. The global reset and the
  seed are unchanged.
- **Preview**: always one tab per screen, climate, air, plants, photos, status, calendar,
  **controls** (new) and music. A screen the render left out says which input adds it, without a
  frame; a screen whose page switch is off has a banner over its frame. The frame lays sections in
  the sections view's three columns, applies the cards' own visibility, and keeps a card's own
  height: the calendar tab drew a 56 px strip, its one grid row, instead of the agenda.
- **Translations**: new keys `ui.settings.pages.controls`, `ui.settings.header.*`,
  `ui.settings.preview_link`, `ui.settings.preview_link_general`, `ui.settings.inputs.radar`,
  `ui.settings.inputs.lights`, `ui.preview.switched_off`, `ui.preview.not_set_up` (en, de, pl).

#### What a home does

- Render and deploy (`screen-frame-card.js` changes at its path, no new resource; reload the
  preview without the browser's cache to get it). A script or
  automation that calls `script.<prefix>_settings_reset` with `page: general` to reset the near
  settings now passes `page: controls` for them. With the preview on another path than
  `ramka-preview`, set `preview_paths`.

### Climate widgets

SPEC-024.

The Climate page's rows (with `climate`) become **widgets** of a type, each with its own settings.

- **Types**: Temperature (a temperature and a humidity sensor), Air quality (CO₂ and PM2.5), Custom
  (any two sensors with a unit) and Empty (an empty tile), chosen in each row's dropdown; the pickers
  offer the type's device classes. Every row is editable: a row without a widget is Empty, and takes
  a type. `sensor.<prefix>_climate_rooms` stores `type` per entry and the type's own values
  (`temp_low`, `temp_high`, `hum_low`, `hum_high`; `color`), an empty one as
  `{type: empty, spacer: true}`. **Existing lists keep every room**: an entry without a type reads
  as Temperature when its main sensor's `device_class` is `temperature`, else Custom (cards and
  `script.<prefix>_climate_rooms_set`), and is stored with its type at the next save. A widget of a
  type whose sensor is not picked yet keeps its row (an empty tile on the Ramka until it has one);
  the sensor's state counts widgets with a reading.
- **Settings dialog** per widget: Temperature, comfort ranges (default 20 to 24 °C, 40 to 60 %);
  Air quality, the Air page's own limits (`input_number.<prefix>_air_{co2,pm2_5}_{raised,high}`, the
  same helpers); Custom, a colour.
- **Threshold-based colours**: `input_boolean.<prefix>_climate_thresholds` (default off; Climate,
  Advanced; group `climate`, reset with the page and seeded with the widgets). Off, the tiles look as
  before, in the series colours; on, the values are blue / neutral / red by their comfort ranges,
  neutral / amber / red by the Air page's limits, a Custom widget's neutral or its colour.
- **Series colours change**: the widgets, the picker's dots and the 7-day chart lines leave out the
  theme's blue, amber, red, orange and light blue (slots 1, 2, 3, 7, 8), so they are never read as a
  threshold: the n-th widget takes slot 4, 5, 6, 9, 11, 10 in turn. Every room's colour changes
  once; with more than six widgets the colours repeat.
- **Number of widgets**: the slider `input_number.<prefix>_climate_slots`, renamed "Number of
  widgets", moves from Climate, Basic to Climate, Advanced; its value and its seed stay.
- **Translations after a deploy**: `climate-rooms-card` and `rooms-card` load their translations and
  the new `cards/lib/climate-widgets.js` with their own `?v=`, so a browser's 31-day cache of
  `/local/` no longer serves an old translation after a deploy in the same version (the picker showed
  the raw key `card.climate_rooms.spacer`).
- Render and deploy; the deploy updates the card resources. The rooms-card gets `thresholds` and,
  for a home with the Air page's CO₂ or PM2.5, `air_limits`; the settings card `air_limits`. Nothing
  else to do.

### Preview dashboard

SPEC-024.

**Preview dashboard** (optional): with `preview_dashboard: true` the render also writes
`dashboards/ramka-preview.<lang>.yaml`, one view per screen the home has (climate, air, plants,
photos, status, calendar, music), each screen with the Ramka dashboard's own cards in a frame of
`screen`'s size and a link to that screen's settings page (README, "Preview dashboard"). The
Ramka dashboard renders as before, byte for byte: its screens are now blocks the preview calls.

- **New card resource**: `cards/screen-frame-card.js` (`custom:screen-frame-card`); the deploy
  creates its Lovelace resource. `photo-frame-card` takes `contained: true` (the preview's).
- **New inputs**: `preview_dashboard` (default false; true since the newest entry) and `settings_paths` (the settings
  dashboard's URL path per language, default `ramka-settings`).
- **Renderer**: a template whose output is only whitespace writes no file; that is how the preview
  stays out of a home without the input.

#### What a home does

- (Superseded: the input now defaults to true, see the newest entry.) Nothing, without the input.
  To use it: set `preview_dashboard: true` (and `settings_paths` when
  the settings dashboard is not at `/ramka-settings`), render, add the `lovelace:` entry with
  `require_admin: true` (README) and deploy (a restart for the entry, and a new resource).
  Setting the input back to false leaves the rendered files in place: remove them and the entry.

### Climate places, order and spacers

The Climate page (with `climate`) gets a number of places, a reorderable picker and spacers.

- **Number of places**: `input_number.<prefix>_climate_slots` (1 to 20, default 10) on the settings
  page's Climate, Basic, in the new settings group `climate_slots`. The seed gives it 10 at the next
  start while it is untouched (also after the seeded flag is on); the Climate page's Reset and the
  global reset restore it. A number set to 1 on purpose reads as untouched and is set to 10 again at
  the next start (one number, as the seed rule goes).
- **Order**: rows are dragged by a handle (mouse and touch) or moved with up and down buttons; no
  values to enter again.
- **Spacers**: a row without a main reading now keeps its place, an empty tile on the Ramka, instead
  of the rooms below moving up. `sensor.<prefix>_climate_rooms` stores it as `{spacer: true}`; its
  state counts rooms only. A home whose list has no gaps sees no change. `script.<prefix>_climate_rooms_set`
  turns a row without a sensor as its main reading into a spacer (it used to drop it), drops spacers at
  the end and keeps up to twenty places (it used to keep ten). An automation that calls the script
  with gaps on purpose gets them as empty tiles now.
- **Colours**: the n-th room (spacers skipped) has series colour n in its tile, the picker's dot and
  both 7-day charts; the charts set it per line, so a room without a second reading no longer shifts
  the humidity lines' colours.
- **Fewer places than rooms**: the rooms beyond are kept in the list but not shown on the Ramka; the
  picker counts them and offers to remove them.
- The rooms-card and both line-style-cards on the Climate view read `slots`
  (`input_number.<prefix>_climate_slots`); render and deploy, and the deploy updates the card
  resources. Nothing else to do.

### Music looks

SPEC-024.

**Response profiles** (with `music_visual`): a profile select (`custom`, `behind_speakers`, `lively`,
`calm`, `analyser`), each profile editable with its own values, and EQ presets (README, "Response
profile"). A profile sets rise, fall, hold, tilt and the EQ; it does not change the colour range, so
the four neutral and hot dB values stay the user's whichever profile is on. The visual cards bind
`sensor.<prefix>_music_look` (attributes rise, fall, hold, tilt, eq, read from the selected
profile's own helpers). There is no blind audition.

- **Per-profile values.** Custom keeps its helpers and ids (`input_number.<prefix>_music_{rise_ms,fall_s,hold_s}`,
  `input_number.<prefix>_music_eq_<range>`, `input_boolean.<prefix>_music_tilt`), so its tuning stays.
  New: ten helpers per template, `input_number.<prefix>_music_<id>_{rise_ms,fall_s,hold_s,eq_sub,eq_bass,eq_low_mid,eq_mid,eq_presence,eq_air}`
  and `input_boolean.<prefix>_music_<id>_tilt`, in the new settings group `music_profiles`; the seed
  gives them the catalog's values at the next start (also after the seeded flag is on), and the Music
  page's Reset and the global reset restore them.
- **EQ presets** load into the selected profile's EQ (`script.<prefix>_music_load_eq`, field `preset`),
  no longer always into Custom's.
- **Copy to custom is gone**: `script.<prefix>_music_copy_to_custom` and its button. A template is now
  tuned in place; a home that called the script from its own automations removes the call.
- **Settings, Music**: Basic (with the profile select), Advanced right after it (the whole section
  with the switch: music source, flavours, line width, redraw rate, sensor update rate; no longer an
  explanation of `eco` / `normal` / `fast`), Preview, Profile settings (one card per profile, shown
  while it is selected), Colour range, Calibration. The description card, "Values in use" and the
  preset list are gone: the profile and EQ preset selects carry an (i) tooltip instead.
- **New card resource**: `cards/info-select-row.js` (`custom:ramka-info-select-row`), an entities-card
  row; the deploy creates its Lovelace resource. Its description is a floating tooltip next to the
  (i) (hover shows it, a tap pins it, a tap elsewhere, Escape or a scroll closes it); no layout moves.
- **Settings polish**: on Music, Profile settings and the Colour range show only while "Show advanced
  settings" is on; the music source and the sensor update rate share one "Music sensor" card in
  Advanced; the redraw rate (`input_number.<prefix>_music_fps`) has no row any more (the helper, its
  default 30 and the cards' binding stay; a home that changed it keeps its value). Each EQ preset's
  tooltip explains it and names its curve from the preset table, the home's `music_eq_presets`
  included. On Photos, the time per photo moved from Advanced to Basic. Nothing to do.

The looks need the audio-sensor release that carries the `look` option and `dynamics.eq`; an older
audio-sensor card ignores both and draws without them, so update the two components together.

#### What a home does

- With the release that carries it: `domosenso update ramka` and a deploy (a restart: new helpers,
  a template sensor and a new Lovelace resource). The seed gives Custom a flat EQ and a 1.5 s hold
  and selects `custom`, and gives each template its starting values, so the visual looks as before.
- Optional: the home's measured curves in `music_eq_presets` (`behind_speakers`, `half_match`, `fitted`),
  then a render. A home that set `music_eq_presets.mlp_match` while the feature was unreleased renames
  that key to `behind_speakers` (an unknown key fails the render). `behind_speakers`' own EQ starts
  from that curve; a home that changes the curve later and wants it in the profile loads the preset
  into it, or resets the Music page.

## 0.8.0 (2026-10-31): a list of every plant, a leaf instead of the initial, the About page

SPEC-022 amendment 2, SPEC-023.

**The list page.** With more than four plants, list pages follow the tile pages: one row per plant
with its photo, name, room and action (or the watered / water-in line), the sun, fertiliser
and water bars and the moisture line, at most seven rows a page, shared evenly. The plants stage of
the ambient loop counts them: with five or six plants it now lasts 20 s (the tiles, then the list)
instead of 10 s. `list: false` on the card drops them; `list_rows` sets the rows per page.

**A plant without a photo** shows a leaf in its state's colour instead of its initial.

**Settings, About** (SPEC-023): a last page with DomoSenso's header and links, the components the
home runs (`sensor.domosenso_components`, which the `domosenso` command now writes into
`packages/domosenso.yaml`, adding `released` to each entry of `domosenso.lock`), the integrations
they use and the devices behind them, each linked to its page (README, "About page").

New in the package: `shell_command.<prefix>_discover` (in every home, also without photos),
`script.<prefix>_about_refresh`, `sensor.<prefix>_discovery` (excluded from the recorder) and
`automation.<prefix>_about_discover`; new shell files `domosenso_discover.py` and
`domosenso_catalog.json` in `/config/shell/`.

### What a home does

- `domosenso update ramka` with a current `domosenso` command, and a deploy (the cards move to
  `www/domosenso/ramka/0.8.0/`; a restart: new template entities); press the Ramka's reload. No
  inputs change. A snapshot `compare` then shows the new entities `sensor.domosenso_components` and
  `sensor.<prefix>_discovery`.
- Optional: a home whose templates build entity ids at runtime, or with a Bluetooth sensor behind an
  ESPHome proxy, writes `domosenso_discovery.yaml` (README, "About page") and adds it to `local:`.

## 0.7.0 (2026-10-30): the plants page for 1 to 50 plants

SPEC-022, with plants 0.3.0.

**The plants page** shows up to `input_number.<prefix>_plants_per_page` plants (default 6) on a page,
the tiles growing to fill it; above that, pages of that many turn every
`input_number.<prefix>_plants_page_s` seconds (default 10), the plants that need something first,
with a strip of one dot per plant grouped by room and a count. A tile has the plant's photo (or its
initial), name, room, the 7-day moisture line, the action, and "watered N days ago" or "water in ~N
days" when plants 0.3.0 provides them. Three states, never red: good green, neutral grey (no
reading, or water due within 3 days), needs something amber. Up to four tiles keep the three gauges.
The plants stage of the ambient loop lasts two pages at most (one with the defaults and up to six
plants: 10 s instead of 20 s); the card continues on the next pass where it stopped.

**`plants: discover`** (new form of the input): the card finds every plant the plants component
marks (`domosenso_plant`) and reads its room, limits, photo and names from it, so the Ramka's inputs
no longer list the plants. A list keeps working as before; its `label` may be given per language.

**Two settings** on the Plants settings page: plants per page (Basic) and time per page (Advanced),
seeded at the next start and in the page's Reset.

### What a home does

`domosenso update ramka` and a deploy (the cards move to `www/domosenso/ramka/0.7.0/`). To drop the
plant list from the Ramka's inputs: update plants to 0.3.0 and deploy it first (or in the same
deploy), then set `plants: discover`; before plants 0.3.0 runs the page says "no plants".

## 0.6.0 (2026-10-30): the sensor update rate, the music view sets "watching", ten Climate rooms

The music parts go with audio-sensor 0.2.0 (#99, #110); without audio-sensor they change nothing
but a label.

**Music page, Advanced.** A "Sensor update rate" row sets audio-sensor's choice
`input_select.audio_sensor_music_spectrum_rate`; it shows only while audio-sensor provides it. The
Music page's reset and the global reset set it to `normal` when it is there. The redraw rate's
label is now "Redraw rate" (it was "Refresh rate"): it is how often the browser draws, not how new
the data is.

**The automation `<prefix>_music_watching`** turns `input_boolean.audio_sensor_music_watching` on
while any Ramka's music view shows (`binary_sensor.<prefix>_music_view`, which gains the attribute
`component: ramka`) and off when none does; audio-sensor puts the board on `fast` only then.

**Ten Climate rooms** (SPEC-021 amendment 3). Climate → Advanced takes up to ten rooms instead of
five; the default and the reset are the first ten of `climate`. A home whose rooms were set on the
page keeps them; one with more than five `climate` rooms adds the others on the page, or presses the
Climate page's reset to take the first ten.

### What a home does

`domosenso update ramka` and a deploy (the cards move to `www/domosenso/ramka/0.6.0/`). With
audio-sensor, update it to 0.2.0 in the same deploy.

## 0.5.0 (2026-10-30): Photos, Air, Climate, Calendar and General settings

Settings pages for more of the Ramka (SPEC-021 amendments 1 and 2); they need 0.4.0's "Ramka
settings" dashboard entry, nothing else.

**Photos, Air, Calendar and General pages** (SPEC-021 amendment 1). Photos: photos per series, time
per photo and the albums (`input_number.<prefix>_photo_count`, `_photo_s`, `sensor.<prefix>_photo_albums`
with the new card `photo-albums-card`, a new Lovelace resource the deploy creates). Air: a switch and two limits per configured reading (`input_boolean.<prefix>_air_<reading>`,
`input_number.<prefix>_air_<reading>_<level>`), read live by `air-card`'s new `show:` and
`{entity, default}` limits. Their defaults are 0.3.0's five photos of 10 s from all folders and the
air page's former limits, set by the seed at the next start; nothing to do. General links to the
Ramka view (new optional input `dashboard_paths` for a dashboard per language) and says how the
language is chosen; Calendar links to adding a calendar by URL.

**Albums, all kept** (amendment 2). "All albums" on Photos → Advanced no longer clears the ticked
albums: it greys them out until it is unticked. `sensor.<prefix>_photo_albums` gains the attribute
`all`, `script.<prefix>_photo_albums_set` the field `all_albums`; a sensor from 0.4.0 without it reads as
before (none chosen is all).

**Climate rooms** (amendment 2). Climate → Advanced picks up to five rooms, each a name, a main
reading and a second one with Home Assistant's searchable entity picker (sensors with a unit; new card
`climate-rooms-card`, a new Lovelace resource the deploy creates). The room tiles and both 7-day
charts follow them, outside stays last. They live in `sensor.<prefix>_climate_rooms` (set by
`script.<prefix>_climate_rooms_set`); the seed fills it once with the first five of `climate`,
temperature and humidity, so the page looks as before. A home with more than five `climate` rooms
shows its first five after the update: pick the others on the page, or keep `climate` to five.

### What a home does

`domosenso update ramka` and a deploy: the cards move to `www/domosenso/ramka/0.5.0/` with their
resource URLs, the restart creates the new helpers and the seed sets them. Check after the restart
that `sensor.<prefix>_climate_rooms` lists the rooms.

## 0.4.0 (2026-10-29): the now-playing view can draw the room's music; live settings

0.4.0 includes 0.3.1 (the clock card's forecast comes back after a restart); a home on 0.3.0 gets
both with one update.

New optional inputs `music_visual` (`spectrum` or `level`), `music_visual_options` and
`settings_defaults`. With `music_visual`, the now-playing card's wave strip shows audio-sensor's
spectrum or level of the board marked `music: true`; a new helper `input_select.<prefix>_music_visual`
(`spectrum`, `level`, `classic`, the input's choice first, no `initial:`) picks it.

**Live settings.** Every behaviour setting is a helper the tablet reads live, now including the
music visual's look and a switch per view (`input_boolean.<prefix>_page_<view>`). A new admin
dashboard, "Ramka settings" (`dashboards/ramka-settings.<lang>.yaml`), has one page per view plus
General, each in Basic and Advanced parts; add its `lovelace:` entry from the README ("Settings
page"). The visual is chosen on the settings dashboard's Music page.
**Theme.** `input_select.<prefix>_theme_mode` sets the server's default theme (`ramka-dark` or
`ramka-light`) for every browser on "Backend-selected", not only the tablet.
**Starting values.** On the first start of 0.4.0 the automation `<prefix>_settings_seed` turns the
page switches on, sets the helpers that are new to their defaults (new optional input
`settings_defaults`) and turns `input_boolean.<prefix>_settings_seeded` on. **A home that already
runs the Ramka keeps its tuned values:** the presence and display helpers are set only when all
seven numbers still sit at their minimum, as on a first install. To start over later, press
"Reset to defaults" on a page or on General.

`music_visual_options` keeps its keys, gains `fps` and now gives the visual's starting values (what
the seed and the reset write into its helpers) instead of literal card options; the render checks
them (README, "Music visual"). The templates' fallbacks now equal the defaults (they were 120 s off
delay, 3 s near hold, 50 cm, brightness 20 to 255, a 15 s controls hold in two places).

### What a home does

One step is required: add the "Ramka settings" dashboard's `lovelace:` entry to the home's
`configuration.yaml` (README, "Settings page"); until then `domosenso status` prints
`missing-dashboard-entry dashboards/ramka-settings.<lang>.yaml`. The tablet itself works without
it, and the seed gives every new helper its value at the first start. Render with a `domosenso`
command from this catalog release or later: an older one puts the settings dashboard under
`packages/`, where Home Assistant refuses it. To use the visual, install `audio-sensor` with one
sensor marked `music: true`, set `music_visual: spectrum` or `level`, render both and deploy.
Updating moves the cards to `www/domosenso/ramka/0.4.0/` and the twelve resource URLs with them
(`domosenso update ramka` and a deploy do both); the deploy's restart creates the new helpers and
runs the seed. Check after the restart that `input_boolean.<prefix>_settings_seeded` is on and
every `input_boolean.<prefix>_page_<view>` is on. A dashboard or theme of the home's own that relied
on the Ramka's view theme `ramka` keeps it: the theme stays in `themes/ramka.yaml`.

## 0.3.1 (2026-10-29): the forecast comes back after a restart

An open page reconnects after a Home Assistant restart before the weather integration is back, so
the clock card's forecast subscription was refused or answered with no days, and the forecast
stayed empty until the page was reloaded. The card now subscribes again on every reconnect and as
soon as the weather entity is back, and retries after 10 s, 30 s, 60 s and then every 5 minutes
until days arrive. Card code only.

### What a home does

Nothing is required. Updating moves the cards to `www/domosenso/ramka/0.3.1/` and the twelve
resource URLs with them (`domosenso update ramka` and a deploy do both). A home that added an
automation reloading the tablet's page after every start for this can remove it.

## 0.3.0 (2026-10-27): the status page is optional

New optional input `status_page` (default `true`). With `status_page: false` the status page is
left out like any other missing page: its section is not rendered, and the ambient rotation and
the swipes step over it. `input_select.<prefix>_ambient` keeps all five options. Rendering fails
with `status_page: false leaves no ambient page` when no other page is there.

### What a home does

Nothing is required: without `status_page` the package and the dashboards render as in 0.2.2.
Updating moves the cards to `www/domosenso/ramka/0.3.0/` and the twelve resource URLs with them
(`domosenso update ramka` and a deploy do both). A home that wants no status page sets
`status_page: false` in its inputs and renders again.

## 0.2.2 (2026-10-26): the pages fit under Home Assistant's header

The cards take their height from the screen (`calc(100dvh - …)`), which assumed the tablet's kiosk
view with no header. Opened in a browser, the Home Assistant header (56 px) stays, so every page
ran 56 px past the bottom of the window. The heights now subtract the header when it is shown:
`var(--kiosk-header-height, var(--header-height, 0px))`, which kiosk-mode sets to 0px where it hides
the header.

### What a home does

Nothing is required. On a tablet in kiosk mode the dashboards render as in 0.2.1. Updating moves
the cards to `www/domosenso/ramka/0.2.2/` and the twelve resource URLs with them (`domosenso update
ramka` and a deploy do both).

## 0.2.1 (2026-10-26): the cards fit a browser window

The rooms, air, plants and status cards sized their type by the card's height alone. In a window
squarer than the tablet (a desktop browser beside the Home Assistant sidebar) the cards grow tall
while the tiles stay narrow, so temperatures ran into each other and names were cut short. Their
sizes are now capped by the card's width, at the card's own proportions on the 1100 × 720 tablet.

### What a home does

Nothing is required. On the tested tablet (1100 × 720) the four cards render pixel for pixel as in
0.2.0; on a squarer screen (1024 × 800, or a browser window) their type is smaller and fits.
Updating moves the cards to `www/domosenso/ramka/0.2.1/` and the twelve resource URLs with them
(`domosenso update ramka` and a deploy do both).

## 0.2.0 (2026-10-22): optional pages, the tablet's screen size, a recommended tablet

- `climate`, `air`, `plants` and `photo_dir` are optional. A page whose input is absent is left out:
  its sections are not rendered and the rotation steps over it (the swipes too); without `photo_dir`
  the photo helper, image, shell commands and the `<prefix>_photo_index` automation are left out as
  well. `input_select.<prefix>_ambient` keeps all five options.
- New optional input `screen: {width, height}`, the tablet's CSS viewport as `domosenso probe`
  reports it. Absent means 1100 × 720. Rendering fails with `no tested layout for <w>x<h>` when no
  tested layout fits; the one there is fits 1024–1280 × 720–800 CSS px.
- `android-tablet` recommends `tcl-9469x`, the tablet the Ramka is tested on.

### What a home does

Nothing is required: with all three pages given and no `screen`, the package and the dashboards
render byte for byte as in 0.1.2. Updating moves the cards to `www/domosenso/ramka/0.2.0/` and the
twelve resource URLs with them (`domosenso update ramka` and a deploy do both). A home that wants to
drop a page removes its input and renders again.

## 0.1.2 (2026-10-22): metadata only

The manifest states the homes it is tested in (`tested.homes: 1`), so `domosenso recommend` no longer
says "unknown". Cards, templates and translations are unchanged.

### What a home does

Nothing is required: a home on 0.1.1 can stay there. Updating moves the cards to
`www/domosenso/ramka/0.1.2/` and their twelve resource URLs with them (`domosenso update ramka` and a
deploy do both).

## 0.1.1 (2026-10-21): "Tomorrow" capitalised in en and de

The agenda's label for the next day was lower-case in English and German ("tomorrow", "morgen")
while the weekday names beside it are capitalised. Polish keeps "jutro", in line with "pn"…"nd".

### What a home does

- Install the cards: they go to the new directory `www/domosenso/ramka/0.1.1/`, because the 31-day
  `/local/` cache would keep serving the old translation under `0.1.0/`.
- Update each of the twelve Lovelace resources in place from `/local/domosenso/ramka/0.1.0/cards/<name>.js`
  to `/local/domosenso/ramka/0.1.1/cards/<name>.js` (`lovelace/resources/update`, same resource id).
- Reload the tablet. No restart, no entity changes. The old `0.1.0/` directory can be deleted afterwards.

## 0.1.0 (2026-10-20): from a home's own Ramka to the catalog component

The package and the dashboard are now rendered from `templates/` with the home's inputs
(`tools/domosenso_render.py components/ramka --inputs <inputs.yaml> --out <dir>`): `package.yaml`
once, `dashboard.<lang>.yaml` for en, de and pl.

### What changed

- **Helper option values are English.** Dashboards and automations read these states, so this is
  a breaking change.

  | helper | before | now |
  |---|---|---|
  | `input_select.<prefix>_mode` | `off, ambient, controls, kalendarz` | `off, ambient, controls, calendar` |
  | `input_select.<prefix>_ambient` | `temperatury, powietrze, rosliny, zdjecia, status` | `climate, air, plants, photos, status` |

  Renamed: `kalendarz → calendar`, `temperatury → climate`, `powietrze → air`, `rosliny → plants`,
  `zdjecia → photos`. `off`, `ambient`, `controls` and `status` stay.
- **The entity prefix is an input.** Every helper, script, automation id and template entity is
  `<prefix>_*`; unique ids likewise. A home that keeps its old prefix keeps its entity ids.
- **Entities renamed** so that nothing names one player or one language, and so that a second
  Ramka in the same home does not collide:

  | before | now |
  |---|---|
  | `binary_sensor.<prefix>_hegel_playing` (unique id `<prefix>_hegel_playing`) | `binary_sensor.<prefix>_media_playing` |
  | `input_text.ramka_zdjecie` | `input_text.<prefix>_photo` |
  | `image.ramka` (unique id `ramka_photo`) | `image.<prefix>_photo` (unique id `<prefix>_photo`) |
  | `shell_command.ramka_index`, `shell_command.ramka_pick` | `shell_command.<prefix>_index`, `shell_command.<prefix>_pick` |

- **Template entities carry `default_entity_id`**, so their entity ids follow the prefix whatever
  the `name` input says.
- **Wind banner:** with the `wind_sensor` input, a heading "awnings rolled in" (`ui.wind.awnings_rolled_in`)
  shows over the ambient pages and the controls while that sensor is `on`. It takes one row, so the
  page under it scrolls by that much while it shows.
- **Labels come from translations** (`translations/<lang>.json`, keys `ui.*`) or from the inputs'
  `label:` values; the media player is any `media_player` (see `media_player_contract` in
  `component.yaml`), with the player-specific sensors as optional inputs.

### What an existing home must change

Do it in one step, on staging first, then production (spec §5.1b).

1. Write the inputs file with the home's entity ids, its current prefix and its labels (room
   names, per-cover `status_label`, `media_label`, `media_turn_on_label`), render, and replace the
   package and the dashboard with the rendered files. Point the dashboard's `filename:` in
   `configuration.yaml` at the language its tablet user reads, e.g. `dashboard.pl.yaml`.
2. Search everything else the home owns for the old option values and entity ids, and rename them:
   other dashboards, automations, scripts, template conditions (`is_state(…, 'kalendarz')`),
   `state:` / `state_not:` / `option:` / `to:` / `from:` values, staging or test tooling, and the
   recorder's include/exclude lists (`input_text.ramka_zdjecie`).
3. Restart Home Assistant rather than reloading the input_selects: in HA 2026.9.2 a reload keeps
   a current state that is no longer an option (`kalendarz`), a restart sets it to the first
   option, `off` and `climate`. The next radar event moves them on.
4. In Settings → Devices & services → Entities, remove the orphans the renames leave behind:
   `binary_sensor.<prefix>_hegel_playing`, `image.ramka`, `input_text.ramka_zdjecie`.
5. Install the cards, the shell scripts and the theme:
   `uv run tools/domosenso_install.py components/ramka --config <config dir>` copies the cards,
   `cards/lib/` and `translations/` to `www/domosenso/ramka/0.1.0/` (the manifest's
   `install_path`), `shell/ramka_pick.py` and `shell/ramka_index.py` to `shell/`, and
   `themes/ramka.yaml` to `themes/`, and prints the twelve resource URLs,
   `/local/domosenso/ramka/0.1.0/cards/<name>.js`. Change each existing Lovelace resource of a
   Ramka card to its new URL in place (`lovelace/resources/update`, or Settings → Dashboards →
   Resources → edit); adding the new ones beside the old would define every custom element twice,
   and the second definition throws. Restart Home Assistant (step 3) rather than only reloading,
   then reload the tablet's page.
