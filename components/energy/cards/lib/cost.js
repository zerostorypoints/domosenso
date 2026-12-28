// What electricity costs, as the component energy-meter counts it (SPEC-115): each device, shared meter and room has a cost beside its kWh and a rate
// beside its power, by the price of the place it hangs on. Nothing is worked out here: what has no such entity has no cost.
import { numberOf } from "./base.js";
import { hasGreen } from "./green.js";
import { amount, levelNow, moneyUnit } from "./level.js";

const METER = /^(sensor\.energy_meter_.+)_(energy|power)$/, COST = /^sensor\.energy_meter_.+_cost$/, RATE = /^sensor\.energy_meter_.+_cost_rate$/;
const SMALL = 0.005;
export const BATTERY = "sensor.energy_battery_content_price";

// The entity of what a counter's kWh cost, or of what a power costs an hour; null where there is none.
export function costOf(hass, id) {
  const [, stem, what] = String(id ?? "").match(METER) ?? [], cost = stem && `${stem}_${what === "energy" ? "cost" : "cost_rate"}`;
  return cost && hass?.states?.[cost] ? cost : null;
}
// Whether this home counts costs at all, now or over a time: every row then has a place for one.
export const hasCosts = (hass, now) => Object.keys(hass?.states ?? {}).some((id) => (now ? RATE : COST).test(id));

// {value, unit} as people write it: the number in two decimals and the sign of the currency; a dash without a value.
export const money = (ctx, value, unit) => (value == null ? { value: "\u2014", unit: "" } : { value: amount(ctx, Math.abs(value) < SMALL ? 0 : value, 2), unit: moneyUnit(ctx, unit) });

export const priceOf = (hass, rate) => {
  const supply = hass?.states?.[rate]?.attributes?.supply;
  return supply ? `sensor.energy_supply_${supply}_price` : null;
};
// One sentence: what a kWh costs now where this device hangs, and which sources it comes from, the largest first. Nothing without a price.
export function mixText(ctx, rate) {
  const id = priceOf(ctx.hass, rate), st = id && ctx.state(id), n = st && numberOf(st), mix = st?.attrs.mix;
  if (n == null) return "";
  const { value, unit } = money(ctx, n, st.attrs.unit_of_measurement ?? "PLN/kWh"), price = `${value} ${unit}`, t = (key, vars) => ctx.t(`card.device.${key}`, vars);
  const parts = Object.entries(mix ?? {}).filter(([, part]) => part > 0).sort((a, b) => b[1] - a[1]);
  if (!parts.length) return t("price", { price });
  // What is in the battery came from the sun and from the grid; said only in a home whose screens tell the sun's part at all.
  const charged = hasGreen(ctx.hass, true) ? ctx.state(BATTERY).attrs.green : null, sun = typeof charged === "number" ? Math.round(charged) : null;
  const how = (source) => (source !== "battery" || sun == null ? source : sun <= 0 ? "battery_grid" : sun >= 100 ? "battery_sun" : "battery_part"), vars = { sun: `${sun}\u00a0%` };
  if (parts.length > 1) return t("price_mix", { price, parts: parts.map(([source, part]) => t(`part.${how(source)}`, { share: `${part}\u00a0%`, ...(how(source) === "battery_part" && vars) })).join(", ") });
  // The words for the tariff only where the home fixed what is cheap: a guess by the coming prices would change them during the day.
  const level = parts[0][0] === "grid" && ctx.state("sensor.energy_price_now").attrs.cheap_below != null ? levelNow(ctx)?.level : null;
  return t("price_one", { price, from: t(`all.${how(parts[0][0])}${level === "cheap" || level === "dear" ? `_${level}` : ""}`, how(parts[0][0]) === "battery_part" ? vars : undefined) });
}
