// The optional SPEC-062 aggregate. Keep unknown or malformed data out of the map.
export const HOUSEHOLD_RANGES = { hour: 60, day: 1440 };
const MINUTE = 60000;
const validId = (value) => typeof value === "string" && /^[a-z0-9_]+$/.test(value);
const validCount = (value) => Number.isSafeInteger(value) && value >= 0;
const colour = /^#[0-9a-f]{6}$/i;

export function householdReport(household, receivers, reportStart, reportEnd) {
  const people = household?.people;
  if (!Array.isArray(people) || !people.length || people.length > 16
    || new Set(people.map((person) => person?.id)).size !== people.length
    || !people.every((person) => validId(person?.id) && typeof person.label === "string"
      && person.label.trim() && [...person.label].length <= 80 && typeof person.colour === "string" && colour.test(person.colour)
      && typeof person.tracked === "boolean" && typeof person.provisional === "boolean")) return null;
  const tracked = people.filter((person) => person.tracked);
  if (!tracked.length) return null;
  const windows = {};
  for (const [key, span] of Object.entries(HOUSEHOLD_RANGES)) {
    const source = household.windows?.[key];
    const start = Date.parse(source?.start);
    const end = Date.parse(source?.end);
    const length = (end - start) / MINUTE;
    if (end !== reportEnd || start !== Math.max(reportStart, reportEnd - span * MINUTE)
      || !Number.isInteger(length) || length < 1 || length > span
      || typeof source.coverage_incomplete !== "boolean" || !source.people
      || Object.keys(source.people).length !== tracked.length) return null;
    const rooms = Object.create(null);
    for (const area of receivers) rooms[area] = [];
    for (const person of tracked) {
      const observation = Object.hasOwn(source.people, person.id) && source.people[person.id];
      const { minutes, ambiguous_minutes, no_sample_minutes } = observation || {};
      if (!minutes || typeof minutes !== "object" || Array.isArray(minutes)
        || !validCount(ambiguous_minutes) || !validCount(no_sample_minutes)) return null;
      let total = ambiguous_minutes + no_sample_minutes;
      for (const [area, count] of Object.entries(minutes)) {
        if (!Object.hasOwn(rooms, area) || !validCount(count)) return null;
        if (count) rooms[area].push({ ...person, minutes: count });
        total += count;
      }
      if (total !== length) return null;
    }
    const max = Math.max(0, ...Object.values(rooms).map(roomMinutes));
    windows[key] = { start, end, rooms, max, incomplete: source.coverage_incomplete };
  }
  return { people, windows };
}

export const roomMinutes = (rows) => rows.reduce((total, row) => total + row.minutes, 0);

export function roomShares(rows) {
  const total = roomMinutes(rows);
  const quotas = rows.map(({ minutes }) => 100 * minutes / total);
  const shares = quotas.map(Math.floor);
  const missing = 100 - shares.reduce((sum, share) => sum + share, 0);
  const remainders = quotas.map((quota, index) => ({ index, rest: quota - shares[index] }));
  remainders.sort((a, b) => b.rest - a.rest).slice(0, missing).forEach(({ index }) => shares[index]++);
  return rows.map((row, index) => ({ ...row, share: shares[index] }));
}

// Each colour occupies its share of the room's width, with a narrow blend where two meet.
// The polygon clips the fill. These stops carry no geographic position within the room.
export function roomGradient(rows) {
  const total = roomMinutes(rows);
  const stops = [{ offset: 0, colour: rows[0].colour, edge: true }];
  let boundary = 0;
  rows.slice(0, -1).forEach((row, index) => {
    const next = rows[index + 1];
    boundary += row.minutes / total;
    const blend = Math.min(0.10, row.minutes / total / 3, next.minutes / total / 3);
    stops.push({ offset: boundary - blend, colour: row.colour },
      { offset: boundary + blend, colour: next.colour });
  });
  if (rows.length === 1) stops.push({ offset: 0.45, colour: rows[0].colour });
  stops.push({ offset: 1, colour: rows.at(-1).colour, edge: true });
  return stops;
}
