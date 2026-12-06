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

/** An energy mean of levels over a sliding window (ms). */
export class RollingMean {
  constructor(windowMs) { this.windowMs = windowMs; this.samples = []; }
  add(t, db) { if (Number.isFinite(db)) this.samples.push([t, 10 ** (db / 10)]); }
  value(now) {
    this.samples = this.samples.filter(([t]) => now - t <= this.windowMs);
    if (!this.samples.length) return null;
    return 10 * Math.log10(this.samples.reduce((s, [, e]) => s + e, 0) / this.samples.length);
  }
}
