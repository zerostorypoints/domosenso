// The media screen (SPEC-065): what is playing, shown calmly on a screen across the room. The cover on
// the left (the class's height), title and artist large, the room's sound as a slow shape, volume and
// room level apart from the music, today's listening; colours harvested from the cover. Five layouts
// and the backgrounds come from Home Assistant helpers (`<prefix>_layout`, ...), so they change from
// the sofa. The card fills its screen class (classes/*.yaml) exactly; put it alone in a panel view.
//
//   type: custom:media-screen-card
//   media_player: media_player.living_room      # required
//   prefix: media_screen                        # the helpers: input_select.<prefix>_layout, ...
//   class: bar-1920x720                         # a screen class (classes/*.yaml)
//   quality_sensor, source_sensor, service_sensor: sensor.*     # optional
//   spectrum_sensor: sensor.*                   # optional: audio-sensor's 31 bands (CSV)
//   level_sensor, level_offset: sensor.*        # optional: the room's dBFS and its SPL offset
//   playing_sensor: binary_sensor.*             # optional: its history draws the Diary's ribbon
//   hours_today, hours_week: sensor.*           # optional: listening hours
//
// Layouts: sleeve (empty space, the sound as a ridge under the text), record (the disc half out of the
// sleeve, its grooves lit by the bands), diary (today's listening), passage (the track's time fills the
// field), portrait (the sound as a large shape, the track a caption). Backgrounds: From the cover (its
// strength 0-20 %), Black, Warm card; grain; a corner correction against an uneven backlight.

import { createT } from "./lib/i18n.js";
import { schemeOf } from "./lib/scheme.js";
import { geometry } from "./lib/classes.js";
import { clusters, harvest, toLch } from "./lib/harvest.js";
import { Spectrum, parseSpectrum, roomLevel } from "./lib/levels.js";
import { spans, hoursMinutes } from "./lib/today.js";
import { logoFor, sourceName } from "./lib/source.js";
import { codecWord, bitDepth, kbps } from "./lib/format.js";
import en from "../translations/en.json" with { type: "json" };
import de from "../translations/de.json" with { type: "json" };
import pl from "../translations/pl.json" with { type: "json" };

const t = createT({ en, de, pl });
// A browser paints with requestAnimationFrame; elsewhere (tests) a timer stands in.
const nextFrame = (cb) => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(cb) : setTimeout(() => cb(performance.now()), 33));
const LAYOUTS = ["sleeve", "record", "diary", "passage", "portrait"];
const STYLES = { "From the cover": "cover", Black: "black", "Warm card": "warm" };
const NO_COVER = [{ ...toLch("#4a4a4a"), w: 1 }];

const ICON_VOLUME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const ICON_ROOM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4 10v4"/><path d="M8 7v10"/><path d="M12 4v16"/><path d="M16 8v8"/><path d="M20 10.5v3"/></svg>';
const ICON_TV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="0.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="12.5" rx="1.2"/><path d="M8.5 20.5h7"/><path d="M12 17.5v3"/></svg>';

function style(g) {
  const s = (v) => Math.round(v * g.height / 720);   // vertical measures of the 720 px reference
  return `
:host { display: block; }
* { box-sizing: border-box; }
.root { position: relative; width: ${g.width}px; height: ${g.height}px; overflow: hidden; background: var(--field);
  color: var(--ink); font-family: Manrope, system-ui, sans-serif; font-variant-numeric: tabular-nums; transition: background-color 1.4s ease; }
canvas { position: absolute; pointer-events: none; }
.ridge { left: ${g.cover}px; top: 0; }
.disc { left: ${g.cover - s(390)}px; top: 0; }
.cover, .source { position: absolute; left: var(--inset, ${g.inset}px); top: var(--inset, ${g.inset}px); width: calc(${g.cover}px - 2 * var(--inset, ${g.inset}px)); height: calc(${g.cover}px - 2 * var(--inset, ${g.inset}px)); z-index: 2; }
.cover { object-fit: cover; transition: opacity 0.4s ease; box-shadow: 18px 0 40px rgba(0,0,0,0.35); }
.source { display: none; align-items: center; justify-content: center; background: var(--surface); color: var(--tint); }
.source svg { width: ${s(300)}px; height: ${s(300)}px; }
.no-art .cover { display: none; } .no-art .source { display: flex; }
.text { position: absolute; top: 0; bottom: 0; left: ${g.cover + g.side}px; right: ${g.side}px; display: flex; flex-direction: column; z-index: 3; transition: opacity 0.3s ease; }
.title { margin: 0; font-family: Newsreader, Georgia, serif; font-optical-sizing: auto; font-weight: 500; line-height: 1.02; letter-spacing: -0.012em; text-wrap: balance; }
.artist { margin: ${g.gap}px 0 0; font-size: ${g.artist}px; font-weight: 500; line-height: 1.05; color: var(--ink2);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; padding-bottom: 0.14em; }   /* room for g, p, y under the clamp */
.text { padding-top: ${s(40)}px; }
/* a low screen: one line, the title shrinking then cut, the artist beside it */
.beside .head { display: flex; align-items: baseline; gap: ${g.gap * 2}px; min-width: 0; }
.beside .title { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.beside .artist { display: block; margin: 0; flex: none; white-space: nowrap; font-size: ${Math.round(g.artist * 0.6)}px; }
.beside .text { justify-content: flex-start !important; padding-top: ${g.padTop}px; padding-bottom: 0; }
.beside .levels { flex-direction: row; gap: ${s(48)}px; top: auto !important; bottom: ${g.padBottom}px !important; }
.source-only .artist { font-size: ${g.quiet}px; color: var(--ink3); }
.quiet { margin: ${s(30)}px 0 0; font-size: ${g.quiet}px; font-weight: 500; line-height: 1; color: var(--ink3); display: flex; flex-wrap: wrap; column-gap: ${s(56)}px; row-gap: ${s(14)}px; }
.quiet span:empty, .no-quiet .quiet { display: none; }
.quiet span { white-space: nowrap; }   /* "FLAC 24-bit" never breaks at its hyphen */
.levels { position: absolute; right: ${g.side}px; bottom: ${g.padBottom + s(6)}px; z-index: 3; display: flex; flex-direction: column; align-items: flex-end; gap: ${s(14)}px;
  font-size: ${g.quiet}px; font-weight: 500; line-height: 1; color: var(--ink3); }
.levels p { margin: 0; display: flex; align-items: center; gap: ${s(18)}px; }
.levels p.empty { display: none; }
/* the album's genre (genre_lookup) as a quiet badge in the top-right corner; where the levels hold
   that corner (Diary, Passage) it sits under them */
.genre { position: absolute; right: ${g.side}px; top: ${g.padTop - s(30)}px; z-index: 3; display: none; margin: 0;
  padding: ${s(10)}px ${s(26)}px; border: ${Math.max(2, s(2))}px solid color-mix(in srgb, var(--ink3) 70%, transparent); border-radius: ${s(40)}px;
  font-size: ${s(38)}px; font-weight: 500; line-height: 1; color: var(--ink2); white-space: nowrap; }
.has-genre .genre { display: block; }
.diary-l .genre, .passage .genre { top: ${g.padTop + s(190)}px; }   /* under the levels, which hold the top-right corner there */
.beside .genre { top: ${s(14)}px; }
/* the text keeps clear of the badge */
.has-genre.sleeve .text, .has-genre.record .text, .has-genre.portrait .text { padding-top: ${s(120)}px; }
.levels svg { width: ${Math.round(g.quiet * 0.77)}px; height: ${Math.round(g.quiet * 0.77)}px; opacity: 0.8; }
.progress { position: absolute; left: ${g.cover}px; right: 0; bottom: 0; height: ${s(5)}px; z-index: 3; display: none; }
.progress i, .progress b { position: absolute; top: 0; bottom: 0; left: 0; background: var(--tint); }
.progress i { right: 0; opacity: 0.14; } .progress b { width: 0; opacity: 0.6; }
.has-progress .progress { display: block; }
.fill { position: absolute; left: ${g.cover}px; top: 0; bottom: 0; width: 0; z-index: 1; display: none; background: var(--fill); opacity: var(--fill-alpha);
  -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 120px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 120px), transparent); }
.times { position: absolute; left: ${g.cover + g.side}px; right: ${g.side}px; bottom: ${g.padBottom}px; z-index: 3; display: none; justify-content: space-between;
  font-size: ${g.quiet}px; font-weight: 500; line-height: 1; color: var(--ink3); }
.diary { position: absolute; left: ${g.cover + g.side}px; right: ${g.side}px; bottom: ${s(64)}px; z-index: 3; display: none; color: var(--ink3); }
.diary .nums { display: flex; align-items: baseline; gap: ${s(28)}px; margin-bottom: ${s(26)}px; white-space: nowrap; }
.diary .big { font-size: ${g.artist}px; font-weight: 500; line-height: 1; color: var(--ink); }
.diary .small { font-size: ${Math.round(g.quiet * 0.82)}px; font-weight: 500; line-height: 1; }
.diary canvas { position: static; display: block; }
.diary .ticks { display: flex; justify-content: space-between; margin-top: ${s(14)}px; font-size: ${Math.round(g.quiet * 0.73)}px; font-weight: 500; line-height: 1; opacity: 0.85; }
.idle { position: absolute; inset: 0; display: none; align-items: center; gap: ${s(120)}px; padding: 0 ${s(112)}px; }
.idle .clock { font-size: ${Math.min(s(210), Math.round(g.height * 0.45))}px; font-weight: 500; line-height: 0.9; letter-spacing: -0.03em; color: var(--ink); }
.idle .hours { font-size: ${g.artist}px; font-weight: 500; line-height: 1; color: var(--ink); }
.idle .week { margin-top: ${s(24)}px; font-size: ${g.quiet}px; font-weight: 500; color: var(--ink3); }
.mode-idle > :not(.idle):not(.grain):not(.corner) { display: none !important; }
.mode-idle .idle { display: flex; }
.grain { position: absolute; inset: 0; z-index: 4; pointer-events: none; display: none; opacity: 0.09; mix-blend-mode: screen;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.55 0'/></filter><rect width='300' height='300' filter='url(%23n)'/></svg>"); }
.with-grain .grain { display: block; }
.corner { position: absolute; inset: 0; z-index: 4; pointer-events: none; opacity: 0;
  background: radial-gradient(ellipse ${s(1100)}px ${s(820)}px at 0 0, #000 0%, rgba(0,0,0,0.55) 35%, rgba(0,0,0,0) 100%); }
/* light: the corner's shade and the grain turn to the light field's (a glossy screen in daylight) */
.light .corner { background: radial-gradient(ellipse ${s(1100)}px ${s(820)}px at 0 0, #fff 0%, rgba(255,255,255,0.55) 35%, rgba(255,255,255,0) 100%); }
.light .grain { mix-blend-mode: multiply; filter: invert(1); }

/* sleeve: the text high, the sound in a band below it */
/* the text ends above the corner's three rows (it reaches up to about 420 px) */
.sleeve .text { justify-content: flex-end; padding-bottom: ${s(250)}px; }
.sleeve .disc, .record .ridge, .diary-l .ridge, .diary-l .disc, .passage .ridge, .passage .disc, .portrait .disc { display: none; }
/* record: the disc out of the sleeve, the text to its right */
.record .text { left: ${g.cover + s(430)}px; justify-content: center; padding-bottom: ${s(230)}px; }   /* the text ends above the corner (volume, level) */
/* diary: the track at the top, today below */
.diary-l .text { justify-content: flex-start; padding-top: ${s(72)}px; }
.diary-l .artist { font-size: ${Math.round(g.artist * 0.72)}px; }
.diary-l .quiet, .diary-l .progress { display: none; }
.diary-l .diary { display: block; }
.diary-l .levels, .passage .levels { top: ${g.padTop - s(12)}px; bottom: auto; }
/* with the levels in the top-right corner the title stops short of them */
.diary-l .text, .passage .text { right: ${g.side + s(340)}px; }
/* passage: the time fills the field */
.passage .text { justify-content: center; padding-bottom: ${s(120)}px; }
.passage .progress { display: none; }
.passage .quiet { display: none; }   /* the times at the bottom are this layout's quiet line */
.passage.has-progress .fill { display: block; } .passage.has-progress .times { display: flex; }
/* portrait: the sound is the picture, the track a caption */
.portrait .text { justify-content: flex-end; padding-bottom: ${s(66)}px; right: ${s(480)}px; }
.portrait .artist { font-size: ${Math.round(g.artist * 0.64)}px; margin-top: ${s(8)}px; }
.portrait .quiet { display: none; }
@media (prefers-reduced-motion: reduce) { .root, .cover, .text { transition: none; } }
`;
}

const s30 = (g) => Math.round(30 * g.height / 720);   // the quiet line's top margin

class MediaScreenCard extends HTMLElement {
  setConfig(config) {
    if (!config || !config.media_player) throw new Error(t(null, "card.no_player"));
    this._cfg = { prefix: "media_screen", class: "bar-1920x720", ...config };
    this._geo = geometry(this._cfg.class);
    this._spectrum = new Spectrum();
    this._built = false;
    this._colours = harvest(NO_COVER, { style: "cover", strength: 7 });
    this._cols = NO_COVER;
    this._look = { layout: "sleeve", style: "cover", strength: 7, scheme: "dark" };
    this._spans = [];
    this._db = null; this._dbAt = 0;
    this._track = null;
    if (this.isConnected) this._build();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._cfg) return;
    if (!this._built) this._build();
    if (!this._todayAsked) { this._todayAsked = true; this._loadToday(); }   // the card is often placed before hass arrives
    this._update();
  }

  getCardSize() { return Math.ceil(this._geo ? this._geo.height / 50 : 15); }

  connectedCallback() {
    if (this._cfg && !this._built) this._build();
    this._running = true;
    this._last = performance.now();
    const loop = (now) => {
      if (!this._running) return;
      this._frame(now);
      this._timer = setTimeout(() => nextFrame(loop), 33);   // about 30 frames a second: slow motion needs no more
    };
    nextFrame(loop);
    this._loadToday();
    this._todayTimer = setInterval(() => this._loadToday(), 60000);
  }

  disconnectedCallback() {
    this._running = false;
    clearTimeout(this._timer);
    clearInterval(this._todayTimer);
  }

  _build() {
    const g = this._geo;
    const root = this.shadowRoot || this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${style(g)}</style>
<div class="root sleeve">
<canvas class="ridge" width="${g.fieldWidth}" height="${g.height}"></canvas>
<canvas class="disc" width="${Math.round(780 * g.height / 720)}" height="${g.height}"></canvas>
<img class="cover" alt="" crossorigin="anonymous">
<div class="source">${ICON_TV}</div>
<div class="fill"></div>
<div class="text"><div class="head"><h1 class="title"></h1><p class="artist"></p></div><p class="quiet"><span class="q1"></span><span class="q3"></span></p></div>
<p class="genre"></p>
<div class="levels"><p class="vol" aria-label=""><span>${ICON_VOLUME}</span><span class="v"></span></p><p class="db" aria-label=""><span>${ICON_ROOM}</span><span class="v"></span></p></div>
<div class="progress"><i></i><b></b></div>
<div class="times"><span class="elapsed"></span><span class="total"></span></div>
<div class="diary"><div class="nums"><span class="big"></span><span class="small"></span></div>
<canvas class="ribbon" width="${g.fieldWidth - 2 * g.side}" height="${Math.round(56 * g.height / 720)}"></canvas>
<div class="ticks"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div></div>
<div class="idle"><div class="clock"></div><div><div class="hours"></div><div class="week"></div></div></div>
<div class="grain"></div><div class="corner"></div>
</div>`;
    const $ = (sel) => root.querySelector(sel);
    this._el = {
      root: $(".root"), cover: $(".cover"), title: $(".title"), artist: $(".artist"), text: $(".text"),
      q1: $(".q1"), q3: $(".q3"), vol: $(".vol"), db: $(".db"), bar: $(".progress b"), fill: $(".fill"),
      elapsed: $(".elapsed"), total: $(".total"), big: $(".diary .big"), small: $(".diary .small"),
      clock: $(".clock"), genre: $(".genre"), hours: $(".idle .hours"), week: $(".idle .week"), corner: $(".corner"),
      ridge: $(".ridge").getContext("2d"), disc: $(".disc").getContext("2d"), ribbon: $(".ribbon").getContext("2d"),
    };
    this._el.root.classList.toggle("beside", g.artistBesideTitle);
    this._el.root.classList.toggle("no-quiet", !g.showQuiet);
    this._el.cover.addEventListener("load", () => this._harvestCover());
    // the faces load after the first fit and change the text's size: fit again then
    globalThis.document?.fonts?.ready?.then(() => this._fitTitle());
    globalThis.document?.fonts?.addEventListener?.("loadingdone", () => this._fitTitle());
    this._applyColours();
    this._built = true;
  }

  /** dark | light: the scheme the screen shows now (the deck and its views follow it). */
  get scheme() { return this._look.scheme; }

  _state(id) { return id ? this._hass?.states?.[id] : undefined; }
  _value(id) { return this._state(id)?.state; }

  _update() {
    const c = this._cfg, el = this._el, hass = this._hass, p = c.prefix;
    // the look, set from the sofa
    const layout = String(this._value(`input_select.${p}_layout`) || "Sleeve").toLowerCase();
    const styleName = STYLES[this._value(`input_select.${p}_background_style`)] || "cover";
    const strength = Number.parseFloat(this._value(`input_number.${p}_background`));
    const look = { layout: LAYOUTS.includes(layout) ? layout : "sleeve", style: styleName, strength: Number.isFinite(strength) ? strength : 7,
      accent: this._value(`input_select.${p}_accent`),
      scheme: schemeOf(this._value(`input_select.${p}_scheme`), this._value("sun.sun")),
      neutralText: c.text_tint === "neutral" };
    if (look.style !== this._look.style || look.strength !== this._look.strength || look.accent !== this._look.accent
      || look.scheme !== this._look.scheme || look.neutralText !== this._look.neutralText) {
      this._look = look; this._colours = harvest(this._cols, look); this._applyColours();
    }
    el.root.classList.toggle("light", look.scheme === "light");
    this._look = look;
    // the cover's margin from the screen's edges, set from the sofa (px at the 720 px reference)
    const margin = Number.parseFloat(this._value(`input_number.${p}_cover_margin`));
    if (Number.isFinite(margin)) el.root.style.setProperty("--inset", `${Math.round(margin * this._geo.height / 720)}px`);
    const corner = Number.parseFloat(this._value(`input_number.${p}_corner`));
    el.corner.style.opacity = Number.isFinite(corner) ? (0.35 * corner / 100).toFixed(3) : 0;

    const player = this._state(c.media_player) || {}, a = player.attributes || {};
    const music = player.state === "playing" || player.state === "paused";
    this._playing = player.state === "playing";
    const src = sourceName(this._value(c.source_sensor) || a.source || "");
    // No cover: the home's logo for the app or source (an app's name is often the title), else the TV square.
    const art = a.entity_picture || logoFor(c.source_logos, a.app_name, a.media_title, src) || "";
    const second = a.media_artist || (a.entity_picture ? "" : src);
    const key = [a.media_title, second, art].join("|");
    if (music && key !== this._track) {
      this._track = key;
      // a short change (seen on the screen: the old track lingered while the new one played): the
      // new cover loads while the old fades out, the new text comes after 0.3 s
      if (art && globalThis.Image) { this._preload = new Image(); this._preload.crossOrigin = "anonymous"; this._preload.src = art; }
      el.text.style.opacity = 0;
      if (art) el.cover.style.opacity = 0;
      clearTimeout(this._swap);
      this._swap = setTimeout(() => {
        if (art) el.cover.src = art;
        else { this._cols = NO_COVER; this._colours = harvest(NO_COVER, this._look); this._applyColours(); }
        el.title.textContent = a.media_title || src;
        el.artist.textContent = second;
        this._sourceOnly = !a.media_artist;
        this._classes();
        this._fitTitle();
        el.text.style.opacity = 1;
      }, 300);
    }
    this._mode = { music, art: !!art };
    // the quiet line under the artist: the quality (the quality sensor, else the codec) and the bitrate
    // now, each only when known; where the music comes from is not shown
    const clean = (v) => String(v ?? "").replace(/^(unknown|unavailable)$/, "").trim();
    const codec = clean(this._value(c.codec_sensor)), bits = bitDepth(codec);
    el.q1.textContent = clean(this._value(c.quality_sensor))
      || (codecWord(codec) ? `${codecWord(codec)}${bits ? ` ${t(hass, "card.views.bits", { n: bits })}` : ""}` : "");
    el.q3.textContent = kbps(this._value(c.bitrate_sensor));
    // a record on the turntable (the deck's side timer): the side's minutes stand where the stream's
    // format would, which a turntable does not have
    const side = this.side;
    if (side && side.state === "playing") {
      el.q1.textContent = t(hass, "card.side_minutes", { n: Math.floor(side.elapsedS / 60) }); el.q3.textContent = "";
    } else if (side && side.state === "ended") {
      el.q1.textContent = t(hass, "card.side_ended", { n: Math.round((side.lengthS || 0) / 60) }); el.q3.textContent = "";
    }
    // the line takes height: the title and artist fit again when it appears or goes
    const quiet = `${el.q1.textContent}|${el.q3.textContent}`;
    if (quiet !== this._quiet) { this._quiet = quiet; this._fitTitle(); }
    // the album's genre, only while the genre sensor names the album that plays
    const gs = this._state(`sensor.${c.prefix}_genre`);
    const genre = music && gs && !["unknown", "unavailable", ""].includes(gs.state) && gs.attributes?.album === a.media_album_name ? gs.state : "";
    el.genre.textContent = genre;
    const hadGenre = this._genre; this._genre = !!genre;
    if (hadGenre !== this._genre) { this._classes(); this._fitTitle(); }   // the badge moves the text down
    // the levels, apart from the music
    const vol = a.volume_level;
    el.vol.classList.toggle("empty", vol == null);
    el.vol.querySelector(".v").textContent = vol == null ? "" : `${Math.round(vol * 100)} %`;
    el.vol.setAttribute("aria-label", t(hass, "card.volume"));
    const lvl = roomLevel(this._value(c.level_sensor), this._value(c.level_offset));
    if (lvl !== null) this._db = this._db === null ? lvl : this._db + (lvl - this._db) * 0.08;
    if (this._db !== null && Date.now() - this._dbAt > 2000) { this._dbAt = Date.now(); el.db.querySelector(".v").textContent = `${Math.round(this._db)} dB`; }
    el.db.classList.toggle("empty", this._db === null);
    el.db.setAttribute("aria-label", t(hass, "card.room"));
    // time
    this._dur = Number.parseFloat(a.media_duration) || 0;
    this._pos = Number.parseFloat(a.media_position) || 0;
    this._posAt = a.media_position_updated_at ? Date.parse(a.media_position_updated_at) : Date.now();
    // listening hours
    const today = hoursMinutes(this._value(c.hours_today)), week = Math.round(Number.parseFloat(this._value(c.hours_week)) || 0);
    el.big.textContent = t(hass, "card.hours_minutes", today);
    el.small.textContent = t(hass, "card.today_week", { n: week });
    el.hours.textContent = `${t(hass, "card.hours_minutes", today)} ${t(hass, "card.today")}`;
    el.week.textContent = t(hass, "card.week", { n: week });
    // the room's sound
    const bands = parseSpectrum(this._value(c.spectrum_sensor));
    if (bands.length) this._spectrum.feed(bands);
    this._hasSound = bands.length > 0;
    this._classes();
  }

  _classes() {
    const el = this._el, m = this._mode || {}, l = this._look.layout;
    const keep = ["beside", "no-quiet", "light"].filter((k) => el.root.classList.contains(k));
    el.root.className = ["root", l === "diary" ? "diary-l" : l, ...keep,
      !m.music ? "mode-idle" : "", this._genre ? "has-genre" : "", m.music && !m.art ? "no-art" : "", this._dur > 0 ? "has-progress" : "",
      this._sourceOnly ? "source-only" : "", this._value(`input_boolean.${this._cfg.prefix}_grain`) === "on" ? "with-grain" : ""]
      .filter(Boolean).join(" ");
    if (l !== this._lastLayout) { this._lastLayout = l; this._fitTitle(); }
  }

  _fitTitle() {
    const g = this._geo, l = this._look.layout, el = this._el.title;
    const [max, min, lines] = l === "diary" ? [Math.round(g.title * 0.76), Math.round(g.title * 0.62), 2]
      : l === "portrait" ? [Math.round(g.title * 0.62), Math.round(g.title * 0.53), 1]
        : [g.title, Math.round(g.title * 0.74), g.artistBesideTitle ? 1 : 2];
    let size = max; el.style.fontSize = `${size}px`;
    if (g.artistBesideTitle) {   // one line: shrink to 60 % at most, then the ellipsis cuts it
      while (size > g.title * 0.6 && el.scrollWidth > el.clientWidth + 1) { size -= 4; el.style.fontSize = `${size}px`; }
      return;
    }
    while (size > min && el.scrollHeight > size * 1.02 * lines + 4) { size -= 4; el.style.fontSize = `${size}px`; }
    // a long artist line (five names) shrinks first, then the title, until both fit the text's box
    const art = this._el.artist, box = this._el.text, base = l === "diary" ? Math.round(g.artist * 0.72) : l === "portrait" ? Math.round(g.artist * 0.64) : g.artist;
    let as = base; art.style.fontSize = "";
    const css = globalThis.getComputedStyle ? getComputedStyle(box) : null;
    const room = () => box.clientHeight - (css ? Number.parseFloat(css.paddingTop) + Number.parseFloat(css.paddingBottom) : 0);
    const used = () => [...box.children].reduce((h, ch) => h + ch.offsetHeight, 0) + (this._el.q1.parentElement.offsetHeight ? s30(g) : 0);
    if (!box.clientHeight) return;   // not laid out (tests)
    // The hierarchy holds whatever fits: the title at least 1.3 times the artist, the artist above the
    // quality line (seen on the screen: with the genre badge the title shrank below the artist).
    // When space runs short all three shrink together: artist at most 1/1.3 of the title, the quality
    // line at most 1/1.25 of the artist.
    const RATIO = 1.3, QRATIO = 1.25, quietEl = this._el.q1.parentElement;
    const quietFloor = Math.round(g.quiet * 0.6), artFloor = Math.round(quietFloor * QRATIO), titleFloor = Math.round(artFloor * RATIO);
    quietEl.style.fontSize = "";
    const setArtist = (v) => { as = v; art.style.fontSize = `${as}px`; };
    const keepRatio = () => {
      if (size < as * RATIO) setArtist(Math.max(artFloor, Math.floor(size / RATIO)));
      const q = Math.max(quietFloor, Math.min(g.quiet, Math.floor(as / QRATIO)));
      quietEl.style.fontSize = q < g.quiet ? `${q}px` : "";
    };
    keepRatio();
    // a long artist line (five names) shrinks first, then title and artist together
    while (as > Math.max(artFloor, base * 0.6) && art.scrollHeight > as * (1.05 + 0.14) + 4 && used() > room()) setArtist(as - 4);
    while (size > titleFloor && used() > room()) { size -= 4; el.style.fontSize = `${size}px`; keepRatio(); }
  }

  _harvestCover() {
    try {
      const cv = document.createElement("canvas"); cv.width = cv.height = 48;
      const ctx = cv.getContext("2d"); ctx.drawImage(this._el.cover, 0, 0, 48, 48);
      const cols = clusters(ctx.getImageData(0, 0, 48, 48).data);
      if (cols.length) { this._cols = cols; this._colours = harvest(cols, this._look); this._applyColours(); }
    } catch (err) { /* a cover from another origin cannot be read: keep the last colours */ }
    this._el.cover.style.opacity = 1;
  }

  _applyColours() {
    const c = this._colours, s = this._el.root.style;
    for (const k of ["field", "tint", "fill", "ink", "ink2", "ink3", "surface"]) s.setProperty(`--${k}`, c[k]);
    s.setProperty("--fill-alpha", String(c.fillAlpha));
  }

  async _loadToday() {
    const id = this._cfg?.playing_sensor;
    if (!id || !this._hass?.callApi) return;
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    try {
      const rows = await this._hass.callApi("GET",
        `history/period/${encodeURIComponent(midnight.toISOString())}?filter_entity_id=${id}&minimal_response&no_attributes`);
      this._spans = spans((rows || [])[0], midnight, new Date());
    } catch (err) { /* keep the last ribbon */ }
  }

  _frame(now) {
    if (!this._built) return;
    const dt = Math.min(0.1, (now - this._last) / 1000); this._last = now;
    const g = this._geo, l = this._look.layout, el = this._el;
    this._spectrum.ease(dt, this._playing);
    // a canvas that cannot draw (no 2D context, e.g. in tests) is skipped
    if (l === "record" && el.disc) this._drawDisc(dt);
    else if ((l === "sleeve" || l === "portrait") && this._hasSound && el.ridge) this._drawRidge(l);
    else el.ridge?.clearRect(0, 0, g.fieldWidth, g.height);
    if (this._dur > 0) {
      const at = Math.min(this._dur, this._pos + (this._playing ? (Date.now() - this._posAt) / 1000 : 0)), pct = 100 * at / this._dur;
      el.bar.style.width = `${pct}%`;
      el.fill.style.width = `${g.fieldWidth * pct / 100}px`;
      const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
      el.elapsed.textContent = mmss(at); el.total.textContent = mmss(this._dur);
    }
    if (l === "diary" && el.ribbon) this._drawRibbon();
    const d = new Date();
    el.clock.textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  _drawRidge(l) {
    const g = this._geo, ctx = this._el.ridge, w = g.fieldWidth, h = g.height, sc = h / 720;
    const top = (l === "portrait" ? 40 : 500) * sc, depth = (l === "portrait" ? 400 : 200) * sc;
    const shown = this._spectrum.shown, n = shown.length - 1;
    const pts = shown.map((v, k) => [(k / n) * w, top + depth - (0.06 + 0.94 * v) * depth * 0.85]);
    const path = () => {
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 0; k < n; k++) {
        const p0 = pts[Math.max(0, k - 1)], p1 = pts[k], p2 = pts[k + 1], p3 = pts[Math.min(n, k + 2)];
        ctx.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
      }
    };
    ctx.clearRect(0, 0, w, h);
    path(); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
    ctx.globalAlpha = this._colours.fillAlpha * (l === "portrait" ? 1.3 : 1); ctx.fillStyle = this._colours.fill; ctx.fill();
    path(); ctx.globalAlpha = 0.6; ctx.strokeStyle = this._colours.tint; ctx.lineWidth = 3; ctx.stroke(); ctx.globalAlpha = 1;
    // the line fades out before the levels, so they sit on calm ground
    const from = w - 470 * g.width / 1920, to = w - 250 * g.width / 1920;
    const fade = ctx.createLinearGradient(from, 0, to, 0);
    fade.addColorStop(0, "rgba(0,0,0,0)"); fade.addColorStop(1, "rgba(0,0,0,1)");
    ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = fade; ctx.fillRect(from, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
  }

  _drawDisc(dt) {
    const g = this._geo, ctx = this._el.disc, sc = g.height / 720, w = 780 * sc, h = g.height;
    const cx = 390 * sc, cy = h / 2, R = 340 * sc, c = this._colours, shown = this._spectrum.shown;
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = 1; ctx.fillStyle = c.surface; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    // grooves: the bands from the outside (bass) inwards, each a few rings lit by its band
    for (let k = 0; k < shown.length; k++) {
      for (let j = 0; j < 3; j++) {
        ctx.beginPath(); ctx.arc(cx, cy, R - 14 * sc - (k * 3 + j) * 2.25 * sc, 0, Math.PI * 2);
        ctx.strokeStyle = c.tint; ctx.globalAlpha = 0.05 + 0.32 * shown[k]; ctx.lineWidth = 1; ctx.stroke();
      }
    }
    // a slow sheen, one turn in two minutes
    this._spin = (this._spin || 0) + dt * (Math.PI * 2 / 120);
    if (ctx.createConicGradient) {
      const sheen = ctx.createConicGradient(this._spin, cx, cy);
      for (const [at, a] of [[0, 0], [0.06, 0.07], [0.12, 0], [0.5, 0], [0.56, 0.05], [0.62, 0]]) sheen.addColorStop(at, `rgba(255,255,255,${a})`);
      ctx.globalAlpha = 1; ctx.fillStyle = sheen; ctx.beginPath(); ctx.arc(cx, cy, R - 10 * sc, 0, Math.PI * 2); ctx.arc(cx, cy, 120 * sc, 0, Math.PI * 2, true); ctx.fill("evenodd");
    }
    // on a record, the stylus walks from the edge to the label over a typical side (22 min)
    const side = this.side;
    if (side && (side.state === "playing" || side.state === "ended")) {
      const f = side.state === "ended" ? 1 : Math.min(1, side.elapsedS / 1320);
      const r = R - 16 * sc - f * (R - 150 * sc), ang = -Math.PI / 4;
      const sx = cx + r * Math.cos(ang), sy = cy + r * Math.sin(ang), px = cx + 300 * sc, py = cy - 330 * sc;
      ctx.globalAlpha = 0.85; ctx.strokeStyle = c.ink2; ctx.lineWidth = 4 * sc; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(sx, sy); ctx.stroke();
      ctx.fillStyle = c.ink2; ctx.beginPath(); ctx.arc(px, py, 12 * sc, 0, Math.PI * 2); ctx.fill();
    }
    // the label in the cover's colour, and the spindle hole
    ctx.globalAlpha = 1; ctx.fillStyle = c.tint; ctx.beginPath(); ctx.arc(cx, cy, 112 * sc, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c.field; ctx.beginPath(); ctx.arc(cx, cy, 9 * sc, 0, Math.PI * 2); ctx.fill();
  }

  _drawRibbon() {
    const ctx = this._el.ribbon, w = ctx.canvas.width, h = ctx.canvas.height, c = this._colours;
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = c.fillAlpha * 0.8; ctx.fillStyle = c.fill; ctx.beginPath(); ctx.roundRect(0, 0, w, h, 8); ctx.fill();
    ctx.globalAlpha = 0.8;
    for (const [a, b] of this._spans) { const x = w * a / 1440, x2 = Math.max(x + 3, w * b / 1440); ctx.beginPath(); ctx.roundRect(x, 0, x2 - x, h, 6); ctx.fill(); }
    const d = new Date(), nx = w * (d.getHours() * 60 + d.getMinutes()) / 1440;
    ctx.globalAlpha = 0.9; ctx.fillStyle = c.ink; ctx.fillRect(nx - 1.5, 0, 3, h); ctx.globalAlpha = 1;
  }
}

// The two faces (Newsreader for titles, Manrope for the rest), loaded once into the page: a font
// declared in the shadow root does not load, the document's does.
const FONTS = "https://fonts.googleapis.com/css2?family=Manrope:wght@500;600&family=Newsreader:opsz,wght@6..72,400;6..72,500&display=swap";
if (globalThis.document?.head && !document.head.querySelector(`link[href="${FONTS}"]`)) {
  const link = document.createElement("link"); link.rel = "stylesheet"; link.href = FONTS; document.head.appendChild(link);
}

if (!customElements.get("media-screen-card")) customElements.define("media-screen-card", MediaScreenCard);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "media-screen-card")) {
  window.customCards.push({ type: "media-screen-card", name: "Media screen", description: "Now playing for a screen across the room (SPEC-065)" });
}
