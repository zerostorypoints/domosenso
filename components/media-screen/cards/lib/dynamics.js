// Dynamics now (SPEC-067): peak minus level of the room sound (the audio-sensor's two readings, both
// dBFS), eased over about 3 s, within 0-25 dB. An approximation of crest factor / PSR of the
// stream: not comparable to DR, PLR or R128 loudness range.

export const CREST_MAX = 25;

export class Crest {
  constructor(tau = 3) { this.tau = tau; this.value = null; this.at = null; }
  feed(levelDb, peakDb, now) {
    const raw = Number(peakDb) - Number(levelDb);
    if (!Number.isFinite(raw)) return this.value;
    const x = Math.min(CREST_MAX, Math.max(0, raw));
    if (this.value === null) this.value = x;
    else { const dt = Math.max(0, (now - this.at) / 1000); this.value += (x - this.value) * (1 - Math.exp(-dt / this.tau)); }
    this.at = now;
    return this.value;
  }
}
