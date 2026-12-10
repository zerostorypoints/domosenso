import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demoHass, hostOf } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { clearPages, hasPage, registerPage, pageOf } from "../shell/pages.js";
import { PHOTOS, captionFolders, stepPhoto, nextEvent, clearIndexes } from "./photos.js";

const st = (state, attributes = {}) => ({ state: String(state), attributes });
const PHOTOS_CFG = { image: "image.r_photo", series: "sensor.r_series", path: "input_text.r_photo", albums: "sensor.r_albums", index: "/idx.json", caption_levels: "input_select.r_levels" };
const CONFIG = { prefix: "r", photos: PHOTOS_CFG, helpers: { rotate: "input_boolean.r_rotate" } };
const SERIES = ["Albums/2025-07-12 Summer by the sea/a.jpg", "Albums/2025-07-12 Summer by the sea/b.jpg", "Albums/2025-07-12 Summer by the sea/c.jpg"];

function hassOf(over = {}, log = {}) {
  const h = demoHass({
    "sensor.r_series": st(1, { photos: SERIES, index: 1 }),
    "input_text.r_photo": st(SERIES[1]),
    "sensor.r_albums": st("2", { all: false, chosen: ["Holidays", "Family"] }),
    "input_select.r_levels": st("1"),
    ...over,
  });
  log.calls = [];
  h.callService = (d, s, data) => { log.calls.push([d, s, data]); return Promise.resolve(); };
  h.callApi = (m, p, data) => { log.calls.push([m, p, data]); return Promise.resolve(); };
  return h;
}
function ctxOf(hass, extra = {}) {
  return Object.assign(makeContext({ hass, config: CONFIG, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } }), { ui: "dashboard", settings: { rotate: true }, ...extra });
}

beforeEach(() => { clearIndexes(); clearPages(); registerPage("photos", PHOTOS); });

test("registered only with an image source", () => {
  assert.ok(hasPage("photos", ctxOf(hassOf())));
  const bare = makeContext({ hass: hassOf(), config: { photos: {} }, navigate() {}, openSheet() {}, size: { w: 1, h: 1 } });
  assert.equal(hasPage("photos", bare), false);
  assert.equal(hasPage("photos", makeContext({ hass: hassOf(), config: {}, navigate() {}, openSheet() {}, size: { w: 1, h: 1 } })), false);
});

test("the page shows the photo, caption, date, position and series dots", () => {
  const ctx = ctxOf(hassOf());
  const host = hostOf();
  const h = PHOTOS.mount(host, ctx, {});
  assert.equal(host.querySelector("img").getAttribute("src"), "http://ha.local/api/image_proxy/image.r_photo?token=x&v=2026-12-06T20%3A00%3A00");
  assert.equal(host.querySelector("[data-ev]").textContent, "Summer by the sea");
  assert.match(host.querySelector("[data-date]").textContent, /Saturday.*12 July 2025/);
  assert.equal(host.querySelectorAll(".ph-dots i").length, 3);
  assert.equal(host.querySelector(".ph-dots i.on"), host.querySelectorAll(".ph-dots i")[1]);
  assert.equal(PHOTOS.sentence(ctx), "Summer by the sea, photo 2 of 3");
  assert.equal(PHOTOS.views(ctx), 3);
  assert.deepEqual(h.entities, ["image.r_photo", "input_text.r_photo", "sensor.r_series", "input_select.r_levels", "input_boolean.r_rotate"]);
  h.destroy();
});

test("the photo fills the page: no side column, no albums, no coming-up list; two round icon buttons on the photo", () => {
  for (const size of [{ w: 1180, h: 820 }, { w: 820, h: 1180 }]) {
    const host = hostOf();
    const h = PHOTOS.mount(host, ctxOf(hassOf(), { size: { ...size, orientation: size.w > size.h ? "landscape" : "portrait" } }), {});
    const ph = host.querySelector(".ph");
    assert.deepEqual([...ph.children].map((e) => e.className.split(" ")[0]), ["pf", "pf", "shade", "ph-empty", "ph-cap", "ph-acts"]);
    // each layer the photo whole over its blurred copy
    assert.deepEqual([...ph.querySelectorAll(".pf")[0].children].map((e) => e.className), ["pf-bg", "pf-fg"]);
    assert.equal(host.querySelector(".ph-side, .ph-albums"), null);
    assert.equal(host.textContent.includes("Holidays") || host.textContent.includes("Coming up"), false);
    const buttons = [...host.querySelectorAll(".ph-acts button")];
    assert.deepEqual(buttons.map((b) => b.dataset.do), ["stay", "next"]);
    assert.deepEqual(buttons.map((b) => b.getAttribute("aria-label")), ["Stay here", "Next event"]);
    assert.ok(buttons.every((b) => b.textContent.trim() === "" && b.querySelector("svg")));
    // the caption holds the title, the date and the dots, over the photo bottom left
    assert.ok(host.querySelector(".ph-cap .ph-dots") && host.querySelector(".ph-cap [data-ev]") && host.querySelector(".ph-cap [data-date]"));
    h.destroy();
  }
});

test("[hidden] wins over a rule's display, so the empty placeholder never covers the photo", () => {
  const host = hostOf();
  const h = PHOTOS.mount(host, ctxOf(hassOf()), {});
  const css = host.querySelector("style").textContent;
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/);
  assert.match(css, /\.ph-empty\s*\{[^}]*display:\s*grid/);   // the rule [hidden] has to beat
  assert.equal(host.querySelector(".ph-empty").hidden, true);
  assert.equal(getComputedStyle(host.querySelector(".ph-empty")).display, "none");
  assert.ok(host.querySelector(".pf.on"));
  assert.match(css, /\.pf-fg \{[^}]*object-fit: contain;/);
  assert.doesNotMatch(css, /object-fit: cover;[^}]*opacity/);
  h.destroy();
});

test("captionFolders names the last folders", () => {
  assert.equal(captionFolders("Trips/Italy/Rome", "2"), "Italy › Rome");
  assert.equal(captionFolders("Trips/Italy/Rome", "all"), "Trips › Italy › Rome");
  assert.equal(captionFolders("Trips/Italy/Rome", "1"), "Rome");
});

test("a step runs script.<prefix>_ng_photo_step, which the kiosk user may run; no event through the admin API", async () => {
  const log = {};
  await stepPhoto(ctxOf(hassOf({}, log)), 1);
  assert.deepEqual(log.calls, [["script", "r_ng_photo_step", { dir: 1 }]]);
  log.calls.length = 0;
  await stepPhoto(ctxOf(hassOf({ "input_text.r_photo": st(SERIES[0]), "sensor.r_series": st(0, { photos: SERIES, index: 0 }) }, log)), -1);
  assert.deepEqual(log.calls, [["script", "r_ng_photo_step", { dir: -1 }]]);
  assert.equal(log.calls.some((c) => c[0] === "POST"), false);
});

test("a swipe step through the page's step() reaches the script", async () => {
  const log = {};
  const host = hostOf();
  const h = PHOTOS.mount(host, ctxOf(hassOf({}, log)), {});
  PHOTOS.step(-1);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(log.calls, [["script", "r_ng_photo_step", { dir: -1 }]]);
  h.destroy();
});

test("an over or empty series goes to the same script (its photo_show starts a new one)", async () => {
  const log = {};
  await stepPhoto(ctxOf(hassOf({ "sensor.r_series": st(3, { photos: SERIES, index: 3 }) }, log)), 1);
  assert.deepEqual(log.calls, [["script", "r_ng_photo_step", { dir: 1 }]]);
});

test("no step without the photos config or the prefix", async () => {
  const log = {};
  const hass = hassOf({}, log);
  await stepPhoto(Object.assign(makeContext({ hass, config: { prefix: "r" }, navigate() {}, openSheet() {}, size: { w: 1, h: 1 } }), {}), 1);
  await stepPhoto(Object.assign(makeContext({ hass, config: { photos: PHOTOS_CFG }, navigate() {}, openSheet() {}, size: { w: 1, h: 1 } }), {}), 1);
  assert.deepEqual(log.calls, []);
});

test("Next event starts a new series, then shows its first photo", async () => {
  const log = {};
  const host = hostOf();
  const h = PHOTOS.mount(host, ctxOf(hassOf({}, log)), {});
  host.querySelector("[data-do=next]").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(log.calls.map((c) => c[1]), ["r_photo_series_new", "r_photo_show"]);
  h.destroy();
});

test("Stay here stops the rotation", () => {
  const set = [];
  const host = hostOf();
  const h = PHOTOS.mount(host, ctxOf(hassOf(), { setOption: (k, v) => set.push([k, v]) }), {});
  host.querySelector("[data-do=stay]").click();
  assert.deepEqual(set, [["rotate", false]]);
  h.destroy();
});

test("the caption follows the index file and the caption levels", async () => {
  const hass = hassOf({ "input_select.r_levels": st("2") });
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ photos: [{ path: SERIES[1], event: "Sea", folder: "Albums/Summer", date: "2025-07-12T10:00:00" }] }) });
  try {
    const host = hostOf();
    const h = PHOTOS.mount(host, ctxOf(hass), {});
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(host.querySelector("[data-ev]").textContent, "Albums › Summer");
    h.destroy();
  } finally { globalThis.fetch = real; }
});

test("without an image the page shows a dash", () => {
  const ctx = ctxOf(hassOf({ "image.r_photo": st("unavailable") }));
  const host = hostOf();
  const h = PHOTOS.mount(host, ctx, {});
  assert.equal(host.querySelector(".ph-empty").hidden, false);
  h.destroy();
  assert.ok(pageOf("photos"));
});

test("a preview card calls no photo script: no step, no Next event", async () => {
  const log = {};
  const ctx = ctxOf(hassOf({}, log));
  ctx.config = { ...CONFIG, preview: true };
  await stepPhoto(ctx, 1);
  await nextEvent(ctx);
  assert.deepEqual(log.calls, []);
});
