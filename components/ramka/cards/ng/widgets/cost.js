// What a device, a room and the home cost an hour now and what they cost in the last 24 hours (SPEC-115), beside what they draw
// (widgets/room-power.js). The entities are those of the component energy-meter, for the whole home those of energy; the 24 hours are
// the Recorder's. A home that counts no costs shows none.
import { FAIL_AGE, HOUR, MAX_AGE, sessionOf } from "./history.js";

const METER = /^(sensor\.energy_meter_.+)_(energy|power)$/, RATE = /^sensor\.energy_meter_.+_cost_rate$/, HOME = "sensor.energy_cost_rate", HOME_DAY = "sensor.energy_cost_today";
const DASH = "\u2014", SMALL = 0.005, REST = 10;
// The sign people write for a currency in the page's language.
const signs = new Map();
function signOf(lang, code) {
  const key = `${lang} ${code}`;
  if (!signs.has(key)) signs.set(key, /^[A-Z]{3}$/.test(code) ? new Intl.NumberFormat(lang, { style: "currency", currency: code, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((p) => p.type === "currency")?.value ?? code : code);
  return signs.get(key);
}

// The entity of what a counter's kWh cost, or of what a power costs an hour; null where there is none.
export function costOf(hass, id) {
  const [, stem, what] = String(id ?? "").match(METER) ?? [], cost = stem && `${stem}_${what === "energy" ? "cost" : "cost_rate"}`;
  return cost && hass?.states?.[cost] ? cost : null;
}
const counted = (ctx) => Object.keys(ctx.hass?.states ?? {}).some((id) => RATE.test(id));

// "2.15 €/h"; "~" before one that leaves something out; a dash while nobody knows it.
export function rateText(ctx, id) {
  const st = id ? ctx.hass?.states?.[id] : null;
  return moneyText(ctx, st, parseFloat(st?.state));
}
function moneyText(ctx, st, v) {
  if (!Number.isFinite(v)) return DASH;
  const [currency, ...per] = String(st.attributes?.unit_of_measurement ?? "").split("/"), n = (Math.abs(v) < SMALL ? 0 : v).toLocaleString(ctx.lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${st.attributes?.complete === false ? "~" : ""}${n}\u00a0${[signOf(ctx.lang, currency), ...per].join("/")}`;
}

const reads = (ctx, id) => Number.isFinite(parseFloat(ctx.hass?.states?.[id]?.state));
// "" where the power itself is not known: its dash says enough.
export const roomRate = (ctx, power) => (counted(ctx) && reads(ctx, power) ? rateText(ctx, costOf(ctx.hass, power)) : "");
export const ownRate = (ctx, m) => (m.state === "offline" ? "" : roomRate(ctx, m.readings?.power));
export const homeRate = (ctx) => (counted(ctx) ? rateText(ctx, HOME) : "");
export const HOME_RATE = HOME;

// ---- The last 24 hours. A counter's own state says what it counted since it began, or since midnight: the Recorder knows the rest. It is
// asked for a counter once in MAX_AGE, whoever shows it; until it has answered there is a dash, and then the last answer stays, for STALE at most.
let sessions = new WeakMap();
export const forgetDays = () => { sessions = new WeakMap(); clearTimeout(telling); telling = null; };
const listeners = new Set(), STALE = HOUR, TELL_MS = 60;
let telling = null;
// Answers that come together are one drawing; none waits for one that never comes.
const tell = () => { telling ??= setTimeout(() => { telling = null; for (const fn of [...listeners]) fn(); }, TELL_MS); };
// Called when what was asked for is there: whoever shows it draws again. Returns how to stop.
export function onDays(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function dayOf(hass, id, now) {
  const owner = sessionOf(hass);
  if (!owner || typeof hass.callWS !== "function") return null;
  if (!sessions.has(owner)) sessions.set(owner, new Map());
  const known = sessions.get(owner), one = known.get(id) ?? { value: null, next: 0, at: 0, turn: 0 }, last = () => (now - one.at < STALE ? one.value : null);
  known.set(id, one);
  if (now < one.next) return last();
  one.next = now + MAX_AGE;
  const turn = now;
  Promise.resolve(hass.callWS({ type: "recorder/statistic_during_period", statistic_id: id, types: ["change"],
    fixed_period: { start_time: new Date(now - 24 * HOUR).toISOString(), end_time: new Date(now).toISOString() } }))
    .then((got) => { if (turn >= one.turn) { one.turn = one.at = turn; one.value = Number.isFinite(got?.change) ? got.change : null; } }, () => { if (one.next === turn + MAX_AGE) one.next = turn + FAIL_AGE; })
    .then(tell);
  return last();
}
function dayMoney(ctx, id) {
  const st = id && ctx.hass?.states?.[id];
  return st ? moneyText(ctx, st, dayOf(ctx.hass, id, Date.now()) ?? NaN) : "";
}
const dayText = (ctx, id) => { const cost = dayMoney(ctx, id); return cost && ctx.t("ng.appliances.cost_day", { cost }); };
// What stands below a power: its cost an hour and that of the last 24 hours, those of them that there are.
const both = (rate, day) => [rate, day].filter(Boolean);
const dayId = (ctx, meter) => (counted(ctx) ? costOf(ctx.hass, String(meter ?? "").replace(/_power$/, "_energy")) : null);
const ownDay = (ctx, meter) => dayText(ctx, dayId(ctx, meter));
// The same without its words, for where a label stands under it.
export const ownDayMoney = (ctx, m) => dayMoney(ctx, dayId(ctx, m.readings?.power ?? m.readings?.energy));
export const roomCost = (ctx, power) => both(roomRate(ctx, power), ownDay(ctx, power));
// Where a device draws nothing, or no more than at rest, that it costs nothing an hour is no news beside what the day has cost. At work it is: the sun gives it.
export function ownCost(ctx, m) {
  const day = ownDay(ctx, m.readings?.power ?? m.readings?.energy), rate = ownRate(ctx, m);
  const power = ctx.hass.states[m.readings?.power], idle = !(parseFloat(power?.state) * (power?.attributes?.unit_of_measurement === "kW" ? 1000 : 1) >= REST);
  return both(day && idle && Math.abs(parseFloat(ctx.hass.states[costOf(ctx.hass, m.readings?.power)]?.state)) < SMALL ? "" : rate, day);
}
export const homeCost = (ctx) => both(homeRate(ctx), counted(ctx) ? dayText(ctx, HOME_DAY) : "");

export const costIds = (hass, machines) => machines.map((m) => costOf(hass, m.readings?.power)).filter(Boolean);
