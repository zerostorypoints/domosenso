// Ambient owns the layout. Device readings, labels and actions come from Dashboard Status.
import { registerPage } from "../shell/pages.js";
import { esc } from "../widgets/base.js";
import { faceOf, entitiesOf, machineReading, quickTargets, tileName, tileIcon, visibleStatusTiles } from "./status.js";

export const STATUS_CSS = `
.amb-shortcuts, .as-machines, .as-groups { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0,1fr); gap: var(--gap); }
.amb-shortcuts:empty, .as-machines:empty, .as-groups:empty { display: none; }
.amb-shortcuts button, .as-machine, .as-group, .as-all {
  color: var(--text); background: var(--card); border: none; border-radius: var(--r-grid);
  padding: 0 1.1em; font: inherit; cursor: pointer; text-align: left;
  display: flex; gap: .65em; align-items: center; min-width: 0; box-shadow: var(--shadow-card);
}
.amb-shortcuts button, .as-all { min-height: 52px; }
.amb-shortcuts button { font-size: clamp(14px,1.55cqw,22px); }
.amb-shortcuts strong, .as-all span { margin-left: auto; }
.amb-shortcuts strong { line-height: 1.35; }
.amb-shortcuts .i, .as-machine .i, .as-group .i { width: 1.4em; height: 1.4em; fill: none; stroke: currentColor; stroke-width: 1.7; flex: none; }
.amb-shortcuts .i, .as-machine.on .i { color: var(--s1); }
.amb-shortcuts span, .amb-shortcuts strong, .as-machine span, .as-machine small, .as-row span {
  min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.as-status { height: 100%; display: flex; flex-direction: column; gap: var(--gap); container-type: size; }
.as-machines, .as-groups { flex: 1; min-height: 0; }
.as-machine, .as-group { flex-direction: column; align-items: stretch; justify-content: center; padding: 1.8cqh 2.4cqw; gap: 1.3cqh; }
.as-title, .as-row { display: flex; align-items: center; gap: .6em; font-size: clamp(16px,2.2cqw,30px); }
.as-machine strong { font-size: clamp(22px,min(4cqw,8cqh),58px); font-weight: 500; line-height: 1.3; overflow-wrap: anywhere; }
.as-machine small, .as-row span { color: var(--muted); font-size: clamp(14px,1.7cqw,24px); }
.as-machine progress { width: 100%; height: 7px; accent-color: var(--s1); }
.as-row b { margin-left: auto; white-space: nowrap; font-weight: 500; }
.as-all { font-size: var(--t-title); }
@container (orientation: portrait) {
  .as-groups { grid-auto-flow: row; grid-auto-rows: minmax(0,1fr); }
  .as-groups { flex: 2; }
}
`;

export function eventVisible(ctx) {
  if (!ctx.config?.calendar?.entities?.some(id => ctx.state(id).available)) return false;
  const { rotation, event_preview } = ctx.settings;
  if (event_preview === "show") return true;
  return event_preview !== "hide" && (!rotation?.length || rotation.includes("calendar"));
}

const machine = t => t.kind === "dish" || t.kind === "printer";
function reading(ctx,tile) {
  const state = ctx.hass.states[tile.entity]?.state;
  if (state === "unknown" || state === "unavailable") return {sv:ctx.t(`ng.status.${state}`)};
  if (tile.kind === "lights" && tile.items.some(t => !ctx.state(t.entity).available)) return {sv:"—"};
  return faceOf(ctx,tile,{dish:machineReading(ctx,tile)});
}
function machineHtml(ctx,tile,quick) {
  const f = reading(ctx,tile);
  const value = esc([f.sv,f.unit].filter(x => x != null).join(" "));
  const name = esc(tileName(ctx,tile));
  const target = ctx.state(tile.entity).available
    ? `data-kind="${tile.kind}" data-machine-target="${esc(tile.entity)}"` : 'data-go="status"';
  if (quick) return `<button data-quick ${target}>${tileIcon(tile)}<span>${name}</span><strong>${value}</strong>›</button>`;
  return `<button class="as-machine ${f.tone ?? ""}" ${target}>
    <span class="as-title">${tileIcon(tile)}<span>${name}</span></span>
    <strong>${value}</strong>${f.sl ? `<small>${esc(f.sl)}</small>` : ""}
    ${f.progress != null ? `<progress value="${f.progress}" max="100"></progress>` : ""}</button>`;
}

export function shortcutHtml(ctx) {
  const targets = quickTargets(ctx);
  if (!targets.length) return "";
  const tiles = visibleStatusTiles(ctx);
  return targets.map(t => machineHtml(ctx,tiles.find(v => v.entity === t.entity),true)).join("");
}

function groupHtml(ctx,tiles,limit) {
  const rows = tiles.slice(0,limit).map(tile => {
    const f = reading(ctx,tile);
    return `<span class="as-row">${tileIcon(tile)}<span>${esc(tileName(ctx,tile))}</span>
      <b>${esc(f.sv)} ${esc(f.unit ?? "")}</b></span>`;
  });
  return `<button class="as-group" data-go="status">${rows.join("")}</button>`;
}

export const AMBIENT_STATUS = {
  available: ctx => !!visibleStatusTiles(ctx).length,
  title: ctx => ctx.t("ng.rail.status"),
  mount(host,ctx) {
    const root = document.createElement("div");
    root.className = "as-status";
    host.append(root);
    let prior;
    function update(c) {
      ctx = c;
      const tiles = visibleStatusTiles(c);
      const machines = tiles.filter(machine).slice(0,2);
      const others = tiles.filter(t=>!machine(t));
      const groups = [others.filter(t=>t.kind==="power"), others.filter(t=>!["power","lights"].includes(t.kind)),
        others.filter(t=>t.kind==="lights")].filter(g=>g.length);
      const short = c.size?.h < 680, portrait = c.size?.orientation === "portrait";
      const summaries = short && machines.length && c.size?.h < 490 ? [] : groups;
      const html = `<div class="as-machines">${machines.map(t=>machineHtml(c,t,false)).join("")}</div>
        <div class="as-groups">${summaries.map(g=>groupHtml(c,g,short || portrait ? 2 : 3)).join("")}</div>
        <button class="as-all" data-go="status">${esc(c.t("ng.status.full"))}<span>›</span></button>`;
      if (prior !== html) root.innerHTML = prior = html;
    }
    update(ctx);
    return { update, get entities() { return entitiesOf(ctx); }, destroy() { root.remove(); } };
  },
};
registerPage("ambient-status", AMBIENT_STATUS);
