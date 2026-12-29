import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import { registerPage, clearPages, pageOf } from "./shell/pages.js";
import { registerSheet, clearSheets } from "./shell/sheets.js";
import "./ramka-app.js";
import { clearStrings, hubMode } from "./core/notices.js";
import { makeContext } from "./core/context.js";
import { NOTICES, NOTICES_INDEX } from "./testing/fixture-hass.mjs";
import NOTICES_EN from "./testing/fixture-notices.en.json" with { type: "json" };
import LEGACY_SNAPSHOT from "./testing/legacy-attention.snapshot.json" with { type: "json" };

// The pages the app registers on import (Ambient, Home, Controls, Settings), kept before the tests clear the registry for their stubs.
const REAL = { air: pageOf("air"), ambient: pageOf("ambient"), home: pageOf("home"), settings: pageOf("settings"), appliances: pageOf("appliances") };

// A screen's helpers, the attention sensor and the weather, as Task 6 renders the card config.
const helpers = { ui: "input_select.r_ui", page: "input_text.r_page", placement: "input_select.r_pl",
  back: "input_select.r_back", approach: "input_select.r_ap", rotate: "input_boolean.r_rot",
  rotation: "input_text.r_rots", hidden: "input_text.r_hid", theme: "input_select.r_theme", font: "input_select.r_font", look: "input_select.r_look" };
const CONFIG = { prefix: "r", lang: "en", screen: { id: "wall", label: "Wall", placement: "far", room: "living", tablet: false, stand: null },
  helpers, attention: "sensor.r_attention", weather: "weather.home", rooms: [{id:"office", co2:"sensor.office_co2"}], reload: "input_button.r_reload" };

const st = (state, attributes = {}) => ({ state: String(state), attributes });
const CO2 = { key: "air_office", icon: "mdi:molecule-co2", label_key: "ng.attention.air", vars: { room: "Office", value: 1240 }, page: "air", sheet: null, since: "2026-12-06T19:00:00Z" };
const WIND = { key: "weather", icon: "mdi:weather-windy", label_key: "ng.attention.wind", vars: {}, page: null, sheet: "warnings", since: "2026-12-06T18:00:00Z" };

function hassOf({ ui = "ambient", page = "home", items = [], over = {}, drop = [] } = {}) {
  const calls = [];
  const states = {
    "input_select.r_ui": st(ui), "input_text.r_page": st(page), "input_select.r_pl": st("far"),
    "input_select.r_back": st("60"), "input_select.r_ap": st("home"), "input_boolean.r_rot": st("off"),
    "input_text.r_rots": st(""), "input_text.r_hid": st(""), "input_select.r_theme": st("dark"), "input_select.r_font": st("geist"), "input_select.r_look": st("unknown"),
    "sensor.r_attention": st(items.length, { items }), "weather.home": st("fog", { temperature: -2.3 }),
    "sensor.office_co2": st("1240"), "sensor.unrelated": st("1"), ...over,
  };
  for (const id of drop) delete states[id];
  return { language: "en", states, calls, callService: (d, s, data) => calls.push([d, s, data]) };
}
// The same hass with one entity's state object replaced, as Home Assistant does on a change.
const changed = (hass, id, state) => ({ ...hass, states: { ...hass.states, [id]: st(state) } });

const writes = (hass) => hass.calls.map(([, , d]) => [d.entity_id, d.option ?? d.value]);

// A stub page: counts its updates, mounts one spy widget reading sensor.a.
function stubPage(name, { switch: sw } = {}) {
  const log = { updates: 0, widgetUpdates: 0, mounts: 0, destroys: 0 };
  registerPage(name, {
    title: () => `${name} title`,
    sentence: () => `${name} sentence`,
    switch: sw,
    mount(host, ctx, { widget }) {
      log.mounts += 1;
      const w = document.createElement("div");
      w.className = `stub-${name}`;
      host.append(w);
      const card = document.createElement("div");
      card.dataset.go = "air";
      card.className = "card";
      host.append(card);
      widget({ mount: () => ({ entities: ["sensor.a"], update() { log.widgetUpdates += 1; }, destroy() {} }) }, card, {});
      return { entities: ["sensor.p"], update() { log.updates += 1; }, destroy() { log.destroys += 1; } };
    },
  });
  return log;
}

// A connected app's clock timer would keep the test process alive: the last test's app leaves the page.
const realFetch = globalThis.fetch;
after(() => { document.body.replaceChildren(); globalThis.fetch = realFetch; clearStrings(); });

let pages;
beforeEach(() => {
  clearPages();
  clearSheets();
  document.body.replaceChildren();
  pages = { ambient: stubPage("ambient"), home: stubPage("home"), air: stubPage("air"), controls: stubPage("controls") };
});

function appOf(hass, config = CONFIG) {
  const app = document.createElement("ramka-app");
  app.setConfig(config);
  document.body.append(app);
  app.hass = hass;
  return app;
}
const $ = (app, s) => app.shadowRoot.querySelector(s);
const right = (app) => [...$(app, ".top .right").children].filter((e) => !e.hidden).map((e) => e.className);
const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true }));

test("in Ambient the rail is not rendered and the header is pill, controls, weather, time", () => {
  const app = appOf(hassOf({ items: [CO2] }));
  assert.equal($(app, ".rail"), null);
  assert.equal($(app, ".stage").dataset.ui, "ambient");
  assert.deepEqual(right(app), ["attn", "cbtn", "wx", "time"]);
  assert.equal($(app, ".top h1").textContent, "ambient title");
  assert.ok($(app, ".stub-ambient"));
});

test("Ambient's header is quiet: the title alone, the pill its count, Controls a bare icon with a touch-sized hit area", () => {
  const app = appOf(hassOf({ items: [CO2] }));
  assert.equal($(app, ".top p"), null);
  assert.ok($(app, ".attn").hasAttribute("data-compact"));
  const cbtn = $(app, ".cbtn");
  assert.equal(cbtn.textContent.trim(), "");
  assert.ok(cbtn.querySelector("svg.i"));
  assert.equal(cbtn.getAttribute("aria-label"), "Controls");
  const css = [...app.shadowRoot.querySelectorAll("style")].map((x) => x.textContent).join("\n");
  const rule = (sel) => css.match(new RegExp(`(^|\\})\\s*${sel.replace(/[.[\]="]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "m"))?.[2] ?? "";
  assert.match(rule(".cbtn"), /background:\s*none/);
  assert.match(rule(".cbtn"), /color:\s*var\(--muted\)/);
  assert.match(rule(".cbtn"), /width:\s*var\(--h-ctl\)/);
  assert.match(rule('.stage[data-ui="ambient"] .right'), /gap:\s*var\(--gap-amb-head\)/);
  assert.match(rule('.stage[data-ui="ambient"] .page'), /grid-template-rows:\s*var\(--h-amb-head\)/);
});

test("one inset per mode: the page's edges and the header's are the mode's inset token, the header adds none", () => {
  const app = appOf(hassOf());
  const css = [...app.shadowRoot.querySelectorAll("style")].map((x) => x.textContent).join("\n");
  // Every rule for the selector, joined (a selector may have more than one).
  const rule = (sel) => [...css.matchAll(new RegExp(`(^|\\})\\s*${sel.replace(/[.[\]="]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "gm"))].map((m) => m[2]).join(" ");
  assert.match(rule(".stage"), /--page-edge:\s*var\(--inset-dash\)/);
  assert.match(rule('.stage[data-ui="ambient"]'), /--page-edge:\s*var\(--inset-amb\)/);
  assert.match(rule('.stage[data-ui="ambient"]'), /--page-gap:\s*var\(--gap-amb-below\)/);
  // Both sides take the edge (the Dashboard's left from the rail), so the title and the clock sit on the content's edges.
  assert.match(rule(".page"), /padding:\s*var\(--page-top\) var\(--page-edge\) var\(--page-edge\);/);
  assert.match(rule(".top"), /padding:\s*0;/);
  assert.match(rule(".time"), /line-height:\s*1;/);
});

test("the clock is Geist at --w-clock (500) with tabular figures, in both modes", () => {
  const app = appOf(hassOf());
  const css = [...app.shadowRoot.querySelectorAll("style")].map((x) => x.textContent).join("\n");
  const time = css.match(/(^|\})\s*\.time\s*\{([^}]*)\}/m)?.[2] ?? "";
  assert.match(time, /font-weight:\s*var\(--w-clock\)/);
  assert.match(time, /font-variant-numeric:\s*tabular-nums/);
  assert.doesNotMatch(css, /\.time\s*\{[^}]*font-weight:\s*\d/);
});

test("without attention the header has no pill", () => {
  const app = appOf(hassOf());
  assert.deepEqual(right(app), ["cbtn", "wx", "time"]);
});

test("the Controls entry needs a controls page", () => {
  clearPages();
  stubPage("ambient");
  const app = appOf(hassOf());
  assert.deepEqual(right(app), ["wx", "time"]);
});

test("in the Dashboard the header is pill, switch, weather, time and the rail lists registered pages", () => {
  clearPages();
  stubPage("ambient"); stubPage("home"); stubPage("controls");
  stubPage("air", { switch: () => [{ sub: "now", label: "Now" }, { sub: "day", label: "Day" }] });
  const app = appOf(hassOf({ ui: "dashboard", page: "air", items: [CO2] }));
  assert.deepEqual(right(app), ["attn", "seg", "wx", "time"]);
  assert.deepEqual([...app.shadowRoot.querySelectorAll(".seg button")].map((b) => b.getAttribute("aria-pressed")), ["true", "false"]);
  const rail = [...app.shadowRoot.querySelectorAll(".rail button")].map((b) => b.dataset.page ?? "ambient");
  assert.deepEqual(rail, ["home", "controls", "air", "ambient"]);
  assert.ok($(app, '.rail [data-page="air"]').hasAttribute("aria-current"));
  assert.ok($(app, '.rail [data-page="air"]').classList.contains("dot"));
  assert.equal($(app, ".top h1").textContent, "air title");
  assert.equal($(app, ".top p").textContent, "air sentence");
});

test("a page without a switch shows none in the Dashboard", () => {
  const app = appOf(hassOf({ ui: "dashboard", page: "home" }));
  assert.deepEqual(right(app), ["wx", "time"]);
});

test("weather and time", () => {
  const app = appOf(hassOf());
  assert.equal($(app, ".wx").textContent.trim(), "−2°");
  assert.match($(app, ".time").textContent, /^\d\d:\d\d$/);
});

test("a tap anywhere in Ambient opens the Dashboard's Home", () => {
  const hass = hassOf();
  const app = appOf(hass);
  click($(app, ".stub-ambient"));
  assert.deepEqual(writes(hass), [["input_select.r_ui", "dashboard"], ["input_text.r_page", "home"]]);
  assert.equal($(app, ".stage").dataset.ui, "dashboard");
  assert.ok($(app, ".rail"));
  assert.ok($(app, ".stub-home"));
});

test("a tap on a card with data-go in Ambient goes to its page", () => {
  const hass = hassOf();
  const app = appOf(hass);
  click($(app, ".body .card"));
  assert.deepEqual(writes(hass), [["input_select.r_ui", "dashboard"], ["input_text.r_page", "air"]]);
  assert.ok($(app, ".stub-air"));
});

test("data-go in the Dashboard goes to its page", () => {
  const hass = hassOf({ ui: "dashboard", page: "home" });
  const app = appOf(hass);
  click($(app, ".body .card"));
  assert.deepEqual(writes(hass), [["input_text.r_page", "air"]]);
});

test("the Controls entry goes to controls", () => {
  const hass = hassOf();
  const app = appOf(hass);
  click($(app, ".cbtn"));
  assert.deepEqual(writes(hass), [["input_select.r_ui", "dashboard"], ["input_text.r_page", "controls"]]);
});

test("the rail goes to a page; its Ambient item goes back to Ambient", () => {
  const hass = hassOf({ ui: "dashboard", page: "home" });
  const app = appOf(hass);
  click($(app, '.rail [data-page="air"]'));
  click($(app, ".rail [data-ambient]"));
  assert.deepEqual(writes(hass), [["input_text.r_page", "air"], ["input_select.r_ui", "ambient"]]);
  assert.equal($(app, ".rail"), null);
});

test("the page switch writes page/sub", () => {
  clearPages();
  stubPage("home");
  stubPage("air", { switch: () => [{ sub: "now", label: "Now" }, { sub: "day", label: "Day" }] });
  const hass = hassOf({ ui: "dashboard", page: "air" });
  const app = appOf(hass);
  click(app.shadowRoot.querySelectorAll(".seg button")[1]);
  assert.deepEqual(writes(hass), [["input_text.r_page", "air/day"]]);
});

test("a pill with one item names it and goes to its page", () => {
  const hass = hassOf({ ui: "dashboard", page: "home", items: [CO2] });
  const app = appOf(hass);
  assert.equal($(app, ".attn span").textContent, "Office CO₂ 1240");
  click($(app, ".attn"));
  assert.deepEqual(writes(hass), [["input_text.r_page", "air"]]);
});

test("a pill with one sheet item opens its sheet", () => {
  registerSheet("warnings", { title: () => "Warnings", mount: (host) => { host.textContent = "warnings body"; return { entities: [], destroy() {} }; } });
  const hass = hassOf({ ui: "dashboard", page: "home", items: [WIND] });
  const app = appOf(hass);
  assert.equal($(app, ".attn span").textContent, "Wind warning");
  click($(app, ".attn"));
  assert.deepEqual(writes(hass), []);
  assert.equal($(app, ".sheet").dataset.sheet, "warnings");
  assert.match($(app, ".sheet .sb").textContent, /warnings body/);
});

test("an item whose sheet is not registered opens the list", () => {
  const app = appOf(hassOf({ ui: "dashboard", page: "home", items: [WIND] }));
  click($(app, ".attn"));
  assert.equal($(app, ".sheet").dataset.sheet, "attn");
});

test("a pill with two items reads many and opens the list", () => {
  const hass = hassOf({ ui: "dashboard", page: "home", items: [CO2, WIND] });
  const app = appOf(hass);
  assert.equal($(app, ".attn span").textContent, "2 alerts");
  click($(app, ".attn"));
  assert.equal($(app, ".sheet").dataset.sheet, "attn");
  assert.ok($(app, ".sheet").classList.contains("on"));
  // In the order it started: the wind first.
  const rows = [...app.shadowRoot.querySelectorAll(".sheet .wl b")].map((b) => b.textContent);
  assert.deepEqual(rows, ["Wind warning", "Office CO₂ 1240"]);
  click($(app, '.sheet [data-go="air"]'));
  assert.deepEqual(writes(hass), [["input_text.r_page", "air"]]);
  assert.ok(!$(app, ".sheet").classList.contains("on"));
});

test("the sheet closes with its close button", () => {
  const app = appOf(hassOf({ ui: "dashboard", page: "home", items: [CO2, WIND] }));
  click($(app, ".attn"));
  click($(app, ".sheet .x"));
  assert.ok(!$(app, ".sheet").classList.contains("on"));
});

test("the pill in Ambient opens the Dashboard and its page", () => {
  const hass = hassOf({ items: [CO2] });
  const app = appOf(hass);
  click($(app, ".attn"));
  assert.deepEqual(writes(hass), [["input_select.r_ui", "dashboard"], ["input_text.r_page", "air"]]);
});

test("unchanged entities do not re-render", () => {
  const hass = hassOf({ ui: "dashboard", page: "home", over: { "sensor.a": st("1"), "sensor.p": st("1") } });
  const app = appOf(hass);
  const log = pages.home;
  assert.equal(log.mounts, 1);
  app.hass = changed(hass, "sensor.unrelated", "2");
  assert.equal(log.widgetUpdates, 0);
  assert.equal(log.updates, 0);
  assert.equal(log.mounts, 1);
  app.hass = changed(app.hass, "sensor.a", "2");
  assert.equal(log.widgetUpdates, 1);
  assert.equal(log.updates, 0);
  app.hass = changed(app.hass, "sensor.p", "2");
  assert.equal(log.updates, 1);
  assert.equal(log.widgetUpdates, 1);
});

test("a new size updates every mounted page and widget, with the orientation in ctx", () => {
  let seen = null;
  clearPages();
  registerPage("ambient", { title: () => "", sentence: () => "", mount: (host, ctx) => ({ entities: [], update(c) { seen = c.size; }, destroy() {} }) });
  const app = appOf(hassOf());
  app.resize(820, 1180);
  assert.deepEqual(seen, { w: 820, h: 1180, orientation: "portrait" });
});

test("a page change destroys the old page and its widgets", () => {
  const hass = hassOf({ ui: "dashboard", page: "home" });
  const app = appOf(hass);
  app.hass = changed(hass, "input_text.r_page", "air");
  assert.equal(pages.home.destroys, 1);
  assert.ok($(app, ".stub-air"));
  assert.equal($(app, ".stub-home"), null);
});

test("app shows helpers-missing notice", () => {
  const hass = hassOf({ drop: ["input_select.r_ui", "input_text.r_page"] });
  const app = appOf(hass);
  const notice = $(app, ".notice");
  assert.ok(notice);
  assert.match(notice.textContent, /Ramka NG helpers are missing: deploy the package, then reload/);
  assert.match(notice.textContent, /input_select\.r_ui/);
  assert.equal($(app, ".stub-ambient"), null);
  click(notice);
  assert.deepEqual(writes(hass), []);
});

test("a long pill label is never cut: the pill shows its icon and the count", () => {
  const app = appOf(hassOf({ items: [{ ...CO2, vars: { room: "A very long room name ".repeat(6), value: 1240 } }] }));
  const css = app.shadowRoot.querySelector("style[data-app]").textContent;
  const rule = (sel) => css.match(new RegExp(`(^|\\})\\s*${sel.replace(/[.]/g, "\\.")}\\s*\\{([^}]*)\\}`, "m"))?.[2] ?? "";
  assert.match(rule(".attn"), /max-width:/);
  assert.match(rule(".attn .lbl"), /overflow:\s*hidden/);
  assert.match(rule(".attn .lbl"), /white-space:\s*nowrap/);
  assert.ok($(app, ".attn").hasAttribute("data-compact"));
  assert.equal($(app, ".attn .n").textContent, "1");
});

test("the card config's look picks the token set; sharp without one", () => {
  const plain = appOf(hassOf());
  assert.match(plain.shadowRoot.querySelector("style[data-tokens]").textContent, /--bg:\s*#0E0F11/);
  assert.equal(plain.shadowRoot.querySelector(".stage").dataset.look, "sharp");
  const editorial = appOf(hassOf(), { ...CONFIG, look: "editorial" });
  assert.match(editorial.shadowRoot.querySelector("style[data-tokens]").textContent, /--bg:\s*#101113/);
  assert.equal(editorial.shadowRoot.querySelector(".stage").dataset.look, "editorial");
  const warm = appOf(hassOf(), { ...CONFIG, look: "warm" });
  assert.match(warm.shadowRoot.querySelector("style[data-tokens]").textContent, /--bg:\s*#14110E/);
  assert.equal(warm.shadowRoot.querySelector(".stage").dataset.look, "warm");
  const odd = appOf(hassOf(), { ...CONFIG, look: "neon" });
  assert.equal(odd.shadowRoot.querySelector(".stage").dataset.look, "sharp");
});

test("the look: ?look= first, then the screen's look helper, then the config's look, then sharp", () => {
  const lookOn = (app) => app.shadowRoot.querySelector(".stage").dataset.look;
  const withHelper = (v) => hassOf({ over: { "input_select.r_look": st(v) } });
  assert.equal(lookOn(appOf(withHelper("warm"), { ...CONFIG, look: "editorial" })), "warm");
  assert.equal(lookOn(appOf(withHelper("unknown"), { ...CONFIG, look: "editorial" })), "editorial");
  assert.equal(lookOn(appOf(withHelper("unknown"))), "sharp");
  const before = window.location.href;
  try {
    window.history.replaceState(null, "", "/ramka-ng-en/wall?look=editorial");
    assert.equal(lookOn(appOf(withHelper("warm"), { ...CONFIG, look: "sharp" })), "editorial");
    window.history.replaceState(null, "", "/ramka-ng-en/wall?look=neon");
    assert.equal(lookOn(appOf(withHelper("warm"))), "warm");
  } finally { window.history.replaceState(null, "", before); }
  // A new helper value changes the look on the next hass.
  const app = appOf(withHelper("warm"));
  app.hass = withHelper("editorial");
  assert.equal(lookOn(app), "editorial");
});

test("theme, ui and placement and the font set the tokens", () => {
  const hass = hassOf({ over: { "input_select.r_theme": st("light"), "input_select.r_font": st("system") } });
  const app = appOf(hass, { ...CONFIG, look: "sharp" });
  const tokens = app.shadowRoot.querySelector("style[data-tokens]").textContent;
  assert.match(tokens, /--bg:\s*#EEF0F2/);
  assert.match(tokens, /--t-clock:\s*64px/);
  assert.match(tokens, /--font:\s*system-ui/);
});

test("toasts show and hide by key", () => {
  const app = appOf(hassOf());
  app.toast({ key: "wind", icon: "wind", text: "Awnings rolled in", sub: "wind 52 km/h" });
  app.toast({ key: "wind", icon: "wind", text: "Awnings rolled in", sub: "wind 60 km/h" });
  const toasts = app.shadowRoot.querySelectorAll(".toasts .toast");
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].textContent, /wind 60 km\/h/);
  app.toast({ key: "wind", hide: true });
  assert.equal(app.shadowRoot.querySelectorAll(".toasts .toast").length, 0);
});

test("the clock stops when the card leaves the page", () => {
  const app = appOf(hassOf());
  app.remove();
  assert.equal(app._tick, null);
});

test("the app registers Ambient, Home and Settings", () => {
  assert.ok(REAL.ambient && REAL.home && REAL.settings);
});

test("Home shows the screen's room in the Dashboard", () => {
  clearPages();
  registerPage("home", REAL.home);
  registerPage("settings", REAL.settings);
  const rooms = [{ id: "living", name: "Living room", temperature: "sensor.living_t", co2: "sensor.living_co2" },
    { id: "office", name: "Office", temperature: "sensor.office_t", co2: "sensor.office_co2" }];
  const hass = hassOf({ ui: "dashboard", page: "home", over: { "sensor.living_t": st("22.0"), "sensor.living_co2": st("642"),
    "sensor.office_t": st("21.4"), "sensor.office_co2": st("1240") } });
  hass.callWS = () => Promise.resolve({});
  const app = appOf(hass, { ...CONFIG, rooms, screen: { ...CONFIG.screen, placement: "near" } });
  assert.equal($(app, ".top h1").textContent, "Home");
  assert.equal($(app, ".top p").textContent, "Living room");
  const areas = [...app.shadowRoot.querySelectorAll(".body [data-area][data-widget]")].map((e) => e.dataset.widget);
  assert.deepEqual(areas, ["inside", "co2", "rooms"]);
  assert.deepEqual([...app.shadowRoot.querySelectorAll(".rail button")].map((b) => b.dataset.page), ["home", "settings"]);
});

test("a Settings choice shows at once in the app", () => {
  clearPages();
  registerPage("settings", REAL.settings);
  const hass = hassOf({ ui: "dashboard", page: "settings" });
  const app = appOf(hass, { ...CONFIG, look: "sharp" });
  click($(app, '[data-set="theme"] [data-v="light"]'));
  assert.deepEqual(writes(hass), [["input_select.r_theme", "light"]]);
  assert.equal($(app, '[data-set="theme"] [aria-pressed="true"]').dataset.v, "light");
  assert.match(app.shadowRoot.querySelector("style[data-tokens]").textContent, /--bg:\s*#EEF0F2/);
});

test("a detached app fires no refresh: Ambient's rotation stops", () => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  try {
    clearPages();
    registerPage("ambient", REAL.ambient);
    const hass = hassOf({ over: { "input_boolean.r_rot": st("on"), "input_text.r_rots": st("overview,air") } });
    const app = appOf(hass, { ...CONFIG, rooms: [{ id: "living", name: "Living room", temperature: "sensor.t" }] });
    let renders = 0;
    const real = app._render.bind(app);
    app._render = (...a) => { renders += 1; return real(...a); };
    mock.timers.tick(20000);
    assert.ok(renders > 0, "the rotation refreshes while attached");
    app.remove();
    renders = 0;
    mock.timers.tick(60000);
    assert.equal(renders, 0);
    assert.equal(app.shadowRoot.querySelector(".body").children.length, 0);
    document.body.append(app);
    assert.ok(app.shadowRoot.querySelector(".body .amb"), "a reconnected app mounts its page again");
    app.remove();
  } finally { mock.timers.reset(); }
});

// ---- Leaving the screen: the reload button and the frontend select (SPEC-072, "Switching") ----------

// An app on a recording location: history.pushState and location.reload.
function leaving(config) {
  const log = [];
  const push = window.history.pushState, reload = window.location.reload;
  window.history.pushState = (s, t, path) => log.push(["push", path]);
  window.location.reload = () => log.push(["reload"]);
  delete window.__ramkaAppReloadSeen;
  const restore = () => { window.history.pushState = push; window.location.reload = reload; delete window.__ramkaAppReloadSeen; };
  return { log, restore, config: { ...CONFIG, start_path: "/ramka-start-en/wall", ...config } };
}

test("a press of the reload button after the page's baseline goes to the start path and reloads", () => {
  const { log, restore, config } = leaving();
  try {
    const hass = hassOf({ over: { "input_button.r_reload": st("2026-12-07T10:00:00") } });
    const app = appOf(hass, config);
    assert.deepEqual(log, []);
    app.hass = changed(app.hass, "input_button.r_reload", "unavailable");
    app.hass = changed(app.hass, "input_button.r_reload", "unknown");
    assert.deepEqual(log, []);
    app.hass = changed(app.hass, "input_button.r_reload", "2026-12-07T10:05:00");
    assert.deepEqual(log, [["push", "/ramka-start-en/wall"], ["reload"]]);
    app.hass = changed(app.hass, "input_button.r_reload", "2026-12-07T10:06:00");
    assert.equal(log.length, 2, "it leaves once");
  } finally { restore(); }
});

test("the frontend select leaving ng goes to the start path; unknown and unavailable do not", () => {
  const { log, restore, config } = leaving({ helpers: { ...helpers, frontend: "input_select.r_front" } });
  try {
    const hass = hassOf({ over: { "input_select.r_front": st("ng"), "input_button.r_reload": st("2026-12-07T10:00:00") } });
    const app = appOf(hass, config);
    app.hass = changed(app.hass, "input_select.r_front", "unavailable");
    app.hass = changed(app.hass, "input_select.r_front", "ng");
    assert.deepEqual(log, []);
    app.hass = changed(app.hass, "input_select.r_front", "classic");
    assert.deepEqual(log, [["push", "/ramka-start-en/wall"], ["reload"]]);
  } finally { restore(); }
});

test("a page opened while the select is already classic stays (a preview); a reload button never seen does nothing", () => {
  const { log, restore, config } = leaving({ helpers: { ...helpers, frontend: "input_select.r_front" } });
  try {
    const app = appOf(hassOf({ over: { "input_select.r_front": st("classic") } }), config);
    app.hass = changed(app.hass, "sensor.unrelated", "5");
    assert.deepEqual(log, []);
  } finally { restore(); }
});

test("the host is as high as the screen less the header kiosk-mode leaves and the safe areas", () => {
  const app = appOf(hassOf());
  const css = app.shadowRoot.querySelector("style[data-app]").textContent;
  assert.match(css, /:host \{[^}]*height: var\(--ramka-height, calc\(100dvh - var\(--kiosk-header-height, var\(--header-height, 0px\)\)\s+- var\(--safe-area-inset-top, env\(safe-area-inset-top, 0px\)\) - var\(--safe-area-inset-bottom, /);
});

test("in the Dashboard a swipe left or right steps the page's views; up and down and one-view pages do nothing", () => {
  const steps = [];
  registerPage("home", { title: () => "h", sentence: () => "", views: () => 2, step: (d) => steps.push(d), mount: () => ({ entities: [] }) });
  const hass = hassOf({ ui: "dashboard", page: "home" });
  const app = appOf(hass);
  const stage = $(app, ".stage");
  const swipe = (from, to) => {
    for (const [type, [x, y]] of [["pointerdown", from], ["pointerup", to]]) {
      const ev = new (window.PointerEvent ?? window.MouseEvent)(type, { clientX: x, clientY: y, bubbles: true, composed: true });
      Object.defineProperty(ev, "pointerId", { value: 1, configurable: true });
      stage.dispatchEvent(ev);
    }
    click(stage);
  };
  swipe([300, 200], [200, 200]);
  swipe([200, 200], [300, 200]);
  swipe([200, 300], [200, 200]);
  assert.deepEqual(steps, [1, -1]);
  assert.deepEqual(writes(hass), []);                     // no tap, no navigation
  registerPage("home", { title: () => "h", sentence: () => "", mount: () => ({ entities: [] }) });
  swipe([300, 200], [200, 200]);
  assert.deepEqual(steps, [1, -1]);
});

// ---- This device: the screen remembered in localStorage (settings, "This device") -------------------

function deviceApp(stored, config = {}) {
  const log = [];
  const rs = window.history.replaceState;
  window.history.replaceState = (s, t, path) => log.push(["replace", path]);
  const onLoc = (e) => log.push(["location-changed", e.detail?.replace]);
  window.addEventListener("location-changed", onLoc);
  window.localStorage.removeItem("ramka-ng-device-screen:en");
  if (stored != null) window.localStorage.setItem("ramka-ng-device-screen:en", stored);
  const restore = () => { window.history.replaceState = rs; window.removeEventListener("location-changed", onLoc); window.localStorage.removeItem("ramka-ng-device-screen:en"); };
  return { log, restore, config: { ...CONFIG, start_path: "/ramka-start-en/wall", ...config } };
}

test("a screen remembered on this device is opened once, in this dashboard", () => {
  const { log, restore, config } = deviceApp("ipad");
  try {
    window.history.pushState(null, "", "/ramka-ng-en/wall");
    const app = appOf(hassOf(), config);
    assert.deepEqual(log, [["replace", "/ramka-ng-en/ipad"], ["location-changed", true]]);
    app.hass = hassOf();
    assert.equal(log.length, 2, "once per load");
  } finally { restore(); }
});

test("nothing is opened for this screen's own id, a bad id, a missing start_path or nothing stored", () => {
  for (const [stored, over] of [["wall", {}], ["../x", {}], ["ipad", { start_path: undefined }], [null, {}]]) {
    const { log, restore, config } = deviceApp(stored, over);
    try { window.history.pushState(null, "", "/ramka-ng-en/wall"); appOf(hassOf(), config); assert.deepEqual(log, [], String(stored)); } finally { restore(); }
  }
});

test("a remembered id that is no screen of this dashboard is cleared, not followed", () => {
  const { log, restore, config } = deviceApp("gone", { screens: ["wall", "ipad"] });
  try {
    window.history.pushState(null, "", "/ramka-ng-en/wall");
    appOf(hassOf(), config);
    assert.deepEqual(log, []);
    assert.equal(window.localStorage.getItem("ramka-ng-device-screen:en"), null);
  } finally { restore(); }
});

test("a remembered id listed in screens is opened", () => {
  const { log, restore, config } = deviceApp("ipad", { screens: ["wall", "ipad"] });
  try {
    window.history.pushState(null, "", "/ramka-ng-en/wall");
    appOf(hassOf(), config);
    assert.deepEqual(log[0], ["replace", "/ramka-ng-en/ipad"]);
  } finally { restore(); }
});

test("?screen=here keeps the screen in the URL although another is remembered", () => {
  const { log, restore, config } = deviceApp("ipad", { screens: ["wall", "ipad"] });
  try {
    window.history.pushState(null, "", "/ramka-ng-en/wall?screen=here");
    appOf(hassOf(), config);
    assert.deepEqual(log, []);
    assert.equal(window.localStorage.getItem("ramka-ng-device-screen:en"), "ipad", "the memory stays");
  } finally { restore(); }
});

test("a page entity's change leaves the header and the rail markup alone", () => {
  const app = appOf(hassOf({ ui: "dashboard", page: "home" }));
  const top = $(app, ".top h1"), rail = $(app, ".rail");
  app.hass = changed(app._hass, "sensor.p", "2");
  assert.equal($(app, ".top h1"), top);
  assert.equal($(app, ".rail"), rail);
});

test("the notices strings: loaded for the hub's kinds_index, again when it changes, and drawn once they arrive", async () => {
  clearStrings();
  const real = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (u) => { fetched.push(String(u)); return { ok: true, json: async () => ({ ramka: {} }) }; };
  try {
    const config = { ...CONFIG, notices: "sensor.domosenso_notices", notices_respond: "script.domosenso_notice_respond",
      notices_strings: "/local/domosenso/notices/<lang>.json" };
    const hub = (index) => st(0, { notices: [], dropped: [], kinds_index: index });
    const hass = hassOf({ over: { "sensor.domosenso_notices": hub(7) } });
    const app = appOf(hass, config);
    const before = pages.ambient.updates;
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(fetched, ["/local/domosenso/notices/en.json?v=7"]);
    assert.ok(pages.ambient.updates > before, "drawn again once the strings arrive");
    const ctxOf = (h) => makeContext({ hass: h, config, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } });
    assert.equal(hubMode(ctxOf(hass)), true);
    app.hass = changed(hass, "input_text.r_page", "home");
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(fetched.length, 1, "the same index: no new fetch");
    const next = { ...hass, states: { ...hass.states, "sensor.domosenso_notices": hub(8) } };
    app.hass = next;
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(fetched.slice(1), ["/local/domosenso/notices/en.json?v=8"]);
    app.hass = hassOf();                                   // no hub: nothing fetched
    assert.equal(fetched.length, 2);
  } finally {
    globalThis.fetch = real;
    clearStrings();
  }
});

// Hub mode (SPEC-078): the hub's notices with the catalog's strings (testing/fixture-*).
const HUB_CONFIG = { ...CONFIG, notices: "sensor.domosenso_notices", notices_respond: "script.domosenso_notice_respond",
  notices_strings: "/local/domosenso/notices/<lang>.json" };
const hubState = (notices) => st(notices.filter((n) => !n.hub.hidden).length, { component: "notices", notices, dropped: [], kinds_index: NOTICES_INDEX });
async function hubApp(notices, { ui = "dashboard", page = "home", items = [], strings = NOTICES_EN } = {}) {
  clearStrings();
  globalThis.fetch = async () => ({ ok: true, json: async () => strings });
  const hass = hassOf({ ui, page, items, over: { "sensor.domosenso_notices": hubState(notices) } });
  const app = appOf(hass, HUB_CONFIG);
  await new Promise((r) => setTimeout(r, 0));
  return { app, hass };
}
const ACTIVE = NOTICES.filter((n) => !n.hub.hidden && n.hub.attention !== "silent");
const NOT_ACTIVE = NOTICES.filter((n) => n.hub.hidden || n.hub.attention === "silent");

test("the pill and the rail dots come from the hub in hub mode", async () => {
  stubPage("climate");
  stubPage("plants");
  // The attention sensor's own item is not drawn while the hub leads.
  const { app, hass } = await hubApp(NOTICES, { items: [WIND] });
  assert.equal($(app, ".attn .lbl").textContent, "2 alerts");
  const dots = [...app.shadowRoot.querySelectorAll(".rail .dot")].map((b) => b.dataset.page).sort();
  assert.deepEqual(dots, ["air", "climate"], "the pages of the active notices' first open actions; not the hidden plant's");
  click($(app, ".attn"));
  assert.equal($(app, ".sheet").dataset.sheet, "attn");
  assert.ok($(app, '.sheet [data-part="active"]'));
  assert.deepEqual(writes(hass), []);
  // One routine notice opens the centre first.
  const one = await hubApp([ACTIVE[0], ...NOT_ACTIVE]);
  assert.equal($(one.app, ".attn .lbl").textContent, "Living room CO₂ 1240");
  click($(one.app, ".attn"));
  assert.equal($(one.app, ".sheet").dataset.sheet, "attn");
  click($(one.app, ".sheet .nl [data-go]"));
  assert.deepEqual(writes(one.hass), [["input_text.r_page", "air"]]);
});

test("hub mode: a legacy item whose owner has no producer here is counted beside the hub's notices", async () => {
  // The strings without climate-air: the legacy CO2 item stays; the legacy weather item does not (weather is there).
  const { "climate-air": _, ...noAir } = NOTICES_EN;
  const { app } = await hubApp([WIND_N], { items: [CO2, WIND], strings: noAir });
  assert.equal($(app, ".attn .lbl").textContent, "2 alerts");
  click($(app, ".attn"));
  assert.deepEqual([...app.shadowRoot.querySelectorAll('.sheet [data-part="active"] .wl')].map((l) => l.dataset.key), ["weather.wind", "air_office"]);
  assert.equal($(app, '.sheet .wl[data-key="air_office"] [data-respond]'), null, "a legacy line: no Later or Dismiss");
  app.remove();
  const all = await hubApp([WIND_N], { items: [CO2, WIND] });
  assert.equal($(all.app, ".attn .lbl").textContent, "Wind 64 km/h", "every owner present: the hub only");
  all.app.remove();
});

test("without a hub the header's markup is today's", () => {
  const top = (app) => $(app, ".top").innerHTML.replace(/<b class="time">[^<]*<\/b>/, '<b class="time"></b>');
  for (const config of [CONFIG, HUB_CONFIG]) {        // no notices key; the key but no hub entity
    for (const [name, ui, items] of [["dash2", "dashboard", [CO2, WIND]], ["dash1", "dashboard", [CO2]], ["dash0", "dashboard", []], ["amb2", "ambient", [CO2, WIND]]]) {
      const app = appOf(hassOf({ ui, items }), config);
      assert.equal(top(app), LEGACY_SNAPSHOT[name], `${name}, notices key ${!!config.notices}`);
      if (name === "dash2") {
        app._openSheet("attn");
        // The card's name and its place in the keyboard's order came later.
        assert.equal($(app, ".sheet").innerHTML.replace(/ tabindex="-1" aria-label="[^"]*"/, ""), LEGACY_SNAPSHOT.sheet);
      }
      app.remove();
    }
  }
});

test("the Dashboard bell opens the centre even with a pill or no notices, never in Ambient", async () => {
  const quiet = await hubApp(NOT_ACTIVE);
  assert.equal($(quiet.app, ".attn"), null);
  const bell = $(quiet.app, ".top [data-centre]");
  assert.ok(bell, "the bell");
  assert.equal(bell.getAttribute("aria-label"), "Notices");
  click(bell);
  assert.equal($(quiet.app, ".sheet").dataset.sheet, "attn");
  assert.ok($(quiet.app, '.sheet [data-part="hidden"]'));
  quiet.app.remove();
  const withPill = await hubApp(NOTICES);
  click($(withPill.app, ".top [data-centre]"));
  assert.equal($(withPill.app, ".sheet").dataset.sheet, "attn");
  withPill.app.remove();
  const ambient = await hubApp(NOT_ACTIVE, { ui: "ambient" });
  assert.equal($(ambient.app, ".top [data-centre]"), null, "never in Ambient");
  ambient.app.remove();
  const none = await hubApp([]);
  click($(none.app, ".top [data-centre]"));
  assert.match($(none.app, ".sheet").textContent, /Nothing needs attention/);
  none.app.remove();
  assert.equal($(appOf(hassOf({ ui: "dashboard" }), HUB_CONFIG), ".top [data-centre]"), null, "legacy mode");
});

test("the header updates when the hub entity changes", async () => {
  const { app, hass } = await hubApp(NOTICES);
  assert.equal($(app, ".attn .lbl").textContent, "2 alerts");
  app.hass = { ...hass, states: { ...hass.states, "sensor.domosenso_notices": hubState([ACTIVE[1], ...NOT_ACTIVE]) } };
  assert.equal($(app, ".attn .lbl").textContent, "Wind 64 km/h");
  app.hass = { ...hass, states: { ...hass.states, "sensor.domosenso_notices": hubState(NOT_ACTIVE) } };
  assert.equal($(app, ".attn"), null);
  assert.ok($(app, ".top [data-centre]"));
});

// SPEC-078: "The sheet `warnings`, which both weather kinds open". A weather notice opens
// {page: climate, sheet: warnings}.
const warningsStub = () => registerSheet("warnings", { title: () => "Warnings", mount: (host) => { host.textContent = "warnings body"; return { entities: [], destroy() {} }; } });
const WIND_N = ACTIVE.find((n) => n.id === "weather.wind");
const CO2_N = ACTIVE.find((n) => n.id.startsWith("climate-air."));

test("a weather notice with Climate available goes to Climate and opens the warnings over it, from the pill and the centre", async () => {
  stubPage("climate");
  warningsStub();
  const { app, hass } = await hubApp([WIND_N]);
  click($(app, ".attn"));
  assert.equal($(app, ".sheet").dataset.sheet, "attn");
  click($(app, ".sheet .nl [data-open]"));
  assert.deepEqual(writes(hass), [["input_text.r_page", "climate"]]);
  assert.equal($(app, ".sheet").dataset.sheet, "warnings");
  app.remove();
  const many = await hubApp(NOTICES);
  click($(many.app, ".attn"));
  const button = $(many.app, '.sheet .wl[data-key="weather.wind"] .btn[data-go]');
  assert.equal(button.textContent, "Show Climate");
  click(button);
  assert.deepEqual(writes(many.hass), [["input_text.r_page", "climate"]]);
  assert.equal($(many.app, ".sheet").dataset.sheet, "warnings");
});

test("a weather notice without the Climate page (no climate rooms) opens the warnings alone", async () => {
  warningsStub();                                            // no climate page registered or available
  const { app, hass } = await hubApp([WIND_N]);
  click($(app, ".attn"));
  assert.equal($(app, ".sheet").dataset.sheet, "attn");
  click($(app, ".sheet .nl [data-open]"));
  assert.deepEqual(writes(hass), []);
  assert.equal($(app, ".sheet").dataset.sheet, "warnings");
  app.remove();
  const many = await hubApp(NOTICES);
  click($(many.app, ".attn"));
  const button = $(many.app, '.sheet .wl[data-key="weather.wind"] .btn[data-open]');
  assert.equal(button.textContent, "Details");
  assert.equal(button.dataset.go, undefined);
  click(button);
  assert.deepEqual(writes(many.hass), []);
  assert.equal($(many.app, ".sheet").dataset.sheet, "warnings");
});

test("a notice whose page is not available and that has no sheet: no Show button; alone in the pill it opens the centre", async () => {
  const lost = { ...CO2_N, actions: [{ id: "open", type: "open", page: "status" }] };   // status not registered
  const { app, hass } = await hubApp([lost]);
  click($(app, ".attn"));
  assert.deepEqual(writes(hass), []);
  assert.equal($(app, ".sheet").dataset.sheet, "attn");
  assert.equal($(app, `.sheet .wl[data-key="${lost.id}"] .btn[data-go], .sheet .wl[data-key="${lost.id}"] .btn[data-open]`), null);
  assert.ok($(app, `.sheet .wl[data-key="${lost.id}"] [data-respond]`), "its responses stay");
});

test("the centre's title follows the mode when it flips while the sheet is open", async () => {
  clearStrings();
  let release;
  globalThis.fetch = () => new Promise((r) => { release = () => r({ ok: true, json: async () => NOTICES_EN }); });
  const app = appOf(hassOf({ ui: "dashboard", items: [CO2, WIND], over: { "sensor.domosenso_notices": hubState(NOTICES) } }), HUB_CONFIG);
  click($(app, ".attn"));
  assert.equal($(app, ".sheet .sh b").textContent, "Needs attention");
  assert.equal($(app, ".sheet .sh span").textContent, "in the order it started");
  release();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal($(app, ".sheet").dataset.sheet, "attn");
  assert.equal($(app, ".sheet .sh b").textContent, "Notices");
  assert.equal($(app, ".sheet .sh span").textContent, "");
  assert.ok($(app, '.sheet [data-part="active"]'));
});

test("air choices survive Ambient only within the selecting app and connection", () => {
  const hass = { ...hassOf({ ui: "dashboard", page: "air" }), connection: {}, user: { id: "a" } };
  const app = appOf(hass);
  app._ctxNow.airSelection.station = "desk";
  app.hass = changed(hass, helpers.page, "air/24h");
  app.hass = changed(hass, helpers.ui, "ambient");
  app.hass = hass;
  assert.equal(app._ctxNow.airSelection.station, "desk");
  assert.equal(appOf(hass)._ctxNow.airSelection.station, undefined);
  app.hass = { ...hass, connection: {} };
  assert.equal(app._ctxNow.airSelection.station, undefined);
});

test("a corrected unit restores the same air source without a reload", () => {
  clearPages(); registerPage("air", REAL.air);
  const cfg = {...CONFIG,air:{rooms:[{room:"office",label:"Office",tiles:[{name:"CO₂",entity:"sensor.office_co2"}]}]}};
  const hass=hassOf({ui:"dashboard",page:"air",over:{"sensor.office_co2":st("800",{unit_of_measurement:"ppb"})}});
  const app=appOf(hass,cfg);
  const visible=()=>app.shadowRoot.querySelector(".air-rooms")?.shadowRoot.querySelector(".aroom")?.hidden===false;
  assert.equal(visible(),false);
  app.hass={...hass,states:{...hass.states,"sensor.office_co2":st("800",{unit_of_measurement:"ppm"})}};
  assert.equal(visible(),true);
  app.remove();
});

test("the dashboard's language wins over the user's profile, on the page and for the cards it hosts", () => {
  let got = null;
  registerPage("home", { title: (c) => c.t("ng.rail.energy"), mount: (_host, c) => { got = c; return { update(n) { got = n; } }; } });
  const el = document.createElement("ramka-app");
  el.setConfig({ ...CONFIG, lang: "pl" });
  document.body.append(el);
  const hass = { ...hassOf({ ui: "dashboard" }), locale: { language: "en", time_format: "24" } };
  el.hass = hass;
  assert.equal(got.lang, "pl");
  assert.equal(got.t("ng.rail.energy"), "Energia");
  assert.deepEqual(got.hass.locale, { language: "pl", time_format: "24" });
  assert.equal(got.hass.states, hass.states);
  assert.equal(hass.locale.language, "en", "Home Assistant's own object is not touched");
  el.remove();
});

test("a local screen: two devices do not turn each other's page", () => {
  window.localStorage.clear();
  const hass = hassOf({ ui: "dashboard", page: "home" });
  const app = appOf(hass, { ...CONFIG, local: true });
  app._go("air");
  assert.deepEqual(hass.calls, []);
  app.hass = changed(hass, "input_text.r_page", "controls");
  assert.ok($(app, ".stub-air"), "the page this device opened stays");
});

test("a local screen returns to Ambient by itself, later after a touch, never once it is gone", () => {
  window.localStorage.clear();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const app = appOf(hassOf({ over: { "input_select.r_back": st("60") } }), { ...CONFIG, local: true });
    const ui = () => $(app, ".stage").dataset.ui;
    assert.equal(ui(), "dashboard");
    mock.timers.tick(50000);
    $(app, ".stage").dispatchEvent(new window.Event("pointerdown", { bubbles: true, composed: true }));
    mock.timers.tick(50000);
    assert.equal(ui(), "dashboard", "a touch starts the minute again");
    mock.timers.tick(10001);
    assert.equal(ui(), "ambient");
    app._store.setUi(app._hass, "dashboard"); app._render(app._hass);
    app.remove();
    mock.timers.tick(120000);
    assert.equal(app._store.read(app._hass).ui, "dashboard");
  } finally { mock.timers.reset(); }
});

test("a device that remembered its screen before also starts with Ramka from now on", () => {
  const { restore, config } = deviceApp("wall");
  window.localStorage.removeItem("defaultPanel");
  try {
    window.history.pushState(null, "", "/ramka-ng-en/wall");
    appOf(hassOf(), config);
    assert.equal(window.localStorage.getItem("defaultPanel"), '"ramka-ng-en"');
  } finally { restore(); window.localStorage.removeItem("defaultPanel"); }
});

test("a removed screen also gives back where Home Assistant starts, unless that is another dashboard", () => {
  for (const [start, left] of [["ramka-ng-en", null], ["lovelace", '"lovelace"']]) {
    const { restore, config } = deviceApp("gone", { screens: ["wall", "ipad"] });
    window.localStorage.setItem("defaultPanel", JSON.stringify(start));
    try {
      window.history.pushState(null, "", "/ramka-ng-en/wall");
      appOf(hassOf(), config);
      assert.equal(window.localStorage.getItem("defaultPanel"), left);
    } finally { restore(); window.localStorage.removeItem("defaultPanel"); }
  }
});

test("a local screen that is never to return stays on the Dashboard, also when that is chosen while the time runs", () => {
  window.localStorage.clear();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const app = appOf(hassOf({ over: { "input_select.r_back": st("60") } }), { ...CONFIG, local: true });
    mock.timers.tick(30000);
    app._ctxNow.setOption("back", "off");
    app.hass = { ...app._hass };
    mock.timers.tick(3600000);
    assert.equal($(app, ".stage").dataset.ui, "dashboard");
    app.remove();
  } finally { mock.timers.reset(); window.localStorage.clear(); }
});

test("a local screen set to return when back on its stand returns after a minute: it has no stand", () => {
  window.localStorage.clear();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const app = appOf(hassOf({ over: { "input_select.r_back": st("stand") } }), { ...CONFIG, local: true });
    mock.timers.tick(60001);
    assert.equal($(app, ".stage").dataset.ui, "ambient");
    app.remove();
  } finally { mock.timers.reset(); }
});

test("appliances: one rail entry; a second room makes it the whole home, whose row leads to the rooms", async () => {
  registerPage("appliances", REAL.appliances);
  const machine = (id, kind, area, order) => st("running", { component: "appliances", id, kind, area, area_name: area, order });
  const one = { "sensor.appliances_washer": machine("washer", "washer", "bath", 1) };
  const dish = { "sensor.appliances_dishwasher": machine("dishwasher", "dishwasher", "kitchen", 2) };
  const hass = hassOf({ ui: "dashboard", page: "appliances", over: one });
  const app = document.createElement("ramka-app");
  app.setConfig({ ...CONFIG, appliances_page: true });
  document.body.append(app);
  app.hass = hass;
  const entries = () => [...app.shadowRoot.querySelectorAll('.rail [data-page="appliances"]')];
  const cards = () => [...app.shadowRoot.querySelectorAll("[data-machine]")].map((c) => c.dataset.machine);
  assert.deepEqual([entries().map((b) => b.dataset.sub), cards()], [["bath"], ["washer"]]);
  app.hass = { ...hass, states: { ...hass.states, ...dish } };
  assert.deepEqual([entries().map((b) => b.dataset.sub), cards()], [[undefined], ["washer", "dishwasher"]]);
  app.shadowRoot.querySelector('.apr [data-view="kitchen"]').click();
  assert.deepEqual([cards(), entries().map((b) => b.getAttribute("aria-current"))], [["dishwasher"], ["page"]]);
  app.shadowRoot.querySelector('.apr [data-view="whole-home"]').click();
  assert.deepEqual(cards(), ["washer", "dishwasher"]);
  app.hass = { ...hass, states: { ...hass.states } };
  assert.deepEqual([entries().map((b) => b.dataset.sub), cards()], [["bath"], ["washer"]]);
  app.remove();
});

test("a new number beside the title leaves the header as it is, so that the focus and a press survive it", () => {
  registerPage("appliances", REAL.appliances);
  const watts = (v) => st(v, { unit_of_measurement: "W" }), machine = (id, area, order) => st("running", { component: "appliances", id, kind: "washer", area, area_name: area, order });
  const hass = hassOf({ ui: "dashboard", page: "appliances", over: { "sensor.appliances_a": machine("a", "bath", 1), "sensor.appliances_b": machine("b", "kitchen", 2), "sensor.energy_home_power": watts(500), "sensor.energy_meter_area_kitchen_power": watts(200) } });
  const app = document.createElement("ramka-app"), $ = (s) => app.shadowRoot.querySelector(s), say = (v) => { app.hass = { ...hass, states: { ...hass.states, "sensor.energy_home_power": watts(v) } }; };
  app.setConfig({ ...CONFIG, appliances_page: true, energy_page: true, devices_page: true });
  document.body.append(app);
  app.hass = hass;
  const figure = $(".fig"), title = $("h1"), unit = $(".fig i");
  assert.match(figure.textContent, /500/);
  say(501);
  assert.match($(".fig").textContent, /501/);
  assert.match($(".fig").getAttribute("aria-label"), /501/);
  assert.deepEqual([$(".fig") === figure, $("h1") === title, $(".fig i") === unit], [true, true, true]);
  $('.apr [data-view="kitchen"]').click();        // another room: another title, another number
  assert.match($(".fig").textContent, /200/);
  say("unavailable");
  $('.apr [data-view="whole-home"]').click();
  assert.equal($(".fig").textContent, "—");
  say(7);
  assert.match($(".fig").textContent, /7/);
  app.remove();
});
test("the dedicated Android Home sends Back to Ambient and detached cards stop listening", () => {
  const app = appOf(hassOf({ ui: "dashboard", page: "air" }));
  const back = () => window.dispatchEvent(new window.Event("domosenso-frame-back"));
  back();
  assert.equal($(app, ".stage").dataset.ui, "ambient");
  back();
  assert.equal($(app, ".stage").dataset.ui, "ambient");
  app.remove();
  back();
  assert.equal(app._shown.ui, undefined);
});
