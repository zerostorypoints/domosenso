// The music panel of Controls (v13 `.mc`): the cover over a blurred copy of it, the title, artist and
// where the track is; previous, play or pause, next; volume − and + with the level between them and a
// slider under them; Standby (Turn on while the player is off) and Calendar. Each button calls one
// service; the slider calls media_player.volume_set once, when the finger lifts. The skip buttons are
// left out while the service sensor reads the no-skip service (Spotify by default), as the classic
// now-playing card does. Off or not reachable, the transport and the volume are disabled.
//
//   opts: { player, label?, service_sensor?, no_skip?: text | [text], calendar?: bool, now?: () => Date,
//           plain?: bool (a part of a window: no title, no frame, no Standby), locked?: bool (nothing to press) }
import { attach, esc, header, coverOf, callService, CONTROL_CSS, noCover } from "./base.js";
import { morph } from "./morph.js";
import { icon } from "../shell/icons.js";
import { clock } from "./timers-card.js";

const CSS = `${CONTROL_CSS}
:host { overflow: hidden; }
.music-link { background:none; border:0; cursor:pointer; color:inherit; padding:0; text-align:left; font:inherit; }
:host([compact]) { padding:10px 16px; line-height:1.15; }
:host([compact]) .np { gap:10px; margin-top:6px; }
:host([compact]) .np img, :host([compact]) .np .nocover { width:42px; height:42px; }
:host([compact]) .np b { font-size:var(--t-body); -webkit-line-clamp:1; }
:host([compact]) .np em, :host([compact]) .lv small { display:none; }
:host([compact]) .tport { padding-top:6px; }
:host([compact]) .tport button, :host([compact]) .volrow button { height:40px; }
:host([compact]) .volrow { margin-top:5px; }
:host([compact]) .lv { font-size:var(--t-amb-now); }
:host([compact]) .two .btn { padding:8px; }
:host([compact]) .vslider { margin-top:11px; height:7px; }
:host([plain]) { padding: 0; background: none; box-shadow: none; border-radius: 0; overflow: visible; }
:host([plain]) :is(.bgart, .veil) { display: none; }
:host([plain]) .np { margin-top: 0; }
@media (max-height: 660px) { :host([plain]) :is(.np img, .np .nocover) { width: 64px; height: 64px; } :host([plain]) .nocover span { display: none; } }
.bgart { position: absolute; inset: -60px; background: center / cover no-repeat; filter: blur(50px) saturate(1.3); opacity: .4; pointer-events: none; }
.veil { position: absolute; inset: 0; pointer-events: none; background: linear-gradient(180deg, color-mix(in srgb, var(--card-tone) 10%, transparent), color-mix(in srgb, var(--card-tone) 65%, transparent)); }
.fg { position: relative; z-index: 1; display: flex; flex-direction: column; flex: 1; min-height: 0; }
.np { display: flex; gap: 14px; align-items: center; margin-top: 12px; min-width: 0; }
.np img, .np .nocover { width: 132px; height: 132px; border-radius: 12px; object-fit: cover; flex: none; box-shadow: var(--shadow-card); }
.np .nocover { box-shadow: none; }
.np div { min-width: 0; }
.np b { display: block; font-size: var(--t-amb-pill); font-weight: 600; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.np span { display: block; font-size: var(--t-sub); color: var(--muted); margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.np em { display: block; font-style: normal; font-size: var(--t-cap); color: var(--muted); margin-top: 10px; font-variant-numeric: tabular-nums; }
.tport { display: grid; grid-template-columns: 1fr 1.3fr 1fr; gap: 10px; margin-top: auto; padding-top: 14px; }
.tport.one { grid-template-columns: 1fr; }
.tport button, .volrow button { height: 58px; border: 0; border-radius: 16px; background: color-mix(in oklab, var(--chip) 85%, transparent); display: grid; place-items: center; cursor: pointer; color: var(--text); }
.tport .pp { background: var(--text); color: var(--bg); }
.tport svg.i { width: 26px; height: 26px; }
.volrow { display: grid; grid-template-columns: 58px 1fr 58px; gap: 10px; align-items: center; margin-top: 10px; }
.volrow .lv { text-align: center; font-size: var(--v-s); font-weight: 300; font-variant-numeric: tabular-nums; }
.volrow .lv small { display: block; font-size: var(--t-cap); color: var(--muted); margin-top: -2px; }
.vslider { position: relative; height: 12px; border-radius: 6px; background: color-mix(in oklab, var(--text) 14%, transparent); margin: 14px 9px 0; cursor: pointer; touch-action: none; }
.vslider::before { content: ""; position: absolute; inset: -14px -9px; }
.vslider i { position: absolute; inset: 0 auto 0 0; border-radius: 6px; background: var(--tungsten); pointer-events: none; }
.vslider i::after { content: ""; position: absolute; right: -9px; top: -6px; width: 24px; height: 24px; border-radius: 50%; background: var(--text); box-shadow: var(--shadow-ctl); }
.vslider[aria-disabled="true"] { opacity: .45; cursor: default; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 18px; }
.two.one { grid-template-columns: 1fr; }
.two .btn { background: color-mix(in oklab, var(--chip) 85%, transparent); }
@media (max-height: 660px) and (orientation: landscape) {
  :host([compact]) .np { display: none; }
  :host([compact]) .two { margin-top: 13px; }
  :host([compact]) .two .btn { padding: 6px 0; }
  :host([compact]) .tport { padding-top: 4px; }
  :host([compact]) .vslider { margin-top: 9px; }
}
:host([data-form="phone"]) :is(.tport, .volrow) button { height: 48px; }
:host([data-form="phone"]) .music-link { min-height: 44px; display: flex; align-items: center; gap: 12px; }
:host([data-form="phone"]) .two .btn { min-height: 44px; }
:host([data-form="phone"]) .np { display: flex; }
/* As high as a finger needs; the line stays thin. */
:host([data-form="phone"]) .vslider { height: 8px; box-sizing: content-box; border-block: 18px solid transparent; background-clip: padding-box; margin-block: 0; touch-action: pan-y; }
`;

const GONE = new Set(["unknown", "unavailable"]);

// Whether the source on now has no skip (Spotify Connect without Premium, a radio stream).
export function noSkip(ctx, opts) {
  if (!opts.service_sensor) return false;
  const s = ctx.state(opts.service_sensor);
  const rule = [].concat(opts.no_skip ?? "Spotify").map(String);
  return s.available && rule.includes(s.value);
}

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const now = () => opts.now?.() ?? new Date();
  host.toggleAttribute("compact", !!opts.compact);
  host.toggleAttribute("plain", !!opts.plain);
  // MediaPlayerEntityFeature. Older integrations may omit the mask. A step needs VOLUME_SET or VOLUME_STEP, either is enough.
  const features = { pause:1, volume:4, prev:16, next:32, turn_on:128, standby:256, quieter:4 | 1024, louder:4 | 1024, play:16384 };
  const supports = (what) => {
    const mask = ctx.state(opts.player).attrs.supported_features;
    return mask == null || Boolean(mask & features[what]);
  };
  let drag = null;        // the volume while a finger is on the slider

  function update(c) {
    ctx = c;
    if (drag != null) return;
    const s = ctx.state(opts.player);
    const a = s.attrs;
    const live = s.available && !GONE.has(s.value) && s.value !== "off";
    const playing = live && s.value === "playing";
    const has = live && (s.value === "playing" || s.value === "paused") && a.media_title;
    const art = has ? coverOf(ctx, s) : null;
    const cover = art?.url ?? null;
    const title = !s.available ? "—" : has ? a.media_title : live ? ctx.t("ng.ambient.not_playing") : ctx.t("ng.controls.player_off");
    const pos = Number(a.media_position), dur = Number(a.media_duration);
    let where = "";
    if (has && Number.isFinite(pos) && dur > 0) {
      const at = Date.parse(a.media_position_updated_at);
      const run = playing && Number.isFinite(at) ? Math.max(0, (now().getTime() - at) / 1000) : 0;
      where = ctx.t("ng.controls.position", { pos: clock(Math.min(dur, pos + run)), dur: clock(dur) });
    }
    const vol = live && a.volume_level != null ? Math.round(Number(a.volume_level) * 100) : null;
    const skip = !noSkip(ctx, opts);
    const source = (opts.source_sensor && ctx.state(opts.source_sensor).available && ctx.state(opts.source_sensor).value) || a.source;
    const dis = what => live && supports(what) ? "" : " disabled";
    const b = (what, ic, cls = "") => `<button${cls ? ` class="${cls}"` : ""} data-do="${what}" aria-label="${esc(ctx.t(`ng.controls.${what}`))}"${dis(what)}>${icon(ic)}</button>`;
    const pp = playing ? b("pause", "pause", "pp") : b("play", "play", "pp");
    const standby = live
      ? `<button class="btn" data-do="standby"${dis("standby")}>${icon("power")}${esc(ctx.t("ng.controls.standby"))}</button>`
      : `<button class="btn" data-do="turn_on"${s.available && supports("turn_on") ? "" : " disabled"}>${icon("power")}${esc(ctx.t("ng.controls.turn_on"))}</button>`;
    const cal = opts.calendar ? `<button class="btn" data-go="calendar">${icon("calendar")}${esc(ctx.t("ng.rail.calendar"))}</button>` : "";
    morph(body, `<div class="bgart" aria-hidden="true"${cover ? ` style="background-image:url(&quot;${esc(cover.replace(/["\\]/g, "\\$&"))}&quot;)"` : ""}></div><div class="veil"></div><div class="fg">`
      + (opts.plain ? "" : `<button class="music-link" data-go="music">${header(ctx.t("ng.rail.music"), [opts.label, live && source].filter(Boolean).join(" · "), true)}</button>`)
      + `<div class="np">${cover ? `<img alt=""${art.logo ? ' class="logo"' : ""} src="${esc(cover)}">` : noCover(has ? s : null)}`
      + `<div><b>${esc(title)}</b><span>${esc(has ? a.media_artist ?? "" : "")}</span>${where ? `<em>${esc(where)}</em>` : ""}</div></div>`
      + (opts.locked ? "" : `<div class="tport${skip ? "" : " one"}">${skip ? b("prev", "prev") : ""}${pp}${skip ? b("next", "next") : ""}</div>`)
      + `<div class="volrow">${opts.locked ? "<span></span>" : b("quieter", "minus")}<div class="lv tab">${vol ?? "—"}<small>${esc(ctx.t("ng.controls.volume"))}</small></div>${opts.locked ? "" : b("louder", "plus")}</div>`
      + (opts.locked ? "" : `<div class="vslider" role="slider" aria-label="${esc(ctx.t("ng.controls.volume_label"))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${vol ?? 0}"${live && supports("volume") ? "" : ' aria-disabled="true"'}><i style="width:${vol ?? 0}%"></i></div>`)
      + `${opts.plain ? "" : `<div class="two${cal ? "" : " one"}">${standby}${cal}</div>`}</div>`);
  }

  const SERVICES = {
    prev: "media_player.media_previous_track", next: "media_player.media_next_track",
    play: "media_player.media_play", pause: "media_player.media_pause",
    quieter: "media_player.volume_down", louder: "media_player.volume_up",
    standby: "media_player.turn_off", turn_on: "media_player.turn_on",
  };
  body.addEventListener("click", (e) => {
    const el = e.target.closest?.("[data-do]");
    if (!el) return;
    e.stopPropagation();
    if (el.disabled) return;
    callService(ctx, SERVICES[el.dataset.do], { entity_id: opts.player });
  });

  // The slider: the fill follows the finger; one volume_set when it lifts.
  const level = (e, el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : null;
  };
  const show = (el, v) => {
    el.querySelector("i").style.width = `${Math.round(v * 100)}%`;
    el.setAttribute("aria-valuenow", String(Math.round(v * 100)));
    const lv = body.querySelector(".lv");
    if (lv?.firstChild) lv.firstChild.textContent = String(Math.round(v * 100));
  };
  body.addEventListener("pointerdown", (e) => {
    const el = e.target.closest?.(".vslider");
    if (!el || el.getAttribute("aria-disabled") === "true") return;
    const v = level(e, el);
    if (v == null) return;
    drag = v;
    el.setPointerCapture?.(e.pointerId);
    show(el, v);
  });
  body.addEventListener("pointermove", (e) => {
    const el = e.target.closest?.(".vslider") ?? body.querySelector(".vslider");
    if (drag == null || !el) return;
    const v = level(e, el);
    if (v != null) { drag = v; show(el, v); }
  });
  const end = (e, cancel) => {
    if (drag == null) return;
    const v = drag;
    drag = null;
    if (!cancel && supports("volume") && ctx.state(opts.player).available && ctx.state(opts.player).value !== "off") callService(ctx, "media_player.volume_set", { entity_id: opts.player, volume_level: Math.round(v * 100) / 100 });
    update(ctx);
  };
  body.addEventListener("pointerup", (e) => end(e, false));
  body.addEventListener("pointercancel", (e) => end(e, true));
  // A click that ends a slider press is the slider's, not the card's.
  body.addEventListener("click", (e) => { if (e.target.closest?.(".vslider")) e.stopPropagation(); });

  update(ctx);
  return { update, destroy() { body.remove(); }, entities: [opts.player, opts.service_sensor, opts.source_sensor].filter(Boolean) };
}
