// Today's listening for the Diary layout (SPEC-065): the playing sensor's history as minute ranges.

/** [[start, end], ...] in minutes since `midnight`, from history rows ({state, last_changed}). */
export function spans(rows, midnight, now) {
  const out = []; let start = null;
  const minute = (t) => Math.max(0, (new Date(t) - midnight) / 60000);
  for (const row of rows || []) {
    if (row.state === 'on' && start === null) start = minute(row.last_changed);
    else if (row.state !== 'on' && start !== null) { out.push([start, minute(row.last_changed)]); start = null; }
  }
  if (start !== null) out.push([start, (now - midnight) / 60000]);
  return out.filter(([a, b]) => b > a);
}

/** Hours as {h, m}. */
export function hoursMinutes(hours) {
  const m = Math.round((Number(hours) || 0) * 60);
  return { h: Math.floor(m / 60), m: m % 60 };
}
