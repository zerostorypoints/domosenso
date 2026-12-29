// How much of the electricity came from the sun, as the component energy-meter counts it (SPEC-115): each device, shared meter and room has a counter
// of it beside its kWh, and the W of now beside its power. Straight from the panels, or from the battery in the part the sun had charged.
import { esc } from "./base.js";
import { COLOR } from "./data.js";

const METER = /^(sensor\.energy_meter_.+)_(energy|power)$/, GREEN = /^sensor\.energy_meter_.+_energy_green$/, NOW = /^sensor\.energy_meter_.+_power_green$/;
// The sun and the grid have the colours they have on the whole page; grey is what nobody knows the source of.
export const MIX_CSS = `
.mix { display: flex; gap: 2px; min-width: 2px; }
.mix i { display: block; flex: 1 1 0; min-width: 2px; }
[data-part="sun"] { background: ${COLOR.solar}; } [data-part="grid"] { background: ${COLOR.grid}; } [data-part="unknown"] { background: var(--faint); opacity: .55; }`;

// The entity of how much of a counter's kWh, or of a power, came from the sun; null where there is none.
export function greenOf(hass, id) {
  const green = METER.test(String(id ?? "")) && `${id}_green`;
  return green && hass?.states?.[green] ? green : null;
}
// Whether this home counts the sun's part at all, now or over a time.
export const hasGreen = (hass, now) => Object.keys(hass?.states ?? {}).some((id) => (now ? NOW : GREEN).test(id));

// What `value` is made of. `since`: how much of it was used while the sun's part was counted, `green`: that part. The rest is of nobody knows where.
export function partsOf({ value, green, since }) {
  const all = Math.max(0, value ?? 0), counted = green == null || since == null ? 0 : Math.max(0, since), known = Math.min(all, counted);
  const sun = counted > 0 ? known * Math.min(1, Math.max(0, green) / counted) : 0;
  return { sun, grid: known - sun, unknown: all - known };
}
// "70 % from the sun", of what is known; nothing where nothing is.
export function shareText(ctx, { sun, grid }) {
  return sun + grid > 0 ? ctx.t("card.devices.from_sun", { share: `${Math.round((100 * sun) / (sun + grid))}\u00a0%` }) : "";
}
// Which parts are to be seen: from a hundredth of the whole.
export const seen = (parts) => Object.keys(parts).filter((k) => parts[k] > 0 && parts[k] >= (parts.sun + parts.grid + parts.unknown) / 100);
const short = (n) => String(Number(n.toFixed(3)));
// The bar, as long as the whole is of `most`. In words it says the share, so that colour is not the only one to tell it.
export function barHtml(ctx, parts, most) {
  const all = parts.sun + parts.grid + parts.unknown;
  if (!(all > 0)) return "";
  return `<span class="mix" style="width:${((100 * all) / most).toFixed(1).replace(/\.0$/, "")}%" role="img" aria-label="${esc(shareText(ctx, parts) || ctx.t("card.devices.source.unknown"))}">${seen(parts).map((k) => `<i data-part="${k}" style="flex-grow:${short((100 * parts[k]) / all)}"></i>`).join("")}</span>`;
}
