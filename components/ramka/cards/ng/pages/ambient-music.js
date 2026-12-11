// The Ambient music screen (`ambient-music`): what Ambient shows while the music plays, the cover
// large, the track and its progress, the quality line, and the visual (widgets/music-now.js without
// the transport). With HiFiSync it turns as the classic Ramka's music does (widgets/hifi-feed.js):
// Now playing, the system and each part, the room and each speaker, and Now playing again; a swipe left
// or right steps those views. A tap opens Music in the Dashboard (`data-go`).
//
// Ambient (pages/ambient.js) puts it on screen in two ways (the package's input_select.<p>_music_mode):
// - takeover: while the player plays, instead of the screen on show; when it stops, Ambient returns to
//   the screen it left;
// - rotation: as the `music` step of the rotation list while the player plays.
// Neither writes a helper. The page exists only with a media player in the card config.
//
// The screen bleeds as the Photos screen does: the card's blurred cover reaches the stage's edges and
// the header lies on it under the same scrim; the cover, the track, the progress and the strip stay
// where the page would put them (the stage's --page-* edges and the header's row as padding), and clear
// of the pager's screen column on the right by twice --rot-gutter (set on the stage by the app's pager,
// shell/pager.js, while it shows), so the total time never reads as part of the column.
import { registerPage } from "../shell/pages.js";
import * as nowCard from "../widgets/music-now.js";
import * as hifiCard from "../widgets/music-hifi.js";
import { createHifiFeed } from "../widgets/hifi-feed.js";
import { musicMode, musicHelperIds } from "../widgets/music-data.js";
import { MUSIC, available, hifiOn } from "./music.js";

export { musicMode, musicHelperIds };

const CSS = `
.amus { position: absolute; inset: 0; z-index: 0; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); cursor: pointer; }
.amus > [data-widget] { padding: calc(var(--page-top) + var(--h-amb-head) + var(--page-gap)) calc(var(--page-edge) + 2 * var(--rot-gutter, 0px)) var(--page-edge) var(--page-edge); }
.amus > [data-widget="music-now"] { border-radius: 0; box-shadow: none; }
.amus > * { min-width: 0; min-height: 0; }
.amus > [hidden] { display: none; }
.amus [data-widget="music-hifi"] > div { height: 100%; }
`;

// The mounted screen, for the page-level `views` and `step`.
let LIVE = null;

// The Ambient step that shows this screen in the rotation list.
export const MUSIC_STEP = "music";

export const AMBIENT_MUSIC = {
  bleed: true,
  available,
  title: (ctx) => ctx.t("ng.rail.music"),
  views: (ctx) => (hifiOn(ctx) ? 3 : 1),
  step(dir) { LIVE?.step(dir); },
  view: () => LIVE?.view() ?? 0,

  mount(host, ctx) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "amus";
    root.dataset.go = "music";
    host.append(style, root);
    const media = ctx.config?.media ?? {};

    const nowEl = document.createElement("div");
    nowEl.dataset.widget = "music-now";
    nowEl.dataset.bleed = "";
    const hifiEl = document.createElement("div");
    hifiEl.dataset.widget = "music-hifi";
    hifiEl.hidden = true;
    root.append(nowEl, hifiEl);
    const player = nowCard.mount(nowEl, ctx, { media, controls: false });
    let hifi = null, page = "playing";

    // The classic sequence: the card on show follows the feed's page.
    function follow() {
      if (!feed) return;
      const next = feed.ready ? feed.page : "playing";
      if (next !== page) {
        page = next;
        hifi?.destroy();
        hifi = null;
        hifiEl.replaceChildren();
        if (page !== "playing") {
          const el = document.createElement("div");
          hifiEl.append(el);
          hifi = hifiCard.mount(el, ctx, { feed, page, player: media.player, listeners: media.hifisync?.listeners, still: true });
        }
      }
      nowEl.hidden = page !== "playing";
      hifiEl.hidden = page === "playing";
      hifi?.redraw();
      root.dispatchEvent(new Event("ramka-pager", { bubbles: true, composed: true }));
    }
    const feed = hifiOn(ctx)
      ? createHifiFeed({ player: media.player, listeners: media.hifisync?.listeners }, { loop: false, onChange: follow, load: MUSIC.loadDrawings })
      : null;
    feed?.sync(ctx.hass);

    const live = { step(dir) { feed?.step(dir); }, view: () => (feed?.ready ? Math.max(0, feed.pages.indexOf(feed.page)) : 0) };
    LIVE = live;

    return {
      update(c) {
        ctx = c;
        player.update(ctx);
        hifi?.update(ctx);
      },
      onHass(h) { player.onHass(h); feed?.sync(h); },
      destroy() {
        if (LIVE === live) LIVE = null;
        feed?.destroy();
        hifi?.destroy();
        player.destroy();
        host.replaceChildren();
      },
      get entities() {
        return [...new Set([...player.entities, ...(hifi?.entities ?? []), ...musicHelperIds(ctx.config)])];
      },
    };
  },
};

registerPage("ambient-music", AMBIENT_MUSIC);
