// The browser client of the live feed (SPEC-084 §5). A card loads it from the relay's origin:
//   const { openLiveFeed } = await import(`${base}/client.js`);
// Plain ES module; the worker is started from a Blob of worker.js's text because a page cannot
// start a cross-origin worker.

import { Latest, StepGrouper, decayEvent, decodeMessage } from "./live-core.js";

const epochNow = () => performance.timeOrigin + performance.now();

/**
 * @param {string} baseUrl the relay's origin, e.g. "http://host:8124"
 * @returns {Promise<{latest(mac: string, type?: number): object|null,
 *   status(): "live"|"stale"|"down",
 *   subscribe(type: 2|3, cb: (grid: bigint, frames: Map<string, DataView>) => void): () => void,
 *   onDecay(cb: (msg: object) => void): () => void, close(): void}>}
 */
export async function openLiveFeed(baseUrl) {
  const base = baseUrl.replace(/\/+$/, "");
  const res = await fetch(`${base}/worker.js`);
  if (!res.ok) throw new Error(`live feed: worker.js ${res.status}`);
  const blobUrl = URL.createObjectURL(new Blob([await res.text()], { type: "text/javascript" }));
  const worker = new Worker(blobUrl);
  URL.revokeObjectURL(blobUrl);

  const latest = new Latest();
  const subs = { 2: new Set(), 3: new Set() };
  const decay = new Set();
  const grouper = new StepGrouper((grid, frames) => {
    for (const cb of [...subs[2]]) cb(grid, frames);
  });
  let rafId = 0;

  const fire = (set, ...args) => {
    for (const cb of [...set]) {
      try { cb(...args); } catch (err) { console.error("live feed callback", err); }
    }
  };

  worker.onmessage = (e) => {
    const d = e.data;
    if (!d.msg) return; // {open} is for diagnostics only
    const msg = decodeMessage(d.msg);
    if (!msg) return;
    if (msg.type === 2) grouper.put(msg);
    else if (msg.type === 3) {
      fire(subs[3], ...decayEvent(msg));
      fire(decay, msg);
    } else latest.put(msg, d.at);
  };

  const tick = () => {
    worker.postMessage({ tick: true });
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
  worker.postMessage({ url: `${base.replace(/^http/, "ws")}/live` });

  const sub = (set, cb) => { set.add(cb); return () => set.delete(cb); };
  return {
    latest: (mac, type = 1) => latest.get(mac, type, epochNow()),
    status: () => latest.status(epochNow()),
    subscribe(type, cb) {
      if (!subs[type]) throw new Error("live feed: subscribe(type) takes 2 or 3");
      return sub(subs[type], cb);
    },
    onDecay: (cb) => sub(decay, cb),
    close() {
      cancelAnimationFrame(rafId);
      worker.postMessage({ close: true });
      worker.terminate();
      subs[2].clear(); subs[3].clear(); decay.clear();
    },
  };
}
