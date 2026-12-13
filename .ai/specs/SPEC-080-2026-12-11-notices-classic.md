# SPEC-080: The classic Ramka as a surface of the notices hub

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
without the hub sees the classic Ramka exactly as today.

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
| **Pill** | mode `ambient`, `ladder.banner` empty, `ladder.pill` not empty | top right (`top: 16px; right: 16px`, at most half the screen less 32 px, growing leftwards, the text ending in an ellipsis), clear of the page's title at the top left; opaque black, outline and icon in the severity colour (several: the highest): one notice, its icon and short text; several, "N alerts", or, when all are `info`, the info icon and "N notices"; while it shows, its box is published to the page (below) | runs `keep` and opens the centre |
| **Button** | mode `controls` (not on the plan) | top right, always compact (44 px): a bell with the count of active notices as a badge, in the alert colour; grey without a count when there is none; its accessible name "Notices" and the count | opens the centre |
| **Centre** | open and mode `controls` | full screen: Needs attention, Quiet, Hidden (`centreParts`), an empty part left out, "Nothing needs attention" when all are empty | below |
| **Banner** | mode `ambient`, `ladder.banner` not empty | full width at the top, opaque black, over the page: the first such notice's icon, title and body; "+N" for the other active notices | OK: `acknowledge`; Show: `open`; the text or "+N": as the pill |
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
- **The pill at the top right**: on a real dashboard the ambient pages carry their title at the top left,
  and the pill there covered it once its background became opaque. The pill shows only on the ambient
  pages, the notices button and the weather warnings button (also top right) only on the controls, so they
  never meet. A home that sets `corner-taps-card`'s optional `right` (the Ramka's own dashboard sets none)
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

### The pill's box on the page

The pill draws over whatever an ambient page has in its top right corner. While it shows, `notices-card`
publishes its box as two CSS custom properties on `document.documentElement` (`cards/lib/notice-pill.js`):

| property | value |
|---|---|
| `--ramka-notice-pill-w` | the pill's rendered width, its 16 px right margin and a 12 px gap, in px: how far from the screen's right edge it reaches |
| `--ramka-notice-pill-h` | its bottom edge and the 12 px gap, in px |

Both are absent while no pill shows: no hub, the notice banner instead, the controls, another card owning
the layers, the card gone. They are measured when the pill's icon, text or visibility changes, and again
whenever the pill's box changes size (a ResizeObserver on the pill while it shows: the viewport turns or
resizes, so `max-width` changes, or the web font arrives); never on a hass update alone. Each change raises
the window event `domosenso-notice-pill`. This is part of
the contract for any card on an ambient page: a card with labels in that corner reserves room in the one
row that reaches into the box and nowhere else, and reads the properties with a fallback, so without a
pill it renders exactly as before. `clearOfPill(host, row)` marks a card (`data-pill-clear`, with the
overlap as `--pill-clear-x`, `--pill-clear-y`) while that row's own box reaches under the pill; a row lower
on its page is never marked. The cards that do:

| page, row | reserve | why |
|---|---|---|
| Climate, `clock-weather-card` (the forecast) | the forecast starts below the box; its days keep their width and place and shrink in height only, as large as the height left allows, the text at least 12 px, the icon taking the rest, the high and the low 5 px apart; nothing grows; the time and the current weather keep their size and place, and only when the current weather would reach under the box do they pack to the left and shrink to end left of it | the forecast needs the card's full width; shrinking the whole row sideways for the longest pill would set the day names under 12 px |
| Plants, `plants-card` (the list's header) | the header starts below the box; on a page with empty row tracks (a last page with fewer plants) the header and the rows move down into them and keep their height as far as they can take the drop, and the rows share only the rest; a full page shares all of it. The tracks follow from the card's height and the rows per page alone (cqh), never from a measured row, so they hold on the first layout with the pill up, after a tile page turns into a list and after a resize | padding the header sideways would misalign its columns with the rows |
| Plants, `plants-card` (a tile page, the default view) | the grid of tiles starts below the box | every tile keeps one size and the rows stay aligned; reserving room in the top-right tile alone would make it unlike its neighbours |
| Music, `now-playing-card` (title, artist, album) | the block starts below the box; the free space between the blocks takes the drop first and the wave strip gives up only the rest; squeezed below half of its own height (14cqh) the strip is hidden, since its waves would read as a flat line | a long title runs to the right edge; a sideways reserve beside the longest pill would leave the title a few words |
| Air, `air-card` (the tiles) | the grid of tiles starts below the box | the top-right tile's name sits under the pill; as on the Plants tile page, the tiles stay equal |
| Music, the HiFiSync view's header (`cards/lib/hifisync-context.js`) | the header's right padding is at least `--ramka-notice-pill-w` | the view always fills the screen, so its header is always in the corner; CSS alone, the same padding without a pill |

The status page is left as it is: its right column's first tile touches the pill's box by its border, no
label is under it. The photo page (its caption is at the bottom left) and the HiFiSync Room page, also
showing "data out of date", have nothing under the pill; their browser cases guard that.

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
- **Hub mode, no `weather` entry** (`beside`; SPEC-078's per-family rule): the weather banner stays at the top
  left, 72 px from the top, clear of the page title, with no notice or beside the pill (top right; each at
  most half the screen less 32 px wide, so at least 32 px lie between them), 96 px under the notice banner;
  without the hub (`legacy`) it stays at 16 px, as before the hub; the warnings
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
| weather banner (top left) | body | 9850 | ambient; `legacy` and `beside` |
| notice pill (top right), notice banner (full width, top) (`data-ramka-notices="top"`) | body | 9860 | ambient |
| notice centre (`data-ramka-notices="centre"`) | body | 9870 | controls, open |
| timer pill and sound button, timer alarm | body | 9900 | pill not on the controls; alarm everywhere |
| the tap shield, the pause corner | body | 9998, 9999 | up to 3 s after a tap that opens the controls; ambient |
| notice full screen (`data-ramka-notices="alarm"`) | body | 10010 | everywhere |

- pill or notice banner over the music view and its tabs: above them; the banner covers the top 72 px.
- pill and notice banner: never both; the banner carries the count. With the weather banner they meet
  only in `beside`: the pill at the top right and the weather banner at the top left (72 px, clear of the
  page title) stand apart (at least 32 px at their longest); under the notice banner the weather banner
  moves down to 96 px.
- pill and the page's title (top left): the pill leaves it alone, so does the weather banner in `beside`;
  the notice banner covers it, by design.
- pill and the ambient pages' labels in the top right corner: the cards keep them clear of the pill's
  published box (above, "The pill's box on the page").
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
| `cards/lib/notices.js`, `cards/lib/notices-classic.js`, `cards/lib/notices-centre.js`, `cards/lib/layers.js`, `cards/lib/notice-pill.js`, `cards/notices-card.js` | managed | the home installs `ramka` |
| `clock-weather-card`, `plants-card`, `cards/lib/hifisync-context.js`: room for the pill | managed | the home installs `ramka` |
| `weather-banner-card`, `weather-warnings-card`: keys `notices`, `notices_strings` | managed | the dashboard, not the preview |
| `script.<p>_notice_open`, `sensor.<p>_notice_demand`, automation `<p>_notice_wake`, the two changes to `<p>_presence_off` | managed | the home installs `ramka` |
| `card.notices.*` translations | catalog | always |
| the hub's `restore`, `responses` and acknowledgement rule; `weather.warning` revision 2 | managed | the home installs `notices`, `weather` |
| `cards/testing/notices-harness.html`, `cards/testing/pill-pages-harness.html` and the `classic-*`, `pill-*` cases of `tools/ramka_ng_browser_check.mjs` | catalog | always |

## Compatibility and versions

Additive for a home without the hub: its dashboard gains one card that draws nothing. Versions, each with
an `UPGRADE.md` heading, a section in `docs/UPGRADE_NOTES.md` and rows in `docs/COMPATIBILITY.md`:

| component | version | contract change |
|---|---|---|
| `ramka` | 0.42.0 (0.41.0, the NG release, is released) | `custom:notices-card` and its keys; the two weather cards' keys; `script.<p>_notice_open`; `sensor.<p>_notice_demand`; the page-level properties `--ramka-notice-pill-w`, `--ramka-notice-pill-h` and the window event `domosenso-notice-pill` (below) |
| `notices` | 0.2.0 | response `restore`; attribute `responses`; `acknowledge` lowers an alarm to `interrupt` first |
| `weather` | 0.5.0 | `weather.warning` revision 2: ceiling `interrupt`, a red warning interrupts |

Stability: the card's and the weather cards' config keys STABLE; `script.<p>_notice_open`,
`sensor.<p>_notice_demand` and the hub's attributes ADDITIVE-ONLY; the response enumeration stays STABLE,
one value added. The pill's page-level properties and event are ADDITIVE-ONLY: a card may read them, with
a fallback, and they keep their meaning. With a hub of 0.1.0 Show again is not offered and an acknowledged alarm becomes the pill.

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
  longest, or the weather banner is not at 72 px or covers the page title (`beside`), a text is cut without an ellipsis, a button is under 44 px, the pill or the banner is not opaque,
  the notices button is not 44 px wide, or the centre's Close is not topmost at rest and scrolled to the
  end, or its scroll cue is wrong. The centre's screenshots are at rest (`centre-long-end`: at the end).
  Cases `pill-<page>-<pill>` on a third harness, `cards/testing/pill-pages-harness.html`, at the same two
  sizes: the real `clock-weather-card` (at the top, and 300 px down: `climate-low`; a twin lower on the
  page is the reference for size and place), `plants-card` on a list page, on a last list page with room
  (`plants-few`, a twin below the screen the reference for the rows' height), on a full list page
  (`plants-full`) and on a tile page (each list page reached from a tile page with the pill up), `now-playing-card`, `air-card`, `photo-frame-card`, and the HiFiSync
  view's System page and Room page (data out of date) under the real `notices-card`, with no pill, one, the
  longest (`max-width`) and without the hub (`legacy`). Each fails when the pill's box is published
  without a pill or missing with one, a card reserves room it does not need (no pill, lower on its page)
  or not where it does, the published box differs from the pill's real one, a label of the page lies under
  the pill, is not topmost, is cut off without an ellipsis or is set under 12 px, a forecast day's high
  and low stand less than 5 px apart under the pill (2 px without it), a list row is not the twin's height
  on the last page, ends below the list, leaves an empty band under a full page or drifts from the header,
  a list photo's shape differs from the twin's, or the music page's wave strip is under half its own
  height without being hidden. Cases `pill-resize-{climate,music,plants-few,plants-full}-{shrink,grow}`
  turn the viewport with the longest pill up (1280x800 to 800x1280 and back; the plants list opened
  directly on its page) in one Chrome driven over the DevTools protocol, since `--dump-dom` renders no
  frames and so runs no ResizeObserver; the checks run at both sizes. Each DevTools step has a timeout
  and each case a deadline; a closed socket, an exited Chrome or a command's error reply fails the case,
  and the runner kills its Chrome when the case ends, exits or is interrupted.
- **Staging, in a real home** (`docs/HOME_STAGING.md`, "Screen changes"), before the pull request, the
  scenes committed in that home's repository: no notice; one; several; the centre open; the centre with
  hidden lines; the banner; the banner with the real music view; the alarm; the alarm over the ringing
  timer; the alarm acknowledged; the hub without the weather producer. Every layer on each screen is
  checked, and on every ambient page the page's title and the labels in the top right corner (the
  Climate forecast, the Plants list header and tiles, the music page's title, the Air tiles, the music
  view's header) stay clear of the pill.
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
