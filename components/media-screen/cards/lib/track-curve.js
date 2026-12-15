// Spectrum's loudness over the track (SPEC-089 Amendment 8): the playing track's columns from live-sound's
// landscape (SPEC-092 §1, parsed by landscape.js) as one bar each, its height the room's real loudness,
// its colour the band group that carried most of the column's power. The curve runs along the track's
// time, so it is the view's progress too (SPEC-092 §6 amended: no footer bar there). No DOM.

import { cellAt, cellDb, isMusic, offsetAt, percentile, realLoudness } from "./landscape.js";
import { GROUPS } from "./key-colour.js";

export const CURVE_SPAN_DB = 30;   // the curve's height: the track's loudest 30 dB

/** The group (0 bass, 1 middle, 2 treble, as Rhythm's band colours) holding most of column i's power;
 * null for a column without cells. */
export function dominantGroup(L, i) {
  const sum = [0, 0, 0];
  let any = false;
  for (let b = 0; b < L.bandsHz.length; b++) {
    const db = cellDb(cellAt(L, i, b));
    if (db === null) continue;
    sum[GROUPS.indexOf(L.groups[b])] += 10 ** (db / 10); any = true;
  }
  if (!any) return null;
  return sum.indexOf(Math.max(...sum));
}

/** The track's bars: [{t0, t1 (ms), db, h 0-1, group, music}] for the track's columns (cols from
 * landscapeState). h is the column's real loudness against the track's own top (its 98th percentile)
 * over 30 dB, so the curve shows the track's shape whatever the room's level; a column without loudness
 * gets h 0. */
export function curveBars(L, cols) {
  if (!L || !cols?.length) return [];
  const dbs = cols.map((i) => realLoudness(L, i));
  const top = percentile(dbs.filter((v) => v !== null), 0.98);
  return cols.map((i, k) => {
    const db = dbs[k];
    const h = db === null || top === null ? 0 : Math.min(1, Math.max(0, (db - (top - CURVE_SPAN_DB)) / CURVE_SPAN_DB));
    return { t0: L.ends[i] - L.columnS * 1000, t1: L.ends[i], db, h, group: dominantGroup(L, i), music: isMusic(L, i) };
  });
}

/** Amendment 9 (the owner's sketch C): each band group's level over the track, one lane each. A column's
 * group level is the mean power of the group's bands in dB, the volume steps before it added back (the room
 * did get louder); null outside music. Smoothed over three columns (12 s) so a lane reads as a course, not
 * noise. Returns [{t0, t1, lv: [bass, middle, treble]}] and each group's own scale {lo (5th), hi (98th
 * percentile)}, so every lane shows its own movement whatever the bass carries. */
export function bandLanes(L, cols) {
  if (!L || !cols?.length) return { cols: [], range: [null, null, null] };
  const raw = cols.map((i) => {
    if (!isMusic(L, i)) return [null, null, null];
    const sum = [0, 0, 0], k = [0, 0, 0];
    for (let b = 0; b < L.bandsHz.length; b++) {
      const db = cellDb(cellAt(L, i, b));
      if (db === null) continue;
      const g = GROUPS.indexOf(L.groups[b]); sum[g] += 10 ** (db / 10); k[g]++;
    }
    const off = offsetAt(L, L.ends[i]);
    return sum.map((s, g) => (k[g] ? 10 * Math.log10(s / k[g]) + off : null));
  });
  const smooth = raw.map((v, j) => v.map((x, g) => {
    if (x === null) return null;
    const w = [raw[j - 1]?.[g], x, raw[j + 1]?.[g]].filter((y) => y !== null && y !== undefined);
    return w.reduce((p, q) => p + q, 0) / w.length;
  }));
  const range = [0, 1, 2].map((g) => {
    const v = smooth.map((c) => c[g]).filter((x) => x !== null);
    if (!v.length) return null;
    const lo = percentile(v, 0.05), hi = percentile(v, 0.98);
    return { lo, hi: Math.max(hi, lo + 3) };   // a flat lane stays flat, not blown up to full height
  });
  // SPEC-089 Amendment 13: the bass lane's bars take the unsmoothed level on its own scale: a bar per 4 s
  // column shows each column, the 12 s smoothing would blur the steps the bars are there to show
  const rawRange = [0, 1, 2].map((g) => {
    const v = raw.map((c) => c[g]).filter((x) => x !== null);
    if (!v.length) return null;
    const lo = percentile(v, 0.05), hi = percentile(v, 0.98);
    return { lo, hi: Math.max(hi, lo + 3) };
  });
  return { cols: cols.map((i, j) => ({ t0: L.ends[i] - L.columnS * 1000, t1: L.ends[i], lv: smooth[j], raw: raw[j] })), range, rawRange };
}

/** SPEC-089 Amendment 13: a lane drawn as bars, one per 4 s column: [{t0, t1, n 0-1}] for group g from
 * bandLanes' result, n the column's unsmoothed level on the group's own raw scale; columns outside music
 * are left out (a gap, as the lines break there). */
export function laneBars(lanes, g) {
  const r = lanes?.rawRange?.[g];
  if (!r) return [];
  return lanes.cols.filter((c) => c.raw[g] !== null)
    .map((c) => ({ t0: c.t0, t1: c.t1, n: Math.max(0, Math.min(1, (c.raw[g] - r.lo) / (r.hi - r.lo))) }));
}
