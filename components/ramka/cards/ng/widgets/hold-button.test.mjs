import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { HOLD_MS, holdButton } from "./hold-button.js";

const saved = {};
let frames = [];
beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
  Object.assign(saved, { now: performance.now, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame });
  performance.now = () => Date.now();
  frames = [];
  globalThis.requestAnimationFrame = (f) => frames.push(f);
  globalThis.cancelAnimationFrame = (id) => { frames[id - 1] = null; };
});
afterEach(() => { performance.now = saved.now; globalThis.requestAnimationFrame = saved.raf; globalThis.cancelAnimationFrame = saved.caf; document.body.replaceChildren(); mock.timers.reset(); });
// In small steps: one long one runs its timers with the clock already at its end, which is a page that stood still.
const tick = (ms) => { for (; ms > 0; ms -= 10) mock.timers.tick(Math.min(10, ms)); };
const frame = () => { const run = frames; frames = []; run.forEach((f) => f?.()); };

function button() {
  const el = document.createElement("button"), seen = [];
  document.body.append(el);
  const hold = holdButton(el, { onHold: () => seen.push("hold"), onShort: () => seen.push("short") });
  return { el, seen, hold, ring: () => el.style.getPropertyValue("--hold") };
}
const at = (type, { stamp, ...o } = {}, to) => { const e = new window.PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 1, isPrimary: true, button: 0, clientX: 50, clientY: 50, ...o }); if (stamp !== undefined) Object.defineProperty(e, "timeStamp", { value: stamp }); (to ?? document.body).dispatchEvent(e); return e; };
const key = (el, type, k, o = {}) => { const e = new window.KeyboardEvent(type, { bubbles: true, cancelable: true, key: k, ...o }); el.dispatchEvent(e); return e; };

test("990 ms sends nothing and says so", () => {
  const { el, seen } = button();
  at("pointerdown", {}, el); tick(990); at("pointerup", {}, el); tick(5000);
  assert.deepEqual(seen, ["short"]);
});

test("a second sends once, also while the finger stays", () => {
  const { el, seen } = button();
  assert.equal(HOLD_MS, 1000);
  at("pointerdown", {}, el); tick(999);
  assert.deepEqual(seen, []);
  tick(1);
  assert.deepEqual(seen, [], "a lift that waits goes first");
  tick(50);
  assert.deepEqual(seen, ["hold"]);
  tick(10000); at("pointerup", {}, el); el.click(); tick(5000);
  assert.deepEqual(seen, ["hold"]);
  tick(1000); at("pointerdown", {}, el); tick(1050);
  assert.deepEqual(seen, ["hold", "hold"], "the next hold is a new one");
});

test("the ring fills with the time and empties when the hold ends", () => {
  const { el, ring } = button();
  at("pointerdown", {}, el); tick(250); frame();
  assert.equal(ring(), "0.25");
  tick(500); frame();
  assert.equal(ring(), "0.75");
  at("pointerup", {}, el);
  assert.equal(ring(), "");
  frame();
  assert.equal(ring(), "");
});

for (const [name, end] of [
  ["moving more than 10 px", (el) => at("pointermove", { clientX: 57, clientY: 58 }, el)],
  ["leaving the button", (el) => at("pointerleave", { bubbles: false }, el)],
  ["a second finger on the button", (el) => at("pointerdown", { pointerId: 2, isPrimary: false }, el)],
  ["a second finger elsewhere", () => at("pointerdown", { pointerId: 2, isPrimary: false })],
  ["a mouse beside the finger", (el) => at("pointerdown", { pointerId: 2 }, el)],
  ["pointercancel", (el) => at("pointercancel", {}, el)],
  ["a hidden page", () => { Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new window.Event("visibilitychange")); delete document.visibilityState; }],
  ["a window that loses the focus", () => window.dispatchEvent(new window.Event("blur"))],
  ["destroy", (el, hold) => hold.destroy()],
  ["a button taken away", (el) => el.remove()],
  ["a button switched off", (el) => el.setAttribute("aria-disabled", "true")],
]) test(`${name} ends the hold; nothing is sent, nor said`, () => {
  const { el, seen, hold, ring } = button();
  at("pointerdown", {}, el); tick(600); end(el, hold); tick(5000); at("pointerup", {}, el); tick(5000);
  assert.deepEqual([seen, ring(), hold.active], [[], "", false]);
});

test("a finger that trembles by less than 10 px holds on", () => {
  const { el, seen } = button();
  at("pointerdown", {}, el); tick(500); at("pointermove", { clientX: 56, clientY: 57 }, el); at("pointermove", { pointerId: 9, clientX: 500 }, el); tick(550);
  assert.deepEqual(seen, ["hold"]);
});

test("only the first finger and the main mouse button begin; a button that is off does not", () => {
  const { el, seen } = button();
  at("pointerdown", { isPrimary: false }, el); tick(1500); at("pointerup", { isPrimary: false }, el);
  at("pointerdown", { button: 2 }, el); tick(1500); at("pointerup", { button: 2 }, el);
  el.setAttribute("aria-disabled", "true");
  at("pointerdown", {}, el); tick(1500); at("pointerup", {}, el); key(el, "keydown", "Enter"); tick(1500); el.click();
  assert.deepEqual(seen, []);
});

for (const k of ["Enter", " "]) test(`the key "${k}" held does the same; its repeats count once`, () => {
  const { el, seen } = button();
  assert.equal(key(el, "keydown", k).defaultPrevented, true);
  tick(500); key(el, "keydown", k, { repeat: true }); tick(490); key(el, "keyup", k);
  assert.deepEqual(seen, ["short"]);
  key(el, "keydown", k);
  for (let i = 0; i < 40; i++) { tick(50); key(el, "keydown", k, { repeat: true }); }
  key(el, "keyup", k);
  assert.deepEqual(seen, ["short", "hold"]);
});

test("a key already held when the button gets the focus begins nothing; one held while the focus goes ends", () => {
  const { el, seen } = button();
  for (let i = 0; i < 30; i++) { key(el, "keydown", "Enter", { repeat: true }); tick(50); }
  key(el, "keyup", "Enter");
  key(el, "keydown", "Enter"); tick(500); el.dispatchEvent(new window.Event("blur")); tick(1000); key(el, "keyup", "Enter");
  key(el, "keydown", "Tab"); tick(1500);
  assert.deepEqual(seen, []);
});

test("a click without a finger (a screen reader's tap) says to hold; the one after a press adds nothing", () => {
  const { el, seen } = button();
  el.click();
  assert.deepEqual(seen, ["short"]);
  at("pointerdown", {}, el); tick(100); at("pointerup", {}, el); el.click();
  assert.deepEqual(seen, ["short", "short"]);
});

test("no context menu", () => {
  const { el } = button();
  assert.equal(at("contextmenu", {}, el).defaultPrevented, true);
});

for (const late of [0, 10, 50, 100, 900]) test(`a lift at 300 ms that waits behind a timer ${late} ms late is a short press`, () => {
  const { el, seen } = button(), t0 = Date.now();
  let extra = 0;
  performance.now = () => Date.now() + extra;
  at("pointerdown", { stamp: t0 }, el); extra = late; tick(1000);
  assert.deepEqual(seen, [], "nothing goes out straight from the timer");
  at("pointerup", { stamp: t0 + 300 }, el); tick(5000);
  assert.deepEqual(seen, ["short"]);
  // Still held after all that: it is a hold.
  extra = 0; at("pointerdown", {}, el); extra = late; tick(1000); tick(50);
  assert.deepEqual(seen, ["short", "hold"]);
});

test("a page that stands still again while it waits for the lift waits once more", () => {
  const { el, seen } = button(), t0 = Date.now();
  let extra = 0;
  performance.now = () => Date.now() + extra;
  at("pointerdown", { stamp: t0 }, el); tick(1000); extra = 400; tick(50);
  assert.deepEqual(seen, []);
  at("pointerup", { stamp: t0 + 700 }, el); tick(5000);
  assert.deepEqual(seen, ["short"]);
});

test("a lift just after the second is a hold, by its own time and the page's", () => {
  const { el, seen } = button(), t0 = Date.now();
  at("pointerdown", { stamp: t0 }, el); tick(1010); at("pointerup", { stamp: t0 + 1005 }, el); tick(5000);
  assert.deepEqual(seen, ["hold"]);
  // Press and lift both waited: nobody saw a ring.
  at("pointerdown", { stamp: 0 }, el); at("pointerup", { stamp: 1500 }, el); tick(5000);
  assert.deepEqual(seen, ["hold", "short"]);
  at("pointerdown", { stamp: 0 }, el); tick(1010); el.setAttribute("aria-disabled", "true"); at("pointerup", { stamp: 1010 }, el); tick(5000);
  assert.deepEqual(seen, ["hold", "short"], "switched off meanwhile");
});

test("a hold the page hears of long after the lift sends nothing any more", () => {
  const { el, seen } = button(), t0 = Date.now();
  let extra = 0;
  performance.now = () => Date.now() + extra;
  at("pointerdown", { stamp: t0 }, el); extra = 6000; at("pointerup", { stamp: t0 + 1100 }, el); tick(5000);
  assert.deepEqual(seen, ["short"]);
});

test("a finger and a key together are no hold, whichever came first", () => {
  const { el, seen } = button(), other = document.createElement("button");
  document.body.append(other);
  for (const k of ["Enter", " "]) for (const on of [other, el]) {
    at("pointerdown", {}, el); tick(600); key(on, "keydown", k); tick(3000); key(on, "keyup", k); at("pointerup", {}, el);
  }
  key(el, "keydown", "Enter"); tick(600); at("pointerdown", {}, other); tick(3000); key(el, "keyup", "Enter");
  key(el, "keydown", "Enter"); tick(600); at("pointerdown", {}, el); tick(3000); key(el, "keyup", "Enter"); at("pointerup", {}, el);
  key(el, "keydown", "Enter"); tick(600); key(el, "keydown", " "); tick(3000); key(el, "keyup", " "); key(el, "keyup", "Enter");
  assert.deepEqual(seen, []);
  at("pointerdown", {}, el); tick(600); key(other, "keydown", "a"); tick(450);
  assert.deepEqual(seen, ["hold"], "any other key is no press");
});

test("cancel ends a hold from outside; onBegin tells of each", () => {
  const el = document.createElement("button"), seen = [];
  document.body.append(el);
  const h = holdButton(el, { onBegin: () => seen.push("begin"), onHold: () => seen.push("hold"), onShort: () => seen.push("short") });
  at("pointerdown", {}, el); tick(500); h.cancel(); tick(3000); at("pointerup", {}, el);
  assert.deepEqual(seen, ["begin"]);
});

test("destroy leaves no listener", () => {
  const { el, seen, hold } = button();
  hold.destroy();
  at("pointerdown", {}, el); tick(1500); at("pointerup", {}, el); key(el, "keydown", "Enter"); tick(1500); el.click();
  assert.deepEqual(seen, []);
  assert.equal(at("contextmenu", {}, el).defaultPrevented, false);
});
