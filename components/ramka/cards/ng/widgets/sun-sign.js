// A small sun beside the cost: how much of what a device, a room or the home draws now comes from the sun (SPEC-115), straight or through the battery
// it had charged. Full, half and empty differ in form, not in colour alone. The entities are those of the component energy-meter,
// for the whole home that of energy; nothing is worked out here but one part of the other. Where nobody knows there is no sign.
const POWER = /^sensor\.energy_meter_.+_power$/, GREEN = /^sensor\.energy_meter_.+_power_green$/, HOME = "sensor.energy_home_power";
export const HOME_GREEN = "sensor.energy_home_green";
const FACTOR = { W: 1, kW: 1000 }, FULL = .95, EMPTY = .05;
const WORDS = { full: "sun", half: "partly", none: "grid" };

const counted = (hass) => Object.keys(hass?.states ?? {}).some((id) => GREEN.test(id));
// The entity of how much of a power comes from the sun: W, for the whole home a percentage; null where there is none.
export function greenOf(hass, id) {
  const green = id === HOME ? counted(hass) && HOME_GREEN : POWER.test(String(id ?? "")) && `${id}_green`;
  return green && hass?.states?.[green] ? green : null;
}
export const sunIds = (hass, powers) => powers.map((id) => greenOf(hass, id)).filter(Boolean);

// {level: full | half | none, label}, or null while either is unknown or nothing is drawn.
export function sunOf(ctx, power) {
  const states = ctx.hass?.states ?? {}, id = greenOf(ctx.hass, power);
  if (!id) return null;
  const watts = (one) => parseFloat(one?.state) * FACTOR[one?.attributes?.unit_of_measurement];
  const drawn = watts(states[power]), part = id === HOME_GREEN ? parseFloat(states[id].state) / 100 : watts(states[id]) / drawn;
  if (!(drawn >= .5) || !Number.isFinite(part)) return null;
  const level = part >= FULL ? "full" : part <= EMPTY ? "none" : "half";
  return { level, label: ctx.t(`ng.appliances.source.${WORDS[level]}`) };
}

const RAYS = "M12 2v2.4M12 19.6V22M2 12h2.4M19.6 12H22M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M4.9 19.1l1.7-1.7M17.4 6.6l1.7-1.7";
const DISC = { full: '<circle cx="12" cy="12" r="4.6" fill="currentColor"/>', half: '<path d="M12 7.4a4.6 4.6 0 0 0 0 9.2z" fill="currentColor"/>', none: "" };
export function sunSign(ctx, power) {
  const sun = sunOf(ctx, power);
  return sun ? `<svg class="sun" data-sun="${sun.level}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.6"/>${DISC[sun.level]}<path d="${RAYS}"/></svg>` : "";
}
// Its width with the space before it: SUN in appliance-fit.js.
export const SUN_CSS = `
.sun { width: 1.05em; height: 1.05em; margin-left: .35em; vertical-align: -.16em; color: var(--s2); }
.sun[data-sun="none"] { color: var(--faint); }
`;
