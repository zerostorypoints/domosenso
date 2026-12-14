// The measured wave (SPEC-087 Amendment 4): a bass hit heard by the boards, drawn as a front leaving the
// speakers at the speed of sound slowed for the eye, its first reflections, and the room ringing after it
// over the lead's decay. It works with one board; more boards light up at their own measured arrivals.
// Pure: the card hands in the live feed's newest frames and the screen's clock; nothing here reads the DOM.

export const C = 343;                    // m/s
export const SLOW = 25;                  // the front's slowing: a room's ~20 ms crossing takes ~0.5 s
export const ONSET_DB = 3;               // band 0's mean rise (dB) that starts a hit …
export const FULL_DB = 12;               // … and the rise at full strength
export const HOLD_MS = 150;              // a board's hold-off after a hit
export const MERGE_MS = 40;              // hits of several boards this close are one
const BLOCK_MS = (512 / 48000) * 1000;   // a type-1 frame's onset block (10.7 ms)
const BLOCKS = 4, BANDS = 4;
const GRID_SAMPLES = 1024, RATE = 48000;
const RING_MS = 150;                     // a board's ring lights up this long
// Calm on a music screen (the owner, 2026-12-14: every bass rise drew dozens of bright rings at once):
export const HIT_GAP_MS = 400;           // a new hit at least this long after the last one
export const MAX_HITS = 3;               // hits kept at once
export const NEAREST_IMAGES = 2;         // first reflections drawn per speaker: its nearest walls only
// The room's colour follows how loud the bass really is (the owner, 2026-12-14: quiet music turned the
// whole plan orange): none at QUIET_DB, full at LOUD_DB, on the lead's own level.
export const QUIET_DB = 35, LOUD_DB = 75;   // 50–85, then 40–80, were too dark for quiet listening (the owner, 2026-12-14)
export const RING_LIFT = 0.3;            // a hit's ringing adds at most this much colour over the glow

/** 0 at QUIET_DB or under, 1 at LOUD_DB or over, eased (smoothstep) between. */
export function loudness(db) {
  if (!Number.isFinite(db)) return 0;
  const x = Math.max(0, Math.min(1, (db - QUIET_DB) / (LOUD_DB - QUIET_DB)));
  return x * x * (3 - 2 * x);
}

/**
 * Onsets of one board's newest type-1 frames: each new frame's band-0 blocks at ONSET_DB or more, after
 * the hold-off. A frame seen twice (same seq) gives nothing.
 */
export class OnsetWatch {
  constructor() { this.seq = null; this.lastMs = -Infinity; }

  /**
   * @param {{onsets?: Uint8Array, seq: number, grid: number, ageMs: number|null}|null} frame
   * @param {number} nowMs the screen's clock (performance.now())
   * @returns {{atMs: number, tsfUs: number|null, db: number}[]} hits: screen time, the board's clock time
   *   (null without a clock) and the rise in dB
   */
  push(frame, nowMs) {
    if (!frame?.onsets || frame.onsets.length < BLOCKS * BANDS || frame.seq === this.seq) return [];
    this.seq = frame.seq;
    const age = Number.isFinite(frame.ageMs) ? Math.max(0, frame.ageMs) : 50;
    const end = frame.grid >= 0 ? (frame.grid * GRID_SAMPLES * 1e6) / RATE : null;   // the frame's end, µs
    const hits = [];
    for (let b = 0; b < BLOCKS; b++) {
      const db = frame.onsets[b * BANDS] / 8;
      if (db < ONSET_DB) continue;
      const back = (BLOCKS - 1 - b) * BLOCK_MS;           // the block's end before the frame's end
      const atMs = nowMs - age - back;
      if (atMs - this.lastMs < HOLD_MS) continue;
      this.lastMs = atMs;
      hits.push({ atMs, tsfUs: end == null ? null : end - back * 1000, db });
    }
    return hits;
  }
}

const strengthOf = (db) => Math.max(0, Math.min(1, (db - ONSET_DB) / (FULL_DB - ONSET_DB)));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * The hits on one space: the boards' onsets merged into hits, each with its emission time and every
 * board's arrival.
 */
export class Waves {
  /**
   * @param {{sources: [number, number][], boards: {key: string, at: [number, number]}[], diag: number}} space
   *   the speakers and the boards in metres, the space's diagonal
   */
  constructor(space) {
    this.space = space;
    this.hits = [];
    this.watch = new Map();
  }

  /**
   * Feed each board's newest frame (key → frame or null).
   * @param {Map<string, object|null>} frames
   * @param {number} nowMs
   */
  push(frames, nowMs) {
    const fresh = [];
    for (const b of this.space.boards) {
      let w = this.watch.get(b.key);
      if (!w) this.watch.set(b.key, (w = new OnsetWatch()));
      for (const h of w.push(frames.get(b.key) ?? null, nowMs)) fresh.push({ ...h, key: b.key, at: b.at });
    }
    for (const h of fresh) {
      const hit = this.hits.find((x) => Math.abs(x.firstMs - h.atMs) < MERGE_MS);
      const last = this.hits.at(-1);
      if (!hit && last && h.atMs - last.firstMs < HIT_GAP_MS) continue;
      if (hit) {
        if (!hit.heard.has(h.key)) hit.heard.set(h.key, h);
        if (h.atMs < hit.firstMs) { hit.firstMs = h.atMs; hit.first = h; }
        hit.strength = Math.max(hit.strength, strengthOf(h.db));
      } else {
        this.hits.push({ firstMs: h.atMs, first: h, heard: new Map([[h.key, h]]), strength: strengthOf(h.db) });
      }
    }
    // A hit's emission: the first board's hearing less the nearest speaker's distance to it, over c.
    for (const hit of this.hits) {
      const near = Math.min(...this.space.sources.map((s) => dist(s, hit.first.at)), Infinity);
      hit.emitMs = hit.firstMs - (Number.isFinite(near) ? (near / C) * 1000 : 0);
    }
    // Kept for two crossings: the front runs for one, the room rings over the next.
    const keep = 2 * this.crossMs();
    this.hits = this.hits.filter((h) => nowMs - h.emitMs < keep + RING_MS).slice(-MAX_HITS);
  }

  /** The front's slowed crossing of the space (ms): its diagonal at c / SLOW. */
  crossMs() { return (this.space.diag / (C / SLOW)) * 1000; }

  /** The front's whole run on screen (ms): one crossing. */
  lifeMs() { return this.crossMs(); }

  /**
   * What to draw now.
   * @param {number} nowMs
   * @param {number} decayS the lead's T60 (s)
   * @returns {{fronts: {r: number, alpha: number}[], ring: number, boards: Map<string, number>}}
   *   fronts: the radius (m) of each live hit's front and its alpha; ring: the room's ringing (0..1) on
   *   the lead's level; boards: each board's ring light (0..1)
   */
  frame(nowMs, decayS) {
    const fronts = [];
    let ring = 0;
    const boards = new Map();
    const life = this.lifeMs(), cross = this.crossMs();
    const T = decayS > 0 ? decayS : 0.4;
    const clocked = (hit) => [...hit.heard.values()].every((h) => h.tsfUs != null);
    for (const hit of this.hits) {
      const shown = nowMs - hit.emitMs;                  // slowed time since the sound left
      if (shown < 0) continue;
      const r = (shown / 1000) * (C / SLOW);
      if (shown < life) fronts.push({ r, alpha: hit.strength * (1 - shown / life) ** 2 });
      // The room rings once the front has crossed it once (one diagonal), in real time from there.
      const after = (shown - cross) / 1000;
      if (after >= 0) ring = Math.max(ring, hit.strength * 10 ** ((-3 * after) / T));
      // Each board lights when the front reaches it: measured (several clocked boards) or modelled.
      const several = hit.heard.size > 1 && clocked(hit);
      for (const b of this.space.boards) {
        const near = Math.min(...this.space.sources.map((s) => dist(s, b.at)), Infinity);
        let reachMs = ((Number.isFinite(near) ? near : 0) / C) * 1000 * SLOW;
        const h = hit.heard.get(b.key);
        if (several && h) {
          const firstNear = Math.min(...this.space.sources.map((s) => dist(s, hit.first.at)), Infinity);
          const lead = ((Number.isFinite(firstNear) ? firstNear : 0) / C) * 1000;
          reachMs = (lead + (h.tsfUs - hit.first.tsfUs) / 1000) * SLOW;
        }
        const since = shown - reachMs;
        if (since >= 0 && since < RING_MS) boards.set(b.key, Math.max(boards.get(b.key) ?? 0, hit.strength * (1 - since / RING_MS)));
      }
    }
    return { fronts, ring: Math.min(1, ring), boards };
  }
}

/**
 * The first reflections' sources: each speaker mirrored across each edge of the space's outlines.
 * @param {[number, number][]} sources
 * @param {[number, number][][]} shapes
 * @param {number} [nearest] per speaker, only the images of its this many nearest walls
 * @returns {[number, number][]}
 */
export function imageSources(sources, shapes, nearest = Infinity) {
  const out = [];
  for (const s of sources) {
    const mine = [];
    for (const poly of shapes) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const L2 = dx * dx + dy * dy;
        if (!(L2 > 0)) continue;
        const t = ((s[0] - a[0]) * dx + (s[1] - a[1]) * dy) / L2;
        const px = a[0] + t * dx, py = a[1] + t * dy;
        mine.push([2 * px - s[0], 2 * py - s[1]]);
      }
    }
    mine.sort((p, q) => dist(p, s) - dist(q, s));
    out.push(...mine.slice(0, nearest));
  }
  return out;
}
