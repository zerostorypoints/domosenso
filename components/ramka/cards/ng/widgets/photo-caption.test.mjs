import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text } from "./testing/demo.mjs";
import { captionFor, captionOf, loadIndex, clearIndexes } from "./photo-caption.js";
import { mount } from "./photo-card.js";
import { makeContext } from "../core/context.js";

const PATH = "Albums/Trips/Italy/2025-07-12 Rome/IMG_1.jpg";
const IDX = { photos: [{ path: PATH, event: "Rome trip", folder: "Albums/Trips/Italy/2025-07-12 Rome", date: "2025-07-12T10:00:00" }] };
const st = (state) => ({ state, attributes: {}, last_changed: "2026-12-06T20:00:00Z" });
const cfg = { path: "input_text.r_photo", index: "/idx.json", caption_levels: "input_select.r_levels" };
const hassWith = (levels) => demoHass({ "input_text.r_photo": st(PATH), ...(levels ? { "input_select.r_levels": st(levels) } : {}) });
const withCfg = (hass, config) => makeContext({ hass, config, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } });
const real = globalThis.fetch;
let fetched;
beforeEach(() => {
  clearIndexes();
  fetched = 0;
  globalThis.fetch = async () => { fetched++; return { ok: true, json: async () => IDX }; };
});
test.after(() => { globalThis.fetch = real; });

test("levels 1, 2, 3, all with an index entry", async () => {
  await loadIndex("/idx.json");
  const title = (l) => captionFor(ctxOf(hassWith(l)), cfg).title;
  assert.equal(title("1"), "Rome trip");
  assert.equal(title(undefined), "Rome trip");
  assert.equal(title("2"), "Italy › 2025-07-12 Rome");
  assert.equal(title("3"), "Trips › Italy › 2025-07-12 Rome");
  assert.equal(title("all"), "Albums › Trips › Italy › 2025-07-12 Rome");
  assert.match(captionFor(ctxOf(hassWith("1")), cfg).date, /12 July 2025/);
});

test("without an index entry the caption is the photo's folder and the date of its name, at every level", () => {
  for (const l of ["1", "2", "3", "all"]) {
    const cap = captionFor(ctxOf(hassWith(l)), cfg);
    assert.equal(cap.title, "Rome");
    assert.match(cap.date, /12 July 2025/);
  }
});

test("the index is fetched once, and again for a photo it does not know (at most every 10 s)", async () => {
  await loadIndex("/idx.json", null, PATH);
  await loadIndex("/idx.json", null, PATH);
  assert.equal(fetched, 1);
  await loadIndex("/idx.json", null, "Albums/New/IMG_2.jpg");
  assert.equal(fetched, 1);
});

test("the photo card follows the levels helper and shows a new level on the photo on screen", async () => {
  const host = hostOf();
  const config = { photos: { index: "/idx.json", caption_levels: "input_select.r_levels" } };
  const w = mount(host, withCfg(hassWith("1"), config), { image: "image.r_photo", path: "input_text.r_photo" });
  await new Promise((r) => setTimeout(r, 10));
  assert.match(text(host), /Rome trip/);
  w.update(withCfg(hassWith("all"), config));
  assert.match(text(host), /Albums › Trips › Italy › 2025-07-12 Rome/);
  assert.ok(w.entities.includes("input_select.r_levels"));
  w.destroy();
});

test("two subscribers share an in-flight read, failed reads can retry", async () => {
  const { readIndex } = await import("./photo-caption.js");
  const [a,b] = await Promise.all([readIndex("/idx.json"),readIndex("/idx.json")]);
  assert.deepEqual(a, IDX.photos);
  assert.equal(a,b);
  assert.equal(fetched,1);
  const good = globalThis.fetch;
  globalThis.fetch = async () => ({ok:false});
  await assert.rejects(readIndex("/retry.json"));
  globalThis.fetch = good;
  assert.deepEqual(await readIndex("/retry.json"), IDX.photos);
});

test("a copy of the series has no caption of its own until the index names its folder", () => {
  assert.equal(captionOf("@series/0a1b2c.jpg"), null);
  assert.equal(captionOf("Trips/Rome/a.jpg").title, "Rome");
});
