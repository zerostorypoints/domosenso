import { test } from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "./context.js";

const hass = { language: "en", states: {
  "sensor.a": { state: "21.5", attributes: { unit: "C" }, last_changed: "2026-12-07T10:00:00Z" },
  "sensor.u": { state: "unavailable", attributes: {}, last_changed: "2026-12-07T10:00:00Z" },
  "sensor.k": { state: "unknown", attributes: {} },
} };
const mk = (h = hass, extra = {}) => makeContext({ hass: h, config: {}, navigate() {}, openSheet() {}, size: { w: 800, h: 480 }, ...extra });

test("state of a present entity", () => {
  const s = mk().state("sensor.a");
  assert.equal(s.value, "21.5");
  assert.equal(s.available, true);
  assert.deepEqual(s.attrs, { unit: "C" });
  assert.equal(s.changed.toISOString(), "2026-12-07T10:00:00.000Z");
});
test("unknown, unavailable and missing entities give null and unavailable", () => {
  for (const id of ["sensor.u", "sensor.k", "sensor.none"]) {
    const s = mk().state(id);
    assert.equal(s.value, null);
    assert.equal(s.available, false);
  }
  assert.equal(mk().state("sensor.none").changed, null);
});
test("size gets an orientation", () => {
  assert.equal(mk().size.orientation, "landscape");
  assert.equal(mk(hass, { size: { w: 400, h: 800 } }).size.orientation, "portrait");
});
test("t translates, falls back to en, then to the key", () => {
  assert.equal(mk().lang, "en");
  assert.equal(mk({ ...hass, language: "xx" }).lang, "en");
  assert.equal(mk().t("ng.no.such.key"), "ng.no.such.key");
  assert.equal(mk({ ...hass, language: "de" }).lang, "de");
});
test("navigate and openSheet are passed through", () => {
  const calls = [];
  const c = mk(hass, { navigate: (r) => calls.push(["n", r]), openSheet: (i, d) => calls.push(["s", i, d]) });
  c.navigate("air"); c.openSheet("x", 1);
  assert.deepEqual(calls, [["n", "air"], ["s", "x", 1]]);
});
