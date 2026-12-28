// What a device, a room and the home cost an hour now (SPEC-115), beside what they draw (widgets/room-power.js). The entities are those of
// the component energy-meter, for the whole home that of energy; nothing is worked out here. A home that counts no costs shows none.
const METER = /^(sensor\.energy_meter_.+)_(energy|power)$/, RATE = /^sensor\.energy_meter_.+_cost_rate$/, HOME = "sensor.energy_cost_rate";
const DASH = "\u2014", SMALL = 0.005;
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

// "2,15 zł/h"; "~" before one that leaves something out; a dash while nobody knows it.
export function rateText(ctx, id) {
  const st = id ? ctx.hass?.states?.[id] : null, v = parseFloat(st?.state);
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

export const costIds = (hass, machines) => machines.map((m) => costOf(hass, m.readings?.power)).filter(Boolean);
