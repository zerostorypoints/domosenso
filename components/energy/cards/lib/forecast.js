// The solar forecast by day and hour, from the rows of sensor.energy_solar_forecast: [{start (seconds), kwh}].
// Days and hours are the viewer's local ones, as in the other cards.
export const FORECAST = "sensor.energy_solar_forecast";
const HOUR = 3600e3;
export const midnight = (ms, plus = 0) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus).getTime(); };

// [{date, kwh, hours: [24 numbers], left}] from today on, only days the forecast has rows for.
// `left` is what is still to come; the running hour counts whole.
export function byDay(rows, now) {
  const days = new Map(), today = midnight(now);
  for (const r of Array.isArray(rows) ? rows : []) {
    const t = Number(r?.start) * 1000, kwh = Number(r?.kwh);
    if (r?.start == null || r?.kwh == null || !Number.isFinite(t) || !Number.isFinite(kwh)) continue;
    const date = midnight(t);
    if (date < today) continue;
    if (!days.has(date)) days.set(date, { date, kwh: 0, hours: Array(24).fill(0), left: 0 });
    const day = days.get(date), h = new Date(t).getHours();
    day.kwh += kwh;
    day.hours[h] += kwh;
    if (t + HOUR > now) day.left += kwh;
  }
  return [...days.values()].sort((a, b) => a.date - b.date);
}

// The days to show: from today while the sun still has something to give, else from tomorrow.
export function coming(days, now, count = 5) {
  const today = midnight(now), rest = days.filter((d) => d.date > today || d.left >= 0.05);
  return (rest.length ? rest : days).slice(0, count);
}

// 0 today, 1 tomorrow, null further on.
export const nearDay = (date, now) => [0, 1].find((n) => midnight(now, n) === date) ?? null;

// How strong the sun is, by the share of the panels' peak power an hour gives: 0 under a tenth, then from 10, 25, 50
// and 75 %. The first limits lie closer together, as most hours of a year are weak ones.
export const LIMITS = [0.1, 0.25, 0.5, 0.75];
export const level = (share) => LIMITS.filter((x) => share >= x).length;
// One hue, the sun's own in even steps from near the card to its full colour: weak recedes, by night and by day.
export const LEVELS = [28, 46, 64, 82, 100].map((part) => `color-mix(in oklab, var(--s2) ${part}%, var(--card-tone))`);

// The hours with sun on any of the days, as [first, last]: every day keeps the same axis.
export function sunHours(days) {
  const lit = Array.from({ length: 24 }, (_, h) => h).filter((h) => days.some((d) => d.hours[h] > 0));
  return lit.length ? [lit[0], lit.at(-1)] : null;
}

// The weather of a day's hours, [{hour, code (WMO), cloud (%)}], from an hourly forecast as Open-Meteo gives it ({time
// (seconds), weather_code, cloud_cover?}). A code describes the hour that ends at its time, as Ramka's Weather reads it.
function weatherOf(day, hourly) {
  const time = Array.isArray(hourly?.time) ? hourly.time : [], out = [];
  for (const [i, t] of time.entries()) {
    const code = hourly.weather_code?.[i + 1];
    if (midnight(t * 1000) !== day.date || time[i + 1] !== t + 3600 || !Number.isFinite(code)) continue;
    const ends = [hourly.cloud_cover?.[i], hourly.cloud_cover?.[i + 1]].filter(Number.isFinite);
    out.push({ hour: new Date(t * 1000).getHours(), code, cloud: ends.length === 2 ? (ends[0] + ends[1]) / 2 : undefined });
  }
  return out;
}

// The sky over a day while the panels give something, or null without the weather of at least half of those hours.
export function skyOf(day, hourly) {
  const read = weatherOf(day, hourly).filter((r) => day.hours[r.hour] > 0);
  return read.length && read.length >= day.hours.filter((v) => v > 0).length / 2 ? summed(read) : null;
}

// The sky of each single hour: [24 of {sky, cloud, sun} or null].
export function skiesOf(day, hourly) {
  const out = Array(24).fill(null);
  for (const r of weatherOf(day, hourly)) out[r.hour] = summed([r]);
  return out;
}

// Rain, snow or fog name the hours from a third of them on; else the clouds do, as they are what the panels feel.
function summed(read) {
  const often = (test) => read.filter((r) => test(r.code)).length >= read.length / 3;
  const clouds = read.map((r) => r.cloud).filter(Number.isFinite);
  const cloud = clouds.length === read.length ? clouds.reduce((a, b) => a + b, 0) / clouds.length : null;
  // Without the cover the code tells it roughly: 0 clear, 1 mostly clear, 2 partly, 3 and more overcast.
  const cover = cloud ?? read.reduce((sum, r) => sum + [0, 20, 50][r.code] || sum + (r.code > 2 ? 100 : 0), 0) / read.length;
  const snow = (c) => (c >= 71 && c <= 77) || c === 85 || c === 86;
  const sky = often((c) => c >= 95) ? "storm" : often(snow) ? "snow" : often((c) => c >= 51 && c < 95 && !snow(c)) ? "rain" : often((c) => c === 45 || c === 48) ? "fog"
    : cover < 25 ? "sun" : cover < 70 ? "partly" : "cloud";
  return { sky, cloud, sun: 1 - Math.min(100, cover) / 100 };
}

// The light in a tile's corner, as the picture's on Now: the sky's colour, and a second one beside it when the day is mixed.
const LIGHT = { sun: "var(--s2)", cloud: "var(--muted)", rain: "var(--s1)", snow: "var(--out)", fog: "var(--faint)", storm: "color-mix(in oklab, var(--s1) 60%, var(--alert))" };
export const lightOf = ({ sky, sun }) => (sky === "partly" ? [LIGHT.sun, LIGHT.cloud] : sky !== "sun" && sky !== "cloud" && sun >= 1 / 3 ? [LIGHT[sky], LIGHT.sun] : [LIGHT[sky], LIGHT[sky]]);

// Round steps up to `top` for the axis, two to four of them: 7.2 -> 2, 4, 6.
export function ticks(top) {
  if (!(top > 0)) return [];
  const ten = 10 ** Math.floor(Math.log10(top)), step = [0.2, 0.5, 1, 2, 5].map((x) => x * ten).find((x) => top / x < 4.5);
  return Array.from({ length: Math.floor(top / step + 1e-9) }, (_, i) => Number(((i + 1) * step).toPrecision(6)));
}

const CLOUD = '<path d="M7 18a4 4 0 0 1 .5-7.97A5 5 0 0 1 17 11a3 3 0 0 1 .5 6.97Z"/>', HIGH = '<path d="M7 15a4 4 0 0 1 .5-7.97A5 5 0 0 1 17 8a3 3 0 0 1 .5 6.97Z"/>';
export const SKY = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
  partly: '<path d="M9 3.5v1.6M3.9 5.9 5 7M2 11h1.6M14.1 5.9 13 7M5.9 13.2A3.8 3.8 0 1 1 12.4 9.6"/><path d="M9.5 20a3.6 3.6 0 0 1 .4-7.18A4.4 4.4 0 0 1 18.2 14a3 3 0 0 1 .3 6Z"/>',
  cloud: CLOUD, rain: `${HIGH}<path d="m9 18-1 3M13 18l-1 3M17 18l-1 3"/>`, snow: `${HIGH}<path d="M8 18.5v.01M12 18.5v.01M16 18.5v.01M10 21v.01M14 21v.01"/>`,
  fog: `${HIGH}<path d="M6 18h12M8 21h8"/>`, storm: `${HIGH}<path d="m12.5 16-2 3h3l-2 3"/>`,
};
