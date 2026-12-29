// What a device and a room draw now (SPEC-117), for the page Appliances: a device's own meter, and for a room or the whole home the entity
// that says it. No sum is worked out here: a room's is energy-meter's, the home's is energy's.
import { esc } from "./base.js";
import { HOME_RATE, costOf, homeCost, homeRate, roomCost, roomRate } from "./cost.js";
import { greenOf, sunOf, sunSign } from "./sun-sign.js";

// The whole home among the page's rooms: an id no Area can have.
export const HOME = "whole-home";
const FACTOR = { W: 1, kW: 1000 }, DASH = "\u2014";
const roomId = (area) => `sensor.energy_meter_area_${area}_power`, ROOM = /^sensor\.energy_meter_area_.+_power$/;

// A sensor's power in W; null while it says none.
export function wattsOf(ctx, id) {
  const st = id ? ctx.hass?.states?.[id] : null, w = parseFloat(st?.state) * FACTOR[st?.attributes?.unit_of_measurement];
  return Number.isFinite(w) ? w : null;
}
const said = (w) => `${Math.round(w) || 0}\u00a0W`;

// What the device's own meter says, in whole watts; a dash where nothing measures it alone, or that says nothing. A battery that gives
// takes nothing: then it is what it gives.
export function ownPower(ctx, m) {
  const gives = m.state === "discharging" ? wattsOf(ctx, m.readings?.flow) : null, w = m.state === "offline" ? null : gives === null ? wattsOf(ctx, m.readings?.power) : Math.abs(gives);
  return w === null ? DASH : said(w);
}
export const isKnown = (power) => power !== DASH;

// The entity that says what a room draws, there or not. A meter of an older energy-meter may be called area_…; it has an id.
export const powerId = (space) => (!space ? null : space.id === HOME ? "sensor.energy_home_power" : roomId(space.id));
// What a page follows for a place: what it draws, what that costs, and how much of it the sun gives.
export const placeIds = (hass, space) => { const id = powerId(space); return id ? [id, space.id === HOME ? HOME_RATE : costOf(hass, id), greenOf(hass, id)].filter(Boolean) : []; };
const isSum = (st) => !!st && st.attributes?.id == null;

// {text, label, incomplete}: a room's power by its own entity; null where it has none, or that says nothing.
export function powerOf(ctx, space) {
  const id = powerId(space), st = id ? ctx.hass?.states?.[id] : null, w = isSum(st) ? wattsOf(ctx, id) : null;
  if (w === null) return null;
  const incomplete = space.id !== HOME && st.attributes.complete === false, text = incomplete ? ctx.t("ng.appliances.at_least", { value: said(w) }) : said(w);
  return { text, label: ctx.t("ng.appliances.draws_now", { room: space.title, value: text }), incomplete };
}

// The same for the header, with what it costs an hour where costs are counted (`cost`) with the sign of the sun beside it (`sun`), and where a tap leads: to the rooms of the Energy page, where the home has that view and a room with a sum.
// Once one room has a sum every place has a figure, so that they all look alike: a dash where nothing is known.
export function figureOf(ctx, space) {
  const power = powerOf(ctx, space), sums = Object.entries(ctx.hass?.states ?? {}).some(([id, st]) => ROOM.test(id) && isSum(st));
  if (!space || (!power && !sums)) return null;
  const { text, label } = power ?? { text: DASH, label: ctx.t("ng.appliances.draws_now", { room: space.title, value: DASH }) }, cost = power ? (space.id === HOME ? homeCost(ctx) : roomCost(ctx, powerId(space))) : [],
    sun = cost.length && cost[0] === (space.id === HOME ? homeRate(ctx) : roomRate(ctx, powerId(space))) ? sunOf(ctx, powerId(space)) : null;
  return { text, label: [label, ...cost, sun?.label].filter(Boolean).join(", "), ...(cost.length && { cost }), ...(sun && { sun: sunSign(ctx, powerId(space)) }), go: sums && ctx.config?.energy_page && ctx.config?.devices_page ? { page: "energy", sub: "rooms" } : null };
}

// Its markup, and that of a cost: the number, and smaller the unit and the words around it.
export const wattsHtml = (text) => (/\d/.test(text) ? text.split(/(\d+(?:[.,]\d+)?)/).map((s, i) => (i % 2 ? s : s && `<i>${esc(s)}</i>`)).join("") : esc(text));
