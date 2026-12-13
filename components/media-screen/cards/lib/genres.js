// The Genres view's figures (2026-12-13): sensor.<prefix>_genre_hours keeps the hours per genre as
// MusicBrainz names them, all time (attribute hours) and this week (week, valid while week_start is
// this Monday). The names are used as they come: no families, so a genre heard for the first time
// shows under its own name at once.

const NAMELESS = new Set(['', 'unknown', 'unavailable', 'none']);
const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const MIN_HOURS = 0.05;   // three minutes: a skipped track is not a genre heard

const list = (m) => (isMap(m) ? Object.entries(m) : [])
  .map(([label, h]) => ({ label, hours: Number(h) }))
  .filter((g) => !NAMELESS.has(String(g.label).trim().toLowerCase()) && Number.isFinite(g.hours) && g.hours >= MIN_HOURS)
  .sort((a, b) => b.hours - a.hours);
const sum = (l) => l.reduce((s, g) => s + g.hours, 0);

function mondayOf(now) {
  const d = new Date(now); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** attrs: the genre hours sensor's attributes. -> {week, weekHours, all, allHours, allCount}, lists the largest first. */
export function genreTotals(attrs, now = new Date()) {
  const week = attrs?.week_start === mondayOf(now) ? list(attrs.week) : [];
  const all = list(attrs?.hours);
  return { week, weekHours: sum(week), all, allHours: sum(all), allCount: all.length };
}

/** At most `rows` rows; past that the last row sums the rest: {label: null, hours, count}. */
export function genreShelf(genres, rows = 6) {
  if (genres.length <= rows) return genres;
  const rest = genres.slice(rows - 1);
  return [...genres.slice(0, rows - 1), { label: null, hours: sum(rest), count: rest.length }];
}
