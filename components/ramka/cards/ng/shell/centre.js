// The notice centre (SPEC-078): the attention list (`attn` sheet) in hub mode. Three parts, each with
// its title and left out when empty: active (the pill's notices), quiet (silent) and hidden
// (dismissed or snoozed). A line is a chip with the icon, the title, the body under it, the time it
// started (a stale notice marked), then its buttons: what leads to it (its page, or its sheet when
// registered) and, for a notice of class `condition` that is not hidden, Later (`snooze`, the hub's
// 15 minutes) and Dismiss (`dismiss`). A hidden line has no buttons and says until when: the
// snooze's end, or that it is hidden until it ends.
//
// A tapped line's buttons are disabled at once, until the hub's entity changes or the call is
// rejected. Everything from Home Assistant (the texts, the icon, the ids) is escaped here.
import { formatDate } from "../../lib/i18n.js";
import { esc } from "../widgets/base.js";
import { mdiIcon } from "./icons.js";
import { centreParts, respond } from "../core/notices.js";

const RESPONSES = [["snooze", "ng.attention.later"], ["dismiss", "ng.attention.dismiss"]];
const PARTS = [["active", "ng.attention.list_title"], ["quiet", "ng.attention.quiet_title"], ["hidden", "ng.attention.hidden_title"]];

// "21:13" today, "Sun 21:13" on another day (the card's language, the screen's clock); "" without a time.
export function whenText(ctx, iso, now = new Date()) {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return "";
  const time = formatDate(ctx.hass, at, { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === now.toDateString() ? time : `${formatDate(ctx.hass, at, { weekday: "short" })} ${time}`;
}

// Are there notices the centre holds and the pill does not show (quiet or hidden)? The bell's rule.
export function centreHolds(ctx) {
  const { quiet, hidden } = centreParts(ctx);
  return quiet.length + hidden.length > 0;
}

// What leads to the notice: its page ("Show Air") or its registered sheet ("Details").
export function openButton(ctx, item, hasSheet) {
  if (item.page) return `<button class="btn" data-go="${esc(item.page)}">${esc(ctx.t("ng.attention.show", { page: ctx.t(`ng.rail.${item.page}`) }))}</button>`;
  if (item.sheet && hasSheet(item.sheet)) return `<button class="btn" data-open="${esc(item.sheet)}">${esc(ctx.t("ng.attention.details"))}</button>`;
  return "";
}

function lineHtml(ctx, item, part, { busy, hasSheet }) {
  const hidden = part === "hidden";
  const meta = [whenText(ctx, item.since)];
  if (hidden) meta.push(item.until ? ctx.t("ng.attention.until", { time: whenText(ctx, item.until) }) : ctx.t("ng.attention.until_end"));
  const stale = item.stale ? `<span class="stale">${esc(ctx.t("ng.attention.stale"))}</span>` : "";
  const tm = meta.filter(Boolean).map(esc).join(" · ");
  const off = busy.has(item.key) ? " disabled" : "";
  const buttons = hidden ? "" : openButton(ctx, item, hasSheet) + (item.cls === "condition"
    ? RESPONSES.map(([r, key]) => `<button class="btn" data-respond="${r}"${off}>${esc(ctx.t(key))}</button>`).join("") : "");
  return `<div class="wl nl${part === "active" ? "" : " q"}" data-key="${esc(item.key)}"><div class="chip">${mdiIcon(item.icon)}</div>`
    + `<div class="tx"><b>${esc(item.label)}</b>${item.body ? `<span class="bd">${esc(item.body)}</span>` : ""}`
    + `<span class="tm">${tm}${tm && stale ? " · " : ""}${stale}</span></div>${buttons}</div>`;
}

export function centreHtml(ctx, opts) {
  const parts = centreParts(ctx);
  return PARTS.filter(([p]) => parts[p].length).map(([p, title]) =>
    `<section class="part" data-part="${p}"><div class="pt">${esc(ctx.t(title))}</div>${parts[p].map((i) => lineHtml(ctx, i, p, opts)).join("")}</section>`).join("");
}

// The centre in `host`: draw(ctx) redraws; the host's clicks on Later and Dismiss respond.
export function centreOf(host, { hasSheet, getCtx }) {
  const busy = new Map();                  // key -> the hub's state object when the line was tapped
  const hubOf = (c) => c?.hass?.states?.[c?.config?.notices];
  const draw = () => { host.innerHTML = centreHtml(getCtx(), { busy, hasSheet }); };
  const onClick = (e) => {
    const b = e.target?.closest?.("[data-respond]");
    const key = b?.closest(".wl")?.dataset.key;
    if (!b || b.disabled || !key || busy.has(key)) return;
    const ctx = getCtx();
    const { active, quiet } = centreParts(ctx);
    const item = [...active, ...quiet].find((i) => i.key === key);
    if (!item) return;
    busy.set(key, hubOf(ctx));
    draw();
    let call;
    try { call = respond(ctx, item, b.dataset.respond); } catch (err) { call = Promise.reject(err); }
    call.catch(() => { busy.delete(key); draw(); });
  };
  host.addEventListener("click", onClick);
  return {
    // A new state of the hub ends every wait: the line shows what the hub made of the response.
    update(ctx) { const now = hubOf(ctx); for (const [k, s] of busy) if (s !== now) busy.delete(k); draw(); },
    draw,
    destroy() { host.removeEventListener("click", onClick); busy.clear(); },
  };
}

// The centre's lines and parts, the quiet and hidden chips in --chip and --muted (only the active
// part's chips are in the alert colour), and the header's bell: in the chip colour, muted, no
// louder than the page switch beside it.
export const CENTRE_CSS = `
.part + .part { margin-top: 18px; }
.pt { font-size: var(--t-sub); color: var(--muted); font-weight: 600; padding-bottom: 4px; }
.pt + .wl { border-top: 0; }
.wl .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.wl .tx b { flex: none; }
.wl .bd, .wl .tm { font-size: var(--t-sub); color: var(--muted); }
.wl .tm:empty { display: none; }
.wl .stale { color: var(--text); font-weight: 600; }
.wl.q .chip { background: var(--chip); color: var(--muted); }
.wl .chip.lv { background: color-mix(in oklab, var(--c) 18%, transparent); color: var(--c); }
.btn:disabled { opacity: .5; cursor: default; }
.bell { display: flex; align-items: center; justify-content: center; border: 0; border-radius: var(--r-ctl); background: var(--chip); color: var(--muted);
  width: var(--h-ctl); height: var(--h-ctl); padding: 0; cursor: pointer; flex: none; }
.bell svg.i { width: 20px; height: 20px; }
`;
