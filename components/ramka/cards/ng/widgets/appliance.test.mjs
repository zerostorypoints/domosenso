import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

const window = new Window();
Object.assign(globalThis, { window, document: window.document });
let hidden = false;
Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });

// A fake clock: rAF callbacks wait until step() runs them.
let now = 0, next = 0;
const asked = new Map();
globalThis.requestAnimationFrame = (f) => { asked.set(++next, f); return next; };
globalThis.cancelAnimationFrame = (id) => asked.delete(id);
const step = (ms) => { now += ms; const run = [...asked.values()]; asked.clear(); for (const f of run) f(now); };
const run = (ms, by = 20) => { for (let t = 0; t < ms; t += by) step(by); };
const reduce = { matches: false, set: new Set(), addEventListener(_, f) { this.set.add(f); }, removeEventListener(_, f) { this.set.delete(f); } };
globalThis.matchMedia = () => reduce;
const visibility = (v) => { hidden = v; document.dispatchEvent(new window.Event("visibilitychange")); };

let copies = 0;
const fresh = () => import(`./appliance.js?v=${++copies}`);
const machine = (over) => ({ id: "m", kind: "washer", name: "Washer", state: "running", phase: "wash", door: "closed", since: null, starts: null, ends: null, ...over });
const options = (over) => ({ machine: machine(), motion: "full", size: "page", asleep: false, ...over });
const host = () => { const h = document.createElement("div"); document.body.append(h); return h; };
const layer = (h, name) => h.firstElementChild.shadowRoot.querySelector(`[data-layer="${name}"]`);
const lights = (h) => Object.fromEntries([...h.firstElementChild.shadowRoot.querySelectorAll("[data-tone]")].filter((e) => Number(e.style.opacity) > 0).map((e) => [e.dataset.tone, Number(e.style.opacity)]));
const turnOf = (h) => Number(/rotate\((-?[\d.]+)deg\)/.exec(layer(h, "drum").style.transform)[1]);

test("no frame is asked for while nothing moves, hidden or asleep", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options({ machine: machine({ state: "done" }) }));
  run(1000);
  assert.equal(asked.size, 0, "done");
  m.update(options());
  run(1000);
  assert.equal(asked.size, 1, "wash");
  m.update(options({ asleep: true }));
  assert.equal(asked.size, 0, "asleep");
  m.update(options());
  assert.equal(asked.size, 1, "awake");
  visibility(true);
  assert.equal(asked.size, 0, "hidden");
  m.update(options({ machine: machine({ phase: "rinse" }) }));
  assert.equal(asked.size, 0, "a new phase while hidden");
  visibility(false);
  assert.equal(asked.size, 1, "shown");
  m.update(options({ motion: "still" }));
  assert.equal(asked.size, 0, "still");
  m.destroy();
});

test("two machines share one loop", async () => {
  const { mountMachine } = await fresh();
  const a = mountMachine(host(), options()), b = mountMachine(host(), options());
  run(100);
  assert.equal(asked.size, 1);
  a.destroy();
  assert.equal(asked.size, 1);
  b.destroy();
  assert.equal(asked.size, 0);
});

test("a new state blends within 500 ms and keeps the drum's angle", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options());
  run(3000);
  const before = turnOf(h);
  m.update(options({ machine: machine({ phase: "spin" }) }));
  step(20);
  assert.ok(Math.abs(turnOf(h) - before) < 15, `${before} ${turnOf(h)}`);
  const ring = () => Number(layer(h, "laundry-fast").style.opacity) + Number(layer(h, "laundry-spin").style.opacity);
  assert.ok(ring() < .2);
  run(500);
  assert.ok(ring() >= .99, `${ring()}`);
  m.destroy();
});

test("pause stops the drum where it is", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options());
  run(3000);
  const before = turnOf(h);
  m.update(options({ machine: machine({ state: "paused" }) }));
  run(520);
  const stopped = turnOf(h);
  const coasted = (stopped - before + 360) % 360;
  assert.ok(coasted > 0 && coasted < 90, `${coasted}`);
  const foam = layer(h, "foam-0").style.transform;
  run(3000);
  assert.equal(turnOf(h), stopped);
  assert.equal(layer(h, "foam-0").style.transform, foam, "the water stands too");
  assert.equal(Number(layer(h, "pause").style.opacity), 1);
  assert.equal(asked.size, 0, "the mark's pulse is CSS");
  m.update(options());
  step(20);
  assert.ok(Math.abs(turnOf(h) - stopped) < 5);
  m.destroy();
});

test("a machine paused in the spin keeps its laundry on the wall", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options({ machine: machine({ state: "paused", phase: "spin" }) }));
  assert.equal(Number(layer(h, "laundry-spin").style.opacity), 1);
  m.destroy();
});

test("a picture's URL carries the module's version", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options());
  const srcs = [...h.firstElementChild.shadowRoot.querySelectorAll("img")].map((i) => i.src);
  assert.ok(srcs.length > 5);
  for (const s of srcs) assert.match(s, new RegExp(`/art/appliances/[a-z-]+\\.webp\\?v=${copies}$`));
  m.destroy();
});

test("washer_dryer drying is the washer with the dryer's light", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options({ machine: machine({ kind: "washer_dryer", phase: "dry" }) }));
  assert.match(layer(h, "body").src, /washer-closed/);
  assert.equal([...h.firstElementChild.shadowRoot.querySelectorAll("[data-tone]")].find((e) => Number(e.style.opacity) > 0).dataset.tone, "heat");
  m.destroy();
});

test("a picture that fails to load leaves name and state, no broken image", async () => {
  const { mountMachine } = await fresh();
  const h = host(), label = document.createElement("p");
  label.textContent = "Washer";
  const m = mountMachine(h, options());
  h.append(label);
  layer(h, "foam")?.dispatchEvent(new window.Event("error"));
  layer(h, "laundry").dispatchEvent(new window.Event("error"));
  assert.equal(layer(h, "laundry"), null);
  run(100);
  assert.equal(asked.size, 1, "a layer less, the machine still turns");
  layer(h, "body").dispatchEvent(new window.Event("error"));
  assert.equal(h.querySelector("[data-failed]").shadowRoot.querySelectorAll("img, canvas").length, 0);
  assert.equal(asked.size, 0);
  m.update(options({ machine: machine({ phase: "spin" }) }));
  assert.equal(h.textContent, "Washer");
  m.destroy();
});

const motionOf = (h) => h.firstElementChild.dataset.motion;

test("under 20 frames a second for 5 s the machine turns calm, after 5 s more it stands still", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options());
  run(4500, 60);
  run(1500, 20);
  run(4500, 60);
  assert.equal(motionOf(h), "full", "short spells do not count");
  run(1500, 60);
  assert.equal(motionOf(h), "calm");
  run(3500, 60);
  run(8000, 20);
  assert.equal(motionOf(h), "calm", "measured anew: calm is quick enough");
  const other = host(), n = mountMachine(other, options());
  assert.equal(motionOf(other), "calm", "a machine mounted later too");
  run(6500, 60);
  assert.deepEqual([motionOf(h), motionOf(other), asked.size], ["still", "still", 0]);
  m.destroy(); n.destroy();
});

test("a machine set to calm that is slow stands still at once", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options({ motion: "calm" }));
  run(6500, 60);
  assert.equal(motionOf(h), "still");
  m.destroy();
});

test("a blocked moment, or a page that comes back, is not slow drawing", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options());
  for (let i = 0; i < 12; i++) { step(960); run(200, 20); }
  assert.equal(motionOf(h), "full", "one long frame in every second");
  for (let i = 0; i < 3; i++) { run(4500, 60); visibility(true); now += 7000; visibility(false); }
  assert.equal(motionOf(h), "full", "hidden in between");
  for (let i = 0; i < 3; i++) { run(4500, 60); step(3000); }
  assert.equal(motionOf(h), "full", "blocked for long in between");
  m.destroy();
});

test("measured anew the machine has its own motion again", async () => {
  const { mountMachine, measureAnew } = await fresh();
  const h = host(), m = mountMachine(h, options());
  run(13000, 60);
  assert.equal(motionOf(h), "still");
  measureAnew();
  assert.deepEqual([motionOf(h), asked.size], ["full", 1]);
  run(4500, 60);
  assert.equal(motionOf(h), "full", "from the beginning");
  run(2000, 60);
  assert.equal(motionOf(h), "calm");
  m.destroy();
});

test("the pause mark pulses a few times and then rests, visible; asleep it waits instead of beginning anew", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options({ machine: machine({ state: "paused" }) })), css = h.firstElementChild.shadowRoot.querySelector("style").textContent;
  assert.doesNotMatch(css, /infinite/);
  assert.match(css, /:host\(\[data-scene="paused"\]\[data-motion="full"\]\) \.pause \{ animation: pulse 2\.4s ease-in-out 3; \}/);
  assert.match(css, /:host\(\[data-asleep\]\) \.pause \{ animation-play-state: paused; \}/);
  assert.equal(Number(layer(h, "pause").style.opacity), 1);
  m.destroy();
});

test("the system's reduced motion means still", async () => {
  const { mountMachine } = await fresh();
  reduce.matches = true;
  const h = host(), m = mountMachine(h, options());
  assert.equal(asked.size, 0);
  assert.equal(h.firstElementChild.dataset.motion, "still");
  reduce.matches = false;
  for (const f of reduce.set) f();
  assert.equal(asked.size, 1);
  m.destroy();
});

test("the display counts minutes to the end or the start, else nothing", async () => {
  const { displayText } = await fresh();
  const at = Date.UTC(2026, 0, 1, 12);
  const inMin = (n) => new Date(at + n * 60000);
  assert.equal(displayText(machine({ ends: inMin(75) }), at), "1:15");
  assert.equal(displayText(machine({ ends: inMin(4.2) }), at), "0:05");
  assert.equal(displayText(machine({ ends: inMin(0) }), at), "");
  assert.equal(displayText(machine({ ends: inMin(-3) }), at), "");
  assert.equal(displayText(machine({}), at), "");
  assert.equal(displayText(machine({ state: "delayed", starts: inMin(620), ends: inMin(700) }), at), "10:20");
  for (const state of ["off", "ready", "paused", "done", "error", "offline"]) assert.equal(displayText(machine({ state, ends: inMin(9) }), at), "", state);
});

test("destroy leaves no loop, listener or canvas", async () => {
  const { mountMachine } = await fresh();
  const listeners = new Set(), add = document.addEventListener, remove = document.removeEventListener;
  document.addEventListener = function (t, f, o) { listeners.add(f); return add.call(this, t, f, o); };
  document.removeEventListener = function (t, f, o) { listeners.delete(f); return remove.call(this, t, f, o); };
  reduce.set.clear();
  const h = host(), m = mountMachine(h, options({ machine: machine({ ends: new Date(Date.now() + 3600000) }) }));
  run(200);
  assert.ok(listeners.size && reduce.set.size);
  m.destroy();
  assert.deepEqual([asked.size, listeners.size, reduce.set.size, h.childElementCount], [0, 0, 0, 0]);
  m.destroy();
  m.update(options());
  assert.equal(asked.size, 0);
  document.addEventListener = add; document.removeEventListener = remove;
});

// ---- Sizes and a canvas that notes its calls, which the DOM here does not have

function sized(t, start) {
  let size = start;
  const observers = [], calls = [], P = window.HTMLElement.prototype;
  const names = ["offsetWidth", "offsetHeight", "clientWidth", "clientHeight"], old = names.map((n) => Object.getOwnPropertyDescriptor(P, n));
  for (const n of names) Object.defineProperty(P, n, { configurable: true, get: () => size });
  globalThis.ResizeObserver = class { constructor(f) { this.f = f; } observe() { observers.push(this.f); } disconnect() {} };
  const context = (canvas) => new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : String(k).startsWith("create") ? () => ({ addColorStop() {} }) : () => { calls.push(`${canvas.dataset.layer}.${String(k)}`); }),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  const C = window.HTMLCanvasElement.prototype, get = C.getContext;
  C.getContext = function () { return (this.fake ??= context(this)); };
  t.after(() => {
    names.forEach((n, i) => (old[i] ? Object.defineProperty(P, n, old[i]) : delete P[n]));
    C.getContext = get; delete globalThis.ResizeObserver;
  });
  return {
    resize(v) { size = v; for (const f of observers) f(); },
    painted: () => calls.filter((c) => c.startsWith("live.") && c !== "live.clearRect").length,
    reset: () => { calls.length = 0; },
  };
}

test("scenes of one light blend without the light of the one before", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options({ machine: machine({ state: "error" }) }));
  assert.deepEqual(Object.keys(lights(h)), ["alert"]);
  m.update(options({ machine: machine({ state: "ready" }) }));
  run(1000);
  assert.deepEqual(Object.keys(lights(h)), ["light"]);
  m.update(options({ machine: machine({ state: "delayed" }) }));
  for (let i = 0; i < 30; i++) { assert.ok(!("alert" in lights(h)), "no fault, no coral"); step(20); }
  m.update(options());
  run(1000);
  const water = lights(h).water;
  m.update(options({ machine: machine({ phase: "rinse" }) }));
  for (let i = 0; i < 30; i++) { assert.deepEqual(lights(h), { water }, `${i * 20} ms`); step(20); }
  m.destroy();
});

test("a change in the middle of a blend does not jump the light", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options());
  m.update(options({ machine: machine({ phase: "dry" }) }));
  run(240);
  const before = lights(h);
  assert.deepEqual(Object.keys(before).sort(), ["heat", "water"]);
  m.update(options());
  assert.deepEqual(lights(h), before);
  run(600);
  assert.deepEqual(Object.keys(lights(h)), ["water"]);
  m.destroy();
});

test("a new size paints the standing water again", async (t) => {
  const dom = sized(t, 0), { mountMachine } = await fresh();
  for (const [name, over] of [["still", { motion: "still" }], ["paused", { machine: machine({ state: "paused" }) }], ["asleep", { asleep: true }]]) {
    dom.resize(0);
    const m = mountMachine(host(), options(over));
    for (const v of [300, 200]) {
      dom.reset(); dom.resize(v);
      assert.ok(dom.painted() > 5, `${name} at ${v}`);
      assert.equal(asked.size, 0, name);
    }
    m.destroy();
  }
});

test("nothing is painted or asked for while the machine has no size", async (t) => {
  const dom = sized(t, 300), { mountMachine } = await fresh();
  const m = mountMachine(host(), options());
  run(200);
  assert.ok(dom.painted() > 5);
  dom.resize(0); dom.reset();
  assert.equal(asked.size, 0);
  m.update(options({ machine: machine({ phase: "rinse" }) }));
  dom.reset(); run(500);
  assert.deepEqual([asked.size, dom.painted()], [0, 0]);
  dom.resize(300);
  assert.equal(asked.size, 1);
  m.destroy();
});

test("a dryer's canvas paints in the steam and only then", async (t) => {
  const dom = sized(t, 300), { mountMachine } = await fresh();
  const m = mountMachine(host(), options({ machine: machine({ kind: "dryer", phase: "dry" }) }));
  run(500);
  assert.equal(dom.painted(), 0);
  m.update(options({ machine: machine({ kind: "dryer", phase: "steam" }) }));
  run(1000);
  assert.ok(dom.painted() > 50);
  m.update(options({ machine: machine({ kind: "dryer", phase: "dry" }) }));
  run(700); dom.reset(); run(500);
  assert.equal(dom.painted(), 0);
  m.destroy();
});

test("a fault with an open door is the open picture in the light of the fault", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options({ machine: machine({ state: "error", door: "open" }) })), el = h.firstElementChild;
  assert.ok("open" in el.dataset);
  assert.deepEqual(Object.keys(lights(h)), ["alert"]);
  m.update(options({ machine: machine({ state: "error" }) }));
  assert.ok(!("open" in el.dataset));
  m.destroy();
});

test("an open picture that fails leaves the machine closed, in its own state", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options({ machine: machine({ state: "done", door: "open" }) })), el = h.firstElementChild;
  layer(h, "open").dispatchEvent(new window.Event("error"));
  assert.ok(!("open" in el.dataset) && !("failed" in el.dataset));
  assert.equal(el.dataset.scene, "done");
  m.destroy();
});

test("a picture that failed is tried again with the next state or when the page is seen again", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options()), el = h.firstElementChild;
  const lose = () => layer(h, "body").dispatchEvent(new window.Event("error"));
  lose();
  m.update(options());
  assert.ok("failed" in el.dataset, "the same state tries nothing");
  m.update(options({ machine: machine({ phase: "rinse" }) }));
  assert.ok(!("failed" in el.dataset) && layer(h, "body"));
  lose();
  visibility(true); visibility(false);
  assert.ok(!("failed" in el.dataset) && layer(h, "body"));
  m.destroy();
});

test("a part of the machine that failed is tried again with the next state or when the page is seen again", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options());
  const names = ["drum", "garment-shirt", "laundry"], order = () => [...layer(h, "hole").children].map((e) => e.dataset.layer);
  const before = order();
  const lose = () => { for (const n of names) layer(h, n).dispatchEvent(new window.Event("error")); };
  lose();
  m.update(options());
  assert.deepEqual(names.map((n) => layer(h, n)), [null, null, null], "the same state tries nothing");
  m.update(options({ machine: machine({ phase: "rinse" }) }));
  assert.deepEqual(order(), before, "each in its place");
  lose();
  assert.equal(layer(h, "drum"), null);
  visibility(true); visibility(false);
  assert.deepEqual(order(), before);
  m.destroy();
  const d = host(), n = mountMachine(d, options({ machine: machine({ kind: "dishwasher", phase: null }) }));
  layer(d, "dishwasher-arm-top").dispatchEvent(new window.Event("error"));
  assert.equal(layer(d, "dishwasher-arm-top"), null);
  n.update(options({ machine: machine({ kind: "dishwasher", state: "done", phase: null }) }));
  assert.ok(layer(d, "dishwasher-arm-top"));
  n.destroy();
});

test("an open picture that failed is tried again too, once per try", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options({ machine: machine({ state: "done", door: "open" }) })), el = h.firstElementChild;
  layer(h, "open").dispatchEvent(new window.Event("error"));
  assert.equal(layer(h, "open"), null);
  m.update(options({ machine: machine({ state: "done", door: "open" }) }));
  assert.equal(layer(h, "open"), null, "the same state tries nothing");
  m.update(options({ machine: machine({ state: "ready", door: "open" }) }));
  assert.ok(layer(h, "open") && "open" in el.dataset);
  layer(h, "open").dispatchEvent(new window.Event("error"));
  assert.equal(el.dataset.scene, "ready");
  visibility(true); visibility(false);
  assert.ok(layer(h, "open") && "open" in el.dataset);
  m.destroy();
});

test("the pause mark leaves from where its pulse is", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options({ machine: machine({ state: "paused" }) }));
  run(600);
  globalThis.getComputedStyle = (node) => ({ opacity: node.dataset.layer === "pause" ? "0.4" : "1" });
  m.update(options());
  delete globalThis.getComputedStyle;
  const mark = () => Number(layer(h, "pause").style.opacity);
  assert.equal(mark(), .4);
  step(20); step(20);
  assert.ok(mark() < .4 && mark() > .3, `${mark()}`);
  run(600);
  assert.equal(mark(), 0);
  m.destroy();
});

test("a late error of a replaced picture leaves the new machine alone", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options()), old = layer(h, "body");
  m.update(options({ machine: machine({ kind: "dryer", phase: "dry" }) }));
  old.dispatchEvent(new window.Event("error"));
  assert.ok(!("failed" in h.firstElementChild.dataset) && layer(h, "body"));
  m.destroy();
});

test("the machine shows only once its body has loaded", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options()), frame = h.firstElementChild.shadowRoot.querySelector(".frame");
  assert.ok("waiting" in frame.dataset);
  layer(h, "body").dispatchEvent(new window.Event("load"));
  assert.ok(!("waiting" in frame.dataset));
  m.destroy();
});

test("between two turns of anticrease the loop rests", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options({ machine: machine({ kind: "dryer", state: "done", phase: "anticrease" }) }));
  run(3000);
  assert.equal(asked.size, 1);
  run(1200);
  assert.equal(asked.size, 0);
  const before = turnOf(h);
  t.mock.timers.tick(16000);
  assert.equal(asked.size, 1);
  run(2000);
  assert.ok(Math.abs(turnOf(h) - before) > 30);
  run(2400);
  assert.equal(asked.size, 0);
  m.destroy();
  t.mock.timers.tick(30000);
  assert.equal(asked.size, 0);
});

test("the display changes when a minute is over for its end, not for the clock", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { mountMachine } = await fresh();
  let clock = 1_000_000_000_000, looked = 0;
  const m = mountMachine(host(), options({ motion: "still", now: () => { looked++; return clock; }, machine: machine({ ends: new Date(clock + 90_000) }) }));
  const seen = looked;
  t.mock.timers.tick(29_000);
  assert.equal(looked, seen);
  clock += 31_000; t.mock.timers.tick(2_000);
  assert.equal(looked, seen + 1);
  m.destroy();
});

// Opened with its door open, a machine must stand where it belongs: only a door that opens before one's eyes moves it.
test("the picture moves only when the door itself changes", async () => {
  const { mountMachine } = await fresh();
  const h = host(), at = (door) => options({ machine: machine({ state: "done", door }) }), m = mountMachine(h, at("open")), el = h.firstElementChild;
  assert.ok("open" in el.dataset && !("turning" in el.dataset), "at the beginning");
  m.update(at("open"));
  assert.ok(!("turning" in el.dataset), "nothing new");
  m.update(at("closed"));
  assert.ok("turning" in el.dataset, "closed while seen");
  await new Promise((r) => setTimeout(r, 700));
  assert.ok(!("turning" in el.dataset), "and at rest again");
  m.update({ ...at("closed"), asleep: true });
  m.update({ ...at("open"), asleep: true });
  assert.ok("open" in el.dataset && !("turning" in el.dataset), "not while nobody sees it");
  m.destroy();
  const css = h.innerHTML, sheet = mountMachine(h, at("open")), text = h.firstElementChild.shadowRoot.querySelector("style").textContent;
  assert.equal(css, "");
  assert.doesNotMatch(text.replace(/:host\(\[data-turning\]\)[^{]*\{[^}]*\}/g, ""), /\.frame[^{]*\{[^}]*transition|\.glass, \.open \{ transition/);
  sheet.destroy();
});

test("a printer: the bed and the print follow the percent without the loop; the head goes in it, stands in a pause and goes on", async () => {
  const { mountMachine } = await fresh();
  const h = host(), print = (percent, state = "running", motion = "full") => options({ motion, machine: machine({ kind: "printer_3d", state, phase: "print", door: null, since: new Date(0), print: { percent } }) }), m = mountMachine(h, print(40));
  const cut = () => layer(h, "printer-print").style.clipPath, lift = () => layer(h, "lift").style.transform, head = () => layer(h, "printer-head").style.transform;
  assert.match(cut(), /^inset\(60%/);
  const was = lift(), first = head();
  m.update(print(41));
  assert.match(cut(), /^inset\(59%/); assert.notEqual(lift(), was);
  run(700); assert.notEqual(head(), first);
  m.update(print(41, "paused")); run(700);
  const stands = head(); run(700);
  assert.deepEqual([head(), asked.size], [stands, 0]);
  m.update(print(41, "done")); run(700);
  assert.match(cut(), /^inset\(0%/); assert.equal(asked.size, 0);
  m.update(print(41, "running", "still")); assert.equal(asked.size, 0);
  m.destroy();
});
test("a battery's window follows its level, also while its state stays", async () => {
  const { mountMachine } = await fresh();
  const h = host(), battery = (level) => options({ machine: machine({ kind: "battery", state: "charging", phase: null, door: null, level }) }), m = mountMachine(h, battery(40)), high = () => layer(h, "charge").style.height;
  assert.equal(high(), "40%");
  m.update(battery(41));
  assert.equal(high(), "41%");
  m.update(battery(null));
  assert.equal(high(), "0%");
  run(1000);
  assert.equal(asked.size, 0, "nothing moves");
  m.destroy();
});
