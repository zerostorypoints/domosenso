// The room's sound for the screen (SPEC-065): audio-sensor's 31 third-octave bands as one slow shape,
// and the room's level in dB as the Ramka shows it.

/** 31 numbers from the spectrum sensor's CSV state, or an empty list. */
export function parseSpectrum(state) {
  const v = String(state ?? '').split(',').map(Number);
  return v.length >= 31 && v.every((x) => Number.isFinite(x)) ? v.slice(0, 31) : [];
}

/** The room's level: the microphone's dBFS plus its calibration offset (one decimal), or null. */
export function roomLevel(level, offset) {
  const a = Number.parseFloat(level), b = Number.parseFloat(offset);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((a + b) * 10) / 10 : null;
}

/** Bands normalised against the room's own floor, eased: rise in about 0.35 s, fall in about 2.2 s. */
export class Spectrum {
  constructor(n = 31) {
    this.bands = new Array(n).fill(0);
    this.shown = new Array(n).fill(0);
    this.floor = new Array(n).fill(-60);
    this.ceil = -40;
  }

  feed(values) {
    if (values.length !== this.bands.length) return;
    for (let k = 0; k < values.length; k++) {
      this.floor[k] = values[k] < this.floor[k] ? values[k] : this.floor[k] + 0.02; // a slow floor: the room's noise
      this.bands[k] = Math.max(0, Math.min(1, (values[k] - this.floor[k]) / Math.max(14, this.ceil - this.floor[k])));
    }
    this.ceil = Math.max(this.ceil - 0.02, Math.max(...values));
  }

  ease(dt, playing) {
    for (let k = 0; k < this.shown.length; k++) {
      const target = playing ? this.bands[k] : 0.04;
      const tau = target > this.shown[k] ? 0.35 : 2.2;
      this.shown[k] += (target - this.shown[k]) * Math.min(1, dt / tau);
    }
  }
}
