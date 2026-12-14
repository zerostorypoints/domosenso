import { test } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import { centreOf, moreBelow } from "./notices-centre.js";

test("destroy removes the centre's listeners", () => {
  const root = document.createElement("div");
  const called = [];
  const api = { ctx: () => null, hass: () => null, config: () => ({}), presses: { busy: () => false, said: () => null, press: () => called.push("press") },
    close: () => called.push("close"), keep: () => called.push("keep"), open: () => called.push("open"), sheet: () => called.push("sheet") };
  const centre = centreOf(root, api);
  root.querySelector(".close").click();
  root.querySelector(".backdrop").click();
  // Close only closes; a tap anywhere else in the centre, also the backdrop, keeps the controls up.
  assert.deepEqual(called, ["close", "keep"]);
  called.length = 0;
  centre.destroy();
  root.querySelector(".close").click();
  root.querySelector(".panel").click();
  assert.deepEqual(called, []);
});

const quietApi = () => ({ ctx: () => null, hass: () => null, config: () => ({}), presses: { busy: () => false, said: () => null, press() {} },
  close() {}, keep() {}, open() {}, sheet() {} });
const shadow = () => { const host = document.createElement("div"); document.body.append(host); return host.attachShadow({ mode: "open" }); };

// Found in the browser (classic-centre-hidden-1100x720): the list scrolled down to the screen's edge, so
// a line rested under the timer's sound button and the pause corner. The panel ends 72 px above the
// bottom (SPEC-083: the centre keeps its last 72 px free of lines). Found in a home's staging: the
// title and Close scrolled away with the lines; the header stays and only the list scrolls.
test("the panel ends 72 px above the bottom; the header stays, only the list scrolls", () => {
  const root = shadow();
  centreOf(root, quietApi());
  const panel = getComputedStyle(root.querySelector(".panel"));
  assert.equal(panel.height, "calc(100% - 72px)");
  assert.deepEqual([panel.display, panel.flexDirection, panel.overflowY], ["flex", "column", "hidden"]);
  const list = root.querySelector(".list");
  assert.equal(getComputedStyle(list).overflowY, "auto");
  assert.equal(list.closest(".panel"), root.querySelector(".panel"));
  assert.equal(root.querySelector("header").closest(".list"), null);
  assert.ok(list.querySelector(".parts") && list.querySelector(".none"));
  root.host.remove();
});

test("moreBelow: true while the list can scroll further down, false at its end or when it fits", () => {
  assert.equal(moreBelow({ scrollTop: 0, clientHeight: 400, scrollHeight: 900 }), true);
  assert.equal(moreBelow({ scrollTop: 500, clientHeight: 400, scrollHeight: 900 }), false);
  assert.equal(moreBelow({ scrollTop: 499.5, clientHeight: 400, scrollHeight: 900 }), false);
  assert.equal(moreBelow({ scrollTop: 0, clientHeight: 400, scrollHeight: 400 }), false);
  assert.equal(moreBelow(null), false);
});

test("the cue: the list is marked more while it can scroll further, and a scroll updates it", () => {
  const root = shadow();
  centreOf(root, quietApi());
  const list = root.querySelector(".list");
  Object.defineProperties(list, { scrollHeight: { value: 900, configurable: true }, clientHeight: { value: 400, configurable: true } });
  list.scrollTop = 0;
  list.dispatchEvent(new Event("scroll"));
  assert.equal(list.classList.contains("more"), true);
  Object.defineProperty(list, "scrollTop", { value: 500, configurable: true, writable: true });
  list.dispatchEvent(new Event("scroll"));
  assert.equal(list.classList.contains("more"), false);
  const css = root.querySelector("style").textContent;
  assert.match(css, /\.list\.more::after\{[^}]*position:sticky[^}]*linear-gradient\(to bottom,transparent,#000/);
  root.host.remove();
});

// Found in a home's staging: on a light Home Assistant theme the centre's text took the theme's dark
// colour on its black backdrop. Its colours are pinned.
test("the centre's text is white on black whatever the theme", () => {
  const root = shadow();
  centreOf(root, quietApi());
  const css = root.querySelector("style").textContent;
  assert.match(css, /\.backdrop\{[^}]*background:#000;color:#fff/);
  assert.doesNotMatch(css, /var\(--(primary|secondary)-text-color/);
  root.host.remove();
});
