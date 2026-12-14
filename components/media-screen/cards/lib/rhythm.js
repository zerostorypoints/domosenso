// The Rhythm view's arithmetic (SPEC-085 §7): where a time falls in the bar the live feed's tempo
// tracker predicts, which beat tick is lit, whether the view is available, and the onsets of the last
// bars from the boards' type-1 frames. No DOM: the view (media-screen-views.js) draws it.
//
// The rhythm is the live feed's `rhythm()`: null or {bpm, confidence 0..1, state "none" | "searching" |
// "locked" | "held", periodMs, nextBeatAt (performance.now() time, in the future), beatIndex (the index
// of the beat at nextBeatAt), ageMs, boardMac?}.

export const BEATS = 4;                 // a bar is four beats; beat 0 of the lock starts a bar (no downbeat detection)
export const RECENT_MS = 10000;         // available while the tracker was locked or held within 10 s
export const FLASH_MS = 120;            // a passed tick lights this long
export const MAX_FLASHES_PER_S = 3;     // above 180 BPM every second tick lights
export const BARS_SHOWN = 4;            // the wheel's dots: the onsets of the last four bars
export const BLOCK_MS = 512 / 48;       // one onset block, 512 samples at 48 kHz (SPEC-084 §1)
export const BLOCKS = 4;                // blocks per type-1 frame, the last of them ending at the frame's grid
export const ONSET_MIN_DB = 2;          // a block's flux below this is no onset (inference: tune on the screen)
export const ONSET_FULL_DB = 12;        // a flux at or above this draws the largest dot
const KEEP_MS = 16000;
const PEAK_SD = 1.5;                    // an onset stands this many spreads over its band's running mean
const REFRACTORY_MS = 90;               // one hit per band in this time (inference: 16ths at 160 BPM are 94 ms)                  // four bars at 60 BPM, the slowest tempo the tracker reports

/** A rhythm the wheel can place time in: a period and a predicted beat. */
export const timed = (r) => !!r && r.periodMs > 0 && Number.isFinite(r.nextBeatAt) && Number.isFinite(r.beatIndex);
/** Locked or held: the beat is trusted (held: music paused under 4 s, the last lock kept). */
export const trusted = (r) => !!r && (r.state === "locked" || r.state === "held");

/** Beats since the lock began, fractional, at performance time t. */
export function beatAt(r, t) {
  return r.beatIndex + (t - r.nextBeatAt) / r.periodMs;
}

/** Where t falls in its bar, 0 (the bar's first beat) to 1. */
export function barPhase(r, t) {
  const b = beatAt(r, t) / BEATS;
  return b - Math.floor(b);
}

/** Every how many beats a tick may light: 1, or 2 above 180 BPM (at most 3 flashes a second). */
export const flashEvery = (periodMs) => (periodMs * MAX_FLASHES_PER_S < 1000 - 1e-9 ? 2 : 1);

/** The tick (0-3) lit at the shown time t, or -1: the hand passed it less than 120 ms ago. */
export function litTick(r, t) {
  if (!timed(r) || !trusted(r)) return -1;
  const b = beatAt(r, t), n = Math.floor(b);
  if ((b - n) * r.periodMs >= FLASH_MS) return -1;
  const every = flashEvery(r.periodMs);
  if (((n % every) + every) % every !== 0) return -1;
  return ((n % BEATS) + BEATS) % BEATS;
}

/** Remembers when the tracker was last locked or held: the view's availability (10 s). */
export class RhythmWatch {
  constructor() { this.at = -Infinity; }
  note(r, now) { if (trusted(r)) this.at = now; return this; }
  recent(now) { return now - this.at <= RECENT_MS; }
}

/** The onsets of the last bars, each with its performance time, from one board's type-1 frames.
 * Rings: 0 bass (< 150 Hz), 1 middle (150 Hz-4 kHz, the two bands combined), 2 treble (> 4 kHz). */
export class OnsetRing {
  constructor() { this.items = []; this.seen = new Set(); this.bg = [0, 1, 2].map(() => ({ mean: 0, varr: 1, last: -Infinity })); }

  /** One frame ({grid, ageMs, onsets: 16 u8, flux × 8, block-major}) first seen at `now`; a frame
   * already taken is skipped. Its blocks end at the frame's grid: block b lies (4 − b − ½) blocks before. */
  feed(mac, msg, now) {
    if (!msg?.onsets || msg.onsets.length < BLOCKS * 4) return;
    const key = `${mac}|${msg.grid}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    const end = now - Math.max(msg.ageMs ?? 0, 0);
    for (let b = 0; b < BLOCKS; b++) {
      const at = end - (BLOCKS - b - 0.5) * BLOCK_MS;
      const f = (k) => msg.onsets[b * 4 + k] / 8;
      const rings = [f(0), Math.max(f(1), f(2)), f(3)];
      rings.forEach((db, ring) => { if (this._peak(ring, db, at)) this.items.push({ at, ring, db }); });
    }
    this.prune(now);
  }

  /** An onset is a clear peak in its band: over the band's running mean by 1.5 of its spread, at least
   * ONSET_MIN_DB, and not within 90 ms of the band's last one (one hit, not its every block). Without
   * this every block of steady music counted and the wheel filled up with dots. */
  _peak(ring, db, at) {
    const b = this.bg[ring], over = db - b.mean, sd = Math.sqrt(b.varr);
    b.mean += 0.02 * over; b.varr += 0.02 * (over * over - b.varr);
    if (db < ONSET_MIN_DB || over < PEAK_SD * sd || at - b.last < REFRACTORY_MS) return false;
    b.last = at;
    return true;
  }

  prune(now) {
    while (this.items.length && this.items[0].at < now - KEEP_MS) this.items.shift();
    if (this.seen.size > 64) this.seen = new Set([...this.seen].slice(-32));
  }

  /** The dots to draw at t: {phase, ring, size 0..1, fade 0..1}, the last four bars of the rhythm. */
  dots(r, t) {
    if (!timed(r)) return [];
    const span = BARS_SHOWN * BEATS * r.periodMs;
    return this.items.filter((o) => o.at <= t && t - o.at < span).map((o) => ({
      phase: barPhase(r, o.at), ring: o.ring,
      size: Math.min(1, (o.db - ONSET_MIN_DB) / (ONSET_FULL_DB - ONSET_MIN_DB)),
      fade: 1 - (t - o.at) / span,
    }));
  }
}

/** The board whose onsets the wheel shows: the one the rhythm names, else the loudest board with a
 * fresh frame among `macs`. */
export function pickBoard(feed, r, macs) {
  const frame = (mac) => { try { return feed?.latest?.(mac, 1) ?? null; } catch { return null; } };
  if (r?.boardMac && frame(r.boardMac)) return r.boardMac;
  let best = null, loud = -Infinity;
  for (const mac of new Set(macs.filter(Boolean))) {
    const f = frame(mac);
    if (!f?.bands) continue;
    const level = Array.from(f.bands).reduce((s, v) => s + (Number.isFinite(v) ? v : -127.5), 0) / f.bands.length;
    if (level > loud) { loud = level; best = mac; }
  }
  return best;
}

// The bar's grid (SPEC-085 Amendment 1, the owner's pick over a scrolling strip): a drum machine's
// view, 16 steps (4 beats of 4) in three rows (bass, middle, treble); each cell the onsets of the
// last four bars that fell on that step, so a steady groove draws a still pattern.
export const STEPS = 16;
export const WEAK_SHARE = 0.4;          // a step under this share of its row's strongest is not drawn

/** The grid at t: {cells: 3 rows of 16 values 0..1, step: the step "now" is in, or -1}. Empty
 * without a period and a predicted beat. */
export function gridCells(ring, r, t) {
  const cells = [0, 1, 2].map(() => new Array(STEPS).fill(0));
  if (!timed(r)) return { cells, step: -1 };
  const span = BARS_SHOWN * BEATS * r.periodMs, sums = [0, 1, 2].map(() => new Array(STEPS).fill(0));
  for (const o of ring.items) {
    if (o.at > t || t - o.at >= span) continue;
    const k = Math.floor(barPhase(r, o.at) * STEPS) % STEPS;
    const size = 0.3 + 0.7 * Math.min(1, (o.db - ONSET_MIN_DB) / (ONSET_FULL_DB - ONSET_MIN_DB));
    // the oldest bar counts half: a pattern is what repeats, not the last hit
    sums[o.ring][k] += size * (1 - 0.5 * (t - o.at) / span);
  }
  // each row against its own strongest step, squared, so the groove's steps stand out from the
  // scattered hits around them (the owner, 2026-12-14: every cell a mid grey hid the pattern); a row
  // with little in it stays faint (its strongest step under one full hit is scaled down with it)
  for (let ring = 0; ring < 3; ring++) {
    const top = Math.max(...sums[ring]);
    if (!(top > 0)) continue;
    const weight = Math.min(1, top / 2);
    for (let k = 0; k < STEPS; k++) {
      const share = sums[ring][k] / top;
      // a step under 40 % of the row's strongest is a stray hit, not the groove: not drawn (the
      // owner, 2026-12-14: the busy treble left every cell lit; a quarter still left most of them)
      cells[ring][k] = share < WEAK_SHARE ? 0 : weight * share ** 2;
    }
  }
  return { cells, step: Math.floor(barPhase(r, t) * STEPS) % STEPS };
}

// The shown beat (the owner, 2026-12-14: the wheel jumped and lagged). The tracker's prediction is
// corrected with every rhythm frame; drawing it as it comes moved the hand and every dot by the
// correction at once. The clock below runs on its own period and is pulled toward the prediction a
// little each frame, so a correction turns into a short speed change, never a jump.
export const CLOCK_TAU_MS = 400;        // a correction is taken up over about this long
export const CLOCK_SNAP_BEATS = 0.5;    // further off than half a beat: a new lock, jump to it

export class BeatClock {
  constructor() { this.ref = null; }
  /** The rhythm with its beat smoothed at `now`: the same fields, its `beatIndex` the clock's beat at
   * `nextBeatAt = now` (so beatAt and barPhase read the clock), `periodMs` eased toward the tracker's. */
  follow(r, now) {
    if (!timed(r)) { this.ref = null; return r; }
    const target = beatAt(r, now);
    const ref = this.ref;
    if (!ref || now < ref.at) {
      this.ref = { beat: target, at: now, periodMs: r.periodMs };
    } else {
      const mine = ref.beat + (now - ref.at) / ref.periodMs, e = target - mine;
      const k = Math.min(1, (now - ref.at) / CLOCK_TAU_MS);
      this.ref = Math.abs(e) > CLOCK_SNAP_BEATS
        ? { beat: target, at: now, periodMs: r.periodMs }
        : { beat: mine + k * e, at: now, periodMs: ref.periodMs + k * (r.periodMs - ref.periodMs) };
    }
    return { ...r, beatIndex: this.ref.beat, nextBeatAt: now, periodMs: this.ref.periodMs };
  }
}

/** Cells eased toward their new values (about 250 ms), so a hit fades in instead of flicking on. */
export function easeCells(shown, cells, dtMs, tauMs = 250) {
  const k = Math.min(1, Math.max(0, dtMs) / tauMs);
  return cells.map((row, i) => row.map((v, j) => {
    const was = shown?.[i]?.[j] ?? 0, next = was + k * (v - was);
    return next < 0.01 && v === 0 ? 0 : next;
  }));
}

// The Rhythm view's own colour (the owner, 2026-12-14: fixed colours, visible from the sofa; the
// orange was liked). The screen's accent follows the album cover and went grey with a grey cover, so
// the view keeps one orange whatever plays: deep on a light page, lighter on a dark one (both at
// least 3:1 against their page, the contrast a graphic needs).
export const RHYTHM_ORANGE = { light: "#c8560a", dark: "#f59a4a" };
// One hue per band (the owner, 2026-12-14, after seeing it all in orange: "the colours are still too
// alike to tell apart"; then from four sketches: blue with an orange bass, but a third colour, two
// blues blend from a distance): bass orange, middle green, treble blue; each at least 4.2:1 on its page.
export const BAND_COLOURS = { light: ["#c8560a", "#23864a", "#2a64b0"], dark: ["#f59a4a", "#5fcf8a", "#6fa6f0"] };

/** The three band colours (bass, middle, treble) for a page colour. */
export const bandColours = (field) => BAND_COLOURS[rhythmColour(field) === RHYTHM_ORANGE.light ? "light" : "dark"];

/** The orange for a page colour ("#rrggbb" or "rgb(r, g, b)"); dark when it cannot be read. */
export function rhythmColour(field) {
  const m = String(field || "").trim().match(/^#([0-9a-f]{6})$/i);
  const rgb = m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16))
    : (String(field || "").match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
  if (rgb.length < 3) return RHYTHM_ORANGE.dark;
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  return L > 0.4 ? RHYTHM_ORANGE.light : RHYTHM_ORANGE.dark;
}
