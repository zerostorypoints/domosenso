// Number and time formatting for widgets. No words of its own: units are symbols, relative
// time comes from Intl in the language of hass.
import { language } from "../../lib/i18n.js";

export function num(value, digits = 0) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(digits) : "—";
}
export const ppm = (n) => (num(n) === "—" ? "—" : `${num(n)} ppm`);
export const deg = (n) => (num(n, 1) === "—" ? "—" : `${num(n, 1)}°`);

const STEPS = [["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]];

// `now` is a parameter so a test can fix the clock.
export function since(date, hass, now = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "—";
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const [unit, size] = STEPS.find(([, s]) => Math.abs(seconds) >= s) ?? STEPS[3];
  return new Intl.RelativeTimeFormat(language(hass), { numeric: "auto" }).format(Math.round(seconds / size), unit);
}
