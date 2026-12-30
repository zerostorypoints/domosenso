// The small cards of Ambient: what is on in the calendar now (or next), and what is playing. Each
// is one line of grey context and one large line; the playing card leads with the cover, its context being the artist. Near
// the sofa (`variant: "near"`) the playing card is the large music card: the cover, title and
// artist over a blurred copy of the cover, and the track's progress. On the Dashboard's Home
// (`control: true`) it also has a play/pause button: a deliberate tap there calls one service
// (media_play or media_pause) and does not open Music; a tap elsewhere on the card does.
//
//   event.mount(host, ctx, { entities: [calendar ids], now?: () => Date })
//   playing.mount(host, ctx, { player: media_player id, variant?: "far" | "near", control?: bool, hideIdle?: bool, onVisible?: (shown) => void, far?: bool, now?: () => Date })
//
// `far` (Ambient's overview across the room): both lines larger, the event with a calendar icon.
//
// With `hideIdle` (Ambient across the room) the playing card is hidden while nothing plays, rather
// than saying "Nothing playing"; the event beside it takes the row.
import { formatDate } from "../../lib/i18n.js";
import { attach, esc, coverOf, callService, noCover } from "./base.js";
import { icon } from "../shell/icons.js";

const MINI_CSS = `
:host { flex-direction: row; align-items: center; gap: 14px; padding: 12px 20px; }
.mi { min-width: 0; }
.mi span { display: block; font-size: var(--t-sub); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mi b { display: block; font-size: var(--t-amb-pill); font-weight: 500; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
img.cover { width: 54px; height: 54px; border-radius: 10px; object-fit: cover; flex: none; }
:host([data-far]) { gap: 18px; padding: 12px 24px; }
:host([data-far]) .mi span { font-size: var(--t-label-far); line-height: 1.15; }
:host([data-far]) .mi b { font-size: var(--t-main-far); line-height: 1.15; margin-top: 2px; }
:host([data-far]) img.cover { width: 72px; height: 72px; border-radius: 12px; }
/* Across the room the event leads with the calendar (v14 O2). */
:host([data-far]) svg.ev { width: 30px; height: 30px; color: var(--muted); }
`;

const MUSIC_CSS = `
:host { padding: 18px; }
.bgart { position: absolute; inset: -40px; background: center / cover no-repeat; filter: blur(40px) saturate(1.3); opacity: .55; }
.veil { position: absolute; inset: 0; background: linear-gradient(180deg, color-mix(in srgb, var(--card-tone) 20%, transparent), color-mix(in srgb, var(--card-tone) 72%, transparent)); }
.bgart, .veil { pointer-events: none; }
.fg { position: relative; z-index: 1; display: flex; flex-direction: column; flex: 1; min-height: 0; }
img.cover { width: 92px; height: 92px; border-radius: var(--r-ctl); object-fit: cover;
  box-shadow: var(--shadow-card); }
.nocover { width: 92px; height: 92px; border-radius: var(--r-ctl); }
.track { margin-top: 12px; min-width: 0; }
.track b { display: block; font-size: var(--t-amb-pill); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.track span { display: block; font-size: var(--t-sub); color: var(--muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hctl { margin-top: auto; padding-top: 10px; display: flex; align-items: center; }
.prog { flex: 1; height: 4px; border-radius: 2px; background: color-mix(in srgb, var(--text) 20%, transparent); }
.prog i { display: block; height: 100%; border-radius: 2px; background: var(--text); transition: width 1s linear; }
.hctl { gap: 14px; }
.hplay { width: 46px; height: 46px; border-radius: 50%; background: var(--text); color: var(--bg); border: 0; display: grid; place-items: center; flex: none; cursor: pointer; margin-left: auto; }
`;

// A calendar time as Home Assistant gives it: local "YYYY-MM-DD HH:MM:SS", or a date for a whole day.
function localTime(s) {
  if (!s) return null;
  const text = String(s).trim().replace(" ", "T");
  const d = new Date(text.length === 10 ? `${text}T00:00:00` : text);
  return Number.isNaN(d.getTime()) ? null : d;
}
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const DAY = 86400 * 1000;

export const event = {
  mount(host, ctx, opts = {}) {
    const body = attach(host, MINI_CSS);
    host.dataset.go = "calendar";
    if (opts.far) host.dataset.far = "";
    const ids = opts.entities ?? [];
    const now = () => opts.now?.() ?? new Date();

    function update(c) {
      ctx = c;
      const t = now();
      const time = (d) => formatDate(ctx.hass, d, { hour: "2-digit", minute: "2-digit" });
      const cals = ids.map((id) => ctx.state(id));
      const events = cals.filter((s) => s.available && s.attrs.message)
        .map((s) => ({ on: s.value === "on", title: s.attrs.message, allDay: !!s.attrs.all_day, start: localTime(s.attrs.start_time), end: localTime(s.attrs.end_time) }));
      const nowOn = events.find((e) => e.on);
      const next = events.filter((e) => !e.on && e.start && e.start > t).sort((a, b) => a.start - b.start)[0];
      let label = ctx.t("ng.rail.calendar"), title;
      if (nowOn) {
        label = nowOn.allDay || !nowOn.end ? ctx.t("ng.ambient.all_day") : ctx.t("ng.ambient.now_until", { time: time(nowOn.end) });
        title = nowOn.title;
      } else if (next) {
        const days = Math.round((dayStart(next.start) - dayStart(t)) / DAY);
        const vars = { from: time(next.start), to: next.end ? time(next.end) : "", day: formatDate(ctx.hass, next.start, { weekday: "long" }) };
        label = days === 0 ? ctx.t(next.start.getHours() >= 17 ? "ng.ambient.tonight" : "ng.ambient.today_at", vars)
          : days === 1 ? ctx.t("ng.ambient.tomorrow_at", vars) : ctx.t("ng.ambient.day_at", vars);
        title = next.title;
      } else {
        title = ids.length && cals.every((s) => !s.available) ? "—" : ctx.t("ng.ambient.no_event");
      }
      body.innerHTML = `${opts.far ? icon("calendar", "i ev") : ""}<div class="mi"><span>${esc(label)}</span><b>${esc(title)}</b></div>`;
    }

    update(ctx);
    return { update, destroy() { body.remove(); }, entities: [...ids] };
  },
};

// A paused player stays on a card for this long after it paused; then the card goes (hideIdle).
export const PAUSED_VISIBLE_MS = 10 * 60 * 1000;

// Whether a card that hides itself shows the player: it plays, or paused at most PAUSED_VISIBLE_MS ago (no timestamp: until it changes).
export function playerShows(ctx, player, now = Date.now()) {
  const s = ctx.state(player);
  if (!s.available || !["playing", "paused"].includes(s.value) || !s.attrs.media_title) return false;
  return s.value === "playing" || !s.changed || s.changed.getTime() + PAUSED_VISIBLE_MS > now;
}

export const playing = {
  mount(host, ctx, opts = {}) {
    const near = opts.variant === "near";
    const body = attach(host, near ? MUSIC_CSS : MINI_CSS);
    host.dataset.go = "music";
    if (opts.far && !near) host.dataset.far = "";
    const now = () => opts.now?.() ?? new Date();
    let timer = null, drawn = null, expiry = null;

    // Where the track is now: the reported position plus the time since, while it plays.
    function progress(s) {
      const pos = Number(s.attrs.media_position), dur = Number(s.attrs.media_duration);
      if (!Number.isFinite(pos) || !(dur > 0)) return null;
      const at = Date.parse(s.attrs.media_position_updated_at);
      const run = s.value === "playing" && Number.isFinite(at) ? (now().getTime() - at) / 1000 : 0;
      return Math.min(1, Math.max(0, (pos + Math.max(0, run)) / dur));
    }

    function update(c) {
      ctx = c;
      const s = ctx.state(opts.player);
      const on = s.available && ["playing", "paused"].includes(s.value) && s.attrs.media_title;
      const art = on ? coverOf(ctx, s) : null;
      const cover = art?.url ?? null;
      const img = cover ? `<img class="cover${art.logo ? " logo" : ""}" alt="" src="${esc(cover)}">` : "";
      const label = !s.available || !on ? ctx.t("ng.rail.music") : s.value === "playing" ? ctx.t("ng.ambient.playing") : ctx.t("ng.ambient.paused");
      const title = !s.available ? "—" : on ? s.attrs.media_title : ctx.t("ng.ambient.not_playing");
      if (opts.hideIdle) {
        const hide = !playerShows(ctx, opts.player, now().getTime());
        const left = on && s.value === "paused" && s.changed ? s.changed.getTime() + PAUSED_VISIBLE_MS - now().getTime() : Infinity;
        clearTimeout(expiry);
        expiry = null;
        if (!hide && Number.isFinite(left)) expiry = setTimeout(() => update(ctx), left + 50);
        if (host.hidden !== hide) {
          host.hidden = hide;
          opts.onVisible?.(!hide);
        }
      }
      const p = near && on ? progress(s) : null;
      const ctl = near && opts.control && on ? (s.value === "playing" ? "pause" : "play") : null;
      // The DOM is rebuilt only when what it shows changes (title, cover, a progress bar or not, the
      // button); a position or volume change patches the text and the bar, so the cover never flickers.
      const source = on && !cover ? s.attrs.app_name || s.attrs.source || "" : "";
      const key = JSON.stringify([title, cover, source, p == null, ctl]);
      if (key !== drawn) {
        drawn = key;
        body.innerHTML = !near
          ? `${img}<div class="mi"><span data-l></span><b>${esc(title)}</b></div>`
          : `<div class="bgart" aria-hidden="true"></div><div class="veil"></div><div class="fg">`
            + `${img || noCover(on ? s : null)}`
            + `<div class="track"><b>${esc(title)}</b><span data-l></span></div>`
            + `${p == null && !ctl ? "" : `<div class="hctl">${p == null ? "" : `<div class="prog"><i></i></div>`}`
              + `${ctl ? `<button class="hplay" data-do="${ctl}" aria-label="${esc(ctx.t(`ng.controls.${ctl}`))}">${icon(ctl)}</button>` : ""}</div>`}</div>`;
        if (near && cover) body.querySelector(".bgart").style.backgroundImage = `url("${cover.replace(/["\\]/g, "\\$&")}")`;
      }
      body.querySelector("[data-l]").textContent = near && on ? s.attrs.media_artist ?? "" : (on && s.attrs.media_artist) || label;
      if (p != null) body.querySelector(".prog i").style.width = `${Math.round(p * 100)}%`;
      clearInterval(timer);
      timer = null;
      if (!near) return;
      if (p != null && s.value === "playing") {
        timer = setInterval(() => {
          const bar = body.querySelector(".prog i");
          const q = progress(ctx.state(opts.player));
          if (bar && q != null) bar.style.width = `${Math.round(q * 100)}%`;
        }, 5000);
      }
    }

    body.addEventListener("click", (e) => {
      const el = e.target.closest?.("[data-do]");
      if (!el) return;
      e.stopPropagation();
      callService(ctx, el.dataset.do === "pause" ? "media_player.media_pause" : "media_player.media_play", { entity_id: opts.player });
    });

    update(ctx);
    return { update, destroy() { clearInterval(timer); clearTimeout(expiry); body.remove(); }, entities: [opts.player].filter(Boolean) };
  },
};
