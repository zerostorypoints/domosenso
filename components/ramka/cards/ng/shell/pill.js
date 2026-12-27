// Attention: one pill, first on the right of the header, on every page. In hub mode (SPEC-078) the
// items are the hub's active notices (core/notices.js hubItems: not hidden, at least glance), in the
// hub's order, each with its own `label`, then the legacy items of a family whose owner has no
// producer in this home. Otherwise they come from the attention sensor's `items` attribute ({key,
// icon, label_key, vars, page, sheet, since}), in the order they started. A routine reminder opens the list. An urgent item names itself and
// leads to its page or its sheet; more read "n alerts" and open the list.
import { esc } from "../widgets/base.js";
import { icon, mdiIcon } from "./icons.js";
import { hubMode, hubItems, routine, attentionSensorItems } from "../core/notices.js";

export function attentionEntities(config) {
  const tiles = (config.air?.rooms ?? []).flatMap(g => g.tiles ?? []);
  return [config.attention, config.notices, config.notice_send, ...(config.rooms ?? []).map(r => r.co2),
    ...tiles.flatMap(t => [t.entity, t.show])].filter(Boolean);
}

export function attentionItems(ctx) {
  return hubMode(ctx) ? hubItems(ctx) : attentionSensorItems(ctx);
}

// A hub item carries its text (`label`); a legacy item a translation key.
export const labelOf = (ctx, item) => (typeof item.label === "string" ? item.label : ctx.t(item.label_key, item.vars ?? {}));

// Where a tap on the pill leads: {page}, {sheet} or both (the page, with its sheet open over it);
// nothing without items. `can.page(id)` and `can.sheet(id)` say whether the page is available and
// the sheet registered (both yes when not given). A non-routine item goes to its page when available, and
// opens its sheet when registered; with neither, and with several items, the list opens.
export function pillAction(items, can = {}) {
  if (!items.length) return null;
  if (items.length > 1) return { sheet: "attn" };
  const [one] = items;
  if (routine(one)) return { sheet: "attn" };
  const page = one.page && (can.page?.(one.page) ?? true) ? one.page : null;
  const sheet = one.sheet && (can.sheet?.(one.sheet) ?? true) ? one.sheet : null;
  if (page) return sheet ? { page, sheet } : { page };
  return { sheet: sheet || "attn" };
}

// A label longer than this is no short name: the pill shows its icon and the count instead.
export const PILL_MAX_CHARS = 24;

// What the pill says: one item its own short label, more "{count} alerts"; `compact` (icon and
// count only) when that label is too long, so a label is never cut mid-word. The app also turns a
// pill compact when its label overflows on screen (markCompact).
export function pillLabel(ctx, items) {
  const count = items.length;
  const text = count === 1 ? labelOf(ctx, items[0]) : ctx.t("ng.attention.alerts", { count });
  return { text, count, compact: text.length > PILL_MAX_CHARS };
}

// In Ambient the pill is always compact (its icon and the count): words do not read from across the
// room. The full label is the Dashboard's (and the button's title and accessible name everywhere).
export function pillHtml(ctx, items, short = false) {
  if (!items.length) return "";
  const label = pillLabel(ctx, items);
  const { text, count } = label;
  const quiet = items.every(routine);
  const compact = short || quiet || label.compact || ctx.ui === "ambient";
  const ic = items.length === 1 ? mdiIcon(items[0].icon) : icon(quiet ? (items.every(i => i.page === "plants") ? "plants" : "bell") : "alert");
  return `<button class="attn" data-attn${quiet ? " data-routine" : ""} title="${esc(text)}" aria-label="${esc(text)}"${compact ? " data-compact" : ""}>${ic}`
    + `<span class="lbl">${esc(text)}</span><span class="n">${count}</span></button>`;
}

// On screen: a label that does not fit whole, or a page title cut short beside it, turns the pill
// compact (icon and count): the title comes before the pill's words.
export function markCompact(root) {
  const pill = root?.querySelector?.(".attn");
  const lbl = pill?.querySelector(".lbl");
  if (!lbl || pill.hasAttribute("data-compact")) return;
  const cut = (el) => !!el && el.scrollWidth > el.clientWidth + 1;
  if (cut(lbl) || cut(root.querySelector("h1"))) pill.setAttribute("data-compact", "");
}

// The pill is filled coral with --on-alert type (near black at night, white by day), so it reads at a glance and from across
// the room. In the Dashboard it is --h-ctl tall with its icon and label (body type, semibold). In
// Ambient it is its icon and the count only, bold at --t-amb-alert, and --h-amb-alert tall: within
// the clock's capitals, never taller. No pill without alerts.
export const PILL_CSS = `
.attn { display: flex; align-items: center; gap: 8px; border: 0; border-radius: var(--r-ctl); height: var(--h-ctl); padding: 0 14px; cursor: pointer;
  font: inherit; font-size: var(--t-body); font-weight: 600; line-height: 1; white-space: nowrap; min-width: 0; max-width: 22em; flex: 0 1 auto;
  background: var(--alert); color: var(--on-alert); }
.attn[data-routine] { color: var(--muted); background: transparent; min-height: 44px;
  border: 1.5px solid color-mix(in srgb, var(--muted) 72%, transparent); }
.stage[data-bleed] .attn[data-routine] { background: var(--scrim); color: var(--on-photo); border-color: currentColor; }
.attn svg.i { width: 18px; height: 18px; }
.attn .lbl { overflow: hidden; white-space: nowrap; min-width: 0; line-height: 1.25; }
.attn .n { display: none; font-variant-numeric: tabular-nums; }
.attn[data-compact] { flex: none; }
.attn[data-compact] .lbl { display: none; }
.attn[data-compact] .n { display: inline; }
.stage[data-ui="ambient"] .attn { height: var(--h-amb-alert); padding: 0 12px; gap: 6px; font-size: var(--t-amb-alert); font-weight: 700; }
.stage[data-ui="ambient"] .attn svg.i { width: 1em; height: 1em; stroke-width: 2.2; }
`;
