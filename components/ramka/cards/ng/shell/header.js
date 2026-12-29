// The header: the page's title and its sentence of state on the left; on the right, in this order,
// the attention pill and the notice centre's bell, the page's own switch (Dashboard) or the
// Controls entry (Ambient), the weather and the time. The header has no inset of its own: the
// page's (the mode's one inset token) puts the title and the clock on the content's outer edges. In Ambient the same header is larger
// (a 34 px title, 42 across the room, the clock token: 52, 64 across the room) and quieter, so it reads from a distance: the title alone (no sentence), the
// pill its icon and count on filled coral, Controls a bare sliders icon, wider gaps. The clock is Geist at
// --w-clock (500) with tabular figures in both modes.
import { formatDate } from "../../lib/i18n.js";
import { esc, value } from "../widgets/base.js";
import { SUN_CSS } from "../widgets/sun-sign.js";
import { wattsHtml } from "../widgets/room-power.js";
import { icon, weatherIcon } from "./icons.js";
import { hasPage } from "./pages.js";
import { pillHtml } from "./pill.js";
import { hasCentre, routine } from "../core/notices.js";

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

// A phone has room for one: the bell with the count of what the pill would say, coral where the pill is. It opens the centre,
// where everything stands; a home without the centre keeps its pill, as its icon and count.
function oneBell(ctx, items) {
  if (!hasCentre(ctx)) return pillHtml(ctx, items, true) + bellHtml(ctx);
  if (!items.length) return bellHtml(ctx) || `<button class="bell" data-centre aria-label="${esc(ctx.t("ng.attention.centre"))}">${icon("bell")}</button>`;
  const label = esc(`${ctx.t("ng.attention.centre")}, ${items.length}`), alert = items.some((i) => !routine(i));
  return `<button class="bell" data-centre data-count${alert ? " data-alert" : ""} title="${label}" aria-label="${label}">${icon("bell")}<span>${items.length}</span></button>`;
}

// A page's one number, between its title and its sentence (SPEC-117): what the room on show draws. A button where it leads somewhere.
// The figure in a header's markup, and the header without what it says: a number changes far more often than the rest.
const FIGURE = /<(button|span)[^>]*? class="fig"[^>]*>(?:<span class="ct">[\s\S]*?<\/span>|(?!<\/?span)[\s\S])*?<\/\1>/;
export const figureIn = (html) => html.match(FIGURE)?.[0] ?? null;
export const aroundFigure = (html) => html.replace(FIGURE, "<figure>");

function figureHtml(figure) {
  if (!figure) return "";
  const { text, cost, sun = "", label, go } = figure, says = wattsHtml(text) + (cost ?? []).map((c, i) => `<span class="ct">${i ? `<i>${esc(c)}</i>` : wattsHtml(c) + sun}</span>`).join("");
  return go ? `<button type="button" class="fig" data-go="${esc(go.page)}" data-sub="${esc(go.sub)}" aria-label="${esc(label)}">${says}</button>` : `<span class="fig" role="img" aria-label="${esc(label)}">${says}</span>`;
}

// Ambient's pause (pages/ambient.js paused): a bare icon while the screens turn, on a quiet chip and with its word while they stand still:
// it says why nothing changes, and is no alert.
function pauseHtml(ctx, page) {
  const paused = page?.paused?.(ctx) ?? null;
  if (paused === null) return "";
  const word = ctx.t("ng.ambient.pause_on"), label = esc(paused ? `${word}: ${ctx.t("ng.ambient.resume")}` : ctx.t("ng.ambient.pause"));
  return `<button type="button" class="cbtn" data-rotation-pause="${paused ? "on" : ""}" title="${label}" aria-label="${label}">${icon(paused ? "play" : "pause")}${paused ? `<span>${esc(word)}</span>` : ""}</button>`;
}

// page: the registered page on screen (or null); items: the attention items; now: a Date.
export function headerHtml(ctx, { page, items, now }) {
  const ambient = ctx.ui === "ambient";
  const label = esc(ctx.t("ng.ambient.controls"));
  const middle = ambient
    ? pauseHtml(ctx, page) + (hasPage("controls", ctx) ? `<button class="cbtn" data-tocontrols title="${label}" aria-label="${label}">${icon("controls")}</button>` : "")
    : switchHtml(ctx, page);
  const calendar = !ambient && ctx.route?.page === "controls" && hasPage("calendar", ctx)
    ? `<button class="bell" data-go="calendar" aria-label="${esc(ctx.t("ng.rail.calendar"))}">${icon("calendar")}</button>` : "";
  const title = page?.title?.(ctx) ?? "";
  // Ambient is read from across the room: the title only. The Dashboard keeps its sentence.
  const sentence = ambient || (ctx.route?.page === "controls" && ctx.size?.orientation === "portrait") ? "" : `<p>${esc(page?.sentence?.(ctx) ?? "")}</p>`;
  // A phone on its side has the rooms where the title is (widgets/appliance-rooms.js): the figure stands beside the bell.
  const phone = ctx.form === "phone" && !ambient, figure = ambient ? "" : figureHtml(page?.figure?.(ctx)), beside = phone && ctx.size?.orientation === "landscape";
  return `<div class="tl"><h1>${esc(title)}</h1>${beside ? "" : figure}${sentence}</div>
    <div class="right">${phone ? `<div class="acts">${beside ? figure : ""}${oneBell(ctx, items)}${calendar}</div>` : pillHtml(ctx, items) + bellHtml(ctx) + calendar}${middle}${weatherHtml(ctx)}<b class="time">${esc(timeText(ctx, now))}</b></div>`;
}

export const HEADER_CSS = `
.top { display: flex; align-items: center; gap: 16px; padding: 0; min-width: 0; }
.tl { display: flex; align-items: baseline; gap: 16px; min-width: 0; flex: 1 1 auto; }
.top h1 { margin: 0; flex-shrink: 0; max-width: 100%; font-size: var(--t-h1); font-weight: 500; letter-spacing: -0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.top p { margin: 0; font-size: var(--t-lead); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
/* The figure is never cut: the title gives way to it, and the sentence to both. */
.tl:has(> .fig) { display: grid; grid-template-columns: minmax(0, auto) auto minmax(0, 1fr); }
.fig { margin: 0; padding: 0; border: 0; background: none; color: var(--text); font: inherit; font-size: var(--t-h1); line-height: 1.2; font-weight: 300; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; white-space: nowrap; text-align: left; }
.fig i { font-style: normal; font-size: max(.58em, var(--t-sub)); letter-spacing: 0; color: var(--muted); }
.fig .ct { margin-left: .5em; }${SUN_CSS}.fig .sun { width: .72em; height: .72em; margin-left: .3em; vertical-align: -.04em; }
/* As high as a finger, in the same line; what it has beside its words does not move them. */
button.fig { min-width: var(--h-ctl); min-height: var(--h-ctl); margin: 0 -8px; padding: 0 8px; border-radius: var(--r-ctl); cursor: pointer; -webkit-tap-highlight-color: transparent; }
button.fig:focus-visible { outline: 2px solid var(--tungsten); outline-offset: -2px; }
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
.cbtn[data-rotation-pause="on"] { width: auto; gap: 6px; padding: 0 16px 0 10px; background: color-mix(in srgb, var(--text) 11%, transparent); color: var(--text); font: inherit; font-size: var(--t-body); font-weight: 500; white-space: nowrap; text-shadow: none; }
.stage .top .cbtn[data-rotation-pause="on"] svg { filter: none; }
.stage[data-bleed] .cbtn[data-rotation-pause="on"] { background: var(--scrim); }
/* Dark ink on a bright photo needs no scrim under it. */
.stage[data-bleed]:has(.aph[data-header-ink="dark"]) .cbtn[data-rotation-pause="on"] { background: color-mix(in srgb, var(--text) 11%, transparent); }
/* Upright the title needs the width: the filled icon alone. */
.stage:is([data-upright], [data-form="phone"]) .cbtn[data-rotation-pause] { padding: 0; width: var(--h-ctl); }
.stage:is([data-upright], [data-form="phone"]) .cbtn[data-rotation-pause] span { display: none; }
/* An upright phone has no room for both; the weather is on the screens. */
.stage[data-form="phone"][data-upright] .right:has(> [data-rotation-pause]) .wx { display: none; }
/* Many or long views (data-many) do not fit beside the title, the pill and the bell on every screen. By the page's own width, as Home
   Assistant's sidebar may stand beside it: the title, the weather and the clock, and under them the rest. */
.stage:not([data-form="phone"]) .page:has(> .top .seg[data-many]) { container: many / inline-size; grid-template-rows: auto minmax(0, 1fr); }
.stage:not([data-form="phone"]) .top:has(.seg[data-many]) { min-height: 56px; }
@container many (max-width: 980px) {
  .stage:not([data-form="phone"]) .top:has(.seg[data-many]) { display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto auto; gap: 8px 0; }
  .stage:not([data-form="phone"]) .top:has(.seg[data-many]) .tl { grid-area: 1 / 1 / 2 / 4; }
  .stage:not([data-form="phone"]) .top:has(.seg[data-many]) .right { display: contents; }
  .stage:not([data-form="phone"]) .top:has(.seg[data-many]) :is(.wx, .time) { grid-row: 1; margin-left: 14px; }
  .stage:not([data-form="phone"]) .top:has(.seg[data-many]) .wx { grid-column: 4; }
  .stage:not([data-form="phone"]) .top:has(.seg[data-many]) .time { grid-column: 5; }
  .stage:not([data-form="phone"]) .top:has(.seg[data-many]) .right > :not(.wx, .time, .seg) { grid-row: 2; margin-right: 14px; }
  .stage:not([data-form="phone"]) .seg[data-many] { grid-area: 2 / 3 / 3 / 6; justify-self: end; }
}
@container many (max-width: 760px) { .stage:not([data-form="phone"]) .seg[data-many] button { padding-inline: 9px; } }
/* With eight views the pill keeps its icon and count there, as in Ambient. */
@container many (max-width: 840px) {
  .stage:not([data-form="phone"]) .top:has(.seg[data-many] > :nth-child(8)) .attn .lbl { display: none; }
  .stage:not([data-form="phone"]) .top:has(.seg[data-many] > :nth-child(8)) .attn .n { display: inline; }
}

/* A phone (SPEC-108): the title and one bell, the sentence, the views in one row (shell/strip.js); it has a clock of its own. On its side all in one row. */
.stage[data-form="phone"][data-ui="dashboard"] .page { grid-template-rows: auto minmax(0, 1fr); }
.stage[data-form="phone"][data-ui="dashboard"] :is(.wx, .time) { display: none; }
.stage[data-form="phone"][data-ui="dashboard"] .top { gap: 8px 12px; min-height: var(--h-ctl); }
.stage[data-form="phone"][data-ui="dashboard"] .top .tl { min-width: 0; flex: 1 1 0; }
.stage[data-form="phone"][data-ui="dashboard"] .right { margin-left: 0; gap: 12px; min-width: 0; }
.stage[data-form="phone"][data-ui="dashboard"] .seg button { min-height: var(--h-ctl); padding: 0 14px; flex: 1 0 auto; }
.stage[data-form="phone"][data-ui="dashboard"] .seg { flex: 0 1 auto; padding: 0; min-width: 0; }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] .top { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] :is(.tl, .right) { display: contents; }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] h1 { grid-area: 1 / 1; }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] .acts { grid-area: 1 / 2; }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] .top p { grid-column: 1 / -1; margin-top: -6px; font-size: var(--t-body); }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] .top p:empty { display: none; }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] .seg { grid-column: 1 / -1; }
/* With a figure the title's block is both rows, and leaves the first one's end to the bell. */
.stage[data-form="phone"][data-ui="dashboard"][data-upright] .tl:has(> .fig) { grid-area: 1 / 1 / 3 / -1; display: grid; grid-template: "h h" var(--h-ctl) "f p" auto / auto minmax(0, 1fr); align-items: baseline; gap: 0 12px; }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] .tl:has(> .fig) h1 { grid-area: h; align-self: center; margin-right: calc(var(--acts, 64px) + 12px); }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] .tl:has(> .fig) p { grid-area: p; margin: 0; }
.stage[data-form="phone"][data-ui="dashboard"][data-upright] .top:has(.fig) .acts { grid-area: 1 / 2; z-index: 1; }
.stage[data-form="phone"] .fig { font-size: var(--t-title); }
.stage[data-form="phone"][data-ui="dashboard"]:not([data-upright]) .top p { display: none; }
.stage[data-form="phone"][data-ui="dashboard"]:not([data-upright]) .top .tl { flex: 0 1 auto; }
.stage[data-form="phone"][data-ui="dashboard"]:not([data-upright]) .right { flex: 1 1 0; justify-content: flex-end; }
.stage[data-form="phone"][data-ui="dashboard"]:not([data-upright]) .acts { order: 2; }
.stage[data-form="phone"][data-ui="dashboard"] .acts { display: flex; align-items: center; gap: 8px; flex: none; }
.stage[data-form="phone"] .acts .timer-pill { min-height: var(--h-ctl); padding: 0 12px; gap: 6px; font-size: var(--t-body); border-radius: var(--r-ctl); }
.bell[data-count] { width: auto; min-width: var(--h-ctl); padding: 0 12px; gap: 6px; font: inherit; font-size: var(--t-body); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--text); }
.bell[data-alert] { background: var(--alert); color: var(--on-alert); }
.stage[data-ui="ambient"] .top { gap: var(--gap-amb-head); }
.stage[data-ui="ambient"] .right { gap: var(--gap-amb-head); }
.stage[data-ui="ambient"] .top h1 { font-size: var(--t-amb-title); }
.stage[data-ui="ambient"] .wx { font-size: var(--t-amb-now); }
.stage[data-ui="ambient"] .wx svg.i { width: 28px; height: 28px; }
.stage[data-ui="ambient"] .time { letter-spacing: -0.04em; }
`;
