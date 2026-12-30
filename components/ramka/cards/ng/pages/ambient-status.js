// The overview's shortcuts to a machine that needs somebody (SPEC-121), and whether a calendar can be read for the event.
// The machines are those of the page Appliances; of the Dashboard's Status come only Dishwasher Duty's question who unloaded,
// and a printer or dishwasher that Appliances does not have. Status itself is no Ambient screen since 0.64.0 (SPEC-111).
import { icon } from "../shell/icons.js";
import { canNeed, lines, machines, needing } from "../widgets/appliance-data.js";
import { kindOf } from "../widgets/appliance-kinds.js";
import { esc } from "../widgets/base.js";
import { dishUnloaded, faceOf, hasMachines as hasStatusMachines, machineReading, quickTargets, tileName, tileIcon, visibleStatusTiles } from "./status.js";

export const STATUS_CSS = `
.amb-shortcuts { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0,1fr); gap: var(--gap); }
.amb-shortcuts:empty { display: none; }
@media (max-width: 560px) { .amb-shortcuts { grid-auto-flow: row; gap: 8px; } }
.amb-shortcuts button {
  color: var(--text); background: var(--card); border: none; border-radius: var(--r-grid);
  min-height: 52px; padding: 0 1.1em; font: inherit; font-size: clamp(14px,1.55cqw,22px); cursor: pointer; text-align: left;
  display: flex; gap: .65em; align-items: center; min-width: 0; box-shadow: var(--shadow-card);
}
.amb-shortcuts strong { margin-left: auto; line-height: 1.35; }
.amb-shortcuts .i { width: 1.4em; height: 1.4em; fill: none; stroke: currentColor; stroke-width: 1.7; flex: none; color: var(--s1); }
.amb-shortcuts span, .amb-shortcuts strong { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
/* Its picture tells which machine it is: the name gives way before what it needs. */
.amb-shortcuts span { flex-shrink: 6; }
`;

export function eventVisible(ctx) {
  return !!ctx.config?.calendar?.entities?.some(id => ctx.state(id).available);
}

function reading(ctx,tile) {
  const state = ctx.hass.states[tile.entity]?.state;
  if (state === "unknown" || state === "unavailable") return {sv:ctx.t(`ng.status.${state}`)};
  if (tile.kind === "lights" && tile.items.some(t => !ctx.state(t.entity).available)) return {sv:"—"};
  return faceOf(ctx,tile,{dish:machineReading(ctx,tile)});
}
function machineHtml(ctx,tile) {
  const f = reading(ctx,tile);
  const value = esc([f.sv,f.unit].filter(x => x != null).join(" "));
  const name = esc(tileName(ctx,tile));
  const target = ctx.state(tile.entity).available
    ? `data-kind="${tile.kind}" data-machine-target="${esc(tile.entity)}"` : 'data-go="status"';
  return `<button data-quick ${target}>${tileIcon(tile)}<span>${name}</span><strong>${value}</strong>›</button>`;
}

const applianceHtml = (ctx, m, now) => `<button data-quick data-appliance="${esc(m.id)}">${icon(kindOf(m).icon)}<span>${esc(m.name)}</span><strong>${esc(lines(ctx, m, now, { paid: false }).big)}</strong>›</button>`;

// Whether the home has a machine that may ever need somebody.
export const hasMachines = (ctx) => hasStatusMachines(ctx.config) || canNeed(ctx);

// Appliances may use a virtual energy meter while Dishwasher Duty names its physical source.
function meterSource(ctx, id) {
  const meter = ctx.hass.states[id]?.attributes;
  return meter?.component === "energy-meter" && meter.source ? meter.source : id;
}

export function shortcutHtml(ctx, now = new Date()) {
  if (ctx.settings?.overview_hidden?.includes("status")) return "";
  const known = ctx.config?.appliances_page ? machines(ctx) : [];
  const targets = quickTargets(ctx).filter((t) => t.kind !== "printer" || !known.some((m) => m.kind === "printer_3d"));
  const asked = needing(ctx, now);
  const tiles = targets.length || asked.some((m) => m.kind === "dishwasher") ? visibleStatusTiles(ctx) : [];
  // A duty prompt replaces only its own machine's "done". If several machines could match, keep their shortcuts.
  const dishes = known.filter((m) => m.kind === "dishwasher");
  for (const tile of tiles) {
    const duty = tile.item?.dishwasher;
    if (tile.kind !== "dish" || !duty) continue;
    const shared = (m) => ["power", "energy"].filter((key) => duty[key] && m.readings[key]);
    const matches = dishes.filter((m) => m.entity === tile.entity || shared(m).some((key) =>
      meterSource(ctx, duty[key]) === meterSource(ctx, m.readings[key])));
    const only = dishes.length === 1 && !shared(dishes[0]).length;
    const match = matches.length === 1 ? matches[0] : only ? dishes[0] : null;
    const same = asked.findIndex((m) => m.entity === match?.entity && m.state === "done");
    if (same >= 0 && (targets.some((t) => t.kind === "dish" && t.entity === tile.entity) || dishUnloaded(ctx, tile, asked[same].since))) asked.splice(same, 1);
  }
  return targets.map(t => machineHtml(ctx,tiles.find(v => v.entity === t.entity))).join("") + asked.map((m) => applianceHtml(ctx, m, now)).join("");
}
