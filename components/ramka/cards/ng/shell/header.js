// The header: the page's title and its sentence of state on the left; on the right, in this order,
// the attention pill, the page's own switch (Dashboard) or the Controls entry (Ambient), the
// weather and the time. In Ambient the same header is larger: 88 px, a 34 px title (42 across the room), the clock token.
import { formatDate } from "../../lib/i18n.js";
import { esc, value } from "../widgets/base.js";
import { icon, weatherIcon } from "./icons.js";
import { hasPage } from "./pages.js";
import { pillHtml } from "./pill.js";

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
  const pressed = ctx.route.sub ?? items[0].sub;
  return `<div class="seg" role="group">${items.map((i) =>
    `<button data-sub="${esc(i.sub)}" aria-pressed="${i.sub === pressed}">${esc(i.label)}</button>`).join("")}</div>`;
}

// page: the registered page on screen (or null); items: the attention items; now: a Date.
export function headerHtml(ctx, { page, items, now }) {
  const ambient = ctx.ui === "ambient";
  const middle = ambient
    ? (hasPage("controls", ctx) ? `<button class="cbtn" data-tocontrols>${icon("controls")}<span>${esc(ctx.t("ng.ambient.controls"))}</span></button>` : "")
    : switchHtml(ctx, page);
  const title = page?.title?.(ctx) ?? "";
  const sentence = page?.sentence?.(ctx) ?? "";
  return `<div class="tl"><h1>${esc(title)}</h1><p>${esc(sentence)}</p></div>
    <div class="right">${pillHtml(ctx, items)}${middle}${weatherHtml(ctx)}<b class="time">${esc(timeText(ctx, now))}</b></div>`;
}

export const HEADER_CSS = `
.top { display: flex; align-items: center; gap: 16px; padding: 0 4px; min-width: 0; }
.tl { display: flex; align-items: baseline; gap: 16px; min-width: 0; flex: 1 1 auto; }
.top h1 { margin: 0; font-size: var(--t-h1); font-weight: 500; letter-spacing: -0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.top p { margin: 0; font-size: var(--t-lead); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
/* The right shrinks only by the pill's label (min-width: auto keeps the clock, the weather and Controls whole); the title gives way first. */
.right { margin-left: auto; display: flex; align-items: center; gap: 14px; flex: 0 1 auto; min-width: auto; }
.wx { display: flex; align-items: center; gap: 8px; font-size: var(--t-lead); color: var(--muted); white-space: nowrap; flex: none; }
.wx svg.i { width: 20px; height: 20px; }
.time { font-size: var(--t-clock); font-weight: 300; letter-spacing: -0.02em; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; flex: none; }
.seg { display: flex; background: var(--seg-track); border-radius: var(--r-ctl); padding: 4px; flex: none; }
.seg button { font: inherit; font-size: var(--t-ctl); color: var(--muted); background: none; border: 0; padding: 9px 16px; border-radius: 11px; cursor: pointer; white-space: nowrap; }
.seg button[aria-pressed="true"] { background: var(--seg-selected-bg); color: var(--seg-selected-fg); font-weight: 600; box-shadow: var(--shadow-ctl); }
.cbtn { display: flex; align-items: center; gap: 8px; border: 0; border-radius: 18px; background: var(--chip); color: var(--text); height: var(--h-amb-ctl); padding: 0 18px;
  font: inherit; font-size: var(--t-title); cursor: pointer; white-space: nowrap; flex: none; }
.cbtn svg.i { width: 22px; height: 22px; color: var(--tungsten); }
.stage[data-ui="ambient"] .tl { flex-direction: column; align-items: stretch; gap: 4px; }
.stage[data-ui="ambient"] .top h1 { font-size: var(--t-amb-title); }
.stage[data-ui="ambient"] .top p { font-size: var(--t-amb-lead); }
.stage[data-ui="ambient"] .wx { font-size: var(--t-amb-now); }
.stage[data-ui="ambient"] .wx svg.i { width: 28px; height: 28px; }
.stage[data-ui="ambient"] .time { font-weight: 200; letter-spacing: -0.04em; }
`;
