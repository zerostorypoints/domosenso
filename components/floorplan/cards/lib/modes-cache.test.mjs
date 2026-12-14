import { test } from "node:test";
import assert from "node:assert/strict";
import { modesKey, createModesLoader, loadModes, idbStore, SOLVER_VERSION, workerUrl } from "./modes-cache.js";
import { roomModes, packRoom, sampleMode } from "./modes.js";

const BOX = [[0, 0], [4, 0], [4, 5], [0, 5]];
const space = (over = {}) => ({
  polygons: [BOX], ceiling: 2.5, speakers: [{ x: 1, y: 1 }], boards: [{ key: "a", x: 2, y: 2 }], ...over,
});
const OPTS = { fMax: 60 };

// A worker that runs the solver in-process, like modes-worker.js does in a browser.
function fakeWorker({ hold } = {}) {
  const w = {
    calls: 0, onmessage: null, onerror: null,
    postMessage({ key, space: sp, opts }) {
      w.calls++;
      const go = () => w.onmessage?.({ data: { key, packed: packRoom(roomModes(sp, opts)) } });
      if (hold) hold.push(go); else queueMicrotask(go);
    },
    terminate() {},
  };
  return w;
}
const memStore = () => { const m = new Map(); return { m, get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); } }; };

test("SOLVER_VERSION is 1", () => assert.equal(SOLVER_VERSION, 1));

test("key changes with a moved wall, the ceiling, fMax, height or a moved speaker; not with an unrelated room", async () => {
  const base = await modesKey(space(), OPTS);
  assert.match(base, /^[0-9a-f]{32}$/);
  assert.equal(await modesKey(space(), OPTS), base);
  assert.notEqual(await modesKey(space({ polygons: [[[0, 0], [4.01, 0], [4.01, 5], [0, 5]]] }), OPTS), base);
  assert.notEqual(await modesKey(space({ ceiling: 2.6 }), OPTS), base);
  assert.notEqual(await modesKey(space(), { fMax: 80 }), base);
  assert.notEqual(await modesKey(space(), { ...OPTS, height: 1.2 }), base);
  assert.notEqual(await modesKey(space({ speakers: [{ x: 1.5, y: 1 }] }), OPTS), base);
  // Below the rounding (1 mm, 1 cm) nothing changes.
  assert.equal(await modesKey(space({ polygons: [[[0, 0], [4.0001, 0], [4, 5], [0, 5]]], speakers: [{ x: 1.001, y: 1 }] }), OPTS), base);
  // An unrelated room is not part of the space, so it cannot be part of the key.
  assert.equal(await modesKey(space({ other: [[[9, 9], [10, 9], [10, 10]]] }), OPTS), base);
});

test("the key needs no crypto.subtle: a page served over plain http (the kiosk) has none", async () => {
  const want = await modesKey(space(), OPTS);
  const saved = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { value: {}, configurable: true });
  try {
    assert.equal(await modesKey(space(), OPTS), want);
  } finally {
    Object.defineProperty(globalThis, "crypto", saved);
  }
});

test("a stored room is returned without calling the worker", async () => {
  const store = memStore();
  const w1 = fakeWorker();
  const first = await createModesLoader({ worker: () => w1, store }).load(space(), OPTS);
  assert.equal(w1.calls, 1);
  assert.equal(store.m.size, 1);
  const w2 = fakeWorker();
  const again = await createModesLoader({ worker: () => w2, store }).load(space(), OPTS);
  assert.equal(w2.calls, 0);
  assert.equal(again.modes.length, first.modes.length);
  const m = again.modes.at(-1);
  assert.equal(sampleMode(again, m, 2, 2, 0.5), sampleMode(first, m, 2, 2, 0.5));
  assert.ok(again.modes[0].atBoards instanceof Map);
});

test("a throwing store still resolves by computing", async () => {
  const store = { get: async () => { throw new Error("no idb"); }, put: async () => { throw new Error("no idb"); } };
  const room = await loadModes(space(), OPTS, { worker: () => fakeWorker(), store });
  assert.ok(room.modes.length > 0);
});

test("without a worker factory it computes in-process", async () => {
  const room = await loadModes(space(), OPTS, { worker: null, store: memStore() });
  assert.ok(room.modes.length > 0);
});

test("a second call aborts the first; the first's result is never returned", async () => {
  const hold = [];
  const loader = createModesLoader({ worker: () => fakeWorker({ hold }), store: memStore() });
  const p1 = loader.load(space(), OPTS);
  const r1 = p1.then(() => "resolved", (e) => e.name);
  await new Promise((r) => setTimeout(r, 20));
  const p2 = loader.load(space({ ceiling: 3 }), OPTS);
  assert.equal(await r1, "AbortError");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(hold.length, 2);
  hold[0](); // the late result of the first
  hold[1]();
  const room = await p2;
  assert.equal(room.ceiling, 3);
});

test("a worker that fires onerror falls back to computing in-process", async () => {
  const bad = { postMessage() { queueMicrotask(() => bad.onerror?.({ message: "boom" })); }, terminate() {} };
  const room = await loadModes(space(), OPTS, { worker: () => bad, store: memStore() });
  assert.ok(room.modes.length > 0);
  const thrower = await loadModes(space(), OPTS, { worker: () => { throw new Error("no worker"); }, store: memStore() });
  assert.ok(thrower.modes.length > 0);
});

test("an IndexedDB open that never answers is a no-op store within about 1 s", async () => {
  const prev = globalThis.indexedDB;
  globalThis.indexedDB = { open: () => ({}) };
  try {
    const store = idbStore();
    const t0 = Date.now();
    assert.equal(await store.get("k"), undefined);
    assert.ok(Date.now() - t0 < 1500);
    const room = await loadModes(space(), OPTS, { worker: null, store });
    assert.ok(room.modes.length > 0);
  } finally { globalThis.indexedDB = prev; }
});

test("an AbortSignal aborts a load: it rejects with AbortError and its worker is terminated", async () => {
  const hold = [];
  let terminated = 0;
  const loader = createModesLoader({ worker: () => ({ ...fakeWorker({ hold }), terminate() { terminated++; } }), store: memStore() });
  const ctl = new AbortController();
  const r = loader.load(space(), OPTS, ctl.signal).then(() => "resolved", (e) => e.name);
  await new Promise((res) => setTimeout(res, 20));
  ctl.abort();
  assert.equal(await r, "AbortError");
  assert.equal(terminated, 1);
  const pre = new AbortController();
  pre.abort();
  assert.equal(await loader.load(space(), OPTS, pre.signal).then(() => "resolved", (e) => e.name), "AbortError");
});

test("the worker's URL carries the module's ?v= query, as a dynamic import() does (/local/ is cached 31 days)", () => {
  assert.equal(workerUrl("http://ha/local/domosenso/floorplan/1.0.0/cards/lib/modes-cache.js?v=ab12cd34").href,
    "http://ha/local/domosenso/floorplan/1.0.0/cards/lib/modes-worker.js?v=ab12cd34");
  assert.equal(workerUrl("http://ha/x/lib/modes-cache.js").href, "http://ha/x/lib/modes-worker.js");
  assert.match(workerUrl().href, /modes-worker\.js$/);
});
