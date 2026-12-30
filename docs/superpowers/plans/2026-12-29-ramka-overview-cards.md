# The overview's own list of cards: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ambient's overview shows the parts chosen for it in Settings, whatever the rotation list holds, and can show the music.

**Architecture:** A new per-screen helper `overview_hidden` (input_text) lists the parts left out. `core/store.js` reads it, `pages/ambient.js` filters the layouts' cards by it instead of by the rotation list, and Settings writes it. A card's `screen` property becomes `part`.

**Tech Stack:** plain ES modules with `node --test` and happy-dom; Jinja templates rendered by `tools/domosenso_render.py`; pytest.

**Spec:** `.ai/specs/SPEC-111-2026-12-27-ambient-screens.md`, Amendment 2.

## Global Constraints

- Part ids, in this order everywhere: `photos`, `climate`, `weather`, `air`, `music`, `calendar`, `status`.
- Every part shows by default; the helper lists the parts left out. No `initial` in the package.
- `event_preview` stays a rendered helper with its three options; nothing but the first reading of `overview_hidden` uses it.
- Texts in `en`, `de` and `pl`. Polish: title "Przegląd", sub "Co widać na ekranie przeglądu. Nie zależy od rotacji.", parts "Zdjęcie", "Temperatura", "Pogoda", "Powietrze", "Muzyka", "Kalendarz", "Urządzenia wymagające uwagi".
- Nothing about a real home in this repository. Paths below are under `components/ramka/` unless they start with `tests/` or `tools/`.
- Version 0.81.0, an "unreleased" entry in `UPGRADE.md`.

## Review Focus

1. Only `music` is left in and nothing plays: the overview is passed over, or shows every part when it is the only screen; never black (Task 2).
2. The player stops, or its ten minutes of pause end, while the overview with only the music is on screen: the screen moves on without waiting for a state change (Task 2).
3. New cards with an old package (the helper is missing or `unknown`): every part shows, no "missing helper" warning (Task 1).
4. Any combination of parts in any layout and orientation leaves no empty cell and no broken grid (Task 2).
5. An unknown id in the stored list (a part of a later version, a typo) hides nothing else and survives a tap on another chip (Task 3).

---

### Task 1: The helper and its reading

**Files:**
- Modify: `templates/package.yaml.j2` (`ng_first_values`, `input_text`), `templates/_ng-app.jinja` (`helpers:`), `templates/ramka-settings.lang.yaml.j2` (`ng_rows`), `component.yaml`, `cards/ng/core/store.js`, `translations/{en,de,pl}.json` (`ng.admin.overview_hidden`)
- Test: `cards/ng/core/store.test.mjs`, `tests/test_ramka_ng.py`

**Interfaces:**
- Produces: helper key `overview_hidden` → `input_text.<p>_ng_<s>_overview_hidden`, max 255, always rendered with ng; `ctx.settings.overview_hidden: string[]`; `ctx.setOption("overview_hidden", string[])`. `ctx.settings.event_preview` is removed.

- [ ] **Step 1: Write the failing tests**

```js
test("overview_hidden: the parts left out; until it is written, a hidden event stays hidden", () => {
  const read = (over) => createStore({ helpers: { ...helpers, event_preview: "input_select.events", overview_hidden: "input_text.ov" } })
    .read({ states: { ...states, ...over } });
  assert.deepEqual(read({}).overview_hidden, []);
  assert.equal(read({}).missing.includes("input_text.ov"), false);
  assert.deepEqual(read({ "input_text.ov": { state: "unknown" }, "input_select.events": { state: "hide" } }).overview_hidden, ["calendar"]);
  assert.deepEqual(read({ "input_text.ov": { state: "" }, "input_select.events": { state: "hide" } }).overview_hidden, []);
  assert.deepEqual(read({ "input_text.ov": { state: "air, music" } }).overview_hidden, ["air", "music"]);
});
```

(`helpers` and `states` are the test file's own fixtures; use its names.) In `tests/test_ramka_ng.py`: `test_ng_helpers_per_screen` asserts `ent("input_text", f"{s}_overview_hidden")["max"] == 255` and the seed value `(f"input_text.{p}_ng_wall_overview_hidden", "")`; the reset test asserts the same set; the two helper-key tests get `overview_hidden`.

- [ ] **Step 2: Run them, expect FAIL**: `node --test components/ramka/cards/ng/core/store.test.mjs` and `uv run pytest tests/test_ramka_ng.py -q`
- [ ] **Step 3: Implement.** Render the helper beside `hidden` in every place `hidden` appears (icon `mdi:view-dashboard-edit`); add it to `OPTIONAL`. In `component.yaml` declare it `stability: stable` (SPEC-111) and say in the note of `event_preview` that since 0.81.0 it only gives the first value.
- [ ] **Step 4: Run both again, expect PASS**
- [ ] **Step 5: Commit** "ramka: a helper for the overview's parts"

### Task 2: The overview follows its own list, with the music

**Files:**
- Modify: `cards/ng/pages/ambient-cards.js`, `ambient-far.js`, `ambient-near.js`, `ambient-empty.js`, `ambient.js`, `ambient-status.js`, `status.js` (all in `cards/ng/pages/`), `cards/ng/widgets/mini-card.js`, `cards/ng/testing/fixture-hass.mjs`, `cards/ng/testing/fixture-config.json`, `cards/ng/testing/harness.html`
- Test: `cards/ng/pages/ambient.test.mjs`, `ambient-status.test.mjs`, `cards/ng/widgets/mini-card.test.mjs`

**Interfaces:**
- Consumes: `ctx.settings.overview_hidden` (Task 1).
- Produces, from `ambient.js`: `overviewParts(ctx): string[]`, the parts this screen's layout and config can show, in the order of Global Constraints; `overviewShown(ctx): Set<string>`, those minus `overview_hidden` (it replaces `overviewScreens`). From `mini-card.js`: `playerShows(ctx, player, now = Date.now()): boolean`, the widget's own rule (playing, or paused under `PAUSED_VISIBLE_MS`, with a title). From `status.js`: `hasMachines(config): boolean`, a status item with `dishwasher` or `printer`.

- [ ] **Step 1: Write the failing tests** (`hassOf` gets two options: `overviewHidden`, default `""`, for `input_text.r_ovh`, and `musicMode` for the screen's music helper, left out by default)

```js
test("the overview shows its own parts, whatever the rotation holds", () => {
  for (const rotation of ["overview", "overview,energy", "photos", "overview,climate,air,photos,calendar"]) {
    assert.deepEqual(overviewWidgets(hassOf({ rotation })), ["photo", "inside-far", "sky", "air-far", "event"], rotation);
  }
  assert.deepEqual(overviewWidgets(hassOf({ overviewHidden: "climate,calendar" })), ["photo", "sky", "air-far"]);
  assert.deepEqual(overviewWidgets(hassOf({ overviewHidden: "weather,photos" })), ["inside-far", "air-far", "event"]);
});
test("music: a card in the bottom row while it plays, none while it does not or is switched off", () => {
  const over = { "media_player.living": st("playing", { media_title: "So What", media_artist: "Miles Davis" }) };
  const shown = (o) => { const el = $(appOf(hassOf({ musicMode: "off", ...o })), '[data-widget="playing"]'); return !!el && !el.hidden; };
  for (const placement of ["far", "near"]) {
    assert.equal(shown({ placement, over }), true);
    assert.equal(shown({ placement, over: { "media_player.living": st("idle") } }), false);
    assert.equal(shown({ placement, over, overviewHidden: "music" }), false);
  }
});
test("every choice of parts fills the grid, in each layout and orientation", () => { /* all subsets of the seven parts × far, near, empty × landscape, portrait: rects(rows), and no "." unless nothing is left */ });
```

`overviewWidgets(hass)` lists the visible `[data-widget]` of `.amb-base`. Further tests, by name and assertion:
- "nothing switched on: the overview gives way to the list's first screen, alone it shows every part": hidden `photos,climate,weather,air,music,calendar,status`; with rotation `overview,energy` step is `energy`, with `overview` all widgets show.
- "only the music, and nothing plays: passed over": the same two assertions with everything but `music` hidden and the player `idle`; playing, step is `overview`.
- "only the music, and its pause runs out": paused 9 min 50 s ago, rotation `overview,energy`; after `mock.timers.tick(11000)` without a new `hass`, step is `energy`.
- "interleaved: no photo card while the pass's photo is not loaded" keeps its present assertion with the new list.
- `ambient-status.test.mjs`: the shortcuts show with rotation `overview` alone and are gone with `overview_hidden: ["status"]`; the event needs a readable calendar and not `calendar` in the list; the tests about `status` in a stored list go.
- `mini-card.test.mjs`: the small playing card's grey line is the artist, "Playing" or "Paused" without one.

Rewrite the existing tests that state the old rule ("the overview follows the rotation list", "only the photo left", "near: the room's climate …", "a change of the rotation list rebuilds", "far: the overview has no player card", "hide on an empty screen", "an overview without a card …") to the new one; do not keep both.

- [ ] **Step 2: Run, expect FAIL**: `node --test components/ramka/cards/ng/pages/ambient.test.mjs components/ramka/cards/ng/pages/ambient-status.test.mjs components/ramka/cards/ng/widgets/mini-card.test.mjs`
- [ ] **Step 3: Implement.** `screen` → `part` on the cards (`sky` and the empty layout's `outside` are `weather`; the near rooms strip is `climate`). The music is `playingCard(config, "strip", { group, far })` with `part: "music"`, last in the group of the event: `minis` far, `strip` near, and in the empty layout a new group `strip` in place of the area `event`. `buildLayout`'s last argument stays a Set or null, now of parts; Home passes none and keeps every card. The blank test uses `playerShows`, `eventVisible` and `shortcutHtml` for the parts that come and go. When a hiding card leaves no card visible, Ambient refreshes in a new task (`setTimeout`), not inside the widget's update. `quickTargets`, `resolveTarget` and `watchDuty` ask `overview_hidden` where they asked the rotation list for `status`.
- [ ] **Step 4: Run again, expect PASS**; then `npm test` for the rest of the Ramka
- [ ] **Step 5: Commit** "ramka: the overview shows its own parts, the music among them"

### Task 3: The card in Settings

**Files:**
- Modify: `cards/ng/pages/settings.js`, `translations/{en,de,pl}.json` (`ng.settings.overview.{title,sub,photos,climate,weather,air,music,calendar,status}`; `ng.settings.turn.event_preview`, `follow_rotation`, `show` and `hide` go when nothing else uses them)
- Test: `cards/ng/pages/settings.test.mjs`

**Interfaces:**
- Consumes: `overviewParts(ctx)` (Task 2), `overview_hidden` (Task 1).
- Produces: chips `[data-part="<id>"]`, class `on` while shown.

- [ ] **Step 1: Write the failing tests**
  - "the overview's parts: only what the home has, chosen = not hidden": a config with photo, temperature, weather and player, no CO₂, calendar or machines gives exactly `photos, climate, weather, music`, all `on`; a click on `climate` calls `input_text.set_value` with `"climate"`; with `"climate"` stored, a click on it writes `""`.
  - "an id this version does not know stays in the list": stored `"later,air"`, a click on `music` writes `"later,air,music"`.
  - "the rotation chips leave the overview alone": a click on `[data-rot="climate"]` writes only the rotation helper; there is no `[data-set="event_preview"]`.
  - "without the helper there is no Overview card".
- [ ] **Step 2: Run, expect FAIL**: `node --test components/ramka/cards/ng/pages/settings.test.mjs`
- [ ] **Step 3: Implement** the card right after *Turn through screens*, built like *Controls on this screen* (`.ckl` chips, `aria-pressed` on each).
- [ ] **Step 4: Run again, expect PASS**
- [ ] **Step 5: Commit** "ramka: Settings chooses what the overview shows"

### Task 4: Documents, version, and a look at it

**Files:**
- Modify: `component.yaml` (0.81.0), `UPGRADE.md`, `README.md` (the rotation paragraph, the `status` paragraph, the Settings table, "Ambient on NG screens"), the header comments of `ambient.js`, `ambient-far.js`, `ambient-near.js`, `tests/fixtures/ramka_golden/*`, `tools/ramka_ng_browser_check.mjs` and its test (the case count)

- [ ] **Step 1:** `UPGRADE.md`: "Nothing to do" plus what is seen: cards return that the rotation list had kept away, the music appears while it plays, *Next event* moved to the Overview card, a hidden event stays hidden.
- [ ] **Step 2:** Browser cases `ambient-overview-music` (far 1280×800 and 800×1280, near 1180×820, music mode off, playing) and `settings-overview` (1280×800, 390×844).
- [ ] **Step 3:** Run `node tools/ramka_ng_browser_check.mjs --out <scratch dir> --only ambient-overview-music` and `--only settings-overview`. Look at every picture: no cut text in the 88 px row with the event beside the music, no empty cell.
- [ ] **Step 4:** Run `python3 tools/ci_scope.py --commit` and `tools/ha-check.sh ramka`, expect both to pass.
- [ ] **Step 5: Commit** "ramka 0.81.0: the overview has its own list of cards (SPEC-111 amendment 2)"

After Task 4: a whole-branch review, then a trial render in a home, deployed only on its owner's yes. The pull request into `main` follows the owner's verdict.
