// Spectrum's key curve (SPEC-089 Amendment 14): the live edge of Track landscape's mosaic. The landscape's
// columns come from Home Assistant every 4 s; the column being formed is drawn from the live frames the
// wheel reads (type 17 room, else the board's type 1), in the landscape's 24 bands and on its cells' scale,
// so it pulses with the music at the present line until the analysis's column takes its place. No DOM.

import { offsetAt } from "./landscape.js";

/** live-sound's landscape groups (landscape.py GROUPS): 31 third octaves into 24 bands: five pairs from
 * 20 to 160 Hz, one each 200 Hz-10 kHz, 12.5-20 kHz as one. */
export const GROUPS24 = [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9], ...Array.from({ length: 18 }, (_, k) => [10 + k]), [28, 29, 30]];
/** The room's dB SPL to the cells' dBFS scale (landscape.py ROOM_SHIFT_DB). */
export const ROOM_SHIFT_DB = 120;
export const EDGE_TAU_MS = 200;     // the edge's smoothing: calm enough to read, quick enough to pulse
export const EDGE_STALE_MS = 700;   // no frame this long: the edge goes (the wheel's bars fall at the same age)

/** 31 band levels (dB) and floor flags to 24 band powers (mean power in each group; a band at its floor
 * or not finite counts nothing). */
export function powers24(bands, floor = null) {
  return GROUPS24.map((g) => {
    let sum = 0;
    for (const b of g) {
      const v = Number(bands?.[b]);
      if (Number.isFinite(v) && !floor?.[b]) sum += 10 ** (v / 10);
    }
    return sum / g.length;
  });
}

/** The column being formed: an exponential mean of the live frames' band powers. */
export class LiveEdge {
  constructor() { this.reset(); }
  reset() { this.p = null; this.at = null; this.grid = null; this.room = null; }
  /** A frame ({grid, bands, floor?}); `room` says whether its bands are the room's dB SPL (type 17) or a
   * board's dBFS (type 1). The same frame twice (its grid) is taken once; a change of source starts again. */
  feed(frame, room, now) {
    if (!frame?.bands) return;
    if (this.room !== null && this.room !== room) this.reset();
    if (frame.grid !== undefined && frame.grid === this.grid) return;
    const p = powers24(frame.bands, room ? frame.floor : null);
    const a = this.at === null ? 1 : 1 - Math.exp(-Math.max(0, now - this.at) / EDGE_TAU_MS);
    this.p = this.p ? this.p.map((v, k) => v + a * (p[k] - v)) : p;
    this.at = now; this.grid = frame.grid; this.room = room;
  }
  /** The edge's 24 levels on the cells' scale (u8: 0.5 dB steps from -90 dBFS, 0 = nothing), as the
   * analysis would write them at wall time `wall`: the room's level ROOM_SHIFT_DB under, the volume
   * steps taken out (offsetAt). null without a fresh frame. */
  cells(L, now, wall) {
    if (!this.p || this.at === null || now - this.at > EDGE_STALE_MS) return null;
    const shift = (this.room ? ROOM_SHIFT_DB : 0) + (L ? offsetAt(L, wall) : 0);
    return this.p.map((v) => (v > 0 ? Math.max(0, Math.min(255, Math.round((10 * Math.log10(v) - shift + 90) * 2))) : 0));
  }
}
