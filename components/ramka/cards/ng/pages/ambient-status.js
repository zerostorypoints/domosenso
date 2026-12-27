// What the overview takes from the Dashboard's Status: the shortcuts to a machine that needs somebody, and whether the
// calendar's event shows. Status itself is no Ambient screen since 0.64.0 (SPEC-111).
import { esc } from "../widgets/base.js";
import { faceOf, machineReading, quickTargets, tileName, tileIcon, visibleStatusTiles } from "./status.js";

export const STATUS_CSS = `
.amb-shortcuts { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0,1fr); gap: var(--gap); }
.amb-shortcuts:empty { display: none; }
.amb-shortcuts button {
  color: var(--text); background: var(--card); border: none; border-radius: var(--r-grid);
  min-height: 52px; padding: 0 1.1em; font: inherit; font-size: clamp(14px,1.55cqw,22px); cursor: pointer; text-align: left;
  display: flex; gap: .65em; align-items: center; min-width: 0; box-shadow: var(--shadow-card);
}
.amb-shortcuts strong { margin-left: auto; line-height: 1.35; }
.amb-shortcuts .i { width: 1.4em; height: 1.4em; fill: none; stroke: currentColor; stroke-width: 1.7; flex: none; color: var(--s1); }
.amb-shortcuts span, .amb-shortcuts strong { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
`;

export function eventVisible(ctx) {
  if (!ctx.config?.calendar?.entities?.some(id => ctx.state(id).available)) return false;
  // As overviewScreens (pages/ambient.js): `status` in a stored list is no screen.
  const { event_preview } = ctx.settings, rotation = ctx.settings.rotation?.filter((id) => id !== "status");
  if (event_preview === "show") return true;
  return event_preview !== "hide" && (!rotation?.length || rotation.includes("calendar"));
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

export function shortcutHtml(ctx) {
  const targets = quickTargets(ctx);
  if (!targets.length) return "";
  const tiles = visibleStatusTiles(ctx);
  return targets.map(t => machineHtml(ctx,tiles.find(v => v.entity === t.entity))).join("");
}
