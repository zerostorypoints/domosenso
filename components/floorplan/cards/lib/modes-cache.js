// The room modes of a space, computed once in a worker and kept in IndexedDB under a hash of
// everything that shapes them. The cache stores the packed room (modes.js packRoom).
import { roomModes, packRoom, unpackRoom } from "./modes.js";

// Bump when the solver's output changes for the same input, so old cached rooms are not reused.
export const SOLVER_VERSION = 1;

const round = (v, step) => Math.round(v / step) * step;
const mm = (v) => round(v, 0.001);
const cm = (v) => round(v, 0.01);

// Canonical, order-stable JSON of what the solver reads. Rounding keeps a re-drawn plan with
// sub-millimetre noise on the same key. Only the space's own polygons, speakers and boards count.
export async function modesKey(space, { fMax = 250, c = 343, height = 1.0 } = {}) {
  const canon = {
    v: SOLVER_VERSION,
    polygons: (space.polygons ?? []).map((p) => p.map(([x, y]) => [mm(x), mm(y)])),
    ceiling: space.ceiling ?? 2.5,
    fMax, c, height,
    speakers: (space.speakers ?? []).map((s) => [cm(s.x), cm(s.y), s.z == null ? null : cm(s.z)]),
    boards: (space.boards ?? []).map((b) => [b.key, cm(b.x), cm(b.y), b.z == null ? null : cm(b.z)]),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(canon));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const abortError = () => new DOMException("modes load aborted", "AbortError");

// A browser gets a module worker; anything else (node tests, no Worker) computes in-process.
export const defaultWorker = typeof Worker !== "undefined"
  ? () => new Worker(new URL("./modes-worker.js", import.meta.url), { type: "module" })
  : null;

// Cancellation is per loader: a new load aborts the previous one, whose late worker result is ignored.
export function createModesLoader({ worker = defaultWorker, store = idbStore() } = {}) {
  let current = null;
  return {
    load(space, opts = {}) {
      current?.abort();
      const run = { aborted: false, worker: null, reject: null, abort() {
        run.aborted = true;
        run.worker?.terminate?.();
        run.reject?.(abortError());
      } };
      current = run;
      return new Promise((resolve, reject) => {
        run.reject = reject;
        compute(space, opts, run, worker, store).then(resolve, reject);
      });
    },
  };
}

export function loadModes(space, opts, { worker = defaultWorker, store = idbStore() } = {}) {
  return createModesLoader({ worker, store }).load(space, opts);
}

async function compute(space, opts, run, makeWorker, store) {
  const key = await modesKey(space, opts);
  if (run.aborted) throw abortError();
  let hit;
  try { hit = await store.get(key); } catch { hit = undefined; }
  if (run.aborted) throw abortError();
  if (hit) return unpackRoom(hit);
  let packed;
  if (makeWorker) packed = await viaWorker(makeWorker, run, key, space, opts);
  else packed = packRoom(roomModes(space, opts));
  if (run.aborted) throw abortError();
  try { await store.put(key, packed); } catch { /* a cache that fails is a cache that is off */ }
  return unpackRoom(packed);
}

function viaWorker(makeWorker, run, key, space, opts) {
  return new Promise((resolve, reject) => {
    const w = makeWorker();
    run.worker = w;
    w.onmessage = ({ data }) => {
      if (data.key !== key || run.aborted) return;
      w.terminate?.();
      resolve(data.packed);
    };
    w.onerror = (e) => { w.terminate?.(); reject(e instanceof Error ? e : new Error(e?.message ?? "modes worker failed")); };
    w.postMessage({ key, space, opts });
  });
}

// IndexedDB, with every failure turned into a no-op (private windows, kiosk profiles, quota).
export function idbStore() {
  let db = null;
  const open = () => (db ??= new Promise((resolve) => {
    try {
      const req = globalThis.indexedDB.open("domosenso-floorplan", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("modes");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  }));
  const request = (mode, fn) => open().then((d) => new Promise((resolve) => {
    if (!d) return resolve(undefined);
    try {
      const tx = d.transaction("modes", mode);
      const r = fn(tx.objectStore("modes"));
      tx.oncomplete = () => resolve(r?.result);
      tx.onerror = tx.onabort = () => resolve(undefined);
    } catch { resolve(undefined); }
  }));
  return {
    get: (key) => request("readonly", (s) => s.get(key)),
    put: (key, value) => request("readwrite", (s) => s.put(value, key)).then(() => undefined),
  };
}
