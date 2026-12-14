import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import "./testing/dom-env.mjs";
import "./corner-taps-card.js";

afterEach(() => {
  mock.timers.reset();
  const page = window.__cornerTapsPage;
  if (page) {
    for (const el of page.els) el.remove();
    page.card && page.card._lowerShield();
  }
  for (const el of [...document.body.children]) el.remove();
  delete window.__cornerTapsPage;
  delete window.__cornerTapsReloadSeen;
});

const MODE = "input_select.ramka_mode";

function makeCard(config, state = "ambient", extra = {}) {
  const card = document.createElement("corner-taps-card");
  card.setConfig(config);
  const calls = [];
  const hass = { states: { [MODE]: { state }, ...extra }, callService: (domain, service, data) => calls.push([domain, service, data]) };
  card.hass = hass;
  return { card, calls, hass };
}

const fire = (type, props = {}) => {
  const ev = new window.Event(type, { bubbles: true, cancelable: true });
  Object.assign(ev, props);
  document.dispatchEvent(ev);
  return ev;
};
const swipe = (dy, dx = 0) => {
  fire("touchstart", { changedTouches: [{ clientX: 300, clientY: 400 }] });
  fire("touchend", { changedTouches: [{ clientX: 300 + dx, clientY: 400 + dy }] });
};

const TAP = { entity: MODE, states: ["ambient", "controls"], script: "script.ramka_show_controls" };

test("an opted-in section of floating cards is marked outside the card's shadow boundary", () => {
  const section = document.createElement("div");
  section.className = "section";
  const viewSection = document.createElement("hui-section");
  section.append(viewSection);
  const root = viewSection.attachShadow({ mode: "open" });
  const { card } = makeCard({ floating_section: true });
  root.append(card);
  document.body.append(section);
  assert.ok(section.classList.contains("ramka-floating-section"));
});

test("a corner target exists per configured side, sized by `size`, and the card hides itself", () => {
  const { card } = makeCard({ left: "/lovelace/0", right: "/dashboard-ramka/ramka?disable_km", size: 60 });
  assert.equal(window.__cornerTapsPage.els.length, 2);
  assert.equal(document.body.children.length, 2);
  const [left, right] = window.__cornerTapsPage.els;
  assert.equal(left.style.left, "0px");
  assert.equal(right.style.right, "0px");
  assert.equal(left.style.width, "60px");
  card.connectedCallback();
  assert.equal(card.hidden, true);
  assert.deepEqual(card.getGridOptions(), { columns: "full", rows: 1 });
});

test("only the configured sides get a target; the default size is 72 px", () => {
  makeCard({ left: "/lovelace/0" });
  assert.equal(window.__cornerTapsPage.els.length, 1);
  assert.equal(window.__cornerTapsPage.els[0].style.width, "72px");
});

test("a tap runs the script while the entity is in one of the listed states", () => {
  const { calls } = makeCard({ tap: TAP });
  fire("click");
  assert.deepEqual(calls, [["script", "ramka_show_controls", {}]]);
});

test("a tap on an element that keeps its own taps (data-own-tap) runs nothing, even inside a shadow root", () => {
  const { calls } = makeCard({ tap: TAP });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = '<div class="layers"><button data-own-tap><span>Light</span></button></div><p>plan</p>';
  root.querySelector("span").dispatchEvent(new window.Event("click", { bubbles: true, composed: true, cancelable: true }));
  assert.deepEqual(calls, [], "the chip's tap is the chip's");
  root.querySelector("p").dispatchEvent(new window.Event("click", { bubbles: true, composed: true, cancelable: true }));
  assert.deepEqual(calls, [["script", "ramka_show_controls", {}]], "anywhere else still goes back");
});

test("a tap does nothing while the entity is in another state", () => {
  const { calls } = makeCard({ tap: TAP }, "other");
  fire("click");
  assert.deepEqual(calls, []);
});

test("one listener per page: a second instance does not make a tap run twice", () => {
  const first = makeCard({ tap: TAP });
  const second = makeCard({ tap: TAP });
  fire("click");
  assert.equal(first.calls.length + second.calls.length, 1);
  assert.equal(second.calls.length, 1, "the instance fed hass last handles it");
});

test("taps are limited to one per second", () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const { calls } = makeCard({ tap: TAP });
  fire("click");
  mock.timers.tick(500);
  fire("click");
  assert.equal(calls.length, 1);
  mock.timers.tick(600);
  fire("click");
  assert.equal(calls.length, 2);
});

test("a vertical swipe runs the rule's up or down script; short or horizontal ones do not", () => {
  const rule = { conditions: [{ entity: MODE, states: ["controls"] }], up: "script.ramka_up", down: "script.ramka_down" };
  const { calls } = makeCard({ swipe: rule }, "controls");
  swipe(-120);
  assert.deepEqual(calls.pop(), ["script", "ramka_up", {}]);
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 5000 });
  swipe(120);
  assert.deepEqual(calls.pop(), ["script", "ramka_down", {}]);
  mock.timers.tick(5000);
  swipe(-40);
  swipe(-100, 100);
  assert.deepEqual(calls, []);
});

test("controls stop page scroll before a vertical swipe reaches the navigation threshold", () => {
  const controls = { entity: MODE, states: ["controls"], prevent_vertical_scroll: true,
    up: "script.ramka_up", down: "script.ramka_down" };
  const calendar = { entity: MODE, states: ["calendar"], up: "script.ramka_up" };
  const { card, calls, hass } = makeCard({ swipe: [controls, calendar] }, "controls");
  const move = (x, y) => fire("touchmove", { changedTouches: [{ clientX: x, clientY: y }] });
  fire("touchstart", { changedTouches: [{ clientX: 300, clientY: 400 }] });
  assert.equal(move(300, 398).defaultPrevented, false, "tap jitter is ignored");
  assert.equal(move(313, 398).defaultPrevented, false, "horizontal motion keeps its native behavior");
  assert.equal(move(302, 388).defaultPrevented, true);
  assert.deepEqual(calls, [], "only releasing a complete swipe navigates");
  fire("touchend", { changedTouches: [{ clientX: 300, clientY: 280 }] });
  assert.deepEqual(calls, [["script", "ramka_up", {}]]);
  fire("touchstart", { changedTouches: [{ clientX: 300, clientY: 400 }] });
  assert.equal(move(300, 414).defaultPrevented, true);
  card.hass = { ...hass, states: { [MODE]: { state: "calendar" } } };
  fire("touchstart", { changedTouches: [{ clientX: 300, clientY: 400 }] });
  assert.equal(move(300, 388).defaultPrevented, false, "other views can still scroll");
});

test("a dashboard with a similar URL keeps its normal scroll", () => {
  const original = window.location.href;
  try {
    window.history.replaceState(null, "", "/dashboard-ramka/ramka");
    makeCard({ swipe: { entity: MODE, states: ["controls"], prevent_vertical_scroll: true,
      up: "script.ramka_up" } }, "controls");
    window.history.replaceState(null, "", "/dashboard-ramka-other/home");
    fire("touchstart", { changedTouches: [{ clientX: 300, clientY: 400 }] });
    const motion = fire("touchmove", { changedTouches: [{ clientX: 300, clientY: 388 }] });
    assert.equal(motion.defaultPrevented, false);
  } finally {
    window.history.replaceState(null, "", original);
  }
});

test("holding before a drag scrolls overflowing controls without leaving the view", (t) => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const scroller = { scrollHeight: 900, clientHeight: 720 };
  t.mock.getter(document, "scrollingElement", () => scroller);
  const { calls } = makeCard({ swipe: { entity: MODE, states: ["controls"],
    prevent_vertical_scroll: true, up: "script.ramka_up" } }, "controls");

  fire("touchstart", { changedTouches: [{ clientX: 300, clientY: 400 }] });
  mock.timers.tick(350);
  const move = fire("touchmove", { changedTouches: [{ clientX: 300, clientY: 390 }] });
  assert.equal(move.defaultPrevented, false);
  fire("touchend", { changedTouches: [{ clientX: 300, clientY: 280 }] });
  assert.deepEqual(calls, []);

  fire("touchstart", { changedTouches: [{ clientX: 300, clientY: 400 }] });
  const flick = fire("touchmove", { changedTouches: [{ clientX: 300, clientY: 390 }] });
  assert.equal(flick.defaultPrevented, true);
  mock.timers.tick(350);
  const continued = fire("touchmove", { changedTouches: [{ clientX: 300, clientY: 330 }] });
  assert.equal(continued.defaultPrevented, true);
  fire("touchend", { changedTouches: [{ clientX: 300, clientY: 280 }] });
  assert.deepEqual(calls, [["script", "ramka_up", {}]]);
});

test("unmarked nested panes keep their own vertical touch scrolling", (t) => {
  const { calls } = makeCard({ swipe: { entity: MODE, states: ["controls"],
    prevent_vertical_scroll: true, up: "script.ramka_up" } }, "controls");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = '<section style="overflow-y: auto"><p>Details</p></section>';
  const scroller = root.querySelector("section");
  t.mock.getter(scroller, "clientHeight", () => 200);
  t.mock.getter(scroller, "scrollHeight", () => 500);
  const at = (type, y, x = 300, cancelable = true) => {
    const ev = new window.Event(type, { bubbles: true, composed: true, cancelable });
    ev.changedTouches = [{ clientX: x, clientY: y }];
    scroller.querySelector("p").dispatchEvent(ev);
    return ev;
  };
  at("touchstart", 400);
  assert.equal(at("touchmove", 385).defaultPrevented, false);
  at("touchend", 260);
  assert.deepEqual(calls, []);

  at("touchstart", 400);
  assert.equal(at("touchmove", 385, 315).defaultPrevented, false, "a diagonal start can scroll");
  at("touchmove", 290, 305, false);
  at("touchend", 260, 305, false);
  assert.deepEqual(calls, [], "the pane can keep scrolling after the browser takes over");
});

test("a drag that starts on an element scrolling on its own (data-own-swipe) is no swipe", () => {
  const rule = { conditions: [{ entity: MODE, states: ["controls"] }],
    prevent_vertical_scroll: true, up: "script.ramka_up" };
  const { calls } = makeCard({ swipe: rule }, "controls");
  const host = document.createElement("div");
  host.setAttribute("data-own-swipe", "");
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = "<ul><li>a warning</li></ul>";
  const li = root.querySelector("li");
  const at = (type, y) => {
    const ev = new window.Event(type, { bubbles: true, composed: true, cancelable: true });
    ev.changedTouches = [{ clientX: 300, clientY: y }];
    li.dispatchEvent(ev);
    return ev;
  };
  at("touchstart", 400);
  assert.equal(at("touchmove", 385).defaultPrevented, false);
  at("touchend", 260);
  assert.deepEqual(calls, []);
  swipe(-120);
  assert.deepEqual(calls, [["script", "ramka_up", {}]]);
});

test("a horizontal swipe runs the rule's left or right script; diagonal or rule-less ones nothing", () => {
  const rule = { conditions: [{ entity: MODE, states: ["ambient"] }], up: "script.ramka_up", left: "script.ramka_next", right: "script.ramka_prev" };
  const { calls } = makeCard({ swipe: rule });
  swipe(10, -150);
  assert.deepEqual(calls.pop(), ["script", "ramka_next", {}]);
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 5000 });
  swipe(-20, 150);
  assert.deepEqual(calls.pop(), ["script", "ramka_prev", {}]);
  mock.timers.tick(5000);
  swipe(-90, 100);   // neither 1.5 times more across than along
  swipe(0, 60);      // too short
  assert.deepEqual(calls, []);
  const { calls: none } = makeCard({ swipe: { conditions: [{ entity: MODE, states: ["ambient"] }], up: "script.ramka_up" } });
  mock.timers.tick(5000);
  swipe(0, -150);
  assert.deepEqual(none, []);
});

const PAUSED = "input_boolean.ramka_paused";
const PAUSE = { entity: PAUSED, conditions: [{ entity: MODE, states: ["ambient"] }], pause: "script.ramka_pause", resume: "script.ramka_resume" };

test("the pause corner sits bottom right while its conditions hold, and its play button only while paused", () => {
  const { card, hass } = makeCard({ pause: PAUSE, size: 60 }, "ambient", { [PAUSED]: { state: "off" } });
  const el = window.__cornerTapsPage.pause;
  assert.equal(el.style.bottom, "0px");
  assert.equal(el.style.right, "0px");
  assert.equal(el.style.width, "60px");
  assert.equal(el.style.display, "flex");
  assert.equal(el.firstElementChild.style.visibility, "hidden");
  card.hass = { ...hass, states: { ...hass.states, [PAUSED]: { state: "on" } } };
  assert.equal(el.firstElementChild.style.visibility, "visible");
  card.hass = { ...hass, states: { [MODE]: { state: "controls" }, [PAUSED]: { state: "on" } } };
  assert.equal(el.style.display, "none");
});

test("a tap on the pause corner pauses, or resumes while paused, and never opens the controls", () => {
  const { card, calls, hass } = makeCard({ pause: PAUSE, tap: TAP }, "ambient", { [PAUSED]: { state: "off" } });
  const el = window.__cornerTapsPage.pause;
  el.click();
  assert.deepEqual(calls, [["script", "ramka_pause", {}]]);
  card.hass = { ...hass, states: { ...hass.states, [PAUSED]: { state: "on" } } };
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 5000 });
  el.firstElementChild.dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.deepEqual(calls, [["script", "ramka_pause", {}], ["script", "ramka_resume", {}]]);
});

test("the first swipe rule whose conditions hold wins", () => {
  const rules = [
    { conditions: [{ entity: MODE, states: ["controls"] }], up: "script.ramka_a" },
    { conditions: [{ entity: MODE, states: ["ambient"] }], up: "script.ramka_b" },
  ];
  const { calls } = makeCard({ swipe: rules }, "ambient");
  swipe(-120);
  assert.deepEqual(calls, [["script", "ramka_b", {}]]);
});

test("a tap that opens the controls raises a shield, lifted shield_ms after the entity reaches `shows`", () => {
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000_000 });
  const { card, hass } = makeCard({ tap: { ...TAP, shows: "controls", shield_ms: 700 } });
  fire("click");
  assert.equal(document.body.children.length, 1, "shield raised");
  hass.states[MODE] = { state: "controls" };
  card.hass = { ...hass };
  mock.timers.tick(699);
  assert.equal(document.body.children.length, 1);
  mock.timers.tick(2);
  assert.equal(document.body.children.length, 0, "shield lifted");
});

test("the shield lifts by itself after 3 s if the entity never reaches `shows`", () => {
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000_000 });
  makeCard({ tap: { ...TAP, shows: "controls" } });
  fire("click");
  assert.equal(document.body.children.length, 1);
  mock.timers.tick(3001);
  assert.equal(document.body.children.length, 0);
});

test("the reload button reloads only on a change after the page's baseline state", () => {
  const reloads = [];
  window.location.reload = () => reloads.push(1);
  // The state when the page loads is the baseline.
  const { card, hass } = makeCard({ reload: "input_button.ramka_reload" }, "ambient",
    { "input_button.ramka_reload": { state: "2026-10-20T10:00:00" } });
  card.hass = { ...hass };
  assert.equal(reloads.length, 0);
  hass.states["input_button.ramka_reload"] = { state: "unavailable" };
  card.hass = { ...hass };
  assert.equal(reloads.length, 0);
  hass.states["input_button.ramka_reload"] = { state: "2026-10-20T10:05:00" };
  card.hass = { ...hass };
  assert.equal(reloads.length, 1);
});

test("with reload_path a press goes to that path first (a Ramka NG start page), then reloads", () => {
  const log = [];
  const push = window.history.pushState;
  window.history.pushState = (s, t, path) => log.push(["push", path]);
  window.location.reload = () => log.push(["reload"]);
  delete window.__cornerTapsReloadSeen;
  try {
    const { card, hass } = makeCard({ reload: "input_button.ramka_reload", reload_path: "/ramka-start-en/wall" }, "ambient",
      { "input_button.ramka_reload": { state: "2026-12-07T10:00:00" } });
    assert.deepEqual(log, []);
    hass.states["input_button.ramka_reload"] = { state: "2026-12-07T10:05:00" };
    card.hass = { ...hass };
    assert.deepEqual(log, [["push", "/ramka-start-en/wall"], ["reload"]]);
  } finally { window.history.pushState = push; delete window.__cornerTapsReloadSeen; }
});

// ---- The ambient top zone (SPEC-083) ---------------------------------------------------------------
const ZONE = { entity: MODE, states: ["ambient"] };
const zoneProp = () => document.documentElement.style.getPropertyValue("--ramka-zone-h");
const titleEl = () => window.__cornerTapsPage?.title;
// Home Assistant's chain down to the sections view, each step in the one before's shadow root.
function fakeView() {
  const chain = ["home-assistant", "home-assistant-main", "ha-panel-lovelace", "hui-root", "hui-sections-view"];
  let parent = document.body, view;
  for (const tag of chain) {
    const el = document.createElement(tag);
    parent.append(el);
    el.attachShadow({ mode: "open" });
    parent = el.shadowRoot;
    view = el;
  }
  return view;
}
const zoneReset = async () => {
  const { setZone, publishZoneTitle, holdZoneLeft } = await import("./lib/ramka-zone.js");
  setZone(false);
  delete window.__ramkaZone;
  return { publishZoneTitle, holdZoneLeft };
};

test("the zone exists while its mode holds: --ramka-zone-h on the page, the view marked, in one step", async () => {
  await zoneReset();
  const view = fakeView();
  mock.timers.enable({ apis: ["setTimeout"] });
  const { card, hass } = makeCard({ padding: 8, zone: ZONE }, "ambient");
  card.connectedCallback();
  assert.equal(zoneProp(), "48px");
  assert.equal(view.hasAttribute("data-ramka-zone"), true);
  const css = view.shadowRoot.querySelector("#ramka-tight").textContent.replace(/\s+/g, " ");
  // The top padding follows the property; the gestures section floats out of the grid only in the zone.
  assert.ok(css.includes(".container { padding: calc(8px + var(--ramka-zone-h, 0px)) 0 8px !important;"), css);
  assert.ok(css.includes(":host([data-ramka-zone]) .section.ramka-gestures-section { position: absolute; inset: 0 0 auto; height: 0; }"), css);
  for (const state of ["controls", "calendar", "off"]) {
    hass.states[MODE] = { state };
    card.hass = { ...hass };
    assert.deepEqual([zoneProp(), view.hasAttribute("data-ramka-zone")], ["", false], state);
  }
  hass.states[MODE] = { state: "ambient" };
  card.hass = { ...hass };
  assert.deepEqual([zoneProp(), view.hasAttribute("data-ramka-zone")], ["48px", true]);
});

test("without `zone` there is no zone (the preview dashboard, other dashboards): padding as before", async () => {
  await zoneReset();
  const view = fakeView();
  const { card } = makeCard({ padding: 8 }, "ambient");
  card.connectedCallback();
  assert.equal(zoneProp(), "");
  assert.equal(view.hasAttribute("data-ramka-zone"), false);
  const css = view.shadowRoot.querySelector("#ramka-tight").textContent.replace(/\s+/g, " ");
  assert.ok(css.includes(".container { padding: 8px 0 !important;"), css);
  assert.ok(!css.includes("ramka-zone"), css);
  assert.equal(titleEl(), undefined);
});

test("the gestures section is marked, outside the card's shadow boundary", async () => {
  await zoneReset();
  const section = document.createElement("div");
  section.className = "section";
  const viewSection = document.createElement("hui-section");
  section.append(viewSection);
  const root = viewSection.attachShadow({ mode: "open" });
  const { card } = makeCard({ zone: ZONE });
  root.append(card);
  document.body.append(section);
  assert.ok(section.classList.contains("ramka-gestures-section"));
  assert.ok(!section.classList.contains("ramka-floating-section"));
});

test("the quiet title: top left of the zone, one line, not interactive; the last card's text", async () => {
  const { publishZoneTitle, holdZoneLeft } = await zoneReset();
  const { card, hass } = makeCard({ zone: ZONE }, "ambient");
  const el = titleEl();
  assert.ok(el, "drawn by the card, once per page");
  for (const [k, v] of Object.entries({ position: "fixed", top: "var(--ramka-zone-y, 0px)", left: "calc(var(--ramka-zone-x, 0px) + 16px)",
    height: "48px", lineHeight: "48px", maxWidth: "calc(var(--ramka-zone-w, 100vw) / 2 - 32px)", pointerEvents: "none", whiteSpace: "nowrap",
    overflow: "hidden", textOverflow: "ellipsis", fontSize: "18px", zIndex: "7" })) assert.equal(el.style[k], v, k);
  assert.equal(el.style.display, "none", "no title yet");
  el.getBoundingClientRect = () => ({ left: 16, right: 220, top: 0, bottom: 48, width: 204, height: 48 });
  publishZoneTitle("Sunday 13 December <b>x</b>", {});
  assert.equal(el.textContent, "Sunday 13 December <b>x</b>", "text, never markup");
  assert.equal(el.style.display, "block");
  assert.equal(document.documentElement.style.getPropertyValue("--ramka-zone-title-end"), "220px", "where the weather banner starts");
  // The weather banner shares the left half: the title stays, capped at 40 % of the half.
  const banner = {};
  holdZoneLeft(banner, true);
  assert.equal(el.style.display, "block");
  assert.equal(el.style.maxWidth, "calc((var(--ramka-zone-w, 100vw) / 2 - 32px) * 0.4)");
  holdZoneLeft(banner, false);
  assert.equal(el.style.maxWidth, "calc(var(--ramka-zone-w, 100vw) / 2 - 32px)");
  // The text is written only when it changes.
  let writes = 0;
  let proto = Object.getPrototypeOf(el), desc;
  while (proto && !(desc = Object.getOwnPropertyDescriptor(proto, "textContent"))) proto = Object.getPrototypeOf(proto);
  Object.defineProperty(el, "textContent", { configurable: true, get: () => desc.get.call(el), set: (v) => { writes++; desc.set.call(el, v); } });
  card.hass = { ...hass };
  window.dispatchEvent(new Event("domosenso-ramka-zone"));
  assert.equal(writes, 0, "no rewrite of the same text");
  delete el.textContent;
  // A notice banner covers the zone: the title hides under it, and comes back after.
  const { coverZone } = await import("./lib/ramka-zone.js");
  const notices = {};
  coverZone(notices, true);
  assert.equal(el.style.display, "none", "hidden while the notice banner shows");
  coverZone(notices, false);
  assert.equal(el.style.display, "block");
  // No zone (the controls): no title, no title edge.
  hass.states[MODE] = { state: "controls" };
  card.hass = { ...hass };
  assert.equal(el.style.display, "none");
  assert.equal(document.documentElement.style.getPropertyValue("--ramka-zone-title-end"), "");
});

test("the zone's box: measured from the view when the zone turns on and on resize, cleared with it", async () => {
  await zoneReset();
  const view = fakeView();
  view.getBoundingClientRect = () => ({ left: 256, top: 56, right: 1100, bottom: 720, width: 844, height: 664 });
  const root = document.documentElement.style;
  const { card, hass } = makeCard({ zone: ZONE }, "ambient");
  try {
    assert.deepEqual(["x", "y", "w"].map((k) => root.getPropertyValue(`--ramka-zone-${k}`)), ["256px", "56px", "844px"]);
    let reads = 0;
    view.getBoundingClientRect = () => { reads++; return { left: 0, top: 0, right: 1100, bottom: 720, width: 1100, height: 720 }; };
    // The title too: neither its width nor its box is read per hass update (its ResizeObserver does that).
    const { publishZoneTitle } = await import("./lib/ramka-zone.js");
    const owner = {};
    publishZoneTitle("Kitchen", owner);
    const el = titleEl();
    el.getBoundingClientRect = () => { reads++; return { left: 272, right: 400, top: 56, bottom: 104, width: 128, height: 48 }; };
    Object.defineProperty(el, "offsetWidth", { configurable: true, get: () => { reads++; return 128; } });
    for (let i = 0; i < 5; i++) card.hass = { ...hass };
    assert.equal(reads, 0, "a hass update reads no layout");
    publishZoneTitle(null, owner);
    reads = 0;
    // A navigation can move the view only vertically (Home Assistant's header appears): placed again.
    view.getBoundingClientRect = () => ({ left: 256, top: 0, right: 1100, bottom: 720, width: 844, height: 720 });
    const frames = [];
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = (cb) => frames.push(cb);
    try {
      window.dispatchEvent(new Event("location-changed"));
      assert.equal(root.getPropertyValue("--ramka-zone-y"), "0px", "re-measured on location-changed");
      // Home Assistant renders the header after the event: the next frame measures again.
      view.getBoundingClientRect = () => ({ left: 256, top: 56, right: 1100, bottom: 720, width: 844, height: 664 });
      frames.splice(0).forEach((cb) => cb());
      assert.equal(root.getPropertyValue("--ramka-zone-y"), "56px", "and again in the next frame");
    } finally { window.requestAnimationFrame = raf; }
    view.getBoundingClientRect = () => { reads++; return { left: 0, top: 0, right: 1100, bottom: 720, width: 1100, height: 720 }; };
    window.dispatchEvent(new Event("resize"));
    assert.equal(root.getPropertyValue("--ramka-zone-x"), "0px");
    hass.states[MODE] = { state: "controls" };
    card.hass = { ...hass };
    assert.equal(root.getPropertyValue("--ramka-zone-x"), "");
  } finally { view.closest?.("home-assistant"); document.querySelector("home-assistant")?.remove(); }
});

test("a rebuilt card whose config lost zone takes the zone away; zone without padding keeps HA's padding off the zone", async () => {
  await zoneReset();
  const view = fakeView();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { card } = makeCard({ zone: ZONE }, "ambient");
    card.connectedCallback();
    const css = view.shadowRoot.querySelector("#ramka-tight").textContent;
    assert.match(css, /:host\(\[data-ramka-zone\]\) \.container \{ padding-top: calc\(8px \+ var\(--ramka-zone-h, 0px\)\) !important; \}/);
    assert.doesNotMatch(css.replace(/:host\(\[data-ramka-zone\]\) \.container/g, ""), /\.container/);
    assert.equal(zoneProp(), "48px");
    const { card: rebuilt } = makeCard({}, "ambient");
    assert.equal(zoneProp(), "", "the property goes");
    assert.equal(view.hasAttribute("data-ramka-zone"), false, "and the mark");
    void rebuilt;
  } finally { mock.timers.reset(); document.querySelector("home-assistant")?.remove(); }
});

test("leaving the dashboard ends the zone", async () => {
  await zoneReset();
  const { card } = makeCard({ zone: ZONE }, "ambient");
  assert.equal(zoneProp(), "48px");
  const path = window.location.pathname;
  window.history.pushState(null, "", "/lovelace/0");
  window.dispatchEvent(new Event("location-changed"));
  try {
    assert.equal(zoneProp(), "");
    card.hass = { ...card._hass };
    assert.equal(zoneProp(), "");
  } finally {
    window.history.pushState(null, "", path);
    window.dispatchEvent(new Event("location-changed"));
  }
  assert.equal(zoneProp(), "48px");
});
