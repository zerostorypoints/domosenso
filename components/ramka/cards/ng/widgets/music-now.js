// Now playing (v13 `.player`): the cover over a blurred copy of it, where it plays, the title, artist
// and album, the progress with its times (moving between state updates, as the classic card's), the
// transport and the quality line (quality, details, source: cards/lib/now-playing.js), and under it the
// strip with the visual (music-visual.js) and the room's level.
//
// The transport (Dashboard only, `controls: true`): previous, play or pause, next, one service per
// deliberate tap; the skip buttons are left out while the service sensor reads the no-skip service
// (Spotify by default), as in the classic card and the Controls player. Under it the volume (−, the
// slider, +, the level in %: volume_down, volume_set once when the finger lifts, volume_up) and, with
// a power meter, what the hi-fi draws as a small line. In Ambient (`controls: false`) the card only
// shows; the cover is larger.
//
// In both, the chip (where it plays) is left out when it says no more than the player's label or the
// page title, and the room's level is printed once, by the strip ("57 dB in the room"): the hosted
// wave card gets no loudness of its own.
//
//   mount(host, ctx, { media, controls?, now?: () => number }) -> {update, onHass, destroy, entities}
import { attach, esc, callService, noCover } from "./base.js";
import { icon } from "../shell/icons.js";
import { noSkip } from "./player-panel.js";
import { nowOf, qualityText, levelEntity, mmss, drawsOf, metersOf } from "./music-data.js";
import { positionOf } from "../../lib/now-playing.js";
import * as visualStrip from "./music-visual.js";

const CSS = `
:host { padding: 0; display: grid; grid-template-rows: minmax(0, 1fr) 92px; grid-template-columns: minmax(0, 1fr); }
.bgart { position: absolute; inset: -60px; background: center / cover no-repeat; filter: blur(60px) saturate(1.3); opacity: .5; pointer-events: none; }
.veil { position: absolute; inset: 0; pointer-events: none; background: linear-gradient(90deg, color-mix(in srgb, var(--card-tone) 15%, transparent), color-mix(in srgb, var(--card-tone) 62%, transparent)); }
.pl, .wave { position: relative; z-index: 1; }
.pl { display: grid; grid-template-columns: var(--cover) minmax(0, 1fr); gap: 32px; align-items: center; padding: 26px 28px 0; min-width: 0; min-height: 0; --cover: min(300px, 100%); }
.pl img, .pl .nocover { width: 100%; aspect-ratio: 1; max-height: 100%; border-radius: 22px; object-fit: cover; display: block; box-shadow: var(--shadow-pop); }
.pl .nocover { box-shadow: none; }
.pl .nocover svg.i { width: 30%; height: 30%; }
.pl .nocover span { font-size: var(--t-title); }
.pl .txt { min-width: 0; }
.where { display: inline-flex; align-items: center; gap: 8px; font-size: var(--t-sub); color: var(--muted); background: var(--chip); padding: 6px 12px 6px 10px; border-radius: 999px; max-width: 100%; }
.where i { width: 8px; height: 8px; border-radius: 50%; background: var(--tungsten); flex: none; }
.where span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tt { font-size: var(--v-m); font-weight: 500; letter-spacing: -0.03em; line-height: 1.05; margin-top: 16px; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.ta { font-size: var(--t-lead); color: var(--muted); margin-top: 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pbar { margin-top: 30px; height: 8px; border-radius: 4px; background: color-mix(in oklab, var(--text) 18%, transparent); }
.pbar i { display: block; height: 100%; width: 0; border-radius: 4px; background: var(--text); }
.ptimes { display: flex; justify-content: space-between; font-size: var(--t-cap); color: var(--muted); margin-top: 8px; font-variant-numeric: tabular-nums; min-height: 1em; }
.pctl { display: flex; align-items: center; gap: 28px; margin-top: 16px; min-width: 0; }
.pctl button { background: none; border: 0; padding: 0; display: grid; place-items: center; cursor: pointer; color: var(--text); font: inherit; -webkit-tap-highlight-color: transparent; }
.pctl button[disabled] { opacity: .45; cursor: default; }
.pctl .play { width: 66px; height: 66px; border-radius: 50%; background: var(--text); color: var(--bg); flex: none; }
.pctl svg.i { width: 28px; height: 28px; }
.q { margin-left: auto; font-size: var(--t-cap); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.pctl.still .q { margin-left: 0; }
.pvol { display: grid; grid-template-columns: var(--h-ctl) minmax(0, 1fr) var(--h-ctl) auto; gap: 12px; align-items: center; margin-top: 18px; min-width: 0; }
.pvol button { width: var(--h-ctl); height: var(--h-ctl); border: 0; border-radius: 50%; background: var(--chip); color: var(--text); display: grid; place-items: center; cursor: pointer; padding: 0; }
.pvol button[disabled] { opacity: .45; cursor: default; }
.pvol svg.i { width: 20px; height: 20px; }
.pvol .slider { position: relative; height: 12px; border-radius: 6px; background: var(--chip); overflow: hidden; cursor: pointer; touch-action: none; }
.pvol .slider i { position: absolute; inset: 0 auto 0 0; background: var(--text); pointer-events: none; }
.pvol .slider[aria-disabled="true"] { opacity: .45; cursor: default; }
.pvol .pv { font-size: var(--t-sub); color: var(--muted); min-width: 4ch; text-align: right; }
.pdraw { margin-top: 12px; font-size: var(--t-cap); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pdraw b { font-weight: 500; color: var(--text); }
.wave { display: flex; align-items: center; gap: 20px; padding: 0 28px; min-width: 0; }
.wave .strip { flex: 1; min-width: 0; height: 50px; }
/* The level's digits are tabular: a changing number never changes the text's width, so the strip beside it
   keeps its size (every resize of the hosted wave card clears its canvas). */
.wave .lvl { flex: none; font-size: var(--t-db-unit); color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
.wave .lvl b { font-size: var(--v-db); font-weight: 500; color: var(--text); letter-spacing: -0.02em; }
:host([data-variant="ambient"]) .wave .lvl { font-size: var(--t-db-unit-amb); }
:host([data-variant="ambient"]) .q { font-size: var(--t-np-q-amb); color: var(--text); opacity: .8; }
:host([data-variant="ambient"]) .wave .lvl b { font-size: var(--v-db-amb); letter-spacing: -0.03em; }
:host([data-variant="ambient"]) .pl { --cover: min(420px, 100%); gap: 40px; }
/* The takeover (pages/ambient-music.js) bleeds: its padding is already the page's edges, so the cover,
   the texts and the level strip stand on the header's title and clock. */
:host([data-bleed]) .pl { padding-left: 0; padding-right: 0; }
:host([data-bleed]) .wave { padding: 0; }
:host([data-variant="ambient"]) .tt { font-size: var(--v-l); }
:host([data-orient="portrait"]) .pl { grid-template-columns: minmax(0, 1fr); justify-items: center; text-align: center; align-content: center; --cover: min(320px, 100%); }
:host([data-orient="portrait"]) .pl .art { width: var(--cover); }
:host([data-orient="portrait"]) .pctl { justify-content: center; }
:host([data-orient="portrait"]) .pl .txt { width: min(560px, 100%); }
:host([data-form="phone"]) .pl { --cover: min(240px, 60vw, 48vh); padding: 18px 18px 0; gap: 16px; }
:host([data-form="phone"]) { grid-template-rows: minmax(max-content, 1fr) 72px; }
:host([data-form="phone"]) .tt { font-size: var(--v-s); margin-top: 0; }
:host([data-form="phone"]) .pbar { margin-top: 16px; }
:host([data-form="phone"]) .pctl button { min-width: 48px; min-height: 48px; }
:host([data-form="phone"]) .pvol .slider { height: 8px; box-sizing: content-box; border-block: 18px solid transparent; background-clip: padding-box; touch-action: pan-y; }
:host([data-form="phone"]) .wave { padding: 0 18px; }
${visualStrip.VISUAL_CSS}
`;

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const media = opts.media ?? {};
  const now = () => opts.now?.() ?? Date.now();
  host.dataset.variant = opts.controls ? "page" : "ambient";
  body.innerHTML = `<div class="bgart" aria-hidden="true"></div><div class="veil"></div>`
    + `<div class="pl"><div class="art"></div><div class="txt"><span class="where"><i></i><span></span></span>`
    + `<div class="tt"></div><div class="ta"></div><div class="pbar"><i></i></div>`
    + `<div class="ptimes"><span class="pos"></span><span class="dur"></span></div><div class="pctl"></div>`
    + (opts.controls ? `<div class="pvol"><button data-do="quieter" aria-label="${esc(ctx.t("ng.controls.quieter"))}">${icon("minus")}</button>`
      + `<div class="slider" role="slider" aria-label="${esc(ctx.t("ng.controls.volume_label"))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>`
      + `<button data-do="louder" aria-label="${esc(ctx.t("ng.controls.louder"))}">${icon("plus")}</button><span class="pv tab"></span></div>`
      + `<div class="pdraw" hidden></div>` : "")
    + `</div></div>`
    + `<div class="wave"><div class="strip"></div><span class="lvl"></span></div>`;
  const $ = (s) => body.querySelector(s);
  const visual = visualStrip.mount($(".strip"), ctx, { visual: media.visual_options, player: media.player, loudness: false });
  const level = levelEntity(media);
  let shownCover, shownCtl, drag = null;
  // The transport is redrawn only when it changes: a level update never replaces a button under a finger.
  const ctl = (html) => { if (html !== shownCtl) { shownCtl = html; $(".pctl").innerHTML = html; } };

  function progress() {
    const s = ctx.state(media.player);
    const has = s.available && (s.value === "playing" || s.value === "paused") && s.attrs?.media_title;
    const at = has ? positionOf(s.value, s.attrs, now()) : null;
    $(".pbar i").style.width = at ? `${((100 * at.pos) / at.dur).toFixed(2)}%` : "0%";
    $(".pos").textContent = at ? mmss(at.pos) : "";
    $(".dur").textContent = at ? mmss(at.dur) : "";
  }

  function update(c) {
    ctx = c;
    host.dataset.orient = ctx.size?.orientation ?? "landscape";
    const n = nowOf(ctx, media, now());
    const art = n.cover || `none:${n.has ? n.service : ""}`;
    if (art !== shownCover) {
      shownCover = art;
      $(".art").innerHTML = n.cover ? `<img alt=""${n.logo ? ' class="logo"' : ""} src="${esc(n.cover)}">` : noCover(n.has ? ctx.state(media.player) : null);
      $(".bgart").style.backgroundImage = n.cover ? `url("${n.cover.replace(/["\\]/g, "\\$&")}")` : "";
    }
    // The chip stays only when it says more than the player label or the page title.
    const same = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
    const dup = same(n.where, media.label) || same(n.where, ctx.t("ng.rail.music"));
    $(".where span").textContent = n.where;
    $(".where").hidden = !n.where || dup;
    $(".tt").textContent = !n.available ? "—" : n.has ? n.title : n.live ? ctx.t("ng.ambient.not_playing") : ctx.t("ng.controls.player_off");
    $(".ta").textContent = [n.artist, n.album].filter(Boolean).join(", ");
    const q = `<span class="q">${esc(qualityText(n.quality))}</span>`;
    if (opts.controls) {
      const skip = !noSkip(ctx, media);
      const dis = n.live ? "" : " disabled";
      const b = (what, ic, cls = "") => `<button${cls ? ` class="${cls}"` : ""} data-do="${what}" aria-label="${esc(ctx.t(`ng.controls.${what}`))}"${dis}>${icon(ic)}</button>`;
      ctl((skip ? b("prev", "prev") : "") + (n.playing ? b("pause", "pause", "play") : b("play", "play", "play"))
        + (skip ? b("next", "next") : "") + q);
    } else {
      $(".pctl").className = "pctl still";
      ctl(q);
    }
    const lv = level ? ctx.state(level) : null;
    const lvNum = lv?.available && Number.isFinite(Number(lv.value)) ? Math.round(Number(lv.value)) : null;
    $(".lvl").innerHTML = lvNum == null ? "" : ctx.t("ng.music.level", { level: `<b>${lvNum}</b> ${esc(lv.attrs?.unit_of_measurement ?? "dB")}` });
    if (opts.controls) volume(n);
    visual.update(ctx);
    progress();
  }

  // The volume row and the draw line (Dashboard): values only, so a finger on the slider keeps it.
  function volume(n) {
    const off = n.volume == null;
    for (const b of body.querySelectorAll(".pvol button")) b.disabled = !n.live;
    const slider = $(".pvol .slider");
    if (off) slider.setAttribute("aria-disabled", "true"); else slider.removeAttribute("aria-disabled");
    if (drag == null) showVolume(off ? null : n.volume / 100);
    const draws = drawsOf(ctx);
    $(".pdraw").hidden = !draws.length;
    $(".pdraw").innerHTML = draws.map((d) => `${esc(d.name ? ctx.t("ng.music.draws", { name: d.name }) : ctx.t("ng.music.draws_hifi"))} <b>${esc(d.text)}</b>`).join(" · ");
  }
  function showVolume(v) {
    const pct = v == null ? null : Math.round(v * 100);
    $(".pvol .slider i").style.width = `${pct ?? 0}%`;
    $(".pvol .slider").setAttribute("aria-valuenow", String(pct ?? 0));
    $(".pvol .pv").textContent = pct == null ? "—" : `${pct} %`;
  }

  const SERVICES = { prev: "media_player.media_previous_track", next: "media_player.media_next_track",
    play: "media_player.media_play", pause: "media_player.media_pause",
    quieter: "media_player.volume_down", louder: "media_player.volume_up" };
  body.addEventListener("click", (e) => {
    const el = e.target.closest?.("[data-do]");
    if (!el) return;
    e.stopPropagation();
    if (el.disabled || !opts.controls) return;
    callService(ctx, SERVICES[el.dataset.do], { entity_id: media.player });
  });

  // The slider follows the finger and calls volume_set once, when it lifts; a click that ends a press
  // is the slider's, not the page's.
  const at = (e, el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : null;
  };
  if (opts.controls) {
    const slider = $(".pvol .slider");
    slider.addEventListener("pointerdown", (e) => {
      if (slider.getAttribute("aria-disabled") === "true") return;
      const v = at(e, slider);
      if (v == null) return;
      drag = v;
      slider.setPointerCapture?.(e.pointerId);
      showVolume(v);
    });
    slider.addEventListener("pointermove", (e) => {
      if (drag == null) return;
      const v = at(e, slider);
      if (v != null) { drag = v; showVolume(v); }
    });
    const end = (cancel) => {
      if (drag == null) return;
      const v = drag;
      drag = null;
      if (!cancel) callService(ctx, "media_player.volume_set", { entity_id: media.player, volume_level: Math.round(v * 100) / 100 });
      update(ctx);
    };
    slider.addEventListener("pointerup", () => end(false));
    slider.addEventListener("pointercancel", () => end(true));
    slider.addEventListener("click", (e) => e.stopPropagation());
  }

  const timer = setInterval(progress, 1000);
  update(ctx);
  return {
    update,
    onHass: (h) => visual.onHass(h),
    destroy() { clearInterval(timer); visual.destroy(); body.remove(); },
    entities: [media.player, media.service_sensor, media.quality_sensor, media.source_sensor, ...(media.details ?? []), level, ...visual.entities,
      ...(opts.controls ? metersOf(ctx.config).map((m) => m.entity) : [])].filter(Boolean),
  };
}
