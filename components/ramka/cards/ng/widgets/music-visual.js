// The strip under the track (v13 `.wave`): the room's music drawn by audio-sensor's ambient-wave-card
// with the bindings the classic now-playing card gives it (the music_visual select picks spectrum or
// level, the live switch, the profile through sensor.<p>_music_look inside that card's config), hosted
// through shell/hosted.js. Without that card (no visual configured, the select on classic, live off,
// or audio-sensor not installed) a soft wave drifts while the player plays and lies still otherwise;
// a card defined later replaces it. Never an error card, never a JS error.
//
//   mount(host, ctx, { visual?: media.visual_options, player, loudness?: false }) -> {update(ctx), onHass(hass), destroy(), entities}
// `loudness: false` leaves the card's `loudness` out of its config (the screen prints the room's level
// itself); the card accepts no other way to drop it (an empty entity is rejected). A card that rejects
// its config anyway gives way to the wave, never to Home Assistant's error card.
// The hosted card gets every hass (onHass): its sources change many times a second. It is created once
// per choice and only ever handed a new hass; the wave replaces it only on a real failure or choice.
import { visualWanted } from "../../lib/now-playing.js";
import { mountHosted } from "../shell/hosted.js";

export const VISUAL_CSS = `
.vis { position: relative; width: 100%; height: 100%; min-width: 0; overflow: hidden; }
.vis > * { display: block; width: 100%; height: 100%; --ha-card-background: transparent; --ha-card-border-width: 0;
  --ha-card-border-radius: 0; --ha-card-box-shadow: none; }
.vis .hosted-empty { display: none; }
.vis svg.sines { width: 100%; height: 100%; display: block; overflow: hidden; }
.vis svg.sines path { fill: none; stroke: var(--text); stroke-width: 2; stroke-linecap: round; vector-effect: non-scaling-stroke;
  transform-box: view-box; transform-origin: 50% 50%; animation: breathe 3.2s ease-in-out infinite alternate; animation-play-state: paused; }
.vis svg.sines path.w2 { animation-duration: 2.3s; }
.vis svg.sines path.w3 { animation-duration: 1.7s; }
.vis[data-playing] svg.sines path { animation-play-state: running; }
.vis:not([data-playing]) svg.sines path { opacity: .25; transform: scaleY(.3); animation: none; }
@keyframes breathe { from { transform: scaleY(1); } to { transform: scaleY(.35); } }
`;

// Three sines of different periods, each breathing at its own pace while the music plays.
function wavePath(period, amp, phase) {
  let d = "";
  for (let x = 0; x <= 600; x += 6) {
    const y = 25 + Math.sin(((x / period) + phase) * 2 * Math.PI) * amp;
    d += `${x ? "L" : "M"}${x} ${y.toFixed(1)}`;
  }
  return d;
}
const WAVE = `<svg class="sines" viewBox="0 0 600 50" preserveAspectRatio="none" aria-hidden="true">`
  + `<path class="w1" d="${wavePath(300, 15, 0)}" opacity=".55"/><path class="w2" d="${wavePath(200, 10, 0.3)}" opacity=".35"/>`
  + `<path class="w3" d="${wavePath(120, 5, 0.6)}" opacity=".22"/></svg>`;

export function mount(host, ctx, opts = {}) {
  const el = document.createElement("div");
  el.className = "vis";
  host.append(el);
  let key, hosted = null, waiting = null, dead = false;
  const visual = opts.visual ?? null;

  // The card config shown, its option, or null for the wave; an element not defined yet is the
  // wave until it is (one wait per tag).
  function wanted() {
    const option = visualWanted(visual, ctx.hass?.states);
    if (!option) return null;
    const tag = visual[option].type.replace(/^custom:/, "");
    if (customElements.get(tag)) return option;
    if (waiting !== tag) {
      waiting = tag;
      customElements.whenDefined(tag).then(() => { if (!dead && waiting === tag) { waiting = null; sync(); } });
    }
    return null;
  }

  // The select or the live switch reads unavailable, unknown or missing for a moment (a reconnect, the
  // helper's own restart): that is no choice, so the card on show stays and keeps drawing.
  const transient = () => [visual?.select, visual?.live].some((id) => id !== undefined
    && [undefined, "unavailable", "unknown"].includes(ctx.hass?.states?.[id]?.state));

  function sync() {
    let next = wanted();
    if (next !== key && key && !next && transient()) next = key;
    if (next !== key) {
      key = next;
      hosted?.destroy();
      hosted = null;
      el.replaceChildren();
      if (next) {
        const { loudness, ...rest } = visual[next];
        const cfg = opts.loudness === false ? rest : visual[next];
        const failed = () => { if (dead || key !== next) return; el.innerHTML = WAVE; el.dataset.visual = "wave"; };
        hosted = mountHosted(el, visual[next].type, cfg, ctx.hass, { empty: "", onFail: failed });
      } else el.innerHTML = WAVE;
    }
    el.toggleAttribute("data-playing", ctx.state(opts.player).value === "playing");
    el.dataset.visual = el.querySelector("svg.sines") ? "wave" : key;
  }

  sync();
  return {
    update(c) { ctx = c; sync(); },
    onHass(h) { hosted?.update(h); },
    destroy() { dead = true; hosted?.destroy(); hosted = null; el.remove(); },
    entities: [opts.player, visual?.select, visual?.live].filter(Boolean),
  };
}
