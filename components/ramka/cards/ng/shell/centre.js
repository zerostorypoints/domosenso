// The notice centre (SPEC-078): the attention list (`attn` sheet) in hub mode. Three parts, each with
// its title and left out when empty: active (the pill's notices), quiet (silent) and hidden
// (dismissed or snoozed). A line is a chip with the icon, the title, the body under it, its reasons
// (`because`, translated) and the time it started (a stale notice marked), then its buttons: what
// leads to it (its page, or its sheet when registered) and, for a notice of class `condition` that is
// not hidden, Later (`snooze`, the hub's 15 minutes) and Dismiss (`dismiss`). A legacy item kept in
// hub mode (core/notices.js) is a line without Later and Dismiss. A hidden line can be restored on a capable hub and says until when: the
// snooze's end, or that it is hidden until it ends.
//
// A tapped line's buttons are disabled at once, until its visibility or occurrence changes, the notice
// leaves the list, the call is rejected, or PRESS_MS pass; a rejected call and one the hub did not
// show by then each say so in a toast (the app's, ctx.toast). Everything from Home Assistant (the
// texts, the icon, the ids) is escaped here.
import { formatDate } from "../../lib/i18n.js";
import { esc } from "../widgets/base.js";
import { mdiIcon } from "./icons.js";
import { canRestore, centreParts, respond } from "../core/notices.js";

const RESPONSES = [["snooze", "ng.attention.later"], ["dismiss", "ng.attention.dismiss"]];
const PARTS = [["active", "ng.attention.list_title"], ["quiet", "ng.attention.quiet_title"], ["hidden", "ng.attention.hidden_title"]];

// "21:13" today, "Sun 21:13" on another day (the card's language, the screen's clock); "" without a time.
export function whenText(ctx, iso, now = new Date()) {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return "";
  const time = formatDate(ctx.hass, at, { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === now.toDateString() ? time : `${formatDate(ctx.hass, at, { weekday: "short" })} ${time}`;
}

// Use the producer, not the navigation destination (e.g. wind may open Climate).
const SOURCES = new Map([
  ["climate-air", "ng.rail.air"], ["plants", "ng.rail.plants"], ["ramka", "ng.attention.source_frame"],
  ["weather", "ng.attention.source_weather"], ["watchdog", "ng.attention.source_watchdog"], ["awnings", "ng.attention.source_awnings"],
]);

// What leads to the notice: its page when available ("Show Climate"), with its registered sheet
// opened over it (data-open beside data-go); its sheet alone ("Details") when the page is not
// available; nothing when neither is there.
export function openButton(ctx, item, { hasSheet, hasPage }) {
  const page = item.page && hasPage(item.page) ? item.page : null;
  const sheet = item.sheet && hasSheet(item.sheet) ? item.sheet : null;
  if (page) return `<button class="btn" data-go="${esc(page)}"${sheet ? ` data-open="${esc(sheet)}"` : ""}>${esc(ctx.t("ng.attention.show", { page: ctx.t(`ng.rail.${page}`) }))}</button>`;
  if (sheet) return `<button class="btn" data-open="${esc(sheet)}">${esc(ctx.t("ng.attention.details"))}</button>`;
  return "";
}

function lineHtml(ctx, item, part, { busy, hasSheet, hasPage }) {
  const hidden = part === "hidden";
  const owner = String(item.notice?.kind ?? "").split(".")[0];
  const source = SOURCES.has(owner) ? ctx.t(SOURCES.get(owner)) : owner;
  const meta = [whenText(ctx, item.since), source];
  if (hidden) meta.push(item.until ? ctx.t("ng.attention.until", { time: whenText(ctx, item.until) }) : ctx.t("ng.attention.until_end"));
  const stale = item.stale ? `<span class="stale">${esc(ctx.t("ng.attention.stale"))}</span>` : "";
  const tm = [...(item.reasons ?? []).map((r) => `<span class="rs">${esc(r)}</span>`), ...meta.filter(Boolean).map(esc)].join(" · ");
  const off = busy.has(item.key) ? " disabled" : "";
  const actions = hidden
    ? (canRestore(ctx) ? [["restore", "card.notices.restore"]] : [])
    : (item.cls === "condition" && item.notice?.attention !== "alarm" && item.notice?.hub?.attention !== "alarm" ? RESPONSES : []);
  const buttons = (hidden ? "" : openButton(ctx, item, { hasSheet, hasPage }))
    + actions.map(([r, key]) => `<button class="btn" data-respond="${r}"${off}>${esc(ctx.t(key))}</button>`).join("");
  return `<div class="wl nl${part === "active" ? "" : " q"}" data-key="${esc(item.key)}"><div class="chip">${mdiIcon(item.icon)}</div>`
    + `<div class="tx"><b>${esc(item.title ?? item.label)}</b>${item.body ? `<span class="bd">${esc(item.body)}</span>` : ""}`
    + `<span class="tm">${tm}${tm && stale ? " · " : ""}${stale}</span></div>${buttons}</div>`;
}

export function centreHtml(ctx, opts) {
  const parts = centreParts(ctx);
  if (!PARTS.some(([p]) => parts[p].length)) return `<div class="pt" role="status">${esc(ctx.t("card.notices.none"))}</div>`;
  return PARTS.filter(([p]) => parts[p].length).map(([p, title]) =>
    `<section class="part" data-part="${p}"><div class="pt">${esc(ctx.t(title))}</div>${parts[p].map((i) => lineHtml(ctx, i, p, opts)).join("")}</section>`).join("");
}

// A tapped line waits this long at most for the hub to show the response; then its buttons come back.
export const PRESS_MS = 30000;
// How long the toast that a response failed stays.
const TOAST_MS = 6000;
const tell = (ctx, key) => ctx.toast?.({ key: "notice-respond", icon: "alert", text: ctx.t(key), ms: TOAST_MS });

// The centre in `host`: draw(ctx) redraws; the host's clicks on Later and Dismiss respond.
export function centreOf(host, { hasSheet, hasPage, getCtx }) {
  const busy = new Map();                  // key -> {hub: visibility and occurrence when tapped, timer}
  const all = (c) => { const { active, quiet, hidden } = centreParts(c); return [...active, ...quiet, ...hidden]; };
  const hubText = ({ notice: n }) => JSON.stringify([n?.occurrence, n?.since, n?.hub?.hidden, n?.hub?.hidden_until]);
  const draw = () => { host.innerHTML = centreHtml(getCtx(), { busy, hasSheet, hasPage }); };
  const release = (key) => { clearTimeout(busy.get(key)?.timer); busy.delete(key); };
  const onClick = (e) => {
    const b = e.target?.closest?.("[data-respond]");
    const key = b?.closest(".wl")?.dataset.key;
    if (!b || b.disabled || !key || busy.has(key)) return;
    const ctx = getCtx();
    const { active, quiet, hidden } = centreParts(ctx);
    const restoring = b.dataset.respond === "restore";
    if (restoring && !canRestore(ctx)) return;
    const item = (restoring ? hidden : [...active, ...quiet]).find((i) => i.key === key);
    if (!item) return;
    const timer = setTimeout(() => {
      if (busy.get(key)?.timer !== timer) return;
      busy.delete(key);
      draw();
      tell(getCtx(), "ng.attention.respond_timeout");
    }, PRESS_MS);
    busy.set(key, { hub: hubText(item), timer });
    draw();
    let call;
    try { call = respond(ctx, item, b.dataset.respond); } catch (err) { call = Promise.reject(err); }
    call.catch(() => { if (busy.get(key)?.timer === timer) { release(key); draw(); tell(getCtx(), "ng.attention.respond_failed"); } });
  };
  host.addEventListener("click", onClick);
  return {
    // A stale or acknowledged flag alone cannot confirm a hide or restore.
    update(ctx) {
      const now = new Map(all(ctx).map((i) => [i.key, hubText(i)]));
      for (const [k, w] of [...busy]) if (now.get(k) !== w.hub) release(k);
      draw();
    },
    draw,
    destroy() { host.removeEventListener("click", onClick); for (const k of [...busy.keys()]) release(k); },
  };
}

// The centre's lines and parts, the quiet and hidden chips in --chip and --muted (only the active
// part's chips are in the alert colour), and the header's bell: in the chip colour, muted, no
// louder than the page switch beside it.
export const CENTRE_CSS = `
.sheet[data-sheet="attn"] .nl { flex-wrap: wrap; gap: 12px; }
.sheet[data-sheet="attn"] .nl .tx { flex-basis: min(210px, 70%); overflow-wrap: anywhere; }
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
/* The centre's and the warnings sheet's buttons are touch-sized; other sheets (Status) keep their own. */
.sheet[data-sheet="attn"] .btn, .sheet[data-sheet="warnings"] .btn { min-height: var(--h-ctl); }
/* While the centre's card can scroll further down, its bottom fades into the surface (class more). */
.sheet[data-sheet="attn"] .card.more::after { content: ""; position: sticky; bottom: -24px; flex: none; height: 96px; margin-top: -96px;
  margin-bottom: -24px; background: linear-gradient(to bottom, transparent, var(--surface) 80%); pointer-events: none; }
.bell { display: flex; align-items: center; justify-content: center; border: 0; border-radius: var(--r-ctl); background: var(--chip); color: var(--muted);
  width: var(--h-ctl); height: var(--h-ctl); padding: 0; cursor: pointer; flex: none; }
.bell svg.i { width: 20px; height: 20px; }
`;
