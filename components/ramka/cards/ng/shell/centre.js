// Active, quiet and hidden reminders. Responses are confirmed by the Hub.
// A tapped line's buttons are disabled at once, until its visibility or occurrence changes, the notice
// leaves the list, the call is rejected, or PRESS_MS pass; a rejected call and one the hub did not
// show by then each say so in a toast (the app's, ctx.toast). Everything from Home Assistant (the
// texts, the icon, the ids) is escaped here.
import { formatDate } from "../../lib/i18n.js";
import { esc } from "../widgets/base.js";
import { mdiIcon } from "./icons.js";
import { sendHistory, loadHistory } from "./history.js";
import { swipeToHide, canRestore, centreParts, respond, conditionActions, supportsHide, routine, hubMode, attentionSensorItems } from "../core/notices.js";

const LABEL = { seen: "card.notices.mark_seen", hide: "card.notices.hide", snooze: "ng.attention.later", dismiss: "ng.attention.dismiss", restore: "card.notices.restore" };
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
  if (page === "plants" && item.notice?.kind === "plants.dry" && item.notice.subject?.key) {
    return `<button class="btn" data-go="plants" data-notice-plant="${esc(item.notice.subject.key)}">${esc(ctx.t("ng.attention.plant_detail"))}</button>`;
  }
  if (page) return `<button class="btn" data-go="${esc(page)}"${sheet ? ` data-open="${esc(sheet)}"` : ""}>${esc(ctx.t("ng.attention.show", { page: ctx.t(`ng.rail.${page}`) }))}</button>`;
  if (sheet) return `<button class="btn" data-open="${esc(sheet)}">${esc(ctx.t("ng.attention.details"))}</button>`;
  return "";
}

function lineHtml(ctx, item, part, { busy, hasSheet, hasPage }) {
  const hidden = part === "hidden";
  const owner = String(item.notice?.kind ?? "").split(".")[0];
  const source = SOURCES.has(owner) ? ctx.t(SOURCES.get(owner)) : owner;
  const meta = [whenText(ctx, item.since), source];
  if (item.notice?.hub?.seen_at) meta.push(ctx.t("card.notices.seen"));
  if (hidden) meta.push(item.until ? ctx.t("ng.attention.until", { time: whenText(ctx, item.until) }) : ctx.t("ng.attention.until_end"));
  const stale = item.stale ? `<span class="stale">${esc(ctx.t("ng.attention.stale"))}</span>` : "";
  const tm = [...(item.reasons ?? []).map((r) => `<span class="rs">${esc(r)}</span>`), ...meta.filter(Boolean).map(esc)].join(" · ");
  const off = busy.has(item.key) ? " disabled" : "";
  const actions = hidden ? (canRestore(ctx) ? ["restore"] : []) : conditionActions(ctx, item);
  const controls = actions.map(r => {
    const label = r === "snooze" && supportsHide(ctx) ? "ng.attention.later15" : LABEL[r];
    return `<button class="btn" data-respond="${r}"${off}>${esc(ctx.t(label))}</button>`;
  }).join("");
  const link = hidden ? "" : openButton(ctx, item, { hasSheet, hasPage });
  const buttons = supportsHide(ctx) ? `<div class="actions">${controls}${link}</div>` : link + controls;
  return `<div class="wl nl${part === "active" && !routine(item) ? "" : " q"}" data-key="${esc(item.key)}" data-own-swipe data-occurrence="${esc(item.notice?.occurrence ?? "")}" data-revision="${esc(item.notice?.revision ?? "")}" data-since="${esc(item.notice?.since ?? "")}"><div class="chip">${mdiIcon(item.icon)}</div>`
    + `<div class="tx"><b>${esc(item.title ?? item.label)}</b>${item.body ? `<span class="bd">${esc(item.body)}</span>` : ""}`
    + `<span class="tm">${tm}${tm && stale ? " · " : ""}${stale}</span></div>${buttons}</div>`;
}

export function centreHtml(ctx, opts) {
  const parts = centreParts(ctx);
  if (!hubMode(ctx)) parts.active = attentionSensorItems(ctx).map(i => ({...i, label: ctx.t(i.label_key, i.vars ?? {})}));
  if (!PARTS.some(([p]) => parts[p].length)) return `<div class="pt" role="status">${esc(ctx.t("card.notices.none"))}</div>`;
  const note = supportsHide(ctx) && [...parts.active, ...parts.quiet].some(i => conditionActions(ctx,i).includes("hide"))
    ? `<p class="pt scope">${esc(ctx.t("ng.attention.shared"))}</p>` : "";
  return PARTS.filter(([p]) => parts[p].length).map(([p, title]) =>
    `<section class="part" data-part="${p}"><div class="pt">${esc(ctx.t(title))}</div>${parts[p].map((i) => lineHtml(ctx, i, p, opts)).join("")}</section>`).join("") + note;
}

// A tapped line waits this long at most for the hub to show the response; then its buttons come back.
export const PRESS_MS = 30000;
// How long the toast that a response failed stays.
const TOAST_MS = 6000;
const tell = (ctx, key) => ctx.toast?.({ key: "notice-respond", icon: "alert", text: ctx.t(key), ms: TOAST_MS });

// Called only after a successful navigation to this plant. Ignore an outdated row.
export async function reviewPlant(ctx, displayed) {
  const { active, quiet } = centreParts(ctx);
  const item = [...active, ...quiet].find(({key, notice}) => key === displayed.key &&
    notice?.since === displayed.since && String(notice.revision ?? "") === displayed.revision &&
    String(notice.occurrence ?? "") === displayed.occurrence);
  if (!item || !conditionActions(ctx, item).includes("seen")) return;
  try { await respond(ctx, item, "seen"); }
  catch { tell(ctx, "ng.attention.respond_failed"); }
}

// The centre in `host`: draw(ctx) redraws; the host's clicks on Later and Dismiss respond.
export function centreOf(host, { hasSheet, hasPage, getCtx }) {
  const busy = new Map();                  // key -> {hub: visibility and occurrence when tapped, timer}
  const hubText = ({ notice: n }, action) => JSON.stringify([action === "seen" ? n?.hub?.seen_at : null, n?.occurrence, n?.since, n?.revision, n?.hub?.hidden, n?.hub?.hidden_at, n?.hub?.hidden_until]);
  let tab = "now", days = 1, request = 0, result, undo;
  const episode = i => JSON.stringify([i.notice?.id, i.notice?.since, i.notice?.occurrence, i.notice?.revision]);
  const draw = () => {
    const ctx = getCtx();
    const tabs = ctx.config.notice_send ? `<div class="period tabs">` + ["now", "history"].map(k =>
      `<button class="btn" data-tab="${k}" aria-pressed="${tab === k}">${esc(ctx.t(`ng.attention.${k}`))}</button>`).join("") + "</div>" : "";
    const banner = undo ? `<div class="wl confirm" data-key="${esc(undo.key)}" role="status">${esc(ctx.t("ng.attention.hidden_here"))}`
      + `<button class="btn" data-respond="restore"${busy.has(undo.key) ? " disabled" : ""}>${esc(ctx.t("ng.attention.undo"))}</button></div>` : "";
    host.innerHTML = tabs + (tab === "history" ? sendHistory(ctx, days, result)
      : banner + centreHtml(ctx, { busy, hasSheet, hasPage }));
  };
  const release = (key) => { clearTimeout(busy.get(key)?.timer); busy.delete(key); };
  const onClick = (e) => {
    const pick = e.target?.closest?.("[data-tab],[data-days]");
    if (pick) {
      const token = ++request;
      tab = pick.dataset.tab ?? "history";
      days = pick.dataset.days === "7" ? 7 : 1;
      result = null;
      draw();
      if (tab === "history") loadHistory(getCtx(), days).then(data => {
        if (token === request) { result = data; draw(); }
      });
      return;
    }
    const b = e.target?.closest?.("[data-respond]");
    const key = b?.closest(".wl")?.dataset.key;
    if (!b || b.disabled || !key || busy.has(key)) return;
    const ctx = getCtx();
    const { active, quiet, hidden } = centreParts(ctx);
    const restoring = b.dataset.respond === "restore";
    if (restoring && !canRestore(ctx)) return;
    const item = (restoring ? hidden : [...active, ...quiet]).find((i) => i.key === key);
    if (!item || (!restoring && !conditionActions(ctx, item).includes(b.dataset.respond))) return;
    const timer = setTimeout(() => {
      if (busy.get(key)?.timer !== timer) return;
      busy.delete(key);
      draw();
      tell(getCtx(), "ng.attention.respond_timeout");
    }, PRESS_MS);
    busy.set(key, { hub: hubText(item, b.dataset.respond), episode: episode(item), action: b.dataset.respond, timer });
    draw();
    let call;
    try { call = respond(ctx, item, b.dataset.respond); } catch (err) { call = Promise.reject(err); }
    call.catch(() => { if (busy.get(key)?.timer === timer) { release(key); draw(); tell(getCtx(), "ng.attention.respond_failed"); } });
  };
  const detachSwipe = swipeToHide(host);
  host.addEventListener("click", onClick);
  return {
    // A stale or acknowledged flag alone cannot confirm a hide or restore.
    update(ctx) {
      const parts = centreParts(ctx);
      const now = new Map([...parts.active, ...parts.quiet, ...parts.hidden].map(i => [i.key, i]));
      const hidden = new Map(parts.hidden.map(i => [i.key, i]));
      if (undo && hidden.get(undo.key)?.notice?.hub?.hidden_at !== undo.at) {
        if (hidden.has(undo.key)) tell(ctx, "ng.attention.changed");
        undo = null;
      }
      for (const [k, w] of busy) {
        if (now.has(k) && hubText(now.get(k), w.action) === w.hub) continue;
        release(k);
        const i = hidden.get(k);
        if (w.action === "hide" && i?.notice?.hub?.hidden_at && !i.until && episode(i) === w.episode) {
          undo = {key:k, at:i.notice.hub.hidden_at};
        }
      }
      if (tab === "now") draw();
    },
    draw,
    destroy() { detachSwipe(); ++request; host.removeEventListener("click", onClick); for (const k of [...busy.keys()]) release(k); },
  };
}

// The centre's lines and parts, the quiet and hidden chips in --chip and --muted (only the active
// part's chips are in the alert colour), and the header's bell: in the chip colour, muted, no
// louder than the page switch beside it.
export const CENTRE_CSS = `
.sheet[data-sheet="attn"] p[role="status"] { color: var(--text); opacity: 1; }
.sheet[data-sheet="attn"] .nl { touch-action: pan-y; flex-wrap: wrap; gap: 12px; }
.sheet[data-sheet="attn"] .nl .tx { flex-basis: min(210px, 70%); overflow-wrap: anywhere; }
.nl .actions, .period { display: flex; flex-wrap: wrap; gap: 8px; }
.nl .actions:not(:empty) { flex-basis: 100%; }
.nl .actions:empty { display: none; }
.sheet[data-sheet="attn"] .btn { white-space: normal; }
.sheet[data-sheet="attn"] .btn[aria-pressed="true"], .nl .btn[data-respond="hide"] { color: var(--surface); background: var(--text); }
.tabs { margin-bottom: 20px; }
.pt.scope { font-weight: 400; }
.sheet[data-sheet="attn"] .period:not(.tabs) .btn { padding: 6px 12px; min-height: 44px; background: transparent; color: var(--muted); }
.sheet[data-sheet="attn"] .period:not(.tabs) .btn[aria-pressed="true"] { background: var(--chip); color: var(--text); }
.confirm { justify-content: space-between; }
.send { border-top: 1px solid var(--line); }
.send summary { cursor: pointer; padding: 14px 0; min-height: 44px; }
.send span, .send p { display: block; margin: 5px 0 0 20px; font-size: var(--t-sub); color: var(--muted); }
.send p:last-child { margin-bottom: 14px; }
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
