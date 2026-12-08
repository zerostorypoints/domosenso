# Ramka NG foundation and Ambient Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phases 1 and 2 of the roadmap: the approved contract spec, then a working Ramka NG with its backend, shell, Ambient (far, near, empty, opt-in rotation), Settings page and start-page switching, in landscape and portrait.

**Architecture:** One `custom:ramka-app` card on a panel view per screen owns the shell, routing and modes; pages and widgets are framework-free modules under `components/ramka/cards/ng/` on one token stylesheet. The existing Ramka package gains per-screen helpers, NG automations, an attention sensor and a `_frontend` condition on today's mode-moving automations; today's dashboard is unchanged.

**Tech Stack:** Jinja templates rendered by `tools/domosenso_render.py` (delimiters `[[ ]]` / `[% %]` in `package.yaml.j2`), Home Assistant 2026.9.2 YAML packages and dashboards, plain ES modules (no build), `node --test` with happy-dom (`cards/testing/dom-env.mjs`), pytest render tests, headless Chrome for screenshots.

**Spec:** `docs/superpowers/specs/2026-12-07-ramka-ng-design.md`; roadmap `docs/superpowers/plans/2026-12-07-ramka-ng-roadmap.md`; design source `docs/design/ramka-redesign/v13-modes/{prototype.html,DESIGN-SYSTEM.md}` and `v12-unified/DESIGN-SYSTEM.md` on branch `design/ramka-redesign`.

## Global Constraints

- Working name **Ramka NG**; input key `ng`; helper names `<prefix>_ng_<screen>_*`; dashboard paths `/ramka-ng-<lang>/<screen>` and `/ramka-start-<lang>/<screen>`.
- Home Assistant `2026.9.2`; translations en, de, pl; every visible word in `translations/*.json` under `ng.*`.
- `ng` absent or `ng.enabled: false`: the rendered package and today's dashboards are byte-identical to a render without this change; no `_ng_` entity, no NG or start dashboard file.
- Today's frozen entities (`input_select.<p>_mode` options off/ambient/controls/calendar, `input_select.<p>_ambient`) keep their options and their behaviour when the tablet screen's `_frontend` is `classic`.
- Opening the Dashboard or Controls switches no device; Ambient has no control.
- Colours and sizes only from tokens (`--v-hero 96`, `--v-l 64`, `--v-m 48`, `--v-s 32`, `--v-xs 24`, `--t-h1 30`, `--t-title 18`, `--t-body 16`, `--t-sub 14`, `--t-cap 13`, clock 30 in the Dashboard, 64 in Ambient, 84 across the room, Ambient title 34, Ambient pill 20, gap 14, card radius 22, control radius 14); colour roles per `v12-unified/DESIGN-SYSTEM.md` "Colour" (Night: bg `#18191C`, card `#232428`, chip `#303136`, text `#F4F3EF`/`#9D9FA7`/`#6C6E76`, tungsten `#FFB25B`, coral `#FF6257`, good `#6FCF97`; Day: `#E7E9EC`, `#FFFFFF`, `#EEF0F3`, `#1A1B1F`/`#646872`/`#7A7D85`, `#B8650A`, `#D63B2F`, `#1E9E5A`).
- Screen sizes: 1100×720, 1280×800, 1180×820 landscape and 820×1180 portrait.
- Geist is bundled (OFL) and loaded from the Ramka's own files; no request leaves the house.
- No version bump; no deploy, push or pull request without the maintainer's typed go-ahead.
- No home-specific names in the catalog (demo home only).

## Review Focus

1. **An entity is `unknown`, `unavailable` or missing** (a sensor offline, a helper not yet created after a deploy): every widget shows `—` and the app shows "NG helpers missing" instead of a blank page. Tests: Task 11 `widget shows dash for unavailable`, Task 12 `app shows helpers-missing notice`.
2. **`hass` updates many times a second:** the app must not rebuild the DOM on every update; only widgets whose entities changed re-render. Test: Task 12 `unchanged entities do not re-render`.
3. **A tap and an automation write `_ui` at the same moment** (approach while the person taps): the card must not echo its own write back into a loop. Test: Task 10 `store ignores its own echo`.
4. **The iPad turns between landscape and portrait at runtime:** layout re-flows without a reload and without losing the page. Test: Task 13 `orientation change keeps the page`.
5. **German and Polish words are longer:** header sentences and pill labels truncate with an ellipsis, never overflow the header. Test: Task 12 `long pill label ellipsizes`.

---

### Task 1: The contract spec

**Files:**
- Create: `.ai/specs/SPEC-072-2026-12-07-ramka-ng.md`

**Interfaces:**
- Produces: the approved contract every later task follows. Use the catalog skill `write-component-spec`; it stops for approval.

- [ ] **Step 1: Invoke the `write-component-spec` skill** with the design doc as input. The spec states: the `ng` input type `{enabled?: bool, screens?: list}` with screen fields `id` (slug, unique), `label`, `placement` (`far | near | hand`), `room` (a home room id), `tablet` (bool, at most one true), `stand` (entity_id, optional); the helpers of the design's table with stability `stable`; `sensor.<p>_attention` (stable, attributes below); the screen contract under `_frontend: ng`; the `_frontend` condition; outputs `ramka-ng.<lang>.yaml`, `ramka-start.<lang>.yaml`; resources `cards/ng/ramka-app.js`, `cards/ng/ramka-start-card.js`.
- [ ] **Step 2: Stop.** Show the spec to the maintainer and wait for the typed approval. Later tasks start after it.
- [ ] **Step 3: Commit** `git add .ai/specs/SPEC-072-2026-12-07-ramka-ng.md && git commit -m "specs: SPEC-072 Ramka NG"`

### Task 2: The `ng` input and its validation

**Files:**
- Modify: `components/ramka/component.yaml` (inputs; `artifacts.templates`; `artifacts.dashboard_cards`; `provides.entities`)
- Modify: `tools/catalog_check.py` (validate `ng`)
- Modify: `examples/demo-home/inputs/ramka.yaml` (an `ng` block with screens `wall` far/tablet, `ipad` hand with a stand sensor)
- Create: `tests/fixtures/ramka_golden/` (the render of the demo inputs without `ng`, at the base commit)
- Test: `tests/test_ramka_ng.py` (new), `tests/test_catalog_check.py`

**Interfaces:**
- Produces: `inputs.ng` as `{enabled: bool, screens: [{id, label, placement, room, tablet, stand}]}`; a Jinja macro file `components/ramka/templates/_ng.jinja` exporting `ng_screens()` (enabled screens, defaults filled: `label` = id title-cased, `tablet` false) and `ng_tablet()` (the screen with `tablet: true` or none).

- [ ] **Step 1: Write failing tests** in `tests/test_ramka_ng.py`:
  - First, before any template change, save the render of the demo inputs without `ng` as a golden set: `tests/fixtures/ramka_golden/<file>` (every output file of `render_component`).
  - `test_without_ng_render_is_unchanged`: renders of the demo inputs with `ng` removed and with `ng: {enabled: false}` equal the golden set byte for byte, and no file `ramka-ng.*` or `ramka-start.*` is written. The golden set is refreshed only by a deliberate change to today's Ramka, never by NG work.
  - `test_ng_screens_validated`: `catalog_check` reports an error for a duplicate screen id, a placement `wall`, two screens with `tablet: true`, an id that is not a slug.
- [ ] **Step 2: Run** `uv run pytest tests/test_ramka_ng.py -q` — expected FAIL (input unknown).
- [ ] **Step 3: Implement** the input in `component.yaml` (commented like its neighbours), the checks in `catalog_check.py` (function `check_ramka_ng(inputs: dict) -> list[str]`), `_ng.jinja`, and the demo inputs.
- [ ] **Step 4: Run** `uv run pytest tests/test_ramka_ng.py tests/test_catalog_check.py tests/test_ramka_render.py -q` — PASS.
- [ ] **Step 5: Commit** `git commit -m "ramka: the ng input and its checks"`

### Task 3: Per-screen helpers

**Files:**
- Modify: `components/ramka/templates/package.yaml.j2` (an `[% if ng_screens() %]` block for helpers)
- Test: `tests/test_ramka_ng.py`

**Interfaces:**
- Produces, per screen `<s>`: `input_select.<p>_ng_<s>_ui` options `[ambient, dashboard]`; `input_text.<p>_ng_<s>_page` (max 64, initial `home`); `input_select.<p>_ng_<s>_placement` `[far, near, hand]` initial from input; `input_select.<p>_ng_<s>_back` `[30, 60, 300, stand]` initial `60` (`stand` for `hand`); `input_select.<p>_ng_<s>_approach` `[home, controls, stay]` initial `home`; `input_boolean.<p>_ng_<s>_rotate` off; `input_text.<p>_ng_<s>_rotation` initial `overview,climate,air,photos`; `input_text.<p>_ng_<s>_hidden` (max 255, initial empty: the entity ids of the inputs' devices left out of this screen's Controls, comma-separated; empty = every device); `input_select.<p>_ng_<s>_theme` `[dark, light]`; `input_select.<p>_ng_<s>_font` `[geist, system, own]`; for the tablet screen only `input_select.<p>_ng_<s>_frontend` `[classic, ng]` initial `classic`; `timer.<p>_ng_<s>_back`.

- [ ] **Step 1: Failing test** `test_ng_helpers_per_screen`: with the demo `ng`, the package holds exactly the helpers above for `wall` and `ipad` with those options and initials; `ipad` has no `_frontend`; without `ng`, none.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** the helper block (helpers keep their state across restarts: no `initial:` on selects that the user sets, the seed pattern of `<p>_settings_seed` sets first values once).
- [ ] **Step 4: Run** `uv run pytest tests/test_ramka_ng.py -q` — PASS.
- [ ] **Step 5: Commit** `git commit -m "ramka: NG helpers per screen"`

### Task 4: NG automations and the `_frontend` condition

**Files:**
- Modify: `components/ramka/templates/package.yaml.j2`
- Test: `tests/test_ramka_ng.py`

**Interfaces:**
- Consumes: Task 3 helpers.
- Produces: automations `<p>_ng_<s>_approach` (tablet screen: on `binary_sensor.<p>_near` on, when `_approach` ≠ stay and `_frontend` = ng: `_ui` → dashboard, `_page` → `home` or `controls`), `<p>_ng_<s>_back_start` (`_ui` dashboard or `_page` change → restart `timer.<p>_ng_<s>_back` with the `_back` seconds; `stand` starts nothing), `<p>_ng_<s>_back_done` (timer finished → `_ui` ambient), `<p>_ng_<s>_stand` (with `stand`: Charging/Full → `_ui` ambient; otherwise → dashboard). A Jinja macro `classic_only()` emitting the condition `{{ not is_state('input_select.<p>_ng_<t>_frontend', 'ng') }}` (empty when no tablet screen).

- [ ] **Step 1: Failing tests:**
  - `test_classic_mode_movers_carry_frontend_condition`: every automation and script in the package that selects `_mode` to `controls` or `calendar`, and `<p>_ambient_loop`, the plants and air page steps, the music turn and the pause scripts, carry `classic_only()` as their first condition when a tablet NG screen exists; the off/ambient presence automations do not.
  - `test_ng_automations_exist_per_screen`: the four automations above with the triggers and targets named.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Find the movers by `grep -n "_mode" package.yaml.j2` (writes at lines near 1271, 1322, 1354, 1560, 1607, 1885, 1949, 1958, 1974 at commit `2f392572`); under `ng`, presence keeps moving `_mode` between off and ambient only.
- [ ] **Step 4: Run** `uv run pytest tests/test_ramka_ng.py tests/test_ramka_render.py -q` — PASS.
- [ ] **Step 5: Commit** `git commit -m "ramka: NG automations; classic movers skip under NG"`

### Task 5: Attention sensor and the screen contract under NG

**Files:**
- Modify: `components/ramka/templates/package.yaml.j2`
- Test: `tests/test_ramka_ng.py`

**Interfaces:**
- Produces: `sensor.<p>_attention` (template sensor, rendered only with `ng`): state = item count; attribute `items`: list of `{key: str, icon: mdi-like id from the NG icon set, label_key: "ng.attention.<key>", vars: {…}, page: str | null, sheet: str | null, since: ISO time}` in order of `since`. Keys in this phase: `air_<room>` (room CO₂ above the high limit of `_air-policy.jinja`, page `air`), `weather` (`binary_sensor.weather_warning` on, sheet `warnings`), `charger` (the charger alert, sheet `status`). Under `_frontend: ng`, `sensor.<p>_screen` reports `ng:<_ui>/<_page>` and `script.<p>_screen_show` with a page id sets `_ui` dashboard and `_page`.
- [ ] **Step 1: Failing tests** `test_attention_sensor_sources` (the template references each source and emits the attribute keys above) and `test_screen_contract_follows_ng` (the branches exist and classic output is unchanged when `_frontend` is classic).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "ramka: attention sensor; screen contract under NG"`

### Task 6: NG and start dashboards, settings page

**Files:**
- Create: `components/ramka/templates/ramka-ng.lang.yaml.j2`, `components/ramka/templates/ramka-start.lang.yaml.j2`
- Modify: `components/ramka/templates/ramka-settings.lang.yaml.j2` (a "Ramka NG" view: per screen its helpers as entity rows and a Reset button calling `script.<p>_ng_reset` with `screen`)
- Modify: `components/ramka/component.yaml` (`artifacts.templates`)
- Test: `tests/test_ramka_ng.py`

**Interfaces:**
- Produces the card config every JS task consumes (one panel view per screen, `path: <s>`):

```yaml
type: custom:ramka-app
prefix: <p>
lang: <lang>
screen: {id, label, placement, room, tablet, stand}
helpers: {ui, page, placement, back, approach, rotate, rotation, hidden, theme, font, frontend?}
attention: sensor.<p>_attention
weather: <the weather entity of the inputs>
rooms: [{id, name, temperature, humidity, co2}]      # fixed order of the inputs
air_limits: {raised: input_number.<p>_air_co2_raised, high: input_number.<p>_air_co2_high}
photo: {image: image.<p>_photo, series: sensor.<p>_photo_series}
media: {player: <media_player> }
calendar: {entities: [...]}
reload: input_button.<p>_reload
classic_path: <today's dashboard path for lang>
```

  Start dashboard: one panel view per screen with `type: custom:ramka-start-card`, `frontend: <helper or null>`, `classic: <classic_path>`, `ng: /ramka-ng-<lang>/<s>`.
- [ ] **Step 1: Failing tests** `test_ng_dashboard_views_and_config` (views per screen, keys above, entity ids exist in the package or inputs), `test_start_dashboard_targets`, `test_settings_has_ng_view`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (the templates render empty without `ng`). **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "ramka: NG and start dashboards, settings page"`

### Task 7: Tokens and the bundled font

**Files:**
- Create: `components/ramka/cards/ng/design/tokens.js`, `components/ramka/cards/ng/fonts/Geist-Variable.woff2`, `components/ramka/cards/ng/fonts/OFL.txt`
- Test: `components/ramka/cards/ng/design/tokens.test.mjs`, `components/ramka/cards/ng/no-raw-style.test.mjs`

**Interfaces:**
- Produces: `export const TOKENS: {night: Record<string,string>, day: Record<string,string>, scale: Record<string,string>}`; `export function tokenSheet(theme: "dark"|"light", ui: "ambient"|"dashboard", placement: "far"|"near"|"hand"): CSSStyleSheet`; `export function fontFace(font: "geist"|"system"|"own", base: URL): string` (an `@font-face` rule whose URL carries `new URL(import.meta.url).search`, so the version query survives).
- [ ] **Step 1: Failing tests:** values equal the Global Constraints numbers and colours; `--t-clock` is 30 / 64 / 84 for dashboard / ambient / ambient+far; `no-raw-style.test.mjs` scans `cards/ng/**/*.js` except `design/` and fails on a hex colour, `rgb(`, or a `px` font-size.
- [ ] **Step 2: Run** `node --test components/ramka/cards/ng/` — FAIL. **Step 3: Implement**; copy Geist from its official release (OFL 1.1) with the licence. **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "ramka NG: tokens and the bundled Geist"`

### Task 8: NG translations

**Files:**
- Modify: `components/ramka/translations/{en,de,pl}.json` (an `ng` tree: `ng.rail.*`, `ng.header.*`, `ng.attention.*`, `ng.ambient.*`, `ng.settings.*`, `ng.empty.*`, `ng.start.*`)
- Modify: `components/ramka/cards/no-literals.test.mjs` (scan `ng/**/*.js` too, and `t(…)` keys under `ng.`)
- Test: the modified test; `tests/test_ramka_render.py::test_every_ui_key_has_en_de_pl` covers the new keys.

- [ ] **Step 1: Extend the test** to the `ng` sources — it passes vacuously now; add a temporary `ng/_probe.js` using `t(hass, "ng.missing")` and check it FAILS, then delete the probe.
- [ ] **Step 2: Add the keys** used in this plan, in en, de, pl (copy from the prototype for en).
- [ ] **Step 3: Run** `node --test components/ramka/cards/no-literals.test.mjs && uv run pytest tests/test_ramka_render.py -q -k ui_key` — PASS.
- [ ] **Step 4: Commit** `git commit -m "ramka NG: translations en, de, pl"`

### Task 9: Context and widget contract

**Files:**
- Create: `components/ramka/cards/ng/core/context.js`, `components/ramka/cards/ng/core/format.js`
- Test: `components/ramka/cards/ng/core/context.test.mjs`, `format.test.mjs`

**Interfaces:**
- Produces:
  - `export function makeContext({hass, config, navigate, openSheet, size}): Ctx` where `Ctx = {hass, config, t(key, vars?), state(entityId): {value: string|null, attrs, available: boolean, changed: Date|null}, navigate(route), openSheet(id, data?), size: {w, h, orientation: "landscape"|"portrait"}, lang}`; `t` from `cards/lib/i18n.js` `createT` with the translations.
  - Widget contract (every widget module): `export function mount(host: HTMLElement, ctx: Ctx, opts: object): {update(ctx: Ctx): void, destroy(): void, entities: string[]}`. `entities` lists what it reads; the app re-renders it only when one of them changed.
  - `format.js`: `num(value, digits): string` (`—` for null/NaN), `ppm(n)`, `deg(n)`, `since(date, hass)`.
- [ ] **Step 1: Failing tests:** `state()` of an unknown/unavailable/missing entity returns `{value: null, available: false}`; `num(null)` is `—`; `t` falls back to en.
- [ ] **Step 2–4:** run FAIL, implement, run PASS (`node --test components/ramka/cards/ng/core/`).
- [ ] **Step 5: Commit** `git commit -m "ramka NG: context and widget contract"`

### Task 10: Store and router

**Files:**
- Create: `components/ramka/cards/ng/core/store.js`, `components/ramka/cards/ng/core/route.js`
- Test: `store.test.mjs`, `route.test.mjs` in the same folder

**Interfaces:**
- Produces: `parseRoute(s: string): {page: string, sub: string|null}` (`"controls/plan"` → `{page:"controls", sub:"plan"}`, empty → `{page:"home", sub:null}`); `formatRoute(r): string`; `createStore(config): {read(hass): {ui, route, placement, back, approach, rotate, rotation: string[], hidden: string[], theme, font, frontend, missing: string[]}, setUi(hass, ui), go(hass, route), setOption(hass, key, value)}`. Writes call `input_select.select_option`, `input_text.set_value`, `input_boolean.turn_on/off`. `missing` lists helpers whose entity is absent.
- [ ] **Step 1: Failing tests** including **`store ignores its own echo`**: after `go(hass, "air")` the store reports `route.page == "air"` immediately (optimistic) and a later hass whose helper still says `home` (the write not yet applied, within 2 s) does not move it back; a hass with a *different* new value (an automation) does.
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5: Commit** `git commit -m "ramka NG: store and router"`

### Task 11: Ambient widgets

**Files:**
- Create in `components/ramka/cards/ng/widgets/`: `photo-card.js`, `inside-hero.js` (hero value, outside beside it, 24 h line from statistics through `cards/lib/climate-widgets.js` helpers), `co2-bars.js` (rooms in fixed order on a 400–1600 scale, marks at the raised and high limits, coral only above high), `mini-card.js` (now event, playing), `rooms-strip.js`, `outside-card.js` (weather entity: value, condition, next five hours), `index.js` (registry `{name: module}`)
- Test: one `*.test.mjs` per widget

**Interfaces:**
- Consumes: Task 9 `Ctx`, `mount` contract; card config keys of Task 6.
- Produces: registry names `photo`, `inside`, `co2`, `event`, `playing`, `rooms`, `outside`.
- [ ] **Step 1: Failing tests** per widget: renders the demo values; **`widget shows dash for unavailable`** for each; `co2-bars` keeps the config order when values change and colours only a value above `high` with the coral role; `inside-hero` uses `--v-hero`.
- [ ] **Step 2–4:** FAIL, implement (charts drawn at the SVG's real pixel size, as the prototype's `size()`), PASS.
- [ ] **Step 5: Commit** `git commit -m "ramka NG: Ambient widgets"`

### Task 12: The app shell

**Files:**
- Create: `components/ramka/cards/ng/ramka-app.js` (custom element `ramka-app`), `components/ramka/cards/ng/shell/{rail.js,header.js,pill.js,toasts.js,sheets.js,icons.js}`
- Modify: `components/ramka/component.yaml` (`dashboard_cards`: `cards/ng/ramka-app.js`)
- Test: `components/ramka/cards/ng/ramka-app.test.mjs`, `shell/*.test.mjs`

**Interfaces:**
- Consumes: Tasks 7, 9, 10, 11.
- Produces: page registry `registerPage(id: string, {mount, title(ctx), sentence(ctx), switch?(ctx)})` in `shell/pages.js`; pages not yet built are absent from the rail. Header right side order: pill, page switch (Dashboard) or Controls entry (Ambient), weather, time.
- [ ] **Step 1: Failing tests:** in Ambient the rail is not rendered and the header right side is `[pill?, controls, weather, time]`; in the Dashboard `[pill?, switch?, weather, time]`; a tap anywhere in Ambient calls `setUi("dashboard")` and `go("home")`; a tap on an element with `data-go="air"` goes to `air`; the Controls entry goes to `controls`; pill with one item names it and navigates to its page or opens its sheet, with two reads `ng.attention.many` and opens the list; **`unchanged entities do not re-render`** (a second hass with only an unrelated entity changed calls no widget `update`); **`app shows helpers-missing notice`**; **`long pill label ellipsizes`** (the pill has `text-overflow: ellipsis` and a max width).
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5: Commit** `git commit -m "ramka NG: the app shell"`

### Task 13: Ambient pages and opt-in rotation

**Files:**
- Create: `components/ramka/cards/ng/pages/{ambient-far.js,ambient-near.js,ambient-empty.js,ambient.js}` (`ambient.js` picks far/near/empty and runs rotation)
- Test: `components/ramka/cards/ng/pages/ambient.test.mjs`

**Interfaces:**
- Consumes: Tasks 11, 12.
- Produces: `ambient` page with layouts per placement × orientation: landscape grids as the prototype (`fgrid`, `ngrid`, `egrid`); portrait stacks the same cards in one column with the photo on top (far: photo, inside, co2, event+playing; near: climate, air+music, photo, rooms strip).
- [ ] **Step 1: Failing tests:** placement far renders `photo, inside, co2, event, playing`; near renders the room's climate, air, playing, photo, rooms; no sensor in the config renders the empty layout; rotation off shows one screen; rotation on with `overview,climate` steps every 20 s (fake timers) and skips pages not registered yet; rotation pauses while a sheet is open; **`orientation change keeps the page`** (a resize from 1180×820 to 820×1180 switches to the portrait layout without changing `route`).
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5: Commit** `git commit -m "ramka NG: Ambient pages and opt-in rotation"`

### Task 14: Settings page and the start card

**Files:**
- Create: `components/ramka/cards/ng/pages/settings.js`, `components/ramka/cards/ng/ramka-start-card.js` (custom element `ramka-start-card`)
- Modify: `components/ramka/component.yaml` (`dashboard_cards`: `cards/ng/ramka-start-card.js`)
- Test: `settings.test.mjs`, `ramka-start-card.test.mjs`

**Interfaces:**
- Consumes: Task 10 `setOption`; Task 6 start card config.
- Produces: Settings cards as the prototype: This screen, Back to Ambient, When someone walks up (disabled for `hand`), Controls on this screen (chips from the inputs' devices; a chip off adds its entity id to `hidden`, a list over 255 characters is refused), Turn through screens, Look (theme + font), and for the tablet screen **Frontend** (`classic`/`ng`) which, after the select, presses `reload`.
- [ ] **Step 1: Failing tests:** each segment writes its helper; Frontend writes and then presses the reload button; the start card navigates (`history.replaceState` + `location-changed` event, as HA's navigate) to `ng` when the helper is `ng`, to `classic` otherwise and when the helper is missing, once per load.
- [ ] **Step 2–4:** FAIL, implement, PASS.
- [ ] **Step 5: Commit** `git commit -m "ramka NG: Settings page and the start card"`

### Task 15: Browser screenshot check

**Files:**
- Create: `tools/ramka_ng_browser_check.mjs`, `components/ramka/cards/ng/testing/harness.html`, `components/ramka/cards/ng/testing/fixture-hass.mjs` (demo-home states, the card config of Task 6 rendered from demo inputs)
- Modify: `tools/check-all.sh` (run it when Chrome is present)
- Test: `tools/ramka_ng_browser_check.test.mjs`

**Interfaces:**
- Produces: `node tools/ramka_ng_browser_check.mjs --out <dir>` writes `ambient-{far,near,empty}-{night,day}-{1100x720,1280x800,1180x820,820x1180}.png`, `settings-…png`, and exits non-zero when the page logs an error or any element overflows the viewport horizontally.
- [ ] **Step 1: Failing test:** the file list for a run with `--only ambient-far-night-1100x720` is exactly that one file.
- [ ] **Step 2–4:** FAIL, implement, PASS; open the screenshots and compare with the prototype.
- [ ] **Step 5: Commit** `git commit -m "ramka NG: browser screenshot check"`

### Task 16: Docs, full check, and the trial on the home

**Files:**
- Modify: `components/ramka/README.md` (a "Ramka NG" section: enabling, screens, the start page set once by hand in the Companion or Frame app, switching, what is not built yet), `components/ramka/UPGRADE.md` (unreleased note), `docs/design/` link to the design source.
- [ ] **Step 1: Run** `tools/check-all.sh` — all steps pass (skip rules per the catalog's AGENTS.md).
- [ ] **Step 2: Dev render on the maintainer's home** with `render ramka --catalog-dev <this worktree>`, `snapshot production`, `deploy production --plan`; show the plan; **wait for the typed go-ahead**; apply; `verify`; press `input_button.<p>_reload`.
- [ ] **Step 3: The maintainer sets the wall tablet's start page** to `/ramka-start-<lang>/<tablet screen>` and the iPad's to its NG view; check switching both ways and Ambient in both iPad orientations; collect screenshots.
- [ ] **Step 4: Commit** docs; open the phase pull request into `feature/ramka-ng` after the go-ahead.
