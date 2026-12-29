import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { attachGestures, SWIPE_PX } from "./gestures.js";

// happy-dom's PointerEvent may lack clientX/pointerType: a MouseEvent carries the coordinates and
// the type is added by hand.
const fire = (el, type, x, y, extra = {}) => {
  const Ctor = window.PointerEvent ?? window.MouseEvent;
  const ev = new Ctor(type, { clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true, ...extra });
  for (const k of ["pointerType", "pointerId"]) if (!(k in ev) || ev[k] === undefined || ev[k] === "") Object.defineProperty(ev, k, { value: extra[k] ?? (k === "pointerId" ? 1 : "mouse"), configurable: true });
  el.dispatchEvent(ev);
  return ev;
};
const drag = (el, from, to, target = el) => { fire(target, "pointerdown", ...from); fire(target, "pointermove", ...to); fire(target, "pointerup", ...to); };

function setup() {
  const el = document.createElement("div");
  el.innerHTML = `<p class="plain">x</p><button>b</button><input><div role="slider"></div>`;
  document.body.append(el);
  const log = { swipes: [], taps: 0 };
  const detach = attachGestures(el, { onSwipe: (d) => log.swipes.push(d), onTap: () => { log.taps += 1; } });
  return { el, log, detach };
}

test("four directions at 40 px", () => {
  const { el, log } = setup();
  drag(el, [100, 100], [100, 60]);
  drag(el, [100, 100], [100, 140]);
  drag(el, [100, 100], [60, 100]);
  drag(el, [100, 100], [140, 100]);
  assert.deepEqual(log.swipes, ["up", "down", "left", "right"]);
  assert.equal(log.taps, 0);
  assert.equal(SWIPE_PX, 40);
});

test("under 40 px or mostly diagonal is no swipe; a short press is a tap", () => {
  const { el, log } = setup();
  drag(el, [100, 100], [100, 103]);
  assert.deepEqual(log.swipes, []);
  assert.equal(log.taps, 1);
  drag(el, [100, 100], [100, 70]);           // a 30 px drag is neither
  drag(el, [100, 100], [150, 140]);          // nor is a long diagonal one
  assert.deepEqual(log.swipes, []);
  assert.equal(log.taps, 1);
});

test("a swipe starting on an input, a button or a slider does nothing; so does one in a shadow root", () => {
  const { el, log } = setup();
  for (const sel of ["button", "input", '[role="slider"]']) drag(el, [100, 100], [100, 20], el.querySelector(sel));
  assert.deepEqual(log.swipes, []);
  assert.equal(log.taps, 0);
  const host = document.createElement("div");
  el.append(host);
  const inner = host.attachShadow({ mode: "open" });
  inner.innerHTML = "<button>x</button>";
  drag(el, [100, 100], [100, 20], inner.querySelector("button"));
  assert.deepEqual(log.swipes, []);
});

test("a swallowed click follows a swipe, a tap's click is left alone", () => {
  const { el } = setup();
  let clicks = 0;
  el.addEventListener("click", () => { clicks += 1; });
  drag(el, [100, 100], [100, 20]);
  el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  assert.equal(clicks, 0);
  drag(el, [100, 100], [100, 101]);
  el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  assert.equal(clicks, 1);
});

test("a second finger or a cancel drops the gesture; detach stops listening", () => {
  const { el, log, detach } = setup();
  fire(el, "pointerdown", 100, 100);
  fire(el, "pointerdown", 200, 200, { pointerId: 2 });
  fire(el, "pointerup", 100, 20);
  fire(el, "pointerdown", 100, 100);
  fire(el, "pointercancel", 100, 20);
  fire(el, "pointerup", 100, 20);
  assert.deepEqual(log.swipes, []);
  detach();
  drag(el, [100, 100], [100, 20]);
  assert.deepEqual(log.swipes, []);
});

const touch = (el, type, x, y, n = 1) => {
  const ev = new window.Event(type, { bubbles: true, composed: true, cancelable: true });
  const pt = { clientX: x, clientY: y };
  Object.defineProperty(ev, "touches", { value: type === "touchend" ? [] : Array(n).fill(pt) });
  Object.defineProperty(ev, "changedTouches", { value: [pt] });
  el.dispatchEvent(ev);
};

test("touch events swipe; the pointer pair of a touch is ignored; two fingers are no gesture", () => {
  const { el, log } = setup();
  touch(el, "touchstart", 100, 100); touch(el, "touchend", 100, 40);
  touch(el, "touchstart", 100, 100); touch(el, "touchend", 150, 100);
  assert.deepEqual(log.swipes, ["up", "right"]);
  fire(el, "pointerdown", 100, 100, { pointerType: "touch" });
  fire(el, "pointerup", 100, 20, { pointerType: "touch" });
  assert.deepEqual(log.swipes, ["up", "right"]);
  touch(el, "touchstart", 100, 100, 2); touch(el, "touchend", 100, 20);
  touch(el, "touchstart", 100, 100); touch(el, "touchend", 100, 101);
  assert.deepEqual(log.swipes, ["up", "right"]);
  assert.equal(log.taps, 1);
  const btn = el.querySelector("button");
  touch(btn, "touchstart", 100, 100); touch(btn, "touchend", 100, 20);
  assert.deepEqual(log.swipes, ["up", "right"]);
});

test("a swipe that starts inside [data-own-swipe] is the region's own", () => {
  const { el, log } = setup();
  el.insertAdjacentHTML("beforeend", `<div data-own-swipe><span class="inner">map</span></div>`);
  drag(el, [100, 100], [40, 100], el.querySelector(".inner"));
  assert.deepEqual(log.swipes, []);
  drag(el, [100, 100], [40, 100], el.querySelector(".plain"));
  assert.deepEqual(log.swipes, ["left"]);
});

test("Quick buttons and the appliances' cards accept touch and pointer swipes without opening a detail", () => {
  for (const markup of ['<button data-quick></button>', '<button class="apc"></button>', '<button class="ast"></button>', '<button class="asr"></button>']) {
    const { el,log,detach } = setup();
    el.innerHTML = markup;
    const button = el.firstElementChild;
    let clicks = 0;
    button.onclick = () => clicks++;
    drag(el,[100,170],[100,35],button);
    button.click();
    touch(button,"touchstart",100,35);
    touch(button,"touchend",100,170);
    button.click();
    assert.deepEqual(log.swipes,["up","down"]);
    assert.equal(clicks,0);
    detach();
  }
});
