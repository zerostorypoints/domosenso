// The System and Room views of Music (v13 `.sys`): HiFiSync's drawing of the system or of the room
// seen from above (cards/lib/hifisync-context.js, the classic Ramka's own view), over a blurred copy
// of the cover, and under it the strip with the track. The Room view counts the people on the sofa
// ("2 on the sofa", the listeners sensor). Until HiFiSync has described the system a grey line says so.
//
// The drawing keeps its own gestures (turning the room, a tap on a part): its host is marked
// `data-own-swipe`, so the app's swipe does not also step the view; its own swipe calls `step`.
// In Ambient (`still: true`) it takes no touch: a tap opens the Dashboard as everywhere in Ambient.
//
//   mount(host, ctx, { feed, page: "system" | "room", player, still?, step?(dir) })
import { language } from "../../lib/i18n.js";
import { HiFiContextView } from "../../lib/hifisync-context.js";
import { attach, esc, coverOf, noCover } from "./base.js";
import { positionOf } from "../../lib/now-playing.js";

const CSS = `
:host { padding: 22px 24px; }
.bgart { position: absolute; inset: -60px; background: center / cover no-repeat; filter: blur(60px) saturate(1.3); opacity: .5; pointer-events: none; }
.veil { position: absolute; inset: 0; pointer-events: none; background: linear-gradient(180deg, color-mix(in srgb, var(--card-tone) 35%, transparent), color-mix(in srgb, var(--card-tone) 78%, transparent)); }
.fg { position: relative; z-index: 1; display: flex; flex-direction: column; flex: 1; min-height: 0; }
.ctx { flex: 1; min-height: 0; margin: 10px 0; border-radius: var(--r-ctl); overflow: hidden; background: transparent; }
.ctx[data-still] { pointer-events: none; }
/* The drawing on the card, not on its own dark panel; its words in the theme's colours. */
.ctx section.hifi { height: 100%; background: transparent; --ink: var(--text); --muted: inherit; --line: inherit; }
.empty { margin: auto; font-size: var(--t-body); color: var(--muted); text-align: center; }
.strip { display: flex; align-items: center; gap: 14px; padding-top: 16px; border-top: 1px solid var(--line); min-width: 0; }
.strip img, .strip .nocover { width: 52px; height: 52px; border-radius: 10px; object-fit: cover; flex: none; }
.strip .nocover span { display: none; }
.strip .nocover svg.i { width: 22px; height: 22px; }
.strip div { min-width: 0; }
.strip b { display: block; font-size: var(--t-body); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.strip span { display: block; font-size: var(--t-cap); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.strip .pbar { flex: 1; min-width: 60px; height: 4px; border-radius: 2px; background: color-mix(in oklab, var(--text) 18%, transparent); }
.strip .pbar i { display: block; height: 100%; border-radius: 2px; background: var(--text); }
`;

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  body.innerHTML = `<div class="bgart" aria-hidden="true"></div><div class="veil"></div><div class="fg">`
    + `<div class="ctx" data-own-swipe></div><div class="strip"></div></div>`;
  const box = body.querySelector(".ctx");
  if (opts.still) box.dataset.still = "";
  const strip = body.querySelector(".strip");
  const { feed } = opts;
  let view = null, section = null, drawn = null, empty = null;

  function showEmpty() {
    view?.dispose();
    section?.remove();
    view = section = drawn = null;
    if (!empty) {
      empty = document.createElement("div");
      empty.className = "empty";
      box.append(empty);
    }
    empty.textContent = ctx.t("ng.music.hifi_waiting");
  }

  function draw() {
    const state = feed?.view(language(ctx.hass), ctx.hass?.states, opts.page);
    if (!state) { showEmpty(); return; }
    empty?.remove();
    empty = null;
    const sig = JSON.stringify([state.revision, state.page, state.focus?.key, state.locale, state.stale, state.listeners, state.listenerCount]);
    if (sig === drawn) return;
    if (!view) {
      section = document.createElement("section");
      section.className = "hifi";
      box.append(section);
      const d = feed.drawings;
      view = new HiFiContextView(section, d.mountContextDrawing, {
        step: (dir) => opts.step?.(dir),
        interact: (action, gesture) => feed.interact(action, gesture),
        selectPart: (index) => feed.selectPart(index),
      }, { font: d.hiFiBrandFont, medallion: d.hiFiMedallion });
    }
    view.show(state);
    drawn = sig;
  }

  function track() {
    const s = ctx.state(opts.player);
    const a = s.attrs ?? {};
    const has = s.available && (s.value === "playing" || s.value === "paused") && a.media_title;
    const art = has ? coverOf(ctx, s) : null;
    const cover = art?.url ?? null;
    const at = has ? positionOf(s.value, a) : null;
    strip.innerHTML = `${cover ? `<img alt=""${art.logo ? ' class="logo"' : ""} src="${esc(cover)}">` : noCover(has ? s : null)}`
      + `<div><b>${esc(has ? a.media_title : ctx.t("ng.ambient.not_playing"))}</b><span>${esc(has ? a.media_artist ?? "" : "")}</span></div>`
      + `<div class="pbar"><i style="width:${at ? ((100 * at.pos) / at.dur).toFixed(1) : 0}%"></i></div>`;
    const bg = body.querySelector(".bgart");
    bg.style.backgroundImage = cover ? `url("${cover.replace(/["\\]/g, "\\$&")}")` : "";
  }

  function update(c) {
    ctx = c;
    track();
    draw();
  }

  update(ctx);
  return {
    update,
    redraw: draw,
    destroy() { view?.dispose(); view = null; body.remove(); },
    entities: [opts.player, opts.listeners].filter(Boolean),
  };
}
