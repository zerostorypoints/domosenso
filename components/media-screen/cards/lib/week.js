// Week and evening figures from Home Assistant's hourly long-term statistics (SPEC-067).

/** Monday 00:00 local time of the week containing `now`. */
export function weekStart(now) {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/** The sum of the hourly changes of a total (hours this week of one source). */
export function sumChange(rows) {
  return (rows || []).reduce((s, r) => s + (Number.isFinite(r?.change) ? r.change : 0), 0);
}

/** The last `days` evenings (18-24 h, local), oldest first: {date, mean (energy), min, max}. */
export function evenings(rows, now, days = 7) {
  const out = [];
  for (let k = days - 1; k >= 0; k--) {
    const date = new Date(now); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() - k);
    const from = new Date(date).setHours(18), to = new Date(date).setHours(24);
    const hours = (rows || []).filter((r) => r.start >= from && r.start < to && Number.isFinite(r.mean));
    out.push(hours.length ? {
      date,
      mean: 10 * Math.log10(hours.reduce((s, r) => s + 10 ** (r.mean / 10), 0) / hours.length),
      min: Math.min(...hours.map((r) => r.min)), max: Math.max(...hours.map((r) => r.max)),
    } : { date, mean: null, min: null, max: null });
  }
  return out;
}
