// Room and ears (SPEC-067): sound energy and the weekly allowance of WHO-ITU H.870 mode 1 (80 dB for
// 40 h = 1.6 Pa2h, equal energy: every +3 dB halves the time), and the level now as Apple's Noise
// app shows it (an energy mean over 3 minutes with one plain word). Estimates: the room microphone
// is not A-weighted and measures the room, not the ear.

const P0 = 20e-6;                 // reference pressure, Pa
export const ALLOWANCE = 1.6;     // Pa2h a week

/** Squared sound pressure (Pa2) of a level in dB. */
export const pa2 = (db) => (P0 * 10 ** (db / 20)) ** 2;

/** Hours a week a constant level may last before the allowance is used up. */
export const allowedHours = (db) => ALLOWANCE / pa2(db);

/** The share of the weekly allowance (%) that an energy in Pa2h is. */
export function weekShare(pa2h) {
  const x = Number(pa2h);
  return Number.isFinite(x) ? (x / ALLOWANCE) * 100 : null;
}

/** quiet | comfortable | loud | very_loud (translation keys). */
export function levelWord(db) {
  if (!Number.isFinite(db)) return null;
  if (db < 45) return 'quiet';
  if (db < 70) return 'comfortable';
  if (db < 80) return 'loud';
  return 'very_loud';
}

/** An energy mean of levels over a sliding window (ms). Samples are kept in buckets of bucketMs (1 s):
 * the live feed adds a sample every frame, and a 3-hour window of single samples (hundreds of thousands,
 * filtered on every value()) slowed the screen's page to a few frames a second. A bucket leaves the
 * window with its newest sample. */
export class RollingMean {
  constructor(windowMs, bucketMs = 1000) {
    this.windowMs = windowMs; this.bucketMs = bucketMs;
    this.buckets = []; this.head = 0; this.sum = 0; this.n = 0;
  }
  add(t, db) {
    if (!Number.isFinite(db)) return;
    const e = 10 ** (db / 10), k = Math.floor(t / this.bucketMs);
    const last = this.buckets.length > this.head ? this.buckets[this.buckets.length - 1] : null;
    if (last && last.k === k) { last.e += e; last.n += 1; last.t = Math.max(last.t, t); }
    else this.buckets.push({ k, t, e, n: 1 });
    this.sum += e; this.n += 1;
  }
  value(now) {
    const b = this.buckets;
    let dropped = false;
    while (this.head < b.length && now - b[this.head].t > this.windowMs) { this.head += 1; dropped = true; }
    if (dropped) {
      // summed again rather than subtracted: no drift, and it runs at most once a bucket
      if (this.head > 256 && this.head * 2 > b.length) { this.buckets = b.slice(this.head); this.head = 0; }
      this.sum = 0; this.n = 0;
      for (let i = this.head; i < this.buckets.length; i++) { this.sum += this.buckets[i].e; this.n += this.buckets[i].n; }
    }
    if (!this.n) return null;
    return 10 * Math.log10(this.sum / this.n);
  }
}
