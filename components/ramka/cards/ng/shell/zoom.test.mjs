import { test, after } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { fitted, fullScreen, held, scaled } from "./zoom.js";
import { PHONE_CSS } from "./phone.js";

const FRAME = [1180, 720], UP = [390, 700], SIDE = [750, 390];
const near = (a, b, words) => assert.ok(Math.abs(a - b) < 0.01, `${words ?? ""} ${a} ~ ${b}`);
after(() => document.body.replaceChildren());

test("a wide drawing lies on its side on an upright phone and is whole in both ways of holding it", () => {
  const up = fitted(FRAME, UP), side = fitted(FRAME, SIDE);
  assert.equal(up.turned, true);
  near(up.k, Math.min(390 / 720, 700 / 1180));
  assert.equal(side.turned, false);
  near(side.y, 0); near(side.x, (750 - 1180 * side.k) / 2);
  assert.equal(fitted([700, 720], UP).turned, false, "a square one stays as it is");
  assert.equal(fitted(FRAME, UP, false).turned, false, "and so does one that was turned by hand");
});

test("enlarged, the drawing keeps the point under the finger, its edges stay outside, and it is never smaller than whole", () => {
  const at = fitted(FRAME, UP), p = [200, 350], big = scaled(at, 2, p, FRAME, UP);
  near((p[0] - big.x) / big.k, (p[0] - at.x) / at.k); near((p[1] - big.y) / big.k, (p[1] - at.y) / at.k);
  const far = held({ ...big, x: 500, y: -5000 }, FRAME, UP);
  assert.equal(far.x, 0); near(far.y, 700 - 1180 * far.k);
  near(scaled(at, 0.2, p, FRAME, UP).k, at.k); near(scaled(at, 100, p, FRAME, UP).k, at.k * 5);
});

test("only a phone has the button; it opens the drawing a second time and takes it away on closing", () => {
  const slot = document.createElement("div"), log = [];
  document.body.append(slot);
  const ctx = (form) => ({ form, hass: { n: form }, t: (k) => k });
  const mount = (el) => { log.push("mount"); el.append(document.createElement("svg")); return { update: (h) => log.push(`hass ${h.n}`), destroy: () => log.push("destroy") }; };
  const it = fullScreen(slot, ctx("wall"), { title: "Wiring", mount });
  const button = slot.querySelector("[data-zoom]");
  assert.equal(button.hidden, true);
  it.update(ctx("phone"));
  assert.equal(button.hidden, false);
  assert.deepEqual(log, []);
  button.click(); button.click();
  assert.equal(document.querySelectorAll("dialog.zoom").length, 1);
  assert.equal(document.querySelector("dialog.zoom").getAttribute("aria-label"), "Wiring");
  assert.equal(document.querySelectorAll("dialog.zoom [data-do]").length, 5);
  it.update(ctx("phone"));
  document.querySelector('[data-do="close"]').click();
  assert.equal(document.querySelector("dialog.zoom"), null);
  assert.deepEqual(log, ["mount", "hass phone", "destroy"]);
  button.click(); it.destroy();
  assert.equal(document.querySelector("dialog.zoom, [data-zoom]"), null);
  assert.equal(log.at(-1), "destroy");
});

test("a drawing with gestures of its own gets only the screen and the way out", () => {
  const slot = document.createElement("div");
  document.body.append(slot);
  const it = fullScreen(slot, { form: "phone", hass: {}, t: (k) => k }, { title: "Plan", own: true, mount: () => ({ update() {}, destroy() {} }) });
  slot.querySelector("[data-zoom]").click();
  assert.deepEqual([...document.querySelectorAll("dialog.zoom [data-do]")].map((b) => b.dataset.do), ["close"]);
  it.destroy();
});

test("the phone's page rules never reach another screen", () => {
  const rules = PHONE_CSS.replace(/\/\*[\s\S]*?\*\//g, "").match(/[^{}]+(?=\{)/g).map((s) => s.trim());
  assert.ok(rules.length > 50);
  for (const r of rules) assert.ok(r.startsWith('.stage[data-form="phone"][data-ui="dashboard"]'), r);
  for (const r of rules) for (const part of r.split(/,\s*(?=\$|\.stage)/)) assert.ok(part.startsWith(".stage[data-form"), part);
});
