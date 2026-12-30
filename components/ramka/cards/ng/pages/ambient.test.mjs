import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { demoStates, ROOMS, LIMITS, NOW } from "../widgets/testing/demo.mjs";
import { registerPage, clearPages } from "../shell/pages.js";
import { AMBIENT, fillAreas, splitTracks, collapseRows } from "./ambient.js";
import { APPLIANCES } from "./appliances.js";
import "../ramka-app.js";

const helpers = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl",
  back: "input_select.r_back", approach: "input_select.r_ap", rotate: "input_boolean.r_rot",
  rotation: "input_text.r_rots", hidden: "input_text.r_hid", overview_hidden: "input_text.r_ovh", music_mode: "input_select.r_mm", theme: "input_select.r_theme", font: "input_select.r_font" };
const CONFIG = {
  prefix: "r", lang: "en", screen: { id: "wall", label: "Wall", placement: "far", room: "living", tablet: false, stand: null },
  helpers, attention: "sensor.r_attention", weather: "weather.home", rooms: ROOMS, air_limits: LIMITS,
  photo: { image: "image.r_photo", series: "sensor.r_photo_series", path: "input_text.r_photo" },
  media: { player: "media_player.living" }, calendar: { entities: ["calendar.family"] }, reload: "input_button.r_reload",
};

const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: "2026-12-06T20:00:00Z" });

function hassOf({ placement = "far", rotate = "off", rotation = "overview,climate,air,photos,calendar", overviewHidden = "", musicMode, over = {} } = {}) {
  const calls = [];
  const states = {
    ...demoStates(),
    "input_select.r_ui": st("ambient"), "input_text.r_page": st("overview"), "input_select.r_pl": st(placement),
    "input_select.r_back": st("60"), "input_select.r_ap": st("home"), "input_boolean.r_rot": st(rotate),
    "input_text.r_rots": st(rotation), "input_text.r_hid": st(""), "input_select.r_theme": st("dark"), "input_select.r_font": st("geist"),
    "input_text.r_ovh": st(overviewHidden), ...(musicMode ? { "input_select.r_mm": st(musicMode) } : {}),
    "media_player.living": st("idle"), "sensor.r_attention": st(0, { items: [] }), ...over,
  };
  return {
    language: "en", states, calls,
    callService: (d, s, data) => calls.push([d, s, data]),
    hassUrl: (p) => `http://ha.local${p}`,
    callWS: () => Promise.resolve({}),
    connection: { subscribeMessage: () => Promise.resolve(() => {}) },
  };
}

// A stub page for rotation: records its mounts and destroys.
function stubPage(name) {
  const log = { mounts: 0, destroys: 0 };
  registerPage(name, {
    title: () => `${name} title`,
    sentence: () => `${name} sentence`,
    mount(host) {
      log.mounts += 1;
      const el = document.createElement("div");
      el.className = `stub-${name}`;
      host.append(el);
      return { entities: [], update() {}, destroy() { log.destroys += 1; } };
    },
  });
  return log;
}

beforeEach(() => {
  mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: NOW });
  clearPages();
  registerPage("ambient", AMBIENT);
  registerPage("home", { title: () => "Home", sentence: () => "", mount: () => ({ entities: [] }) });
  document.body.replaceChildren();
});
// The apps leave the page while the fake timers still run: a detached app clears its timers, and a
// timer id cleared after the reset could match a timer of the next test.
afterEach(() => { document.body.replaceChildren(); mock.timers.reset(); });

function appOf(hass, config = CONFIG) {
  const app = document.createElement("ramka-app");
  app.setConfig(config);
  document.body.append(app);
  app.hass = hass;
  return app;
}
const $ = (app, s) => app.shadowRoot.querySelector(s);
const amb = (app) => $(app, ".amb");
const widgets = (app) => [...app.shadowRoot.querySelectorAll(".amb-base [data-widget]")].filter((e) => !e.hidden).map((e) => e.dataset.widget);
const areas = (app) => [...app.shadowRoot.querySelectorAll(".amb-base [data-widget]")].filter((e) => !e.hidden).map((e) => e.dataset.area);
const writes = (hass) => hass.calls.map(([, , d]) => [d.entity_id, d.option ?? d.value]);

test("placement far (O2) renders photo, inside, outside, air, event", () => {
  const app = appOf(hassOf());
  assert.equal(amb(app).dataset.layout, "far");
  assert.equal(amb(app).dataset.orient, "landscape");
  assert.deepEqual(widgets(app), ["photo", "inside-far", "sky", "air-far", "event"]);
  // The widgets lead to their pages (data-go on each card's host).
  assert.equal($(app, '[data-widget="inside-far"]').dataset.go, "climate");
  assert.equal($(app, '[data-widget="sky"]').dataset.go, "climate");
  assert.equal($(app, '[data-widget="air-far"]').dataset.go, "air");
});

test("far: the overview's cards are mounted large (far), the photo narrower than the data", () => {
  const app = appOf(hassOf());
  for (const w of ["inside-far", "sky", "air-far", "event"]) assert.equal($(app, `[data-widget="${w}"]`).dataset.far, "", w);
  assert.equal($(app, '[data-widget="photo"]').dataset.far, undefined);
  const css = $(app, "style[data-ambient]").textContent;
  assert.match(css, /\[data-layout="far"\]\[data-orient="landscape"\][^{]*\{[^}]*grid-template-columns: 1fr 0\.98fr 0\.62fr;/);
});

test("near: the cards keep their sizes (no far)", () => {
  const app = appOf(hassOf({ placement: "near" }));
  assert.deepEqual([...app.shadowRoot.querySelectorAll(".amb-base [data-far]")], []);
});

const PLAYING = { "media_player.living": st("playing", { media_title: "So What", media_artist: "Miles Davis" }) };
const PARTS = ["photos", "climate", "weather", "air", "music", "calendar", "status"];
const without = (...kept) => PARTS.filter((p) => !kept.includes(p)).join(",");
test("music: a card in the bottom row while it plays, none while it does not or is switched off", () => {
  for (const placement of ["far", "near"]) {
    const shown = (o) => widgets(appOf(hassOf({ placement, musicMode: "off", ...o }))).includes("playing");
    assert.equal(shown({ over: PLAYING }), true, placement);
    assert.equal(shown({}), false, placement);
    assert.equal(shown({ over: PLAYING, overviewHidden: "music" }), false, placement);
  }
  const app = appOf(hassOf({ musicMode: "off", over: PLAYING }));
  assert.ok($(app, '.amb-group[data-group="minis"] [data-widget="playing"]'), "beside the event");
  assert.equal($(app, '[data-widget="playing"]').dataset.far, "");
  const css = $(app, "style[data-ambient]").textContent;
  assert.match(css, /\[data-layout="far"\]\[data-orient="landscape"\][^{]*\{[^}]*grid-template-areas:\s*"photo inside outside" "photo co2 co2" "photo minis minis"/);
});

test("placement near renders the room's climate, air, photo, rooms", () => {
  const app = appOf(hassOf({ placement: "near" }));
  assert.equal(amb(app).dataset.layout, "near");
  assert.deepEqual(widgets(app), ["inside", "co2", "photo", "rooms", "event"]);
  assert.deepEqual(areas(app), ["climate", "air", "photo", "rooms", "event"]);
  // The rooms strip and the event share the strip row.
  assert.ok($(app, '.amb-group[data-group="strip"] [data-widget="rooms"]'));
  assert.ok($(app, '.amb-group[data-group="strip"] [data-widget="event"]'));
  // The room near the sofa: the living room's own value, the other rooms in the strip.
  assert.doesNotMatch($(app, '[data-widget="rooms"]').shadowRoot.textContent, /Living room/);
  assert.match($(app, '[data-widget="rooms"]').shadowRoot.textContent, /Office/);
  const css = $(app, "style[data-ambient]").textContent;
  assert.match(css, /\[data-orient="landscape"\][^{]*\{[^}]*grid-template-areas:\s*"climate air air" "climate photo photo" "strip strip strip"/);
  assert.match(css, /\[data-orient="portrait"\][^{]*\{[^}]*grid-template-areas:\s*"climate climate" "air air" "photo photo" "strip strip"/);
});

test("in the hand Ambient is the near layout", () => {
  const app = appOf(hassOf({ placement: "hand" }));
  assert.equal(amb(app).dataset.layout, "near");
});

test("no sensor in the config renders the empty layout", () => {
  const app = appOf(hassOf(), { ...CONFIG, rooms: [{ id: "hall", name: "Hall", temperature: null, co2: null }], air_limits: null });
  assert.equal(amb(app).dataset.layout, "empty");
  assert.deepEqual(widgets(app), ["photo", "outside", "event"]);
  assert.equal($(app, ".top p"), null);
});

test("the header: the date as title, and nothing under it (read from across the room)", () => {
  const warn = { key: "weather", icon: "mdi:weather-windy", label_key: "ng.attention.wind", vars: {}, page: null, sheet: "warnings", since: "2026-12-06T18:00:00Z" };
  const app = appOf(hassOf({ over: { "sensor.r_attention": st(1, { items: [warn] }) } }));
  assert.equal($(app, ".top h1").textContent, "Sunday 6 December");
  assert.equal($(app, ".top p"), null);
  assert.equal($(app, ".top .tl").children.length, 1);
});

test("rotation off shows one screen", () => {
  const climate = stubPage("ambient-climate");
  const app = appOf(hassOf({ rotation: "overview,climate" }));
  mock.timers.tick(60000);
  assert.equal(climate.mounts, 0);
  assert.equal(amb(app).dataset.step, "overview");
  assert.equal($(app, ".pager .pg-s"), null);
});

test("rotation on with overview,climate steps every 20 s and skips pages not registered yet", () => {
  const climate = stubPage("ambient-climate");
  const hass = hassOf({ rotate: "on", rotation: "overview,air,climate" });
  const app = appOf(hass);
  const base = $(app, ".amb-base");
  assert.equal(amb(app).dataset.step, "overview");
  assert.ok($(app, ".pager .pg-s"));
  assert.equal($(app, ".pager .pg-s").children.length, 2);   // air is not registered: overview, climate
  mock.timers.tick(19999);
  assert.equal(climate.mounts, 0);
  mock.timers.tick(1);
  assert.equal(amb(app).dataset.step, "climate");
  assert.equal(climate.mounts, 1);
  assert.ok($(app, ".amb-step .stub-ambient-climate"));
  assert.ok(base.hidden);
  assert.equal($(app, ".top h1").textContent, "ambient-climate title");
  assert.deepEqual([...$(app, ".pager .pg-s").children].map((i) => i.className), ["", "cur"]);
  mock.timers.tick(20000);
  assert.equal(amb(app).dataset.step, "overview");
  assert.equal(climate.destroys, 1);
  assert.equal($(app, ".amb-step .stub-ambient-climate"), null);
  assert.equal(base.hidden, false);
  assert.equal($(app, ".amb-base"), base);               // the overview's cards stay mounted
  assert.equal($(app, ".top h1").textContent, "Sunday 6 December");
  // Rotation never writes: the screen's page stays as it is.
  assert.deepEqual(writes(hass), []);
});

test("rotation pauses while a sheet is open", () => {
  stubPage("ambient-climate");
  const app = appOf(hassOf({ rotate: "on", rotation: "overview,climate" }));
  app._openSheet("attn");
  mock.timers.tick(20000);
  assert.equal(amb(app).dataset.step, "overview");
  mock.timers.tick(20000);
  assert.equal(amb(app).dataset.step, "overview");
  app._closeSheet();
  mock.timers.tick(20000);
  assert.equal(amb(app).dataset.step, "climate");
});

test("turning rotation off goes back to the overview", () => {
  const climate = stubPage("ambient-climate");
  const app = appOf(hassOf({ rotate: "on", rotation: "overview,climate" }));
  mock.timers.tick(20000);
  assert.equal(amb(app).dataset.step, "climate");
  app.hass = { ...app.hass, states: { ...app.hass.states, "input_boolean.r_rot": st("off") } };
  assert.equal(amb(app).dataset.step, "overview");
  assert.equal(climate.destroys, 1);
  assert.equal($(app, ".pager .pg-s"), null);
});

test("leaving Ambient stops the rotation", () => {
  const climate = stubPage("ambient-climate");
  const app = appOf(hassOf({ rotate: "on", rotation: "overview,climate" }));
  app.hass = { ...app.hass, states: { ...app.hass.states, "input_select.r_ui": st("dashboard"), "input_text.r_page": st("home") } };
  mock.timers.tick(60000);
  assert.equal(climate.mounts, 0);
});

test("orientation change keeps the page", () => {
  const hass = hassOf({ placement: "far" });
  const app = appOf(hass);
  app.resize(1180, 820);
  const hosts = [...app.shadowRoot.querySelectorAll(".amb-base [data-widget]")];
  assert.equal(amb(app).dataset.orient, "landscape");
  app.resize(820, 1180);
  assert.equal(amb(app).dataset.orient, "portrait");
  assert.equal(amb(app).dataset.layout, "far");
  // The same cards, not mounted again; the route and the helpers untouched.
  assert.deepEqual([...app.shadowRoot.querySelectorAll(".amb-base [data-widget]")], hosts);
  assert.deepEqual(writes(hass), []);
  assert.equal(hass.states["input_text.r_page"].state, "overview");
  assert.equal($(app, ".stage").dataset.ui, "ambient");
  // Portrait: one column, the photo on top.
  const css = $(app, "style[data-ambient]").textContent;
  assert.match(css, /\[data-layout="far"\]\[data-orient="portrait"\][^{]*\{[^}]*grid-template-areas:\s*"photo photo" "inside outside" "co2 co2" "minis minis"/);
});

test("a placement change switches the layout", () => {
  const app = appOf(hassOf({ placement: "far" }));
  app.hass = { ...app.hass, states: { ...app.hass.states, "input_select.r_pl": st("near") } };
  assert.equal(amb(app).dataset.layout, "near");
  assert.deepEqual(widgets(app), ["inside", "co2", "photo", "rooms", "event"]);
});

test("a missing card gives its place to a neighbour; a row left empty to the one below, a lone card to the whole row", () => {
  const far = ["photo inside inside", "photo co2 co2", "photo event playing"];
  assert.deepEqual(fillAreas(far, new Set(["photo", "inside", "event"])), ["photo inside inside", "photo inside inside", "photo event event"]);
  assert.deepEqual(fillAreas(far, new Set(["inside", "co2", "event", "playing"])), ["inside inside inside", "co2 co2 co2", "event event playing"]);
  assert.deepEqual(fillAreas(["photo outside", "photo event", "photo playing"], new Set(["photo", "outside"])), ["photo outside", "photo outside", "photo outside"]);
  const o2 = ["photo inside outside", "photo co2 co2", "photo minis minis"];
  assert.deepEqual(fillAreas(o2, new Set(["photo", "co2", "minis"])), ["photo co2 co2", "photo co2 co2", "photo minis minis"]);
  assert.deepEqual(fillAreas(o2, new Set(["photo", "minis"])), ["photo minis minis", "photo minis minis", "photo minis minis"]);
  assert.deepEqual(fillAreas(o2, new Set(["photo"])), ["photo photo photo", "photo photo photo", "photo photo photo"]);
  assert.deepEqual(fillAreas(["photo photo", "inside outside", "co2 co2", "minis minis"], new Set(["inside", "outside", "co2"])),
    ["inside outside", "inside outside", "co2 co2", "co2 co2"]);
});

// The overview shows the parts Settings has not left out, whatever the rotation list holds. What is left takes the room, in landscape and in portrait.
const gridOf = (app, o) => $(app, "style[data-ambient]").textContent
  .match(new RegExp(`\\[data-orient="${o}"\\][^{]*\\{[^}]*grid-template-areas:\\s*([^;]*);`))?.[1];
const rects = (rows) => {
  // Every area of the grid a rectangle: its cells fill its bounding box.
  const cells = rows.map((r) => r.replace(/"/g, "").trim().split(/\s+/));
  const box = new Map();
  cells.forEach((row, y) => row.forEach((a, x) => {
    const b = box.get(a) ?? { x0: x, x1: x, y0: y, y1: y, n: 0 };
    Object.assign(b, { x0: Math.min(b.x0, x), x1: Math.max(b.x1, x), y0: Math.min(b.y0, y), y1: Math.max(b.y1, y), n: b.n + 1 });
    box.set(a, b);
  }));
  return [...box.entries()].every(([a, b]) => a !== "." && (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1) === b.n);
};
const rowsOf = (css) => css.match(/"[^"]*"/g);

test("the overview shows its own parts, whatever the rotation holds", () => {
  for (const rotation of ["", "overview", "overview,energy", "photos", "overview,air", "overview,climate,air,photos,calendar"]) {
    assert.deepEqual(widgets(appOf(hassOf({ rotation }))), ["photo", "inside-far", "sky", "air-far", "event"], rotation);
  }
  assert.deepEqual(widgets(appOf(hassOf({ overviewHidden: "climate,calendar" }))), ["photo", "sky", "air-far"]);
  assert.deepEqual(widgets(appOf(hassOf({ overviewHidden: "weather,photos" }))), ["inside-far", "air-far", "event"]);
});

test("every choice of parts fills the grid, in each layout and orientation", () => {
  const { player } = CONFIG.media;
  for (const [id, over] of [["far", {}], ["near", { screen: { ...CONFIG.screen, placement: "near" } }], ["empty", { rooms: [] }]]) {
    const placement = id === "near" ? "near" : "far";
    const app = appOf(hassOf({ placement, musicMode: "off", over: PLAYING }), { ...CONFIG, ...over, media: { player } });
    assert.equal(amb(app).dataset.layout, id);
    const h = app.hass, choices = PARTS.slice(0, 6);
    for (let bits = 0; bits < 2 ** choices.length; bits += 1) {
      const hidden = choices.filter((_, i) => bits & (1 << i)).join(",");
      app.hass = { ...h, states: { ...h.states, "input_text.r_ovh": st(hidden) } };
      for (const o of ["landscape", "portrait"]) {
        const g = rowsOf(gridOf(app, o));
        assert.ok(rects(g), `${id} ${o} without ${hidden}: ${g}`);
        assert.ok(!g.join(" ").includes("."), `${id} ${o} without ${hidden}: no empty slot`);
        const rule = $(app, "style[data-ambient]").textContent.match(new RegExp(`\\[data-orient="${o}"\\][^{]*\\{([^}]*)\\}`))[1];
        assert.equal(/align-content: center/.test(rule), !/rows:[^;]*fr/.test(rule), `${id} ${o} without ${hidden}: low cards alone stand in the middle`);
      }
    }
  }
});

test("near: the weather is the outside line of the temperature card, and goes with it", () => {
  const out = (o) => $(appOf(hassOf({ placement: "near", ...o })), '[data-widget="inside"]')?.shadowRoot.querySelector("[data-out]");
  assert.ok(out({}));
  assert.equal(out({ overviewHidden: "weather" }), null);
  assert.ok(widgets(appOf(hassOf({ placement: "near", overviewHidden: without("weather") }))).length > 1, "the weather alone is no card: every part shows");
});

test("only the photo left: it takes the whole overview, landscape and portrait", () => {
  const app = appOf(hassOf({ overviewHidden: without("photos") }));
  assert.deepEqual(widgets(app), ["photo"]);
  for (const o of ["landscape", "portrait"]) {
    assert.ok(rowsOf(gridOf(app, o)).every((r) => /^"photo( photo)*"$/.test(r)), o);
  }
});

test("near: the room's climate and the strip are the temperature, its air the air", () => {
  assert.deepEqual(widgets(appOf(hassOf({ placement: "near", overviewHidden: without("air") }))), ["co2"]);
  assert.deepEqual(widgets(appOf(hassOf({ placement: "near", overviewHidden: "air,photos,calendar" }))), ["inside", "rooms"]);
});

test("a change of the parts rebuilds the overview", () => {
  const app = appOf(hassOf());
  app.hass = { ...app.hass, states: { ...app.hass.states, "input_text.r_ovh": st(without("photos")) } };
  assert.deepEqual(widgets(app), ["photo"]);
});

test("far without a calendar: the empty row goes, the cards keep their proportions", () => {
  const app = appOf(hassOf(), { ...CONFIG, media: { player: null }, calendar: { entities: [] } });
  assert.deepEqual(widgets(app), ["photo", "inside-far", "sky", "air-far"]);
  const css = $(app, "style[data-ambient]").textContent;
  // Air keeps its own row at the layout's ratio to Inside/Outside; it does not grow into the event's row.
  assert.match(css, /\[data-orient="landscape"\][^{]*\{[^}]*grid-template-rows: minmax\(0, 1.06fr\) minmax\(0, 1fr\);[^}]*grid-template-areas:\s*"photo inside outside" "photo co2 co2";/);
  assert.match(css, /\[data-orient="portrait"\][^{]*\{[^}]*grid-template-rows: 1.25fr 1fr 1fr;[^}]*grid-template-areas:\s*"photo photo" "inside outside" "co2 co2";/);
});

test("splitTracks keeps bracketed tracks whole", () => {
  assert.deepEqual(splitTracks("minmax(0, 1.06fr) minmax(0, 1fr) 88px"), ["minmax(0, 1.06fr)", "minmax(0, 1fr)", "88px"]);
});

test("collapseRows drops a row with no card of its own, never the last row a card has", () => {
  const far = ["photo inside outside", "photo co2 co2", "photo minis minis"];
  const t = ["a", "b", "c"];
  assert.deepEqual(collapseRows(far, t, new Set(["photo", "inside", "outside", "co2"])), { rows: far.slice(0, 2), tracks: ["a", "b"] });
  assert.deepEqual(collapseRows(far, t, new Set(["photo", "inside", "outside", "minis"])), { rows: [far[0], far[2]], tracks: ["a", "c"] });
  assert.deepEqual(collapseRows(far, t, new Set(["photo", "inside", "outside", "co2", "minis"])), { rows: far, tracks: t });
  // The photo alone keeps one row.
  assert.deepEqual(collapseRows(far, t, new Set(["photo"])).rows.length, 1);
  // A missing card in a row with others is filled sideways later; its row stays.
  assert.deepEqual(collapseRows(far, t, new Set(["photo", "inside", "co2"])).rows, far.slice(0, 2));
});

test("far without a weather or an outside sensor: Inside takes the outside's place", () => {
  const app = appOf(hassOf(), { ...CONFIG, weather: null });
  assert.deepEqual(widgets(app), ["photo", "inside-far", "air-far", "event"]);
  const css = $(app, "style[data-ambient]").textContent;
  assert.match(css, /\[data-orient="landscape"\][^{]*\{[^}]*grid-template-areas:\s*"photo inside inside"/);
});

// Gestures: pointer events on the stage; happy-dom's PointerEvent has no pointerType here, so it is set by hand.
function swipe(app, from, to, target = $(app, ".stage"), click = true) {
  const fire = (type, [x, y]) => {
    const ev = new (window.PointerEvent ?? window.MouseEvent)(type, { clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(ev, "pointerId", { value: 1, configurable: true });
    target.dispatchEvent(ev);
  };
  fire("pointerdown", from); fire("pointermove", to); fire("pointerup", to);
  if (click) target.dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true, cancelable: true }));
}
const UP = [[200, 300], [200, 200]], DOWN = [[200, 200], [200, 300]], LEFT = [[300, 200], [200, 200]], RIGHT = [[200, 200], [300, 200]];

test("swipe up and down move through the rotation list with rotation off, registered pages only", () => {
  const climate = stubPage("ambient-climate");
  const hass = hassOf({ rotation: "overview,air,climate" });
  const app = appOf(hass);
  swipe(app, ...UP);
  assert.equal(amb(app).dataset.step, "climate");
  assert.equal(climate.mounts, 1);
  assert.equal($(app, ".top h1").textContent, "ambient-climate title");
  swipe(app, ...UP);
  assert.equal(amb(app).dataset.step, "overview");
  swipe(app, ...DOWN);
  assert.equal(amb(app).dataset.step, "climate");
  // A swipe is not a tap and writes nothing: Ambient stays, the helpers stay.
  assert.equal(app._shown.ui, "ambient");
  assert.deepEqual(writes(hass), []);
});

test("a manual swipe restarts the rotation's 20 s", () => {
  stubPage("ambient-climate");
  stubPage("ambient-air");
  const app = appOf(hassOf({ rotate: "on", rotation: "overview,climate,air" }));
  mock.timers.tick(15000);
  swipe(app, ...UP);
  assert.equal(amb(app).dataset.step, "climate");
  mock.timers.tick(19999);
  assert.equal(amb(app).dataset.step, "climate");
  mock.timers.tick(1);
  assert.equal(amb(app).dataset.step, "air");
});

test("a step of a screen's views (a left/right swipe, a tap on +N) restarts the rotation's 20 s", () => {
  let el = null;
  registerPage("ambient-climate", { title: () => "c", sentence: () => "", views: () => 3,
    step: () => el.dispatchEvent(new Event("ramka-view", { bubbles: true, composed: true })),
    mount: (host) => { el = document.createElement("div"); host.append(el); return { entities: [] }; } });
  stubPage("ambient-air");
  const app = appOf(hassOf({ rotate: "on", rotation: "climate,air" }));
  assert.equal(amb(app).dataset.step, "climate");
  mock.timers.tick(15000);
  swipe(app, ...LEFT);
  mock.timers.tick(19999);
  assert.equal(amb(app).dataset.step, "climate");
  mock.timers.tick(1);
  assert.equal(amb(app).dataset.step, "air");
});

test("rotation off: the timer does not turn a screen reached by a swipe", () => {
  stubPage("ambient-climate");
  const app = appOf(hassOf({ rotation: "overview,climate" }));
  swipe(app, ...UP);
  mock.timers.tick(60000);
  assert.equal(amb(app).dataset.step, "climate");
});

test("swipe left and right step the views of the screen on show; one view ignores it", () => {
  const steps = [];
  registerPage("ambient-climate", { title: () => "c", sentence: () => "", views: () => 3, step: (d) => steps.push(d),
    mount: () => ({ entities: [] }) });
  const app = appOf(hassOf({ rotation: "overview,climate" }));
  swipe(app, ...LEFT);                       // the overview has one view
  assert.deepEqual(steps, []);
  swipe(app, ...UP);
  swipe(app, ...LEFT);
  swipe(app, ...RIGHT);
  assert.deepEqual(steps, [1, -1]);
});

test("a tap still opens Home; a swipe never does; a swipe on a button does nothing", () => {
  stubPage("ambient-climate");
  const hass = hassOf({ rotation: "overview,climate" });
  const app = appOf(hass);
  swipe(app, ...UP);
  assert.deepEqual(writes(hass), []);
  const tap = $(app, ".stage");
  tap.dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true }));
  assert.deepEqual(writes(hass), [["input_select.r_ui", "dashboard"], ["input_text.r_page", "home"]]);
});

test("a swipe under a sheet or from a control is ignored", () => {
  stubPage("ambient-climate");
  const app = appOf(hassOf({ rotation: "overview,climate" }));
  const btn = document.createElement("button");
  $(app, ".body").append(btn);
  swipe(app, ...UP, btn, false);
  assert.equal(amb(app).dataset.step, "overview");
  app._openSheet("attn");
  swipe(app, ...UP);
  assert.equal(amb(app).dataset.step, "overview");
});

// One design, two distances: the rotation turns through Ambient's own screens (ambient-<id>), built
// for distance; a Dashboard page is never one of them, even when it is registered.
test("the rotation turns only through Ambient screens, never the Dashboard's pages", () => {
  const dash = stubPage("climate");
  const air = stubPage("air");
  const screen = stubPage("ambient-climate");
  const app = appOf(hassOf({ rotate: "on", rotation: "overview,climate,air" }));
  assert.equal($(app, ".pager .pg-s").children.length, 2);   // air has no Ambient screen: overview, climate
  mock.timers.tick(20000);
  assert.equal(amb(app).dataset.step, "climate");
  assert.equal(screen.mounts, 1);
  mock.timers.tick(20000);
  assert.equal(amb(app).dataset.step, "overview");
  assert.equal(dash.mounts + air.mounts, 0);
});

test("a tap on an Ambient screen opens its Dashboard page", () => {
  registerPage("climate", { title: () => "Climate", sentence: () => "", mount: () => ({ entities: [] }) });
  registerPage("ambient-climate", { title: () => "", sentence: () => "",
    mount(host) { const el = document.createElement("div"); el.dataset.go = "climate"; el.className = "scr"; host.append(el); return { entities: [] }; } });
  const hass = hassOf({ rotation: "overview,climate" });
  const app = appOf(hass);
  swipe(app, ...UP);
  $(app, ".scr").dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true }));
  assert.deepEqual(writes(hass), [["input_select.r_ui", "dashboard"], ["input_text.r_page", "climate"]]);
});

test("a screen that bleeds (the photo) takes the whole stage: the stage carries data-bleed while it is on", () => {
  registerPage("ambient-photos", { title: () => "", sentence: () => "", bleed: true, mount: () => ({ entities: [] }) });
  const app = appOf(hassOf({ rotation: "overview,photos" }));
  assert.equal($(app, ".stage").hasAttribute("data-bleed"), false);
  swipe(app, ...UP);
  assert.equal(amb(app).dataset.step, "photos");
  assert.equal($(app, ".stage").hasAttribute("data-bleed"), true);
  swipe(app, ...UP);
  assert.equal($(app, ".stage").hasAttribute("data-bleed"), false);
});

test("the screens' dots are the app's pager: one element of the stage, the same on every screen", () => {
  registerPage("ambient-photos", { title: () => "", sentence: () => "", bleed: true, mount: () => ({ entities: [] }) });
  stubPage("ambient-climate");
  const app = appOf(hassOf({ rotate: "on", rotation: "overview,climate,photos" }));
  const pager = $(app, ".stage > .pager");
  assert.ok(pager);
  assert.equal($(app, ".amb .pg"), null);                 // no screen draws its own
  assert.ok($(app, ".stage").hasAttribute("data-screens"));
  for (const step of ["climate", "photos", "overview"]) {
    swipe(app, ...UP);
    assert.equal(amb(app).dataset.step, step);
    assert.equal($(app, ".stage > .pager"), pager);
    assert.equal($(app, ".pager .pg-s").children.length, 3);
  }
});

test("the pager's screen column sits at the same place on every screen; on a photo it gets a pill", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../shell/pager.js", import.meta.url), "utf8");
  const rule = src.match(/\n\.pg-s \{([^}]*)\}/)[1];
  assert.match(rule, /flex-direction: column/);
  assert.match(rule, /right: calc\(var\(--page-edge\) \+ 10px\)/);
  assert.match(rule, /top: 50%/);
  // The bleed rules change its look, never its place.
  assert.doesNotMatch(src, /\.stage\[data-bleed\] \.pg-s \{[^}]*(right|top|left|bottom):/);
  assert.match(src, /\.stage\[data-bleed\] \.pg \{[^}]*background: var\(--scrim\)/);
  const amb = readFileSync(new URL("./ambient.js", import.meta.url), "utf8");
  assert.match(amb, /\.amb \{ padding-right: var\(--rot-gutter, 0px\)/);
});

test("sheet pauses only the remaining dwell, independently on two screens", t => {
  t.mock.method(performance, "now", () => Date.now());
  stubPage("ambient-climate");
  const a = appOf(hassOf({ rotate:"on", rotation:"overview,climate" }));
  const b = appOf(hassOf({ rotate:"on", rotation:"overview,climate" }));
  mock.timers.tick(13000);
  a._openSheet("attn");
  mock.timers.tick(7000);
  assert.equal(amb(b).dataset.step,"climate");
  mock.timers.tick(3000);
  a._closeSheet();
  mock.timers.tick(6999);
  assert.equal(amb(a).dataset.step,"overview");
  mock.timers.tick(1);
  assert.equal(amb(a).dataset.step,"climate");
});

test("a local break consumes no HA steps and revocation clears every picture", async t => {
  const { AMBIENT_PHOTOS } = await import("./ambient-photos.js");
  registerPage("ambient-photos",AMBIENT_PHOTOS);
  stubPage("ambient-air");
  stubPage("ambient-plan");
  const photos = {...CONFIG.photo, albums:"sensor.albums", index:"/local/batch/index.json",seconds:"input_number.secs"};
  const config = {...CONFIG,photos,helpers:{...helpers,photo_mode:"input_select.photos"}};
  const entries = Array.from({length:5},(_,i)=>({folder:"Trip",path:"Trip/"+i+".jpg"}));
  t.mock.method(globalThis,"fetch", async()=>({ok:true,json:async()=>({photos:entries})}));
  const hass = hassOf({rotate:"on",rotation:"overview,air,photos,plan",over:{
    "input_select.photos":st("interleaved"),"sensor.albums":st(1,{chosen:["Trip"]}),
    "image.r_photo":st("ok"),"input_number.secs":st(10)
  }});
  const app = appOf(hass,config);
  await new Promise(resolve=>setImmediate(resolve));
  const home = $(app,'[data-widget="photo"]').shadowRoot.querySelector("img").src;
  app._onSwipe("up");
  assert.equal($(app,".aph .pf-fg").src,home);
  app._onSwipe("left");
  assert.notEqual($(app,".aph .pf-fg").src,home);
  app._onSwipe("up");
  assert.equal(amb(app).dataset.step,"air");
  app._onSwipe("up");
  assert.equal(amb(app).dataset.step,"photos");
  app.hass = {...hass,states:{...hass.states,"sensor.albums":undefined}};
  assert.equal($(app,".aph"),null);
  assert.equal($(app,'[data-widget="photo"]'),null);
  assert.deepEqual(writes(hass),[]);
});

test("interleaved, the pass's photo not there: the photo card goes, but stays as the overview's only one", async t => {
  t.mock.method(globalThis,"fetch", async()=>({ok:true,json:async()=>({photos:[]})}));
  const photos = {...CONFIG.photo, albums:"sensor.albums", index:"/local/none/index.json",seconds:"input_number.secs"};
  const config = {...CONFIG,photos,helpers:{...helpers,photo_mode:"input_select.photos"}};
  const over = {"input_select.photos":st("interleaved"),"sensor.albums":st(1,{chosen:["Trip"]}),"image.r_photo":st("ok"),"input_number.secs":st(10)};
  for (const id of ["air", "photos", "plan"]) stubPage(`ambient-${id}`);
  const shown = (overviewHidden) => widgets(appOf(hassOf({rotate:"on",rotation:"overview,air,photos,plan",overviewHidden,over}),config));
  assert.deepEqual(shown("calendar"),["inside-far","sky","air-far"]);
  assert.deepEqual(shown(without("photos")),["photo"]);
  assert.deepEqual(shown(without("photos","music")),["photo"], "the music does not play");
});

test("shortcuts disappear without moving the deadline", async () => {
  stubPage("ambient-air");
  const h = hassOf({rotate:"on",rotation:"overview,air",over:{"sensor.job":st("running")}});
  const app = appOf(h,{...CONFIG,status:{items:[{name:"Printer",entity:"sensor.job",printer:{entity:"sensor.job"}}]}});
  assert.ok($(app,"[data-quick]"));
  mock.timers.tick(15000);
  app.hass = {...h,states:{...h.states,"sensor.job":st("finish")}};
  assert.equal($(app,"[data-quick]"),null);
  mock.timers.tick(5000);
  assert.equal(amb(app).dataset.step,"air");
});

test("detour to Dashboard preserves the remaining time across unmounts", t => {
  t.mock.method(performance, "now", () => Date.now());
  stubPage("ambient-climate");
  const hass = hassOf({rotate:"on",rotation:"overview,climate"});
  const app = appOf(hass);
  mock.timers.tick(20000);
  mock.timers.tick(13000);
  app.hass = {...hass, states:{...hass.states, "input_select.r_ui":st("dashboard"),"input_text.r_page":st("home")}};
  mock.timers.tick(55000);
  app.hass = hass;
  assert.equal(amb(app).dataset.step,"climate");
  mock.timers.tick(7000);
  assert.equal(amb(app).dataset.step,"overview");
});

test("timer badge lets the pass run and a modal freezes the remaining time", t => {
  t.mock.method(performance, "now", () => Date.now());
  stubPage("ambient-climate");
  const h = hassOf({rotate:"on",rotation:"overview,climate",over:{"timer.test":st("paused",{remaining:"0:04:12"})}});
  const app = appOf(h,{...CONFIG,timers:[{label:"Kitchen",entity:"timer.test"}]});
  mock.timers.tick(13000);
  $(app,"[data-timer-pill]").click();
  mock.timers.tick(70000);
  assert.equal(amb(app).dataset.step,"overview");
  $(app,"[data-do=close]").click();
  mock.timers.tick(6999);
  assert.equal(amb(app).dataset.step,"overview");
  mock.timers.tick(1);
  assert.equal(amb(app).dataset.step,"climate");
});

test("hide on an empty screen and reset on tablet power-off", () => {
  const h=hassOf({rotate:"on",rotation:"overview,climate",over:{"input_text.r_ovh":st("calendar"),"input_select.r_mode":st("ambient")}});
  const cfg=CONFIG;
  const empty=appOf(h,{...cfg,rooms:[]});
  assert.equal($(empty,"[data-widget=event]"),null);
  empty.remove();
  stubPage("ambient-climate");
  const app=appOf(h,{...cfg,screen:{...cfg.screen,tablet:true}});
  app._onSwipe("up");
  assert.equal(amb(app).dataset.step,"climate");
  app.hass={...h,states:{...h.states,"input_select.r_mode":st("off")}};
  app.hass=h;
  assert.equal(amb(app).dataset.step,"overview");
});

test("Ambient Status buttons allow vertical navigation and swallow the release click", () => {
  stubPage("ambient-climate");
  const app=appOf(hassOf({rotate:"on",rotation:"overview,climate"}));
  const btn=document.createElement("button");
  btn.dataset.quick="";
  amb(app).append(btn);
  swipe(app,...UP,btn,false);
  assert.equal(amb(app).dataset.step,"climate");
  btn.click();
  assert.equal(app._page.id,"ambient");
});

test("a wall tablet sleeping does not interrupt the independent screen", () => {
  stubPage("ambient-climate");
  const h=hassOf({rotate:"on",rotation:"overview,climate",over:{"input_select.r_mode":st("ambient")}});
  const other=appOf(h,{...CONFIG,screen:{...CONFIG.screen,id:"hand",tablet:false}});
  mock.timers.tick(20000);
  mock.timers.tick(5000);
  other.hass={...h,states:{...h.states,"input_select.r_mode":st("off")}};
  assert.equal(amb(other).dataset.step,"climate");
  mock.timers.tick(15000);
  assert.equal(amb(other).dataset.step,"overview");
  mock.timers.tick(20000);
  assert.equal(amb(other).dataset.step,"climate");
});

test("mounted passes give loaded photos full dwell and never step the shared HA series", async t => {
  t.mock.method(performance,"now",()=>Date.now());
  for (const name of ["climate","air","calendar","plan"]) stubPage("ambient-"+name);
  registerPage("ambient-plants",(await import("./ambient-plants.js")).AMBIENT_PLANTS);
  registerPage("ambient-photos",(await import("./ambient-photos.js")).AMBIENT_PHOTOS);
  const photos={...CONFIG.photo,albums:"sensor.albums",index:"/local/pass/index.json",seconds:"input_number.secs"};
  const plants=Array.from({length:11},(_,i)=>({entity:"plant.leaf_"+i,name:"Leaf "+i}));
  const cfg={...CONFIG,timers:[{label:"Kitchen",entity:"timer.test"}],photos,plants:{plants},helpers:{...helpers,photo_mode:"input_select.photos"}};
  const entries=Array.from({length:5},(_,i)=>({folder:"Trip/Sea",path:"Trip/Sea/"+i+".jpg"}));
  t.mock.method(globalThis,"fetch",async()=>({ok:true,json:async()=>({photos:entries})}));
  for(const mode of ["separate","interleaved"]){
    const h=hassOf({rotate:"on",rotation:"overview,climate,air,calendar,plants,photos,plan",over:{
      "timer.test":st("paused",{remaining:"0:04:12"}),"media_player.living":st("idle"),"input_select.photos":st(mode),
      "sensor.albums":st(1,{chosen:["Trip/Sea"],available:["Trip","Trip/Sea"]}),"input_number.secs":st(10)}});
    for(const p of plants) h.states[p.entity]=st("ok");
    const app=appOf(h,cfg);
    const snap=()=>app._ambient.pass.snapshot();
    for(let i=0;i<2;i++){
      const start=snap().passId, groups=[];
      let elapsed=0;
      for(let j=0;j<14 && snap().passId===start;j++){
        await new Promise(r=>setImmediate(r));
        const {key,view,remainingMs}=snap();
        if(key==="plants")groups.push(app.shadowRoot.querySelectorAll(".asp-tile").length);
        if(key.startsWith("break-")){
          const image=$(app,".aph .pf-fg");
          if(key==="break-2" && view===0){
            mock.timers.tick(8000);
            $(app,"[data-timer-pill]").click();
            mock.timers.tick(25000);
            assert.equal($(app,".aph .pf-fg"),image);
            $(app,"[data-do=close]").click();
            mock.timers.tick(3999);
            assert.equal($(app,".aph .pf-fg"),image);
            assert.equal(snap().remainingMs,10000);
          }
          image.dispatchEvent(new Event("load"));
        }
        elapsed+=remainingMs;
        mock.timers.tick(remainingMs);
      }
      assert.deepEqual(groups,[6,5]);
      assert.equal(elapsed,mode==="separate"?140000:170000);
      assert.equal(snap().passId,start+1);
    }
    assert.deepEqual(h.calls,[]);
    app.remove();
  }
});

test("a one-photo break still handles load and error after a horizontal swipe", async t => {
  t.mock.method(performance,"now",()=>Date.now());
  stubPage("ambient-climate");
  registerPage("ambient-photos",(await import("./ambient-photos.js")).AMBIENT_PHOTOS);
  const photos={...CONFIG.photo,albums:"sensor.albums",index:"/local/one/index.json",seconds:"input_number.secs"};
  const cfg={...CONFIG,photos,helpers:{...helpers,photo_mode:"input_select.photos"}};
  t.mock.method(globalThis,"fetch",async()=>({ok:true,json:async()=>({photos:[{folder:"Trip",path:"Trip/1.jpg"}]})}));
  for(const event of ["load","error"]){
    const h=hassOf({rotate:"on",rotation:"overview,photos,climate",over:{
      "input_select.photos":st("interleaved"),"sensor.albums":st(1,{chosen:["Trip"]}),
      "image.r_photo":st("ok"),"input_number.secs":st(10)}});
    const app=appOf(h,cfg);
    await new Promise(r=>setImmediate(r));
    app._onSwipe("up");
    const image=$(app,".aph .pf-fg");
    mock.timers.tick(1000);
    app._onSwipe("left");
    mock.timers.tick(8000);
    assert.equal($(app,".aph .pf-fg"),image);
    image.dispatchEvent(new Event(event));
    if(event==="load"){
      mock.timers.tick(9999);
      assert.equal(amb(app).dataset.step,"photos");
    }
    mock.timers.tick(1);
    assert.equal(amb(app).dataset.step,"climate");
    assert.deepEqual(writes(h),[]);
    app.remove();
  }
});

for (const mode of ["separate", "interleaved"]) {
  test(`${mode}: one tap on the Ambient photo or clock goes home without opening Photos`, async t => {
    registerPage("ambient-photos", (await import("./ambient-photos.js")).AMBIENT_PHOTOS);
    stubPage("ambient-climate");
    stubPage("photos");
    const photos = { ...CONFIG.photo, albums:"sensor.albums", index:`/local/${mode}/index.json` };
    const cfg = { ...CONFIG, photos, helpers:{ ...helpers, photo_mode:"input_select.photos" } };
    t.mock.method(globalThis, "fetch", async () => ({ ok:true, json:async () => ({
      photos:[{folder:"Trip", path:"Trip/1.jpg"}],
    }) }));
    for (const target of [".aph .pf-fg", ".aph-cap", ".top .time"]) {
      const h = hassOf({ rotate:"on", rotation:"overview,photos,climate", over:{
        "input_select.photos":st(mode), "sensor.albums":st(1, {chosen:["Trip"]}),
        "input_text.r_page":st("photos"),
      } });
      const app = appOf(h, cfg);
      await new Promise(resolve => setImmediate(resolve));
      const tile = $(app, '[data-widget="photo"]');
      const src = tile.shadowRoot.querySelector("img").src;
      tile.click();
      assert.equal($(app, ".amb dialog[open] img").src, src);
      $(app, "[data-close-photo]").click();
      assert.equal($(app, ".amb dialog"), null);
      assert.deepEqual(writes(h), []);
      app._onSwipe("up");
      assert.equal(amb(app).dataset.step, "photos");
      $(app, target).click();
      assert.equal($(app, ".amb dialog"), null);
      assert.deepEqual(writes(h), [["input_select.r_ui","dashboard"], ["input_text.r_page","home"]]);
      app.remove();
    }
  });
}

// An overview with no part switched on, or none with something to show, would be black.
test("an overview without a card gives way to the list's first screen, rotation off and on", () => {
  stubPage("ambient-energy");
  for (const rotate of ["off", "on"]) for (const placement of ["far", "near"]) {
    const app = appOf(hassOf({ rotate, placement, rotation: "overview,energy", overviewHidden: without() }));
    assert.equal(amb(app).dataset.step, "energy", `${rotate} ${placement}`);
    assert.ok($(app, ".stub-ambient-energy"));
    app.remove();
  }
});
test("an overview without a card and without another screen shows all its cards", () => {
  const app = appOf(hassOf({ rotation: "overview", overviewHidden: without() }));
  assert.equal(amb(app).dataset.step, "overview");
  assert.deepEqual(widgets(app), ["photo", "inside-far", "sky", "air-far", "event"]);
});
test("an overview that is not in the list is not shown, rotation off and on", () => {
  for (const id of ["climate", "energy"]) stubPage(`ambient-${id}`);
  for (const rotate of ["off", "on"]) for (const [rotation, first] of [["climate,energy", "climate"], ["energy", "energy"], ["", "overview"], ["status", "overview"]]) {
    assert.equal(amb(appOf(hassOf({ rotate, rotation }))).dataset.step, first, `${rotate} ${rotation}`);
  }
});
test("only the music, and nothing plays: the overview is passed over, alone it shows every part", () => {
  stubPage("ambient-energy");
  const o = { musicMode: "off", overviewHidden: without("music") };
  assert.equal(amb(appOf(hassOf({ ...o, rotation: "overview,energy" }))).dataset.step, "energy");
  assert.equal(amb(appOf(hassOf({ ...o, rotation: "overview,energy", over: PLAYING }))).dataset.step, "overview");
  assert.deepEqual(widgets(appOf(hassOf({ ...o, rotation: "overview" }))), ["photo", "inside-far", "sky", "air-far", "event"]);
});
test("only the music, and its pause runs out: the overview goes without waiting for a new state", () => {
  stubPage("ambient-energy");
  const paused = { ...st("paused", { media_title: "So What" }), last_changed: new Date(NOW.getTime() - 590000).toISOString() };
  const app = appOf(hassOf({ musicMode: "off", overviewHidden: without("music"), rotation: "overview,energy", over: { "media_player.living": paused } }));
  assert.equal(amb(app).dataset.step, "overview");
  mock.timers.tick(11000);
  assert.equal(amb(app).dataset.step, "energy");
});
test("only the calendar, and it cannot be read: passed over", () => {
  stubPage("ambient-energy");
  const app = appOf(hassOf({ overviewHidden: without("calendar"), rotation: "overview,energy", over: { "calendar.family": st("unavailable") } }));
  assert.equal(amb(app).dataset.step, "energy");
});
test("an overview that has a card stays the first screen, Energy the next", () => {
  stubPage("ambient-energy");
  const app = appOf(hassOf({ rotate: "on", rotation: "overview,climate,energy" }));
  assert.equal(amb(app).dataset.step, "overview");
  mock.timers.tick(20000);
  assert.notEqual(amb(app).dataset.step, "overview");
});

test("weather-only screens start and rotate without a room sensor", () => {
  for (const id of ["weather", "clouds"]) stubPage("ambient-" + id);
  const config = { ...CONFIG, rooms: [], weather_widget: { views: ["weather", "clouds"] } };
  const app = appOf(hassOf({rotate:"on", rotation:"weather,air,clouds"}), config);
  assert.equal(amb(app).dataset.step, "weather");
  mock.timers.tick(20000);
  assert.equal(amb(app).dataset.step, "clouds");
  mock.timers.tick(20000);
  assert.equal(amb(app).dataset.step, "weather");
});

test("ambient skips radar without a confirmed echo and keeps satellite and forecast", async () => {
  const { weatherPage } = await import("../widgets/weather.js");
  for (const id of ["weather", "radar", "clouds"]) stubPage("ambient-" + id);
  for (const wet of [false, true]) {
    const config = { ...CONFIG, rooms: [], weather_widget: { lat: 50, lon: 12, views: ["weather", "radar", "clouds"] } };
    const app = appOf(hassOf({rotate:"on", rotation:"weather,radar,clouds"}), config);
    weatherPage({ config: app._config }, "radar").hasPrecipitation = () => wet;
    app.hass = hassOf({rotate:"on", rotation:"weather,radar,clouds"});
    assert.equal(amb(app).dataset.step, "weather");
    mock.timers.tick(20000);
    assert.equal(amb(app).dataset.step, wet ? "radar" : "clouds");
    app.disconnectedCallback();
  }
});

const pauseBtn = (app) => $(app, ".top [data-rotation-pause]");
// One turn at a time: the fake clock does not run a timer that is set within a tick.
const turns = (n) => { for (let i = 0; i < n; i++) mock.timers.tick(20000); };
test("the header's pause keeps the screen on show without a time limit, through a swipe and a visit to the Dashboard", () => {
  for (const id of ["climate", "air"]) stubPage(`ambient-${id}`);
  const h = hassOf({ rotate: "on", rotation: "overview,climate,air" }), app = appOf(h);
  assert.equal(pauseBtn(app).dataset.rotationPause, "");
  mock.timers.tick(20000);
  pauseBtn(app).click();
  assert.equal(pauseBtn(app).dataset.rotationPause, "on");
  assert.match(pauseBtn(app).textContent, /Paused/);
  turns(20);
  assert.equal(amb(app).dataset.step, "climate");
  assert.deepEqual(h.calls, [], "the tap opened no page and wrote nothing");
  app._onSwipe("up");
  turns(4);
  assert.equal(amb(app).dataset.step, "air");
  app.hass = { ...h, states: { ...h.states, "input_select.r_ui": st("dashboard") } };
  assert.equal(pauseBtn(app), null);
  app.hass = { ...h, states: { ...h.states } };
  turns(4);
  assert.equal(amb(app).dataset.step, "air");
  pauseBtn(app).click();
  mock.timers.tick(20000);
  assert.notEqual(amb(app).dataset.step, "air");
});
test("the pause is offered only while something turns, and ends with the turning", () => {
  stubPage("ambient-climate");
  assert.equal(pauseBtn(appOf(hassOf({ rotation: "overview,climate" }))), null);
  assert.equal(pauseBtn(appOf(hassOf({ rotate: "on", rotation: "overview" }))), null);
  const h = hassOf({ rotate: "on", rotation: "overview,climate" }), app = appOf(h);
  pauseBtn(app).click();
  app.hass = { ...h, states: { ...h.states, "input_boolean.r_rot": st("off") } };
  assert.equal(pauseBtn(app), null);
  app.hass = { ...h, states: { ...h.states } };
  assert.equal(pauseBtn(app).dataset.rotationPause, "");
});
test("paused, the music does not take the screen; it does after the pause", () => {
  stubPage("ambient-climate"); stubPage("ambient-music");
  const cfg = { ...CONFIG, music: { mode: "input_select.r_music" } };
  const h = hassOf({ rotate: "on", rotation: "overview,climate", over: { "media_player.living": st("idle"), "input_select.r_music_mode": st("takeover") } });
  const app = appOf(h, cfg);
  pauseBtn(app).click();
  app.hass = { ...h, states: { ...h.states, "media_player.living": st("playing", { media_title: "So What" }) } };
  assert.equal(amb(app).dataset.step, "overview");
  pauseBtn(app).click();
  assert.equal(amb(app).dataset.step, "ambient-music");
  pauseBtn(app).click();
  turns(4);
  assert.equal(amb(app).dataset.step, "ambient-music");
});
test("paused on the rain radar, it stays when the rain is over", async () => {
  const { weatherPage } = await import("../widgets/weather.js");
  for (const id of ["weather", "radar"]) stubPage("ambient-" + id);
  const config = { ...CONFIG, rooms: [], weather_widget: { lat: 50, lon: 12, views: ["weather", "radar"] } };
  const app = appOf(hassOf({ rotate: "on", rotation: "weather,radar" }), config);
  let wet = true;
  weatherPage({ config: app._config }, "radar").hasPrecipitation = () => wet;
  app.hass = hassOf({ rotate: "on", rotation: "weather,radar" });
  mock.timers.tick(20000);
  assert.equal(amb(app).dataset.step, "radar");
  pauseBtn(app).click();
  wet = false;
  turns(4);
  assert.equal(amb(app).dataset.step, "radar");
});
test("paused, the music that was sent away or has ended does not come back until the pause ends", () => {
  for (const id of ["climate", "music"]) stubPage(`ambient-${id}`);
  const playing = st("playing", { media_title: "So What" });
  const with_ = (h, over) => ({ ...h, states: { ...h.states, ...over } });
  for (const leave of ["swipe", "dashboard", "stop"]) {
    const h = hassOf({ rotate: "on", rotation: "overview,climate", over: { "media_player.living": playing } }), app = appOf(h);
    assert.equal(amb(app).dataset.step, "ambient-music", leave);
    pauseBtn(app).click();
    if (leave !== "stop") app._onSwipe("up");
    if (leave === "dashboard") app.hass = with_(h, { "input_select.r_ui": st("dashboard") });
    else app.hass = with_(h, { "media_player.living": st("idle") });
    const here = leave === "stop" ? "overview" : "climate";
    app.hass = with_(h, {});
    turns(3);
    assert.equal(amb(app).dataset.step, here, leave);
    app.remove();
  }
});
test("the pause button says its word and what a press does, and keeps the focus of a key's press", () => {
  stubPage("ambient-climate");
  const app = appOf(hassOf({ rotate: "on", rotation: "overview,climate" }));
  pauseBtn(app).click();
  assert.equal(pauseBtn(app).getAttribute("aria-label"), "Paused: Turn through the screens again");
  assert.equal(app.shadowRoot.activeElement, pauseBtn(app));
});

// ---- SPEC-121: a machine of Appliances that waits
const washer = (state, over = {}) => ({ state, last_changed: NOW.toISOString?.() ?? new Date(NOW).toISOString(), attributes: { component: "appliances", id: "washer", kind: "washer", order: 0, controls: {}, readings: {}, contact: true, door: null, area: "bath", area_name: "Bath", ...over } });
const WITH = { ...CONFIG, appliances_page: true };
test("a finished wash stands on the overview; a tap opens its window there, and after two hours it leaves by itself", () => {
  const finished = new Date(Number(NOW) - 100 * 60000).toISOString();
  const h = hassOf({ over: { "sensor.appliances_washer": washer("running") } }), app = appOf(h, WITH);
  assert.equal($(app, "[data-appliance]"), null, "it washes: nobody is needed");
  app.hass = { ...h, states: { ...h.states, "sensor.appliances_washer": washer("done", { finished }) } };
  const button = $(app, '.amb-shortcuts [data-appliance="washer"]');
  assert.ok(button);
  button.click();
  assert.match($(app, ".sheet").dataset.sheet ?? "", /^appliance\./);
  assert.equal(amb(app).isConnected, true, "over Ambient");
  app._closeSheet();
  mock.timers.tick(21 * 60000);
  assert.equal($(app, "[data-appliance]"), null);
});
test("a machine that comes only after the page is noticed", () => {
  registerPage("appliances", APPLIANCES);
  const h = hassOf(), app = appOf(h, WITH);
  app.hass = { ...h, states: { ...h.states, "sensor.appliances_washer": washer("paused") } };
  assert.ok($(app, '.amb-shortcuts [data-appliance="washer"]'));
});
