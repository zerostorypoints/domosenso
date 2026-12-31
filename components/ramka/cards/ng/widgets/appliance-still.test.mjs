import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { KINDS } from "./appliance-kinds.js";
import { GEOMETRY } from "../art/appliances/geometry.js";
import { partOf, stillPicture } from "./appliance-still.js";

const m = (over = {}) => ({ id: "a", kind: "washer", state: "ready", phase: null, since: null, door: "closed", ...over });
function mounted(t, machine) {
  const host = document.createElement("div");
  document.body.append(host);
  t.after(() => host.remove());
  const p = stillPicture(host, machine), root = host.firstElementChild.shadowRoot;
  return { p, host, root, parts: () => [...root.querySelectorAll(".frame:last-of-type img")].map((i) => /([\w-]+)\.webp/.exec(i.getAttribute("src"))[1]) };
}
// The pictures of every frame arrive, as a browser says it; a decode() that never ends is a page that is hidden.
const arrive = (root) => root.querySelectorAll("img").forEach((i) => i.dispatchEvent(new window.Event("load")));
const settled = () => new Promise((r) => setTimeout(r));

test("every kind has a still picture without a canvas", (t) => {
  for (const kind of Object.keys(KINDS)) {
    const { root, parts } = mounted(t, m({ kind }));
    assert.ok(parts().at(-1).endsWith("-closed"), kind);
    assert.equal(root.querySelector("canvas"), null);
  }
});

test("it shows the load of a run, and an open door", (t) => {
  assert.deepEqual(mounted(t, m()).parts(), ["drum", "washer-closed"]);
  assert.deepEqual(mounted(t, m({ state: "running" })).parts(), ["drum", "laundry", "washer-closed"]);
  assert.deepEqual(mounted(t, m({ state: "done", door: "open" })).parts(), ["drum", "laundry", "washer-open"]);
});

test("the picture stays while its look does; a new look takes over when all its parts are there, the last one wins", (t) => {
  const { p, root } = mounted(t, m({ state: "running" })), there = (f) => "there" in f.dataset;
  const first = root.querySelector(".frame");
  first.querySelector(".body").dispatchEvent(new window.Event("load"));
  assert.equal(there(first), false, "its drum is still on the way");
  arrive(root);
  assert.ok(there(first));
  p.update(m({ state: "running", since: new Date() }));
  assert.equal(root.querySelector(".frame"), first);
  p.update(m({ state: "error" })); p.update(m({ state: "off" }));
  assert.ok(first.isConnected && there(first), "still the old one");
  arrive(root);
  assert.deepEqual([...root.querySelectorAll(".frame")].map((f) => [f.dataset.scene, there(f)]), [["off", true]]);
});

test("a tile made while the screen is off has its picture when the screen comes on", async (t) => {
  // A hidden page holds decode() back for as long as it is hidden.
  const was = window.HTMLImageElement.prototype.decode;
  window.HTMLImageElement.prototype.decode = () => new Promise(() => {});
  t.after(() => { window.HTMLImageElement.prototype.decode = was; });
  const { root } = mounted(t, m());
  arrive(root); await settled();
  assert.ok("there" in root.querySelector(".frame").dataset);
});

test("without the machine's own picture nothing is left hanging; another part may be missing", async (t) => {
  const { root } = mounted(t, m({ state: "running" })), fail = (s) => root.querySelector(s).dispatchEvent(new window.Event("error"));
  fail(".in");
  assert.ok(root.querySelector(".body"));
  arrive(root);
  assert.ok("there" in root.querySelector(".frame").dataset, "the missing part does not hold the picture back");
  fail(".body");
  await settled();
  assert.equal(root.querySelector(".frame"), null);
});

test("a tile that is built before it is put into the page has its picture, also with every part in the cache", (t) => {
  const was = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, "complete"), wide = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, "naturalWidth");
  Object.defineProperty(window.HTMLImageElement.prototype, "complete", { configurable: true, get: () => true });
  Object.defineProperty(window.HTMLImageElement.prototype, "naturalWidth", { configurable: true, get: () => 880 });
  t.after(() => { for (const [k, d] of [["complete", was], ["naturalWidth", wide]]) { delete window.HTMLImageElement.prototype[k]; if (d) Object.defineProperty(window.HTMLImageElement.prototype, k, d); } });
  const host = document.createElement("div"), p = stillPicture(host, m()), frames = () => [...host.firstElementChild.shadowRoot.querySelectorAll(".frame")];
  assert.deepEqual(frames().map((f) => "there" in f.dataset), [true]);
  p.update(m({ state: "running" }));
  assert.deepEqual(frames().map((f) => [f.dataset.scene, "there" in f.dataset]), [["run", true]]);
});

test("a picture that failed leaves no outdated one behind and is tried again when the page shows", (t) => {
  const { p, root } = mounted(t, m({ state: "running" })), frames = () => [...root.querySelectorAll(".frame")].map((f) => [f.dataset.scene, "there" in f.dataset]);
  const show = () => document.dispatchEvent(new window.Event("visibilitychange"));
  arrive(root);
  p.update(m({ state: "done" }));
  root.querySelector(".frame:last-of-type .body").dispatchEvent(new window.Event("error"));
  assert.deepEqual(frames(), [], "the running one would tell something else");
  show();
  arrive(root);
  assert.deepEqual(frames(), [["done", true]]);
  const kept = root.querySelector(".frame");
  show();
  assert.equal(root.querySelector(".frame"), kept, "one that is there is left alone");
  p.destroy();
  assert.doesNotThrow(show);
});

test("without the picture of the open door the closed one stands in, until the page shows again or the door is opened anew", (t) => {
  const { p, root, parts } = mounted(t, m({ state: "done", door: "open" })), fail = () => root.querySelector(".open").dispatchEvent(new window.Event("error"));
  const now = () => [root.querySelectorAll(".frame").length, parts().at(-1), "there" in root.querySelector(".frame").dataset, root.querySelector(".frame").hasAttribute("data-open")];
  fail(); arrive(root);
  assert.deepEqual(now(), [1, "washer-closed", true, false]);
  p.update(m({ state: "done", door: "open", since: new Date() }));
  assert.deepEqual(now(), [1, "washer-closed", true, false], "not with every reading");
  document.dispatchEvent(new window.Event("visibilitychange"));
  assert.ok(root.querySelector(".open"), "once more");
  fail(); arrive(root);
  assert.deepEqual(now(), [1, "washer-closed", true, false]);
  p.update(m({ state: "done" })); p.update(m({ state: "done", door: "open" })); arrive(root);
  assert.deepEqual(now(), [1, "washer-open", true, true]);
});

test("a kind without a picture has a plain icon, in both forms, and no frame of another machine", (t) => {
  const { p, host } = mounted(t, m({ kind: "vacuum", state: "no_data" })), el = host.firstElementChild;
  assert.ok(el.hasAttribute("data-plain") && el.shadowRoot.querySelector("svg") && !el.shadowRoot.querySelector("img"));
  p.part(true); p.update(m({ kind: "vacuum", state: "showing" })); p.destroy();
  assert.equal(host.children.length, 0);
});
test("a cooker's food is in its bowl only once it has worked", (t) => {
  const names = (state) => [...mounted(t, m({ kind: "cooker", state })).host.firstElementChild.shadowRoot.querySelectorAll("img")].map((i) => /cooker-\w+/.exec(i.src)[0]);
  assert.deepEqual(names("no_data"), ["cooker-inside", "cooker-closed"]);
  assert.deepEqual(names("running"), ["cooker-inside", "cooker-food", "cooker-closed"]);
});
test("oven, hob, kettle and coffee machine: what is in them only while they work, or have; a fridge stays shut", (t) => {
  const seen = (kind, state, over) => { const root = mounted(t, m({ kind, state, ...over })).host.firstElementChild.shadowRoot;
    return [[...root.querySelectorAll("img")].map((i) => /(oven|hob|kettle|coffee|espresso-grinder|espresso|fridge|floor-heating|water-heater)-\w+/.exec(i.src)[0]), [".water", ".steam", ".embers", ".standby"].filter((s) => root.querySelector(s))]; };
  assert.deepEqual(seen("oven", "no_data"), [["oven-inside", "oven-closed"], []]);
  assert.deepEqual(seen("oven", "running"), [["oven-inside", "oven-dish", "oven-closed"], [".embers", ".standby"]]);
  assert.deepEqual(seen("hob", "no_data"), [["hob-closed"], []]);
  assert.deepEqual(seen("hob", "running"), [["hob-closed", "hob-pot"], [".steam", ".standby"]]);
  assert.deepEqual(seen("kettle", "ready"), [["kettle-inside", "kettle-closed"], []]);
  assert.deepEqual(seen("kettle", "running"), [["kettle-inside", "kettle-closed"], [".water", ".steam", ".standby"]]);
  assert.deepEqual(seen("kettle", "done"), [["kettle-inside", "kettle-closed"], [".water", ".standby"]]);
  assert.deepEqual(seen("coffee_machine", "ready"), [["coffee-closed"], []]);
  assert.deepEqual(seen("coffee_machine", "running"), [["coffee-closed", "coffee-cup"], [".steam", ".standby"]]);
  assert.deepEqual(seen("coffee_machine", "running", { type: "portafilter" })[0], ["espresso-closed", "coffee-cup"], "its type chooses the picture");
  assert.deepEqual(seen("coffee_machine", "running", { type: "portafilter_grinder" })[0], ["espresso-grinder-closed", "coffee-cup"], "with its grinder beside it");
  assert.deepEqual(seen("coffee_machine", "ready", { type: "a later word" })[0], ["coffee-closed"]);
  assert.deepEqual(seen("fridge", "chilling"), [["fridge-closed"], [".standby"]]);
  assert.deepEqual(seen("fridge", "no_data"), [["fridge-closed"], []]);
  assert.deepEqual(seen("floor_heating", "warming"), [["floor-heating-closed", "floor-heating-glow"], [".embers", ".standby"]]);
  assert.deepEqual(seen("floor_heating", "at_rest"), [["floor-heating-closed"], [".standby"]], "its cable is cold");
  assert.deepEqual(seen("water_heater", "warming"), [["water-heater-inside", "water-heater-closed"], [".water", ".embers", ".standby"]]);
  assert.deepEqual(seen("water_heater", "at_rest"), [["water-heater-inside", "water-heater-closed"], [".water", ".standby"]], "it is full, also at rest");
  assert.deepEqual(seen("water_heater", "offline"), [["water-heater-inside", "water-heater-closed"], []]);
});
test("a printer: its print as far as it is, and none between two prints", (t) => {
  const print = (state, percent) => ({ kind: "printer_3d", state, since: new Date(), print: { percent } }), { p, root } = mounted(t, m(print("running", 42)));
  const cut = () => root.lastElementChild.querySelector('img[src*="printer-print"]')?.style.clipPath ?? null, lift = () => root.lastElementChild.querySelector(".lift").style.transform;
  const low = lift();
  assert.match(cut(), /^inset\(58%/);
  p.update(m(print("running", 43)));
  assert.match(cut(), /^inset\(57%/); assert.notEqual(lift(), low);
  p.update(m(print("ready", null)));
  assert.deepEqual([cut(), lift()], [null, "translateY(0%)"]);
});
test("a battery's window is as full as it is, and empty where nobody knows", (t) => {
  const fill = (root) => root.lastElementChild.querySelector(".charge")?.style.height ?? null, { p, root, parts } = mounted(t, m({ kind: "battery", state: "charging", level: 62 }));
  assert.deepEqual([parts(), fill(root)], [["battery-closed"], "62%"]);
  p.update(m({ kind: "battery", state: "charging", level: 63 }));
  assert.equal(fill(root), "63%");
  p.update(m({ kind: "battery", state: "at_rest", level: null }));
  assert.equal(fill(root), null);
});

test("its telling part: the opening with its rim, by the geometry and the table of kinds", (t) => {
  for (const kind of Object.keys(KINDS)) {
    const { p, host } = mounted(t, m({ kind })), el = host.firstElementChild, before = el.shadowRoot.querySelector(".frame");
    assert.equal(el.hasAttribute("data-part"), false);
    p.part(true);
    assert.deepEqual([el.hasAttribute("data-part"), el.shadowRoot.querySelector(".frame") === before], [true, true], "the same picture, seen closer");
    const [x, y, w, h] = partOf(kind), geo = GEOMETRY[`${KINDS[kind].picture}-closed`];
    // A unit on the wall is known by itself and the air below it.
    if (geo.wall) { const [bx, by, bw, bh] = geo.box; assert.ok(x < bx && y < by && x + w > bx + bw && y + h > by + bh * 1.5, kind); continue; }
    // An oven, a hob, a fridge, a battery, a floor heating and a 3D printer are known by their whole front.
    if (["oven", "hob", "fridge", "battery", "floor_heating", "printer_3d"].includes(kind)) { const [bx, , bw] = geo.box; assert.ok(x < bx && x + w > bx + bw, kind); continue; }
    // The whole opening is in it, and not the panel with the display above, or below.
    const [gx, gy, gw, gh] = geo.window ?? [geo.glass.cx - geo.glass.r, geo.glass.cy - geo.glass.r * geo.w / geo.h, geo.glass.r * 2, geo.glass.r * 2 * geo.w / geo.h];
    assert.ok(x < gx && y < gy && x + w > gx + gw && y + h > gy + gh && (!geo.display || y > geo.display[1] + geo.display[3] || y + h <= geo.display[1]), kind);
    if (geo.glass) assert.ok(Math.abs(w * geo.w - h * geo.h) < 1, "round");
  }
});
