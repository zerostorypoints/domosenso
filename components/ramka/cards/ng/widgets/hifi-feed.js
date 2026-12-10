// HiFiSync's description of the system and the room for the Music page and the Ambient music screen
// (with media.hifisync.enabled). It asks Home Assistant for it as the classic Ramka does
// (websocket `domosenso_frame/lovelace_music`, every 4 s), and turns the parts with
// cards/lib/hifisync-music.js's MusicPlaylist: the whole system 4 s, each part 3 s.
//
// Two ways to turn:
// - `loop: false` (the Ambient music screen): the classic sequence, Now playing 15 s, the system and
//   each part, the room and each speaker, then Now playing again. The screen follows `page`.
// - `loop: true` (the Dashboard's Music page): the view the person chose stays; its parts turn and
//   start again from the whole system or room. `want(page)` sets that view.
//
//   createHifiFeed({player, listeners}, {loop, onChange, now, load}) ->
//     {sync(hass), want(page), step(dir), interact(action, gesture), selectPart(index),
//      get page, get pages, get ready, view(), drawings, destroy()}
// `load` gives the drawings module (default: lib/hifisync-context-drawings.js, loaded on first use).
import { MusicPlaylist, listenersFrom } from "../../lib/hifisync-music.js";

const FETCH_MS = 4000;
const TICK_MS = 150;
const loadDrawings = () => import("../../lib/hifisync-context-drawings.js");

export function createHifiFeed({ player, listeners } = {}, { loop = false, onChange = () => {}, now = Date.now, load = loadDrawings } = {}) {
  const queue = new MusicPlaylist();
  let hass = null, projection = null, timer = null, pending = false, nextFetch = 0, serial = 0, chosen = null;
  // Its getters read the playlist now (Object.assign would copy their values once).
  const feed = {};

  // The chosen view in loop mode, once the description has it.
  const hold = (t) => { if (loop && chosen && queue.pages.includes(chosen)) queue.select(chosen, t); };

  function tick(t) {
    if (!loop) return queue.tick(t);
    queue.resumeAfterHold(t);
    if (queue.roomHold || !queue.deadline || t < queue.deadline || queue.page === "playing") return false;
    queue.begin(queue.focusIndex + 1 >= queue.parts.length ? -1 : queue.focusIndex + 1, t);
    return true;
  }

  function setProjection(p) {
    projection = p && Date.parse(p.validUntil) > now() ? p : null;
    queue.update(projection?.snapshot ?? null, now());
    hold(now());
    onChange();
  }

  async function poll() {
    if (!hass) return;
    const t = now();
    if (projection && Date.parse(projection.validUntil) <= t) setProjection(null);
    if (tick(t)) onChange();
    if (pending || t < nextFetch) return;
    pending = true;
    nextFetch = t + FETCH_MS;
    const mine = serial;
    try {
      const result = await hass.callWS({ type: "domosenso_frame/lovelace_music", entity: player });
      if (mine !== serial) return;
      if (result?.hifisync && !feed.drawings) feed.drawings = await load();
      if (mine === serial) setProjection(result?.hifisync ?? null);
    } catch {
      if (mine === serial) setProjection(null);
    } finally {
      if (mine === serial) pending = false;
    }
  }

  return Object.defineProperties(feed, Object.getOwnPropertyDescriptors({
    drawings: null,
    sync(h) {
      hass = typeof h?.callWS === "function" ? h : null;
      if (!hass) return;
      if (!timer) { timer = setInterval(poll, TICK_MS); poll(); }
    },
    want(page) { chosen = page; hold(now()); onChange(); },
    step(dir) { if (queue.step(dir, now())) onChange(); },
    interact(action, gesture) { queue.interact(action, now(), gesture); },
    selectPart(index) { if (queue.selectDrawingPart(index, now())) onChange(); },
    get page() { return queue.page; },
    get pages() { return queue.pages; },
    // A description is here: the system (and the room) can be drawn.
    get ready() { return !!projection && !!feed.drawings && queue.pages.length > 1; },
    // What HiFiContextView.show draws, for the page on show; null while there is nothing to draw.
    view(locale, states, page = queue.page) {
      if (!feed.ready || page === "playing" || !queue.pages.includes(page) || queue.page !== page) return null;
      const { stale, snapshot: { system, room, revision } } = projection;
      const people = listenersFrom({ listeners }, states);
      return {
        page, locale, parts: queue.drawingParts, turns: queue.parts, focus: queue.focus, room, stale,
        roomKey: queue.room, listeners: people?.people ?? [], listenerCount: people?.count ?? null,
        name: page === "system" ? system?.name : room?.name, rack: system?.rack, revision,
      };
    },
    destroy() {
      clearInterval(timer);
      timer = null;
      serial += 1;
      hass = null;
    },
  }));
}
