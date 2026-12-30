// What a device is made of, and its aspects: each a thing one wants to know or do, not a kind of sensor (SPEC-105).
//
// An aspect: {id, there(ctx, device), entities(ctx, device) -> for Home Assistant's charts,
//   ready?(done) -> stop(), when what it needs is loaded later,
//   mount(host, ctx, getDevice, {onOpen}) -> {update(ctx), destroy(), hide?(), open?, floor?, entities}}
// A new one is added to ASPECTS; the others and the window (device-sheet.js) do not change.
import { machines } from "./appliance-data.js";
import { climate } from "./device-climate.js";
import { control } from "./device-control.js";
import { energy } from "./device-energy.js";
import { media } from "./device-media.js";
import { measures } from "./device-measures.js";
import { print } from "./device-print.js";
import { tv } from "./device-tv.js";
import { sourceOf } from "./virtual-meter.js";

export const ASPECTS = [control, print, climate, tv, media, energy, measures];

const BESIDE = ["temperature", "humidity", "water"];
// What only the inputs can name: Home Assistant has no class for it that says so.
const NAMED = [...BESIDE, "compressor"];
const classOf = (ctx, id) => ctx.hass.states[id]?.attributes?.device_class;

// The visible sensors of the Home Assistant device an entity belongs to, without diagnostics; none where that is not known.
function neighbours(ctx, id) {
  const all = ctx.hass.entities ?? {}, device = all[id]?.device_id;
  if (!device) return [];
  return Object.keys(all).filter((one) => all[one].device_id === device && !all[one].hidden && !all[one].entity_category && one.startsWith("sensor.") && ctx.hass.states[one]);
}

// ref: {machine?: id, stat?, rate?, name?} as a tap names it. {key, name, machine (appliance-data.js, or null), stat (its energy
// counter), rate (its power sensor), voltage, current, others: [{role, entity, name (null: the role's word)}]}; null where there is none.
export function deviceOf(ctx, ref) {
  const m = ref.machine != null ? machines(ctx).find((one) => one.id === ref.machine) ?? null : null;
  if (!m && (ref.machine != null || ![ref.stat, ref.rate].some((id) => id && ctx.hass.states[id]))) return null;
  // The counter that was tapped is the one the window shows, also where the machine names another (SPEC-112).
  const r = m?.readings ?? {}, stat = ref.stat ?? r.energy ?? null, rate = ref.rate ?? r.power ?? null;
  const meter = stat ?? rate, beside = neighbours(ctx, sourceOf(ctx.hass, meter) ?? meter);
  // A device with several counters has several circuits, and nothing says which one a voltage or a current belongs to.
  const single = !m && beside.filter((id) => classOf(ctx, id) === "energy").length === 1;
  const one = (kind) => { const found = single ? beside.filter((id) => classOf(ctx, id) === kind) : []; return found.length === 1 ? found[0] : null; };
  const others = NAMED.filter((role) => r[role]).map((role) => ({ role, entity: r[role], name: null }));
  for (const id of beside) if (BESIDE.includes(classOf(ctx, id)) && !others.some((o) => o.entity === id)) others.push({ role: classOf(ctx, id), entity: id, name: ctx.hass.states[id].attributes.friendly_name ?? null });
  return { key: m ? `appliance.${m.id}` : `meter.${stat ?? rate}`, name: m?.name ?? ref.name ?? stat ?? rate, machine: m, stat, rate,
    voltage: r.voltage ?? one("voltage"), current: r.current ?? one("current"), others: others.filter((o) => ctx.state(o.entity).available) };
}

// Home Assistant's page History with these entities and its arrow back.
export const historyPath = (entities) => `/history?entity_id=${encodeURIComponent(entities.join(","))}&back=1`;
