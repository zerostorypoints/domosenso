// The mood colour rule (SPEC-086 §3): the one place that turns an album's genres and the room's
// measured energy into a colour. The Mood view, the Evening view and the evening strip all call
// moodColour(); the table below is the only place that knows genres. No DOM, no Home Assistant.

// Table order is the matching order: "electro swing" is electronic, "lo-fi hip hop" is hip hop.
export const FAMILIES = [
  { id: 'electronic', hue: 305, keywords: ['electronic', 'electro', 'techno', 'house', 'trance', 'idm', 'edm', 'drum and bass', 'dubstep', 'garage', 'synth', 'breakbeat'] },
  { id: 'dance_soul', hue: 35, keywords: ['disco', 'funk', 'soul', 'r&b', 'rhythm and blues', 'dance', 'groove', 'boogie'] },
  { id: 'hip_hop', hue: 55, keywords: ['hip hop', 'rap', 'trap', 'grime'] },
  { id: 'rock_metal', hue: 15, keywords: ['rock', 'metal', 'punk', 'grunge', 'hardcore', 'shoegaze'] },
  { id: 'jazz_blues', hue: 75, keywords: ['jazz', 'blues', 'swing', 'bossa', 'bebop', 'fusion'] },
  { id: 'classical', hue: 265, keywords: ['classical', 'opera', 'baroque', 'romantic', 'orchestral', 'symphony', 'chamber', 'choral', 'minimalism'] },
  { id: 'ambient', hue: 220, keywords: ['ambient', 'new age', 'downtempo', 'chill', 'lo-fi', 'drone', 'trip hop'] },
  { id: 'folk_world', hue: 120, keywords: ['folk', 'country', 'acoustic', 'americana', 'singer-songwriter', 'world', 'latin', 'flamenco', 'fado'] },
  { id: 'reggae', hue: 145, keywords: ['reggae', 'dub', 'ska', 'dancehall', 'afrobeat'] },
  { id: 'pop', hue: 350, keywords: ['pop', 'indie', 'alternative'] },
];

const NEUTRAL_HUE = 60;
const NEUTRAL_CHROMA = 0.25;   // neutral keeps a quarter of the chroma: a warm grey
const NAMELESS = new Set(['', 'unknown', 'unavailable', 'none']);

const words = (s) => String(s).toLowerCase().split(/[\s-]+/).filter(Boolean);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const unit = (x) => (typeof x === 'number' && Number.isFinite(x) ? clamp01(x) : 0.5);
const round3 = (x) => Math.round(x * 1000) / 1000;

// A keyword matches when its words are a consecutive run of the genre's words ("rockabilly" is not "rock").
function hasRun(genreWords, keyWords) {
  for (let i = 0; i + keyWords.length <= genreWords.length; i++) {
    if (keyWords.every((w, j) => genreWords[i + j] === w)) return true;
  }
  return false;
}

const FAMILY_WORDS = FAMILIES.map((f) => ({ ...f, keys: f.keywords.map(words) }));

/** genres: names in order of votes. -> family id of the first genre that matches, else null. */
export function familyOf(genres) {
  for (const g of Array.isArray(genres) ? genres : []) {
    const gw = words(g);
    const f = FAMILY_WORDS.find((fam) => fam.keys.some((k) => hasRun(gw, k)));
    if (f) return f.id;
  }
  return null;
}

/** energy, brightness: 0-1 or null (unknown counts as 0.5). -> {family, hue, l, c, blurPx, css}. */
export function moodColour({ genres = [], energy = null, brightness = null } = {}) {
  const e = unit(energy);
  const b = unit(brightness);
  const family = familyOf(genres);
  const hue = family ? FAMILIES.find((f) => f.id === family).hue : NEUTRAL_HUE;
  const l = round3(0.42 + 0.30 * e);
  const c = round3((0.05 + 0.13 * e) * (family ? 1 : NEUTRAL_CHROMA));
  const blurPx = round3(24 + 72 * (1 - b));
  return { family, hue, l, c, blurPx, css: `oklch(${l} ${c} ${hue})` };
}

/** The genre sensor still holds the previous album at a track change: its genres count only while
 *  its album is the playing one, otherwise the colour stays neutral. The same list sensor.<p>_evening
 *  stores: the first 3 genres, else the state; albums compared as text (Home Assistant parses an
 *  album named "1989" to a number). */
export function genresFromSensor(stateObj, playerAlbum) {
  const a = stateObj?.attributes;
  if (!a || playerAlbum == null || playerAlbum === '' || a.album == null || String(a.album) !== String(playerAlbum)) return [];
  if (Array.isArray(a.genres) && a.genres.length) return a.genres.slice(0, 3);
  const s = String(stateObj.state ?? '').trim();
  return NAMELESS.has(s.toLowerCase()) ? [] : [s];
}
