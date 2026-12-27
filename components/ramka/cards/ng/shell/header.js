// The header: the page's title and its sentence of state on the left; on the right, in this order,
// the attention pill and the notice centre's bell, the page's own switch (Dashboard) or the
// Controls entry (Ambient), the weather and the time. The header has no inset of its own: the
// page's (the mode's one inset token) puts the title and the clock on the content's outer edges. In Ambient the same header is larger
// (a 34 px title, 42 across the room, the clock token: 52, 64 across the room) and quieter, so it reads from a distance: the title alone (no sentence), the
// pill its icon and count on filled coral, Controls a bare sliders icon, wider gaps. The clock is Geist at
// --w-clock (500) with tabular figures in both modes.
import { formatDate } from "../../lib/i18n.js";
import { esc, value } from "../widgets/base.js";
import { icon, weatherIcon } from "./icons.js";
import { hasPage } from "./pages.js";
import { pillHtml } from "./pill.js";
import { hasCentre } from "../core/notices.js";

export const timeText = (ctx, now) => formatDate(ctx.hass, now, { hour: "2-digit", minute: "2-digit" });

function weatherHtml(ctx) {
  const w = ctx.config?.weather ? ctx.state(ctx.config.weather) : null;
  const t = w?.available ? Number(w.attrs.temperature) : NaN;
  if (!Number.isFinite(t)) return "";
  return `<div class="wx">${weatherIcon(w.value)}<span>${value(t, 0)}°</span></div>`;
}

function switchHtml(ctx, page) {
  const items = (typeof page?.switch === "function" ? page.switch(ctx) : null) ?? [];
  if (!items.length) return "";
  // An item may say itself whether it is on (`on`): the page then knows better than the route.
  const pressed = ctx.route.sub ?? items[0].sub;
  // Six views, or three with long names (the weather's), are as wide as a row beside the title has room for.
  const wide = items.length > 5 || items.reduce((n, i) => n + String(i.label).length, 0) > 28;
  return `<div class="seg"${wide ? " data-many" : ""} role="group">${items.map((i) =>
    `<button data-sub="${esc(i.sub)}" aria-pressed="${i.on ?? i.sub === pressed}">${esc(i.label)}</button>`).join("")}</div>`;
}

// Keep a stable entry and a return path on every dashboard page. Routine pills
// open the centre directly. Ambient stays glance-only.
function bellHtml(ctx) {
  if (ctx.ui === "ambient" || (ctx.route?.page !== "controls" && !hasCentre(ctx))) return "";
  const label = esc(ctx.t("ng.attention.centre"));
  return `<button class="bell" data-centre title="${label}" aria-label="${label}">${icon("bell")}</button>`;
}

// page: the registered page on screen (or null); items: the attention items; now: a Date.
export function headerHtml(ctx, { page, items, now }) {
  const ambient = ctx.ui === "ambient";
  const label = esc(ctx.t("ng.ambient.controls"));
  const middle = ambient
    ? (hasPage("controls", ctx) ? `<button class="cbtn" data-tocontrols title="${label}" aria-label="${label}">${icon("controls")}</button>` : "")
    : (ctx.route?.page === "controls" && hasPage("calendar", ctx)
      ? `<button class="bell" data-go="calendar" aria-label="${esc(ctx.t("ng.rail.calendar"))}">${icon("calendar")}</button>` : "") + switchHtml(ctx, page);
  const title = page?.title?.(ctx) ?? "";
  // Ambient is read from across the room: the title only. The Dashboard keeps its sentence.
  const sentence = ambient || (ctx.route?.page === "controls" && ctx.size?.orientation === "portrait") ? "" : `<p>${esc(page?.sentence?.(ctx) ?? "")}</p>`;
  return `<div class="tl"><h1>${esc(title)}</h1>${sentence}</div>
    <div class="right">${pillHtml(ctx, items)}${bellHtml(ctx)}${middle}${weatherHtml(ctx)}<b class="time">${esc(timeText(ctx, now))}</b></div>`;
}

export const HEADER_CSS = `
.top { display: flex; align-items: center; gap: 16px; padding: 0; min-width: 0; }
.tl { display: flex; align-items: baseline; gap: 16px; min-width: 0; flex: 1 1 auto; }
.top h1 { margin: 0; flex-shrink: 0; max-width: 100%; font-size: var(--t-h1); font-weight: 500; letter-spacing: -0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.top p { margin: 0; font-size: var(--t-lead); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
/* The right shrinks only by the pill's label (min-width: auto keeps the clock, the weather and Controls whole); the title gives way first. */
.right { margin-left: auto; display: flex; align-items: center; gap: 14px; flex: 0 1 auto; min-width: auto; }
.wx { display: flex; align-items: center; gap: 8px; font-size: var(--t-lead); color: var(--muted); white-space: nowrap; flex: none; }
.wx svg.i { width: 20px; height: 20px; }
.time { font-size: var(--t-clock); line-height: 1; font-weight: var(--w-clock); letter-spacing: -0.02em; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; flex: none; }
.seg { display: flex; background: var(--seg-track); border-radius: var(--r-ctl); padding: 4px; flex: none; }
.seg button { font: inherit; font-size: var(--t-ctl); color: var(--muted); background: none; border: 0; padding: 9px 16px; border-radius: 11px; cursor: pointer; white-space: nowrap; }
.seg button[aria-pressed="true"] { background: var(--seg-selected-bg); color: var(--seg-selected-fg); font-weight: 600; box-shadow: var(--shadow-ctl); }
/* Controls in Ambient: the sliders icon alone, muted, on no surface; the button keeps a touch-sized hit area. */
.cbtn { display: flex; align-items: center; justify-content: center; border: 0; border-radius: var(--r-ctl); background: none; color: var(--muted);
  width: var(--h-ctl); height: var(--h-ctl); padding: 0; cursor: pointer; flex: none; }
.cbtn svg.i { width: 26px; height: 26px; }
/* Many or long views (data-many) do not fit beside the title, the pill and the bell on every screen. By the page's own width, as Home
   Assistant's sidebar may stand beside it: the title, the weather and the clock, and under them the rest. */
@media (min-width: 561px) {
  .page:has(> .top .seg[data-many]) { container: many / inline-size; grid-template-rows: auto minmax(0, 1fr); }
  .top:has(.seg[data-many]) { min-height: 56px; }
  @container many (max-width: 980px) {
    .top:has(.seg[data-many]) { display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto auto; gap: 8px 0; }
    .top:has(.seg[data-many]) .tl { grid-area: 1 / 1 / 2 / 4; }
    .top:has(.seg[data-many]) .right { display: contents; }
    .top:has(.seg[data-many]) :is(.wx, .time) { grid-row: 1; margin-left: 14px; }
    .top:has(.seg[data-many]) .wx { grid-column: 4; }
    .top:has(.seg[data-many]) .time { grid-column: 5; }
    .top:has(.seg[data-many]) .right > :not(.wx, .time, .seg) { grid-row: 2; margin-right: 14px; }
    .seg[data-many] { grid-area: 2 / 3 / 3 / 6; justify-self: end; }
  }
  @container many (max-width: 760px) { .seg[data-many] button { padding-inline: 9px; } }
}
/* A phone: the title over the controls, and no control past the screen's edge. */
@media (max-width: 560px) {
  .stage[data-ui="dashboard"] .page { grid-template-rows: auto minmax(0, 1fr); }
  .stage[data-ui="dashboard"] .top { flex-wrap: wrap; gap: 8px; }
  .stage[data-ui="dashboard"] .top .tl { flex: 1 0 100%; }
  .stage[data-ui="dashboard"] :is(.top p, .right .wx, .right .time) { display: none; }
  .stage[data-ui="dashboard"] .right { flex-wrap: wrap; margin-left: 0; gap: 8px; }
  .stage[data-ui="dashboard"] .seg button { padding-inline: 12px; }
  .stage[data-ui="dashboard"] .seg { flex: 0 1 auto; flex-wrap: wrap; }
}
.stage[data-ui="ambient"] .top { gap: var(--gap-amb-head); }
.stage[data-ui="ambient"] .right { gap: var(--gap-amb-head); }
.stage[data-ui="ambient"] .top h1 { font-size: var(--t-amb-title); }
.stage[data-ui="ambient"] .wx { font-size: var(--t-amb-now); }
.stage[data-ui="ambient"] .wx svg.i { width: 28px; height: 28px; }
.stage[data-ui="ambient"] .time { letter-spacing: -0.04em; }
`;
