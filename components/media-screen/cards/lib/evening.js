// The evening's tracks (SPEC-086 §2, §5): sensor.<prefix>_evening's attributes as colour bands.
// The sensor stores the raw genres and energy; the cards colour them with lib/mood.js.

const pad = (n) => String(n).padStart(2, '0');

/** The evening a moment belongs to: the local date of (now − 4 h), so 01:30 is still yesterday's. */
export function eveningDate(now) {
  const d = new Date(now.getTime() - 4 * 3600e3);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const EMPTY = Object.freeze({ count: 0, minutes: 0, bands: [] });

/** The bands, oldest first, the playing track last and flagged `current`; nothing when the
 *  attributes hold another evening. `energy` is the mean in %, null without a reading. */
export function eveningBands(attrs, now) {
  if (!attrs || attrs.date !== eveningDate(now)) return { ...EMPTY, bands: [] };
  const bands = (Array.isArray(attrs.tracks) ? attrs.tracks : []).map((t) => ({
    minutes: Number(t?.minutes) || 0,
    genres: Array.isArray(t?.genres) ? t.genres : [],
    energy: typeof t?.energy === 'number' ? t.energy : null,
    current: false,
  }));
  const c = attrs.current;
  if (c && typeof c === 'object') {
    const n = Number(c.energy_n) || 0;
    bands.push({
      minutes: Number(c.minutes) || 0,
      genres: Array.isArray(c.genres) ? c.genres : [],
      energy: n > 0 ? (Number(c.energy_sum) || 0) / n : null,
      current: true,
    });
  }
  return { count: bands.length, minutes: bands.reduce((s, b) => s + b.minutes, 0), bands };
}

/** Whole-pixel widths proportional to `minutes`, each at least `minPx`, summing to `width`. */
export function bandWidths(minutes, width, minPx = 2) {
  const n = minutes.length;
  if (!n) return [];
  const m = minutes.map((x) => Math.max(0, Number(x) || 0));
  const total = m.reduce((a, b) => a + b, 0);
  if (total <= 0 || width < minPx * n) return spread(Array(n).fill(width / n), width);
  // Bands too short for minPx are held at minPx; the rest share what is left, until none falls short.
  const held = new Array(n).fill(false);
  let raw;
  for (;;) {
    const free = width - minPx * held.filter(Boolean).length;
    const share = m.reduce((s, x, i) => s + (held[i] ? 0 : x), 0);
    raw = m.map((x, i) => (held[i] ? minPx : (free * x) / share));
    const short = raw.findIndex((w, i) => !held[i] && w < minPx);
    if (short < 0) break;
    raw.forEach((w, i) => { if (!held[i] && w < minPx) held[i] = true; });
  }
  return spread(raw, width);
}

// Largest remainder: floors, then the leftover pixels to the largest fractions.
function spread(raw, width) {
  const out = raw.map(Math.floor);
  let left = Math.round(width - out.reduce((a, b) => a + b, 0));
  const order = raw.map((w, i) => [w - Math.floor(w), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k][1]] += 1;
  return out;
}
