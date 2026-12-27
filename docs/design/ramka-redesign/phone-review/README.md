# Ramka NG on a phone: review and priorities

2026-12-27, code at `b039b357` (`claude/energy-forecast-view`). A review only: no product code was changed.

All pictures show the browser check's fictional fixture or the demo home, never a real home. The
fixture speaks Polish. Paths are relative to `components/ramka/cards/ng/` unless they start with
`components/`, `tools/` or `docs/`.

> **Decided by the owner on 2026-12-27, after this review.** Pocket stays the app made for the phone. Ramka NG is a dashboard of
> Home Assistant and can be opened on a phone, so it must be readable and usable at phone sizes, without a design of its own for the phone.
> That is option E, with compact forms of the few parts that need one and the shared part of C they rest on. The rules are in the
> [design system](../v12-unified/DESIGN-SYSTEM.md) ("Phone sizes"), the order of work in `.ai/specs/SPEC-108-2026-12-27-ramka-phone-sizes.md`.
> Where the text below says otherwise, those two hold.

## 1. The answer

**Ramka NG as it is today does not make sense on a phone. A phone form of Ramka NG does, built in
stages, with a stop after the second stage.** Pocket stays an optional second view. The energy cards
are made good at phone width inside their own component, so that both views gain.

- There is no phone layout today. `core/context.js:49` knows only "landscape" and "upright", so a phone
  gets the upright *wall tablet*: an 84 px menu, a fixed screen height and nothing that may scroll.
- On five pages (Controls, Climate, Status, Plants, Air) names or values are cut until they cannot be
  read or can be misread. On Controls a tap can switch a light in another room.
- Energy, Appliances, Music and Settings largely work, because they already scroll and measure their
  own width. They show that the design itself survives at 390 px.

![Eight pages at 390x844](01-pages.webp)

### The options

Sizes: S under half a day, M one to two days, L more, for a person. They are estimates, not measurements.

| | option | cost | main risk | verdict |
|---|---|---|---|---|
| A | leave it | none | wrong taps, unreadable values | no |
| B | Pocket for phones, NG only tolerable | S to install; L to reach what NG shows | loses Energy, Appliances and notices until rebuilt; each later feature is built twice | second choice |
| **C** | **a phone form inside NG** | **L: about 15-22 person-days for everything, in stages** | disturbing the wall tablet; every later page also needs a phone layout | **recommended** |
| D | Pocket's shell around NG's pages | C plus an adapter between two page contracts | two design systems in one app | no |
| **E** | **shared component cards that fit any width** | M per card | low | **recommended, beside C** |

**Why C and not B.** Pocket is clearly the better phone *shell* today: a bar at the bottom, sheets, Back, scrolling,
landscape. Its content is the gap. It has none of the seven Energy views, no
Appliances, no notice centre, no radar, photos or calendar. An Energy page there could host the existing
cards in one to two days, but Appliances (about 3,000 lines tied to NG's shell) and the notice centre could
not be moved so easily. NG gets nearly all new features (208 commits since 2026-12-07; Pocket's last commit is of
2026-12-15), so the gap grows.

**The reviewers did not agree.** Codex, reviewing alone, chose B: Pocket as the main phone view at once,
and NG "responsive enough" when somebody opens it there. It also said it had neither run Pocket nor checked
what it covers, and its own work packages 1-5 for NG are in substance option C. The Claude reviewer who ran
Pocket, and a separate agent asked to attack both positions, chose C with E.

**The strongest argument against C:** Pocket can be tried this week for almost no work, while C takes weeks
and adds a layout to every future page.

**What would change the answer**
- If people mostly want rooms, lights, media and safety on the phone, choose B and add an Energy page to Pocket.
- If the second stage shows that most pages need separate markup and not only other CSS, stop and look at Pocket as
  the host again.

Ten minutes with the demo's Pocket would test the first point before stage 2.

![Pocket, and two throwaway experiments](05-options.webp)

The three pictures on the right are experiments, not proposed code. A bottom bar alone widens the content from 274 to
366 px and brings Energy close to good, but Climate stays broken. With the bar **and** a page that scrolls,
Climate has no cut and no overlapping content text.

### What a phone form should be

1. **One decision in one place**, `ctx.form`: phone or tablet, beside `orientation`. The *width* comes from the card.
   The *height* must come from the window less Home Assistant's bar. An earlier draft used the card's own height; that
   oscillates once the card grows with its content (121 changes in 2 s in the demo).
   Starting point: phone when the width is under 600 px, or the available height is under 480 px and the width under 960 px.
2. **Bottom bar** with four pages and *More*. *More* holds every other page, its attention dots, Ambient, Settings and Exit.
3. **The page scrolls, once.** Rows get natural heights; no list scrolls inside a card. In the demo Home Assistant
   a fixed bar stays in place while the document scrolls, so this is feasible there.
4. **One header row**: title and one bell, below it the sentence that sums the page up, then the views in one row that scrolls sideways.
5. **All phone rules under one attribute** (`data-form="phone"`). Existing upright rules are not edited.
6. **Placement stays what it is**: the reading distance. `hand` changes nothing in the Dashboard's layout today, and an iPad in the hand is still a tablet.
7. **Ambient is not the phone's first screen.** It stays reachable, but the phone neither starts there nor returns to it by itself.

## 2. How it was checked

- **Frame.** Chrome with device emulation (touch, real widths), inside Home Assistant 2026.12.3's own frame: a 56 px bar and the
  view's safe-area padding. The same numbers came out of a running demo Home Assistant 2026.12.2: card 103..891 px,
  page scroll 81 px at 390x844.
- **Cases.** 67 cases at 360x740, 390x844, 430x932 and 844x390: all pages, dark and light, Polish and German, notices, sheets,
  Ambient. 14 more for the placement `hand`; single checks at 320x568 and 375x812. Script: [phone-capture.mjs](phone-capture.mjs).
- **Reviewers.** Codex read the code and the measurements before seeing any other finding. Five Claude agents
  covered pages, navigation, accessibility, Pocket and architecture. Three further agents then tried to refute the
  important findings with their own scripts. P2/P3 items marked *not refuted separately* did not get this second check.
- **Marks.** **Both** = Codex and Claude found it independently; **Claude** / **Codex** = only one did.

| At 390x844 | |
|---|---|
| Visible height below Home Assistant's bar | 741 px |
| Menu / content width | 84 px (21.5 %) / 274 px (70 %) |
| Header: usual / Weather / Energy | 91 / 181 / 218 px |
| First text of the content, Energy | 36 % down the visible height |
| Cut texts in 29 page cases | 95; 60 without repeated pages, 11 of those on Air, largely the fixture's long sensor names |

## 3. Verified problems

**P0** unusable or misleading. **P1** clearly hampers daily use. **P2** annoying. **P3** polish. Sizes are for the fix alone.

### P0

| # | page | what happens, and for whom | evidence (390x844) | cause | direction | size | found |
|---|---|---|---|---|---|---|---|
| 1 | Controls | Light tiles lie on each other; tapping "Living room" by its name switches Kitchen. Homes with 6 or more lights; with 3-4 the faults are small, with 1-2 none | 48 of 144 probe points hit the right tile with 7 lights, 72 with 6, 108 with 3-4. Action names break into single letters | `widgets/light-tiles.js:14` (rows shrink) against `:16` (least 64 px); `pages/controls.js:43-50`; `widgets/actions-card.js:10,13` | one column: lights, covers, actions, player; rows at least 64 px; page scrolls | M | Both; the wrong tap was measured by Claude |
| 2 | Climate, 24 h and 7 days | Room names are gone, so no temperature belongs to a room; values lie on each other. Everyone | names 0 px wide, with 7 rooms and with 2; chart card 36 px high with 7 rooms | `widgets/rooms-list.js:15-25`; `pages/climate.js:18-27` | one room per row, smaller value, chart at least 200 px | S-M | Both |
| 3 | Status | "300 W" reads "3"; titles are missing. Everyone | titles 0 px wide, values 22 px | `pages/status.js:626` (4 columns whatever the width), `:40-50` | columns by width **and** row heights **and** scrolling. Fewer columns alone clips the values instead | M | Both |
| 4 | Plants | Neither the plant nor what it needs can be read. Homes with two or more plants | name 4 px wide with 3 plants, 0 px with 5 | `pages/plants.js:26-36,316-319` (columns by count) | one row per plant | S | Both |

### P1

| # | page | what happens, and for whom | evidence | cause | direction | size | found |
|---|---|---|---|---|---|---|---|
| 5 | Air | "1240 ppm" reads "12", in red. The room list below repeats the value | reading tiles 58 px wide | `widgets/air-readings.js:16`; `pages/air.js:38-40` | two by two | S | Both |
| 6 | All | The card is taller than its place by the safe areas, so the page slides under Home Assistant's bar and stays there. Phones with a notch or a home indicator | page scroll 81 px at 390, 93 at 430, 24 at 360; none where both insets are 0 | `ramka-app.js:48` | subtract top and bottom insets; reset the scroll on a change of page or mode | S | Both |
| 7 | Ambient | After one such scroll the clock and the Controls button lie under the bar, and a drag does not bring them back. The way out is a tap to the Dashboard | clock at y 40..92, bar ends at 103 | `ramka-app.js:54` with 6 | 6 solves it | S | Claude |
| 8 | Ambient | The clock is cut: "21" for "21:13" when there are notices. The date is gone | clock 333..496 of 390 px; also cut at 360, 375 and 430. Without notices only for the placement `far` at 360 and 375 | `shell/header.js:93-101` (phone rules only for the Dashboard) | two rows, smaller clock | S-M | Both |
| 9 | All, on a `local` screen | A minute without a touch closes an open sheet and shows Ambient, and the next opening starts there. Whoever reads a list or a chart | reproduced in the demo; the return is documented, closing a sheet and saving the mode are the faults | `ramka-app.js:510-530`; `core/store.js:60` | phone default "never"; no return with a sheet open; do not save it | S | Claude |
| 10 | All, landscape | About half the menu, Settings included, cannot be reached; turning back helps | 7 of 14 entries at 0 px, one more cut; drag and wheel do nothing | `shell/rail.js:46` (`overflow: hidden`) | bottom bar; until then let the menu scroll | S, then 11 | Both |
| 11 | All | The menu takes a fifth of the width all the time and sits far from the thumb | 84 of 390 px | `ramka-app.js:52` | bottom bar and *More* | M | Both |
| 12 | Energy, Weather, Appliances | A third of the screen is title and buttons before any content; seven views wrap into three rows | Energy header 218 px; 37.6 % at 360x740. First machine text at 346 of 741 px | `shell/header.js:55,93-101`; `widgets/appliance-rooms.js:31` | one row that scrolls sideways; one bell | M | Both |
| 13 | Energy, 24 h and 7 days | "Today" cannot be read: labels cut, figures over each other. It is about 1,240 px down | labels 21 px wide, need 48-69 | `components/energy/cards/lib/cards-side.js:67-69`; `pages/energy.js:33,37-38` | two by two | S | Both |
| 14 | Calendar | A second event today disappears without a hint; the evening looks free | list 139 px high for 244 px; 0 of 144 points visible | `pages/calendar.js:21,30` | natural height; until then "+1 more" | S | Both; shown to be lost by Claude |
| 15 | Appliances, one room | For a dishwasher with power readings the states lie on each other ("Can be emptied" / "Done", "Running" / a time), and its picture disappears | 375x812: 51x22 px of overlap; picture 0 px high at 360-390 | `pages/appliances.js:44-52,402`; `widgets/appliance-fit.js` | a phone card: picture, one state, time, then readings | M | Claude |
| 16 | All | Back leaves Ramka instead of closing a sheet or returning. Mostly Android; on iPhone the usual edge swipe opens the sidebar | two pages and a sheet add no history entry | `ramka-app.js:544,552` | history entries for `local` screens, as in `components/pocket/cards/pocket-app.js:536-571` | M | Claude; Codex asked for Back support |
| 17 | Device window, landscape | Almost nothing of the window's content is visible | 30 px for 471 px of content | `widgets/device-sheet.js:18-33`; `shell/sheets.js:67` | full-height window whose whole body scrolls | S-M | Codex, checked again |
| 18 | Notices and warnings sheets | Focus stays behind the sheet, Escape does nothing, the dialog has no name. Keyboard and screen reader users | reproduced twice | `ramka-app.js:552-569`; `shell/sheets.js:59` | use the device window's own `keepKeyboard` | S | Both |

![Shell faults](03-shell.webp)

![On its side](02-landscape.webp)

### P2

| # | problem | evidence and cause | size | found |
|---|---|---|---|---|
| 19 | Home: the chart is 30 px high, its labels lie on each other, "other rooms" is cut | `pages/home.js:32` | S-M | Both |
| 20 | A long notices sheet scrolls its X away; tapping the narrow strip beside it still closes it | X 649 px above the screen; `shell/sheets.js:67` | S | Claude |
| 21 | Polish weather warnings: the X is half cut at 390 and invisible at 360. German and English fit; tapping outside closes it | `shell/sheets.js:70,72` | S | Both |
| 22 | The page's summary sentence ("Balcony door open for 13 min") is hidden on phones only. Most of it is also in the page once that is readable | `shell/header.js:97` | S | Claude |
| 23 | An appliance reads "Włączone" (switched on) beside an open door. The drawing is right: the door sensor says open, and the word means powered but idle. The wording misleads | `widgets/appliance-data.js:90,122`; `design/appliance-motion.js:43` | S | Claude |
| 24 | Energy: "24 h" and "7 days" have the same first screen; only the button differs | `pages/energy.js:72-75,159-163` | M | Claude |
| 25 | Installation: only 242 of 939 px visible, with no hint that there is more | `components/installation-diagram/cards/installation-diagram-card.js:26-27` | M | Both |
| 26 | Small text: energy picture 7.7 px, room appliances 7.7-9.4 px, weather nights 11 px, weather in landscape down to 5.8 px | `components/energy/cards/energy-now-card.js:100-104`; `pages/appliances.js`; `pages/ambient-weather.js:88-123` | M | Both |
| 27 | Small targets: 56 of 77 in Settings and 14 of 42 on Controls are under 44 px; previous/next on Music 28 px; view buttons 37 px | `shell/header.js:69`; `pages/settings.js:49`; `widgets/music-now.js:48,55` | S-M | Both |
| 28 | Settings: options are wider than the page (304 in 274 px), and many concern only a wall | `pages/settings.js:35-58` | S-M | Both |
| 29 | Swipes between views fail when they start on a button, which on a phone is nearly everywhere. Appliances 0 of 16; Photos and Music work | `shell/gestures.js:15,26` | M | Claude; Codex named the risk |
| 30 | Two bells side by side open the same list when all notices are routine | `shell/header.js:55`; `shell/pill.js` | S, with 12 | Both |
| 31 | Day theme: blue text on white is too faint, on Weather | 2.76:1 where 4.5:1 is asked; `pages/ambient-weather.js:110,114,117` | S | Claude |
| 32 | Zooming with two fingers is blocked on the page body, and by Home Assistant's own page | `ramka-app.js:54-55`; see section 4 | S | Claude |
| 33 | "Phone" is written as nine widths between 480 and 870 px, some measured on the window and not on the card | `shell/header.js:77,93`, `shell/timers.js:35`, `design/dishwasher-podium.js:39` and others | S-M | Both |
| 34 | One heading per page, attention dots not in the button's name, volume sliders without keys. *Not refuted separately* | `widgets/base.js:89`; `shell/rail.js:27`; `widgets/player-panel.js:125` | M | Both in part |

### P3

A long message at the bottom loses its rounded left end (`shell/toasts.js:33-35`; its lower half is lost through 6).
The photo caption is squeezed (`pages/photos.js:34`). Any change of size by 1 px redraws the header and drops focus there
(`ramka-app.js:290`). Three music waves ignore "reduce motion" (`widgets/music-visual.js:24`). Names repeat: "Devices" and "Forecast"
are both pages and views. All pages load at once: 149 modules. Except for the toast and the redraw, these were *not refuted separately*.

### Also found: tablets and Pocket

| problem | evidence | size |
|---|---|---|
| **P1, small tablets, 600-760 px wide** (also a tablet beside Home Assistant's sidebar): on Energy the view switch covers the alert button and the bell; Status overlaps | 601-673 px; 10-13 overlaps on Status at 601-744 px | S-M |
| **P2, 820x1180:** Status has overlapping units, and three tiles all read "Home ..." | at least 4 visible overlaps, `pages/status.js:626` | with 3 |
| **P0, Pocket:** with the component `energy` its power figure adds up derived sensors: 5.48 kW for a home that uses 640 W at midday, 1.28 kW at night | `components/pocket/cards/lib/power.js:123-143`; use `sensor.energy_home_power` when present | S |
| **P1, Pocket:** an open washer door is a red safety issue | `components/pocket/cards/lib/controls.js:75-76`, `lib/safety.js:63` | S |

## 4. Refuted, reduced or uncertain

**Refuted**
- *"Home's chart labels are 5.9 px"* (Codex and Claude): about 13 px. The script had measured before the first frame. The real fault is the 30 px height.
- *"The menu scrolls on its own"* (Codex): it does not, `shell/rail.js:46`.
- *"The installation diagram's text is too small to read"*: 10-11 px, and the least size is deliberate. The missing hint is the fault.
- *"With kiosk-mode the title lies under the status bar"*: the plugin's current CSS keeps the inset; the simulation had removed it.
- *"Four columns on Status must stay at 820 px"*: they already overlap there.
- *"Status needs only a cap on its columns"*: that clips the values instead.
- *"A phone form is fully isolated from the tablet"*: host height, sheets, header and layouts that use `ctx.size.h` are shared.
- *"10-14 person-days"*: too low; 15-22 is more likely, still an estimate.

**Reduced:** the hidden sentence, the warnings' X, toasts, redrawing on resize, swipes and the two bells were first ranked higher.
Overlap counts include text that is already clipped, so they show a direction and not an exact number.

**Uncertain**
- **Zoom.** One agent measured that a pinch works on the header and not on the page; the second agent's test did not run.
- **Real phones.** The current sources of both Home Assistant apps suggest that problem 6 occurs there. The installed versions were not checked.
- **Wrong taps on glass.** The hit test is exact, a real finger was not tested.
- **Swipes on Appliances:** the cause is only partly known.

**What works and should stay:** the look; one tap to every page in upright format; `local: true`, which keeps a phone from turning the wall
tablet's page; contrast in the dark theme; the device window in upright format; the energy cards' own width rules; processor
load (0-7 % idle even when slowed four times).

![Pages that largely work, and two that do not](04-good.webp)

## 5. Order of work

Each package can ship alone. **Q** marks quick wins.

| # | package | solves | needs | size |
|---|---|---|---|---|
| 0 | **Safety net.** Phone cases and a tablet comparison in the browser check | guards all others | - | M |
| 1 | **The phone shell.** `ctx.form`; safe areas and scroll reset **Q**; no automatic return to Ambient **Q**; bottom bar and *More*; one-row header with one bell and the sentence; sheet titles, fixed X, focus **Q**; toasts **Q**. The two pages that gain most at once: Climate's room list in one column, Status by width. The 600-760 px header | 2, 3, 6, 7, 9-12, 18, 20-22, 30, small tablets | 0 | L |
| 2 | **The daily pages.** Controls, Home, Air; the rest of Climate; Calendar and Plants, both small | 1, 4, 5, 14, 19 | 1 | L |
| | **Stop.** Use it for a week, then decide whether to go on | | | |
| 3 | **Energy and Appliances.** "Today" two by two **Q**; labels in the picture; Installation's hint; the one-room machine card; the "switched on" wording **Q** | 13, 15, 23-26 | 1; a release of `energy` | L |
| 4 | **Back, sheets and touch.** History entries, sheets from the bottom, the device window in landscape, 44 px targets, swipes | 16, 17, 27, 29 | 1 | M-L |
| 5 | **The rest.** Weather as a list of days, Settings for a hand, Ambient's header, blue text, headings, zoom, one definition of "phone" | 8, 26, 28, 31-34, P3 | 1 | L |
| P | **Pocket's two faults**, whatever is decided | power figure, washer door | - | S |

- **Why the shell comes first.** It changes the width that every page gets. Pages tuned to 274 px would be tuned twice.
- **Why not only the quick wins.** They remove the traps, but the content stays 274 px wide and the phone would not *look* better. The menu that scrolls (10) is worth doing alone only if package 1 has to wait.
- **If the owner chooses Pocket instead:** still do package 0, the quick wins and package P.
- **Until then, for a `local` phone:** set the return to Ambient to "never" in Ramka's Settings. This avoids 9 without any change of code.

### How the wall tablet stays safe

- Phone rules live under `data-form="phone"` only. A unit test fails on a rule in a phone style sheet without it.
- Shared code changes in package 1 only, and there it is reviewed on its own.
- Every package compares the tablet before and after. A difference must be intended and named, as for Status at 820x1180.
- Before a release: one look at a real wall tablet, in Ambient and in the Dashboard.

### Tests that should guard phone widths

- **Where.** `tools/ramka_ng_browser_check.mjs`. Its narrowest upright case is 500 px, because `--window-size` goes no lower; true widths need device emulation, as in
  [phone-capture.mjs](phone-capture.mjs). `tools/ci_scope.py:29` must run the new cases for a change under `cards/ng`.
- **Sizes.** Every page at 390x844. Home, Climate, Energy, Status and Controls also at 360x740, 430x932 and 844x390. 320x568 as a stress case. 615x856 and 744x1133 for small tablets. Both sides of each threshold. German and Polish at 360.
- **Data.** 1, 4 and 7 lights; 2 and 7 rooms; several plants; two events today; a metered dishwasher; long names.
- **Fail when**
  - a name, a value or a unit is cut (an ellipsis on a secondary text is allowed);
  - two *visible* texts overlap;
  - the centre of a control belongs to another control;
  - a page of the menu cannot be reached;
  - the page scrolls sideways, or anything but the page scrolls vertically;
  - text is under 12 px, or a target under 44 px without a listed reason;
  - content starts below 25 % of the visible height;
  - the last element or a sheet's X is hidden by a bar.
- **Behaviour.** Back closes a sheet; no return to Ambient with a sheet open; 1 px of height keeps focus; the form does not oscillate when the page grows.
- **Tablet comparison** at 1280x800, 1100x720 and 820x1180, **with animations frozen**: two identical runs differed in 8 of 29 cases without that. It does not see focus, taps or timing.
- **Measure after two painted frames.** Charts redraw after a resize; measuring earlier caused the wrong 5.9 px.

## 6. Not checked

- A real iPhone or Android phone, Safari's engine, the Home Assistant apps' own gestures, zoom, text size and pull to refresh.
- VoiceOver and TalkBack; the plugin kiosk-mode itself (only its CSS); rain and cloud maps (no network in the fixture).
- The timers sheet: it fails in the fixture. The keyboard over it is therefore unknown.
- The looks `editorial` and `warm`; German page by page; loading over a mobile network; the cost of blur for a phone's graphics chip.
- Pocket with a real home's data, and in Polish and German.
- The experiments covered single pages, dark, at 390x844. No fix was tried on a tablet.
- Codex did not run the captures and did not see the refutations. It did not comment on this final report.
