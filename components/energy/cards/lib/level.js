// Is electricity cheap or dear now, and until when; and which words and tone a load's advice gets.
// The home may fix the levels (the attributes `cheap_below` and `dear_from` of sensor.energy_price_now);
// without them the price now is compared with the known coming ones.
import { numberOf } from "./base.js";
import { formatDate, language } from "./i18n.js";

export const PRICE = "sensor.energy_price_now", AHEAD = "sensor.energy_price_ahead";
const LOCALE = { en: "en-GB", de: "de-CH", pl: "pl-PL" };
// Prices closer together than this share of the highest are one price.
const FLAT = 0.1;

export const amount = (ctx, v, digits) => (v == null ? "—" : new Intl.NumberFormat(LOCALE[language(ctx.hass)], { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v));
// "PLN/kWh" with the sign people write for the currency in the page's language.
export function moneyUnit(ctx, unit) {
  const [code, ...rest] = String(unit ?? "").split("/");
  let sign = code;
  if (/^[A-Z]{3}$/.test(code)) sign = new Intl.NumberFormat(LOCALE[language(ctx.hass)], { style: "currency", currency: code, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((p) => p.type === "currency")?.value ?? code;
  return [sign, ...rest].join("/");
}

// The known prices from now on: [{from, to, price}] in ms.
export function pricesOf(ctx, now = Date.now()) {
  const raw = ctx.state(AHEAD).attrs.prices;
  return (Array.isArray(raw) ? raw : []).map((p) => ({ from: Math.max(now, Date.parse(p?.start)), to: Date.parse(p?.end), price: Number(p?.price) }))
    .filter((p) => p.to > p.from && Number.isFinite(p.price));
}

const fixed = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
// (price) -> "cheap" | "middle" | "dear" | "flat"
export function levels(ctx, slots) {
  const a = ctx.state(PRICE).attrs;
  const cheap = fixed(a.cheap_below), dear = fixed(a.dear_from) ?? cheap;
  if (cheap != null) return (p) => (p < cheap ? "cheap" : p >= dear ? "dear" : "middle");
  const all = [...slots.map((s) => s.price), numberOf(ctx.state(PRICE))].filter((v) => v != null);
  const low = Math.min(...all), high = Math.max(...all);
  if (!(high - low > FLAT * Math.abs(high))) return () => "flat";
  return (p) => (p <= low + (high - low) / 3 ? "cheap" : p >= high - (high - low) / 3 ? "dear" : "middle");
}

// {level, price, slots, levelOf, until: ms or null, next: the level from then, known: ms the list ends}; null without a price.
export function levelNow(ctx, now = Date.now()) {
  const price = numberOf(ctx.state(PRICE));
  if (price == null) return null;
  const slots = pricesOf(ctx, now), levelOf = levels(ctx, slots), level = levelOf(price);
  const change = slots.find((s) => s.from > now && levelOf(s.price) !== level);
  return { level, price, slots, levelOf, until: change?.from ?? null, next: change ? levelOf(change.price) : null, known: slots.at(-1)?.to ?? null };
}

// A time as "21:00", "tomorrow" by its weekday: "Fri 06:00".
export function when(ctx, ms, now = Date.now()) {
  const d = new Date(ms), clock = formatDate(ctx.hass, d, { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date(now).toDateString() ? clock : `${formatDate(ctx.hass, d, { weekday: "short" })} ${clock}`;
}

// A load's {tone: "good" | "dear" | "none", key, vars}: what to do, said in two words.
export function adviceOf(ctx, load, level) {
  if (load.verdict === "now") return { tone: "good", key: "now" };
  if (load.verdict === "wait") {
    const start = Date.parse(load.start ?? "");
    return { tone: level === "dear" ? "dear" : "none", ...(Number.isNaN(start) ? { key: "later" } : { key: "from", vars: { time: when(ctx, start) } }) };
  }
  if (load.verdict === "any") return level === "dear" && !["sun", "battery"].includes(load.reason) ? { tone: "none", key: "same" } : { tone: "good", key: "now" };
  return { tone: "none", key: "unknown" };
}
// Cheap is green, dear is amber as a raised reading of the air; coral ("needs a person" in Ramka)
// is kept for one case, dear electricity the home is buying right now: better hold back. Everything else is neutral.
export const TONE = { good: "var(--good)", dear: "var(--raised)", stop: "var(--alert)", none: "var(--text)" };
export const LEVEL_TONE = { cheap: "good", middle: "none", dear: "dear", flat: "none" };
