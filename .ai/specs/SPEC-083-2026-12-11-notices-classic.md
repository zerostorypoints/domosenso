# SPEC-083: The classic Ramka as a surface of the notices hub

- **Status:** implemented on `claude/notices-classic`, awaiting review
- **Source:** [SPEC-076](SPEC-076-2026-12-10-home-notices.md) (the notice), [SPEC-077](SPEC-077-2026-12-10-notices-hub.md)
  (the hub), [SPEC-078](SPEC-078-2026-12-11-notices-first-producers.md) (the first producers, the Ramka NG
  centre and the fallback rule), the contracts this spec builds on; the owner's decisions of 2026-12-11
  on the five places and the ladder. Plan: `docs/superpowers/plans/2026-12-11-notices-classic.md`.

## Goal

The classic Ramka (the Lovelace dashboard of custom cards, `dashboard.<lang>.yaml`) reads the notices hub
in five places: a pill on the ambient pages, a button on the controls, a centre, a banner for attention
`interrupt` and a full screen for attention `alarm`. The ladder: an alarm, acknowledged, becomes the
banner; the banner, answered with OK, becomes the pill; a notice leaves when its cause ends. A home
without the hub sees none of the notice surfaces; its ambient screens still change, as every home's do,
by the ambient top zone (below).

Placement test (`docs/PRINCIPLES.md`): Home Assistant has no surface that draws a notice by its attention
and returns the answer to the hub; every home with a classic Ramka and the hub needs the same, so it is
the `ramka` component's; the home keeps its policy, the hub's. No device, integration or input is new.

## Decisions

| decision | reason |
|---|---|
| One card, `custom:notices-card`, draws all five places | they share one reading of the hub and exclude each other (banner or pill, never both) |
| The rules live in `components/ramka/cards/lib/notices.js`; `cards/ng/core/notices.js` becomes `export * from "../../lib/notices.js";` | the installer copies all of `cards/` into one version directory, and NG already imports `cards/lib/i18n.js`; one module instance, so one strings cache, serves NG and the classic cards. NG's files and tests keep their imports |
| The centre lives in mode `controls`; the pill opens it by running `script.<p>_show_controls` | the controls' hold timer and its near rule already close an overlay there (the weather warnings list); no second idle timer |
| The banner's button is OK and sends `acknowledge`, not `snooze` | the owner's ladder lowers the banner to the pill; `snooze` hides a notice for 15 minutes and brings the banner back (SPEC-077 rule 5) |
| An acknowledgement lowers one level per receipt | the hub lowers an acknowledged alarm straight to `glance`, which skips the banner |
| The wake is an automation of the Ramka's package | a page cannot wake a sleeping screen; `script.<p>_screen_on` can |

## The shared module

`cards/lib/notices.js` holds what `cards/ng/core/notices.js` holds today, unchanged, and gains:

| export | meaning |
|---|---|
| `attentionOf(item)` | `item.notice.hub.attention`, else the notice's `attention`, else `glance` (a kept legacy item) |
| `ladder(ctx) -> {alarm, banner, pill}` | the active part (`hubItems(ctx)`) split by `attentionOf`: `alarm`, `interrupt`, `glance`; the hub's order |
| `canRestore(ctx)` | the hub's attribute `responses` is a list that has `restore` |
| `weatherPlace(ctx) -> "legacy" \| "beside" \| "replaced"` | not hub mode; hub mode and no `weather` entry in the strings; hub mode with one |

`centreParts(ctx)` keeps the hub's order (level, severity, start) but for one change: within a part, the
places held by lines of one kind at the same level and severity hold those lines in natural order of
their title (`Intl.Collator`, `numeric: true`, the card's language), so "Sensor 2" comes before
"Sensor 10"; every other line keeps its place. The classic centre and Ramka NG's list share it (one
module). `hubItems(ctx)` and `ladder(ctx)` keep the hub's order, so the pill, the banner and the full
screen show the hub's first notice of their level.

`ctx` is `{hass, config: {notices, notices_respond, notices_strings, attention?, screen?: {id}}, lang,
t(key, vars), state?(id)}`. The classic cards build it with `classicCtx(hass, config)` of
`cards/lib/notices-classic.js` (`screen.id` from the card's `surface`; no `attention`, so no legacy
attention items: the classic dashboard never drew them). NG gains no banner and no alarm here: it draws an
`interrupt` or `alarm` notice in its pill and centre as an active one, a known gap.

## Additions to the hub (`notices` 0.2.0)

1. **`restore`**, a new response (`schemas/receipt.schema.json`, `tools/notices.py`: applies to `condition`,
   `reminder`, `suggestion`; SPEC-076's enumeration is STABLE and additions are free). For a notice, a
   `dismiss` or `snooze` receipt counts only when its `at` is after the latest `restore` receipt that
   counts for the notice (same `id` and `occurrence`). So after `restore`, `hub.hidden` is false and
   `hub.hidden_until` is `null` until the next `dismiss` or `snooze`. **Strikes are not changed**: a strike
   records that a person sent the kind away, which is what the home's policy counts, and the hub cannot
   pair a `restore` with the `dismiss` it undoes once receipts are cut at `receipts_kept` or a policy
   event has reset the count. A mistaken dismissal costs one strike; `script.domosenso_notice_set_policy`
   resets them, as before. A hub that does not know `restore` ignores it (SPEC-077, storage).
2. `sensor.domosenso_notices` gains the attribute **`responses`**, the list the hub stores, so a surface
   offers Show again only to a hub that has it.
3. **`acknowledge` lowers one level per receipt.** With *n* counted `acknowledge` receipts (rule 5: `at`
   not before `since`), `hub.attention` is the level the hub would otherwise show before quiet hours
   and the cap (the lower of the notice's attention, the kind's ceiling and the policy's override for the
   kind), lowered *n* levels, never below `glance`. One receipt: `alarm` to `interrupt`, `interrupt` to `glance`
   (as today); two: `alarm` to `glance`. Today any acknowledgement lowers to `glance`; only an `alarm`
   notice changes, and no kind is one. `hub.acknowledged` stays true from the first. Quiet hours and the
   daily cap then apply to an acknowledged alarm as to any `interrupt`.
4. `tools/notices.py::validate_receipt`: `acknowledge` also applies to any notice at `interrupt` (today:
   `event`, `reminder`, `activity`, or attention `alarm`). The hub already applies it whatever the class.
5. **A notice whose `id` the receipts would refuse is `malformed`**: not the receipt schema's
   `notice_id`, or longer than 200 characters. It is dropped and listed in `dropped` as any other
   malformed notice; before, the hub listed it and a surface's answers to it were never stored (the
   buttons timed out after 30 s). The package holds the id rule once, for receipts and notices alike.

## The first users of the higher levels

- **`weather.warning` at level red is `interrupt`** (`weather` 0.5.0). The kind's ceiling rises from
  `glance` to `interrupt`, its `revision` to 2 (a louder ceiling is a breaking change of a kind,
  `tools/notices.py::breaking_changes`); the producer sets `attention: interrupt` for a red warning and
  `glance` for yellow and orange. This is SPEC-076's rule, not an exception to it: the source sets the
  ceiling, the home's policy still only lowers it (`script.domosenso_notice_set_policy` with `kind:
  weather.warning`, `attention: glance`). A rise to red already starts a new `since` (SPEC-078), so an
  answer to the orange warning does not cover the red one. `weather.wind` stays `glance`.
- **No `alarm` kind exists** (the catalog has no leak, smoke or flood component). The full screen is built
  and proven with fixtures, the browser harness and staging scenes; no producer uses it yet.

## The places

`custom:notices-card`, rendered once in the dashboard's first section, draws in hub mode (SPEC-078: the
hub's state, a numeric `kinds_index`, the strings loaded) and nothing otherwise. Config keys:

| key | rendered as | use |
|---|---|---|
| `notices`, `notices_respond`, `notices_strings` | as Ramka NG's (SPEC-078) | the hub, its script, its strings |
| `surface` | the prefix (`ramka`) | the receipt's `surface` |
| `mode` | `input_select.<p>_mode` | which place shows |
| `keep` | `script.<p>_show_controls` | opens the controls, restarts their hold timer |
| `open` | `script.<p>_notice_open` | shows a notice's page |
| `screens` | `sensor.<p>_screen` | the pages this screen has (attribute `screens`) |
| `sheets` | `[warnings]` | the sheets a line may open |
| `hide_when` | the plan's condition, with `floorplan` | hides the button, as the warnings button today |

| place | shown while | shows | taps |
|---|---|---|---|
| **Pill** | mode `ambient`, `ladder.banner` empty, `ladder.pill` not empty | the right half of the ambient top zone (below): a transparent 48 px touch target at the zone's top, 16 px in from its right edge (`top: var(--ramka-zone-y, 0px); right: calc(var(--ramka-zone-r, 0px) + 16px)`), the visible face 40 px high 4 px down, its text 20 px, at most half the zone less 32 px, growing leftwards, the text ending in an ellipsis; opaque black, outline and icon in the severity colour (several: the highest): one notice, its icon and short text; several, "N alerts", or, when all are `info`, the info icon and "N notices"; while it shows, its box is published to the page (below) | runs `keep` and opens the centre |
| **Button** | mode `controls` (not on the plan) | top right, always compact (44 px): a bell with the count of active notices as a badge, in the alert colour; grey without a count when there is none; its accessible name "Notices" and the count | opens the centre |
| **Centre** | open and mode `controls` | full screen: Needs attention, Quiet, Hidden (`centreParts`), an empty part left out, "Nothing needs attention" when all are empty | below |
| **Banner** | mode `ambient`, `ladder.banner` not empty | full width at the top of the page (72 px), opaque black, over the zone and the page; the zone's title and the weather banner are hidden while it shows: the first such notice's icon, title and body; "+N" for the other active notices | OK: `acknowledge`; Show: `open`; the text or "+N": as the pill |
| **Full screen** | any mode, `ladder.alarm` not empty; also through a hub outage (below) | over everything: the first such notice's title, body and start; "+N"; sound | Acknowledge: `acknowledge`; Show: `acknowledge`, then `open`; both wait while the press does. No Dismiss, no `act` action |

- **The centre's lines.** Active and quiet lines of class `condition` whose own `attention` is not `alarm`
  offer Later (`snooze`, the hub's 15 minutes) and Dismiss (`dismiss`); a notice whose own attention is
  `alarm` offers neither anywhere: it lasts until its cause ends. A hidden line says until when
  (`hub.hidden_until`, or "Hidden until it ends") and offers Show again (`restore`) when `canRestore`. A
  line offers Show {page} when its first `open` action names a page among `screens`, and Details when it
  names the sheet `warnings` (a window event `domosenso-ramka-sheet`, `{sheet: "warnings"}`; the centre
  closes and `weather-warnings-card` opens its list, so the list of every official warning stays
  reachable). Stale notices and `because` reasons are marked as in NG.
- **Layout.** The title and Close stay at the top; only the list scrolls, and while more lines follow
  its lower end fades into the backdrop (as Ramka NG's centre). An active line's chip takes the
  notice's severity colour as the banner and the pill do, from one table (`SEVERITY_COLOURS` of
  `cards/lib/notices-classic.js`): `critical` red, `warning` amber, `info` neutral (another severity
  red); quiet and hidden lines grey. Lines of one kind read in natural order (`centreParts`). The centre's colours are pinned, white on black, whatever
  Home Assistant's theme; so are the pill's and the banner's.
- **The button is always compact**, with or without the weather warnings button beside it: on a real
  controls view a labelled button covered a header tile's text.
- **The pill at the top right**, in the zone's right half; the zone's title is in its left half. The pill
  shows only on the ambient pages, the notices button and the weather warnings button (also top right)
  only on the controls, so they never meet. A home that sets `corner-taps-card`'s optional `right` (the Ramka's own dashboard sets none)
  has its 72 px target (z-index 9999) over the pill's right end.
- **Closing.** The centre closes by its Close button, by Show and Details, and when the mode leaves
  `controls` (the controls' idle timeout, a swipe). Every tap in it runs `keep`, at most once a second.
  Opened from the pill, it waits up to 3 s for the mode to reach `controls`.
- **Responses** go through `respond(ctx, item, response)`. A tapped line, banner or alarm disables its
  response button (Show stays enabled, except on the full screen) until the part of that notice's `hub`
  block the response changes does change (`attention` or `acknowledged` for `acknowledge`; `hidden` or
  `hidden_until` for `snooze`, `dismiss` and `restore`), the notice leaves or returns with a new `since`,
  the call is rejected, or 30 s pass;
  a rejected call and a timeout say so in the place for 6 s (`respond_failed`, `respond_timeout`).
- **`script.<p>_notice_open`** (field `page`, new in the package): only while the tablet shows the
  classic Ramka and `page` is among the `screens` of `sensor.<p>_screen`; it leaves the controls as
  `script.<p>_swipe_up` does (hold timer cancelled, the music face off, mode `ambient`) and calls
  `script.<p>_screen_show` with that page.
- The pill, the banner and the full screen carry `data-own-tap` and `data-own-swipe` (`corner-taps-card`
  leaves their taps alone). Modes `calendar` and `off` show neither pill nor banner, as the weather banner.

## The ambient top zone

The rule: every ambient screen (Climate, Air, Plants, Photos, Status, the music player and the HiFiSync
view) keeps a 48 px zone at its top, whether a notice shows or not, so nothing on the page moves when one
appears. The zone holds no control, reading or label of the page; imagery may fill it (the photo layer
and the HiFiSync view stay full screen). Its left half holds a quiet title, its right half the notice
pill. The calendar, the controls, the preview dashboard's frames and a dashboard whose gestures card has
no `zone` are unchanged.

- **One switch, one constant** (`cards/lib/ramka-zone.js`: `ZONE_H = 48`, `ZONE_PROP = --ramka-zone-h`,
  the window event `domosenso-ramka-zone`). `corner-taps-card`'s optional `zone: {entity, states}` (the
  dashboard renders `input_select.<p>_mode` / `[ambient]`, not in the preview) turns it on while the
  entity's state is among `states` on the card's dashboard: `--ramka-zone-h: 48px` on
  `document.documentElement`, and the view (`hui-sections-view`) marked `data-ramka-zone`. The view's
  `#ramka-tight` style adds the property to the container's top padding, and while the view is marked
  the first section (`ramka-gestures-section`: the weather banner, the warnings button, the notices card,
  the gestures card, none drawing in the grid) is floated out of the grid. Without the float that
  section's 16 px row and its 8 px gap pushed every ambient screen 24 px past the bottom; measured in
  Home Assistant 2026.9 before the zone (screens from 32 px, the document 744 px on a 720 px screen and
  824 px on 800). Property, mark and padding change in the hass update that switches the screens: in
  Home Assistant, sampled every animation frame across six mode switches, no frame showed the new
  sections with the old padding or the reverse.
- **The flexible card** of each ambient screen subtracts the zone in the template (`ambient_vh`:
  `calc(100dvh - var(--kiosk-header-height, var(--header-height, 0px)) - var(--ramka-zone-h, 0px) - N px)`);
  the calendar keeps its height. In the preview the heights are the frame's pixels, unchanged. Climate
  shares the zone: its rooms (`calc(... - var(--ramka-zone-h, 0px) / 2 - 464px)`) and its two charts
  (`line-style-card`'s `height: calc(248px - var(--ramka-zone-h, 0px) / 2)` with `rows: auto`, the inner
  `statistics-graph` keeping `rows: 4` so it fills that height) each give up 24 px; the clock card keeps
  its 3 rows. Taking all 48 px from the rooms shrank their type by 21 % (staging, 1100x720); shared, the
  smallest text there is 12.1 px (the humidity, seven rooms in two rows).

  | screen | flexible card | 1100x720 before, after | 1280x800 before, after |
  |---|---|---|---|
  | Climate | `rooms-card` | 256, 232 | 336, 312 |
  | Climate | the two charts | 248, 224 | 248, 224 |
  | Air | `air-card` | 448, 400 | 528, 480 |
  | Plants | `plants-card` | 704, 656 | 784, 736 |
  | Status | `status-card` | 704, 656 | 784, 736 |
  | Music (player) | `now-playing-card` | 448, 400 | 528, 480 |

  The screens now begin at 56 px and end 8 px above the bottom. With the awnings' wind heading up (56 px
  and its gap) they run 64 px past the bottom, as that heading always made them.
- **The title** (`publishZoneTitle(text | null, owner)`, the last published owner shown): drawn by
  `corner-taps-card` as one fixed element (`data-ramka-zone-title`: at the zone's top, 16 px in from its
  left edge, `ZONE_H` high, at most half the zone less 32 px, one line, ellipsis, 18 px,
  `--secondary-text-color`, taps pass through, z-index 7), shown while the zone is on and no notice banner
  covers it (`coverZone`, set by `notices-card` while its banner shows). Its text is written only when it
  changes. A card publishes through
  `watchZoneTitle`: while the zone is on and the card is laid out (a hidden section has no client
  rects; a ResizeObserver on the card says when that changes, no polling), and clears its title when it
  leaves or hides. Each card's key `zone_title`, rendered on the dashboard only:

  | screen | card, `zone_title` | the title | leaves the card |
  |---|---|---|---|
  | Climate | the top `clock-weather-card`, `true` | the date | its date line |
  | Air | `air-card`, the room's `label` (also for one room with a label) | the room | its title row; the tiles take both rows |
  | Plants | `plants-card`, the page's name | "Plants · 2 / 3 · to tend: 1": the page only with more than one, the count only when it is not 0; over "no plants" the bare name | the strip's page counter and counts; its dots stay, each plant's state and the page's place |
  | Status, Photos, music | none | none | |

  Without the zone (the property absent) every card renders exactly as before; the tests pin it.
- **The pill** sits in the right half (the places' table above). The notice banner, 72 px from the
  page's top, covers the zone in kiosk mode; outside it (Home Assistant's header above the view) it would
  not reach the zone's lower part, so while it shows the zone's title and the weather banner are hidden
  (`coverZone`), in and out of kiosk mode; the pill already is.
- **The left half is one row**: the title first, then the weather banner (legacy and `beside`) in what
  is left of the half; neither is ever dropped. While the banner shows it holds the half
  (`holdZoneLeft`): the title is then capped at 40 % of the half (`TITLE_SHARE`; the warning outranks the
  decorative title: with the longest title at 1100 px the banner keeps over 150 px of its text) and the
  banner gets the rest, at least its icon (`BANNER_MIN`, 64 px). The right edge of whatever lies in the
  left half is reported with `reportLeftEnd(owner, px)`; the furthest one is put on the root as
  `--ramka-zone-title-end`, where the banner starts, 16 px after it, 4 px below the zone's top, 40 px high,
  its text 20 px and ending in an ellipsis. `corner-taps-card` reads the title's edge when the title's
  text, its maximum width or the zone's box changes (in its zone event handler, so at most once per such
  change) and from a ResizeObserver on the title (its width: the font arrives); a hass update that changes
  none of these reads no layout. The HiFiSync view reports its group's edge (below). Without the zone the
  banner stays at 16 px. `replaced` keeps it hidden.
- **The zone's box.** Outside kiosk mode Home Assistant's header and a docked sidebar move the view, and
  the zone is the view's top padding. `corner-taps-card` measures the view's box when the zone turns on or
  the view is rebuilt, when the view resizes (a ResizeObserver), when the window does, and on every
  `location-changed` / `popstate` and again in the next animation frame (the header can appear with a
  navigation and move the view only vertically, which the ResizeObserver does not see, and Home Assistant
  renders it after the event); never on a hass update. It puts the box on
  the root: `--ramka-zone-x`, `--ramka-zone-y`, `--ramka-zone-w`, `--ramka-zone-r`. The title, the pill and
  the weather banner place themselves with them (left and right edges 16 px in, top at the zone's top,
  each at most half the zone less 32 px); without them they fall back to the page's corners. The notice
  banner and the full screen still cover from the very top of the page: outside kiosk mode they cover
  Home Assistant's header while they show, as they do today.
- **The HiFiSync view's header** (`cards/lib/hifisync-context.js`, shared with Ramka NG). With the zone
  (the view's host on the classic page's own window carries `data-zone` while `--ramka-zone-h` is set) the
  page name follows the product name in the zone's left half as one group, "HiFiSync · System", at most
  the left half wide, the page name ending in an ellipsis. It never moves: not for the pill (the right half
  is the pill's), not for the weather banner, which starts after the group (its edge reported through
  `reportLeftEnd`, read when the zone changes and from a ResizeObserver on the group, never per update).
  The group's centre lies on the zone's centre line (`--ramka-zone-y` + 24 px), level with the pill and
  the weather banner, in and out of kiosk mode (the view covers Home Assistant's header); the header's
  height and its bottom line stay as they were.
  Before, its page name moved with the pill (x 1008 without, 791 with one, 506 with the longest, staging
  at 1100 px) and the weather banner lay on the logo. Without the zone (NG, a classic dashboard without
  `zone`) the header is exactly as before; every zone rule is under `:host([data-zone])` and a test pins
  the rest against the pre-zone stylesheet, rule by rule.
- **The player** (`now-playing-card`). With the zone (`data-zone` on its host, as the other cards) its
  padding above and below the rows is the side padding, the art centred in the card's height, and its
  wave strip gives way first when the rows need more height than the card has. Without the zone the card
  is exactly as before (a test pins its stylesheet).
- **The pill's box on the page.** While the pill shows, `notices-card` publishes `--ramka-notice-pill-w`
  (its width, its 16 px right margin and a 12 px gap) and `--ramka-notice-pill-h` (its bottom edge and the
  gap) on the document root, measured again when the pill's box changes size (a ResizeObserver), with the
  window event `domosenso-notice-pill`. Its one reader is the HiFiSync header without the zone (a classic
  dashboard with the hub but no `zone`): it pads its right side by at least `--ramka-notice-pill-w`. With
  the zone nothing in the catalog reads it; it stays published, a documented contract.

## Sound and wake

- **Sound** (full screen only): `TimerBrowserSound`, the timer alarm's three beeps every 1.2 s, played in
  runs of 300 s for as long as the full screen shows and the page is visible; it stops when the alarm is
  acknowledged or ends. The page has one sound, shared by its notices cards (a rebuilt dashboard's new
  card and the old one) and closed when the last of them leaves. Its audio context is unlocked by the
  page's first touch after a load, by any touch of the full screen, and at once when a card connects on
  a page already touched (`navigator.userActivation.hasBeenActive`: a rebuilt dashboard plays without a
  new touch); while it is locked the full screen says "Sound is off on this screen. Touch it to turn the
  sound on." With the timer's alarm ringing too, both sound.
- **What a browser cannot do:** play before the first touch after a page load (a reload after a deploy
  leaves the screen silent until touched); play in a hidden page; choose the alarm volume stream; wake a
  sleeping screen. To check on a device: sound after a reload without a touch in the Companion app's
  WebView and in Frame's; that an `interrupt` and an `alarm` light a dark screen; that an alarm keeps it lit.
- **Wake** (package): `sensor.<p>_notice_demand`, state `none`, `interrupt` or `alarm`, the highest
  `hub.attention` among the hub's notices with `hub.hidden` false, attributes `component: ramka` and
  `count` (those at `interrupt` or above). Automation `<p>_notice_wake`: when the state rises or `count`
  grows, while the tablet shows the classic Ramka, mode `off` becomes `ambient` and
  `script.<p>_screen_on` runs. From `none` only when `none` had lasted 10 s (`NOTICE_SETTLED_S`, the
  previous state's `last_changed`): a template reload re-creates the sensor, which reads `none` for a
  moment and rises again, and wakes nothing; a new notice within 10 s of the last one leaving does not
  wake either. It sleeps the screen again with `<p>_presence_off`'s steps when nobody has been present for
  `off_delay_s` at the end of that delay (a radar that is `unavailable` or `unknown` counts as nobody),
  the mode is not `controls` and the state is not `alarm`. `<p>_presence_off` does not sleep the screen while the state is `alarm`,
  and runs when it leaves `alarm` with nobody present. A banner does not hold the screen: it is there at
  the next wake. Without the hub the sensor is `none` and nothing changes.

## Without the hub, and the per-family rule

- **A hub outage during an alarm**: while the hub entity's state is `unavailable` or `unknown` and an
  unacknowledged alarm was on the full screen, the full screen stays with "data out of date" and its sound
  goes on; Show is not offered, and Acknowledge sends nothing and hides it on this screen until the hub is
  available again, when the hub's list decides afresh. Nothing else is kept through an outage. The
  demand sensor keeps its last state through the outage with no time limit: under an alarm the screen
  stays lit until the hub returns, Home Assistant restarts or the template entities reload, also after
  Acknowledge on that screen.
- **Not hub mode** (the hub entity, a numeric `kinds_index` or the strings missing): `notices-card` draws
  nothing (but for the outage rule above); `weather-banner-card` and `weather-warnings-card` are as today (`weatherPlace` `legacy`).
- **Hub mode, `weather` in the strings** (`replaced`): the weather banner draws nothing and the warnings
  button is hidden; its list opens only by Details.
- **Hub mode, no `weather` entry** (`beside`; SPEC-078's per-family rule): the weather banner stays in the
  zone's left half (4 px from the top, 40 px high; each of it and the pill at most half the screen less
  32 px wide, so at least 32 px lie between them), under the notice banner when one shows; without the
  zone it stays at 16 px, as before; the warnings
  button stays, 72 px from the right edge, left of the notices button (compact, 44 px, as everywhere). Both weather cards get the keys `notices` and `notices_strings` to decide this; the preview
  dashboard renders neither those keys nor `notices-card` and is unchanged.

## Layers

Body layers beat everything inside the dashboard; among themselves the z-index decides. The table is
`cards/lib/layers.js`; a test pins the other cards' literals to it. Each pair that can meet follows.

| layer | where | z-index | shown |
|---|---|---|---|
| the ambient page, the controls, the calendar | dashboard | | by mode |
| notices button, weather warnings button | dashboard, fixed | 6 | controls |
| weather warnings list | dashboard, fixed | 9000 | controls, open |
| music view, its tabs | body | 9800, 9801 | ambient, playing |
| the zone's title (left half of the zone) | body | 7 | ambient, the zone on |
| weather banner (the zone's left half) | body | 9850 | ambient; `legacy` and `beside` |
| notice pill (the zone's right half), notice banner (full width, top) (`data-ramka-notices="top"`) | body | 9860 | ambient |
| notice centre (`data-ramka-notices="centre"`) | body | 9870 | controls, open |
| timer pill and sound button, timer alarm | body | 9900 | pill not on the controls; alarm everywhere |
| the tap shield, the pause corner | body | 9998, 9999 | up to 3 s after a tap that opens the controls; ambient |
| notice full screen (`data-ramka-notices="alarm"`) | body | 10010 | everywhere |

- pill or notice banner over the music view and its tabs: above them; the banner covers the top 72 px.
- pill and notice banner: never both; the banner carries the count. With the weather banner they meet
  only in `beside`: the pill in the zone's right half and the weather banner in its left half stand apart
  (at least 32 px at their longest); the notice banner covers the weather banner.
- pill and the zone's title: each in its half; the weather banner follows the title in the left half;
  the notice banner covers all three, by design.
- pill and the ambient pages: the page starts below the zone; only the HiFiSync header and the photo
  layer reach into it, the header keeping its page name left of the pill.
- pill and the notices button, the weather warnings button (all top right): never both; the pill is the
  ambient pages', the buttons the controls'.
- pill or notice banner and the timer pill: top against bottom left; no overlap at 1024 px width and up.
- timer alarm over the pill, the notice banner and the centre: it hides them; they return when it ends.
- centre over the controls, both buttons and the plan: it hides them. The timer's sound button (bottom
  left) stays above the centre, so the centre keeps its last 72 px free of lines.
- centre and the weather warnings list: never both; Details closes the centre first. The list hides both
  buttons, as it hides the warnings button today.
- centre and the tap shield: a tap on the pill raises no shield (`data-own-tap`); a tap on the page does,
  and the centre is not open then.
- full screen over the timer alarm, the shield, the pause corner, the centre and every page: it hides
  them all and takes every touch. Acknowledged, it gives way to the timer alarm when that still rings.
- Home Assistant's dialogs open under every body layer: Show closes the centre before the page changes.

## Texts

Notice texts come from the hub's strings file. The card's own are `card.notices.*` in `en`, `de`, `pl`:
`centre`, `alerts`, `notices_count`, `active`, `quiet`, `hidden`, `none`, `later`, `ok`, `dismiss`, `restore`, `acknowledge`,
`open`, `details`, `close`, `since`, `until`, `until_end`, `stale`, `respond_failed`, `respond_timeout`,
`sound_off`, `page.{climate,air,plants,photos,status}`. German is Swiss Standard German. Polish puts a
name or a number after a colon, so no form depends on gender or case: „Pokaż: {page}", „Alerty:
{count}", „Powiadomienia: {count}", as the Ramka's „Otwarte: {name}".

## Artifacts and layers

| Artifact | Layer | Rendered when |
|---|---|---|
| `cards/lib/notices.js`, `cards/lib/notices-classic.js`, `cards/lib/notices-centre.js`, `cards/lib/layers.js`, `cards/lib/notice-pill.js`, `cards/lib/ramka-zone.js`, `cards/notices-card.js` | managed | the home installs `ramka` |
| `corner-taps-card` (`zone`), `clock-weather-card`, `air-card`, `plants-card` (`zone_title`), `cards/lib/hifisync-context.js` (room for the pill) | managed | the home installs `ramka` |
| the dashboard's `zone`, `zone_title` and flexible heights less `var(--ramka-zone-h, 0px)`; the golden fixtures `tests/fixtures/ramka_golden/dashboard.{en,de,pl}.yaml` (and the preview's comments only) | managed | the dashboard, not the preview |
| `weather-banner-card`, `weather-warnings-card`: keys `notices`, `notices_strings` | managed | the dashboard, not the preview |
| `script.<p>_notice_open`, `sensor.<p>_notice_demand`, automation `<p>_notice_wake`, the two changes to `<p>_presence_off` | managed | the home installs `ramka` |
| `card.notices.*` translations | catalog | always |
| the hub's `restore`, `responses` and acknowledgement rule; `weather.warning` revision 2 | managed | the home installs `notices`, `weather` |
| `cards/testing/notices-harness.html`, `cards/testing/zone-pages-harness.html` and the `classic-*`, `zone-*` cases of `tools/ramka_ng_browser_check.mjs` | catalog | always |

## Compatibility and versions

For a home without the hub the notice surfaces are additive (its dashboard gains one card that draws
nothing), but every home's ambient screens change with the ambient top zone: each flexible card is 48 px
shorter and the screens get the zone's title. Versions, each with
an `UPGRADE.md` heading, a section in `docs/UPGRADE_NOTES.md` and rows in `docs/COMPATIBILITY.md`:

| component | version | contract change |
|---|---|---|
| `ramka` | 0.42.0 (0.41.0, the NG release, is released) | `custom:notices-card` and its keys; the two weather cards' keys; `script.<p>_notice_open`; `sensor.<p>_notice_demand`; the page-level properties `--ramka-notice-pill-w`, `--ramka-notice-pill-h` and the window event `domosenso-notice-pill` (below); the ambient top zone: `corner-taps-card`'s `zone`, the cards' `zone_title`, the property `--ramka-zone-h` and the window event `domosenso-ramka-zone` |
| `notices` | 0.2.0 | response `restore`; attribute `responses`; `acknowledge` lowers an alarm to `interrupt` first |
| `weather` | 0.5.0 | `weather.warning` revision 2: ceiling `interrupt`, a red warning interrupts |

Stability: the card's and the weather cards' config keys STABLE; `script.<p>_notice_open`,
`sensor.<p>_notice_demand` and the hub's attributes ADDITIVE-ONLY; the response enumeration stays STABLE,
one value added. The pill's and the zone's page-level properties and events are ADDITIVE-ONLY: a card
may read them, with a fallback, and they keep their meaning. With a hub of 0.1.0 Show again is not offered and an acknowledged alarm becomes the pill.

## Verification

- **Unit** (`node --test`): the shared module through NG's unchanged suites and its own
  (`ladder`, `canRestore`, `weatherPlace`); each place's rule per hub state; the centre's buttons per
  line; busy and failure; the weather cards in `legacy`, `beside`, `replaced`; `layers.test.mjs`.
- **Hub and producers** (pytest, the harness of `tests/test_notices_hub.py` and
  `tests/test_weather_render.py`): `restore` after `dismiss` and after `snooze`, strikes unchanged, the
  levels after one and two acknowledgements, a red warning at `interrupt`; `tools/notices-hub-check.py`
  in a running Home Assistant: dismiss, restore, the alarm's two steps.
- **Render** (pytest, `tools/ha-check.sh ramka`): the card and its keys in every language's dashboard
  and not in the preview; the package's script, sensor and automations.
- **Browser, in the catalog.** The classic Ramka has no browser check of its own; only NG has one.
  `tools/ramka_ng_browser_check.mjs` gains cases on a second harness, `cards/testing/notices-harness.html`:
  the real `notices-card`, `timer-status-card` and the two weather cards over a fake hass, and a stand-in
  for the music view at its z-index. Cases `classic-<state>` at 1100x720 and 1280x800: `none`, `one`,
  `many`, `button-none`, `centre`, `centre-hidden`, `centre-pl`, `centre-long`, `centre-long-end`, `banner`,
  `banner-music`, `alarm`, `alarm-timer`, `alarm-acked`, `alarm-outage`, `beside`, `beside-banner`,
  `beside-controls`, `legacy`. Each fails when the element the case names is not the topmost at its centre
  point, the pill covers the page title's stand-in (top left) or shows on the controls, the notice banner
  does not cover it, the pill and the weather banner overlap or stand less than 16 px apart at their
  longest, the weather banner is not 4 px down and 40 px high in the zone (`beside`; the title beside it is
  the zone cases'), the weather banner shows under the notice banner (`beside-banner`), a text is cut without an ellipsis, a button is under 44 px, the pill or the banner is not opaque,
  the notices button is not 44 px wide, or the centre's Close is not topmost at rest and scrolled to the
  end, or its scroll cue is wrong. The centre's screenshots are at rest (`centre-long-end`: at the end).
  Cases `zone-<page>-<kind>` on a third harness, `cards/testing/zone-pages-harness.html`, at the same two
  sizes: a stand-in for Home Assistant's sections view (the shadow roots `corner-taps-card` walks, its
  classes and padding) with the dashboard's gestures section (the real `weather-banner-card`,
  `notices-card` and `corner-taps-card` with `zone`) and each ambient screen's sections at their template
  heights, the real cards (`clock-weather-card`, `air-card`, `plants-card`, `status-card`,
  `photo-frame-card`, `now-playing-card`, `rooms-card` with seven rooms in five columns, the HiFiSync
  view) and stand-ins for the charts and the mains. Pages `climate`, `air`, `plants`, `status`, `photos`, `now-playing`, `music` with no notice, one
  and the longest; `climate` and `plants` without the hub; `air` and `plants` with the legacy weather
  banner; `calendar` and `controls`; `climate` and `plants` with a gestures card without `zone` (`off`).
  The scene loads with no notice, the page's boxes are measured, the notice arrives, and they are measured
  again. Each fails when the property or the view's mark is on where the zone must not be or off where it
  must, a page box lies in the zone, passes the bottom or moved with the notice, the document is taller
  than the screen, the page does not start at 56 px with the zone and 32 px without it (as before) or does
  not end 8 px above the bottom, the title is wrong for the page or outside the left half, the clock's
  date line still shows in the zone, the pill's face is not 40 px high 4 px down 16 px off the right edge
  in the right half, its touch target not the zone's 48 px, the longest not at its max width, the title
  and the pill meet, the weather banner is not 40 px high 4 px down in the left half, or a HiFiSync header
  label lies under the pill; an element of a card with its own text, an icon or a control (through
  shadow roots; imagery excepted, the photo's caption included) lies in the zone; with the weather banner
  (`weather`, `header`: the longest title and banner) the title and the banner are not both shown in the
  left half, at least 16 px apart; on `now-playing` a part of the playing track (title, artist, album,
  wave, progress, times, volume, art) lies outside its card, over another, or is cut off, or its last row
  (the source row with a notice, the volume row without) ends less than the card's side padding above its
  bottom, or the art is not centred in the card's height (400 and 480 px high); with `weather` the banner keeps less than 150 px of its text; on `climate`
  (landscape, 1100 px and wider) the rooms card's smallest text is below 12 px; on `music` the HiFiSync page
  name is not after the product name in the left half or moves when the pill is taken away, the group's
  centre is more than 2 px off the zone's centre line, the pill's or the weather banner's, and with the
  weather banner (`music-weather`, `music-header`) the banner lies on the logo, the product name or the
  page name.
  `header` shows Home Assistant's header (56 px) and a docked sidebar (256 px) as stand-ins: the title, the
  banner and the pill must lie in the zone's box below and beside them; `header-banner` adds a notice
  banner, under which the title and the weather banner must be hidden. Cases `zone-resize-{climate,air,plants,music}-{shrink,grow}`
  turn the viewport with the longest pill up (1280x800 to 800x1280 and back) in one Chrome driven over
  the DevTools protocol, since `--dump-dom` renders no frames and so runs no ResizeObserver; the checks
  run at both sizes: the zone and the flexible card follow. Each DevTools step has a timeout
  and each case a deadline; a closed socket, an exited Chrome or a command's error reply fails the case,
  and the runner kills its Chrome when the case ends, exits or is interrupted.
- **Staging, in a real home** (`docs/HOME_STAGING.md`, "Screen changes"), before the pull request, the
  scenes committed in that home's repository: no notice; one; several; the centre open; the centre with
  hidden lines; the banner; the banner with the real music view; the alarm; the alarm over the ringing
  timer; the alarm acknowledged; the hub without the weather producer. Every layer on each screen is
  checked. The ambient top zone has a scene per ambient screen with and without a notice: nothing of
  the page in the zone, the title and the pill in their halves, the page's boxes the same in both.
- **Device**, after staging: the three checks under *Sound and wake*. **Both installations of a home**
  (the server with the web app, the standalone tablet) are assessed; a gap goes into its rollout record.

## Out of scope

- Executing an `act` action from a surface; an `answer`. Changing the hub's strikes rule.
- Ramka NG gaining a banner or an alarm. The Frame app's native side (sound, the alarm stream, a wake).
- `presented` receipts: the classic Ramka sends none, so the daily cap does not count its banners
  (a stated limit). The preview dashboard. A producer of an `alarm` kind.
- The Ramka's own three kinds in a home without `ng`: `sensor.ramka_notices` is empty there (SPEC-078).

## Deviations from the owner's brief

1. The banner's button is OK and sends `acknowledge`: `snooze` would hide the notice for 15 minutes, not lower it.
2. "Acknowledge lowers the alarm to the banner" needs the hub's change to one level per acknowledgement.
3. Show again is a new response, `restore`; the strikes stay as counted. `responses` keeps it from a 0.1.0 hub.
4. A red warning at `interrupt` raises the kind's ceiling: `weather.warning` revision 2, `weather` 0.5.0.
5. The classic Ramka had no browser check: a second harness and `classic-*` cases in NG's runner stand in.
6. The centre closes on the controls' idle timeout (it lives in mode `controls`), not on a timer of its own.
7. No `presented` receipts: the cap would lower the banner just presented, so the cap does not count them.
8. No `alarm` kind exists and none is invented; fixtures, the harness and a staging stub prove the full screen.

## Open questions

None.
