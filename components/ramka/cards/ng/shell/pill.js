// Attention: one pill, first on the right of the header, on every page. The items come from the
// attention sensor's `items` attribute ({key, icon, label_key, vars, page, sheet, since}), in the
// order they started. One item names itself and leads to its page or its sheet; more read
// "n alerts" and open the list.
import { esc } from "../widgets/base.js";
import { icon, mdiIcon } from "./icons.js";

export function attentionItems(ctx) {
  const s = ctx.config?.attention ? ctx.state(ctx.config.attention) : null;
  const items = Array.isArray(s?.attrs?.items) ? s.attrs.items.filter((i) => i && i.label_key) : [];
  const at = (i) => { const d = Date.parse(i.since); return Number.isFinite(d) ? d : Infinity; };
  return items.map((item, n) => ({ item, n })).sort((a, b) => at(a.item) - at(b.item) || a.n - b.n).map((x) => x.item);
}

export const labelOf = (ctx, item) => ctx.t(item.label_key, item.vars ?? {});

// Where a tap on the pill leads: {page} or {sheet}; nothing without items.
export function pillAction(items) {
  if (!items.length) return null;
  if (items.length > 1) return { sheet: "attn" };
  const [one] = items;
  if (one.page) return { page: one.page };
  return { sheet: one.sheet || "attn" };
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
export function pillHtml(ctx, items) {
  if (!items.length) return "";
  const label = pillLabel(ctx, items);
  const { text, count } = label;
  const compact = label.compact || ctx.ui === "ambient";
  const ic = items.length === 1 ? mdiIcon(items[0].icon) : icon("alert");
  return `<button class="attn" data-attn title="${esc(text)}" aria-label="${esc(text)}"${compact ? " data-compact" : ""}>${ic}<i class="dot"></i>`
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

// The pill is --h-ctl tall in both modes (in Ambient as tall as the Controls icon's hit area), body
// type, coral text on a quiet coral tint over the header, a coral dot before the text (not in Ambient,
// where it is the icon and the count only).
export const PILL_CSS = `
.attn { display: flex; align-items: center; gap: 8px; border: 0; border-radius: var(--r-ctl); height: var(--h-ctl); padding: 0 14px; cursor: pointer;
  font: inherit; font-size: var(--t-body); font-weight: 500; line-height: 1; white-space: nowrap; min-width: 0; max-width: 22em; flex: 0 1 auto;
  background: var(--attn-bg); color: var(--alert); }
.attn svg.i { width: 18px; height: 18px; }
.attn .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--alert); flex: none; }
.attn .lbl { overflow: hidden; white-space: nowrap; min-width: 0; }
.attn .n { display: none; font-variant-numeric: tabular-nums; }
.attn[data-compact] { flex: none; }
.attn[data-compact] .lbl { display: none; }
.attn[data-compact] .n { display: inline; }
.stage[data-ui="ambient"] .attn .dot { display: none; }
`;
