// The rail: one small icon per page, the page on screen in a chip with the accent, a dot where
// something needs attention. Only registered pages appear; Ambient and Settings sit at the end.
import { esc } from "../widgets/base.js";
import { icon } from "./icons.js";
import { hasPage } from "./pages.js";

const GROUPS = [["home", "controls"], ["climate", "air", "energy", "energy_details", "music", "photos", "plants", "status", "calendar"]];

export function railHtml(ctx, { current, dots, routineDots = new Set() }) {
  const item = (id) => {
    const label = ctx.t(`ng.rail.${id}`);
    return `<button data-page="${id}" aria-label="${esc(label)}"${id === current ? ' aria-current="page"' : ""}${dots.has(id) ? (routineDots.has(id) ? ' class="dot routine"' : ' class="dot"') : ""}>${icon(id)}<span>${esc(label)}</span></button>`;
  };
  const groups = GROUPS.map((g) => g.filter((id) => hasPage(id, ctx)).map(item).join("")).filter(Boolean);
  const end = [];
  if (hasPage("ambient", ctx)) {
    const label = ctx.t("ng.rail.ambient");
    end.push(`<button data-ambient aria-label="${esc(label)}">${icon("ambient")}<span>${esc(label)}</span></button>`);
  }
  if (hasPage("settings", ctx)) end.push(item("settings"));
  const tail = end.length ? `<div class="end">${end.join("")}</div>` : "";
  return `<nav class="rail" aria-label="${esc(ctx.t("ng.shell.pages"))}">${groups.join('<span class="sep"></span>')}${tail}</nav>`;
}

export const RAIL_CSS = `
.rail { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 14px 0; min-height: 0; overflow: hidden; }
.rail button { width: 70px; padding: 8px 0 7px; border-radius: var(--r-ctl); display: flex; flex-direction: column; align-items: center; gap: 3px;
  color: var(--muted); font: inherit; font-size: var(--t-rail); letter-spacing: .01em; background: none; border: 0; cursor: pointer; position: relative; flex: none; }
.rail svg.i { width: 20px; height: 20px; }
.rail [aria-current] { background: var(--current); color: var(--text); box-shadow: var(--shadow-current); }
.rail [aria-current] svg.i { color: var(--tungsten); }
.rail .dot::after { content: ""; position: absolute; top: 6px; right: 18px; width: 7px; height: 7px; border-radius: 50%; background: var(--alert); box-shadow: 0 0 0 2px var(--bg); }
.rail .dot.routine::after { box-sizing: border-box; border: 1.5px solid var(--muted); background: transparent; }
.rail .sep { width: 30px; height: 1px; background: var(--line); margin: 4px 0; flex: none; }
.rail .end { margin-top: auto; display: flex; flex-direction: column; align-items: center; gap: 2px; }
`;
