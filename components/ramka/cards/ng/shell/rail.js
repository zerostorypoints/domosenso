// The rail: one small icon per page, the page on screen in a chip with the accent, a dot where
// something needs attention. Only registered pages appear; Ambient and Settings sit at the end.
import { esc } from "../widgets/base.js";
import { icon } from "./icons.js";
import { hasPage, pageOf } from "./pages.js";

const GROUPS = [["home", "controls"], ["climate", "air", "weather", "energy", "energy_details", "appliances", "music", "photos", "plants", "status", "calendar"]];

// A page may have several entries (`rail`, one per sub), at most RAIL_MOST. They fold into one where the rail is too
// short for all of them at the touch size; the page's own switch then leads to its subs (railFolds).
export const RAIL_MOST = 4;
const ENTRY = 55, TIGHT = 46, SEP = 11, PAD = 28;     // px: an entry with its gap, the same at the touch size, a line, the rail's padding
const entriesOf = (ctx, id) => (pageOf(id)?.rail?.(ctx) ?? []).slice(0, RAIL_MOST);
const heightOf = (n, each) => PAD + n * each + (GROUPS.length - 1) * SEP;
function count(ctx, folded) {
  const own = GROUPS.flat().filter((id) => hasPage(id, ctx)).reduce((n, id) => n + (folded ? 1 : Math.max(1, entriesOf(ctx, id).length)), 0);
  return own + ["ambient", "settings"].filter((id) => hasPage(id, ctx)).length;
}
const room = (ctx) => ctx.size?.h ?? Infinity;
// Without such a page the rail is as it always was, however short the screen.
const most = (ctx) => Math.max(0, ...GROUPS.flat().map((id) => (hasPage(id, ctx) ? entriesOf(ctx, id).length : 0)));
export const railFolds = (ctx) => most(ctx) > 1 && heightOf(count(ctx, false), TIGHT) > room(ctx);

export function railHtml(ctx, { current, dots, routineDots = new Set() }) {
  const folds = railFolds(ctx);
  const button = (id, { sub, label, icon: name, dot, current: on }) =>
    `<button data-page="${id}"${sub == null ? "" : ` data-sub="${esc(sub)}"`} aria-label="${esc(label)}"${on ? ' aria-current="page"' : ""}${dot ? (dot === "routine" ? ' class="dot routine"' : ' class="dot"') : ""}>${icon(name)}<span>${esc(label)}</span></button>`;
  const item = (id) => {
    const entries = entriesOf(ctx, id), here = id === current;
    if (entries.length && !folds) return entries.map((e) => button(id, { ...e, current: here && e.current })).join("");
    const dot = dots.has(id) ? (routineDots.has(id) ? "routine" : "alert") : ["alert", "routine"].find((d) => entries.some((e) => e.dot === d));
    return button(id, { label: ctx.t(`ng.rail.${id}`), icon: id, dot, current: here });
  };
  const groups = GROUPS.map((g) => g.filter((id) => hasPage(id, ctx)).map(item).join("")).filter(Boolean);
  const end = [];
  if (hasPage("ambient", ctx)) {
    const label = ctx.t("ng.rail.ambient");
    end.push(`<button data-ambient aria-label="${esc(label)}">${icon("ambient")}<span>${esc(label)}</span></button>`);
  }
  if (hasPage("settings", ctx)) end.push(item("settings"));
  const tail = end.length ? `<div class="end">${end.join("")}</div>` : "";
  return `<nav class="rail"${most(ctx) > 0 && heightOf(count(ctx, folds), ENTRY) > room(ctx) ? " data-tight" : ""} aria-label="${esc(ctx.t("ng.shell.pages"))}">${groups.join('<span class="sep"></span>')}${tail}</nav>`;
}

export const RAIL_CSS = `
.rail { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 14px 0; min-height: 0; overflow: hidden; }
.rail button { width: 70px; padding: 8px 0 7px; border-radius: var(--r-ctl); display: flex; flex-direction: column; align-items: center; gap: 3px;
  color: var(--muted); font: inherit; font-size: var(--t-rail); letter-spacing: .01em; background: none; border: 0; cursor: pointer; position: relative; flex: none; }
.rail [data-sub] span { max-width: 80px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rail[data-tight] button { min-height: var(--h-ctl); padding: 3px 0 2px; gap: 2px; }
.rail[data-tight] .dot::after { top: 3px; }
.rail svg.i { width: 20px; height: 20px; }
.rail [data-sub] { width: max-content; min-width: 70px; max-width: 80px; }
.rail [data-sub].dot::after { right: calc(50% - 17px); }
.rail [aria-current] { background: var(--current); color: var(--text); box-shadow: var(--shadow-current); }
.rail [aria-current] svg.i { color: var(--tungsten); }
.rail .dot::after { content: ""; position: absolute; top: 6px; right: 18px; width: 7px; height: 7px; border-radius: 50%; background: var(--alert); box-shadow: 0 0 0 2px var(--bg); }
.rail .dot.routine::after { box-sizing: border-box; border: 1.5px solid var(--muted); background: transparent; }
.rail .sep { width: 30px; height: 1px; background: var(--line); margin: 4px 0; flex: none; }
.rail .end { margin-top: auto; display: flex; flex-direction: column; align-items: center; gap: 2px; }
`;
