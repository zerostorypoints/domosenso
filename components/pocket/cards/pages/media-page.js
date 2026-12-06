// The Media page (#/media, #/media/<area id>; mockup media-climate-settings.html, the left phone),
// on the page contract of pages/index.js:
//   - the title and the player picker top right: the shown player's area, opening the sheet of
//     every area's player (lib/player-sheet.js, the sheet kind "players"); a pick shows at once and
//     is remembered per person (settings field mediaPlayer). Which player shows: lib/media.js
//     chosenPlayer (the pick, the route's area, as Home's now playing opens it, the last choice,
//     one that plays, the first);
//   - views under the title (SPEC-068, as the media screen's): Media | Lyrics (while something plays) |
//     Room (the room's level now, the week's allowance, today's peak, the evenings; lib/hearing-panel.js)
//     | Sound (the stream: format, bitrate, dynamics, level; lib/track-sound.js, and the config `sound`,
//     audio-sensor's live meter and averages, lib/sound-panel.js) | Week (the media screen's listening
//     totals, lib/week-view.js), each only when the home has its data; a sideways swipe moves between
//     them; every view but Media starts with a compact player row (artwork, title, play-pause, the volume
//     as a number with - and +), so the basic controls are never more than a glance away; a player
//     without a cover shows the media screen's picture for its app (source_logos), one that plays
//     without a title its app or source;
//   - with a media screen (lib/listening.js mediaScreenOf): Media's "On the screen" strip
//     (lib/screen-strip.js) and the format line opening the track sheet (lib/track-sheet.js); in
//     Lyrics, Sound and Week a title action shows that view on the screen (Lyrics, Room, Listening);
//   - Lyrics (lib/lyrics-view.js) with the home's translator (the input `translation`, or Settings →
//     Media's choice in the home store): a toggle in the title row, remembered per person;
//   - large artwork (entity_picture, which Home Assistant serves through its own proxy; the music
//     icon while there is none or it fails to load), opening
//     Home Assistant's more-info dialog of the player; title, artist, album, wrapped, never cut;
//   - the progress (media_position, media_duration, media_position_updated_at), ticking each second
//     on the phone while it plays and the Media tab shows;
//   - a power button by the player's name when it can turn on or off (supported_features), lit
//     while the player is on; a tap turns it off, or on when it is off;
//   - the input (the player's source) as a button opening the input sheet (lib/source-sheet.js)
//     when the player can select a source and lists more than one; a pick selects it at once;
//   - previous / play-pause (64 px) / next, each hidden when the player's supported_features lack
//     it (play-pause shows for a player that reports no features at all);
//   - the volume: a strip of its own (44 px), a horizontal drag sets it from the finger's place
//     along the strip, shown while dragging and sent once on release (media_player.volume_set), a
//     tap sets that point, a vertical move is the page's scroll, arrow keys step it; mute beside
//     it; each only when supported;
//   - the source line: the player's app and source, and with `sound` the level now (opening its
//     trend).
// Every control sends through ctx.optimistic (lib/optimistic.js): the new state, volume or mute
// shows at once, a failure or 4 s of silence rolls it back with the toast. Offline or an
// unavailable player: controls disabled, a dash. render() builds every element once; update()
// patches them.

import { can, chosenPlayer, clock, playersOf, progressOf } from "../lib/media.js";
import { sourceSpec, sourcesOf } from "../lib/source-sheet.js";
import { playerSpec } from "../lib/player-sheet.js";
import { STYLE as SOUND_STYLE, renderSound } from "../lib/sound-panel.js";
import { STYLE as HEARING_STYLE, renderHearing } from "../lib/hearing-panel.js";
import { STYLE as WEEK_STYLE, renderWeek } from "../lib/week-view.js";
import { STYLE as LYRICS_STYLE, renderLyrics } from "../lib/lyrics-view.js";
import { STRIP_STYLE, renderStrip, showOnScreen } from "../lib/screen-strip.js";
import { formatLine, formatOf } from "../lib/track-sheet.js";
import { allowance, evenings, helperIds, listeningWeek, loadStats, mediaScreenOf, peakToday, statisticIds } from "../lib/listening.js";
import { loadLyrics, trackKey, trackOf, translateLyrics } from "../lib/lyrics.js";
import { positionNow } from "../lib/media-screen/lyrics.js";
import { logoFor, sourceName } from "../lib/media-screen/source.js";
import { STYLE as STREAM_STYLE, hasTrackSound, renderTrackSound } from "../lib/track-sound.js";
import { reportError } from "../lib/report.js";
import { GONE, operable, el, number, percent, setArt, setAttr, setLine, setText } from "../lib/page-kit.js";

const DIRECTION_PX = 8;   // movement before a gesture on the strip is a drag or a scroll
const KEY_STEP = 5;       // percent per arrow key
const TICK_MS = 250;            // the progress and the lyrics' current line
const TABS = ["media", "lyrics", "room", "sound", "week"];
const ON_SCREEN = { lyrics: "lyrics", room: "room", sound: "sound", week: "listening" };   // a view's counterpart on the screen
const VOLUME_STEP = 2;          // percent per - or + of the compact row
const STATS_MS = 10 * 60000;    // statistics are hourly: read again every ten minutes
const SWIPE_PX = 60;
const SWIPE_RATIO = 1.5;

const STYLE = `
  .media .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 0 4px 8px; }
  .media .top b { font-size: 24px; font-weight: 650; letter-spacing: -.4px; }
  .media .pick { min-width: 44px; min-height: 44px; margin: 0; padding: 0 10px; border: 0; border-radius: 12px;
                 background: none; color: var(--mut); font: inherit; font-size: 13px; text-align: right;
                 display: flex; align-items: center; gap: 2px; cursor: pointer; overflow-wrap: break-word; --mdc-icon-size: 18px; }
  .media .ends { display: flex; align-items: center; gap: 2px; min-width: 0; }
  /* Under 330 px (a small phone with larger text) the area's name does not fit beside the title:
     the chevron stays, the name is the button's label and the sheet lists every area by name. */
  @media (max-width: 330px) { .media .pick .name { display: none; } }
  .media .power { flex: 0 0 auto; width: 44px; height: 44px; margin: 0; padding: 0; border: 1px solid var(--line);
                  border-radius: 50%; background: var(--card); color: var(--mut); cursor: pointer;
                  display: flex; align-items: center; justify-content: center; --mdc-icon-size: 22px; }
  .media .power[aria-pressed="true"] { color: var(--acc); border-color: var(--acc); }
  .media .power[hidden] { display: none; }
  .media .power:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
  .media .pick.single { cursor: default; }
  .media .pick.single ha-icon { display: none; }
  .media .seg { display: flex; gap: 2px; margin: 0 0 14px; padding: 3px; border-radius: 12px; background: var(--chip); }
  .media .seg button { flex: 1; min-width: 44px; min-height: 44px; margin: 0; padding: 0 4px; border: 0; border-radius: 9px;
                       background: none; color: var(--fg); font: inherit; font-size: 13px; cursor: pointer; }
  .media .seg button[aria-pressed="true"] { background: var(--card); font-weight: 600; box-shadow: 0 1px 3px rgba(0, 0, 0, .1); }
  .media .player { padding: 0 6px; }
  .media .player.muted .art, .media .player.muted .meta { opacity: .55; }
  /* The artwork gives way to the controls: on a phone every common control (transport, volume,
     mute) stays on the first screen; it is as wide as the column only where the height allows it
     (470 px: the rows under it, the bar and the margins), never under 160 px. */
  .media .art { box-sizing: border-box; display: block; aspect-ratio: 1; margin: 0 auto;
                width: min(100%, 420px, max(160px, calc(100dvh - var(--kiosk-header-height, var(--header-height, 56px)) - 470px)));
                padding: 0; border: 0; border-radius: 20px; overflow: hidden; position: relative; cursor: pointer;
                background: var(--chip); color: var(--mut); box-shadow: 0 10px 30px rgba(0, 0, 0, .2); --mdc-icon-size: 72px; }
  .media .art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .media .art ha-icon { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
  .media .meta { margin-top: 14px; display: flex; align-items: flex-start; gap: 10px; }
  .media .meta .info { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  /* A short, wide screen (a phone in landscape): the artwork on the left, no taller than the room
     between the header and the bar, the rest beside it. */
  @media (orientation: landscape) and (max-height: 560px) {
    .media .player { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 20px; align-items: start; }
    .media .player > * { grid-column: 2; }
    .media .player > .art { grid-column: 1; grid-row: 1 / span 8; width: min(40vw, calc(100dvh - 200px)); max-width: none; }
    .media .player > .meta { margin-top: 0; }
  }
  .media .title { font-size: 19px; font-weight: 600; }
  .media .artist { font-size: 14px; color: var(--mut); margin-top: 2px; }
  .media .album { font-size: 12.5px; color: var(--mut); margin-top: 2px; }
  .media .prog { margin-top: 12px; }
  .media .prog .bar { display: block; height: 5px; border-radius: 3px; background: var(--line); overflow: hidden; }
  .media .prog .bar i { display: block; height: 100%; width: 0; background: var(--fg); border-radius: 3px; }
  .media .prog .times { display: flex; justify-content: space-between; margin-top: 4px; font-size: 11.5px; color: var(--mut);
                        font-variant-numeric: tabular-nums; }
  .media .transport { display: flex; justify-content: space-around; align-items: center; margin: 12px 0 8px; }
  .media .cb { width: 52px; height: 52px; margin: 0; padding: 0; border: 0; border-radius: 50%; background: none;
               color: var(--fg); display: flex; align-items: center; justify-content: center; cursor: pointer; --mdc-icon-size: 30px; }
  .media .cb.play { width: 64px; height: 64px; background: var(--fg); color: var(--bg); --mdc-icon-size: 34px; }
  .media .cb:disabled, .media .mute:disabled { opacity: .4; cursor: default; }
  .media .volume { display: flex; align-items: center; gap: 8px; }
  .media .vol { position: relative; flex: 1; min-width: 0; height: 44px; border-radius: 12px; background: var(--chip);
                overflow: hidden; cursor: ew-resize; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
  .media .vol i { display: block; height: 100%; width: 0; background: var(--acc);
                  background: color-mix(in srgb, var(--acc) 55%, var(--card)); }
  .media .vol span { position: absolute; left: 12px; top: 0; bottom: 0; display: flex; align-items: center;
                     font-size: 13px; font-weight: 600; }
  .media .vol[aria-disabled="true"] { opacity: .5; cursor: default; }
  .media .vol:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
  .media .mute { flex: 0 0 auto; width: 44px; height: 44px; margin: 0; padding: 0; border: 0; border-radius: 12px;
                 background: var(--chip); color: var(--fg); display: flex; align-items: center; justify-content: center;
                 cursor: pointer; --mdc-icon-size: 22px; }
  /* The input, beside what plays: a compact chip, its label said by aria-label. */
  .media .input { box-sizing: border-box; flex: 0 1 auto; max-width: 48%; min-height: 44px; margin: 0; padding: 0 8px 0 10px;
                  display: flex; align-items: center; gap: 4px; border: 1px solid var(--line); border-radius: 22px;
                  background: var(--card); color: var(--fg); font: inherit; font-size: 13px; text-align: left;
                  cursor: pointer; --mdc-icon-size: 18px; }
  .media .input .k { display: none; }
  .media .input .v { min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
  .media .input ha-icon { flex: 0 0 auto; color: var(--mut); }
  .media .src { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 4px 12px;
                margin-top: 6px; font-size: 12.5px; color: var(--mut); overflow-wrap: anywhere; }
  .media .src .line { min-width: 0; }
  .media .level { min-width: 44px; min-height: 44px; margin: 0; padding: 0 4px; border: 0; background: none;
                  color: var(--mut); font: inherit; font-size: 12.5px; cursor: pointer; }
  .media .none { color: var(--mut); font-size: 15px; margin: 32px 0; text-align: center; }
  .media .act { flex: 0 0 auto; width: 44px; height: 44px; margin: 0; padding: 0; border: 0; border-radius: 12px; background: none;
                color: var(--acc); cursor: pointer; display: flex; align-items: center; justify-content: center; --mdc-icon-size: 22px; }
  .media .act[aria-pressed="false"] { color: var(--mut); }
  .media .act[hidden] { display: none; }
  .media .fmt { display: flex; justify-content: space-between; align-items: center; gap: 8px; width: 100%; min-height: 44px;
                margin: 4px 0 0; padding: 0; border: 0; background: none; color: var(--fg); font: inherit; font-size: 13.5px;
                text-align: left; cursor: pointer; overflow-wrap: anywhere; --mdc-icon-size: 18px; }
  .media .fmt ha-icon { flex: 0 0 auto; color: var(--mut); }
  /* The compact player row of Lyrics, Sound and Week. */
  .media .compact { display: flex; align-items: center; gap: 10px; margin: 0 0 6px; padding: 8px; border-radius: 16px;
                    background: var(--card); border: 1px solid var(--line); }
  .media .compact .thumb { flex: 0 0 auto; position: relative; width: 48px; height: 48px; border-radius: 10px; overflow: hidden;
                           background: var(--chip); color: var(--mut); --mdc-icon-size: 24px; }
  .media .compact .thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .media .compact .thumb ha-icon { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
  .media .compact .ti { flex: 1; min-width: 0; overflow-wrap: break-word; }
  .media .compact .ti b { display: block; font-size: 14.5px; font-weight: 650; }
  .media .compact .ti small { display: block; font-size: 12.5px; color: var(--mut); }
  .media .compact .cp { flex: 0 0 auto; width: 48px; height: 48px; margin: 0; padding: 0; border: 0; border-radius: 50%;
                        background: var(--chip); color: var(--fg); display: flex; align-items: center; justify-content: center;
                        cursor: pointer; --mdc-icon-size: 26px; }
  .media .compact .cv { flex: 0 0 auto; display: flex; align-items: center; }
  .media .compact .cv button { width: 44px; height: 44px; margin: 0; padding: 0; border: 0; background: none; color: var(--fg);
                               cursor: pointer; display: flex; align-items: center; justify-content: center; --mdc-icon-size: 20px; }
  .media .compact .cv span { min-width: 24px; text-align: center; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .media .compact button:disabled { opacity: .4; cursor: default; }
  .media .compact[hidden], .media .views > [hidden] { display: none; }
  /* Under 360 px the compact row keeps its controls and lets the words wrap under the artwork. */
  @media (max-width: 359px) { .media .compact { flex-wrap: wrap; } .media .compact .ti { flex-basis: calc(100% - 58px); } }
  .media [hidden] { display: none; }
  .media button:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
${SOUND_STYLE}
${HEARING_STYLE}
${STREAM_STYLE}
${WEEK_STYLE}
${LYRICS_STYLE}
${STRIP_STYLE}
`;

const GLYPH = { previous: "mdi:skip-previous", next: "mdi:skip-next" };

export function render(ctx) {
  const root = el("section", "media");
  root.innerHTML = `<style>${STYLE}</style>
    <div class="top"><b></b><span class="ends"><button class="pick" type="button"><span class="name"></span><ha-icon icon="mdi:chevron-down"></ha-icon></button><button class="power" type="button" hidden><ha-icon icon="mdi:power"></ha-icon></button><button class="act translate" type="button" hidden><ha-icon icon="mdi:translate"></ha-icon></button><button class="act onscreen" type="button" hidden><ha-icon icon="mdi:monitor"></ha-icon></button></span></div>
    <div class="seg" role="group" hidden>
      ${TABS.map((tab) => `<button type="button" data-tab="${tab}" aria-pressed="false"></button>`).join("")}
    </div>
    <div class="compact" hidden><span class="thumb"><ha-icon icon="mdi:music"></ha-icon><img alt="" hidden></span><div class="ti"><b></b><small></small></div><button class="cp" type="button"><ha-icon icon="mdi:play"></ha-icon></button><span class="cv"><button class="vdown" type="button"><ha-icon icon="mdi:minus"></ha-icon></button><span></span><button class="vup" type="button"><ha-icon icon="mdi:plus"></ha-icon></button></span></div>
    <div class="views">
    <div class="player">
      <button class="art" type="button"><ha-icon icon="mdi:music"></ha-icon><img alt="" hidden></button>
      <div class="meta"><div class="info"><div class="title"></div><div class="artist"></div><div class="album"></div></div><button class="input" type="button" hidden><ha-icon icon="mdi:import"></ha-icon><span class="k"></span><span class="v"></span><ha-icon icon="mdi:chevron-down"></ha-icon></button></div>
      <button class="fmt" type="button" hidden><span></span><ha-icon icon="mdi:chevron-right"></ha-icon></button>
      <div class="prog" hidden><span class="bar"><i></i></span><div class="times"><span class="pos"></span><span class="dur"></span></div></div>
      <div class="transport">
        <button class="cb previous" type="button" data-action="previous"><ha-icon icon="${GLYPH.previous}"></ha-icon></button>
        <button class="cb play" type="button" data-action="play"><ha-icon icon="mdi:play"></ha-icon></button>
        <button class="cb next" type="button" data-action="next"><ha-icon icon="${GLYPH.next}"></ha-icon></button>
      </div>
      <div class="volume">
        <button class="mute" type="button"><ha-icon icon="mdi:volume-high"></ha-icon></button>
        <div class="vol" role="slider" tabindex="0" data-drag aria-valuemin="0" aria-valuemax="100"><i></i><span></span></div>
      </div>
      <div class="src"><span class="line"></span><button class="level" type="button" hidden></button></div>
    </div>
    </div>
    <p class="none" hidden></p>`;
  const q = (sel) => root.querySelector(sel);
  const parts = {
    ctx, picked: undefined, tab: "media", preview: null, gesture: null, now: () => Date.now(), timer: null,
    title: q(".top b"), pick: q(".pick"), power: q(".power"), seg: q(".seg"), player: q(".player"), none: q(".none"),
    art: q(".art"), img: q(".art img"), prog: q(".prog"), bar: q(".prog .bar i"), pos: q(".pos"), dur: q(".dur"),
    play: q(".play"), previous: q(".previous"), next: q(".next"), mute: q(".mute"), vol: q(".vol"),
    volume: q(".volume"), line: q(".src .line"), level: q(".level"), input: q(".input"),
    compact: q(".compact"), views: q(".views"), fmt: q(".fmt"), translate: q(".translate"), onscreen: q(".onscreen"),
    fetch: globalThis.fetch?.bind(globalThis), stats: null, statsAt: 0, statsFor: "", lyrics: null, translation: null,
  };
  root._media = parts;

  parts.pick.addEventListener("click", () => {
    const { ctx: now } = parts;
    if (playersOf(now.config, now.hass).length < 2) return;
    now.openSheet?.(playerSpec(now, playerOf(parts, now)?.id, (id) => pickPlayer(root, id)));
  });
  for (const button of parts.seg.querySelectorAll("button")) {
    button.addEventListener("click", () => {
      parts.tab = button.dataset.tab;
      update(root, parts.ctx);
    });
  }
  parts.art.addEventListener("click", () => {
    const id = playerOf(parts, parts.ctx)?.id;
    if (!id) return;
    // As Home Assistant's own fireEvent: an Event with a detail property.
    const event = new Event("hass-more-info", { bubbles: true, composed: true });
    event.detail = { entityId: id };
    root.dispatchEvent(event);
  });
  for (const action of ["previous", "play", "next"]) parts[action].addEventListener("click", () => transport(root, action));
  parts.mute.addEventListener("click", () => toggleMute(root));
  parts.power.addEventListener("click", () => togglePower(root));
  parts.input.addEventListener("click", () => {
    const player = live(parts);
    if (!player || sourcesOf(player.state).length === 0) return;
    parts.ctx.openSheet?.(sourceSpec(parts.ctx, player.id, (source) => {
      parts.ctx.closeSheet?.();
      pickSource(root, source);
    }));
  });
  parts.level.addEventListener("click", () => {
    const sound = parts.ctx.config?.sound;
    if (sound?.level) parts.ctx.openSheet?.({ kind: "trend", entity: sound.level, title: parts.ctx.t("card.pocket.media.level"), digits: 1 });
  });
  wireVolume(root, parts);
  wireCompact(root, parts);
  parts.fmt.addEventListener("click", () => {
    const screen = mediaScreenOf(parts.ctx.hass);
    if (screen) parts.ctx.openSheet?.({ kind: "track", prefix: screen.prefix, title: parts.ctx.t("card.pocket.track.title") });
  });
  parts.translate.addEventListener("click", () => {
    const on = !parts.translateOn;
    parts.translatePick = on;   // shown at once; the person's settings follow
    update(root, parts.ctx);
    Promise.resolve(parts.ctx.saveSettings?.({ lyricsTranslate: on })).catch(() => {
      parts.translatePick = undefined;
      reportError(root, "card.pocket.settings.error");
      if (root.isConnected) update(root, parts.ctx);
    });
  });
  parts.onscreen.addEventListener("click", () => {
    const screen = mediaScreenOf(parts.ctx.hass);
    if (screen && ON_SCREEN[parts.tab]) showOnScreen(root, parts.ctx, screen, ON_SCREEN[parts.tab]);
  });

  parts.strip = renderStrip(ctx);
  parts.player.append(parts.strip.el);
  parts.lyricsView = renderLyrics(ctx, { seek: (seconds) => seek(root, seconds) });
  parts.soundView = el("div", "soundview");
  parts.stream = renderTrackSound(ctx);
  parts.soundView.append(parts.stream.el);
  if (ctx.config?.sound) {
    parts.sound = renderSound(ctx);
    parts.soundView.append(parts.sound.el);
  }
  parts.hearing = renderHearing(ctx);
  parts.week = renderWeek(ctx);
  parts.views.append(parts.lyricsView.el, parts.hearing.el, parts.soundView, parts.week.el);
  swipeBetweenViews(root, parts);

  update(root, ctx);
  return root;
}

export function update(root, ctx) {
  const parts = root._media;
  parts.ctx = ctx;
  setText(parts.title, ctx.t("card.pocket.media.title"));
  const players = playersOf(ctx.config, ctx.hass);
  const chosen = playerOf(parts, ctx);
  parts.pick.hidden = !chosen;
  parts.pick.classList.toggle("single", players.length < 2);
  if (chosen) {
    // With one player its area names it; with several (an area may have more than one) its own name.
    const name = players.length < 2 ? chosen.room.name
      : ctx.hass?.states?.[chosen.id]?.attributes?.friendly_name || chosen.room.name;
    setText(parts.pick.querySelector(".name"), name);
    setAttr(parts.pick, "aria-label", players.length < 2 ? name : ctx.t("card.pocket.media.picker_of", { name }));
  }

  const screen = mediaScreenOf(ctx.hass);
  const listening = screen?.listening ?? {};
  const state = chosen ? ctx.hass?.states?.[chosen.id] : undefined;
  const plays = !!state && ["playing", "paused"].includes(state.state);
  const track = plays ? trackOf(state) : null;
  // As the media screen: Lyrics while something plays (also to say there are none), Room with the room's
  // level or the allowance, Sound with the stream's sensors or audio-sensor's meter.
  const has = {
    media: true, lyrics: plays,
    room: !!listening.hearing_week || !!listening.room_level,
    sound: !!parts.sound || hasTrackSound(ctx.hass, listening),
    week: !!listening.hours_week || Object.keys(listening.sources ?? {}).length > 0,
  };
  parts.available = TABS.filter((tab) => has[tab]);
  // A view whose data went (the track stopped) gives way to Media.
  const tab = parts.available.includes(parts.tab) ? parts.tab : "media";
  parts.shown = tab;
  parts.seg.hidden = parts.available.length < 2;
  setAttr(parts.seg, "aria-label", ctx.t("card.pocket.media.tab.label"));
  for (const button of parts.seg.querySelectorAll("button")) {
    button.hidden = !has[button.dataset.tab];
    setText(button, ctx.t(`card.pocket.media.tab.${button.dataset.tab}`));
    setAttr(button, "aria-pressed", String(button.dataset.tab === tab));
  }

  // The title row: the player and its power on Media; elsewhere the view's own actions.
  if (tab !== "media") parts.pick.hidden = true;
  const translator = translatorOf(ctx);
  const lyricsFound = parts.lyrics?.key === (track ? trackKey(track) : null) && parts.lyrics?.state?.status === "found";
  if (parts.translatePick !== undefined && ctx.settings?.lyricsTranslate === parts.translatePick) parts.translatePick = undefined;
  parts.translateOn = parts.translatePick ?? ctx.settings?.lyricsTranslate ?? false;
  parts.translate.hidden = tab !== "lyrics" || !translator || !lyricsFound || parts.translation?.status === "same";
  setAttr(parts.translate, "aria-pressed", String(!!parts.translateOn));
  setAttr(parts.translate, "aria-label", ctx.t("card.pocket.lyrics.translate"));
  const target = ON_SCREEN[tab];
  parts.onscreen.hidden = !screen || !target || !screen.views.includes(target) || !ctx.hass?.states?.[helperIds(screen.prefix).view];
  setAttr(parts.onscreen, "aria-label", ctx.t("card.pocket.screen.show"));

  parts.none.hidden = tab !== "media" || !!chosen;
  setText(parts.none, ctx.t("card.pocket.media.none"));
  parts.player.hidden = tab !== "media" || !chosen;
  if (chosen) updatePlayer(parts, ctx, chosen);
  if (tab !== "media") parts.power.hidden = true;
  parts.compact.hidden = tab === "media" || !chosen;
  if (!parts.compact.hidden) updateCompact(parts, ctx, chosen);

  // Media: the format line and the strip.
  const info = screen && chosen && listening.media_player === chosen.id ? formatOf(ctx.hass, listening) : null;
  const line = info && state?.state !== "off" ? formatLine(ctx, info) : "";
  parts.fmt.hidden = !line;
  setText(parts.fmt.querySelector("span"), line);
  setAttr(parts.fmt, "aria-label", ctx.t("card.pocket.track.open", { line }));
  parts.strip.update(ctx, screen);

  parts.lyricsView.el.hidden = tab !== "lyrics";
  parts.soundView.hidden = tab !== "sound";
  parts.hearing.el.hidden = tab !== "room";
  if (tab === "sound") parts.stream.update(ctx, listening);
  parts.week.el.hidden = tab !== "week";
  if (parts.sound) {
    parts.sound.el.hidden = tab !== "sound";
    // The live meter follows Home Assistant only while it shows.
    if (tab === "sound") parts.sound.update(ctx);
  }
  if (screen && (tab === "room" || tab === "week")) refreshStats(root, parts, listening);
  if (tab === "room") parts.hearing.update(ctx, hearingOf(parts, ctx, listening));
  if (tab === "week") parts.week.update(ctx, screen ? listeningWeek(parts.stats, listening, ctx.hass, new Date(parts.now())) : null);
  if (tab === "lyrics") updateLyrics(root, parts, ctx, { track, plays, translator });
  syncTicker(root, parts);
}

// The progress and the lyrics' current line move while the page is connected, its Media or Lyrics
// view shown and the player playing. The shell keeps the page across a trip to another panel and
// updates it on the way back, so the next update starts the ticker again.
function ticking(root, parts) {
  if (!root.isConnected || !["media", "lyrics"].includes(parts.shown)) return false;
  const chosen = playerOf(parts, parts.ctx);
  const state = chosen ? parts.ctx.hass?.states?.[chosen.id] : undefined;
  if (state?.state !== "playing") return false;
  return parts.shown === "lyrics" ? parts.lyrics?.state?.status === "found" : !!progressOf(state, parts.now());
}

function tick(parts) {
  if (parts.shown === "lyrics") parts.lyricsView.tick(lyricsFrame(parts, parts.ctx));
  else updateProgress(parts, parts.ctx);
}

function syncTicker(root, parts) {
  const want = ticking(root, parts);
  if (want && !parts.timer) {
    parts.timer = setInterval(() => {
      if (ticking(root, parts)) tick(parts);
      else stopTicker(parts);
    }, TICK_MS);
    parts.timer?.unref?.();     // node (the tests): the tick does not hold the process
  } else if (!want && parts.timer) stopTicker(parts);
}

function stopTicker(parts) {
  clearInterval(parts.timer);
  parts.timer = null;
}

// The translator: Settings → Media's choice (the home store; "none" switches it off), else Pocket's
// input `translation`; an ai_task entity Home Assistant has.
export function translatorOf(ctx) {
  const chosen = ctx.home?.media?.translation;
  const id = chosen === "none" ? null : chosen || ctx.config?.translation || null;
  return id && id.startsWith("ai_task.") && ctx.hass?.states?.[id] ? id : null;
}

// --- Lyrics -----------------------------------------------------------------------------------

function lyricsFrame(parts, ctx) {
  const lyrics = parts.lyrics;
  if (!lyrics) return null;
  const chosen = playerOf(parts, ctx);
  const state = chosen ? ctx.hass?.states?.[chosen.id] : undefined;
  const screen = mediaScreenOf(ctx.hass);
  const offset = screen ? Number.parseFloat(ctx.hass?.states?.[helperIds(screen.prefix).lyricsOffset]?.state) : NaN;
  return {
    key: lyrics.key, state: lyrics.state ?? { status: "looking" },
    position: state ? positionNow(state.attributes, state.state, parts.now()) : null,
    offset: Number.isFinite(offset) ? offset : 0,
    canSeek: can(state, "seek") && operable(state) && !ctx.offline,
    translation: parts.translateOn && parts.translation?.key === lyrics.key ? parts.translation : null,
  };
}

// A player that plays something without a title and artist (a TV app) has no lyrics: said at once.
const NO_TRACK = { key: "no-track", state: { status: "none", lines: [] } };

function updateLyrics(root, parts, ctx, { track, plays, translator }) {
  if (!track) {
    parts.lyricsView.update(ctx, plays ? NO_TRACK : null);
    return;
  }
  const key = track ? trackKey(track) : null;
  if (key && parts.lyrics?.key !== key) {
    const entry = { key, state: { status: "looking", lines: [] } };
    parts.lyrics = entry;
    parts.translation = null;
    loadLyrics(track, parts.fetch).then((result) => {
      if (parts.lyrics !== entry) return;
      entry.state = result;
      if (root.isConnected) update(root, parts.ctx);
    });
  }
  const lines = parts.lyrics?.state?.lines ?? [];
  if (key && translator && parts.translateOn && parts.lyrics.state.status === "found" && parts.translation?.key !== key) {
    const job = { key, status: "working", lines: [] };
    parts.translation = job;
    translateLyrics(ctx.hass, { entity: translator, track, lines, lang: ctx.lang || "en" }).then((result) => {
      job.status = result.same ? "same" : "done";
      job.lines = result.lines;
    }, () => { job.status = "error"; }).finally(() => {
      if (parts.translation === job && root.isConnected) update(root, parts.ctx);
    });
  }
  parts.lyricsView.update(ctx, key ? lyricsFrame(parts, ctx) : null);
}

function seek(root, seconds) {
  const player = live(root._media);
  if (!player || !can(player.state, "seek")) return;
  send(root, player, "media_seek", { seek_position: Math.round(seconds * 10) / 10 }, { changed: true });
}

// --- Sound and Week: the statistics -------------------------------------------------------------

function refreshStats(root, parts, listening) {
  const ids = statisticIds(listening);
  const key = ids.join(" ");
  const now = parts.now();
  if (!ids.length || (key === parts.statsFor && now - parts.statsAt < STATS_MS)) return;
  parts.statsFor = key;
  parts.statsAt = now;
  Promise.resolve(loadStats(parts.ctx.hass, ids, new Date(now))).then((stats) => {
    parts.stats = stats;
    if (root.isConnected) update(root, parts.ctx);
  }, () => { /* statistics unavailable: the views show what the sensors say */ });
}

function hearingOf(parts, ctx, listening) {
  if (!listening.hearing_week && !listening.room_level) return null;
  const now = new Date(parts.now());
  const dose = listening.hearing_dose && parts.stats?.[listening.hearing_dose];
  const rolling = dose?.length ? allowance(dose, now) : null;
  const weekState = Number.parseFloat(ctx.hass?.states?.[listening.hearing_week]?.state);
  const db = Number.parseFloat(ctx.hass?.states?.[listening.room_level]?.state);
  const level = listening.room_level && parts.stats?.[listening.room_level];
  return {
    now: Number.isFinite(db) ? db : null,
    share: rolling ? rolling.share : Number.isFinite(weekState) ? weekState : null,
    days: rolling?.days ?? [],
    peak: level ? peakToday(level, now) : null,
    evenings: level ? evenings(level, now, 7) : [],
    level: listening.room_level,
  };
}

// The artwork: the player's own, else the home's picture for its app or source (media-screen's
// source_logos, on its listening sensor: a TV app has no cover), as the media screen shows it.
function artOf(ctx, state) {
  const a = state?.attributes ?? {};
  if (a.entity_picture) return a.entity_picture;
  const logos = mediaScreenOf(ctx.hass)?.listening?.logos;
  return logoFor(logos, a.app_name, a.media_title, sourceName(a.source)) || undefined;
}

// What plays: the title, else, while something plays, its app or source ("TV"), else nothing playing.
function titleOf(ctx, state) {
  const a = state?.attributes ?? {};
  if (a.media_title) return a.media_title;
  const plays = ["playing", "paused"].includes(state?.state);
  return (plays && (a.app_name || sourceName(a.source))) || ctx.t("card.pocket.home.nothing_playing");
}

// --- The compact player row -----------------------------------------------------------------------

function wireCompact(root, parts) {
  parts.compact.querySelector(".cp").addEventListener("click", () => transport(root, "play"));
  parts.compact.querySelector(".vdown").addEventListener("click", () => stepVolume(root, -VOLUME_STEP));
  parts.compact.querySelector(".vup").addEventListener("click", () => stepVolume(root, VOLUME_STEP));
}

function stepVolume(root, step) {
  const player = live(root._media);
  if (!player) return;
  sendVolume(root, (volumeOf(player.state) ?? 0) + step);
}

function updateCompact(parts, ctx, chosen) {
  const row = parts.compact;
  const state = ctx.hass?.states?.[chosen.id];
  const gone = !state || GONE.has(state.state);
  const a = gone ? {} : state.attributes ?? {};
  const disabled = !operable(state) || !!ctx.offline;
  setArt(row.querySelector("img"), row.querySelector(".thumb ha-icon"), artOf(ctx, state));
  setText(row.querySelector(".ti b"), gone ? ctx.t("card.pocket.format.none") : titleOf(ctx, state));
  setText(row.querySelector(".ti small"), a.media_artist || a.media_album_artist || "");
  const play = row.querySelector(".cp");
  const isPlaying = state?.state === "playing";
  play.hidden = a.supported_features != null && !can(state, "play") && !can(state, "pause");
  play.disabled = disabled;
  setAttr(play, "aria-label", ctx.t(isPlaying ? "card.pocket.home.pause" : "card.pocket.home.play"));
  setAttr(play.querySelector("ha-icon"), "icon", isPlaying ? "mdi:pause" : "mdi:play");
  const cv = row.querySelector(".cv");
  cv.hidden = !can(state, "volume_set");
  const value = volumeOf(state);
  setText(cv.querySelector("span"), value == null ? ctx.t("card.pocket.format.none") : number(ctx, value, 0));
  for (const [sel, key] of [[".vdown", "card.pocket.media.volume_down"], [".vup", "card.pocket.media.volume_up"]]) {
    const button = cv.querySelector(sel);
    button.disabled = disabled;
    setAttr(button, "aria-label", ctx.t(key, { value: value == null ? ctx.t("card.pocket.format.none") : percent(ctx, value) }));
  }
}

// --- Swipes between the views ---------------------------------------------------------------------

// A sideways swipe anywhere on the page but a control that drags (the volume strip, data-drag) goes to
// the next view (left) or the one before; decided after a few pixels, as the area page does.
function swipeBetweenViews(root, parts) {
  let swipe = null;
  let swallow = false;
  root.addEventListener("pointerdown", (e) => {
    swallow = false;
    swipe = null;
    if ((e.button != null && e.button !== 0) || ownsDrag(e, root)) return;
    swipe = { x: e.clientX, y: e.clientY, mode: "pending" };
  });
  root.addEventListener("pointermove", (e) => {
    if (!swipe || swipe.mode !== "pending") return;
    const dx = Math.abs(e.clientX - swipe.x);
    const dy = Math.abs(e.clientY - swipe.y);
    if (dx < DIRECTION_PX && dy < DIRECTION_PX) return;
    swipe.mode = dx > dy ? "swipe" : "scroll";
  });
  root.addEventListener("pointerup", (e) => {
    const g = swipe;
    swipe = null;
    if (!g || g.mode === "scroll") return;
    const dx = e.clientX - g.x;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < SWIPE_RATIO * Math.abs(e.clientY - g.y)) return;
    swallow = true;
    const list = parts.available ?? ["media"];
    const next = list[list.indexOf(parts.shown) + (dx < 0 ? 1 : -1)];
    if (next) {
      parts.tab = next;
      update(root, parts.ctx);
    }
  });
  root.addEventListener("pointercancel", () => { swipe = null; });
  root.addEventListener("click", (e) => {
    if (!swallow) return;
    swallow = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);
}

function ownsDrag(e, root) {
  for (const node of e.composedPath?.() ?? []) {
    if (node === root) return false;
    if (node.hasAttribute?.("data-drag")) return true;
  }
  return false;
}

const playerOf = (parts, ctx) =>
  chosenPlayer({ config: ctx.config, settings: ctx.settings, routeId: ctx.routeId, picked: parts.picked, hass: ctx.hass });

// A pick in the sheet: shown at once, remembered for the person, the sheet closed. A save that
// fails says so and keeps the pick on this page.
function pickPlayer(root, id) {
  const parts = root._media;
  parts.picked = id;
  parts.ctx.closeSheet?.();
  update(root, parts.ctx);
  Promise.resolve(parts.ctx.saveSettings?.({ mediaPlayer: id }))
    .catch(() => reportError(root, "card.pocket.settings.error"));
}

// The player's state, or undefined while it cannot be controlled (missing, unavailable, offline).
function live(parts, ctx = parts.ctx) {
  const id = playerOf(parts, ctx)?.id;
  const state = id ? ctx.hass?.states?.[id] : undefined;
  if (ctx.offline || !operable(state) || !ctx.hass?.callService) return undefined;
  return { id, state };
}

function send(root, player, service, data, expect) {
  const { hass, optimistic } = root._media.ctx;
  optimistic.send(root, hass, { domain: "media_player", service, data: { entity_id: player.id, ...data },
    errorKey: "card.pocket.error.media", expect: { [player.id]: expect } });
}

function transport(root, action) {
  const player = live(root._media);
  if (!player) return;
  if (action === "play") {
    send(root, player, "media_play_pause", {}, { state: player.state.state === "playing" ? "paused" : "playing" });
  } else {
    // What the next track is cannot be known: the call waits for any new state of the player.
    send(root, player, action === "next" ? "media_next_track" : "media_previous_track", {}, { changed: true });
  }
}

// Off turns on; any other state turns off. What "on" becomes (idle, on, playing) is the player's:
// turning on waits for any new state.
function togglePower(root) {
  const player = live(root._media);
  if (!player) return;
  if (player.state.state === "off") {
    if (can(player.state, "turn_on")) send(root, player, "turn_on", {}, { changed: true });
  } else if (can(player.state, "turn_off")) send(root, player, "turn_off", {}, { state: "off" });
}

function pickSource(root, source) {
  const player = live(root._media);
  if (!player || !sourcesOf(player.state).includes(source)) return;
  send(root, player, "select_source", { source }, { attributes: { source } });
}

function toggleMute(root) {
  const player = live(root._media);
  if (!player || !can(player.state, "volume_mute")) return;
  const muted = !player.state.attributes?.is_volume_muted;
  send(root, player, "volume_mute", { is_volume_muted: muted }, { attributes: { is_volume_muted: muted } });
}

function sendVolume(root, pct) {
  const player = live(root._media);
  if (!player || !can(player.state, "volume_set")) return;
  const level = Math.round(Math.min(100, Math.max(0, pct))) / 100;
  send(root, player, "volume_set", { volume_level: level }, { attributes: { volume_level: level } });
}

const volumeOf = (state) => {
  const level = Number(state?.attributes?.volume_level);
  return Number.isFinite(level) ? Math.round(level * 100) : null;
};

function percentAt(parts, x) {
  const rect = parts.vol.getBoundingClientRect();
  if (!rect.width) return volumeOf(live(parts)?.state) ?? 0;
  return Math.min(100, Math.max(0, Math.round((x - rect.left) / rect.width * 100)));
}

// The volume strip's own gesture: a horizontal drag previews the level and sends it on release,
// a tap sends that point, a vertical move is left to the page's scroll.
function wireVolume(root, parts) {
  const vol = parts.vol;
  const end = () => {
    parts.gesture = null;
    if (parts.preview != null) {
      parts.preview = null;
      updateVolume(parts, parts.ctx);
    }
  };
  vol.addEventListener("pointerdown", (e) => {
    if (e.button != null && e.button !== 0) return;
    parts.gesture = live(parts) ? { x: e.clientX, y: e.clientY, mode: "pending", pointerId: e.pointerId } : null;
  });
  vol.addEventListener("pointermove", (e) => {
    const g = parts.gesture;
    if (!g || g.mode === "cancel") return;
    if (g.mode === "pending") {
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (Math.abs(dx) < DIRECTION_PX && Math.abs(dy) < DIRECTION_PX) return;
      if (Math.abs(dx) <= Math.abs(dy)) {
        g.mode = "cancel";
        return;
      }
      g.mode = "drag";
      try { vol.setPointerCapture?.(g.pointerId); } catch { /* the pointer may already be gone */ }
    }
    parts.preview = percentAt(parts, e.clientX);
    updateVolume(parts, parts.ctx);
  });
  vol.addEventListener("pointerup", (e) => {
    const g = parts.gesture;
    if (g && g.mode !== "cancel") {
      const pct = percentAt(parts, e.clientX);
      parts.preview = null;
      sendVolume(root, pct);
    }
    end();
  });
  vol.addEventListener("pointercancel", end);
  vol.addEventListener("keydown", (e) => {
    const step = { ArrowRight: KEY_STEP, ArrowUp: KEY_STEP, ArrowLeft: -KEY_STEP, ArrowDown: -KEY_STEP }[e.key];
    const player = live(parts);
    if (!step || !player) return;
    e.preventDefault();
    sendVolume(root, (volumeOf(player.state) ?? 0) + step);
  });
}

function updatePlayer(parts, ctx, chosen) {
  const state = ctx.hass?.states?.[chosen.id];
  const gone = !state || GONE.has(state.state);
  const a = gone ? {} : state.attributes ?? {};
  const disabled = !operable(state) || !!ctx.offline;
  parts.player.classList.toggle("muted", gone);

  setArt(parts.img, parts.art.querySelector("ha-icon"), artOf(ctx, state));
  setAttr(parts.art, "aria-label", ctx.t("card.pocket.media.details", { name: a.friendly_name || chosen.room.name }));
  setText(parts.player.querySelector(".title"),
    gone ? ctx.t("card.pocket.format.none") : titleOf(ctx, state));
  setText(parts.player.querySelector(".artist"), a.media_artist || a.media_album_artist || "");
  setText(parts.player.querySelector(".album"), a.media_album_name || "");
  updateProgress(parts, ctx);

  const isPlaying = state?.state === "playing";
  // A player that reports no features at all still gets play-pause, as on Home.
  parts.play.hidden = a.supported_features != null && !can(state, "play") && !can(state, "pause");
  parts.previous.hidden = !can(state, "previous");
  parts.next.hidden = !can(state, "next");
  setAttr(parts.play, "aria-label", ctx.t(isPlaying ? "card.pocket.home.pause" : "card.pocket.home.play"));
  setAttr(parts.play.querySelector("ha-icon"), "icon", isPlaying ? "mdi:pause" : "mdi:play");
  setAttr(parts.previous, "aria-label", ctx.t("card.pocket.media.previous"));
  setAttr(parts.next, "aria-label", ctx.t("card.pocket.media.next"));
  for (const button of [parts.play, parts.previous, parts.next, parts.mute]) button.disabled = disabled;
  const isOff = state?.state === "off";
  parts.power.hidden = gone || !(isOff ? can(state, "turn_on") : can(state, "turn_off"));
  parts.power.disabled = !!ctx.offline;
  setAttr(parts.power, "aria-pressed", String(!isOff));
  setAttr(parts.power, "aria-label", ctx.t(isOff ? "card.pocket.media.power_on" : "card.pocket.media.power_off"));

  const muted = !!a.is_volume_muted;
  parts.mute.hidden = !can(state, "volume_mute");
  setAttr(parts.mute, "aria-label", ctx.t(muted ? "card.pocket.media.unmute" : "card.pocket.media.mute"));
  setAttr(parts.mute, "aria-pressed", String(muted));
  setAttr(parts.mute.querySelector("ha-icon"), "icon", muted ? "mdi:volume-off" : "mdi:volume-high");
  parts.vol.hidden = !can(state, "volume_set");
  parts.volume.hidden = parts.vol.hidden && parts.mute.hidden;
  setAttr(parts.vol, "aria-disabled", String(disabled));
  updateVolume(parts, ctx);

  const sources = gone ? [] : sourcesOf(state);
  parts.input.hidden = sources.length === 0;
  parts.input.disabled = disabled;
  setText(parts.input.querySelector(".k"), ctx.t("card.pocket.media.input"));
  setText(parts.input.querySelector(".v"), a.source || ctx.t("card.pocket.format.none"));
  setAttr(parts.input, "aria-label", ctx.t("card.pocket.media.input_of", { name: a.source || ctx.t("card.pocket.format.none") }));
  const line = [];
  if (a.app_name) line.push({ text: a.app_name });
  // The source is on the input button when there is one.
  if (a.source && a.source !== a.app_name && parts.input.hidden) line.push({ text: a.source });
  setLine(parts.line, line);
  const sound = ctx.config?.sound;
  const db = sound?.level ? parseFloat(ctx.hass?.states?.[sound.level]?.state) : NaN;
  parts.level.hidden = !Number.isFinite(db);
  if (Number.isFinite(db)) setText(parts.level, ctx.t("card.pocket.media.level_now", { value: number(ctx, db, 0) }));
}

function updateVolume(parts, ctx) {
  const chosen = playerOf(parts, ctx);
  const state = chosen ? ctx.hass?.states?.[chosen.id] : undefined;
  const value = parts.preview ?? volumeOf(state);
  parts.vol.querySelector("i").style.width = `${value ?? 0}%`;
  const label = ctx.t("card.pocket.media.volume_label");
  const shown = value == null ? ctx.t("card.pocket.format.none") : percent(ctx, value);
  setText(parts.vol.querySelector("span"), ctx.t("card.pocket.media.volume", { value: shown }));
  setAttr(parts.vol, "aria-label", label);
  setAttr(parts.vol, "aria-valuenow", String(value ?? 0));
  setAttr(parts.vol, "aria-valuetext", shown);
}

function updateProgress(parts, ctx) {
  const chosen = playerOf(parts, ctx);
  const state = chosen ? ctx.hass?.states?.[chosen.id] : undefined;
  const progress = state && !GONE.has(state.state) ? progressOf(state, parts.now()) : null;
  parts.prog.hidden = !progress;
  if (!progress) return;
  parts.bar.style.width = `${(progress.position / progress.duration) * 100}%`;
  setText(parts.pos, clock(progress.position));
  setText(parts.dur, clock(progress.duration));
}
