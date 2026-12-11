# The classic Ramka as a surface of the notices hub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The classic Ramka dashboard draws the notices hub in five places (pill, button, centre, banner, full screen) and returns people's answers to it, and stays exactly as today in a home without the hub.

**Architecture:** The rules NG already has (hub reading, strings, hub mode, text, respond) move to `components/ramka/cards/lib/notices.js`, which NG re-exports and the classic cards import. One new card, `custom:notices-card`, draws the five places in three body layers and one button inside the dashboard; the two weather cards step aside per SPEC-078's per-family rule. The hub gains a `restore` response and a one-level acknowledgement, `weather.warning` rises to `interrupt` for a red warning, and the Ramka's package wakes the screen.

**Tech Stack:** Plain ES modules (Lovelace resources, no bundler) with `node --test` suites on happy-dom; Jinja templates rendered by the `domosenso` CLI into Home Assistant packages and dashboards; pytest; headless Chrome through `tools/ramka_ng_browser_check.mjs`; Docker Home Assistant for `tools/notices-hub-check.py` and `tools/ha-check.sh`.

**Spec:** `.ai/specs/SPEC-080-2026-12-11-notices-classic.md`

## Global Constraints

- Public repository: fixtures and examples use fictional rooms (Living room, Kitchen, Hall); no household data, names, addresses, personal paths or private repository names. `tests/test_catalog_content.py::test_privacy` scans every file.
- Do not edit `AGENTS.md`. Do not push; never tag by hand.
- Hub mode is SPEC-078's: a state for the `notices` entity, a numeric `kinds_index`, the strings of the card's language loaded. Outside hub mode `notices-card` draws nothing and both weather cards behave as today.
- One implementation: hub reading, strings loading, hub mode, text resolution and the respond call exist only in `components/ramka/cards/lib/notices.js`. No classic card reads `hass.states["sensor.domosenso_notices"]` itself.
- NG's behaviour does not change: `components/ramka/cards/ng/**/*.test.mjs` pass unedited, and `node tools/ramka_ng_browser_check.mjs --out <dir> --only centre,header-hub,warnings-sheet,ambient-hub` ends `ok`.
- Config keys of `custom:notices-card`: `notices` (`sensor.domosenso_notices`), `notices_respond` (`script.domosenso_notice_respond`), `notices_strings` (`/local/domosenso/notices/<lang>.json`), `surface`, `mode`, `keep`, `open`, `screens`, `sheets`, `hide_when`.
- Body layers, attribute and z-index: `data-ramka-notices="top"` 9860, `data-ramka-notices="centre"` 9870, `data-ramka-notices="alarm"` 10010. Existing: music view 9800 and 9801, weather banner 9850, timer 9900, tap shield 9998, corners 9999. The notices button is inside the dashboard, `position: fixed; top: 14px; right: 16px; z-index: 6`.
- Times: a pressed place waits 30 s (`PRESS_MS = 30000`), a failure is said for 6 s (`SAY_MS = 6000`), the centre opened from the pill waits 3 s for mode `controls`, `keep` runs at most once a second, one run of sound is 300 s.
- Sizes: every button at least 44 px high; the weather banner's top is 16 px, 72 px under the pill, 96 px under the notice banner; in `beside` the warnings button is 72 px from the right edge.
- Responses sent: centre Later `snooze`, Dismiss `dismiss`, Show again `restore`; banner OK `acknowledge`; full screen Acknowledge `acknowledge`. No place sends `presented`. No place offers an `act` action.
- Card text comes from `card.notices.*` through `cards/lib/i18n.js` (`createT`); `cards/no-literals.test.mjs` fails on a German or Polish literal in a card. Everything from Home Assistant is written with `textContent`, never `innerHTML`.
- Texts, verbatim (`en` / `de` / `pl`), all under `card.notices`:

| key | en | de | pl |
|---|---|---|---|
| `centre` | Notices | Mitteilungen | Powiadomienia |
| `alerts` | {count} alerts | {count} Hinweise | Alerty: {count} |
| `active` | Needs attention | Braucht Aufmerksamkeit | Wymaga uwagi |
| `quiet` | Quiet | Leise | Ciche |
| `hidden` | Hidden | Ausgeblendet | Ukryte |
| `none` | Nothing needs attention | Nichts braucht Aufmerksamkeit | Nic nie wymaga uwagi |
| `later` | Later | Später | Później |
| `ok` | OK | OK | OK |
| `dismiss` | Dismiss | Ausblenden | Odrzuć |
| `restore` | Show again | Wieder anzeigen | Pokaż ponownie |
| `acknowledge` | Acknowledge | Bestätigen | Potwierdź |
| `open` | Show {page} | {page} zeigen | Pokaż: {page} |
| `details` | Details | Details | Szczegóły |
| `close` | Close | Schliessen | Zamknij |
| `since` | since {time} | seit {time} | od {time} |
| `until` | until {time} | bis {time} | do {time} |
| `until_end` | Hidden until it ends | Ausgeblendet, bis es vorbei ist | Ukryte, dopóki nie minie |
| `stale` | data out of date | Daten veraltet | dane nieaktualne |
| `respond_failed` | Answer not sent | Antwort nicht gesendet | Nie wysłano odpowiedzi |
| `respond_timeout` | No answer from the notices hub | Keine Antwort vom Mitteilungsdienst | Brak odpowiedzi systemu powiadomień |
| `sound_off` | Sound is off on this screen. Touch it to turn the sound on. | Der Ton ist auf diesem Bildschirm aus. Zum Einschalten berühren. | Dźwięk na tym ekranie jest wyłączony. Dotknij ekranu, aby go włączyć. |
| `page.climate` | Climate | Klima | Klimat |
| `page.air` | Air | Luft | Powietrze |
| `page.plants` | Plants | Pflanzen | Rośliny |
| `page.photos` | Photos | Fotos | Zdjęcia |
| `page.status` | Status | Status | Stan |

- Versions, each with an `UPGRADE.md` heading: `ramka` 0.41.0 → 0.42.0, `notices` 0.1.0 → 0.2.0, `weather` 0.4.0 → 0.5.0. After a version change run `uv run tools/catalog_index.py` and commit what it rewrites; `uv run tools/release_preflight.py --changed-since origin/main` must end `ok`.
- JavaScript tests: `node --test <files>`; never kill `node --test` by `timeout`. The DOM comes from `components/ramka/cards/testing/dom-env.mjs`, imported before the card.
- Before each commit: `npm test --silent`, `uv run pytest -q -n auto`, `uv run tools/catalog_check.py --strict` (0 errors). Commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Website impact: none until the tags exist; Task 9 records `uv run tools/website_changes.py --base origin/main` in its report, and any page about these versions stays `draft`.

## Review Focus

1. **The strings are not loaded yet, or `kinds_index` changes mid-session.** On every page load the hub's state arrives before the strings file. The card must draw nothing and the weather cards must stay `legacy` until the load ends, without a flash of `replaced`. Pinned in Task 4 (`draws nothing until the strings are loaded`) and Task 8 (`while the strings load the weather cards are as today`).
2. **A double tap.** With one level per acknowledgement, two receipts drop an alarm straight to the pill. A second tap inside 30 s must send nothing. Pinned in Task 7 (`a second tap on Acknowledge sends nothing`).
3. **Home Assistant rebuilds the dashboard.** It builds a new card and may run `disconnectedCallback` before or after the new `connectedCallback`. No layer or sound may outlive its card, and two cards must not leave two pills. Pinned in Task 7 (`a disconnected card removes its three layers and stops the sound`, `a second card on the page leaves one set of layers`).
4. **An older hub or a malformed notice.** Hub 0.1.0 has no `responses` attribute; a notice may lack `hub`, carry an attention value the card does not know, or `actions` that is not a list. No throw, no Show again, the notice counts as `glance`. Pinned in Task 1 (`a notice without hub or with an unknown attention is glance`) and Task 5 (`an older hub offers no Show again`).
5. **Text from Home Assistant with markup.** A title such as `<img src=x onerror=alert(1)>` is drawn as text in the pill, the banner, the centre and the full screen. Pinned in Task 5 (`a title with markup is drawn as text`) and Task 7 (same name).

---

### Task 1: The shared module

**Files:**
- Create: `components/ramka/cards/lib/notices.js` (by `git mv components/ramka/cards/ng/core/notices.js components/ramka/cards/lib/notices.js`)
- Create: `components/ramka/cards/ng/core/notices.js` (the re-export)
- Test: `components/ramka/cards/lib/notices.test.mjs` (new); `components/ramka/cards/ng/core/notices.test.mjs`, `ng/shell/centre.test.mjs`, `ng/shell/pill.test.mjs` unedited

**Interfaces:**
- Consumes: nothing new.
- Produces, all exported from `components/ramka/cards/lib/notices.js`: everything the NG file exports today (`loadStrings`, `stringsNow`, `stringsUrl`, `hubStrings`, `hubMode`, `textOf`, `centreParts`, `hubItems`, `attentionSensorItems`, `legacyFamily`, `coveredFamilies`, `respond`, `clearStrings`), plus:
  - `attentionOf(item) -> "silent" | "glance" | "interrupt" | "alarm"`
  - `ladder(ctx) -> {alarm: Item[], banner: Item[], pill: Item[]}`
  - `canRestore(ctx) -> boolean`
  - `weatherPlace(ctx) -> "legacy" | "beside" | "replaced"`
- `ctx` is `{hass, config: {notices, notices_respond, notices_strings, attention?, screen?: {id}}, lang, t(key, vars), state?(id)}`.

- [ ] **Step 1: Write the failing test** `components/ramka/cards/lib/notices.test.mjs`:

```js
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import * as lib from "./notices.js";
import * as ng from "../ng/core/notices.js";
const { loadStrings, clearStrings, attentionOf, ladder, canRestore, weatherPlace } = lib;

const HUB = "sensor.domosenso_notices", URL = "/local/domosenso/notices/<lang>.json";
const WITH_WEATHER = { "climate-air": { "notice.co2_high.title": "CO₂ is high in {room}" }, weather: { "notice.warning.title": "{event}" } };
const n = (id, attention, hub) => ({ notice: 1, id, kind: id.split("/")[0], class: "condition", attention, since: "2026-12-11T08:00:00+01:00",
  text: { title: id }, hub: hub === null ? undefined : { attention, hidden: false, hidden_until: null, acknowledged: false, stale: false, ...hub } });
const ctxOf = (notices, attrs = {}, state = "1") => ({ lang: "en", t: (k) => k, config: { notices: HUB, notices_strings: URL },
  hass: { states: { [HUB]: { state, attributes: { kinds_index: 3, notices, ...attrs } } } } });
const real = globalThis.fetch;
let file = WITH_WEATHER;
beforeEach(() => { clearStrings(); file = WITH_WEATHER; globalThis.fetch = async () => ({ ok: true, json: async () => file }); });
after(() => { globalThis.fetch = real; });
const load = () => loadStrings("/local/domosenso/notices/en.json", 3);

test("the NG module is the shared one", () => {
  assert.deepEqual(Object.keys(ng).sort(), Object.keys(lib).sort());
  assert.equal(ng.loadStrings, lib.loadStrings);
});
test("ladder splits the active part by the hub's attention, in the hub's order", async () => {
  await load();
  const ctx = ctxOf([n("demo-sensor.smoke/device:hall_detector", "alarm"), n("weather.warning", "interrupt"),
    n("climate-air.co2_high/room:living_room", "glance"), n("plants.dry/plant:fern", "glance", { attention: "silent" }),
    n("climate-air.co2_high/room:kitchen", "glance", { hidden: true })]);
  const keys = (items) => items.map((i) => i.key);
  const l = ladder(ctx);
  assert.deepEqual([keys(l.alarm), keys(l.banner), keys(l.pill)],
    [["demo-sensor.smoke/device:hall_detector"], ["weather.warning"], ["climate-air.co2_high/room:living_room"]]);
});
test("outside hub mode the ladder is empty", () => {
  assert.deepEqual(ladder(ctxOf([n("weather.warning", "interrupt")])), { alarm: [], banner: [], pill: [] });
});
test("a notice without hub or with an unknown attention is glance", async () => {
  await load();
  const ctx = ctxOf([n("weather.warning", "interrupt", null), n("weather.wind", "glance", { attention: "loud" }), { ...n("plants.dry/plant:fern", "glance"), actions: "open" }]);
  const l = ladder(ctx);
  assert.deepEqual([l.alarm.length, l.banner.map((i) => i.key), l.pill.map((i) => i.key)], [0, ["weather.warning"], ["weather.wind", "plants.dry/plant:fern"]]);
  assert.equal(attentionOf({ notice: null }), "glance");
});
test("canRestore reads the hub's responses", () => {
  assert.equal(canRestore(ctxOf([], { responses: ["dismiss", "restore"] })), true);
  assert.equal(canRestore(ctxOf([], { responses: ["dismiss"] })), false);
  assert.equal(canRestore(ctxOf([])), false);
  assert.equal(canRestore(ctxOf([], { responses: "restore" })), false);
});
test("weatherPlace: legacy without hub mode, beside without a weather entry, replaced with one", async () => {
  assert.equal(weatherPlace(ctxOf([])), "legacy");
  await load();
  assert.equal(weatherPlace(ctxOf([])), "replaced");
  assert.equal(weatherPlace(ctxOf([], {}, "unavailable")), "legacy");
  clearStrings(); file = { "climate-air": {} }; await load();
  assert.equal(weatherPlace(ctxOf([])), "beside");
});
```

  The third notice of the malformed test has no `hub` attention problem; it pins that `actions: "open"` does not throw (`itemOf` already guards with `Array.isArray`). `weather.warning` without `hub` falls back to its own `attention`.
- [ ] **Step 2: Run it.** `node --test components/ramka/cards/lib/notices.test.mjs` → fails with `ERR_MODULE_NOT_FOUND` for `lib/notices.js`.
- [ ] **Step 3: Move and extend.** `git mv` the file as above. In the moved file change no existing line except its header comment (name the new exports). Add the four exports after `hubItems`; `canRestore` uses the file's own `hubState(ctx)`; an attention value outside `ATTENTION`'s keys counts as `glance` in `attentionOf`. Write the new NG file as a header comment (what moved and why: SPEC-080) and the single statement `export * from "../../lib/notices.js";`. Find other readers with `grep -rn "core/notices" components tools tests` and leave their imports as they are.
- [ ] **Step 4: Run to pass.** `node --test components/ramka/cards/lib/notices.test.mjs components/ramka/cards/ng/core/notices.test.mjs components/ramka/cards/ng/shell/centre.test.mjs components/ramka/cards/ng/shell/pill.test.mjs` → all pass; `git diff --stat HEAD -- 'components/ramka/cards/ng/**/*.test.mjs'` → empty; `npm test --silent` → pass; `uv run pytest -q tests/test_install.py tests/test_ramka_ng.py` → pass; `node tools/ramka_ng_browser_check.mjs --out "$(mktemp -d)" --only centre,header-hub,warnings-sheet,ambient-hub` → `ok` (skip only where Chrome is absent, and say so in the report).
- [ ] **Step 5: Commit.** `git add components/ramka/cards/lib/notices.js components/ramka/cards/lib/notices.test.mjs components/ramka/cards/ng/core/notices.js` · `refactor(ramka): the notices rules in cards/lib, shared by NG and the classic cards (SPEC-080)`

### Task 2: The hub: `restore`, `responses`, one level per acknowledgement

**Files:**
- Modify: `components/notices/templates/package.yaml.j2` (`RESPONSES`; the receipts loop and the attention of `sensor.domosenso_notices`; its attribute `responses`)
- Modify: `schemas/receipt.schema.json` (`response` enum gains `restore`), `tools/notices.py` (`RESPONSE_CLASSES`, `validate_receipt`), `tools/notices-hub-check.py`
- Modify: `components/notices/component.yaml` (`version: 0.2.0`; the notes of `sensor.domosenso_notices` and `script.domosenso_notice_respond`), `components/notices/UPGRADE.md`, `docs/COMPATIBILITY.md` (the hub's row names `responses`; the enumeration row names `restore`)
- Modify: `.ai/specs/SPEC-076-2026-12-10-home-notices.md` (the `response` row gains `restore`, marked "added by SPEC-080"), `.ai/specs/SPEC-077-2026-12-10-notices-hub.md` (rule 5: one sentence each for `restore` and the acknowledgement's levels, marked the same way), `docs/superpowers/specs/2026-12-10-home-notices-design.md` (the responses table: a `restore` row; `acknowledge` applies to "event, reminder, activity end, interrupt, alarm")
- Test: `tests/test_notices_hub.py`, `tests/test_notices.py`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: `script.domosenso_notice_respond` accepts `response: restore`; `sensor.domosenso_notices` attribute `responses` (a list of strings, `restore` among them); `hub.attention` of an `alarm` notice is `interrupt` after one counted `acknowledge` and `glance` after two; `tools/notices.py::validate_receipt` accepts `acknowledge` at attention `interrupt` and `restore` for classes `condition`, `reminder`, `suggestion`.

- [ ] **Step 1: Write the failing tests.** In `tests/test_notices_hub.py`, after `test_acknowledge_lowers_to_glance`:

```python
def test_restore_undoes_a_dismissal_and_a_snooze(pkg):
    dismissed = [response(CO2["id"], "dismiss", T("08:45:00"))]
    restored = dismissed + [response(CO2["id"], "restore", T("08:50:00"))]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=restored))[CO2["id"]] == shown("glance")
    again = restored + [response(CO2["id"], "dismiss", T("08:55:00"))]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=again))[CO2["id"]]["hidden"] is True
    snoozed = [response(CO2["id"], "snooze", T("08:45:00"), until=T("09:30:00")),
               response(CO2["id"], "restore", T("08:50:00"))]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=snoozed))[CO2["id"]] == shown("glance")
    # Another notice's restore, and one of another occurrence, undo nothing.
    other = dismissed + [response(RUNNING["id"], "restore", T("08:50:00"))]
    assert hubs(hub(pkg, {SENSORS: [CO2]}, receipts=other))[CO2["id"]]["hidden"] is True
    today = {**FILTER, "occurrence": "2026-12-10"}
    mixed = [response(FILTER["id"], "dismiss", T("08:45:00"), occurrence="2026-12-10"),
             response(FILTER["id"], "restore", T("08:50:00"), occurrence="2026-12-09")]
    assert hubs(hub(pkg, {SENSORS: [today]}, receipts=mixed))[FILTER["id"]]["hidden"] is True


def test_restore_is_stored_and_leaves_the_strikes(pkg):
    block, sensor = block_of(pkg, RECEIPTS)
    this = entity()
    for given in ("dismiss", "dismiss", "restore"):
        this = run(block, sensor, event(RESPONSE, receipt(response=given)), this)
    assert this.state == "3" and this.attributes["receipts"][-1]["response"] == "restore"
    assert this.attributes["strikes"] == {"plants.dry": 2}


def test_each_acknowledgement_lowers_one_level(pkg):
    one = [response(STORM["id"], "acknowledge", T("08:45:00"))]
    assert hubs(hub(pkg, {AIR: [STORM]}, receipts=one))[STORM["id"]] == shown("interrupt", acknowledged=True)
    two = one + [response(STORM["id"], "acknowledge", T("08:50:00"))]
    assert hubs(hub(pkg, {AIR: [STORM]}, receipts=two))[STORM["id"]] == shown("glance", acknowledged=True)
    three = two + [response(STORM["id"], "acknowledge", T("08:55:00"))]
    assert hubs(hub(pkg, {AIR: [STORM]}, receipts=three))[STORM["id"]]["attention"] == "glance"
    # An acknowledged alarm is an interrupt to quiet hours and to the cap.
    late = hub(pkg, {AIR: [STORM]}, receipts=one, quiet=True, now=NOW.replace(hour=23))
    assert hubs(late)[STORM["id"]]["attention"] == "glance"
    full = hub(pkg, {AIR: [STORM]}, receipts=one, presented={"date": "2026-12-10", "count": 6})
    assert hubs(full)[STORM["id"]]["attention"] == "glance"


def test_the_hub_names_the_responses_it_stores(pkg):
    out = hub(pkg, {SENSORS: [CO2]})
    assert out.attributes["responses"] == ["presented", "acknowledge", "snooze", "dismiss", "useful",
                                           "not_useful", "wrong", "mute", "answer", "restore"]
```

  In `test_an_alarm_stays_in_quiet_hours_with_the_cap_reached` change the last assertion's expected value from `"glance"` to `"interrupt"`. In `tests/test_notices.py`:

```python
def test_restore_and_an_interrupts_acknowledgement_apply():
    base = {"id": "weather.warning", "revision": 2, "surface": "ramka", "at": "2026-12-11T09:00:00+01:00"}
    red = {"id": "weather.warning", "class": "condition", "attention": "interrupt"}
    assert validate_receipt({**base, "response": "acknowledge"}, red) == []
    assert validate_receipt({**base, "response": "restore"}, red) == []
    assert validate_receipt({**base, "response": "acknowledge"}, {**red, "attention": "glance"}) != []
    assert validate_receipt({**base, "response": "restore"}, {**red, "class": "event"}) != []
```

  (import `validate_receipt` from `notices` there if the file does not already.)
- [ ] **Step 2: Run them.** `uv run pytest -q tests/test_notices_hub.py tests/test_notices.py` → the five new tests and the changed one fail (`hidden is True`, `KeyError: 'responses'`, a schema problem for `restore`).
- [ ] **Step 3: Implement.**
  - `RESPONSES` gains `'restore'` last; the schema's enum and `RESPONSE_CLASSES["restore"] = ("condition", "reminder", "suggestion")` follow (`test_vocabularies_are_the_contract` keeps the three equal). In `validate_receipt`, `acknowledge` fits when `notice["attention"] in ("interrupt", "alarm")`.
  - In the hub macro, before the receipts loop, find the latest `restore` among the receipts that count for the notice (`h.restored`, a moment or none). A `dismiss` counts only when also `h.restored is none or at > h.restored`; a `snooze` only when its own `at` passes the same test. Count the `acknowledge` receipts (`h.acks`) instead of a flag.
  - Attention: let `base` be the lower of the notice's `attention` and the kind's ceiling. With `h.acks > 0`, cap `level` at `max(base - h.acks, 1)` before the quiet-hours and cap steps, so both see the lowered level. `hub.acknowledged` is `h.acks > 0`.
  - `sensor.domosenso_notices` gains the attribute `responses: "{{ [[ RESPONSES ]] }}"` beside `kinds_index`.
  - `tools/notices-hub-check.py`: step 5 expects `interrupt` after the first `acknowledge` on the alarm reminder and `glance` after a second; add after step 3 (the dismissed condition) a `restore` that expects `hidden` false and the kind's strikes unchanged, then dismiss again so the later steps find it hidden.
  - `components/notices/UPGRADE.md`: `## 0.2.0 (2026-12-11): Show again, and an alarm acknowledged in two steps`, saying what `restore` does to `hidden`, `hidden_until` and (nothing) to the strikes, the `responses` attribute, the acknowledgement's levels, and "What a home does: `update`; nothing else".
- [ ] **Step 4: Run to pass.** `uv run pytest -q tests/test_notices_hub.py tests/test_notices.py tests/test_docs.py` → pass; `uv run tools/catalog_index.py`; `uv run tools/catalog_check.py --strict` → 0 errors; `tools/ha-check.sh notices` → `fresh: 0 errors`; `uv run tools/notices-hub-check.py` → every line `ok`; `uv run tools/release_preflight.py --changed-since origin/main` → `ok notices 0.2.0`.
- [ ] **Step 5: Commit.** `git add components/notices schemas/receipt.schema.json tools/notices.py tools/notices-hub-check.py tests/test_notices_hub.py tests/test_notices.py docs/COMPATIBILITY.md docs/superpowers/specs/2026-12-10-home-notices-design.md .ai/specs/SPEC-076-2026-12-10-home-notices.md .ai/specs/SPEC-077-2026-12-10-notices-hub.md components/ramka/shell/domosenso_catalog.json` · `feat(notices): restore a hidden notice, acknowledge one level at a time (SPEC-080)`

### Task 3: A red weather warning interrupts

**Files:**
- Modify: `components/weather/notices.yaml` (`weather.warning`: `revision: 2`, `attention: interrupt`), `components/weather/templates/package.yaml.j2` (the warning notice's `attention`), `components/weather/component.yaml` (`version: 0.5.0`), `components/weather/UPGRADE.md`, `components/weather/README.md`
- Create: `components/weather/notices/examples/warning-red.json` (copy `warning.json`: level `red`, `severity: critical`, `attention: interrupt`, `because: ["red"]`; check how `tests/test_notices.py` lists examples with `grep -n examples tests/test_notices.py` and register it the same way)
- Test: `tests/test_weather_render.py`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: `sensor.weather_notices` emits `weather.warning` with `attention: interrupt` when the most severe warning's level is `red`, else `glance`; the kind's ceiling in the index is `interrupt`.

- [ ] **Step 1: Write the failing tests** in `tests/test_weather_render.py`, after `test_a_red_warning_is_critical`:

```python
def test_a_red_warning_interrupts(tmp_path):
    package = render(tmp_path, **FEED)
    red = {**STORM, "level": "red", "severity": 4, "event": "Severe thunderstorm"}
    _, notices, _, _ = _produce(package, _sky("gale", 75.0, "2", [red, BREEZE]))
    assert {n["id"]: n["attention"] for n in notices} == {"weather.warning": "interrupt", "weather.wind": "glance"}
    assert _valid(notices)
    for level in ("yellow", "orange", "purple"):
        _, notices, _, _ = _produce(package, _sky("calm", count="1", warnings=[{**STORM, "level": level}]))
        assert [n["attention"] for n in notices] == ["glance"]


def test_the_warning_kind_allows_an_interrupt():
    kinds = {k["id"]: k for k in yaml.safe_load((COMPONENT / "notices.yaml").read_text(encoding="utf-8"))["kinds"]}
    assert (kinds["weather.warning"]["attention"], kinds["weather.warning"]["revision"]) == ("interrupt", 2)
    assert (kinds["weather.wind"]["attention"], kinds["weather.wind"]["revision"]) == ("glance", 1)
```

- [ ] **Step 2: Run them.** `uv run pytest -q tests/test_weather_render.py -k "interrupt"` → both fail (`'glance' != 'interrupt'`).
- [ ] **Step 3: Implement.** In the producer the warning's `'attention'` becomes `'interrupt' if level == 'red' else 'glance'`, beside the `severity` expression that already reads `level`. `UPGRADE.md`: `## 0.5.0 (2026-12-11): a red weather warning interrupts`, naming the kind `weather.warning`, its `revision` 2 and ceiling `interrupt`, what a surface does with it (a banner on the classic Ramka with the hub; the pill on Ramka NG), and how a home lowers it: `script.domosenso_notice_set_policy` with `kind: weather.warning`, `attention: glance`.
- [ ] **Step 4: Run to pass.** `uv run pytest -q tests/test_weather_render.py tests/test_notices.py tests/test_weather_warnings.py` → pass; `uv run tools/catalog_index.py`; `uv run tools/catalog_check.py --strict` → 0 errors; `tools/ha-check.sh weather` → `fresh: 0 errors`; `uv run tools/release_preflight.py --changed-since origin/main` → `ok weather 0.5.0`.
- [ ] **Step 5: Commit.** `git add components/weather tests/test_weather_render.py tests/test_notices.py components/ramka/shell/domosenso_catalog.json` · `feat(weather): a red warning raises attention interrupt, weather.warning revision 2 (SPEC-080)`

### Task 4: The layer table, the pill and the button

**Files:**
- Create: `components/ramka/cards/lib/layers.js`, `components/ramka/cards/lib/layers.test.mjs`
- Create: `components/ramka/cards/lib/notices-classic.js`, `components/ramka/cards/lib/notices-classic.test.mjs`
- Create: `components/ramka/cards/notices-card.js`, `components/ramka/cards/notices-card.test.mjs`
- Create: `components/ramka/cards/testing/notices-fixtures.mjs` (browser-safe: no `node:` import)
- Modify: `components/ramka/component.yaml` (`version: 0.42.0`; `dashboard_cards` gains `cards/notices-card.js` with its comment), `components/ramka/UPGRADE.md` (heading `## 0.42.0 (2026-12-11): the classic Ramka reads the notices hub`, a first paragraph on the pill and the button), `components/ramka/translations/{en,de,pl}.json` (`card.notices.centre`, `card.notices.alerts`)

**Interfaces:**
- Consumes: Task 1's `hubMode`, `hubStrings`, `loadStrings`, `ladder`, `weatherPlace`; `allHold` of `cards/lib/weather-warnings.js`; `createT`, `language` of `cards/lib/i18n.js`.
- Produces:
  - `lib/layers.js`: `LAYERS = {music: 9800, musicTabs: 9801, weatherBanner: 9850, noticesTop: 9860, noticesCentre: 9870, timer: 9900, shield: 9998, corners: 9999, noticesAlarm: 10010}` (frozen).
  - `lib/notices-classic.js`: `classicCtx(hass, config) -> ctx`; `syncStrings(ctx, done)` (loads the strings of `hubStrings(ctx)`, calls `done()` when a load ends); `modeOf(hass, config) -> string | null`; `topPlace(ctx, hass, config) -> "none" | "pill" | "banner"`; `pillView(ctx, hass, config) -> null | {icon, text, count}`; `buttonView(ctx, hass, config) -> null | {count, alert, compact}`; `t` (the cards' translator, `createT({en, de, pl})`).
  - `notices-card.js`: element `notices-card`; `card.top` (the shadow root of `[data-ramka-notices="top"]`), `card.shadowRoot` holding `button.button`; `card.centreOpen` (boolean) and `card.openCentre()`; CSS hooks `.pill`, `.pill .text`, `.pill .count`, `.button`, `.button.alert`, `.button.compact`, `.button .count`.
  - `testing/notices-fixtures.mjs`: `HUB`, `MODE`, `SCREEN`, `CONFIG`, `STRINGS` (`{en, pl}`), `notice(kind, opts)`, `CO2`, `DRY`, `RED`, `SMOKE`, `hass(opts)`, `stubFetch()`.

- [ ] **Step 1: Write the fixtures** (`testing/notices-fixtures.mjs`), used by Tasks 4–8 and 10:

```js
export const HUB = "sensor.domosenso_notices", MODE = "input_select.ramka_mode", SCREEN = "sensor.ramka_screen";
export const CONFIG = { notices: HUB, notices_respond: "script.domosenso_notice_respond", notices_strings: "/local/domosenso/notices/<lang>.json",
  surface: "ramka", mode: MODE, keep: "script.ramka_show_controls", open: "script.ramka_notice_open", screens: SCREEN, sheets: ["warnings"] };
export const STRINGS = {
  en: { "climate-air": { "notice.co2_high.title": "CO₂ is high in {room}", "notice.co2_high.short": "{room} CO₂ {value}", "notice.co2_high.body": "{room}: {value} ppm, limit {limit}." },
    plants: { "notice.dry.title": "{plant} needs water", "notice.dry.short": "{plant} needs water", "notice.dry.body": "Moisture {value} %." },
    weather: { "notice.warning.title": "{event}", "notice.warning.short": "{event}", "notice.warning.body": "Official weather warning: {event}.", "notice.warning.because.red": "Red warning" } },
  pl: { "climate-air": { "notice.co2_high.title": "Wysokie CO₂: {room}", "notice.co2_high.short": "{room} CO₂ {value}", "notice.co2_high.body": "{room}: {value} ppm, limit {limit}." },
    plants: { "notice.dry.title": "Podlej: {plant}", "notice.dry.short": "Podlej: {plant}", "notice.dry.body": "Wilgotność {value} %." },
    weather: { "notice.warning.title": "{event}", "notice.warning.short": "{event}", "notice.warning.body": "Oficjalne ostrzeżenie pogodowe: {event}." } },
};
// A notice as the hub serves it. opts: key (the id's subject part), attention, severity, vars, text, page, sheet, hub, cls.
export function notice(kind, { key, attention = "glance", severity = "warning", vars = {}, text, page, sheet, hub = {}, cls = "condition", ...rest } = {}) {
  const name = kind.split(".")[1];
  return { notice: 1, id: key ? `${kind}/${key}` : kind, kind, class: cls, status: "active", revision: 1, severity, attention, certainty: "observed",
    since: "2026-12-11T08:00:00+01:00", updated: "2026-12-11T08:30:00+01:00",
    text: text ?? { title_key: `notice.${name}.title`, body_key: `notice.${name}.body`, short_key: `notice.${name}.short`, vars },
    actions: page ? [{ id: "open", type: "open", page, ...(sheet ? { sheet } : {}) }] : [],
    hub: { attention, hidden: false, hidden_until: null, acknowledged: false, stale: false, ...hub }, ...rest };
}
export const CO2 = notice("climate-air.co2_high", { key: "room:living_room", vars: { room: "Living room", value: 1420, limit: 1200 }, page: "air" });
export const DRY = notice("plants.dry", { key: "plant:fern", severity: "info", vars: { plant: "Fern", value: 12 }, page: "plants" });
export const RED = notice("weather.warning", { attention: "interrupt", severity: "critical", vars: { event: "Severe thunderstorm", level: "red" }, page: "climate", sheet: "warnings", because: ["red"] });
export const SMOKE = notice("demo-sensor.smoke", { key: "device:hall_detector", attention: "alarm", severity: "critical", text: { title: "Smoke in the hall", body: "The hall detector reports smoke." } });
const RESPONSES = ["presented", "acknowledge", "snooze", "dismiss", "useful", "not_useful", "wrong", "mute", "answer", "restore"];
// A hass with the hub. opts: notices, mode, lang, responses (null: a hub of 0.1.0), index (null: no kinds_index), hub (false: no hub entity), extra (states).
export function hass({ notices = [], mode = "ambient", lang = "en", responses = RESPONSES, index = 7, hub = true, extra = {} } = {}) {
  const calls = [];
  const states = { [MODE]: { state: mode, attributes: {} },
    [SCREEN]: { state: mode, attributes: { screens: ["climate", "air", "plants", "photos", "status"].map((id) => ({ id, label: id, icon: "mdi:circle" })) } }, ...extra };
  if (hub) states[HUB] = { state: String(notices.filter((x) => !x.hub?.hidden).length),
    attributes: { component: "notices", notices, dropped: [], ...(index == null ? {} : { kinds_index: index }), ...(responses ? { responses } : {}) } };
  return { language: lang, locale: { language: lang }, config: { time_zone: "UTC" }, states, calls,
    callService(domain, service, data) { calls.push([domain, service, data]); return this.reply ? this.reply(domain, service, data) : Promise.resolve(); } };
}
// Answers the strings files from STRINGS; returns a function that puts the real fetch back.
export function stubFetch(files = STRINGS) {
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => { const lang = /\/([a-z]{2})\.json/.exec(String(u))?.[1]; return files[lang] ? { ok: true, json: async () => files[lang] } : { ok: false, status: 404, json: async () => ({}) }; };
  return () => { globalThis.fetch = real; };
}
```

- [ ] **Step 2: Write the failing tests.** `lib/layers.test.mjs`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { LAYERS } from "./layers.js";
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("the layers, bottom to top", () => {
  assert.deepEqual(LAYERS, { music: 9800, musicTabs: 9801, weatherBanner: 9850, noticesTop: 9860, noticesCentre: 9870, timer: 9900, shield: 9998, corners: 9999, noticesAlarm: 10010 });
  const z = Object.values(LAYERS);
  assert.deepEqual(z, [...z].sort((a, b) => a - b));
  assert.equal(new Set(z).size, z.length);
  assert.ok(Object.isFrozen(LAYERS));
});
test("the other cards' literals are the table's", () => {
  for (const [file, literal] of [["lib/hifisync-music.js", "zIndex: '9800'"], ["lib/hifisync-music.js", "zIndex: '9801'"],
    ["weather-banner-card.js", "const LAYER_Z = '9850'"], ["timer-status-card.js", "const LAYER_Z='9900'"],
    ["corner-taps-card.js", 'zIndex: "9998"'], ["corner-taps-card.js", 'zIndex: "9999"']]) assert.ok(read(file).includes(literal), `${file}: ${literal}`);
});
```

  `lib/notices-classic.test.mjs`:

```js
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { clearStrings, loadStrings } from "./notices.js";
import { classicCtx, topPlace, pillView, buttonView, syncStrings } from "./notices-classic.js";
import { CONFIG, CO2, DRY, RED, SMOKE, STRINGS, hass, stubFetch } from "../testing/notices-fixtures.mjs";

let restore;
beforeEach(() => { clearStrings(); restore?.(); restore = stubFetch(); });
after(() => restore?.());
const loaded = (lang = "en") => loadStrings(`/local/domosenso/notices/${lang}.json`, 7);
const view = (fn, h, config = CONFIG) => fn(classicCtx(h, config), h, config);

test("classicCtx carries the hub keys, the language and the surface", () => {
  const ctx = classicCtx(hass({ lang: "pl" }), CONFIG);
  assert.deepEqual([ctx.lang, ctx.config.notices, ctx.config.screen.id, ctx.config.attention], ["pl", "sensor.domosenso_notices", "ramka", undefined]);
  assert.equal(ctx.t("card.notices.alerts", { count: 3 }), "Alerty: 3");
});
test("the pill: nothing, one notice by its short text, several by their count", async () => {
  await loaded();
  assert.equal(view(pillView, hass()), null);
  assert.deepEqual(view(pillView, hass({ notices: [CO2] })), { icon: "mdi:molecule-co2", text: "Living room CO₂ 1420", count: 1 });
  assert.deepEqual(view(pillView, hass({ notices: [CO2, DRY] })), { icon: "mdi:alert", text: "2 alerts", count: 2 });
});
test("the pill is the ambient pages' and gives way to the banner", async () => {
  await loaded();
  for (const mode of ["controls", "calendar", "off", "unavailable"]) assert.equal(view(pillView, hass({ notices: [CO2], mode })), null);
  assert.equal(view(pillView, hass({ notices: [RED, CO2] })), null);
  assert.equal(view(topPlace, hass({ notices: [RED, CO2] })), "banner");
  assert.equal(view(topPlace, hass({ notices: [CO2] })), "pill");
  assert.equal(view(topPlace, hass()), "none");
  assert.equal(view(topPlace, hass({ notices: [CO2], mode: "controls" })), "none");
});
test("the button: on the controls in hub mode, grey without a count when nothing needs attention", async () => {
  await loaded();
  assert.deepEqual(view(buttonView, hass({ mode: "controls" })), { count: 0, alert: false, compact: false });
  assert.deepEqual(view(buttonView, hass({ mode: "controls", notices: [SMOKE, RED, CO2, { ...DRY, hub: { ...DRY.hub, hidden: true } }] })), { count: 3, alert: true, compact: false });
  assert.equal(view(buttonView, hass({ notices: [CO2] })), null);
  const plan = { ...CONFIG, hide_when: [{ entity: "input_boolean.ramka_controls_plan", state: "on" }] };
  assert.equal(view(buttonView, hass({ mode: "controls", extra: { "input_boolean.ramka_controls_plan": { state: "on", attributes: {} } } }), plan), null);
});
test("the button is compact beside the weather warnings button", async () => {
  restore(); restore = stubFetch({ en: { "climate-air": STRINGS.en["climate-air"] } });
  await loaded();
  assert.equal(view(buttonView, hass({ mode: "controls", notices: [CO2] })).compact, true);
});
test("outside hub mode every view is empty", async () => {
  for (const h of [hass({ notices: [CO2] }), hass({ notices: [CO2], mode: "controls" })]) for (const fn of [pillView, buttonView]) assert.equal(view(fn, h), null);
  await loaded();
  assert.equal(view(pillView, hass({ notices: [CO2], hub: false })), null);
  assert.equal(view(pillView, hass({ notices: [CO2], index: null })), null);
});
test("syncStrings loads once per index and tells when it ends", async () => {
  const h = hass({ notices: [CO2] });
  let done = 0;
  await new Promise((r) => syncStrings(classicCtx(h, CONFIG), () => { done += 1; r(); }));
  assert.equal(done, 1);
  assert.equal(view(topPlace, h), "pill");
});
```

  `notices-card.test.mjs`:

```js
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import "./testing/dom-env.mjs";
import "./notices-card.js";
import { clearStrings, loadStrings } from "./lib/notices.js";
import { LAYERS } from "./lib/layers.js";
import { CONFIG, CO2, DRY, hass, stubFetch } from "./testing/notices-fixtures.mjs";

let restore;
beforeEach(() => { clearStrings(); restore?.(); restore = stubFetch(); document.body.replaceChildren(); });
after(() => restore?.());
const loaded = (lang = "en") => loadStrings(`/local/domosenso/notices/${lang}.json`, 7);
export function mount(h, config = CONFIG) {
  const card = document.createElement("notices-card");
  card.setConfig(config); card.hass = h; document.body.append(card);
  return card;
}
const layer = (name) => document.querySelector(`[data-ramka-notices="${name}"]`);

test("draws nothing until the strings are loaded", async () => {
  const card = mount(hass({ notices: [CO2] }));
  assert.equal(card.top.querySelector(".pill")?.hidden ?? true, true);
  assert.equal(card.shadowRoot.querySelector(".button")?.hidden ?? true, true);
  await loaded(); await Promise.resolve();
  card.hass = hass({ notices: [CO2] });
  assert.equal(card.top.querySelector(".pill").hidden, false);
});
test("the pill in its body layer: one notice by name, several by count", async () => {
  await loaded();
  const card = mount(hass({ notices: [CO2] }));
  assert.equal(layer("top").style.zIndex, String(LAYERS.noticesTop));
  assert.equal(card.top.querySelector(".pill .text").textContent, "Living room CO₂ 1420");
  card.hass = hass({ notices: [CO2, DRY] });
  assert.equal(card.top.querySelector(".pill .text").textContent, "2 alerts");
  card.hass = hass();
  assert.equal(card.top.querySelector(".pill").hidden, true);
});
test("a tap on the pill is its own, shows the controls and asks for the centre", async () => {
  await loaded();
  const h = hass({ notices: [CO2] });
  const card = mount(h);
  const pill = card.top.querySelector(".pill");
  assert.ok(layer("top").hasAttribute("data-own-tap") && layer("top").hasAttribute("data-own-swipe"));
  pill.click();
  assert.deepEqual(h.calls, [["script", "ramka_show_controls", {}]]);
  assert.equal(card.centreOpen, true);
});
test("the button on the controls: grey without a count, in the alert colour with one", async () => {
  await loaded();
  const card = mount(hass({ mode: "controls" }));
  const button = card.shadowRoot.querySelector(".button");
  assert.deepEqual([button.hidden, button.classList.contains("alert"), button.querySelector(".count").hidden], [false, false, true]);
  assert.equal(button.textContent.trim(), "Notices");
  card.hass = hass({ mode: "controls", notices: [CO2, DRY] });
  assert.deepEqual([button.classList.contains("alert"), button.querySelector(".count").textContent], [true, "2"]);
  button.click();
  assert.equal(card.centreOpen, true);
  card.hass = hass({ notices: [CO2] });
  assert.equal(button.hidden, true);
});
```

- [ ] **Step 3: Run them.** `node --test components/ramka/cards/lib/layers.test.mjs components/ramka/cards/lib/notices-classic.test.mjs components/ramka/cards/notices-card.test.mjs` → fail with `ERR_MODULE_NOT_FOUND` (`layers.js`, `notices-classic.js`, `notices-card.js`).
- [ ] **Step 4: Implement.**
  - `lib/layers.js`: the frozen table and a comment naming SPEC-080's layer table.
  - `lib/notices-classic.js`: `classicCtx` returns `{hass, lang: language(hass), t: (key, vars) => t(hass, key, vars), config: {notices, notices_respond, notices_strings, screen: {id: config.surface}}, state: (id) => ...}`; `modeOf` is the state of `config.mode`, `null` without it; `topPlace` is `"none"` outside hub mode or mode `ambient`, else `"banner"` when `ladder(ctx).banner` has an item, `"pill"` when `ladder(ctx).pill` has one. `buttonView` is `null` outside hub mode, outside mode `controls`, or while `config.hide_when` holds (`allHold`); its `count` is the three ladder lists together; `compact` is `weatherPlace(ctx) === "beside"`. `pillView` uses the item's `icon` and `label` for one, `mdi:alert` and `card.notices.alerts` for several.
  - `notices-card.js`, in the style of `weather-banner-card.js` and `weather-warnings-card.js`: `setConfig`, `set hass` (calls `syncStrings(ctx, () => this._render())`, then `_render`), `getCardSize() 0`, `getGridOptions() {columns: "full", rows: 0}`. `connectedCallback` creates the `top` body layer once (a `div` with `data-ramka-notices="top"`, `data-own-tap`, `data-own-swipe`, `position: fixed; inset: 0; pointer-events: none`, `z-index` `LAYERS.noticesTop`, an open shadow root) and appends it to `document.body`; `disconnectedCallback` removes it. The pill: `button.pill` (`pointer-events: auto`, `position: fixed; top: 16px; left: 16px; min-height: 44px; max-width: calc(50vw - 32px)`, the weather banner's look in the alert colour) with `ha-icon`, `span.text` (ellipsis), `span.count`. The button in the card's own shadow root: `:host{position:fixed;top:14px;right:16px;z-index:6}`, `button.button` 44 px high with a bell `ha-icon`, the text `card.notices.centre` (left out when `.compact`), `span.count`; the host carries `data-own-tap`. `_keep()` as `weather-warnings-card` (at most once a second). `openCentre()` sets `centreOpen = true`; the pill's click runs `_keep()` first.
  - Translations: the two keys in the three files, verbatim from Global Constraints. `component.yaml` and `UPGRADE.md` as listed under Files.
- [ ] **Step 5: Run to pass.** The three files of Step 3 → pass; `npm test --silent` → pass (`no-literals.test.mjs` included); `uv run tools/catalog_index.py`; `uv run pytest -q tests/test_install.py tests/test_catalog_content.py tests/test_ramka_render.py` → pass; `uv run tools/catalog_check.py --strict` → 0 errors; `uv run tools/release_preflight.py --changed-since origin/main` → `ok ramka 0.42.0`.
- [ ] **Step 6: Commit.** `git add components/ramka/cards/lib/layers.js components/ramka/cards/lib/layers.test.mjs components/ramka/cards/lib/notices-classic.js components/ramka/cards/lib/notices-classic.test.mjs components/ramka/cards/notices-card.js components/ramka/cards/notices-card.test.mjs components/ramka/cards/testing/notices-fixtures.mjs components/ramka/component.yaml components/ramka/UPGRADE.md components/ramka/translations components/ramka/shell/domosenso_catalog.json` · `feat(ramka): the classic notice pill and button read the hub (SPEC-080)`

### Task 5: The centre

**Files:**
- Create: `components/ramka/cards/lib/notices-centre.js`, `components/ramka/cards/lib/notices-centre.test.mjs`
- Modify: `components/ramka/cards/lib/notices-classic.js` (+ its test), `components/ramka/cards/notices-card.js` (+ its test), `components/ramka/translations/{en,de,pl}.json` (`active`, `quiet`, `hidden`, `none`, `later`, `dismiss`, `restore`, `open`, `details`, `close`, `since`, `until`, `until_end`, `stale`, `respond_failed`, `respond_timeout`, `page.*`), `components/ramka/UPGRADE.md` (a paragraph under 0.42.0)

**Interfaces:**
- Consumes: Task 1's `centreParts`, `canRestore`, `respond`; Task 4's `classicCtx`, `modeOf`, `t`, `card.centreOpen`, `card.openCentre()`, `LAYERS.noticesCentre`, the fixtures.
- Produces:
  - `lib/notices-classic.js`: `PRESS_MS = 30000`, `SAY_MS = 6000`; `pageOf(item, hass, config) -> string | null` (the item's `page` when among the ids of `screens`' attribute `screens`); `lineButtons(ctx, item, part, hass, config) -> string[]` of `"open"`, `"details"`, `"snooze"`, `"dismiss"`, `"restore"`, in that order; `pressesOf({send, redraw}) -> {busy(key) -> boolean, said(key) -> "respond_failed" | "respond_timeout" | null, press(item, response), sync(items), destroy()}` where `send(item, response)` returns a promise.
  - `lib/notices-centre.js`: `centreOf(root, api) -> {update(), destroy()}`, `api = {ctx(), hass(), config(), presses, close(), keep(), open(page), sheet(name)}`.
  - `notices-card.js`: `card.centre` (the shadow root of `[data-ramka-notices="centre"]`); `card.presses` (one tracker for the card); the window event `domosenso-ramka-sheet` with `detail: {sheet: "warnings"}`; CSS hooks `.backdrop`, `.panel`, `.close`, `section[data-part="active|quiet|hidden"]`, `.line[data-key]`, `.line .title`, `.line .body`, `.line .meta`, `.line .said`, `button[data-respond]`, `button[data-open]`, `button[data-sheet]`, `.none`.

- [ ] **Step 1: Write the failing tests.** Add to `lib/notices-classic.test.mjs` (import `lineButtons`, `pageOf`, `pressesOf`, `PRESS_MS`, `SAY_MS`, and `centreParts` from `./notices.js`):

```js
const first = (h, part = "active") => centreParts(classicCtx(h, CONFIG))[part][0];
const buttons = (h, part = "active") => lineButtons(classicCtx(h, CONFIG), first(h, part), part, h, CONFIG);

test("a line's buttons by its notice", async () => {
  await loaded();
  assert.deepEqual(buttons(hass({ notices: [CO2] })), ["open", "snooze", "dismiss"]);
  assert.deepEqual(buttons(hass({ notices: [RED] })), ["open", "details", "snooze", "dismiss"]);
  assert.deepEqual(buttons(hass({ notices: [{ ...CO2, hub: { ...CO2.hub, attention: "silent" } }] }), "quiet"), ["open", "snooze", "dismiss"]);
  // An alarm, also acknowledged down to the banner or the pill, lasts until its cause ends.
  assert.deepEqual(buttons(hass({ notices: [{ ...SMOKE, hub: { ...SMOKE.hub, attention: "interrupt", acknowledged: true } }] })), []);
  assert.deepEqual(buttons(hass({ notices: [{ ...CO2, class: "event" }] })), ["open"]);
  // A page this screen does not have, a sheet the card was not given.
  assert.deepEqual(buttons(hass({ notices: [{ ...CO2, actions: [{ id: "open", type: "open", page: "controls" }] }] })), ["snooze", "dismiss"]);
  const h = hass({ notices: [RED] });
  assert.deepEqual(lineButtons(classicCtx(h, CONFIG), first(h), "active", h, { ...CONFIG, sheets: [] }), ["open", "snooze", "dismiss"]);
});
test("a hidden line offers Show again; an older hub offers no Show again", async () => {
  await loaded();
  const hidden = { ...CO2, hub: { ...CO2.hub, hidden: true } };
  assert.deepEqual(buttons(hass({ notices: [hidden] }), "hidden"), ["restore"]);
  assert.deepEqual(buttons(hass({ notices: [hidden], responses: null }), "hidden"), []);
});
test("a press is busy until the hub answers, 30 s pass or the call is rejected", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent = []; let redraws = 0; let fail = false;
  const p = pressesOf({ send: (item, r) => { sent.push([item.key, r]); return fail ? Promise.reject(new Error("no")) : Promise.resolve(); }, redraw: () => { redraws += 1; } });
  const item = { key: CO2.id, notice: CO2 };
  p.press(item, "snooze"); p.press(item, "dismiss");
  assert.deepEqual(sent, [[CO2.id, "snooze"]]);
  assert.equal(p.busy(CO2.id), true);
  p.sync([item]); assert.equal(p.busy(CO2.id), true);
  p.sync([{ key: CO2.id, notice: { ...CO2, hub: { ...CO2.hub, hidden: true } } }]); assert.equal(p.busy(CO2.id), false);
  p.press(item, "snooze"); t.mock.timers.tick(PRESS_MS);
  assert.deepEqual([p.busy(CO2.id), p.said(CO2.id)], [false, "respond_timeout"]);
  t.mock.timers.tick(SAY_MS); assert.equal(p.said(CO2.id), null);
  fail = true; p.press(item, "dismiss"); await Promise.resolve(); await Promise.resolve();
  assert.deepEqual([p.busy(CO2.id), p.said(CO2.id)], [false, "respond_failed"]);
  p.press(item, "dismiss"); p.sync([]); assert.equal(p.busy(CO2.id), false);
  assert.ok(redraws >= 4);
  p.destroy();
});
```

  Add to `notices-card.test.mjs` (import `RED`, `SMOKE`, `STRINGS`):

```js
const open = async (h) => { await loaded(h.language); const card = mount(h); card.openCentre(); card.hass = h; return card; };
const lines = (card, part) => [...card.centre.querySelectorAll(`section[data-part="${part}"] .line`)].map((l) => l.dataset.key);

test("the centre: three parts, an empty one left out, over the controls only", async () => {
  const quiet = { ...DRY, hub: { ...DRY.hub, attention: "silent" } }, hidden = { ...CO2, id: "climate-air.co2_high/room:kitchen", hub: { ...CO2.hub, hidden: true, hidden_until: "2026-12-11T09:15:00+01:00" } };
  const card = await open(hass({ mode: "controls", notices: [RED, CO2, quiet, hidden] }));
  assert.equal(layer("centre").style.zIndex, String(LAYERS.noticesCentre));
  assert.deepEqual([lines(card, "active"), lines(card, "quiet"), lines(card, "hidden")], [[RED.id, CO2.id], [DRY.id], [hidden.id]]);
  assert.match(card.centre.querySelector(`section[data-part="hidden"] .meta`).textContent, /until 08:15/);
  assert.equal(card.centre.querySelector(".none").hidden, true);
  card.hass = hass({ mode: "controls", notices: [CO2] });
  assert.equal(card.centre.querySelector('section[data-part="quiet"]'), null);
  card.hass = hass({ mode: "controls" });
  assert.equal(card.centre.querySelector(".none").textContent, "Nothing needs attention");
});
test("Later, Dismiss and Show again go through the hub's script with the surface", async () => {
  const hidden = { ...DRY, hub: { ...DRY.hub, hidden: true } };
  const h = hass({ mode: "controls", notices: [CO2, hidden] });
  const card = await open(h);
  const tap = (key, r) => card.centre.querySelector(`.line[data-key="${key}"] [data-respond="${r}"]`).click();
  tap(CO2.id, "snooze"); tap(hidden.id, "restore");
  const sent = h.calls.filter(([, s]) => s === "domosenso_notice_respond").map(([, , d]) => d);
  assert.deepEqual(sent, [{ id: CO2.id, response: "snooze", revision: 1, surface: "ramka" }, { id: DRY.id, response: "restore", revision: 1, surface: "ramka" }]);
  assert.equal(card.centre.querySelector(`.line[data-key="${CO2.id}"] [data-respond="dismiss"]`).disabled, true);
});
test("the centre closes by Close, by the mode leaving the controls, and waits 3 s for them", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const card = await open(hass({ mode: "controls", notices: [CO2] }));
  assert.equal(card.centre.querySelector(".backdrop").hidden, false);
  card.centre.querySelector(".close").click();
  assert.deepEqual([card.centreOpen, card.centre.querySelector(".backdrop").hidden], [false, true]);
  card.openCentre(); card.hass = hass({ mode: "ambient", notices: [CO2] });
  assert.equal(card.centreOpen, true);                       // opened from the pill: the controls are on their way
  card.hass = hass({ mode: "controls", notices: [CO2] });
  assert.equal(card.centre.querySelector(".backdrop").hidden, false);
  card.hass = hass({ mode: "ambient", notices: [CO2] });
  assert.equal(card.centreOpen, false);                      // the controls' idle timeout
  card.openCentre(); t.mock.timers.tick(3001); card.hass = hass({ mode: "ambient", notices: [CO2] });
  assert.equal(card.centreOpen, false);
});
test("Show opens the page and closes; Details hands over to the warnings list", async () => {
  const h = hass({ mode: "controls", notices: [RED] });
  const card = await open(h);
  const seen = [];
  window.addEventListener("domosenso-ramka-sheet", (e) => seen.push(e.detail));
  card.centre.querySelector('[data-sheet="warnings"]').click();
  assert.deepEqual([seen, card.centreOpen], [[{ sheet: "warnings" }], false]);
  card.openCentre(); card.hass = h;
  const show = card.centre.querySelector('[data-open="climate"]');
  assert.equal(show.textContent, "Show Climate");
  show.click();
  assert.deepEqual(h.calls.at(-1), ["script", "ramka_notice_open", { page: "climate" }]);
  assert.equal(card.centreOpen, false);
});
test("every tap in the centre keeps the controls up, once a second", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const h = hass({ mode: "controls", notices: [CO2] });
  const card = await open(h);
  const panel = card.centre.querySelector(".panel");
  panel.click(); panel.click();
  t.mock.timers.tick(1001); panel.click();
  assert.equal(h.calls.filter(([, s]) => s === "ramka_show_controls").length, 2);
});
test("a title with markup is drawn as text", async () => {
  const evil = { ...SMOKE, id: "demo-sensor.note", kind: "demo-sensor.note", attention: "glance", hub: { ...SMOKE.hub, attention: "glance" }, text: { title: "<img src=x onerror=alert(1)>", body: "<b>bold</b>" } };
  const card = await open(hass({ mode: "controls", notices: [evil] }));
  assert.equal(card.centre.querySelector("img"), null);
  assert.equal(card.centre.querySelector(".line .title").textContent, "<img src=x onerror=alert(1)>");
});
test("the centre in Polish", async () => {
  const card = await open(hass({ mode: "controls", lang: "pl", notices: [CO2] }));
  assert.equal(card.centre.querySelector('[data-open="air"]').textContent, "Pokaż: Powietrze");
  assert.equal(card.centre.querySelector('section[data-part="active"] .pt').textContent, "Wymaga uwagi");
});
```

  `lib/notices-centre.test.mjs` holds one test that `centreOf(root, api).destroy()` removes its listeners (a click after it calls nothing of `api`).
- [ ] **Step 2: Run them.** `node --test components/ramka/cards/lib/notices-classic.test.mjs components/ramka/cards/lib/notices-centre.test.mjs components/ramka/cards/notices-card.test.mjs` → the new tests fail (`lineButtons is not a function`, `card.centre` undefined).
- [ ] **Step 3: Implement.**
  - `lineButtons`: part `hidden` → `["restore"]` when `canRestore(ctx)`, else `[]`. Otherwise `"open"` when `pageOf` gives a page; `"details"` when the item's `sheet` is in `config.sheets`; `"snooze"`, `"dismiss"` when `item.cls === "condition"` and the notice's own `attention` is not `alarm`.
  - `pressesOf` as its tests state; the hub block is compared as `JSON.stringify(item.notice?.hub ?? null)`; every change of busy or said calls `redraw()`.
  - `notices-centre.js`: builds `.backdrop > .panel[role="dialog"][aria-modal="true"]` with `header` (`h2` `card.notices.centre`, `button.close`), a `section` per non-empty part (`div.pt` its title; per item `div.line[data-key]` with `ha-icon`, `.title`, `.body`, `.meta`: the reasons, `since` as "08:00" today else weekday and time, `card.notices.stale` when stale, for a hidden line `until` or `until_end`; `.said` when `presses.said(key)`; then its buttons), and `div.none`. The panel's bottom padding is 72 px. Every text node through `textContent`. One click listener on the root: `.close` → `api.close()`; `[data-respond]` → `api.presses.press(item, name)`; `[data-open]` → `api.open(page)`; `[data-sheet]` → `api.sheet(name)`; any click inside `.panel` → `api.keep()`.
  - `notices-card.js`: the `centre` body layer (`data-ramka-notices="centre"`, `data-own-tap`, `data-own-swipe`, `z-index` `LAYERS.noticesCentre`), created and removed with the card. `card.presses = pressesOf({send: (item, r) => respond(ctx, item, r), redraw})`, synced on every `hass` with all items of `centreParts`. The centre shows while `centreOpen` and mode `controls`; `openCentre()` remembers the time; a `hass` with another mode closes it when the mode was `controls` since it opened, or when 3 s have passed. `open(page)` calls `hass.callService("script", <name of config.open>, {page})` and closes; `sheet(name)` dispatches the window event and closes.
- [ ] **Step 4: Run to pass.** The three files of Step 2 → pass; `npm test --silent` → pass; `uv run pytest -q tests/test_catalog_content.py` → pass; `uv run tools/catalog_check.py --strict` → 0 errors.
- [ ] **Step 5: Commit.** `git add components/ramka/cards/lib/notices-centre.js components/ramka/cards/lib/notices-centre.test.mjs components/ramka/cards/lib/notices-classic.js components/ramka/cards/lib/notices-classic.test.mjs components/ramka/cards/notices-card.js components/ramka/cards/notices-card.test.mjs components/ramka/translations components/ramka/UPGRADE.md` · `feat(ramka): the classic notice centre with Later, Dismiss and Show again (SPEC-080)`

### Task 6: The banner

**Files:**
- Modify: `components/ramka/cards/lib/notices-classic.js` (+ test), `components/ramka/cards/notices-card.js` (+ test), `components/ramka/translations/{en,de,pl}.json` (`ok`), `components/ramka/UPGRADE.md`

**Interfaces:**
- Consumes: Task 1's `ladder`; Task 4's `topPlace`, `card.top`, `card.openCentre()`; Task 5's `pageOf`, `card.presses`, the keys `card.notices.open`, `card.notices.page.*`; its own key `card.notices.ok`.
- Produces: `bannerView(ctx, hass, config) -> null | {item, more, page}` (`more`: the other items of `ladder.banner` and `ladder.pill`; `page`: `pageOf` or `null`); CSS hooks in `card.top`: `.banner`, `.banner .text`, `.banner .title`, `.banner .body`, `.banner .more`, `.banner .said`, `.banner [data-respond="acknowledge"]`, `.banner [data-open]`.

- [ ] **Step 1: Write the failing tests.** In `lib/notices-classic.test.mjs` (import `bannerView`):

```js
test("the banner: the first interrupt on the ambient pages, the rest counted", async () => {
  await loaded();
  assert.equal(view(bannerView, hass({ notices: [CO2] })), null);
  const v = view(bannerView, hass({ notices: [RED, CO2, DRY] }));
  assert.deepEqual([v.item.key, v.more, v.page], ["weather.warning", 2, "climate"]);
  assert.equal(view(bannerView, hass({ notices: [RED], mode: "controls" })), null);
  assert.equal(view(bannerView, hass({ notices: [{ ...RED, hub: { ...RED.hub, hidden: true } }] })), null);
  // An alarm acknowledged once is the banner.
  const acked = { ...SMOKE, hub: { ...SMOKE.hub, attention: "interrupt", acknowledged: true } };
  assert.deepEqual([view(bannerView, hass({ notices: [acked] })).item.key, view(bannerView, hass({ notices: [acked] })).page], [SMOKE.id, null]);
});
```

  In `notices-card.test.mjs`:

```js
test("the banner replaces the pill; OK acknowledges; Show opens the page", async () => {
  await loaded();
  const h = hass({ notices: [RED, CO2] });
  const card = mount(h);
  const banner = card.top.querySelector(".banner");
  assert.deepEqual([banner.hidden, card.top.querySelector(".pill").hidden], [false, true]);
  assert.deepEqual([banner.querySelector(".title").textContent, banner.querySelector(".body").textContent, banner.querySelector(".more").textContent],
    ["Severe thunderstorm", "Official weather warning: Severe thunderstorm.", "+1"]);
  const ok = banner.querySelector('[data-respond="acknowledge"]');
  assert.equal(ok.textContent, "OK");
  ok.click(); ok.click();
  assert.deepEqual(h.calls, [["script", "domosenso_notice_respond", { id: "weather.warning", response: "acknowledge", revision: 1, surface: "ramka" }]]);
  assert.equal(ok.disabled, true);
  banner.querySelector('[data-open="climate"]').click();
  assert.deepEqual(h.calls.at(-1), ["script", "ramka_notice_open", { page: "climate" }]);
  // Answered: the hub lowers it, the pill counts it.
  card.hass = hass({ notices: [CO2, { ...RED, hub: { ...RED.hub, attention: "glance", acknowledged: true } }] });
  assert.deepEqual([banner.hidden, card.top.querySelector(".pill .text").textContent], [true, "2 alerts"]);
});
test("a tap on the banner's text or its count opens the centre", async () => {
  await loaded();
  const h = hass({ notices: [RED, CO2] });
  const card = mount(h);
  card.top.querySelector(".banner .text").click();
  assert.deepEqual([h.calls.at(-1), card.centreOpen], [["script", "ramka_show_controls", {}], true]);
});
test("a rejected OK gives the button back and says so", async () => {
  await loaded();
  const h = hass({ notices: [RED] });
  h.reply = () => Promise.reject(new Error("no"));
  const card = mount(h);
  card.top.querySelector('.banner [data-respond="acknowledge"]').click();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(card.top.querySelector('.banner [data-respond="acknowledge"]').disabled, false);
  assert.equal(card.top.querySelector(".banner .said").textContent, "Answer not sent");
});
```

- [ ] **Step 2: Run them.** `node --test components/ramka/cards/lib/notices-classic.test.mjs components/ramka/cards/notices-card.test.mjs` → the four new tests fail (`bannerView is not a function`, `.banner` is `null`).
- [ ] **Step 3: Implement.** `bannerView` is `null` unless `topPlace` is `"banner"`. In the `top` layer: `div.banner` (`pointer-events: auto; position: fixed; top: 0; left: 0; right: 0; min-height: 72px`, the notice's severity colour as its border) with `ha-icon`, `div.text` (`.title`, `.body`, each one line with an ellipsis, `.said`), `button.more` (hidden when `more` is 0), `button[data-open]` (hidden without a page; text `card.notices.open` with the page's `card.notices.page.<id>`), `button[data-respond="acknowledge"]` (text `card.notices.ok`). OK goes through `card.presses.press(item, "acknowledge")`; both buttons are disabled while `presses.busy(key)`.
- [ ] **Step 4: Run to pass.** The two files → pass; `npm test --silent` → pass.
- [ ] **Step 5: Commit.** `git add components/ramka/cards/lib/notices-classic.js components/ramka/cards/lib/notices-classic.test.mjs components/ramka/cards/notices-card.js components/ramka/cards/notices-card.test.mjs components/ramka/translations components/ramka/UPGRADE.md` · `feat(ramka): the classic notice banner for attention interrupt (SPEC-080)`

### Task 7: The full screen and its sound

**Files:**
- Modify: `components/ramka/cards/lib/notices-classic.js` (+ test), `components/ramka/cards/notices-card.js` (+ test), `components/ramka/translations/{en,de,pl}.json` (`acknowledge`, `sound_off`), `components/ramka/UPGRADE.md`, `components/ramka/README.md` (field note: what a browser cannot do, from the spec's *Sound and wake*)

**Interfaces:**
- Consumes: Task 1's `ladder`; Task 5's `pageOf`, `card.presses`; `TimerBrowserSound` of `cards/timer-browser-sound.js` (`unlockAudioContext() -> Promise<boolean>`, `play(seconds) -> boolean`, `stop()`, `close()`); `LAYERS.noticesAlarm`.
- Produces: `alarmView(ctx, hass, config) -> null | {item, more, page}` (any mode; `more`: the other items of `ladder.alarm`); `SOUND_SECONDS = 300`; `card.alarm` (the shadow root of `[data-ramka-notices="alarm"]`); `card.sound` (assignable before the card connects; default `new TimerBrowserSound()`); CSS hooks `.veil`, `.alarm`, `.alarm .title`, `.alarm .body`, `.alarm .since`, `.alarm .more`, `.alarm .sound-off`, `.alarm .said`, `.alarm [data-respond="acknowledge"]`, `.alarm [data-open]`.

- [ ] **Step 1: Write the failing tests.** In `lib/notices-classic.test.mjs` (import `alarmView`):

```js
test("the full screen: the first alarm, in any mode", async () => {
  await loaded();
  for (const mode of ["ambient", "controls", "calendar", "off"]) assert.equal(view(alarmView, hass({ notices: [SMOKE, RED], mode })).item.key, SMOKE.id);
  assert.equal(view(alarmView, hass({ notices: [RED, CO2] })), null);
  assert.equal(view(alarmView, hass({ notices: [{ ...SMOKE, hub: { ...SMOKE.hub, attention: "interrupt", acknowledged: true } }] })), null);
  assert.equal(view(alarmView, hass({ notices: [SMOKE], hub: false })), null);
});
```

  In `notices-card.test.mjs`:

```js
function fakeSound(running = true) {
  const s = { context: { state: running ? "running" : "suspended" }, played: [], stopped: 0, closed: 0,
    async unlockAudioContext() { s.context.state = "running"; return true; },
    play(seconds) { if (s.context.state !== "running") return false; s.played.push(seconds); return true; },
    stop() { s.stopped += 1; }, close() { s.closed += 1; } };
  return s;
}
function mountAlarm(h, sound = fakeSound()) {
  const card = document.createElement("notices-card");
  card.sound = sound; card.setConfig(CONFIG); card.hass = h; document.body.append(card);
  return card;
}
test("the alarm is over everything, with sound, without Dismiss", async () => {
  await loaded();
  const sound = fakeSound();
  const card = mountAlarm(hass({ notices: [SMOKE, RED], mode: "controls" }), sound);
  const host = layer("alarm");
  assert.equal(host.style.zIndex, String(LAYERS.noticesAlarm));
  assert.ok(LAYERS.noticesAlarm > LAYERS.timer && LAYERS.noticesAlarm > LAYERS.corners);
  assert.ok(host.hasAttribute("data-own-tap") && host.hasAttribute("data-own-swipe"));
  assert.equal(card.alarm.querySelector(".veil").hidden, false);
  assert.equal(card.alarm.querySelector(".alarm .title").textContent, "Smoke in the hall");
  assert.deepEqual([...card.alarm.querySelectorAll(".alarm button:not([hidden])")].map((b) => b.textContent), ["Acknowledge"]);
  assert.deepEqual(sound.played, [300]);
  assert.equal(card.alarm.querySelector(".sound-off").hidden, true);
});
test("a second tap on Acknowledge sends nothing", async () => {
  await loaded();
  const h = hass({ notices: [SMOKE] });
  const card = mountAlarm(h);
  const ack = card.alarm.querySelector('[data-respond="acknowledge"]');
  ack.click(); ack.click();
  assert.deepEqual(h.calls, [["script", "domosenso_notice_respond", { id: SMOKE.id, response: "acknowledge", revision: 1, surface: "ramka" }]]);
});
test("acknowledged, it gives way to the banner and the sound stops", async () => {
  await loaded();
  const sound = fakeSound();
  const card = mountAlarm(hass({ notices: [SMOKE] }), sound);
  card.hass = hass({ notices: [{ ...SMOKE, hub: { ...SMOKE.hub, attention: "interrupt", acknowledged: true } }] });
  assert.deepEqual([card.alarm.querySelector(".veil").hidden, card.top.querySelector(".banner").hidden], [true, false]);
  assert.ok(sound.stopped >= 1);
  assert.deepEqual(card.top.querySelector(".banner .title").textContent, "Smoke in the hall");
});
test("locked sound says so; a touch of the full screen unlocks and plays", async () => {
  await loaded();
  const sound = fakeSound(false);
  const card = mountAlarm(hass({ notices: [SMOKE] }), sound);
  assert.equal(card.alarm.querySelector(".sound-off").hidden, false);
  card.alarm.querySelector(".veil").dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual([sound.played, card.alarm.querySelector(".sound-off").hidden], [[300], true]);
});
test("the sound runs again after 300 s while the alarm lasts", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await loaded();
  const sound = fakeSound();
  mountAlarm(hass({ notices: [SMOKE] }), sound);
  t.mock.timers.tick(300000);
  assert.deepEqual(sound.played, [300, 300]);
});
test("Show acknowledges, then opens the page", async () => {
  await loaded();
  const paged = { ...SMOKE, actions: [{ id: "open", type: "open", page: "status" }] };
  const h = hass({ notices: [paged] });
  const card = mountAlarm(h);
  card.alarm.querySelector('[data-open="status"]').click();
  assert.deepEqual(h.calls.map(([, s, d]) => [s, d.response ?? d.page]), [["domosenso_notice_respond", "acknowledge"], ["ramka_notice_open", "status"]]);
});
test("a disconnected card removes its three layers and stops the sound", async () => {
  await loaded();
  const sound = fakeSound();
  const card = mountAlarm(hass({ notices: [SMOKE] }), sound);
  card.remove();
  assert.equal(document.querySelectorAll("[data-ramka-notices]").length, 0);
  assert.ok(sound.stopped >= 1 && sound.closed === 1);
});
test("a second card on the page leaves one set of layers", async () => {
  await loaded();
  const old = mountAlarm(hass({ notices: [SMOKE] }));
  const fresh = mountAlarm(hass({ notices: [SMOKE] }));   // Home Assistant rebuilt the dashboard
  old.remove();
  assert.deepEqual([...document.querySelectorAll("[data-ramka-notices]")].map((l) => l.getAttribute("data-ramka-notices")).sort(), ["alarm", "centre", "top"]);
  assert.equal(fresh.alarm.querySelector(".veil").hidden, false);
});
test("a title with markup is drawn as text", async () => {
  await loaded();
  const card = mountAlarm(hass({ notices: [{ ...SMOKE, text: { title: "<img src=x onerror=alert(1)>", body: "" } }] }));
  assert.equal(card.alarm.querySelector("img"), null);
  assert.equal(card.alarm.querySelector(".alarm .title").textContent, "<img src=x onerror=alert(1)>");
});
```

  (Rename Task 5's test of the same name to `a title with markup is drawn as text in the centre` if node reports a duplicate; both stay.)
- [ ] **Step 2: Run them.** `node --test components/ramka/cards/lib/notices-classic.test.mjs components/ramka/cards/notices-card.test.mjs` → the new tests fail (`alarmView is not a function`, `card.alarm` undefined).
- [ ] **Step 3: Implement.**
  - `alarmView`: hub mode and `ladder(ctx).alarm` not empty, whatever the mode.
  - The `alarm` body layer: `data-ramka-notices="alarm"`, `data-own-tap`, `data-own-swipe`, `position: fixed; inset: 0`, `z-index` `LAYERS.noticesAlarm`, `pointer-events: none` while hidden and `auto` while shown. Inside: `div.veil` (the timer alarm's veil in red, its 500 ms dim flash) and `div.alarm[role="alertdialog"][aria-modal="true"]` with a bell, `.title`, `.body`, `.since` (`card.notices.since`), `.more` ("+N", hidden at 0), `.sound-off` (`card.notices.sound_off`), `.said`, `button[data-open]` (hidden without a page) and `button[data-respond="acknowledge"]`, each at least 72 px high.
  - Layers and rebuilds: each layer is created by the card that connects; a connecting card first removes any `[data-ramka-notices]` element left in `document.body` by another instance and marks its own with the card as owner (a property on the element), and `disconnectedCallback` removes only the layers the card still owns.
  - Sound: while the full screen shows and `document.visibilityState === "visible"`, call `sound.play(SOUND_SECONDS)` once per run and again every 300 s (one `setTimeout`, cleared when the alarm ends); `false` shows `.sound-off`. When the alarm ends, on `visibilitychange` to hidden and on disconnect: `sound.stop()`; on disconnect also `sound.close()`. Unlock: one `pointerdown` listener on `document` (capture, removed after its first run) and one on `.veil` call `sound.unlockAudioContext()` and then render again.
  - Acknowledge: `card.presses.press(item, "acknowledge")`. Show: the same press, then `open(page)`.
- [ ] **Step 4: Run to pass.** The two files → pass; `npm test --silent` → pass; `uv run pytest -q tests/test_catalog_content.py tests/test_docs.py` → pass.
- [ ] **Step 5: Commit.** `git add components/ramka/cards/lib/notices-classic.js components/ramka/cards/lib/notices-classic.test.mjs components/ramka/cards/notices-card.js components/ramka/cards/notices-card.test.mjs components/ramka/translations components/ramka/UPGRADE.md components/ramka/README.md` · `feat(ramka): the classic full-screen notice alarm with sound (SPEC-080)`

### Task 8: The weather cards step aside

**Files:**
- Modify: `components/ramka/cards/weather-banner-card.js`, `components/ramka/cards/weather-banner-card.test.mjs`
- Modify: `components/ramka/cards/weather-warnings-card.js`, `components/ramka/cards/weather-warnings-card.test.mjs`
- Modify: `components/ramka/UPGRADE.md`

**Interfaces:**
- Consumes: Task 1's `weatherPlace`; Task 4's `classicCtx`, `syncStrings`, `topPlace`; Task 5's window event `domosenso-ramka-sheet` (`detail.sheet === "warnings"`); the fixtures.
- Produces: both cards accept the config keys `notices` and `notices_strings` (without `notices`: `legacy`, as today). `weather-banner-card.js` exports `bannerTop(hass, config) -> 16 | 72 | 96`. `weather-warnings-card` carries the host attribute `beside` (CSS `:host([beside]){right:72px}`).

- [ ] **Step 1: Write the failing tests.** In `weather-banner-card.test.mjs` (import `bannerTop`; `clearStrings`, `loadStrings` from `./lib/notices.js`; `HUB`, `CO2`, `RED`, `STRINGS`, `stubFetch` from `./testing/notices-fixtures.mjs`):

```js
const HUBBED = { ...config, notices: HUB, notices_strings: "/local/domosenso/notices/<lang>.json" };
const withHub = (notices, rest = {}) => { const h = hass(rest); h.states[HUB] = { state: String(notices.length), attributes: { kinds_index: 7, notices } }; return h; };
const strings = async (files) => { clearStrings(); const back = stubFetch(files); await loadStrings("/local/domosenso/notices/en.json", 7); back(); };

test("while the strings load the weather cards are as today", () => {
  clearStrings();
  assert.ok(weatherBanner(withHub([RED]), HUBBED));
  assert.equal(bannerTop(withHub([RED]), HUBBED), 16);
});
test("replaced: with weather in the hub's strings the banner draws nothing", async () => {
  await strings(STRINGS);
  assert.equal(weatherBanner(withHub([]), HUBBED), null);
  assert.ok(weatherBanner(withHub([]), config));            // without the key: as today
});
test("beside: it stays, under the pill or the notice banner", async () => {
  await strings({ en: { "climate-air": STRINGS.en["climate-air"] } });
  assert.ok(weatherBanner(withHub([CO2]), HUBBED));
  assert.equal(bannerTop(withHub([]), HUBBED), 16);
  assert.equal(bannerTop(withHub([CO2]), HUBBED), 72);
  assert.equal(bannerTop(withHub([RED, CO2]), HUBBED), 96);
  assert.equal(bannerTop(withHub([CO2], { mode: "controls" }), HUBBED), 16);
});
```

  In `weather-warnings-card.test.mjs`, with the same three helpers over that file's own `hass` and a `HUBBED` config (`{mode, modes: ["controls"], notices: HUB, notices_strings: ...}`):

```js
test("replaced: the button is hidden and the list opens by the sheet event", async () => {
  await strings(STRINGS);
  const h = withHub([], { mode: "controls", warnings: [THUNDER] });
  assert.equal(buttonShown(h, HUBBED), false);
  const card = document.createElement("weather-warnings-card");
  card.setConfig(HUBBED); card.hass = h; document.body.append(card);
  assert.equal(card.shadowRoot.querySelector(".open").hidden, true);
  window.dispatchEvent(new window.CustomEvent("domosenso-ramka-sheet", { detail: { sheet: "warnings" } }));
  assert.equal(card.shadowRoot.querySelector(".backdrop").hidden, false);
  assert.equal(card.shadowRoot.querySelectorAll("li").length, 1);
  card.hass = withHub([], { mode: "ambient", warnings: [THUNDER] });
  assert.equal(card.shadowRoot.querySelector(".backdrop").hidden, true);
  card.remove();
  window.dispatchEvent(new window.CustomEvent("domosenso-ramka-sheet", { detail: { sheet: "warnings" } }));
  assert.equal(card.shadowRoot.querySelector(".backdrop").hidden, true);
});
test("beside: the button stays, 72 px from the edge; legacy: where it was", async () => {
  await strings({ en: { "climate-air": STRINGS.en["climate-air"] } });
  const card = document.createElement("weather-warnings-card");
  card.setConfig(HUBBED); card.hass = withHub([], { mode: "controls", warnings: [THUNDER] }); document.body.append(card);
  assert.deepEqual([card.shadowRoot.querySelector(".open").hidden, card.hasAttribute("beside")], [false, true]);
  clearStrings();
  card.hass = withHub([], { mode: "controls", warnings: [THUNDER] });
  assert.equal(card.hasAttribute("beside"), false);
});
test("the sheet event opens nothing outside the controls or for another sheet", async () => {
  await strings(STRINGS);
  const card = document.createElement("weather-warnings-card");
  card.setConfig(HUBBED); card.hass = withHub([], { mode: "ambient", warnings: [THUNDER] }); document.body.append(card);
  window.dispatchEvent(new window.CustomEvent("domosenso-ramka-sheet", { detail: { sheet: "warnings" } }));
  card.hass = withHub([], { mode: "controls", warnings: [THUNDER] });
  window.dispatchEvent(new window.CustomEvent("domosenso-ramka-sheet", { detail: { sheet: "other" } }));
  assert.equal(card.shadowRoot.querySelector(".backdrop").hidden, true);
});
```

  Adapt `hass(...)` to each file's existing helper (the banner's takes `mode`; give the warnings file's a `mode` state for `input_select.ramka_mode` the same way). Every existing test of both files stays and passes unedited.
- [ ] **Step 2: Run them.** `node --test components/ramka/cards/weather-banner-card.test.mjs components/ramka/cards/weather-warnings-card.test.mjs` → the new tests fail (`bannerTop` not exported; the button shown in `replaced`).
- [ ] **Step 3: Implement.** A card without `config.notices` never calls the shared module. With it: `set hass` calls `syncStrings(ctx, () => this._render())`; `place = weatherPlace(classicCtx(hass, config))`.
  - Banner: `weatherBanner` returns `null` for `replaced`; `bannerTop` is 16 unless `place === "beside"`, then by `topPlace`: `pill` 72, `banner` 96. `_render` sets the banner's `top` from it (its layer's host in the page, the card's host in a preview frame). The message clock (`sinceOf`) keeps running in `replaced`, as it does while the banner is merely hidden.
  - Warnings: `buttonShown` is false for `replaced`; the host attribute `beside` follows `place`. The list may be open whenever the mode is among `modes` and `hide_when` does not hold, with or without the button; `connectedCallback` adds a `domosenso-ramka-sheet` listener on `window` that opens it for `sheet === "warnings"` under that rule and runs `_keep()`, `disconnectedCallback` removes it.
- [ ] **Step 4: Run to pass.** The two files → pass; `npm test --silent` → pass.
- [ ] **Step 5: Commit.** `git add components/ramka/cards/weather-banner-card.js components/ramka/cards/weather-banner-card.test.mjs components/ramka/cards/weather-warnings-card.js components/ramka/cards/weather-warnings-card.test.mjs components/ramka/UPGRADE.md` · `feat(ramka): the weather banner and warnings button give way to the hub per family (SPEC-080)`

### Task 9: The dashboard, the package, the documents

**Files:**
- Modify: `components/ramka/templates/dashboard.lang.yaml.j2` (the first section, inside `[%- if not preview %]`)
- Modify: `components/ramka/templates/package.yaml.j2` (`script.<p>_notice_open`, `sensor.<p>_notice_demand`, automation `<p>_notice_wake`, `<p>_presence_off`)
- Modify: `components/ramka/component.yaml` (`provides.entities`: `script.<prefix>_notice_open`, `sensor.<prefix>_notice_demand`, both `additive-only`; the dashboard file's note names `custom:notices-card`), `components/ramka/UPGRADE.md` ("What a home does"), `components/ramka/README.md`
- Modify: `docs/UPGRADE_NOTES.md` (a section `## The classic Ramka reads the notices hub (SPEC-080, development)` covering the three versions), `docs/COMPATIBILITY.md` (rows: the card's config keys STABLE; the weather cards' keys STABLE; the script and the sensor ADDITIVE-ONLY)
- Test: `tests/test_ramka_render.py`

**Interfaces:**
- Consumes: the card's config keys (Global Constraints); `script.<p>_show_controls`, `script.<p>_screen_show`, `script.<p>_screen_on`, `sensor.<p>_screen`, `timer.<p>_controls`, `input_boolean.<p>_ambient_music`, the macro `classic_only()`.
- Produces: `script.<p>_notice_open` (field `page`); `sensor.<p>_notice_demand` (unique id `<p>_notice_demand`; state `none` | `interrupt` | `alarm`; attributes `component: ramka`, `count`); automation id `<p>_notice_wake`.

- [ ] **Step 1: Write the failing tests** in `tests/test_ramka_render.py` (add `import jinja2` if absent):

```python
NOTICES_CARD = {"type": "custom:notices-card", "notices": "sensor.domosenso_notices",
                "notices_respond": "script.domosenso_notice_respond",
                "notices_strings": "/local/domosenso/notices/<lang>.json", "surface": "ramka",
                "mode": "input_select.ramka_mode", "keep": "script.ramka_show_controls",
                "open": "script.ramka_notice_open", "screens": "sensor.ramka_screen", "sheets": ["warnings"]}
HUB_KEYS = {"notices": "sensor.domosenso_notices", "notices_strings": "/local/domosenso/notices/<lang>.json"}


def test_the_notices_card_is_in_every_dashboard_and_not_in_the_preview(demo):
    for lang in ("en", "de", "pl"):
        [card] = cards_of(demo[f"dashboard.{lang}.yaml"], "notices-card")
        assert {k: v for k, v in card.items() if k != "hide_when"} == NOTICES_CARD
        for kind in ("weather-banner-card", "weather-warnings-card"):
            [weather] = cards_of(demo[f"dashboard.{lang}.yaml"], kind)
            assert {k: weather[k] for k in HUB_KEYS} == HUB_KEYS
        preview = demo[f"ramka-preview.{lang}.yaml"]
        assert cards_of(preview, "notices-card") == []
        assert all("notices" not in c for kind in ("weather-banner-card", "weather-warnings-card") for c in cards_of(preview, kind))


def test_the_notices_button_hides_on_the_plan(tmp_path):
    [card] = cards_of(render(tmp_path, with_floorplan())["dashboard.en.yaml"], "notices-card")
    assert card["hide_when"] == [{"entity": "input_boolean.ramka_controls_plan", "state": "on"}]


def test_notice_open_leaves_the_controls_and_shows_the_page(demo):
    script = demo["package.yaml"]["script"]["ramka_notice_open"]
    assert set(script["fields"]) == {"page"}
    steps = [s for s in script["sequence"] if "action" in s]
    assert [s["action"] for s in steps][-1] == "script.ramka_screen_show"
    assert steps[-1]["data"] == {"screen": "{{ page }}"}
    assert {"timer.cancel", "input_select.select_option"} <= {s["action"] for s in steps}
    guard = " ".join(str(s.get("value_template", "")) for s in script["sequence"] if s.get("condition") == "template")
    assert "state_attr('sensor.ramka_screen', 'screens')" in guard


def _demand(package):
    [sensor] = [s for block in package["template"] for s in block.get("sensor", [])
                if s.get("unique_id") == "ramka_notice_demand"]
    return sensor


def _value(template, notices):
    env = jinja2.Environment(extensions=["jinja2.ext.loopcontrols"])
    hub = {("sensor.domosenso_notices", "notices"): notices}
    return env.from_string(template).render(state_attr=lambda e, a: hub.get((e, a)), states=lambda e: "unknown").strip()


def test_the_demand_is_the_highest_attention_not_hidden(demo):
    sensor = _demand(demo["package.yaml"])
    n = lambda attention, hidden=False: {"id": "x", "hub": {"attention": attention, "hidden": hidden}}
    cases = [(None, "none", "0"), ([], "none", "0"), ([n("glance"), n("silent")], "none", "0"),
             ([n("interrupt"), n("glance")], "interrupt", "1"), ([n("alarm"), n("interrupt")], "alarm", "2"),
             ([n("alarm", hidden=True), n("interrupt")], "interrupt", "1"), ([{"id": "no hub"}, "text"], "none", "0")]
    for notices, state, count in cases:
        assert _value(sensor["state"], notices) == state
        assert _value(sensor["attributes"]["count"], notices) == count
    assert sensor["attributes"]["component"] == "ramka"


def test_the_wake_lights_a_dark_screen_and_an_alarm_keeps_it_lit(demo):
    automations = {a["id"]: a for a in demo["package.yaml"]["automation"]}
    wake = automations["ramka_notice_wake"]
    assert all(t.get("entity_id") == "sensor.ramka_notice_demand" for t in wake["triggers"])
    assert "script.ramka_screen_on" in str(wake["actions"]) and "ambient" in str(wake["actions"])
    off = automations["ramka_presence_off"]
    assert "sensor.ramka_notice_demand" in str(off["triggers"]) and "sensor.ramka_notice_demand" in str(off["conditions"])
```

  Update the two existing tests that compare the weather cards' whole config (`weather-banner-card` and `weather-warnings-card`, near "texts: weather-banner-card.test.mjs") with the two new keys.
- [ ] **Step 2: Run them.** `uv run pytest -q tests/test_ramka_render.py -k "notice or demand or wake or weather"` → the new tests fail (no `notices-card`, `KeyError: 'ramka_notice_open'`).
- [ ] **Step 3: Implement.**
  - Dashboard, after `custom:weather-warnings-card`: `custom:notices-card` with the keys of `NOTICES_CARD` (`surface: [[ p ]]`; `<lang>` stays literal, as in `_ng-app.jinja`), and `hide_when` with the plan's condition under `[%- if inputs.floorplan | default(false) %]`. Both weather cards gain `notices: sensor.domosenso_notices` and `notices_strings: /local/domosenso/notices/<lang>.json`. Nothing in `ramka-preview.lang.yaml.j2`.
  - `script.<p>_notice_open`: `mode: single`; `classic_only()` first; a template condition that `page` is among the ids of `state_attr('sensor.<p>_screen', 'screens')`; then `timer.cancel` on `timer.<p>_controls`, with a media player `input_boolean.turn_off` on `input_boolean.<p>_ambient_music`, `input_select.select_option` `ambient` on `input_select.<p>_mode`, and `script.<p>_screen_show` with `screen: "{{ page }}"`.
  - `sensor.<p>_notice_demand`: a state-based template sensor using only `state_attr` and plain Jinja (the test evaluates it without Home Assistant's filters): among the hub's notices that are mappings with a mapping `hub` and `hub.hidden` not true, `alarm` when any `hub.attention` is `alarm`, else `interrupt` when any is `interrupt`, else `none`; `count` those two together.
  - `<p>_notice_wake`: two state triggers on the sensor (`to: [interrupt, alarm]`; `attribute: count`), a condition that the state is not `none` and that the state rose or `count` grew (`trigger.from_state`, `trigger.to_state`), `classic_only()`; actions: when the mode is `off`, select `ambient`; then `script.<p>_screen_on` with `continue_on_error: true`.
  - `<p>_presence_off`: a second trigger, the sensor's state `from: alarm` for the same `off_delay_s`; two more conditions: the sensor is not `alarm`, and the radar's presence is `off`.
  - Documents as listed under Files. `UPGRADE.md`, "What a home does": `update`; with the hub nothing else; the weather banner's helper `input_select.<p>_weather_banner` has no effect while `weather` produces notices; a red warning now lights the screen, lowered by the hub's quiet hours or `script.domosenso_notice_set_policy`; the limits a browser sets on sound.
- [ ] **Step 4: Run to pass.** `uv run pytest -q tests/test_ramka_render.py tests/test_ramka_ng.py tests/test_ramka_home.py tests/test_docs.py tests/test_catalog_content.py` → pass; `uv run tools/catalog_index.py`; `uv run tools/catalog_check.py --strict` → 0 errors; `tools/ha-check.sh ramka` → `fresh: 0 errors`; `uv run tools/release_preflight.py --changed-since origin/main` → `ok`; `uv run tools/agents_check.py` → ok. Record the output of `uv run tools/website_changes.py --base origin/main` in the report.
- [ ] **Step 5: Commit.** `git add components/ramka/templates/dashboard.lang.yaml.j2 components/ramka/templates/package.yaml.j2 components/ramka/component.yaml components/ramka/UPGRADE.md components/ramka/README.md components/ramka/shell/domosenso_catalog.json docs/UPGRADE_NOTES.md docs/COMPATIBILITY.md tests/test_ramka_render.py` · `feat(ramka): the dashboard renders the notices card; the package opens a notice's page and wakes the screen (SPEC-080)`

### Task 10: The browser harness for the classic layers

**Files:**
- Create: `components/ramka/cards/testing/notices-harness.html`
- Modify: `tools/ramka_ng_browser_check.mjs`, `tools/ramka_ng_browser_check.test.mjs`
- Modify: `docs/HOME_STAGING.md` ("Screen changes": one paragraph naming the `classic-*` cases and what they fail on)

**Interfaces:**
- Consumes: the cards `notices-card`, `timer-status-card`, `weather-banner-card`, `weather-warnings-card`; `LAYERS`; `testing/notices-fixtures.mjs` and `testing/weather-fixtures.mjs`; the runner's verdict convention (the page title `OK` or `ERR: <problems>`), its static server and its answer for `/local/domosenso/notices/<lang>.json`.
- Produces: cases named `classic-<state>-<W>x<H>` with `<state>` one of `none`, `one`, `many`, `button-none`, `centre`, `centre-hidden`, `centre-pl`, `banner`, `banner-music`, `alarm`, `alarm-timer`, `alarm-acked`, `beside`, `beside-controls`, `legacy`, at `CLASSIC_SIZES = ["1100x720", "1280x800"]`; a case may carry `harness` (a path under the repository), which `caseUrl` uses in place of the NG harness.

- [ ] **Step 1: Write the failing test** in `tools/ramka_ng_browser_check.test.mjs`:

```js
test("the classic notice layers have their cases on their own harness", () => {
  const classic = matrix().filter((c) => c.name.startsWith("classic-"));
  const states = ["none", "one", "many", "button-none", "centre", "centre-hidden", "centre-pl", "banner", "banner-music", "alarm", "alarm-timer", "alarm-acked", "beside", "beside-controls", "legacy"];
  assert.deepEqual(classic.map((c) => c.name).sort(), states.flatMap((s) => CLASSIC_SIZES.map((z) => `classic-${s}-${z}`)).sort());
  assert.deepEqual(CLASSIC_SIZES, ["1100x720", "1280x800"]);
  for (const c of classic) {
    assert.equal(c.harness, "/components/ramka/cards/testing/notices-harness.html");
    assert.ok(caseUrl("http://x", c).startsWith("http://x/components/ramka/cards/testing/notices-harness.html?"));
    assert.equal(new URL(caseUrl("http://x", c)).searchParams.get("state"), c.name.replace(/^classic-/, "").replace(/-\d+x\d+$/, ""));
  }
  assert.ok(matrix().filter((c) => !c.name.startsWith("classic-")).every((c) => !c.harness));
  assert.equal(selectCases(matrix(), ["classic"]).length, classic.length);
});
```

  (import `CLASSIC_SIZES`, `caseUrl`, `selectCases` beside the file's existing imports; export `caseUrl` if it is not exported.)
- [ ] **Step 2: Run it.** `node --test tools/ramka_ng_browser_check.test.mjs` → fails (`CLASSIC_SIZES` is not exported).
- [ ] **Step 3: Implement.**
  - Runner: `CLASSIC_SIZES`; in `matrix()` one case per state and size with `query: {state}` and `harness`; `caseUrl` builds on `c.harness ?? HARNESS`. The file's header comment gains the classic cases.
  - Harness page: a black page of the window's size with a block standing for the ambient page. It imports the four cards and the fixtures, builds a hass per `?state=` (table below), mounts the cards with the fixtures' `CONFIG` (the weather cards with `mode`, `modes`, `style: input_select.ramka_weather_banner` set to `always`, and the two hub keys), waits two animation frames after the strings load, then writes the verdict. `timer-status-card` gets `timers: [{entity: "timer.kitchen", label: "Kitchen"}]` and a `callWS` that answers `domosenso_frame/timer_browser_snapshot` with `{version: 1, asOf: <now, ending Z>, installationId: "demo", timers: [{entity: "timer.kitchen", label: "Kitchen", timer: {subjectId: "s1", stateRevision: "1", state: "idle", remainingSeconds: null, runId: "r1", deadline: <now minus 10 s, ending Z>, alarmDeviceId: null, acknowledged: false, outcome: "completed"}}]}` in `alarm-timer`, and with `timers: []` otherwise. The music view's stand-in is a body `div` with `data-ramka-hifisync`, `position: fixed; inset: 0`, `z-index` `LAYERS.music`.

| state | hass | must be topmost at its centre (`document.elementFromPoint`) | must be absent or hidden |
|---|---|---|---|
| `none` | hub, no notice, ambient | the page block at the top left | `.pill`, `.banner`, `.veil` |
| `one`, `many` | `[CO2]`; `[CO2, DRY]` | the `top` layer at the pill | `.banner` |
| `button-none` | hub, no notice, controls | `notices-card` at its button, not `.alert` | the weather button |
| `centre` | `[RED, CO2, DRY quiet]`, controls, centre opened | the `centre` layer at the panel | |
| `centre-hidden` | `centre` plus a dismissed and a snoozed notice | the `centre` layer at a Show again button | |
| `centre-pl` | `centre`, language `pl` | the `centre` layer at the panel | |
| `banner` | `[RED, CO2]` | the `top` layer at the banner | `.pill` |
| `banner-music` | `banner` with the music stand-in | the `top` layer at the banner; the stand-in at the screen's centre | |
| `alarm` | `[SMOKE, RED]`, controls | the `alarm` layer at the screen's centre and at the bottom right corner | |
| `alarm-timer` | `alarm` with the ringing timer | the `alarm` layer at the screen's centre; `[data-ramka-timer]`'s veil not hidden | |
| `alarm-acked` | `SMOKE` at `interrupt`, acknowledged, with the ringing timer | `[data-ramka-timer]` at the screen's centre; the banner not hidden under it | `.veil` of the notice |
| `beside` | strings without `weather`, `[CO2]`, a weather warning on | the `top` layer at the pill; `[data-ramka-weather]` at the weather banner, its top 72 px | |
| `beside-controls` | the same on the controls | `weather-warnings-card` at its button; `notices-card` at its compact button; the two rectangles apart | |
| `legacy` | no hub entity, a weather warning on | `[data-ramka-weather]` at the weather banner, its top 16 px | every `[data-ramka-notices]` child |

  Every state also fails on a visible text whose `scrollWidth` exceeds its `clientWidth` without `text-overflow: ellipsis`, on a visible button under 44 px high, and on a logged error. The runner serves `/local/domosenso/notices/<lang>.json` from NG's fixture; the `beside` states ask for the strings with the query `notices_strings=/components/ramka/cards/testing/notices-strings-no-weather.json`, a file this task adds beside the harness with the fixture's `climate-air` and `plants` entries only.
- [ ] **Step 4: Run to pass.** `node --test tools/ramka_ng_browser_check.test.mjs` → pass; `node tools/ramka_ng_browser_check.mjs --out "$(mktemp -d)" --only classic` → `ok 30 screenshots`; look at each screenshot and report every overlap seen; `node tools/ramka_ng_browser_check.mjs --out "$(mktemp -d)" --only centre,header-hub,warnings-sheet,ambient-hub` → `ok`; `npm test --silent`; `uv run pytest -q tests/test_docs.py tests/test_catalog_content.py tests/test_install.py` → pass (the harness and the strings file under `testing/` are not installed).
- [ ] **Step 5: Commit.** `git add components/ramka/cards/testing/notices-harness.html components/ramka/cards/testing/notices-strings-no-weather.json tools/ramka_ng_browser_check.mjs tools/ramka_ng_browser_check.test.mjs docs/HOME_STAGING.md` · `test(ramka): browser cases for the classic notice layers and every pair that can meet (SPEC-080)`

### Task 11: Staging scenes in a real home, the device, both installations

This task runs in a home's own repository (private; its `AGENTS.md` and `docs/HOME_STAGING.md`'s "Screen changes" rule apply), on a branch there, with the catalog rendered from this branch. Nothing from that home enters this repository; the report names states and findings only.

**Files:**
- In the home's repository: the staging scenes or stubs for the states below, committed on the branch with the change.
- In this repository: none. The pull request's Verification section lists the screenshots.

**Interfaces:**
- Consumes: `domosenso render <id> --catalog-dev <this checkout>` and the skill `render-and-stage`; the hub with `notices` 0.2.0, `weather` 0.5.0, `ramka` 0.42.0; a staging notice at `alarm` (a staging-only producer stub of a fictional kind, declared in the staging's own files, never in the catalog).
- Produces: one screenshot per state at the tablet's size, and a list of every overlap found.

- [ ] **Step 1: Render and deploy to staging**, and confirm hub mode: the notices button shows on the controls.
- [ ] **Step 2: Shoot every state**, checking every layer on each screenshot, not only the changed one: no notice (ambient and controls); one notice; several; the centre open; the centre with a dismissed and a snoozed line, then Show again on each; the banner (a red warning posted to staging); the banner with the real music view playing; the alarm; the alarm over the ringing timer alarm; the alarm acknowledged (the banner, the timer alarm above it); the hub without the weather producer (the weather banner under the pill, the two buttons side by side); the hub removed (exactly as today's screenshots).
- [ ] **Step 3: Answer on one screen, look at the other** where the home has two surfaces: OK on the banner, Acknowledge on the alarm, Dismiss and Show again in the centre.
- [ ] **Step 4: Commit the scenes** in the home's repository; leave staging as found.
- [ ] **Step 5: The device, after staging and with the owner's go-ahead for that deploy:** sound after a page reload without a touch, in the Companion app's WebView and in Frame's; an `interrupt` and an `alarm` light a dark screen; an alarm keeps it lit and the screen sleeps again after it ends with nobody present.
- [ ] **Step 6: Both installations.** Assess the server with the web app and the standalone tablet (the catalog's `docs/` checklist for feature parity in the ecosystem the home belongs to); record any gap, with its reason and next step, in the home's rollout record. Report: the screenshots, the overlaps, the device results, the gaps.
