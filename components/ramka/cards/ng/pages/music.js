// Music (`music`, v13 #p-music): what the player plays, in up to three views chosen by the header's
// switch or a swipe left or right:
// - Now playing: the player card across the page (widgets/music-now.js: cover, track, progress,
//   transport, the volume under it, what the hi-fi draws, the quality line, the visual and the room's
//   level);
// - System and Room, only with HiFiSync (media.hifisync.enabled): HiFiSync's drawing of the system or
//   the room (widgets/music-hifi.js), its parts in turn (widgets/hifi-feed.js, the view stays chosen).
//
// The page exists only with a media player in the card config. Opening it, or changing the view,
// calls no service; a tap on a transport button or the end of a slider press calls one.
import { registerPage } from "../shell/pages.js";
import * as nowCard from "../widgets/music-now.js";
import * as hifiCard from "../widgets/music-hifi.js";
import { createHifiFeed } from "../widgets/hifi-feed.js";
import { isPlaying } from "../widgets/music-data.js";

const CSS = `
.mus { height: 100%; min-height: 0; }
.mus > [data-view] { height: 100%; min-height: 0; display: grid; gap: var(--gap); grid-template-columns: minmax(0, 1fr); }
.mus > [data-view] > * { min-width: 0; min-height: 0; }
.mus > [hidden] { display: none; }
`;

export const VIEWS = ["now", "system", "room"];
const mediaOf = (ctx) => ctx.config?.media ?? {};
export const hifiOn = (ctx) => mediaOf(ctx).hifisync?.enabled === true;
export const viewOf = (ctx) => (hifiOn(ctx) && VIEWS.includes(ctx.route?.sub) ? ctx.route.sub : "now");

export const available = (ctx) => !!ctx?.config?.media?.player;

function sentence(ctx) {
  const media = mediaOf(ctx);
  const view = viewOf(ctx);
  const s = ctx.state(media.player);
  if (view === "system") {
    const title = s.available && s.attrs?.media_title;
    return title ? ctx.t("ng.music.sentence_system", { title }) : ctx.t("ng.music.sentence_system_idle");
  }
  if (view === "room") return ctx.t("ng.music.sentence_room");
  // The player's name, unless it only repeats the page title ("Playing on Music"): then the source
  // app or device the player reports, else no sentence.
  const title = ctx.t("ng.rail.music").trim().toLowerCase();
  const named = media.label || s.attrs?.friendly_name || "";
  const player = named && named.trim().toLowerCase() !== title ? named : s.attrs?.app_name || s.attrs?.source || "";
  if (!player) return "";
  if (isPlaying(ctx)) return ctx.t("ng.music.sentence_playing", { player });
  if (s.available && s.value === "paused") return ctx.t("ng.music.sentence_paused", { player });
  return ctx.t("ng.music.sentence_idle", { player });
}

// The mounted page, for the page-level `step` the app calls on a swipe.
let LIVE = null;

export const MUSIC = {
  available,
  title: (ctx) => ctx.t("ng.rail.music"),
  sentence,
  switch: (ctx) => (hifiOn(ctx) ? VIEWS.map((sub) => ({ sub, label: ctx.t(`ng.music.${sub}`) })) : null),
  views: (ctx) => (hifiOn(ctx) ? VIEWS.length : 1),
  step(dir) { LIVE?.step(dir); },

  mount(host, ctx, { widget }) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "mus";
    const nowView = document.createElement("div");
    nowView.dataset.view = "now";
    const hifiView = document.createElement("div");
    hifiView.dataset.view = "hifi";
    root.append(nowView, hifiView);
    host.append(style, root);
    const media = mediaOf(ctx);

    const playerEl = document.createElement("div");
    playerEl.dataset.widget = "music-now";
    nowView.append(playerEl);
    // Mounted here, not through the app: the visual in it gets every hass (onHass).
    const player = nowCard.mount(playerEl, ctx, { media, controls: true });

    let hifi = null, feed = null, shown = null;

    function leaveHifi() {
      hifi?.destroy();
      feed?.destroy();
      hifi = feed = null;
      hifiView.replaceChildren();
    }

    function view() {
      const v = viewOf(ctx);
      root.dataset.view = v;
      nowView.hidden = v !== "now";
      hifiView.hidden = v === "now";
      if (v === shown) return;
      shown = v;
      leaveHifi();
      if (v === "now") return;
      feed = createHifiFeed({ player: media.player, listeners: media.hifisync?.listeners },
        { loop: true, onChange: () => hifi?.redraw(), load: MUSIC.loadDrawings });
      const el = document.createElement("div");
      el.dataset.widget = "music-hifi";
      hifiView.append(el);
      hifi = hifiCard.mount(el, ctx, { feed, page: v, player: media.player, listeners: media.hifisync?.listeners, step: (d) => live.step(d) });
      feed.want(v);
      feed.sync(ctx.hass);
    }

    function update(c) {
      ctx = c;
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      view();
      for (const el of root.querySelectorAll("[data-widget]")) { if (ctx.form === "phone") el.dataset.form = "phone"; else delete el.dataset.form; }
      player.update(ctx);
      hifi?.update(ctx);
    }

    const live = {
      step(dir) {
        if (!hifiOn(ctx)) return;
        const at = VIEWS.indexOf(viewOf(ctx));
        const next = VIEWS[Math.min(VIEWS.length - 1, Math.max(0, at + dir))];
        if (next !== VIEWS[at]) ctx.go({ page: "music", sub: next });
      },
    };
    LIVE = live;
    root.dataset.orient = ctx.size?.orientation ?? "landscape";
    view();

    return {
      update,
      onHass(h) { player.onHass(h); feed?.sync(h); },
      destroy() {
        if (LIVE === live) LIVE = null;
        leaveHifi();
        player.destroy();
        host.replaceChildren();
      },
      get entities() { return [...new Set([...player.entities, ...(hifi?.entities ?? [])])]; },
    };
  },
};

// The drawings module of HiFiSync (tests give a light one); undefined loads the real one.
MUSIC.loadDrawings = undefined;

registerPage("music", MUSIC);
