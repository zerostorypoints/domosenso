# Ramka Next: design

Date: 2026-12-07. Status: draft for the maintainer's approval. Design source: the v13 prototype and
its design system on the `design/ramka-redesign` branch (PR #418),
`docs/design/ramka-redesign/v13-modes/{prototype.html,DESIGN-SYSTEM.md}`, which build on
`v12-unified/DESIGN-SYSTEM.md`.

"Ramka Next" is a working name (my call); the product name can change before release.

## Intent

Ramka today (0.36.0) is a Lovelace dashboard rendered per home, with ~25 custom cards, a package of
helpers, scripts and automations, a settings dashboard and a preview. It works and is in daily use.
The redesign (v13) makes it premium, modern and unified: one design system, two modes (Ambient, read
from where you are; Dashboard, for a person at the screen), cards that keep their subject, one voice
for attention, and the same Dashboard on a wall Ramka, a wall panel and an iPad.

Ramka Next is a **second implementation of the Ramka's frontend, next to today's**, inside the same
component. Today's Ramka is not retired. Each screen chooses which implementation it shows, and can
switch back. In the maintainer's home the wall Ramka stays mostly passive (Ambient across the room)
and the iPad is where interaction happens.

## Goals

1. Every feature of today's Ramka has a place in Ramka Next (parity; nothing is retired). The delta
   is listed under *Parity map*.
2. v13's design system implemented once, in code: tokens, shell, card anatomy, type scale, colour
   roles, motion rules.
3. Several screens per home, each with its own settings: placement, back to Ambient, approach,
   rotation, chosen devices, theme, typeface.
4. Opt-in: a home that does not enable it sees no change; enabling it changes nothing on a screen
   until that screen is switched.
5. Reusable building blocks: widgets that take a small data interface, so they could later be
   registered in Frame Studio; existing `cards/lib` logic reused, not copied.
6. Maintainable: plain ES modules, no build step (as today), node tests per module, browser
   screenshots per page, i18n en/de/pl through the existing translations.

## Non-goals

- Retiring or changing today's dashboard, its frozen entities or its behaviour.
- Frame Studio integration now (kept possible, see *Reuse*).
- A visual editor; layouts come from the design system and inputs, as today.
- New hardware support beyond what today's Ramka and the iPad's Companion app give.

## Anti-goals (a failure even if it works)

- The two implementations fighting over one screen (both reacting to the same mode helper).
- A design that drifts: colours, sizes or headers defined per widget instead of by the tokens.
- Ambient that switches anything, or opening Controls that switches anything.
- A home that did not opt in sees a new helper, dashboard or behaviour it did not ask for. (My call:
  the `next/` files are installed and `app.js` is registered in every home, unused until a dashboard
  places the card; conditional artifacts would be a cross-cutting change to the `domosenso` tool.)
- Feature loss on a screen that moves to Ramka Next.

## Constraints

- Catalog rules: component inputs typed in `component.yaml`; frozen and stable entities are
  contracts (`provides.entities`); a contract change needs a spec in `.ai/specs`; translations en,
  de, pl; no home-specific names in the catalog; releases and version bumps are the maintainer's
  call.
- Home Assistant 2026.9.2, container install; Lovelace YAML dashboards; resources are modules under
  `www/domosenso/ramka/<version>/`; the 31-day `/local/` cache is why each version has its own
  directory.
- **Landscape and portrait (decided by the maintainer).** Every page and Ambient has a landscape and
  a portrait layout from the first release: an iPad in the hand is often upright. Sizes to support:
  1100×720 and 1280×800 landscape tablets, 1180×820 iPad landscape and 820×1180 portrait.
- Android tablet with Companion or the Frame app: wake by `command_launch_app`, reload through
  `input_button.<prefix>_reload`; `command_webview` opens a new hidden copy, so it is not used.
- iPad with the iOS Companion app: no radar, no screen commands; battery state is available.
- The kiosk user is not an admin; settings it writes must be helpers a non-admin may change.
- Ramka's memory rule: every Ramka extension also updates the Ramka settings dashboard; settings
  live in Home Assistant.

## Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | Lovelace-native: a second dashboard template, one view per page, restyled cards | close to today; but the rail and header repeat per view, view changes reload and flicker, modes, toasts, sheets and the pill spread over many cards; the design lives in many places | not chosen |
| **B** | **One app card on a panel view**: `ramka-app` owns the shell, routing, modes and gestures; pages and widgets are small modules on one token sheet; today's package and `cards/lib` underneath | matches v13 one to one; one place for the design; testable; larger JS and our own router; not editable in the UI editor (neither is today's) | **chosen by the maintainer** |
| C | Frame Studio: Classic v13 as a Studio template and widgets | the reviewer's direction, Studio editing, Android-native renderer; but needs the bridge, endpoints and mappings the home does not run, 2 s snapshots, a 12×12 grid and contract 2, and music, HiFiSync and sheets through the bridge | not now; kept open by *Reuse* |

## Architecture

```
component ramka (one package, one prefix)
├── today's frontend          dashboard.<lang>.yaml, cards/*.js        unchanged
├── shared backend            package.yaml: data sensors, scripts, wake, presence, photos, timers …
│                             + new: per-screen helpers, attention sensor, Next automations
└── Ramka Next frontend       ramka-next.<lang>.yaml: one panel view per screen
                              next/app.js  (custom:ramka-app, the only Lovelace resource it adds)
                              next/shell/  rail, header, pill, toasts, sheets, gestures, router
                              next/pages/  ambient-*, home, controls, climate, air, music, photos,
                                           plants, status, calendar, settings
                              next/widgets/ the cards' insides (hero value, room bars, chart, tile …)
                              next/tokens.css, next/fonts/ (Geist, OFL)
                              cards/lib/*  reused data logic
```

### The app card

- `custom:ramka-app` on a `panel: true` view, one view per screen: `/ramka-next-<lang>/<screen>`.
  The card's config is rendered by Jinja from the same inputs today's dashboard uses (entities,
  rooms, covers, lights, air policy, photos, timers …) plus the screen's id. No entity id is typed
  in JS.
- State machine per screen: `ambient` ⇄ `dashboard` (plus `off`, owned by the shared presence
  logic). Page and sub-view routing inside the card; a sheet layer; a toast stack. Transitions per
  the design system's motion rules.
- Rendering: vanilla custom elements in shadow DOM, one shared constructable stylesheet built from
  `tokens.css`; a widget never defines colours or sizes of its own.
- Data: widgets receive `ctx = {hass, config, t, navigate, openSheet, screen}`. History and
  statistics go through the existing `cards/lib` modules (`air-trend-data`, `dishwasher-data`,
  `printer`, `energy-cost`, `weather-warnings`, `hifisync-*`, `climate-widgets`, `i18n`). Charts
  are drawn at real pixel size (design system).
- No build step: ES modules served from `www/domosenso/ramka/<version>/next/`, imported by
  `app.js`. Only `app.js` is a Lovelace resource.

### Screens and their settings

New input (my call on its shape):

```yaml
next:
  enabled: false                 # off: nothing of Ramka Next is rendered or installed
  screens:                       # each gets a view, helpers and a dashboard path
    - id: wall                   # slug
      label: Living room wall
      placement: far             # far | near | hand
      room: living_room          # Home's room; a key of the home's rooms
      tablet: true               # true: the component's tablet (radar, wake, brightness, kiosk)
    - id: ipad
      placement: hand
      stand: sensor.ipad_battery_state   # optional: Charging/Full means "on its stand"
```

Per screen `<s>`, helpers created only when `next.enabled` (names under `<prefix>_next_<s>_*`):

| Helper | Holds |
|---|---|
| `input_select.<p>_next_<s>_ui` | `ambient`, `dashboard` (what the screen shows when not off) |
| `input_text.<p>_next_<s>_page` | the Dashboard page and sub-view (`home`, `controls/plan`, …) |
| `input_select.<p>_next_<s>_placement` | far, near, hand (seeded from the input) |
| `input_select.<p>_next_<s>_back` | 30 s, 1 min, 5 min, stand |
| `input_select.<p>_next_<s>_approach` | home, controls, stay |
| `input_boolean.<p>_next_<s>_rotate` + `input_text.<p>_next_<s>_rotation` | opt-in rotation and its pages |
| `input_text.<p>_next_<s>_devices` | the devices chosen for its Controls (ids from the inputs, not entity ids) |
| `input_select.<p>_next_<s>_theme`, `_font` | per-screen look |
| `input_select.<p>_next_<s>_frontend` | `classic`, `next`: which implementation this screen opens (the tablet screen only) |

- The card writes `_ui` and `_page` on taps (the kiosk user may change helpers); automations write
  them on approach and on the back-to-Ambient timer. Voice and the assistant read them.
- Theme and font are applied by the card from its own tokens, per screen; today's server-wide
  `theme_mode` stays for today's dashboard.

### Coexistence with today's frontend

- Today's `input_select.<p>_mode` (frozen) stays the source of **off vs on** for the tablet:
  presence, the off delay, wake, brightness and charger alerts keep working unchanged and serve
  both frontends.
- When the tablet screen's `_frontend` is `next`, today's mode automations that move between
  ambient, controls and calendar are skipped by a condition, and the Next automations act on
  `_next_<s>_ui` instead; `_mode` only toggles between `off` and `ambient`. When it is `classic`,
  nothing of Ramka Next acts on the tablet. (Inference to verify in the plan: every automation that
  writes `_mode` can take that condition without changing its frozen behaviour for `classic`.)
- **Switching (decided by the maintainer): a start page that forwards.** A small dashboard,
  `/ramka-start-<lang>/<screen>`, holds one card that reads the screen's `_frontend` and navigates
  to today's Ramka or to `/ramka-next-<lang>/<screen>`. The tablet's start page (Companion or Frame
  app) is set to it once, by hand; after that, switching is the `_frontend` select on the screen's
  Settings page or on the Ramka settings dashboard, followed by a reload through `<p>_reload`. Today's
  dashboard is not changed. Every wake goes through the forward (a short redirect). Going back after
  a failure is the same select. The iPad may use the same start page for its screen, or open Ramka
  Next directly.
- Exit from the kiosk: as today (tap: the Overview; long press: kiosk-mode off), on the rail's
  Settings item.

### Attention

`sensor.<p>_attention`: a template sensor whose attributes list the items now needing a person,
in the order they started: `{key, icon, label, page | sheet, since}`. Sources in the first version:
air limits per room (`_air-policy.jinja`), `binary_sensor.weather_warning`, a plant that needs
water, the charger alert, an open door or window past its limit if the home sets one. The card
draws the pill, the rail dots and the coral readings from it; nothing else is coral.

### Pages (v13) and where today's features go

| Page | Built from |
|---|---|
| Ambient across the room / near the sofa / empty | new widgets: photo card, Inside hero + 24 h line, CO₂ bars by room, now event, playing chip, other-rooms strip; weather from the weather entity |
| Ambient rotation (opt-in) | Overview, Climate, Air, Photos, Calendar, plus Plants, Status and Music when chosen, in Ambient chrome |
| Music takeover | when the player plays and `music_mode` is takeover: an Ambient Music screen with today's now-playing logic and the visual (spectrum/level, profiles, EQ, palette, strip sync) |
| Home | the screen's room: climate, air, music, lights and blinds, other rooms, now event |
| Controls (Switches / Plan) | chosen devices: player, lights with all off, covers, actions with confirm, timers with quick starts, the floor plan with its layers |
| Climate, Air | today's rooms, statistics and air policy; reading selector, 4 h / 24 h, trend events, custom widgets, pressure |
| Music (Now playing / System / Room) | `now-playing-card` logic, HiFiSync libs, power meters, Up next where the player gives a queue |
| Photos | today's picker and index, albums, series, captions, *Stay here*, coming up |
| Plants | today's plants card logic, pages, hydroculture |
| Status | contacts, locks, covers, power and mains, dishwasher (Duty claim, history, podium), printer, energy cost; sheets for details |
| Calendar | agenda, to-do |
| Settings | the screen's own settings; links to the Ramka settings dashboard for everything shared |

Gestures in the Dashboard: swipe left/right steps a page's views, the pause stays as a hold on the
page (design system: "a page you hold stays").

### Settings dashboard and preview

- The Ramka settings dashboard gets a **Ramka Next** page: the screens, each with its frontend,
  placement, back to Ambient, approach, rotation, devices, theme and font; Reset per screen.
- Shared settings (air limits, climate widgets, photos, music visual, status …) stay where they
  are and serve both frontends; the retired-looking ones (colour choices, banner modes) keep
  working for today's frontend and are mapped to tokens or ignored by Ramka Next, said on the page.
- The preview dashboard gets one view per Next screen at its size (`screen-frame-card`).

### Decisions made while writing (the maintainer can override)

- **Screen contract follows the tablet.** `sensor.<p>_screen`, `sensor.<p>_screen_content` and
  `script.<p>_screen_show` describe what the tablet shows: under `next`, their state and `screens`
  come from Ramka Next's helpers and `screen_show` drives Ramka Next's page. Pocket, media-screen,
  screen-host and remotes keep working without change. Other Next screens (the iPad) publish no
  contract in the first version.
- **Background loops under `next`.** Classic page loops that only move today's dashboard (ambient
  rotation, plant and air page steps, the music turn, the pause) are skipped by the same condition.
  The photo series stays one per home: its loop runs while any screen shows photos, and every
  screen and both frontends show the same series.
- **Other components' cards are hosted, not redrawn.** audio-sensor's `ambient-wave-card` and the
  floorplan component's `floorplan-card` are mounted by page-level adapters through
  `loadCardHelpers()`, themed through their CSS variables from our tokens; Home Assistant's own
  more-info and confirm dialogs are used where today's Ramka uses them. Widgets stay free of
  Lovelace globals; only the adapters touch them.
- **A tap on a reading in Ambient** opens its page in the Dashboard, as in the prototype.

## Reuse and future extensions

- Widgets take `ctx` and plain config; no Lovelace globals beyond `hass`. A thin adapter could
  later register them as Frame Studio widgets.
- A widget registry in `next/widgets/index.js` makes new visuals a module, not a page rewrite:
  the planned photo and illustration widgets (lamps drawn as they are lit, a room picture behind
  Home's lights) plug into Home's and Controls' slots later.
- Tokens are the only theme surface; a new theme is a token set.

## Parity map (today → Ramka Next)

Covered by v13 as designed: controls, floor plan, HiFiSync System/Room, photos, air, plants,
calendar, timers, weather warnings (pill, sheet, toast).

Designed into Ramka Next beyond the prototype (the builder draws them in the design system's
language and screenshots them for review): music takeover and the whole visual system; climate
custom widgets, threshold colours as neutral steps, pressure; dishwasher Duty claim, history and
podium; printer history; energy cost; actions with confirm; swipes and the pause; exit from the
kiosk; preview; de and pl; assistant facts for the new helpers.

Kept in the backend and invisible in the UI: off, presence off delay, wake, auto-brightness,
charger alerts, the `screen` and `screen_content` contracts.

## Delivery

Several pull requests into a feature branch, each tried on the maintainer's home by a dev render
before the next (prototype first; the home's production is the test instance and needs the
maintainer's go-ahead per deploy):

1. **Spec** in `.ai/specs` for the contract changes: the `next` input, new entities and their
   stability, the `_frontend` condition on today's automations, outputs and resources.
2. **Foundation:** tokens, fonts, `ramka-app`, shell, router, modes, per-screen helpers and
   automations, attention sensor, toasts, sheets, Settings page, the settings dashboard page,
   frontend switching. Ambient far, near and empty.
3. **Home, Controls, Climate, Air.**
4. **Music** (pages, takeover, visuals, HiFiSync) **and Photos.**
5. **Plants, Status, Calendar, timers.**
6. **Parity and polish:** gestures, preview, de/pl, assistant, iPad stand, empty states, the
   browser screenshot check of every page in Night and Day at each screen size, landscape and portrait.

Each page step includes its portrait layout. Each step: node tests per module, the existing no-literals and i18n tests extended to `next/`, a
headless browser screenshot set for review, `tools/check-all.sh` green. No version bump or release
without the maintainer.

## Left to the builder

- The module layout inside `next/`, the router's API, how sheets and toasts are registered.
- How `ctx` is shaped in detail, as long as widgets stay free of Lovelace globals.
- The attention sensor's template structure.
- Exact helper option ids and the Jinja that renders the card config.
- Screenshot tooling (reuse `tools/frame_studio_browser_check.py` patterns or the design branch's
  headless Chrome).
