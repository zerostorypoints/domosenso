// The live feed's pure core (SPEC-084 §4-§5): decode a relay message, keep the newest frame per
// (board, type) with the stale rule, group type-2 frames by grid step. No DOM, no worker: the
// worker (worker.js) and the page (client.js) wire it, `node --test` covers it.

export const PREFIX = 19;          // relay prefix: rx_ms f64 · age_us i32 · mac 6 · rssi i8
export const HEADER = 19;          // frame header
export const AGE_UNKNOWN = -2147483648; // INT32_MIN
export const STALE_MS = 150;
export const DOWN_MS = 1000;
export const GROUP_WAIT_MS = 60;
export const SEEN_WINDOW_MS = 2000;
export const REGRESSION_STEPS = 64;

const BANDS = 31;
const ONSETS = 16;

const hex2 = (b) => b.toString(16).padStart(2, "0");

/**
 * @param {ArrayBuffer} buf one relay message
 * @returns {null | {mac: string, rssi: number, ageMs: number|null, rxMs: number, type: number,
 *   flags: number, grid: number, seq: number, bands?: Float32Array, onsets?: Uint8Array,
 *   body?: Uint8Array}} null for anything this client does not know (version, type, size).
 *   `body` (types 2-4) is the payload after the 19-byte frame header.
 */
export function decodeMessage(buf) {
  if (!buf || buf.byteLength < PREFIX + HEADER) return null;
  const v = new DataView(buf);
  const f = PREFIX;
  if (v.getUint8(f) !== 0x44 || v.getUint8(f + 1) !== 0x53 || v.getUint8(f + 2) !== 1) return null;
  const type = v.getUint8(f + 3);
  if (type < 1 || type > 4) return null;
  const ageUs = v.getInt32(8, true);
  const mac = Array.from(new Uint8Array(buf, 12, 6), hex2).join(":");
  const msg = {
    mac,
    rssi: v.getInt8(18),
    ageMs: ageUs === AGE_UNKNOWN ? null : ageUs / 1000,
    rxMs: v.getFloat64(0, true),
    type,
    flags: v.getUint8(f + 4),
    seq: v.getUint16(f + 5, true),
    grid: Number(v.getBigInt64(f + 7, true)),
  };
  const p = f + HEADER;
  if (type === 1) {
    if (buf.byteLength < p + BANDS + ONSETS) return null;
    msg.bands = new Float32Array(BANDS);
    for (let i = 0; i < BANDS; i++) {
      const u = v.getUint8(p + i);
      msg.bands[i] = -u / 2; // 255 -> -127.5 dBFS, "below -127"
    }
    msg.onsets = new Uint8Array(buf.slice(p + BANDS, p + BANDS + ONSETS));
  } else {
    msg.body = new Uint8Array(buf.slice(p));
  }
  return msg;
}

/** DataView over a decoded message's payload (what FrameSource callbacks receive). */
export const payloadView = (msg) =>
  new DataView(msg.body.buffer, msg.body.byteOffset, msg.body.byteLength);

/** Type-3 payload (16 B, SPEC-082 Amendment 3). */
export function decodeDecay(view) {
  return {
    kind: view.getUint8(0),
    index: view.getUint8(1),
    startTsfUs: view.getBigUint64(2, true),
    edtMs: view.getUint16(10, true),
    t20Ms: view.getUint16(12, true),
    r2: view.getUint8(14) / 255,
    rangeDb: view.getUint8(15),
  };
}

export class Latest {
  constructor() {
    this._m = new Map();
    this._lastRx = -Infinity;
  }

  put(msg, nowMs) {
    this._m.set(`${msg.mac}|${msg.type}`, { msg, at: nowMs });
    this._lastRx = nowMs;
  }

  /** Age in ms at nowMs: the frame's age at the relay (negative = clock skew -> 0) plus the time
   *  since receipt. Unknown age counts as 0 at the relay, so such a frame still ages out. */
  _age(e, nowMs) {
    return Math.max(e.msg.ageMs ?? 0, 0) + (nowMs - e.at);
  }

  /** The newest frame of a board, or null when absent or older than 150 ms. */
  get(mac, type = 1, nowMs) {
    const e = this._m.get(`${mac}|${type}`);
    return e && this._age(e, nowMs) <= STALE_MS ? e.msg : null;
  }

  /** Boards that have a frame of `type` at all (drawn or not). */
  macs(type = 1) {
    const out = [];
    for (const k of this._m.keys()) if (k.endsWith(`|${type}`)) out.push(k.slice(0, -2));
    return out;
  }

  /** down: no frame for 1 000 ms; stale: frames arrive but none is fresh enough to draw. */
  status(nowMs) {
    if (!(nowMs - this._lastRx < DOWN_MS)) return "down";
    for (const e of this._m.values()) if (e.msg.type === 1 && this._age(e, nowMs) <= STALE_MS) return "live";
    return "stale";
  }
}

/**
 * Type-2 frames of the boards, one callback per grid step: when every board seen in the last 2 s
 * has sent that step, or 60 ms after the step's first frame. Frames without a clock (grid -1) or
 * with an unknown age (the relay found the board's TSF in another epoch: it roamed to another AP)
 * cannot be aligned and are ignored; they never reset the grouper for the other boards.
 * @param {(grid: bigint, frames: Map<string, DataView>) => void} emit
 * @param {{now?: () => number, setTimer?: Function, clearTimer?: Function}} [env]
 */
export class StepGrouper {
  constructor(emit, env = {}) {
    this._emit = emit;
    this._now = env.now ?? (() => performance.now());
    this._set = env.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this._clear = env.clearTimer ?? ((t) => clearTimeout(t));
    this._seen = new Map(); // mac -> last ms
    this._steps = new Map(); // grid -> {frames, timer}
    this._done = -Infinity;
  }

  /** Forget everything: after a clock reset (grid jumped back) or at a bogus far-future grid. */
  _reset() {
    for (const s of this._steps.values()) this._clear(s.timer);
    this._steps.clear();
    this._seen.clear();
    this._done = -Infinity;
  }

  put(msg) {
    if (msg.grid < 0 || msg.ageMs === null) return;
    // A grid more than 64 steps (~1.4 s) behind the last emitted one is a clock reset (gateway or
    // AP reboot), not a late frame. The same rule heals a single bogus far-future grid: that frame
    // is emitted, and the next real frame is "behind" it and resets.
    if (msg.grid < this._done - REGRESSION_STEPS) this._reset();
    const now = this._now();
    const cold = this._seen.size === 0; // nothing known about the boards: wait out the 60 ms
    this._seen.set(msg.mac, now); // a late frame still tells that its board is alive
    if (msg.grid <= this._done) return;
    let s = this._steps.get(msg.grid);
    if (!s) {
      s = { frames: new Map(), timer: null };
      s.timer = this._set(() => this._flush(msg.grid), GROUP_WAIT_MS);
      this._steps.set(msg.grid, s);
    }
    s.frames.set(msg.mac, payloadView(msg));
    if (cold) return;
    for (const [mac, t] of this._seen) {
      if (now - t > SEEN_WINDOW_MS) this._seen.delete(mac);
      else if (!s.frames.has(mac)) return;
    }
    this._flush(msg.grid);
  }

  _flush(grid) {
    const s = this._steps.get(grid);
    if (!s) return;
    this._clear(s.timer);
    this._steps.delete(grid);
    // a step older than this one that never completed is dropped: newest wins
    for (const [g, o] of this._steps) if (g < grid) { this._clear(o.timer); this._steps.delete(g); }
    this._done = grid;
    this._emit(BigInt(grid), s.frames);
  }
}

/** Type-3 frames, one callback per event, a Map of one board. */
export function decayEvent(msg) {
  return [BigInt(msg.grid), new Map([[msg.mac, payloadView(msg)]])];
}
