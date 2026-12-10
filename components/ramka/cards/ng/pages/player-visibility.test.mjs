// Dashboard Home's player card shows only while the player plays, or paused for at
// most 10 minutes; otherwise it is absent and its neighbours take the room, in both orientations.
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, NOW } from "../widgets/testing/demo.mjs";
import { WIDGETS } from "../widgets/index.js";
import { buildLayout } from "./ambient.js";
import { FAR } from "./ambient-far.js";
import { NEAR } from "./ambient-near.js";
import { EMPTY } from "./ambient-empty.js";
import { HOME_LAYOUT } from "./home.js";

const ROOMS = [
  { id: "living", name: "Living", temperature: "sensor.living_t", humidity: "sensor.living_h", co2: "sensor.living_co2" },
  { id: "office", name: "Office", temperature: "sensor.office_t", humidity: "sensor.office_h", co2: "sensor.office_co2" },
];
const CONFIG = { prefix: "r", rooms: ROOMS, weather: "weather.home", screen: { room: "living" }, media: { player: "media_player.living" },
  photo: { image: "image.r_photo" }, calendar: { entities: ["calendar.family"] }, climate: {} };
const PLAYER = "media_player.living";
const ps = (state, changed = NOW) => ({ state, attributes: { media_title: "Slow Tide" }, last_changed: changed.toISOString() });
const MIN = 60000;

beforeEach(() => mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: NOW }));
afterEach(() => { document.body.replaceChildren(); mock.timers.reset(); });

function build(layout, state, orient = "landscape") {
  let ctx = ctxOf(demoHass({ [PLAYER]: state }));
  const mounted = [];
  const widget = (name, el, opts) => { const h = WIDGETS[name].mount(el, ctx, opts); mounted.push(h); return h; };
  const root = document.createElement("div");
  const base = document.createElement("div");
  const style = document.createElement("style");
  document.body.append(style, root);
  root.append(base);
  buildLayout({ root, base, style }, layout, CONFIG, widget);
  const player = () => base.querySelector('[data-widget="playing"]');
  const areasCss = (o) => style.textContent.match(new RegExp(`data-orient="${o}"\\][^{]*\\{[^}]*grid-template-areas:([^;]*);`))[1];
  return {
    base, player, areasCss, orient,
    set(next) { ctx = ctxOf(demoHass({ [PLAYER]: next })); mounted.forEach((h) => h.update?.(ctx)); },
  };
}

// Every named cell in the template has a card on show, and none is left empty (".").
function assertNoEmptySlot(v) {
  for (const o of ["landscape", "portrait"]) {
    const css = v.areasCss(o);
    const named = new Set(css.match(/[a-z0-9]+/g));
    assert.ok(!/\./.test(css), `${o}: empty slot in ${css}`);
    const shown = new Set([...v.base.children].filter((c) => !c.hidden).map((c) => c.dataset.area));
    for (const a of named) assert.ok(shown.has(a), `${o}: area ${a} has no card`);
    if (v.player()?.hidden) assert.ok(!named.has("playing"), `${o}: playing still in ${css}`);
  }
}

// The overview layouts have no player card at all; the music takeover and the Music page cover playback.
for (const [name, layout] of [["far", FAR], ["near", NEAR], ["empty", EMPTY]]) {
  test(`${name}: the overview shows no player card, whatever the player does`, () => {
    for (const state of [ps("playing"), ps("paused"), { state: "idle", attributes: {} }]) {
      const v = build(layout, state);
      assert.equal(v.player(), null);
      assertNoEmptySlot(v);
      document.body.replaceChildren();
    }
  });
}

for (const [name, layout] of [["home", HOME_LAYOUT]]) {
  test(`${name}: the player card is absent when idle and the grid reflows`, () => {
    for (const idle of ["idle", "off", "standby", "unavailable", "unknown"]) {
      const v = build(layout, { state: idle, attributes: {} });
      assert.equal(v.player().hidden, true, idle);
      assertNoEmptySlot(v);
      document.body.replaceChildren();
    }
  });

  test(`${name}: the player card shows while playing, then reflows when it stops`, () => {
    const v = build(layout, ps("playing"));
    assert.equal(v.player().hidden, false);
    assertNoEmptySlot(v);
    assert.match(v.areasCss("landscape"), /playing|minis/);
    v.set({ state: "idle", attributes: {} });
    assert.equal(v.player().hidden, true);
    assertNoEmptySlot(v);
    v.set(ps("playing"));
    assert.equal(v.player().hidden, false);
    assert.match(v.areasCss("landscape"), /playing|minis/);
  });

  test(`${name}: paused stays for 10 minutes, then the card goes (fake time)`, () => {
    const v = build(layout, ps("paused"));
    assert.equal(v.player().hidden, false);
    mock.timers.tick(9 * MIN);
    assert.equal(v.player().hidden, false);
    mock.timers.tick(2 * MIN);
    assert.equal(v.player().hidden, true);
    assertNoEmptySlot(v);
  });
}

test("home: paused longer than 10 minutes ago is hidden from the start", () => {
  const v = build(HOME_LAYOUT, ps("paused", new Date(NOW.getTime() - 11 * MIN)));
  assert.equal(v.player().hidden, true);
  assertNoEmptySlot(v);
});
