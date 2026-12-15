// Spectrum's loudness over the track (SPEC-089 Amendment 8): the playing track's columns from live-sound's
// landscape (SPEC-092 §1, parsed by landscape.js) as one bar each, its height the room's real loudness,
// its colour the band group that carried most of the column's power. The curve runs along the track's
// time, so it is the view's progress too (SPEC-092 §6 amended: no footer bar there). No DOM.

import { cellAt, cellDb, isMusic, percentile, realLoudness } from "./landscape.js";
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
