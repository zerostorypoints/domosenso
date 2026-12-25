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
  assert.ok(Number(layer(h, "pause").style.opacity) > .3);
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

test("under 20 frames a second for 5 s the machine turns calm until reload", async () => {
  const { mountMachine } = await fresh();
  const h = host(), m = mountMachine(h, options());
  const motion = () => h.firstElementChild.dataset.motion;
  run(4500, 60);
  run(1500, 20);
  run(4500, 60);
  assert.equal(motion(), "full", "short spells do not count");
  run(3000, 60);
  assert.equal(motion(), "calm");
  run(8000, 20);
  assert.equal(motion(), "calm");
  const other = host(), n = mountMachine(other, options());
  assert.equal(other.firstElementChild.dataset.motion, "calm", "a machine mounted later too");
  m.destroy(); n.destroy();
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
  assert.equal(displayText(machine({ ends: inMin(-3) }), at), "0:00");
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
