// The browser client of the live feed (SPEC-084 §5). A card loads it from the relay's origin:
//   const { openLiveFeed } = await import(`${base}/client.js`);
// Plain ES module; the worker is started from a Blob of worker.js's text because a page cannot
// start a cross-origin worker.

import { ANALYSIS_SOURCE, Latest, RHYTHM, ROOM, StepGrouper, decayEvent, decodeMessage, rhythmAt, roomAt } from "./live-core.js";

const epochNow = () => performance.timeOrigin + performance.now();

/**
 * Returns at once; the feed connects in the background. Until the first frame arrives (the relay
 * may boot after the page) `status()` is "down" and `latest()` is null, so a card shows Home
 * Assistant data. Fetching worker.js and the WebSocket both retry with back-off 0.5 -> 8 s.
 * @param {string} baseUrl the relay's origin, e.g. "http://host:8124"
 * @returns {Promise<{latest(mac: string, type?: number): object|null,
 *   status(): "live"|"stale"|"down",
 *   subscribe(type: 2|3, cb: (grid: bigint, frames: Map<string, DataView>) => void): () => void,
 *   onDecay(cb: (msg: object) => void): () => void,
 *   rhythm(): null|{bpm: number, confidence: number, state: string, periodMs: number,
 *     nextBeatAt: number|null, beatIndex: number, ageMs: number},
 *   room(): null|{bands: Float32Array, floor: boolean[], boards: number, laeq: number|null,
 *     grid: number, flags: number, at: number, ageMs: number},
 *   close(): void}>}
 *   rhythm(): the analysis service's tempo and next beat (SPEC-085 §6); nextBeatAt in
 *   performance.now() time, beatIndex the index of that beat.
 *   room(): the newest room frame (SPEC-093 Part A, type 17): 31 bands in dB SPL, already calibrated
 *   (NaN: no value), the bands at the microphones' floor, the boards averaged, the room's LAeq (dB, the
 *   energy mean of the boards' calibrated levels; null when none, Amendment 1), the receipt time (epoch
 *   ms) and its age; however old (the page decides what is fresh), null when none came.
 */
export async function openLiveFeed(baseUrl) {
  const base = baseUrl.replace(/\/+$/, "");
  const latest = new Latest();
  const subs = { 2: new Set(), 3: new Set() };
  const decay = new Set();
  let worker = null;
  let rafId = 0;
  let retryTimer = null;
  let closed = false;

  const fire = (set, ...args) => {
    for (const cb of [...set]) {
      try { cb(...args); } catch (err) { console.error("live feed callback", err); }
    }
  };
  const grouper = new StepGrouper((grid, frames) => fire(subs[2], grid, frames));

  const onWorker = (e) => {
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

  let delay = 500;
  async function start() {
    if (closed) return;
    let text;
    try {
      const res = await fetch(`${base}/worker.js`);
      if (!res.ok) throw new Error(`worker.js ${res.status}`);
      text = await res.text();
    } catch {
      if (closed) return;
      retryTimer = setTimeout(start, delay);
      delay = Math.min(delay * 2, 8000);
      return;
    }
    if (closed) return;
    const blobUrl = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
    worker = new Worker(blobUrl);
    URL.revokeObjectURL(blobUrl);
    worker.onmessage = onWorker;
    rafId = requestAnimationFrame(tick);
    worker.postMessage({ url: `${base.replace(/^http/, "ws")}/live` });
  }
  start();

  const sub = (set, cb) => { set.add(cb); return () => set.delete(cb); };
  return {
    latest: (mac, type = 1) => latest.get(mac, type, epochNow()),
    status: () => latest.status(epochNow()),
    subscribe(type, cb) {
      if (!subs[type]) throw new Error("live feed: subscribe(type) takes 2 or 3");
      return sub(subs[type], cb);
    },
    onDecay: (cb) => sub(decay, cb),
    rhythm: () => rhythmAt(latest.entry(ANALYSIS_SOURCE, RHYTHM), epochNow(), performance.timeOrigin),
    room: () => roomAt(latest.entry(ANALYSIS_SOURCE, ROOM), epochNow()),
    close() {
      closed = true;
      clearTimeout(retryTimer);
      cancelAnimationFrame(rafId);
      if (worker) { worker.postMessage({ close: true }); worker.terminate(); }
      subs[2].clear(); subs[3].clear(); decay.clear();
    },
  };
}
