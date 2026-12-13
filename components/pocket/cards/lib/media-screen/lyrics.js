// Lyrics (SPEC-067): time-synced lines from LRCLIB (lrclib.net, CORS open), matched on title,
// artist, album and duration; the line shown follows the player's position.

const STAMP = /\[(\d+):(\d+(?:\.\d+)?)\]/g;

/** LRC text to [{t (s), text}], sorted; lines with several stamps repeat; tag lines dropped. */
export function parseLrc(text) {
  const out = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(STAMP)];
    if (!stamps.length) continue;
    const words = raw.replace(STAMP, '').trim();
    for (const m of stamps) out.push({ t: Number(m[1]) * 60 + Number(m[2]), text: words });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** The index of the line playing at `pos` seconds, -1 before the first. */
export function lineAt(lines, pos) {
  let lo = 0, hi = lines.length - 1, found = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (lines[mid].t <= pos) { found = mid; lo = mid + 1; } else hi = mid - 1; }
  return found;
}

/** The LRCLIB get request for a track, or null without title and artist. */
export function lrclibUrl({ title, artist, album, duration }) {
  if (!title || !artist) return null;
  const q = new URLSearchParams({ track_name: title, artist_name: artist });
  if (album) q.set('album_name', album);
  if (Number.isFinite(Number(duration)) && Number(duration) > 0) q.set('duration', String(Math.round(Number(duration))));
  return `https://lrclib.net/api/get?${q}`;
}

/** LRCLIB's search by title and artist: the exact lookup misses timed lyrics filed under another album
 *  or a length a few seconds off. */
export function lrclibSearchUrl({ title, artist }) {
  if (!title || !artist) return null;
  return `https://lrclib.net/api/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`;
}

/** From a search's results, the timed lyrics whose length is nearest the track's, within 3 s (any
 *  length when the track has none); null when nothing fits. */
export function pickSynced(results, duration) {
  if (!Array.isArray(results)) return null;
  const d = Number(duration), timed = results.filter((r) => r?.syncedLyrics);
  if (!(d > 0)) return timed[0] ?? null;
  let best = null;
  for (const r of timed) {
    const off = Math.abs(Number(r.duration) - d);
    if (off <= 3 && (!best || off < best.off)) best = { r, off };
  }
  return best?.r ?? null;
}

/** The position (s) now, from a media player's attributes; null when it reports none. */
export function positionNow(attrs, state, nowMs) {
  const pos = Number(attrs?.media_position);
  if (!Number.isFinite(pos)) return null;
  if (state !== 'playing') return pos;
  // A player that reports whole seconds (the Naim does) cut the fraction off: on average the song is
  // half a second further than it says.
  const whole = Number.isInteger(pos) ? 0.5 : 0;
  const at = Date.parse(attrs.media_position_updated_at);
  return (Number.isFinite(at) ? pos + Math.max(0, nowMs - at) / 1000 : pos) + whole;
}

// Karaoke practice (Youka's lead-in, Power Karaoke's countdown): a line shows before it is sung, so
// the eye is there when the voice starts; after a long gap a few dots count down to the next line.
export const LEAD_S = 1.2;      // a line becomes the current one this much before its stamp (seen on the screen: 0.8 s still read late)
const GAP_S = 6;                // a gap this long gets the countdown
const COUNT = 3;                // dots, one a second

/** The line to show at `pos` seconds (lead included) and the countdown dots to the next line (0-3). */
export function lyricAt(lines, pos, lead = LEAD_S) {
  const i = lineAt(lines, pos + lead);
  const next = lines[i + 1];
  if (!next) return { i, count: 0 };
  const start = i < 0 ? 0 : lines[i].t;
  const toNext = next.t - lead - pos;
  const count = next.t - start >= GAP_S && toNext <= COUNT && toNext > 0 ? Math.ceil(toNext) : 0;
  return { i, count };
}
