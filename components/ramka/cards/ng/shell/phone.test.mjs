import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { clearPages, registerPage } from "./pages.js";
import { formOf, makeContext } from "../core/context.js";
import { barOf, railHtml } from "./rail.js";
import { strip, unstrip } from "./strip.js";
import { roomsIn } from "../widgets/appliance-rooms.js";
import "../ramka-app.js";

const PHONE = { w: 390, h: 707 }, SIDE = { w: 750, h: 313 }, WALL = { w: 1180, h: 820 };
const ALL = ["home", "controls", "climate", "air", "energy", "appliances", "music", "plants", "ambient", "settings"];
const st = (state, attributes = {}) => ({ state: String(state), attributes });
const helpers = Object.fromEntries(["ui", "page", "placement", "back", "approach", "rotate", "rotation", "hidden", "theme", "font", "look"].map((k) => [k, `input_text.r_${k}`]));
const CONFIG = { prefix: "r", lang: "en", local: true, screen: { id: "wall", placement: "near" }, helpers };
const hassOf = (over = {}) => ({ language: "en", callService() {}, states: { "input_text.r_ui": st("dashboard"), "input_text.r_page": st("home"), "input_text.r_placement": st("near"), "input_text.r_back": st("60"),
  "input_text.r_approach": st("home"), "input_text.r_rotate": st("off"), "input_text.r_rotation": st(""), "input_text.r_hidden": st(""), "input_text.r_theme": st("dark"), "input_text.r_font": st("geist"), "input_text.r_look": st(""), ...over } });
const page = (id, more = {}) => registerPage(id, { title: () => id, sentence: () => `${id} is fine`, mount: () => ({ entities: [], update() {}, destroy() {} }), ...more });
const appOf = (size, config = CONFIG) => { const app = document.createElement("ramka-app"); app.setConfig(config); document.body.append(app); app.resize(size.w, size.h); app.hass = hassOf(); return app; };
const $ = (app, s) => app.shadowRoot.querySelector(s), $$ = (app, s) => [...app.shadowRoot.querySelectorAll(s)];
const ctxOf = (size, over = {}) => Object.assign(makeContext({ hass: { language: "en", states: {} }, config: {}, navigate() {}, size }), over);

beforeEach(() => { clearPages(); ALL.forEach((id) => page(id)); document.body.replaceChildren(); window.localStorage.clear(); });
after(() => { document.body.replaceChildren(); clearPages(); });

test("a phone is narrow, or low and not wide; a tablet is neither, also beside the sidebar", () => {
  for (const s of [[599, 900], [390, 707], [360, 660], [750, 313], [932, 430]]) assert.equal(formOf({ w: s[0], h: s[1] }), "phone", s.join("x"));
  for (const s of [[600, 900], [1280, 800], [1100, 640], [820, 1180], [853, 477], [960, 400], [1024, 420], [744, 1077]]) assert.equal(formOf({ w: s[0], h: s[1] }), "wall", s.join("x"));
});

test("the menu has four pages and More, and together they hold every page once", () => {
  const { bar, more } = barOf(ctxOf(PHONE));
  assert.deepEqual(bar, ["home", "climate", "energy", "appliances"]);
  assert.deepEqual([...bar, ...more].sort(), [...ALL].sort());
  clearPages(); ["home", "energy", "music", "settings"].forEach((id) => page(id));
  assert.deepEqual(barOf(ctxOf(PHONE)), { bar: ["home", "energy", "music", "settings"], more: [] }, "what fits needs no More");
});

test("More is the current one on its pages and has their dots", () => {
  const html = (current, dots, routineDots) => railHtml(ctxOf(PHONE), { current, dots: new Set(dots), routineDots: new Set(routineDots) }).match(/<button data-more[^>]*>/)[0];
  assert.match(html("music", []), /aria-current/);
  assert.doesNotMatch(html("home", ["climate"]), /aria-current|dot/);
  assert.match(html("home", ["air"], ["air"]), /class="dot routine"/);
  assert.match(html("home", ["air", "plants"], ["air"]), /class="dot"/);
});

test("More opens the other pages, and one tap there goes to the page and closes it", () => {
  const app = appOf(PHONE);
  assert.equal($(app, ".stage").dataset.form, "phone");
  $(app, "[data-more]").click();
  assert.deepEqual($$(app, ".sheet.on .pages button").map((b) => b.dataset.page ?? "ambient"), ["controls", "air", "music", "plants", "ambient", "settings"]);
  $(app, '.pages [data-page="music"]').click();
  assert.equal($(app, "h1").textContent, "music");
  assert.equal($(app, ".sheet.on"), null);
  $(app, "[data-more]").click(); $(app, ".pages [data-ambient]").click();
  assert.equal($(app, ".stage").dataset.ui, "ambient");
});

test("a tablet keeps its whole menu, and turning into a phone and back changes only the form", () => {
  const app = appOf(WALL), before = $(app, ".side").innerHTML;
  assert.equal($(app, "[data-more]"), null);
  app.resize(PHONE.w, PHONE.h);
  assert.ok($(app, "[data-more]") && $(app, ".stage").hasAttribute("data-upright"));
  app.resize(SIDE.w, SIDE.h);
  assert.ok($(app, "[data-more]") && !$(app, ".stage").hasAttribute("data-upright"));
  app.resize(WALL.w, WALL.h);
  assert.equal($(app, ".side").innerHTML, before);
});

test("a phone does not go back to Ambient by itself, unless that was chosen on it; a tablet does", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const phone = appOf(PHONE);
    assert.equal(phone._ctxNow.settings.back, "off", "Settings shows what holds");
    mock.timers.tick(3600000);
    assert.equal($(phone, ".stage").dataset.ui, "dashboard");
    phone._ctxNow.setOption("back", "30");
    mock.timers.tick(30001);
    assert.equal($(phone, ".stage").dataset.ui, "ambient");
    phone.remove(); window.localStorage.clear();
    const wall = appOf(WALL);
    mock.timers.tick(60001);
    assert.equal($(wall, ".stage").dataset.ui, "ambient");
    wall.remove();
  } finally { mock.timers.reset(); }
});

test("a sheet has a name, takes the keyboard, and Escape closes it", () => {
  const app = appOf(PHONE);
  $(app, "[data-more]").click();
  const card = $(app, ".sheet .card");
  assert.equal(card.getAttribute("aria-label"), "More");
  assert.equal(app.shadowRoot.activeElement, card);
  card.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal($(app, ".sheet.on"), null);
});

test("a row of choices brings the chosen one into sight once, then stays where it was moved", () => {
  // As in the header, where all under .top is written anew with a reading.
  const top = document.createElement("header"), write = () => { top.innerHTML = `<div class="right"><div class="seg"><button aria-pressed="false">a</button><button aria-pressed="true">b</button></div></div>`; return top.querySelector(".seg"); };
  document.body.append(top);
  const lay = (el) => { Object.defineProperties(el, { clientWidth: { value: 300, configurable: true }, scrollWidth: { value: 900, configurable: true } });
    el.getBoundingClientRect = () => ({ left: 0, width: 300 }); el.querySelector('[aria-pressed="true"]').getBoundingClientRect = () => ({ left: 600 - el.scrollLeft, width: 100 }); return el; };
  const el = lay(write());
  strip(el, "energy/b", top);
  assert.equal(el.scrollLeft, 500);
  assert.ok(el.hasAttribute("data-before") && el.hasAttribute("data-after"));
  el.scrollLeft = 40; el.dispatchEvent(new window.Event("scroll"));
  const anew = lay(write());
  strip(anew, "energy/b", top);
  assert.equal(anew.scrollLeft, 40, "a header written anew keeps the row's place");
  strip(anew, "energy/c", top);
  assert.equal(anew.scrollLeft, 500, "another choice is looked for");
  unstrip(anew);
  assert.ok(!anew.hasAttribute("data-strip") && anew.scrollLeft === 0);
});

test("a row that gets narrower finds its choice again, unless somebody has moved it", () => {
  const was = globalThis.ResizeObserver; let resized;
  globalThis.ResizeObserver = class { constructor(f) { resized = f; } observe() {} disconnect() {} };
  try {
    const el = document.createElement("div"); let width = 300;
    el.innerHTML = `<button aria-pressed="true">b</button>`; document.body.append(el);
    el.getBoundingClientRect = () => ({ left: 0, width });
    el.firstChild.getBoundingClientRect = () => ({ left: 600 - el.scrollLeft, width: 100 });
    strip(el, "b");
    assert.equal(el.scrollLeft, 500);
    width = 200; resized();
    assert.equal(el.scrollLeft, 550);
    el.scrollLeft = 40; el.dispatchEvent(new window.Event("scroll"));
    width = 300; resized();
    assert.equal(el.scrollLeft, 40);
  } finally { globalThis.ResizeObserver = was; }
});

test("the focus goes back to what opened the sheet, on the tablet too", () => {
  for (const size of [PHONE, WALL]) {
    const app = appOf(size), opener = document.createElement("button");
    $(app, ".body").append(opener); opener.focus();
    app._openSheet("attn");
    assert.ok(app.shadowRoot.activeElement?.matches(".card"));
    $(app, ".sheet .x").click();
    assert.equal(app.shadowRoot.activeElement, opener);
    app.remove();
  }
});

test("Tab reaches what is no button, and leaves out what is closed", () => {
  const app = appOf(PHONE);
  $(app, "[data-more]").click();
  const sb = $(app, ".sheet .sb"), card = $(app, ".sheet .card");
  sb.insertAdjacentHTML("beforeend", "<details><summary tabindex=0>week</summary><p><button>in it</button></p></details>");
  const tab = () => { const e = new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }); app.shadowRoot.activeElement.dispatchEvent(e); return e.defaultPrevented; };
  [...sb.querySelectorAll(".pages button")].at(-1).focus();
  assert.equal(tab(), false, "the last button is not the end");
  card.querySelector("summary").focus();
  assert.equal(tab(), true);
  assert.ok(app.shadowRoot.activeElement.matches(".x"));
});

test("More closes when the screen is no phone any more, and is not rebuilt by a reading that changes nothing", () => {
  const app = appOf(PHONE);
  $(app, "[data-more]").click();
  const first = $(app, ".pages button");
  app._render(app._hass, { force: true });
  assert.equal($(app, ".pages button"), first);
  app.resize(WALL.w, WALL.h);
  assert.equal($(app, ".sheet.on"), null);
});

test("who types keeps the form when the keyboard takes the height", () => {
  const app = appOf({ w: 853, h: 477 }), input = document.createElement("input");
  assert.equal($(app, ".stage").dataset.form, "wall");
  $(app, ".body").append(input); input.focus();
  app.resize(853, 220);
  assert.equal($(app, ".stage").dataset.form, "wall");
  input.blur(); app.resize(853, 221);
  assert.equal($(app, ".stage").dataset.form, "phone");
});

test("the tablet's room buttons still share their rows", () => {
  assert.equal(roomsIn(Array.from({ length: 9 }, (_, i) => ({ name: `Long room name ${i}`, said: "Running" })), 700).rows > 1, true);
});

test("a widget has the phone's form in the dashboard only, and follows the size", () => {
  const app = appOf(PHONE), el = document.createElement("div"), ctx = (size, ui) => Object.assign(ctxOf(size), { ui });
  app._ctxNow = null;
  const w = app._mountWidget({ mount: () => ({ entities: [], update() {}, destroy() {} }) }, el, {}, ctx(PHONE, "dashboard"));
  assert.equal(el.dataset.form, "phone");
  w.update(ctx(PHONE, "ambient")); assert.equal(el.dataset.form, undefined);
  w.update(ctx(PHONE, "dashboard")); assert.equal(el.dataset.form, "phone");
  w.update(ctx(WALL, "dashboard")); assert.equal(el.dataset.form, undefined);
  w.destroy();
});
