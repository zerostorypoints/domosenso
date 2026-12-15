// The media screen deck (SPEC-067, prototype): now playing (the unchanged media-screen-card) and the
// views beside it — Room, Lyrics, Sound, Rhythm, Boomy notes, Room curve, Mood, Listening, Evening, Vinyl — one at a time, chosen or in rotation from
// Home Assistant helpers, in the colours of the current colour scheme. Put it alone in a panel view.
//
//   type: custom:media-screen-deck
//   ...every media-screen-card option...
//   room_level_sensor: sensor.*     # dB at the seat, with statistics (the evenings)
//   peak_sensor: sensor.*           # the audio-sensor's peak, dBFS like level_sensor (dynamics now)
//   codec_sensor, bitrate_sensor: sensor.*
//   tracks_week: sensor.*
//   source_totals: {label: sensor.*}     # hours, total: this week's change per source
//   quality_totals: {label: sensor.*}
//   vinyl_sources: [Analogue 1]          # turntable inputs (the side timer)
//   floorplan_area: living_room          # the screen's room: the Sound map view (SPEC-067 Amendment 2)
//   live_feed: http://screen.local:8124  # the live-sound relay (SPEC-084): live bars and the Rhythm view (SPEC-085)
//   room_source: true                    # with live_feed, the live bars from the room (every board averaged, SPEC-093) while it is fresh
//   display_lag_ms: 0                    # Rhythm and Mood: a beat is drawn this much before it is predicted (a screen's own lag)
//   energy_sensor: sensor.live_sound_energy  # the room's energy in % (attribute brightness 0-1): the Mood view (SPEC-086)
//   evening_strip: false                 # the evening's bands, 8 px, along the bottom of every view but Evening (SPEC-086 §5)
//   boomy_sensor: sensor.live_sound_boomy_notes  # the bass notes the room prolongs: the Boomy notes view (SPEC-088)
//   room_curve_sensor: sensor.live_sound_room_curve  # the bass between boards: the Room curve view (SPEC-090)
//   room_curve_board: aa:bb:cc:dd:ee:12  # the board it shows (default: the farthest from the reference)
//   landscape_sensor: sensor.live_sound_landscape  # the playing track as a picture: the Track landscape view (SPEC-092)
//   spectrum_curve: bands  # with landscape_sensor, Spectrum's track curve: bands (bass, middle, treble lanes; default, A9), bars (loudness, A8), line, none (SPEC-089)
//   track_footer: true                   # the title, artist and progress bar along the music views' foot (SPEC-092 §6)
//
// Helpers (the package): input_select.<prefix>_view, input_boolean.<prefix>_view_<id>,
// input_boolean.<prefix>_rotation, input_number.<prefix>_rotation_s; sensor.<prefix>_hearing_week.
// A swipe left or right on the touch screen goes to the next or previous view: without rotation it
// sets input_select.<prefix>_view, so a phone or a knob sees the same choice.

import { schemeOf } from "./lib/scheme.js";
import "./media-screen-card.js";
import { createT, language } from "./lib/i18n.js";
import { geometry } from "./lib/classes.js";
import { harvest, toLch } from "./lib/harvest.js";
import { roomLevel } from "./lib/levels.js";
import { logoFor, sourceName, macOf, audioSensorMacs, deviceIdOfMac } from "./lib/source.js";
import { SideTimer } from "./lib/vinyl.js";
import { genreTotals } from "./lib/genres.js";
import { genresFromSensor } from "./lib/mood.js";
import { addPoint, mergePoints, pointsFromHistory } from "./lib/trace.js";
import { eveningBands, eveningDate } from "./lib/evening.js";
import { VIEWS, availableViews, offeredViews, emptyReason, chooseView, stepView, idleRotation } from "./lib/rotation.js";
import { weekStart, sumChange, evenings } from "./lib/week.js";
import { viewStyle, modesLead, RoomView, LyricsView, SoundView, ListeningView, GenresView, VinylView, SoundMapView, RhythmView, SpectrumView, KeySpectrumView, BoomyView, RoomCurveView, MoodView, EveningView, TrackLandscapeView, drawBands } from "./media-screen-views.js";
import { boomyData, LiveBoomy, bassOf } from "./lib/boomy.js";
import { roomCurveData, pickBoard, boardNames } from "./lib/room-curve.js";
import { parseSpectrum } from "./lib/levels.js";
import { parseLandscape, landscapeState } from "./lib/landscape.js";
import { levelFigures, SpectrumWindow, LiveBands } from "./lib/window.js";
import { SourceChoice, freshRoom } from "./lib/live-source.js";
import en from "../translations/en.json" with { type: "json" };
import de from "../translations/de.json" with { type: "json" };
import pl from "../translations/pl.json" with { type: "json" };

const t = createT({ en, de, pl });
const nextFrame = (cb) => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(cb) : setTimeout(() => cb(performance.now()), 33));
const WHY_HOLD_MS = 3000;
const LIVE_WHY = new Set(["rhythm", "spectrum", "key_spectrum"]);
const VIEW_OPTIONS = { "Now playing": "now_playing", Lyrics: "lyrics", Room: "room", Sound: "sound", Rhythm: "rhythm", Spectrum: "spectrum", "Track landscape": "track_landscape", "Key spectrum": "key_spectrum", "Boomy notes": "boomy", "Room curve": "room_curve", Mood: "mood", Listening: "listening", Evening: "evening", Genres: "genres", "Sound map": "sound_map", Vinyl: "vinyl" };
// SPEC-067 Amendment 2: the Sound map's helpers' options (English, the helpers' values) to the floor
// plan's map ids and octaves in Hz.
const SOUND_MAP_IDS = { "Sound level": "spl", Loudness: "loudness", "Room effect": "effect", Bass: "bass", Band: "band", Tone: "tone", Live: "live", Modes: "modes" };
// SPEC-087: the Modes map's look helper's options to the floor plan's looks.
const MODES_LOOKS = { Relief: "relief", Water: "water", Wind: "wind" };
const OCTAVE_HZ = { "31.5 Hz": 31.5, "63 Hz": 63, "125 Hz": 125, "250 Hz": 250, "500 Hz": 500, "1 kHz": 1000, "2 kHz": 2000, "4 kHz": 4000, "8 kHz": 8000, "16 kHz": 16000 };
const MAP_FLAG = "input_boolean.audio_sensor_map_watching";
const FIGURES_MS = 15 * 60000;
// SPEC-086 Amendment 1: a track that began this much before the deck saw it is read back from the history.
const HISTORY_GAP_S = 15;
// A position this far back on the same track is a replay or a seek back: the trace starts again.
const REWIND_S = 5;
// The live feed's state moves the map flag only after holding this long (_feedLive).
const FEED_HOLD_MS = 5000;
/** The floor plan card is loaded and takes a host's sound map (SPEC-028 Amendment 10). */
const soundMapReady = () => Array.isArray(globalThis.customElements?.get("floorplan-card")?.soundKeys);
const OPTION_OF = Object.fromEntries(Object.entries(VIEW_OPTIONS).map(([k, v]) => [v, k]));
const SWIPE_PX = 120;
const COLOURS = ["field", "tint", "fill", "ink", "ink2", "ink3", "surface"];

// The floor plan's Live map scheme from the screen's palette (SPEC-067 Amendment 3): the accent is the
// notes' high end, the cover's second colour their low end, or the quiet text when the cover has one hue.
export function liveColours(c) {
  return { ink: c.ink, ink2: c.ink2, ink3: c.ink3, high: c.tint, low: c.fill && c.fill !== c.tint ? c.fill : c.ink3,
    fill: c.fill ?? c.tint, fill_alpha: c.fillAlpha ?? 0.14, field: c.field };
}
const known = (v) => v !== undefined && v !== null && !["unknown", "unavailable", ""].includes(String(v));

// A pale panel (the owner, 2026-12-13): colour_saturation and colour_contrast in %, as one CSS filter on
// the whole deck, the cover included; nothing at 100 or unset.
function boost(c) {
  const sat = Number(c.colour_saturation ?? 100), con = Number(c.colour_contrast ?? 100);
  if (!(sat > 0 && con > 0) || (sat === 100 && con === 100)) return "";
  return ` filter: saturate(${sat / 100}) contrast(${con / 100});`;
}

// Washed-out midtones (the owner, 2026-12-13): colour_gamma in % as the exponent of a tone curve on R, G
// and B (an SVG filter in the shadow root, on .deck); black and white stay. Nothing at 100 or unset.
function toneExponent(c) {
  const g = Number(c.colour_gamma ?? 100);
  return g > 0 && g !== 100 ? g / 100 : null;
}
function toneFilter(c) {
  const e = toneExponent(c);
  if (!e) return "";
  const fn = (ch) => `<feFunc${ch} type="gamma" amplitude="1" exponent="${e}" offset="0"/>`;
  return `<svg width="0" height="0" style="position:absolute"><filter id="ms-tone" color-interpolation-filters="sRGB"><feComponentTransfer>${fn("R")}${fn("G")}${fn("B")}</feComponentTransfer></filter></svg>`;
}

class MediaScreenDeck extends HTMLElement {
  setConfig(config) {
    if (!config || !config.media_player) throw new Error(t(null, "card.no_player"));
    // A changed or removed live_feed closes the feed; _build (now or on attach) opens the new one.
    if (this._feedBase !== (config.live_feed ?? null)) this._closeFeed();
    this._feedBase = config.live_feed ?? null;
    this._cfg = { prefix: "media_screen", class: "bar-1920x720", ...config };
    this._geo = geometry(this._cfg.class);
    this._built = false; this._current = "now_playing"; this._since = Date.now();
    this._side = new SideTimer(); this._stats = {}; this._statsAt = 0;
    this._samples = []; this._rows5 = []; this._rowsAt = 0; this._spec = new SpectrumWindow(10000); this._liveBands = new LiveBands(); this._specState = undefined;
    this._sourceChoice = new SourceChoice(); this._liveSource = null;
    if (this.isConnected) this._build();
  }

  connectedCallback() {
    if (this._cfg && !this._built) this._build();
    if (this._built) this._openFeed();
    if (!this._timer) this._timer = setInterval(() => this._refresh(), 1000);
    if (!this._loop) { this._loop = true; this._last = performance.now(); nextFrame((n) => this._frame(n)); }
  }

  disconnectedCallback() {
    clearInterval(this._timer); this._timer = null; this._loop = false;
    this._closeFeed();
    if (this._mapOn) { this._mapOn = false; this._hass?.callService?.("input_boolean", "turn_off", { entity_id: MAP_FLAG }); }
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._cfg) return;
    if (!this._built) this._build();
    this._card.hass = hass;
    if (Date.now() - this._statsAt > 600000) { this._statsAt = Date.now(); this._loadStats(); }
    this._update();
  }

  getCardSize() { return 8; }

  _t(key, vars) { return t(this._hass, key, vars); }
  _locale() { return { en: "en-GB", de: "de-CH", pl: "pl-PL" }[language(this._hass)]; }
  _state(id) { return id ? this._hass?.states?.[id] : undefined; }
  _value(id) { return this._state(id)?.state; }
  _num(id) { const v = Number.parseFloat(this._value(id)); return Number.isFinite(v) ? v : null; }

  _build() {
    const g = this._geo, c = this._cfg;
    const root = this.shadowRoot || this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>:host { display: block;${boost(c)} } * { box-sizing: border-box; }
.deck { position: relative; width: ${g.width}px; height: ${g.height}px; overflow: hidden; background: var(--field, #000); touch-action: pan-y; user-select: none;${toneExponent(c) ? " filter: url(#ms-tone);" : ""} }
.np { position: absolute; inset: 0; transition: opacity 1.2s ease; }
.np.off { opacity: 0; }
.over { position: absolute; inset: 0; pointer-events: none; z-index: 5; }
.grain { position: absolute; inset: 0; display: none; opacity: 0.09; mix-blend-mode: screen;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.55 0'/></filter><rect width='300' height='300' filter='url(%23n)'/></svg>"); }
.with-grain .grain { display: block; }
.corner { position: absolute; inset: 0; opacity: 0;
  background: radial-gradient(ellipse ${Math.round(1100 * g.height / 720)}px ${Math.round(820 * g.height / 720)}px at 0 0, #000 0%, rgba(0,0,0,0.55) 35%, rgba(0,0,0,0) 100%); }
.light .corner { background: radial-gradient(ellipse ${Math.round(1100 * g.height / 720)}px ${Math.round(820 * g.height / 720)}px at 0 0, #fff 0%, rgba(255,255,255,0.55) 35%, rgba(255,255,255,0) 100%); }
.light .grain { mix-blend-mode: multiply; filter: invert(1); }
${viewStyle(g)}</style>
${toneFilter(c)}<div class="deck"><div class="np"></div><div class="views"></div><div class="over"><div class="grain"></div><div class="corner"></div></div></div>`;
    this._root = root.querySelector(".deck");
    this._card = document.createElement("media-screen-card");
    this._card.setConfig(c);
    root.querySelector(".np").appendChild(this._card);
    this._views = { room: new RoomView(this), lyrics: new LyricsView(this), sound: new SoundView(this), listening: new ListeningView(this), genres: new GenresView(this), vinyl: new VinylView(this) };
    if (c.floorplan_area) this._views.sound_map = new SoundMapView(this);
    // SPEC-085: the Rhythm view reads the live feed's tempo tracker: no feed, no view.
    if (c.live_feed) this._views.rhythm = new RhythmView(this);
    // SPEC-089: Spectrum, the bar's spectrogram beside Rhythm's column, with the same feed.
    if (c.live_feed) this._views.spectrum = new SpectrumView(this);
    // SPEC-088: the Boomy notes view reads live-sound's ranking: no sensor named, no view.
    if (c.boomy_sensor) this._views.boomy = new BoomyView(this);
    // SPEC-090: the Room curve view reads live-sound's curves between boards: no sensor named, no view.
    if (c.room_curve_sensor) this._views.room_curve = new RoomCurveView(this);
    // SPEC-092: the Track landscape reads live-sound's landscape: no sensor named, no view.
    if (c.landscape_sensor) this._views.track_landscape = new TrackLandscapeView(this);
    // SPEC-089 Amendment 14: Key spectrum, Spectrum with the track's key, needs both the feed and the landscape.
    if (c.live_feed && c.landscape_sensor) this._views.key_spectrum = new KeySpectrumView(this);
    this._plan = null; this._planKey = null;
    const holder = root.querySelector(".views");
    for (const v of Object.values(this._views)) holder.appendChild(v.el);
    this._moodView();
    this._eveningView();
    // SPEC-086 §5: the evening strip, over the views (not in one: no view's layout moves); only with its option.
    this._strip = null;
    if (c.evening_strip === true) {
      this._strip = document.createElement("div"); this._strip.className = "estrip bands";
      root.querySelector(".views").after(this._strip);
    }
    // a sideways swipe: the next (to the left) or previous view
    this._root.addEventListener("pointerdown", (e) => { this._down = { x: e.clientX, y: e.clientY }; });
    this._root.addEventListener("pointerup", (e) => {
      const d = this._down; this._down = null;
      if (!d) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > 2 * Math.abs(dy)) this.swipe(dx < 0 ? 1 : -1);
    });
    this._built = true;
    this._openFeed();
  }

  // SPEC-084: the live feed from the relay (components do not import each other: the relay serves its
  // own client). A failed import (no relay yet: the kiosk often boots first) leaves the deck on Home
  // Assistant and is tried again with back-off 0.5 s doubling to 8 s while the deck is on the page;
  // from the second try the URL carries `?r=<n>`, since a browser keeps a failed module import's
  // result for its URL.
  _openFeed() {
    const base = String(this._cfg?.live_feed ?? "").replace(/\/+$/, "");
    if (!base || this._feed !== undefined) return;
    this._feed = null;
    const token = this._feedToken = {};
    this._tryFeed(base, token, 0);
  }

  // Forget a pending open that nobody wants any more, so connectedCallback opens again.
  _forgetOpen(token) {
    if (this._feedToken !== token) return;
    this._feed = undefined; this._feedToken = null;
  }

  async _tryFeed(base, token, n) {
    try {
      // The test hook `_importer` stands in for the browser's dynamic import.
      const load = this._importer ?? ((url) => import(/* @vite-ignore */ url));
      const feed = await (await load(`${base}/client.js${n ? `?r=${n}` : ""}`)).openLiveFeed(base);
      // Disconnected (or closed, or opened again) while the import was pending: nobody wants this
      // feed. Still this open's own (hass was set before the deck was attached): forget it, so the
      // attach opens it again.
      if (this._feedToken !== token || !this.isConnected) {
        try { feed?.close?.(); } catch { /* already closed */ }
        this._forgetOpen(token);
        return;
      }
      this._feed = feed; this._feedHeld = undefined;
      // SPEC-088 (the owner: the boomy note live): the bass frames of live-sound's chosen board,
      // averaged over the last seconds in the browser; the view reads it every frame.
      if (this._cfg.boomy_sensor) {
        let store = null;
        try { store = window.localStorage; } catch { /* no storage: the floor is learnt per page */ }
        this._boomyLive = new LiveBoomy({ store });
        feed.subscribe(2, (grid, frames) => {
          const bass = [];
          for (const [mac, view] of frames) { try { bass.push([mac, bassOf(view)]); } catch { /* a short payload is no reading */ } }
          const board = this._state(this._cfg.boomy_sensor)?.attributes?.board ?? null;
          this._boomyLive?.put(bass, performance.now(), board);
        });
      }
      this._ownSource = { subscribe: (type, cb) => feed.subscribe(type, (grid, frames) => {
        // The feed keys boards by MAC, the floor plan by the HA device; a board Home Assistant does
        // not know is dropped. The DataViews pass through as they are.
        const byDevice = new Map();
        for (const [mac, view] of frames) { const id = deviceIdOfMac(this._hass, mac); if (id) byDevice.set(id, view); }
        if (byDevice.size) cb(grid, byDevice);
      }) };
      if (this._plan && !this._frameSource) this._plan.frame_source = this._ownSource;
      // One socket per page: the floor plan's Live map reads this feed, it opens none of its own.
      if (this._plan) this._plan.live_source = feed;
    } catch (err) {
      if (this._feedToken !== token) return;
      if (!this.isConnected) { this._forgetOpen(token); return; }
      if (!n) console.warn("media-screen: live feed unavailable, using Home Assistant", err?.message ?? err);
      this._feedRetry = setTimeout(() => {
        this._feedRetry = null;
        if (this._feedToken !== token) return;
        if (this.isConnected) this._tryFeed(base, token, n + 1); else this._forgetOpen(token);
      }, Math.min(500 * 2 ** n, 8000));
    }
  }

  // A Lovelace re-render removes the element: close the feed (its worker, socket and frame loop) and
  // take it from the floor plan, which keeps only a source a host set itself.
  _closeFeed() {
    this._feedToken = null;
    clearTimeout(this._feedRetry);
    this._feedRetry = null;
    const feed = this._feed;
    this._feed = undefined; this._ownSource = null; this._boomyLive = null; this._feedHeld = undefined;
    if (this._plan) { this._plan.frame_source = this._frameSource ?? null; this._plan.live_source = null; }
    try { feed?.close?.(); } catch { /* already closed */ }
  }

  // Live or not, as the map flag reads it: the first reading after the feed opens counts at once, a
  // change only once it has held FEED_HOLD_MS. A page that paints slowly holds the feed's frames until
  // its next tick, so the feed reads stale between ticks; each flip would switch every board's fast data.
  _feedLive(now = Date.now()) {
    const live = this._feedStatus() === "live";
    const h = this._feedHeld;
    if (!h) { this._feedHeld = { live, since: now, agreed: now }; return live; }
    if (live === h.live) h.agreed = now;
    else if (now - h.agreed >= FEED_HOLD_MS) { h.live = live; h.since = now; h.agreed = now; }
    return h.live;
  }

  // SPEC-086: the Mood view needs its switch (rendered only with mood_views on: a missing switch would
  // count as on) and the album's genre (the genre sensor, which may appear only once Home Assistant's
  // states arrive) or the room's energy (energy_sensor); made once both are there.
  _moodView() {
    const c = this._cfg;
    if (this._views.mood || !this._state(`input_boolean.${c.prefix}_view_mood`)
      || !(c.energy_sensor || this._state(`sensor.${c.prefix}_genre`))) return;
    this._views.mood = new MoodView(this);
    this._root.querySelector(".views").appendChild(this._views.mood.el);
  }

  // SPEC-086 §5: the Evening view reads sensor.<prefix>_evening (with the mood views); made once it is there.
  _eveningView() {
    if (this._views.evening || !this._state(`sensor.${this._cfg.prefix}_evening`)) return;
    this._views.evening = new EveningView(this);
    this._root.querySelector(".views").appendChild(this._views.evening.el);
  }

  // The evening's bands, worked out again only when the sensor's state object or the evening changes
  // (Home Assistant sets hass many times a second; the sensor itself changes once a minute).
  _evening(now) {
    const s = this._state(`sensor.${this._cfg.prefix}_evening`), day = eveningDate(new Date(now));
    if (!this._eve || this._eve.s !== s || this._eve.day !== day) this._eve = { s, day, v: eveningBands(s?.attributes, new Date(now)) };
    return this._eve.v;
  }

  // The Mood view's colour: the album's genres (only while the genre sensor names the album that
  // plays: at a track change it still holds the previous one) and the room's energy, % to 0-1. The
  // energy sensor is unknown in silence: a quiet passage keeps the track's last energy and brightness
  // (unknown would mean 0.5, brighter than the quiet); a new track (title, artist) starts over.
  _moodData(tr) {
    const c = this._cfg, energyPct = this._num(c.energy_sensor);
    const b = Number.parseFloat(this._state(c.energy_sensor)?.attributes?.brightness);
    const key = `${tr.title}\u0000${tr.artist}`;
    if (!tr.playing || this._moodLast?.key !== key) this._moodLast = { key, energy: null, brightness: null };
    if (energyPct !== null) this._moodLast = { key, energy: energyPct / 100, brightness: Number.isFinite(b) ? b : null };
    const a = tr.player.attributes || {}, pos = Number(a.media_position), at = Date.parse(a.media_position_updated_at);
    const duration = Number(tr.duration) > 0 ? Number(tr.duration) : null;
    return {
      genres: tr.playing ? genresFromSensor(this._state(`sensor.${c.prefix}_genre`), tr.album) : [],
      energy: this._moodLast.energy, brightness: this._moodLast.brightness,
      track: { title: tr.title, artist: tr.artist },
      position: tr.playing && Number.isFinite(pos) ? { pos, at: Number.isFinite(at) ? at : null, playing: tr.player.state === "playing", duration } : null,
      trace: this._moodTrace(tr, key, duration),
    };
  }

  // SPEC-088: live bass with music in it, while something plays.
  _boomyNow() {
    this._ctx.boomyLive = !!(this._ctx.playing && this._boomyLive?.read(performance.now()).music);
    return this._ctx.boomyLive;
  }

  // SPEC-086 Amendment 1: the playing track's energy as points, one per change of the energy sensor
  // while it plays (at most 400), each at its position in the track (seconds), so a pause or a seek
  // does not move it. Kept per track (title, artist); a fresh trace when the player goes idle or off or
  // the position goes back more than 5 s (a replay, a seek back). A track that began before the deck
  // knew it (the deck started, or missed its start) is read back from Home Assistant's history once.
  _moodTrace(tr, key, durationS) {
    const c = this._cfg, a = tr.player.attributes || {}, now = Date.now();
    const playing = tr.player.state === "playing";
    const pos = Number(a.media_position), at = Date.parse(a.media_position_updated_at);
    const timed = playing && Number.isFinite(pos) && Number.isFinite(at);
    // the position now; a paused player's stands still while its clock runs on
    const posNow = timed ? pos + Math.max(0, now - at) / 1000 : Number.isFinite(pos) ? pos : null;
    const T0 = this._trace;
    const back = T0 && posNow !== null && T0.maxPos !== null && posNow < T0.maxPos - REWIND_S;
    if (!tr.playing || T0?.key !== key || back) this._trace = { key, points: [], firstPos: null, fetched: false, sig: null, maxPos: null };
    const T = this._trace;
    if (posNow !== null) T.maxPos = Math.max(T.maxPos ?? 0, posNow);
    // where the track was when the deck first saw it play: beyond 15 s it began before the deck knew it
    if (timed && T.firstPos === null) T.firstPos = posNow;
    const s = this._state(c.energy_sensor);
    if (s) {
      const stamp = s.last_updated ?? s.last_changed, sig = `${stamp}|${s.state}`;
      // a reading seen while paused is used up: it is not placed at the position play resumes from
      if (sig !== T.sig) {
        T.sig = sig;
        const ms = Date.parse(stamp), v = Number.parseFloat(s.state);
        // the reading's place in the track; one from before the track began is the previous one's (< 0)
        if (timed && Number.isFinite(v)) T.points = addPoint(T.points, pos + ((Number.isFinite(ms) ? ms : now) - at) / 1000, v / 100);
      }
    }
    if (!T.fetched && timed && c.energy_sensor && T.firstPos > HISTORY_GAP_S && this._hass?.callApi) {
      T.fetched = true;
      this._loadTrace(T, at - pos * 1000);
    }
    return { points: T.points, durationS };
  }

  // The history from the track's start (wall time, as known now), its times turned into track positions
  // by that same start.
  async _loadTrace(T, startMs) {
    try {
      const rows = await this._hass.callApi("GET",
        `history/period/${encodeURIComponent(new Date(startMs).toISOString())}?filter_entity_id=${this._cfg.energy_sensor}&minimal_response&no_attributes`);
      if (this._trace !== T) return;
      const merged = mergePoints(T.points, pointsFromHistory(rows, startMs));
      if (merged !== T.points) { T.points = merged; this._update(); }
    } catch (err) { /* no history: the line starts from what the deck saw */ }
  }

  _feedStatus() { try { return this._feed?.status() ?? "down"; } catch { return "down"; } }

  // SPEC-093 Part A: room_source (default on with live_feed) draws the live bars from the room's frame.
  _roomOn() { return !!this._cfg?.live_feed && this._cfg.room_source !== false; }

  /** The live bars' source now: {source: "room" | "board", room}. `room` is the fresh room frame (dB SPL,
   * already calibrated, with its floor flags) when the room is chosen, else null and the caller reads a
   * board as before. A switch holds 3 s (lib/live-source.js); `_liveSource` tells which one is in use. */
  _liveChoice(now = performance.now()) {
    if (!this._feed || !this._roomOn()) {
      this._liveSource = this._feed ? "board" : null;
      return { source: "board", room: null };
    }
    let room = null;
    try { room = freshRoom(this._feed.room?.() ?? null); } catch { room = null; }
    const picked = this._sourceChoice.pick(!!room, this._feedStatus() === "live", now);
    const source = picked === "room" && room ? "room" : "board";
    this._liveSource = source;
    return { source, room: source === "room" ? room : null };
  }

  // SPEC-085: the Rhythm view is available while the tracker was locked or held in the last 10 s; the
  // view notes every frame while it shows, the deck once a second (_refresh) while it does not.
  _rhythmRecent() {
    const view = this._views?.rhythm;
    if (!view) return false;
    let r = null;
    try { r = this._feed?.rhythm?.() ?? null; } catch { r = null; }
    this._rhythmState = r?.state ?? null;
    const now = performance.now();
    return view.watch.note(r, now).recent(now);
  }

  // The boards the wheel may take onsets from when the rhythm names none: the strip's board (its MAC
  // from Home Assistant's device) and every board the feed lists, if it lists them.
  _rhythmBoards() {
    let listed = [];
    try { listed = this._feed?.macs?.(1) ?? []; } catch { listed = []; }
    // the feed's client on the relay may not list its boards (no macs()): then every audio-sensor board
    // Home Assistant knows, so a silent strip board does not leave the views without frames
    return [...new Set([macOf(this._hass, this._cfg.spectrum_sensor), ...listed, ...audioSensorMacs(this._hass)].filter(Boolean))];
  }

  // Dark, Light or Auto (by the sun), the same rule the now playing card follows (lib/scheme.js).
  _scheme() {
    return schemeOf(this._value(`input_select.${this._cfg.prefix}_scheme`), this._value("sun.sun"));
  }

  // The views use the palette the now playing card has harvested from the cover (or the fixed look).
  _palette() {
    return this._card?._colours || harvest([{ ...toLch("#4a4a4a"), w: 1 }], { style: "black", scheme: this._scheme() });
  }

  _syncColours() {
    const p = this._cfg.prefix;
    const scheme = this._scheme();
    const colours = this._palette();
    this._root.classList.toggle("light", scheme === "light");
    const s = this._root.style;
    for (const k of COLOURS) if (colours[k] && s.getPropertyValue(`--${k}`) !== colours[k]) s.setProperty(`--${k}`, colours[k]);
    s.setProperty("--fill-alpha", String(colours.fillAlpha ?? 0.14));
    const lead = modesLead(colours);
    if (s.getPropertyValue("--modes-lead") !== lead) s.setProperty("--modes-lead", lead);
    this._root.classList.toggle("with-grain", this._value(`input_boolean.${p}_grain`) === "on");
    const margin = this._num(`input_number.${p}_cover_margin`);
    if (margin !== null) s.setProperty("--inset", `${Math.round(margin * this._geo.height / 720)}px`);
    const corner = Number.parseFloat(this._value(`input_number.${p}_corner`));
    this._root.querySelector(".corner").style.opacity = Number.isFinite(corner) ? (0.35 * corner / 100).toFixed(3) : 0;
  }

  _track() {
    const c = this._cfg, player = this._state(c.media_player) || {}, a = player.attributes || {};
    const src = sourceName(this._value(c.source_sensor) || a.source || "");
    return {
      player, source: src, playing: player.state === "playing" || player.state === "paused",
      title: a.media_title || "", artist: a.media_artist || "", album: a.media_album_name || "", duration: a.media_duration,
      art: a.entity_picture || logoFor(c.source_logos, a.app_name, a.media_title, src) || "",
    };
  }

  _update() {
    if (!this._built) return;
    const c = this._cfg, tr = this._track(), now = Date.now();
    const levelDb = roomLevel(this._value(c.level_sensor), this._value(c.level_offset)) ?? this._num(c.room_level_sensor);
    const turntable = (c.vinyl_sources || []).some((v) => tr.source.toLowerCase() === String(v).toLowerCase()
      || String(this._value(c.source_sensor) || tr.player.attributes?.source || "").toLowerCase().includes(String(v).toLowerCase()));
    const side = this._side.feed(now, levelDb, turntable && tr.player.state !== "off");
    this._card.side = side;   // now playing shows the side too (in Record, on the disc)
    this._ctx = { playing: tr.playing && tr.player.state === "playing", vinyl: side.state !== "off", soundMap: this._soundMap(), genres: false,
      rhythm: this._rhythmRecent(), liveFeed: !!this._views.rhythm, vinylSources: (c.vinyl_sources || []).length > 0 };
    this._moodView();
    const mood = this._moodData(tr);
    this._ctx.moodSources = !!this._views.mood;
    // something playing with a title is data: an album MusicBrainz does not know still shows its track,
    // its figures and its trace (SPEC-086 Amendment 1)
    this._ctx.mood = mood.genres.length > 0 || mood.energy !== null || (tr.playing && !!tr.title);
    this._eveningView();
    const evening = this._evening(now);
    this._ctx.eveningSource = !!this._views.evening;
    this._ctx.evening = evening.bands.length > 0;
    if (this._strip) drawBands(this._strip, evening.bands, this._geo.width);
    const boomy = boomyData(c.boomy_sensor ? this._state(c.boomy_sensor) : null);
    this._ctx.boomySource = !!this._views.boomy;
    this._ctx.boomyState = boomy.state;
    // the track the live average belongs to, and which sixteenth of it plays (by the player's position)
    if (this._boomyLive) {
      const a = tr.player.attributes || {}, dur = Number(tr.duration);
      this._boomyLive.track(tr.playing ? `${tr.title}\u0000${tr.artist}` : null, () => {
        const pos = Number(a.media_position), at = Date.parse(a.media_position_updated_at);
        if (!(dur > 0) || !Number.isFinite(pos)) return null;
        const now = tr.player.state === "playing" && Number.isFinite(at) ? pos + (Date.now() - at) / 1000 : pos;
        return Math.max(0, Math.min(15, Math.floor((now / dur) * 16)));
      });
    }
    this._ctx.boomy = this._boomyNow();
    const roomCurve = this._roomCurve();
    this._ctx.roomCurveSource = !!this._views.room_curve;
    this._ctx.roomCurveState = roomCurve.data.state;
    // SPEC-091: a comparison (after "Mark before") is the view's mode; its state rules the empty state
    const cmp = roomCurve.data.compare ?? null;
    this._ctx.roomCurveCompare = cmp?.state ?? null;
    this._ctx.roomCurve = roomCurve.data.state === "ready" || cmp?.state === "ready";
    this._ctx.roomCurveMinutes = Math.floor(cmp ? cmp.afterMinutes : roomCurve.data.minutes ?? 0);
    this._ctx.roomCurveNeeded = (cmp ? cmp.needed : roomCurve.data.needed) ?? 10;
    // the empty state's numbers: "Listening: {n} of {of} minutes", comparing "… after the mark"
    this._ctx.whyVars = { n: this._ctx.roomCurveMinutes, of: this._ctx.roomCurveNeeded };
    const landscape = this._landscape(tr.player);
    if (tr.playing) this._views.lyrics.load(tr);
    const d = {
      player: tr.player, track: tr.playing ? tr : null, levelDb, side,
      levelFs: this._num(c.level_sensor), peakFs: this._num(c.peak_sensor),
      codec: known(this._value(c.codec_sensor)) ? this._value(c.codec_sensor) : "", bitrate: this._num(c.bitrate_sensor),
      // the album's genre (genre_lookup), only while it names the album that plays
      genre: known(this._value(`sensor.${c.prefix}_genre`)) && String(this._state(`sensor.${c.prefix}_genre`)?.attributes?.album) === String(tr.album)
        ? this._value(`sensor.${c.prefix}_genre`) : "",
      weekShare: this._num(`sensor.${c.prefix}_hearing_week`), peakToday: this._stats.peakToday, evenings: this._stats.evenings,
      // the hours per genre (genre_lookup), as MusicBrainz names them
      genres: genreTotals(this._state(`sensor.${c.prefix}_genre_hours`)?.attributes, new Date(now)),
      mood, evening, boomy, roomCurve, landscape,
      hoursWeek: this._num(c.hours_week), tracksWeek: this._num(c.tracks_week), sources: this._stats.sources, quality: this._stats.quality,
    };
    this._ctx.genres = d.genres.allCount > 0;
    if (this._views.sound_map) Object.assign(d, this._soundMapData(this._num(c.room_level_sensor) ?? levelDb, now));
    for (const v of Object.values(this._views)) { v.update(d); v.footer?.(tr.player); }
    this._refresh();
  }

  // SPEC-089 Amendment 15 (the owner: a text kept flashing on the live views): a live view that was filled
  // shows its empty reason only once the reason has held WHY_HOLD_MS (a late frame, a feed status that
  // flips for a moment); filled again, the reason goes at once. A view not yet filled says why at once.
  _heldWhy(id, why, now) {
    if (!LIVE_WHY.has(id)) return why;
    const h = (this._whyHold ??= {})[id] ??= { filled: false, since: null };
    if (!why) { h.filled = true; h.since = null; return why; }
    if (!h.filled) return why;
    h.since ??= now;
    if (now - h.since >= WHY_HOLD_MS) { h.filled = false; return why; }
    return null;
  }

  // SPEC-092: the landscape sensor parsed once per state object, cut at the playing track's start; the
  // view's state (its empty reason, rotation) worked out again each second, since it moves with time.
  _landscape(player = this._track().player) {
    const c = this._cfg;
    this._ctx.landscapeSource = !!this._views.track_landscape;
    this._ctx.keySpectrumSource = !!this._views.key_spectrum;
    if (!c.landscape_sensor) return null;
    const st = this._state(c.landscape_sensor);
    if (this._lsMemo?.st !== st) this._lsMemo = { st, L: parseLandscape(st) };
    const L = this._lsMemo.L, state = landscapeState(L, player, Date.now());
    this._ctx.landscape = state.rotate;
    this._ctx.landscapeReason = state.reason;
    // the analysis says whether it follows the volume (volume_level null: not followed); an analysis that
    // does not say: the player's own volume (SPEC-092 §2)
    const followed = L && L.volumeLevel !== undefined ? L.volumeLevel !== null : Number.isFinite(Number.parseFloat(player?.attributes?.volume_level));
    return { L, state, player, followed };
  }

  // SPEC-090: the Room curve's reading, the board it shows and their names, and the model's curve
  // from the Sound map's floor plan when the screen has one.
  _roomCurve() {
    const c = this._cfg;
    const data = roomCurveData(c.room_curve_sensor ? this._state(c.room_curve_sensor) : null);
    const mac = this._roomBoard(data);
    const given = new Map(data.boards.filter((b) => b.name).map((b) => [b.mac, b.name]));
    // the reference is named too: the line says what each curve is measured against (SPEC-090 Amendment 2)
    const macs = data.boards.map((b) => b.mac).concat(data.reference && !given.has(data.reference) && !data.boards.some((b) => b.mac === data.reference) ? [data.reference] : []);
    const names = boardNames(this._hass, macs, given);
    const model = mac && data.reference ? this._roomModel(data.reference, mac, data.notes) : null;
    return { data, mac, names, model };
  }

  // The shown board stays (the layout rule: nothing jumps). It is picked again only when it leaves the
  // sensor, when room_curve_board names another, when the plan's places arrive for a pick made by level,
  // or when the first board turns ready and the shown one is not.
  _roomBoard(data) {
    if (!data.boards.length) return null;
    let positions = null;
    try { positions = this._plan?.boardPositions?.() ?? null; } catch { positions = null; }
    const placed = !!(positions && data.reference && positions.get(data.reference));
    const kept = this._roomPick, now = data.boards.find((b) => b.mac === kept?.mac);
    const override = this._cfg.room_curve_board ? String(this._cfg.room_curve_board).toLowerCase() : null;
    const stale = !now || kept.override !== override || (placed && !kept.placed) || (!now.ready && data.boards.some((b) => b.ready));
    if (stale) this._roomPick = { mac: pickBoard(data, { override, positions }), override, placed };
    return this._roomPick.mac;
  }

  // The model's curve for the pair, asked of the floor plan card: kept a minute once known; while the
  // card has none (no plan yet, still solving) asked again every 2 s.
  _roomModel(ref, mac, notes) {
    if (typeof this._plan?.modelTransfer !== "function") return null;
    const key = `${ref}|${mac}`, m = this._roomModelMemo, age = Date.now() - (m?.at ?? -Infinity);
    if (m && m.key === key && age < (m.curve ? 60000 : 2000)) return m.curve;
    let curve = null;
    try { curve = this._plan.modelTransfer(ref, mac, notes); } catch { curve = null; }
    this._roomModelMemo = { key, curve: Array.isArray(curve) ? curve : null, at: Date.now() };
    return this._roomModelMemo.curve;
  }

  // SPEC-067 Amendment 2: the floor plan of the screen's room, built once the card is defined and
  // configured again only when a helper changes what it shows.
  _soundConfig() {
    const p = this._cfg.prefix;
    const hz = OCTAVE_HZ[this._value(`input_select.${p}_sound_octave`)];
    const config = { type: "custom:floorplan-card", area: this._cfg.floorplan_area, context: false, layers: ["media"],
      // No Wi-Fi or traffic: the radio maps' wall key means nothing on the sound map.
      edit: false, zoom: false, chips: false, tap_tips: false, values: true, wifi: false, traffic: false,
      sound_map: SOUND_MAP_IDS[this._value(`input_select.${p}_sound_map`)] ?? "effect" };
    if (hz) config.sound_octave = hz;
    config.sound_live = this._value(`input_boolean.${p}_sound_live`) === "on";
    // The plan's diverging maps: berlin on the dark screen, RdBu on the light one.
    config.theme = this._scheme();
    // The Live map in the screen's own colours (SPEC-067 Amendment 3): a new cover sets them again.
    if (config.sound_map === "live") config.sound_colors = liveColours(this._palette());
    // The modes panel says the lead tone in large type: the plan's own small legend would only repeat it,
    // unreadable from the sofa (the owner: fewer small words).
    if (config.sound_map === "modes") config.legend = false;
    // SPEC-087: the wide screen shows the space turned, its longer side across, the speakers on the
    // left; on every map, so changing the map never turns the room under the viewer.
    config.sound_turn = "auto";
    if (config.sound_map === "modes") config.sound_modes_look = MODES_LOOKS[this._value(`input_select.${p}_sound_modes_look`)] ?? "relief";
    // SPEC-085 §8: relief pulses on the analysis' beats on this screen; a plan without the feed's
    // rhythm draws nothing more. The screen's own lag is the same as the Rhythm view's.
    if (config.sound_map === "modes") {
      config.sound_modes_beat = true;
      const lag = Number(this._cfg?.display_lag_ms);
      if (Number.isFinite(lag) && lag > 0) config.display_lag_ms = lag;
    }
    return config;
  }

  /** The boards' transport (floorplan lib/modes-drive.js FrameSource) for the modes map's fine fit;
   * the one place it plugs in: kept here and handed to the floor plan, now or when it is made. */
  set frame_source(source) {
    this._frameSource = source ?? null;
    if (this._plan) this._plan.frame_source = this._planSource();
  }

  get frame_source() { return this._frameSource ?? null; }

  // An explicitly set source wins; else the live feed's, once it has opened.
  _planSource() { return this._frameSource ?? this._ownSource ?? null; }

  // The home's decimal separator: Home Assistant's number format when it names one, else the language's.
  _decimal() {
    const format = this._hass?.locale?.number_format;
    if (["decimal_comma", "space_comma"].includes(format)) return ",";
    if (["comma_decimal", "none"].includes(format)) return ".";
    return ["de", "pl"].includes(language(this._hass)) ? "," : ".";
  }

  _soundMap() {
    const view = this._views?.sound_map;
    if (!view || !soundMapReady()) return false;
    const config = this._soundConfig(), key = JSON.stringify(config);
    const created = !this._plan;
    if (created) {
      this._plan = document.createElement("floorplan-card");
      // The modes map's lead tone for the panel (SPEC-087), up to 10 a second from the card.
      this._plan.addEventListener("floorplan-modes", (e) => view.modes(e.detail, language(this._hass), this._decimal()));
      if (this._planSource()) this._plan.frame_source = this._planSource();
      if (this._feed) this._plan.live_source = this._feed;
      view.holder.appendChild(this._plan);
    }
    if (key !== this._planKey) { this._planKey = key; this._plan.setConfig(config); }
    // Hidden, the plan gets hass once (to load) and then nothing: it does not paint for nobody.
    if (this._hass && (created || this._current === "sound_map")) this._plan.hass = this._hass;
    return true;
  }

  // The left strip: the level's last 15 minutes (5-minute statistics and live samples) and the spectrum
  // over the map's window.
  _soundMapData(levelDb, now) {
    const c = this._cfg, p = c.prefix;
    // At most one live sample a second: Home Assistant updates many times a second.
    const last = this._samples.at(-1);
    if (Number.isFinite(levelDb) && !(last && now - last.t < 1000)) {
      this._samples.push({ t: now, db: levelDb });
      while (this._samples.length && this._samples[0].t < now - FIGURES_MS) this._samples.shift();
    }
    const live = this._value(`input_boolean.${p}_sound_live`) === "on"
      || SOUND_MAP_IDS[this._value(`input_select.${p}_sound_map`)] === "live";
    this._spec.setWindow(live ? 1000 : 10000);
    const state = this._state(c.spectrum_sensor);
    if (state && state !== this._specState) {
      this._specState = state;
      const bands = parseSpectrum(state.state);
      const fed = this._calibrated(bands);
      if (bands.length) { this._spec.feed(now, fed); this._liveBands.feed(now, fed); }
    }
    const id = SOUND_MAP_IDS[this._value(`input_select.${p}_sound_map`)] ?? "effect";
    const ha = live ? (t) => this._liveBands.bands(t) : (t) => this._spec.bands(t);
    // SPEC-084: with the feed up and a fresh frame from the strip's board, the bars follow that frame
    // (read once per paint); otherwise Home Assistant's data as before. SPEC-093: the room's frame
    // first while it is fresh (already dB SPL: no offsets; a band at the floor drawn as nothing).
    const mac = this._feed && live ? macOf(this._hass, c.spectrum_sensor) : null;
    const roomOn = !!this._feed && live && this._roomOn();
    let fromFeed = false, floor = null;
    const spectrumAt = mac || roomOn ? (t) => {
      fromFeed = false; floor = null;
      const { room } = this._liveChoice();
      if (room) {
        fromFeed = true; floor = room.floor;
        return Array.from(room.bands, (v, i) => (room.floor[i] || !Number.isFinite(v) ? -127.5 : v));
      }
      if (mac && this._feedStatus() !== "down") {
        const f = this._feed.latest(mac);
        if (f?.bands) {
          fromFeed = true;
          const raw = Array.from(f.bands, (v) => (Number.isFinite(v) ? v : -127.5));
          // Flag bit 1: the board already applied its offsets.
          return (f.flags & 2) ? raw : this._calibrated(raw);
        }
      }
      return ha(t);
    } : live ? ha : null;
    return {
      stripDb: levelDb,
      // The figures only while the view shows: nobody reads them otherwise.
      levelFigures: this._current === "sound_map" ? levelFigures(this._rows5, this._samples, now, FIGURES_MS) : null,
      spectrum: this._spec.bands(now),
      // Live: the newest frame with a slow fall, asked again on every drawn frame; else the 10 s mean.
      spectrumAt: spectrumAt ?? ((t) => this._spec.bands(t)),
      feedBars: () => fromFeed,
      // SPEC-093: the last paint's floor flags (31 booleans) with the room, null with a board or HA
      floorAt: () => floor,
      soundMap: { id, octave: this._value(`input_select.${p}_sound_octave`) },
    };
  }

  // The bars in dB as the room hears them: the offset sensor's level offset plus audio-sensor's per-band
  // calibration (SPEC-082 1b), as the floor plan applies it: 31 dB values on the offset sensor; none, a
  // wrong count or a bad value leaves the bands to the offset alone. One rule for HA's spectrum and the
  // live feed's frames, so the bars keep their shape when one falls back to the other.
  _calibrated(bands) {
    const c = this._cfg;
    const offset = Number.parseFloat(this._value(c.level_offset));
    const raw = this._state(c.level_offset)?.attributes?.band_offsets;
    const per = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : []).map(Number);
    const perBand = per.length === bands.length && per.every(Number.isFinite) ? per : null;
    return Number.isFinite(offset) ? bands.map((b, i) => b + offset + (perBand?.[i] ?? 0)) : bands;
  }

  async _loadFigures() {
    const c = this._cfg, ws = this._hass?.callWS ? (m) => this._hass.callWS(m) : null;
    if (!ws || !c.room_level_sensor) return;
    try {
      const res = await ws({ type: "recorder/statistics_during_period", start_time: new Date(Date.now() - FIGURES_MS).toISOString(),
        statistic_ids: [c.room_level_sensor], period: "5minute", types: ["min", "mean", "max"] });
      this._rows5 = (res?.[c.room_level_sensor] || []).map((r) => ({ ...r, start: typeof r.start === "number" ? r.start : Date.parse(r.start) }));
      this._update();
    } catch (err) { /* no statistics: the live samples alone */ }
  }

  _available() {
    const p = this._cfg.prefix;
    const enabled = Object.fromEntries(VIEWS.map((v) => [v, this._value(`input_boolean.${p}_view_${v}`) !== "off"]));
    return availableViews(this._ctx, enabled);
  }

  _offered() {
    const p = this._cfg.prefix;
    const enabled = Object.fromEntries(VIEWS.map((v) => [v, this._value(`input_boolean.${p}_view_${v}`) !== "off"]));
    return offeredViews(this._ctx, enabled);
  }

  _chosen() { return VIEW_OPTIONS[this._value(`input_select.${this._cfg.prefix}_view`)] || "now_playing"; }

  // Rotation and the views it walks: the helpers, or with nothing playing the idle round (lib/rotation.js).
  _turn() {
    return { ...idleRotation({
      rotation: this._value(`input_boolean.${this._cfg.prefix}_rotation`) === "on",
      chosen: this._chosen(), playing: this._ctx.playing, available: this._available(),
    }), offered: this._offered() };
  }

  /** The next (1) or previous (-1) view. With rotation it moves and restarts the clock; without, it
   * sets the view helper (shown at once, the helper following). */
  swipe(dir) {
    if (!this._built || !this._ctx) return;
    const p = this._cfg.prefix, turn = this._turn(), next = stepView(turn.rotation ? turn.available : turn.offered, this._current, dir);
    this._current = next; this._since = Date.now();
    if (!turn.rotation) {
      this._held = { view: next, until: Date.now() + 8000 };
      this._hass?.callService?.("input_select", "select_option", { entity_id: `input_select.${p}_view`, option: OPTION_OF[next] });
    }
    this._refresh();
  }

  // Which view shows: the helpers, availability and the rotation clock.
  _refresh() {
    if (!this._built || !this._ctx) return;
    const p = this._cfg.prefix;
    this._ctx.rhythm = this._rhythmRecent();
    this._ctx.feedLive = this._feedStatus() === "live";
    this._ctx.rhythmState = this._rhythmState ?? null;
    if (this._ctx.boomySource) this._ctx.boomy = this._boomyNow();
    // SPEC-089 §4: the Spectrum view's "too quiet", from the levels it saw while it showed (the feed is
    // read only by a view on screen; unknown counts as not quiet)
    // Amendment 10: with the track curve the level and the curve say it; the reason only flickered under the dB
    const sv = this._views.spectrum;
    this._ctx.spectrumQuiet = sv && !sv.curve ? sv.quiet() : false;
    if (this._views.track_landscape || this._views.key_spectrum) this._landscape();
    const { rotation, available, offered } = this._turn();
    const period = Math.max(15, this._num(`input_number.${p}_rotation_s`) ?? 45) * 1000;
    const next = chooseView({
      rotation, chosen: this._chosen(),
      current: this._current, available, offered, elapsedMs: Date.now() - this._since, periodMs: period,
    });
    const held = this._held && Date.now() < this._held.until && (rotation ? available : offered).includes(this._held.view) ? this._held.view : null;
    if (held) this._current = held;
    else if (next !== this._current) { this._current = next; this._since = Date.now(); }
    this._root.querySelector(".np").classList.toggle("off", this._current !== "now_playing");
    this._strip?.classList.toggle("off", this._current === "evening");
    for (const [id, v] of Object.entries(this._views)) {
      v.el.classList.toggle("on", id === this._current);
      // SPEC-085 Amendment 1: an offered view without data shows why, in its own frame
      const why = this._heldWhy(id, emptyReason(id, this._ctx), Date.now());
      v.empty(why ? this._t(`card.views.empty.${why}`, this._ctx.whyVars) : "");
    }
    if (this._current === "sound_map" && Date.now() - this._rowsAt > 300000) { this._rowsAt = Date.now(); this._loadFigures(); }
    this._watchMap();
    this._syncColours();
  }

  // audio-sensor sends every board's fast data only while someone looks: the map flag is on while the
  // Sound map shows here (asked again every 5 s at most, so a restart of Home Assistant is caught), and
  // off when it leaves, but only if this screen turned it on. No audio-sensor, no flag: nothing.
  _watchMap(now = Date.now()) {
    const v = this._value(MAP_FLAG);
    if (v === undefined || v === "unavailable" || v === "unknown" || !this._hass.callService) return;
    // The live feed carries the fast data itself: the flag stays off while it is live.
    const want = this._current === "sound_map" && !document.hidden && !this._feedLive(now);
    if (want && v !== "on" && now - (this._mapAt ?? 0) > 5000) {
      this._mapAt = now; this._mapOn = true;
      this._hass.callService("input_boolean", "turn_on", { entity_id: MAP_FLAG });
    } else if (!want && this._mapOn) {
      this._mapOn = false;
      if (v === "on") this._hass.callService("input_boolean", "turn_off", { entity_id: MAP_FLAG });
    } else if (want && v === "on") this._mapOn = true;
  }

  _frame(now) {
    if (!this._loop) return;
    const dt = Math.min(0.1, (now - this._last) / 1000); this._last = now;
    // The next frame is asked for first: one view's error must not stop the screen for good.
    nextFrame((n) => this._frame(n));
    const v = this._views?.[this._current];
    try {
      if (v) { v.frame(dt); v.footerFrame?.(); }
    } catch (err) {
      if (!this._frameErrorAt || now - this._frameErrorAt > 60000) { this._frameErrorAt = now; console.error("media-screen: frame", err); }
    }
  }

  // Long-term statistics (hourly): the evenings and today's peak of the room level, this week's
  // hours per source and per quality. Allowed to a non-admin user.
  async _loadStats() {
    const c = this._cfg, ws = this._hass?.callWS ? (m) => this._hass.callWS(m) : null;
    if (!ws) return;
    const now = new Date(), start = new Date(now); start.setDate(start.getDate() - 7); start.setHours(0, 0, 0, 0);
    const monday = weekStart(now);
    const src = Object.entries(c.source_totals || {}), qual = Object.entries(c.quality_totals || {});
    const ids = [c.room_level_sensor, ...src.map(([, id]) => id), ...qual.map(([, id]) => id)].filter(Boolean);
    if (!ids.length) return;
    try {
      const res = await ws({ type: "recorder/statistics_during_period", start_time: start.toISOString(), statistic_ids: ids,
        period: "hour", types: ["mean", "min", "max", "change"] });
      const lvl = res?.[c.room_level_sensor] || [];
      const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
      const today = lvl.filter((r) => r.start >= midnight.getTime() && Number.isFinite(r.max));
      const week = (id) => sumChange((res?.[id] || []).filter((r) => r.start >= monday.getTime()));
      this._stats = {
        evenings: c.room_level_sensor ? evenings(lvl, now, 7) : [],
        peakToday: today.length ? Math.max(...today.map((r) => r.max)) : null,
        sources: src.map(([label, id]) => ({ label, hours: week(id) })),
        quality: qual.map(([label, id]) => ({ label, hours: week(id) })),
      };
      this._update();
    } catch (err) { /* statistics unavailable: the views show what they have */ }
  }
}

if (!customElements.get("media-screen-deck")) customElements.define("media-screen-deck", MediaScreenDeck);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "media-screen-deck")) {
  window.customCards.push({ type: "media-screen-deck", name: "Media screen deck", description: "Now playing and the views beside it, chosen or in rotation (SPEC-067)." });
}
