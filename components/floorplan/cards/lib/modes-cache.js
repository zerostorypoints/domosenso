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
  return hash128(JSON.stringify(canon));
}

// A 128-bit string hash in plain JS (cyrb128). Not crypto.subtle: that exists only in a secure
// context, and Home Assistant at home is often plain http (the media screen's kiosk is), where the
// key threw and the modes never loaded. A cache key needs spread, not secrecy.
function hash128(str) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}

const abortError = () => new DOMException("modes load aborted", "AbortError");

// The worker's URL with this module's own query: Home Assistant serves /local/ for 31 days without
// asking again, and the installed cards' `?v=<hash>` is what makes a new version load; a worker
// fetched without it would keep an old solver on a kiosk after a redeploy. The same rule as a dynamic
// import() (docs/COMPATIBILITY.md, "Installed card modules").
export const workerUrl = (base = import.meta.url) => new URL(`./modes-worker.js${new URL(base).search}`, base);

// A browser gets a module worker; anything else (node tests, no Worker) computes in-process.
export const defaultWorker = typeof Worker !== "undefined"
  ? () => new Worker(workerUrl(), { type: "module" })
  : null;

// Cancellation is per loader: a new load aborts the previous one, whose late worker result is ignored.
// `signal` aborts a load from outside too (the card's space changed, or it left the page).
export function createModesLoader({ worker = defaultWorker, store = idbStore() } = {}) {
  let current = null;
  return {
    load(space, opts = {}, signal) {
      current?.abort();
      const run = { aborted: false, worker: null, reject: null, abort() {
        if (run.aborted) return;
        run.aborted = true;
        run.worker?.terminate?.();
        run.reject?.(abortError());
      } };
      current = run;
      return new Promise((resolve, reject) => {
        run.reject = reject;
        if (signal?.aborted) { run.abort(); return; }
        signal?.addEventListener?.("abort", () => run.abort(), { once: true });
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

// A worker that cannot start or fails mid-solve must not take the map down: the same solver runs here.
function viaWorker(makeWorker, run, key, space, opts) {
  const inline = () => packRoom(roomModes(space, opts));
  return new Promise((resolve, reject) => {
    let w;
    try { w = makeWorker(); } catch { resolve(inline()); return; }
    run.worker = w;
    const fail = () => {
      w.terminate?.();
      if (run.aborted) return;
      try { resolve(inline()); } catch (e) { reject(e); }
    };
    w.onmessage = ({ data }) => {
      if (data.key !== key || run.aborted) return;
      w.terminate?.();
      resolve(data.packed);
    };
    w.onerror = (e) => { e?.preventDefault?.(); fail(); };
    w.onmessageerror = fail;
    try { w.postMessage({ key, space, opts }); } catch { fail(); }
  });
}

// IndexedDB, with every failure turned into a no-op (private windows, kiosk profiles, quota).
export function idbStore({ timeoutMs = 1000 } = {}) {
  let db = null;
  // A browser that never answers open() (a stuck upgrade, a locked profile) must not hold the map.
  const open = () => (db ??= new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    const done = (v) => { clearTimeout(timer); resolve(v); };
    try {
      const req = globalThis.indexedDB.open("domosenso-floorplan", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("modes");
      req.onsuccess = () => done(req.result);
      // preventDefault keeps the browser from logging the failure.
      req.onerror = (e) => { e?.preventDefault?.(); done(null); };
      req.onblocked = () => done(null);
    } catch { done(null); }
  }));
  const request = (mode, fn) => open().then((d) => new Promise((resolve) => {
    if (!d) return resolve(undefined);
    try {
      const tx = d.transaction("modes", mode);
      const r = fn(tx.objectStore("modes"));
      tx.oncomplete = () => resolve(r?.result);
      tx.onerror = (e) => { e?.preventDefault?.(); resolve(undefined); };
      tx.onabort = () => resolve(undefined);
    } catch { resolve(undefined); }
  }));
  return {
    get: (key) => request("readonly", (s) => s.get(key)),
    put: (key, value) => request("readwrite", (s) => s.put(value, key)).then(() => undefined),
  };
}
