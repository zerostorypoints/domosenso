// Sheets: one card over the page, on a blurred backdrop, closed by its X or a tap beside it. The
// attention list ("attn", the notice centre in hub mode) is built in; other sheets (weather warnings,
// widgets/warnings-sheet.js; a device's detail) register:
//
//   registerSheet(id, { title(ctx), sub?(ctx), mount(host, ctx) -> {update(ctx), destroy(), entities} })
//
// The app mounts a registered sheet like a widget, so it updates only when its entities change.
import { esc } from "../widgets/base.js";
import { icon, mdiIcon } from "./icons.js";
import { attentionEntities, attentionItems, labelOf } from "./pill.js";
import { centreOf, openButton, CENTRE_CSS } from "./centre.js";
import { hasCentre } from "../core/notices.js";
import { hasPage } from "./pages.js";

const SHEETS = new Map();
export function registerSheet(id, sheet) { SHEETS.set(id, sheet); }
export const sheetOf = (id) => (id === "attn" ? ATTN : SHEETS.get(id) ?? null);
export const clearSheets = () => SHEETS.clear();

// The attention list: in hub mode the notice centre (shell/centre.js); otherwise each attention
// item with what leads to it, a page ("Show Air") or its sheet ("Details"), and no responses.
const ATTN = {
  title: (ctx) => ctx.t(hasCentre(ctx) ? "ng.attention.centre" : "ng.attention.list_title"),
  sub: (ctx) => (hasCentre(ctx) ? "" : ctx.t("ng.attention.list_sub")),
  mount(host, ctx) {
    const hasSheet = (id) => SHEETS.has(id);
    const can = { hasSheet, hasPage: (id) => hasPage(id, ctx) };
    const centre = centreOf(host, { ...can, getCtx: () => ctx });
    // The title and the sentence follow the mode, also when it flips while the sheet is open.
    const head = () => {
      const sh = host.closest?.(".card")?.querySelector(".sh");
      if (!sh) return;
      sh.querySelector("b").textContent = ATTN.title(ctx);
      sh.querySelector("span").textContent = ATTN.sub(ctx);
    };
    const draw = (c) => {
      ctx = c;
      head();
      if (hasCentre(ctx)) { centre.update(ctx); return; }
      host.innerHTML = attentionItems(ctx).map((item) =>
        `<div class="wl"><div class="chip">${mdiIcon(item.icon)}</div><b>${esc(labelOf(ctx, item))}</b>${openButton(ctx, item, can)}</div>`).join("");
    };
    // The scroll cue: the card is marked `more` while it can scroll further down (CENTRE_CSS).
    const card = host.closest?.(".card");
    const cue = () => { if (card) card.classList.toggle("more", card.scrollTop + card.clientHeight < card.scrollHeight - 1); };
    card?.addEventListener("scroll", cue, { passive: true });
    const resize = typeof ResizeObserver === "function" && card ? new ResizeObserver(cue) : null;
    resize?.observe(card);
    resize?.observe(host);
    const drawn = (c) => { draw(c); cue(); };
    drawn(ctx);
    return { update: drawn, destroy() { card?.removeEventListener("scroll", cue); resize?.disconnect(); centre.destroy(); host.replaceChildren(); },
      entities: attentionEntities(ctx.config) };
  },
};

export function sheetHtml(ctx, sheet) {
  const sub = sheet.sub?.(ctx) ?? "";
  return `<div class="card" role="dialog" aria-modal="true"><div class="sh"><b>${esc(sheet.title?.(ctx) ?? "")}</b><span>${esc(sub)}</span>
    <button class="x" aria-label="${esc(ctx.t("ng.shell.close"))}">${icon("x")}</button></div><div class="sb"></div></div>`;
}

export const SHEET_CSS = `
.sheet { position: absolute; inset: 0; z-index: 20; display: none; place-items: center; background: var(--backdrop);
  backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.sheet.on { display: grid; }
.sheet .card { width: min(820px, calc(100% - 48px)); max-height: calc(100% - 48px); overflow: auto; display: flex; flex-direction: column;
  padding: 24px 26px; border-radius: var(--r-card); background: var(--surface); box-shadow: var(--shadow-pop); }
.sh { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
.sh b { font-size: var(--t-sheet); font-weight: 600; white-space: nowrap; }
.sh span { font-size: var(--t-sub); color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.sh .x { margin-left: auto; align-self: center; width: 44px; height: 44px; border-radius: var(--r-ctl); border: 0; background: var(--chip); color: var(--text);
  display: grid; place-items: center; cursor: pointer; flex: none; }
.sb { margin-top: 14px; min-height: 0; }
.wl { display: flex; align-items: center; gap: 16px; padding: 14px 0; border-top: 1px solid var(--line); }
.wl:first-child { border-top: 0; }
.wl b { flex: 1; font-size: var(--t-title); font-weight: 500; min-width: 0; }
.wl .chip { width: 44px; height: 44px; border-radius: var(--r-ctl); display: grid; place-items: center; flex: none;
  background: color-mix(in oklab, var(--alert) 16%, transparent); color: var(--alert); }
.btn { font: inherit; font-size: var(--t-ctl); border: 0; border-radius: var(--r-ctl); background: var(--chip); color: var(--text); padding: 12px 18px; cursor: pointer; white-space: nowrap; }
.sheet .card:focus { outline: none; }
/* A phone: the screen's width, from the bottom; the title and × stay while the rest scrolls. */
.stage[data-form="phone"] .sheet { place-items: end center; }
.stage[data-form="phone"] .sheet .card { width: 100%; max-height: calc(100% - 12px); padding: 0 16px 16px; border-radius: var(--r-card) var(--r-card) 0 0; }
.stage[data-form="phone"] .sh { position: sticky; top: 0; z-index: 2; flex: none; flex-wrap: wrap; gap: 0 12px; padding: 12px 56px 8px 0; background: var(--surface); }
.stage[data-form="phone"] .sh b { min-width: 0; min-height: 44px; display: flex; align-items: center; white-space: normal; overflow-wrap: anywhere; }
.stage[data-form="phone"] .sh span { white-space: normal; }
.stage[data-form="phone"] .sh span:empty { display: none; }
.stage[data-form="phone"] .sh .x { position: absolute; top: 12px; right: 0; }
${CENTRE_CSS}`;
