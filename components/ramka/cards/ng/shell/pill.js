// Attention: one pill, first on the right of the header, on every page. The items come from the
// attention sensor's `items` attribute ({key, icon, label_key, vars, page, sheet, since}), in the
// order they started. One item names itself and leads to its page or its sheet; more read
// "n need attention" and open the list.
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

export function pillHtml(ctx, items) {
  if (!items.length) return "";
  const one = items.length === 1;
  const text = one ? labelOf(ctx, items[0]) : ctx.t("ng.attention.many", { count: items.length });
  return `<button class="attn" data-attn title="${esc(text)}">${one ? mdiIcon(items[0].icon) : icon("alert")}<span>${esc(text)}</span></button>`;
}

// A pill never pushes the clock off: its label ellipsizes within a maximum width.
export const PILL_CSS = `
.attn { display: flex; align-items: center; gap: 8px; border: 0; border-radius: var(--r-ctl); padding: 10px 14px; cursor: pointer;
  font: inherit; font-size: var(--t-ctl); font-weight: 500; white-space: nowrap; min-width: 0; max-width: 22em;
  background: color-mix(in oklab, var(--alert) 16%, transparent); color: var(--alert); }
.attn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.stage[data-ui="ambient"] .attn { font-size: var(--t-amb-pill); padding: 14px 20px; border-radius: 18px; max-width: 18em; }
.stage[data-ui="ambient"] .attn svg.i { width: 24px; height: 24px; }
`;
