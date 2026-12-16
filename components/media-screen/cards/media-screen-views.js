// The media screen's views beside now playing (SPEC-067, prototype): Room (the level now, the last
// evenings, this week's hearing allowance), Lyrics (time-synced lines), Sound (format, dynamics now,
// level), Rhythm (the tempo and the bar as a wheel, from the live feed's tempo tracker, SPEC-085),
// Mood (the album's genre family and the track's energy as a trace, an aura riding its end, SPEC-086),
// Evening (the evening's tracks as colour bands, SPEC-086),
// Listening (this week's hours per source, each in its own colour, quality share), Genres (this
// week's hours per genre) and Vinyl (the side
// timer on a groove spiral). Each view is one calm instrument for 3 m, in the colours of the current
// colour scheme; media-screen-deck.js shows one at a time. The now playing card is not touched.

import { RollingMean, levelWord } from "./lib/dose.js";
import { parseLrc, lyricAt, lrclibUrl, lrclibSearchUrl, pickSynced, positionNow } from "./lib/lyrics.js";
import { Crest, CREST_MAX } from "./lib/dynamics.js";
import { codecWord, bitDepth, isLossy } from "./lib/format.js";
import { sourceColour } from "./lib/accents.js";
import { SmoothBands } from "./lib/window.js";
import { genreTotals, genreShelf } from "./lib/genres.js";
import { BEATS, OnsetRing, RhythmWatch, barPhase, beatAt, flashEvery, litTick, pickBoard, timed, trusted, gridCells, STEPS, BeatClock, easeCells, rhythmColour, bandColours } from "./lib/rhythm.js";
import { moodColour } from "./lib/mood.js";
import { SLOT, traceLayout, tracePath, auraCentre, clock } from "./lib/trace.js";
import { SpectrumRing, SpectrumBars, QuietWatch, spectrumBoard, freePhase, wheelMap, radarFade, barTurn, barAlpha, grain, BarPaint, barPaintMap, PAINT_SUB, PAINT_RAD, FREE_TURN_MS, BANDS, SECTORS, groupOf } from "./lib/spectrum.js";
import { BOOM_DB, COLS, FULL_DB, NOTES, NOTE_LO, ROWS, midiName, noteLabel, spokes } from "./lib/boomy.js";
import { axis, curveRuns, dbRange, noteBars, easeCurve, modelFit, compareHeadline, EASE_S } from "./lib/room-curve.js";
import { bandWidths, fingerprintLevels, mosaicLayout, FP_COLS, FP_ROWS, FP_GROUPS } from "./lib/evening.js";
import { footerModel, trackLine, fillTrackLine, progressBar, fillProgress, positionAt, clockOf } from "./lib/footer.js";
import { bandLanes, curveBars, laneBars } from "./lib/track-curve.js";
import { LiveEdge } from "./lib/key-curve.js";
import { keyRuns, nowFacts, timeAxis, trackStart, trackTop, levelOf, trackRange, balance, isMusic, cellAt, trackKey, columnKey, columnSource, realLoudness } from "./lib/landscape.js";
import { GROUPS, ramp, rampAt, cellColour, keyColour, chordColour, clearKey, oklchRgb } from "./lib/key-colour.js";
import { hoursMinutes } from "./lib/today.js";
import { createT, language } from "./lib/i18n.js";
import en from "../translations/en.json" with { type: "json" };
import de from "../translations/de.json" with { type: "json" };
import pl from "../translations/pl.json" with { type: "json" };

const tr = createT({ en, de, pl });

const fmt = (n, d = 0) => (Number.isFinite(n) ? n.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d }).replace(/,/g, " ") : "–");
/** Hours: one decimal below 10, none above; no trailing .0. */
const hrs = (h) => (Number.isFinite(h) ? fmt(h, h < 10 && Math.round(h * 10) % 10 ? 1 : 0) : "–");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** The views' shared stylesheet, in the 720 px reference scaled to the class. */
export function viewStyle(g) {
  const s = (v) => Math.round(v * g.height / 720);
  return `
.view { position: absolute; inset: 0; background: var(--field); color: var(--ink); overflow: hidden;
  font-family: Manrope, system-ui, sans-serif; font-variant-numeric: tabular-nums; opacity: 0; transition: opacity 1.2s ease; }
.view.on { opacity: 1; }
.serif { font-family: Newsreader, Georgia, serif; font-weight: 400; }
.caption { position: absolute; left: ${s(96)}px; bottom: ${s(52)}px; right: ${s(96)}px; font-size: ${s(40)}px; color: var(--ink3);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.caption .serif { color: var(--ink2); margin-right: ${s(28)}px; }
.quiet { color: var(--ink3); }

/* room */
.room .now { position: absolute; left: ${s(96)}px; top: ${s(92)}px; }
.room .db { font-size: ${s(230)}px; font-weight: 500; line-height: 0.8; letter-spacing: -0.03em; }
.room .db small { font-size: ${s(64)}px; color: var(--ink3); letter-spacing: 0; margin-left: ${s(14)}px; }
.room .word { font-size: ${s(84)}px; color: var(--ink2); margin-top: ${s(30)}px; }
.room .peak { font-size: ${s(42)}px; margin-top: ${s(34)}px; }
.room .evenings { position: absolute; left: ${s(800)}px; top: ${s(110)}px; width: ${s(520)}px; height: ${s(440)}px; }
.room .ring { position: absolute; right: ${s(96)}px; top: ${s(96)}px; width: ${s(440)}px; height: ${s(440)}px; }
.room .share { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.room .share b { font-size: ${s(118)}px; font-weight: 500; line-height: 1; }
.room .share span { font-size: ${s(36)}px; color: var(--ink3); margin-top: ${s(16)}px; line-height: 1.2; max-width: ${s(260)}px; }

/* lyrics */
.lyrics .art { position: absolute; left: var(--inset, ${g.inset}px); top: var(--inset, ${g.inset}px); width: calc(${g.cover}px - 2 * var(--inset, ${g.inset}px));
  height: calc(${g.cover}px - 2 * var(--inset, ${g.inset}px)); object-fit: cover; }
.lyrics .lines { position: absolute; left: ${g.cover + g.side}px; right: ${g.side}px; top: 0; bottom: ${s(120)}px;
  display: flex; flex-direction: column; justify-content: center; }
/* sized to be read across the room (2026-12-13: "people cannot read it from the distance"); the previous
   line is gone to make the room: only the sung line and the next one */
.lyrics .next { font-size: ${s(60)}px; line-height: 1.15; color: var(--ink3); min-height: ${s(69)}px; text-wrap: balance;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.lyrics .cur { font-size: ${s(124)}px; line-height: 1.08; margin: ${s(24)}px 0; min-height: ${s(134)}px; text-wrap: balance;
  display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; transition: opacity 0.2s ease; }
.lyrics .cur.long { font-size: ${s(100)}px; } .lyrics .cur.longer { font-size: ${s(76)}px; }
.lyrics .status { font-size: ${s(64)}px; color: var(--ink3); }
.lyrics .count { display: flex; gap: ${s(18)}px; height: ${s(16)}px; margin-bottom: ${s(10)}px; }
.lyrics .count i { width: ${s(14)}px; height: ${s(14)}px; border-radius: 50%; background: var(--tint); opacity: 0; transition: opacity 0.3s ease; }
.lyrics .count i.on { opacity: 0.85; }
.lyrics .note { font-size: ${s(26)}px; margin-top: ${s(28)}px; }
.lyrics .untimed .cur { font-size: ${s(60)}px; line-height: 1.15; color: var(--ink2); margin: ${s(10)}px 0; min-height: ${s(69)}px; }
.lyrics .caption { left: ${g.cover + g.side}px; }

/* sound */
.sound .row { position: absolute; left: ${s(96)}px; right: ${s(96)}px; top: ${s(96)}px; bottom: ${s(150)}px; display: grid;
  grid-template-columns: 1fr 1.5fr 1fr; column-gap: ${s(96)}px; }
.sound .inst { display: flex; flex-direction: column; justify-content: flex-start; min-width: 0; }
.sound .codec { font-size: ${s(150)}px; line-height: 0.9; }
.sound .depth { font-size: ${s(58)}px; color: var(--ink2); margin-top: ${s(26)}px; }
.sound .big { font-size: ${s(96)}px; font-weight: 500; line-height: 1; }
.sound .big small { font-size: ${s(44)}px; color: var(--ink3); margin-left: ${s(12)}px; font-weight: 500; }
.sound .label { font-size: ${s(36)}px; color: var(--ink3); margin-top: ${s(18)}px; }
.sound .kbps { margin-top: ${s(64)}px; }
.sound .scale { margin-top: ${s(38)}px; width: 100%; height: ${s(230)}px; }

/* genres: the names as MusicBrainz gives them, so the name column is wider than Listening's */
.genres .hours { position: absolute; left: ${s(96)}px; top: ${s(92)}px; width: ${s(640)}px; }
.genres .h { font-size: ${s(230)}px; font-weight: 500; line-height: 0.8; letter-spacing: -0.03em; }
.genres .wk { font-size: ${s(66)}px; color: var(--ink2); margin-top: ${s(30)}px; white-space: nowrap; }
.genres .all { font-size: ${s(42)}px; margin-top: ${s(34)}px; }
.genres .shelf { position: absolute; left: ${s(760)}px; right: ${s(96)}px; top: ${s(84)}px; display: flex; flex-direction: column; gap: ${s(22)}px; }
.genres .src { display: grid; grid-template-columns: ${s(440)}px 1fr ${s(150)}px; align-items: center; column-gap: ${s(28)}px; font-size: ${s(48)}px; line-height: 1; }
.genres .src .name { color: var(--c); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.genres .src .bar { height: ${s(30)}px; border-radius: ${s(15)}px; background: color-mix(in srgb, var(--ink3) 14%, transparent); }
.genres .src .bar b { display: block; height: 100%; min-width: ${s(30)}px; border-radius: ${s(15)}px; background: var(--c); }
.genres .src .hrs { color: var(--ink2); text-align: right; }

/* listening */
.listening .hours { position: absolute; left: ${s(96)}px; top: ${s(92)}px; }
.listening .hours .h { font-size: ${s(230)}px; font-weight: 500; line-height: 0.8; letter-spacing: -0.03em; }
.listening .hours .h small { font-size: ${s(64)}px; color: var(--ink3); letter-spacing: 0; margin-left: ${s(14)}px; }
.listening .wk { font-size: ${s(84)}px; color: var(--ink2); margin-top: ${s(30)}px; }
.listening .tracks { font-size: ${s(42)}px; margin-top: ${s(34)}px; }
.listening .shelf { position: absolute; left: ${s(760)}px; right: ${s(96)}px; top: ${s(84)}px; display: flex; flex-direction: column; gap: ${s(22)}px; }
.listening .src { display: grid; grid-template-columns: ${s(250)}px 1fr ${s(150)}px; align-items: center; column-gap: ${s(28)}px; font-size: ${s(48)}px; line-height: 1; }
.listening .src .name { color: var(--c); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.listening .src .bar { height: ${s(30)}px; border-radius: ${s(15)}px; background: color-mix(in srgb, var(--ink3) 14%, transparent); }
.listening .src .bar b { display: block; height: 100%; min-width: ${s(30)}px; border-radius: ${s(15)}px; background: var(--c); }
.listening .src .hrs { color: var(--ink2); text-align: right; }
.listening .quality { position: absolute; left: ${s(760)}px; right: ${s(96)}px; bottom: ${s(70)}px; }
.listening .qbar { display: flex; height: ${s(12)}px; border-radius: ${s(6)}px; overflow: hidden; background: color-mix(in srgb, var(--ink3) 25%, transparent); }
.listening .qbar b { height: 100%; background: var(--ink2); }
.listening .qbar b:nth-child(2) { background: var(--tint); } .listening .qbar b:nth-child(3) { background: var(--fill); } .listening .qbar b:nth-child(4) { background: var(--ink3); }
.listening .qtext { font-size: ${s(40)}px; color: var(--ink3); margin-top: ${s(18)}px; display: flex; flex-wrap: wrap; column-gap: ${s(40)}px; }

/* vinyl */
.vinyl canvas { position: absolute; left: ${s(40)}px; top: 0; }
.vinyl .side { position: absolute; left: ${s(860)}px; right: ${s(96)}px; top: 0; bottom: ${s(80)}px; display: flex; flex-direction: column; justify-content: center; }
.vinyl .min { font-size: ${s(230)}px; font-weight: 500; line-height: 0.8; letter-spacing: -0.03em; }
.vinyl .min small { font-size: ${s(64)}px; color: var(--ink3); letter-spacing: 0; margin-left: ${s(14)}px; }
.vinyl .say { font-size: ${s(84)}px; color: var(--ink2); margin-top: ${s(30)}px; line-height: 1.1; }
.vinyl .hint { font-size: ${s(42)}px; color: var(--ink3); margin-top: ${s(26)}px; }
/* sound map (SPEC-067 Amendment 2): the measurements on the left, the room on the right */
.sound_map .strip { position: absolute; left: ${s(96)}px; top: ${s(72)}px; bottom: ${s(48)}px; width: ${s(600)}px;
  display: flex; flex-direction: column; }
.sound_map .db { font-size: ${s(200)}px; font-weight: 500; line-height: 0.8; letter-spacing: -0.03em; }
.sound_map .db small { font-size: ${s(60)}px; color: var(--ink3); letter-spacing: 0; margin-left: ${s(14)}px; }
.sound_map .figs { font-size: ${s(46)}px; color: var(--ink2); margin-top: ${s(34)}px; white-space: nowrap; }
.sound_map .win { font-size: ${s(34)}px; margin-top: ${s(10)}px; }
.sound_map .spec { width: 100%; height: ${s(140)}px; margin-top: auto; flex: 0 0 auto; }
.sound_map .marks { display: flex; justify-content: space-between; font-size: ${s(28)}px; margin-top: ${s(8)}px; }
.sound_map .mapline { font-size: ${s(36)}px; margin-top: ${s(18)}px; }
.sound_map .plan { position: absolute; left: ${s(760)}px; right: ${s(40)}px; top: ${s(24)}px; bottom: ${s(24)}px; }
.sound_map .plan floorplan-card { display: block; width: 100%; height: 100%;
  --ha-card-background: transparent; --card-background-color: var(--field, #000); --ha-card-box-shadow: none; --ha-card-border-width: 0;
  /* the plan's lines and labels in the screen's inks, so the light scheme reaches it too */
  --primary-text-color: var(--ink); --secondary-text-color: var(--ink3); --divider-color: color-mix(in srgb, var(--ink3) 45%, transparent); }
/* the room's modes (SPEC-087): its tones on the left, the space on the right (the screen's rule:
   what is read on the left, what is seen on the right), read from the sofa */
.sound_map.modes .strip { display: none; }
.sound_map.modes .plan { left: ${s(96 + 780 + 48)}px; right: ${s(24)}px; top: ${s(8)}px; bottom: ${s(8)}px; }
.sound_map .modes-panel { display: none; }
.sound_map.modes .modes-panel { display: flex; flex-direction: column; position: absolute; left: ${s(96)}px; width: ${s(780)}px;
  top: ${s(48)}px; bottom: ${s(36)}px; }
/* the head: one line of a fixed height whatever it holds (a note and its frequency, a third, quiet), so
   nothing under it moves (the owner, 2026-12-13: the layout as constant as possible) */
.modes-panel .head { display: flex; align-items: baseline; gap: ${s(28)}px; height: ${s(100)}px; white-space: nowrap; overflow: hidden; }
.modes-panel .note { font-size: ${s(96)}px; font-weight: 500; line-height: 1; letter-spacing: -0.03em; white-space: nowrap; }
/* the tones' strip keeps the foot of the column whatever the lines above take */
.modes-panel .axis { position: absolute; left: 0; right: 0; bottom: 0; }
/* a third or quiet runs longer than a note: the scale's 84 px word, on the same one line */
.modes-panel .note.third, .modes-panel .note.calm { font-size: ${s(84)}px; line-height: 1.05; letter-spacing: 0; }
.modes-panel .note.calm { color: var(--ink3); }
.modes-panel .freq { font-size: ${s(54)}px; line-height: 1.2; color: var(--modes-lead, var(--ink2)); }
.modes-panel .note .v { color: var(--modes-lead, inherit); }
/* the ringing bar keeps its slot when it goes (an empty .slot), so nothing below it moves; no small
   words (the owner: unreadable from the sofa) */
.modes-panel .ring, .modes-panel .slot.s-ring { height: ${s(28)}px; margin-top: ${s(12)}px; }
/* a poor fit on the list's top line, left of the dB, in readable type */
.modes-panel .active .cap .poor { font-size: ${s(40)}px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.modes-panel .ring .bar { display: block; height: ${s(10)}px; margin-top: ${s(9)}px; background: color-mix(in srgb, var(--ink3) 20%, transparent); }
.modes-panel .ring .bar b { display: block; height: 100%; background: var(--ink2); }
.modes-panel .poor { color: var(--ink2); }
.modes-panel .ticks { display: block; width: 100%; height: ${s(56)}px; }
.modes-panel .tick { fill: var(--ink3); opacity: 0.35; }
.modes-panel .tick.on { fill: var(--ink2); opacity: 1; }
.modes-panel .tick.lead { fill: var(--modes-lead, var(--tint, var(--ink))); opacity: 1; }
/* its top line (with the dB) at a fixed place, room for 4 rows under it: 1 to 4 rows and whatever is
   said above never move it. Midway between the head's words and the axis's ticks, as the eye reads it
   (the owner, 2026-12-13, twice: the rows read closer to the ticks, so the block sits a little above
   the geometric middle). Cap 72 + 4 × (40 + 6) = 256, its top 218 + 256 = 474 over the foot. */
.modes-panel .active { position: absolute; left: 0; right: 0; top: calc(100% - ${s(218 + 256)}px); }
.modes-panel .active .cap { display: flex; justify-content: space-between; align-items: baseline; height: ${s(72)}px; font-size: ${s(30)}px; color: var(--ink3); }
.modes-panel .active .lvl { font-size: ${s(64)}px; font-weight: 500; color: var(--ink); letter-spacing: -0.02em; }
.modes-panel .active .lvl small { font-size: ${s(32)}px; color: var(--ink3); letter-spacing: 0; }
.modes-panel .active .row { display: flex; align-items: center; gap: ${s(24)}px; height: ${s(40)}px; font-size: ${s(36)}px; line-height: 1.1; color: var(--ink3); margin-top: ${s(6)}px; }
.modes-panel .active .lab { flex: 0 0 ${s(300)}px; white-space: nowrap; }
.modes-panel .active .bar { flex: 1 1 auto; height: ${s(12)}px; background: color-mix(in srgb, var(--ink3) 18%, transparent); }
.modes-panel .active .bar b { display: block; height: 100%;
  background: color-mix(in srgb, var(--ink) calc(var(--share, 1) * 100%), color-mix(in srgb, var(--ink3) 55%, transparent)); }
.modes-panel .active .row.lead { color: var(--ink); }
.modes-panel .active .row.lead .bar b { background: var(--modes-lead, var(--tint, var(--ink))); }
.modes-panel .hz { position: relative; height: ${s(34)}px; font-size: ${s(28)}px; color: var(--ink3); margin-top: ${s(6)}px; }
.modes-panel .hz span { position: absolute; top: 0; transform: translateX(-50%); white-space: nowrap; }
.modes-panel .hz span:first-child { transform: none; } .modes-panel .hz span:last-child { transform: translateX(-100%); }
/* rhythm (SPEC-085 §7): the tempo on the left, the bar as a wheel on the right. Every slot is fixed: the
   number keeps its box whatever its width or state (searching dims it, no music shows a dash), the bar
   under it its length */
.rhythm .tempo { position: absolute; left: ${s(96)}px; top: ${s(132)}px; width: ${s(640)}px; }
.rhythm .bpm { white-space: nowrap; }
.rhythm .bpm .v { display: inline-block; width: ${s(380)}px; text-align: right; font-size: ${s(200)}px; font-weight: 500; line-height: 0.8; letter-spacing: -0.03em; }
.rhythm .bpm small { font-size: ${s(60)}px; color: var(--ink3); margin-left: ${s(14)}px; }
.rhythm .conf { margin-top: ${s(56)}px; width: ${s(640)}px; height: ${s(16)}px; border-radius: ${s(8)}px; overflow: hidden;
  background: color-mix(in srgb, var(--ink3) 18%, transparent); }
/* the number and the bar in full colour in every state, no dimming (the owner, 2026-12-14: the grey
   searching state looked faded next to the coloured grid and wheel); the line under the bar says
   whether the beat is still being sought */
.rhythm .conf b { display: block; height: 100%; width: 0; background: var(--rhythm, var(--tint)); }
.rhythm .bpm .v { color: var(--ink); }
.rhythm .wheel { position: absolute; left: ${s(1032)}px; top: ${s(80)}px; width: ${s(560)}px; height: ${s(560)}px; }
/* the bar's grid (SPEC-085 Amendment 1) in the left column under the tempo, the wheel alone on the
   right (the owner, 2026-12-14: both halves filled); a canvas does not stretch between left and right,
   so its size is set; low (108 px) and its foot on the wheel's, so the left column reads as the number first
   (the owner, 2026-12-14: the left side was crowded) */
.rhythm .grid { position: absolute; left: ${s(96)}px; top: ${s(532)}px; width: ${s(640)}px; height: ${s(108)}px; }
/* SPEC-085 Amendment 2 (the owner picked sketch B, 2026-12-15): the bar's grid folded into the wheel (16 steps on
   three rings, bass inside), so the rhythm is drawn once; left the track on top, the tempo large, the bar's four
   beats counted under it, and the track's progress at the foot; no confidence bar (two orange bars read alike) */
.rhythm.seq .tline { position: absolute; left: ${s(96)}px; top: ${s(36)}px; width: ${s(900)}px; font-size: ${s(64)}px; line-height: ${s(76)}px;
  font-weight: 500; color: var(--ink); }
.rhythm.seq .tline .tt, .rhythm.seq .tline .ta { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rhythm.seq .tline .ta { font-size: ${s(44)}px; line-height: ${s(56)}px; font-weight: 400; color: var(--ink2); }
.rhythm.seq .tempo { top: ${s(230)}px; width: ${s(880)}px; }
.rhythm.seq .bpm .v { width: auto; text-align: left; font-size: ${s(220)}px; }
.rhythm.seq .bpm small { font-size: ${s(64)}px; }
.rhythm.seq .conf, .rhythm.seq .grid { display: none; }
.rhythm.seq .pips { display: flex; gap: ${s(22)}px; margin-top: ${s(64)}px; }
.rhythm.seq .pips i { font-style: normal; width: ${s(78)}px; height: ${s(78)}px; border-radius: 50%; display: grid; place-items: center;
  font-size: ${s(34)}px; color: var(--ink3); background: color-mix(in srgb, var(--ink3) 18%, transparent); }
.rhythm.seq .pips i.on { background: var(--rhythm, var(--tint)); color: var(--field, #000); }
.rhythm.seq .tempo.held .pips i.on { opacity: 0.6; }
.rhythm.seq.empty .pips { display: none; }
.rhythm.seq .wheel { left: ${s(1200)}px; }
.rhythm.seq .tprog { position: absolute; left: ${s(96)}px; top: ${s(600)}px; width: ${s(880)}px; }
.rhythm.seq .tprog .tbar { height: ${s(6)}px; border-radius: ${s(3)}px; overflow: hidden; background: color-mix(in srgb, var(--ink3) 28%, transparent); }
.rhythm.seq .tprog .tbar b { display: block; height: 100%; width: 0; background: var(--ink2); }
.rhythm.seq .tprog.nodur .tbar { visibility: hidden; }
.rhythm.seq .tprog .ttimes { display: flex; justify-content: space-between; margin-top: ${s(10)}px; font-size: ${s(30)}px; line-height: ${s(34)}px;
  color: var(--ink3); font-variant-numeric: tabular-nums; }
/* spectrum (SPEC-089 Amendment 3): the room's level on top in Rhythm's large type with its bar (40-100 dB),
   the tempo smaller under the bar, above the grid; in the empty state the reason takes the tempo's place */
.spectrum .spl { white-space: nowrap; }
.spectrum .spl .v { display: inline-block; width: ${s(380)}px; text-align: right; font-size: ${s(200)}px; font-weight: 500; line-height: 0.8; letter-spacing: -0.03em; color: var(--ink); }
.spectrum .spl small { font-size: ${s(60)}px; color: var(--ink3); margin-left: ${s(14)}px; }
.spectrum.rhythm .conf b { background: var(--ink3); }
.spectrum .scale { width: ${s(640)}px; display: flex; justify-content: space-between; margin-top: ${s(14)}px;
  font-size: ${s(26)}px; line-height: 1; color: var(--ink3); }
.spectrum.empty .scale { display: none; }
.spectrum.rhythm .bpm { position: absolute; left: ${s(776)}px; top: ${s(588)}px; width: ${s(230)}px; }
.spectrum.rhythm .bpm .v { width: ${s(130)}px; line-height: 0.8; }
.spectrum.rhythm .bpm .v { font-size: ${s(64)}px; letter-spacing: -0.01em; }
.spectrum.rhythm .bpm small { font-size: ${s(28)}px; margin-left: ${s(10)}px; }
.spectrum.empty .bpm { display: none; }
/* Amendment 8: the track's loudness curve replaces the bar's grid; the title and artist on top (SPEC-092's
   track line, here in the view: the curve is the progress, so no footer bar). A (bars): the level and the
   tempo under the title, the curve under them; B (line, spectrum_curve: line): a cover, the curve tall with
   the level riding on its tip, no tempo. The wheel stays where it was. */
.spectrum .tline { position: absolute; left: ${s(96)}px; top: ${s(48)}px; width: ${s(800)}px; height: ${s(56)}px; font-size: ${s(48)}px;
  line-height: ${s(56)}px; font-weight: 500; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.spectrum .tline .ta { color: var(--ink2); font-weight: 400; margin-left: ${s(28)}px; }
.spectrum.curve .grid { display: none; }
.spectrum.curve .tcurve { position: absolute; left: ${s(96)}px; width: ${s(820)}px; }
.spectrum.curve-bands .tcurve { width: ${s(920)}px; }
.spectrum.curve-top.rhythm .tempo { top: ${s(150)}px; }
.spectrum.curve-top .spl .v { width: auto; min-width: ${s(200)}px; font-size: ${s(170)}px; }
.spectrum.curve-top .conf, .spectrum.curve-top .scale { display: none; }
.spectrum.curve-top.rhythm .bpm { left: ${s(520)}px; top: ${s(222)}px; }
.spectrum.curve-top.rhythm .bpm .v { font-size: ${s(72)}px; width: auto; }
.spectrum.curve-top .tcurve { top: ${s(372)}px; height: ${s(300)}px; }
/* Amendment 9 (sketch C, the default): three lanes, treble over middle over bass, each its own course */
.spectrum.curve-bands .tcurve { top: ${s(330)}px; height: ${s(360)}px; }
/* Amendment 10 (the owner: "a dedicated progress bar under the chart; title and artist bigger, at the cost
   of a smaller dB and chart"): title over artist, the level and tempo smaller, the curve shorter, and
   SPEC-092's progress bar with its times under the curve, as wide as the curve's time axis */
.spectrum.curve-top .tline { top: ${s(36)}px; width: ${s(840)}px; height: auto; font-size: ${s(64)}px; line-height: ${s(76)}px; }
.spectrum.curve-top .tline .tt, .spectrum.curve-top .tline .ta { display: block; overflow: hidden; text-overflow: ellipsis; }
.spectrum.curve-top .tline .ta { margin-left: 0; font-size: ${s(44)}px; line-height: ${s(56)}px; }
.spectrum.curve-top.rhythm .tempo { top: ${s(196)}px; }
.spectrum.curve-top .spl .v { font-size: ${s(104)}px; min-width: 0; }
.spectrum.curve-top .spl small { font-size: ${s(40)}px; }
.spectrum.curve-top.rhythm .bpm { left: ${s(400)}px; top: ${s(228)}px; }
.spectrum.curve-top.rhythm .bpm .v { font-size: ${s(56)}px; }
.spectrum.curve-top .tcurve { top: ${s(330)}px; height: ${s(250)}px; }
.spectrum .tprog { position: absolute; left: ${s(96)}px; top: ${s(600)}px; width: ${s(760)}px; }
.spectrum .tprog .tbar { height: ${s(6)}px; border-radius: ${s(3)}px; overflow: hidden; background: color-mix(in srgb, var(--ink3) 28%, transparent); }
.spectrum .tprog .tbar b { display: block; height: 100%; width: 0; background: var(--ink2); }   /* A11: neutral; the present line keeps the accent */
.spectrum .tprog.nodur .tbar { visibility: hidden; }
.spectrum .tprog .ttimes { display: flex; justify-content: space-between; margin-top: ${s(10)}px; font-size: ${s(30)}px; line-height: ${s(34)}px; color: var(--ink3); }
.spectrum .tprog .t0 { color: var(--ink2); }
/* Key spectrum (SPEC-089 Amendment 15): the level in the wheel's hole, the key now in the level's slot; the
   wheel further right, the curve and its progress bar wider */
.key_spectrum .tempo .spl { display: none; }
.key_spectrum .ksrc { font-size: ${s(26)}px; line-height: ${s(32)}px; color: var(--ink2); }
.key_spectrum .kname { width: ${s(410)}px; overflow: hidden; text-overflow: ellipsis; font-size: ${s(84)}px; line-height: ${s(104)}px; font-weight: 500; color: var(--ink); white-space: nowrap; letter-spacing: -0.01em; }
.key_spectrum.curve-top.rhythm .bpm { left: ${s(520)}px; }
.key_spectrum .ringdb { position: absolute; left: ${s(1200 + 280 - 110)}px; top: ${s(80 + 280 - 62)}px; width: ${s(220)}px; text-align: center; color: var(--ink); isolation: isolate; }
.key_spectrum .ringdb::before { content: ""; position: absolute; left: 50%; top: 50%; width: ${s(300)}px; height: ${s(300)}px; transform: translate(-50%, -50%); z-index: -1; border-radius: 50%; pointer-events: none;
  background: radial-gradient(circle closest-side, var(--field, #000) 0 62%, color-mix(in srgb, var(--field, #000) 70%, transparent) 78%, transparent 100%); }
.key_spectrum .ringdb .v { display: block; font-size: ${s(96)}px; line-height: ${s(96)}px; font-weight: 500; letter-spacing: -0.03em; }
.key_spectrum .ringdb small { display: block; font-size: ${s(30)}px; line-height: ${s(30)}px; color: var(--ink3); }
.key_spectrum.rhythm .wheel { left: ${s(1200)}px; }
.key_spectrum.curve .tcurve { width: ${s(880 + 60)}px; }
.key_spectrum .tprog { width: ${s(880)}px; }
.key_spectrum.curve-top .tline { width: ${s(960)}px; }
.spectrum.curve-line .tline { top: ${s(64)}px; }
.spectrum.curve-line.art .tline { left: ${s(220)}px; width: ${s(680)}px; }
.spectrum.curve-line .cover { position: absolute; left: ${s(96)}px; top: ${s(40)}px; width: ${s(100)}px; height: ${s(100)}px; object-fit: cover; border-radius: ${s(6)}px; }
.spectrum.curve-line .tempo .spl, .spectrum.curve-line .conf, .spectrum.curve-line .scale, .spectrum.curve-line .bpm { display: none; }
.spectrum.curve-line .tcurve { top: ${s(180)}px; height: ${s(500)}px; }
.spectrum.curve-line.rhythm .tempo { top: ${s(200)}px; }

/* boomy notes (SPEC-088 §3): the Rhythm view's frame. Left the note the room boosts most and by how
   much, the bar (the week's days, or this evening's minutes while it listens), one line saying which,
   the week's grid; right the bass wheel. Fixed colours: the booming notes in the bass orange. */
.boomy .head { position: absolute; left: ${s(96)}px; top: ${s(132)}px; width: ${s(640)}px; }
.boomy .note { white-space: nowrap; }
.boomy .note .v { display: inline-block; min-width: ${s(300)}px; font-size: ${s(200)}px; font-weight: 500; line-height: 0.8; letter-spacing: -0.03em; color: var(--ink); }
.boomy .note small { font-size: ${s(60)}px; color: var(--ink3); margin-left: ${s(14)}px; }
.boomy .conf { margin-top: ${s(56)}px; width: ${s(640)}px; height: ${s(16)}px; border-radius: ${s(8)}px; overflow: hidden;
  background: color-mix(in srgb, var(--ink3) 18%, transparent); }
.boomy .conf b { display: block; height: 100%; width: 0; background: var(--rhythm, var(--tint)); }
.boomy .count { margin-top: ${s(20)}px; font-size: ${s(44)}px; color: var(--ink2); white-space: nowrap; }
.boomy.empty .count { display: none; }
.boomy .grid { position: absolute; left: ${s(96)}px; top: ${s(532)}px; width: ${s(640)}px; height: ${s(108)}px; }
.boomy .wheel { position: absolute; left: ${s(1032)}px; top: ${s(80)}px; width: ${s(560)}px; height: ${s(560)}px; }
/* SPEC-088 Amendment 4 (the owner picked sketch B, 2026-12-15): Rhythm's frame (SPEC-085 A2): the track on top,
   the note under it, the track's grid wider, the progress at the foot; the note wheel at x 1200. No bar and
   no line naming the track's notes (the grid's rows name them) */
.boomy .tline { position: absolute; left: ${s(96)}px; top: ${s(36)}px; width: ${s(900)}px; font-size: ${s(64)}px; line-height: ${s(76)}px;
  font-weight: 500; color: var(--ink); }
.boomy .tline .tt, .boomy .tline .ta { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.boomy .tline .ta { font-size: ${s(44)}px; line-height: ${s(56)}px; font-weight: 400; color: var(--ink2); }
.boomy .head { top: ${s(216)}px; width: ${s(880)}px; }
.boomy .note .v { min-width: 0; }
.boomy .note small { margin-left: ${s(28)}px; }
.boomy .conf, .boomy .count { display: none; }
.boomy .grid { top: ${s(430)}px; width: ${s(880)}px; height: ${s(140)}px; }
.boomy .wheel { left: ${s(1200)}px; }
.boomy .tprog { position: absolute; left: ${s(96)}px; top: ${s(600)}px; width: ${s(880)}px; }
.boomy .tprog .tbar { height: ${s(6)}px; border-radius: ${s(3)}px; overflow: hidden; background: color-mix(in srgb, var(--ink3) 28%, transparent); }
.boomy .tprog .tbar b { display: block; height: 100%; width: 0; background: var(--ink2); }
.boomy .tprog.nodur .tbar { visibility: hidden; }
.boomy .tprog .ttimes { display: flex; justify-content: space-between; margin-top: ${s(10)}px; font-size: ${s(30)}px; line-height: ${s(34)}px;
  color: var(--ink3); font-variant-numeric: tabular-nums; }

/* room curve (SPEC-090, Amendment 3 from the owner 2026-12-16): the Rhythm and Boomy notes frame. The
   track on top, its progress at the foot. Left the shown board's largest deviation, left-aligned in
   176 px with its note and Hz beside it; without a number its words large in the same slot. Under it
   one line naming the board and the minutes, and the model line (its slot kept when empty). No trust
   bar and no chips: the bars show the trust, the line names the board. Right the plot, its range
   fitted to the curves. Fixed colours, never the cover's. */
.room_curve .tline { position: absolute; left: ${s(96)}px; top: ${s(36)}px; width: ${s(900)}px; font-size: ${s(64)}px; line-height: ${s(76)}px;
  font-weight: 500; color: var(--ink); }
.room_curve .tline .tt, .room_curve .tline .ta { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.room_curve .tline .ta { font-size: ${s(44)}px; line-height: ${s(56)}px; font-weight: 400; color: var(--ink2); }
.room_curve .head { position: absolute; left: ${s(96)}px; top: ${s(196)}px; width: ${s(880)}px; }
/* the peak's slot has its own height: empty (no reading yet) it must not let the line below move up */
.room_curve .peak { display: flex; align-items: flex-end; white-space: nowrap; height: ${s(176)}px; }
.room_curve .peak .v { flex: none; display: inline-block; font-size: ${s(176)}px; font-weight: 500;
  line-height: ${s(176)}px; letter-spacing: -0.03em; color: var(--ink); }
.room_curve .peak .at { flex: none; display: flex; flex-direction: column; margin-left: ${s(28)}px; padding-bottom: ${s(18)}px;
  font-size: ${s(52)}px; line-height: 1.15; color: var(--ink2); }
.room_curve.noval .peak .at { margin-left: 0; padding-bottom: ${s(4)}px; font-size: ${s(84)}px; line-height: ${s(88)}px; color: var(--ink); }
.room_curve .line { margin-top: ${s(24)}px; height: ${s(52)}px; font-size: ${s(40)}px; line-height: ${s(52)}px; color: var(--ink2);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: ${s(880)}px; }
.room_curve .model { margin-top: ${s(8)}px; height: ${s(48)}px; font-size: ${s(36)}px; line-height: ${s(48)}px; color: var(--ink3); white-space: nowrap; }
.room_curve.empty .line, .room_curve.empty .model { display: none; }
.room_curve.empty .peak { visibility: hidden; }
.room_curve .curve { position: absolute; left: ${s(1100)}px; top: ${s(48)}px; width: ${s(760)}px; height: ${s(624)}px; }
.room_curve .tprog { position: absolute; left: ${s(96)}px; top: ${s(600)}px; width: ${s(880)}px; }
.room_curve .tprog .tbar { height: ${s(6)}px; border-radius: ${s(3)}px; overflow: hidden; background: color-mix(in srgb, var(--ink3) 28%, transparent); }
.room_curve .tprog .tbar b { display: block; height: 100%; width: 0; background: var(--ink2); }
.room_curve .tprog.nodur .tbar { visibility: hidden; }
.room_curve .tprog .ttimes { display: flex; justify-content: space-between; margin-top: ${s(10)}px; font-size: ${s(30)}px; line-height: ${s(34)}px;
  color: var(--ink3); font-variant-numeric: tabular-nums; }

/* mood (SPEC-086 §4, Amendment 1): on the left, in fixed slots, the family, the genres, the track and
   three figures; on the right the track's energy as a trace (x 1040-1840, y 120-600), the aura riding
   its end. The field is plain black (white on the light screen): the colour here is the music's only.
   The family's type is sized so the longest translated name ("Folk & Weltmusik") fits the column.
   --mood and --blur come from lib/mood.js; the colour crossfades over 4 s (also with reduced motion:
   only the pulse stops), the pulse is a transform set each frame, unsmoothed */
.view.mood { --field: #000; }
.light .view.mood { --field: #fff; }
.mood .feel { position: absolute; left: ${s(96)}px; top: ${s(120)}px; width: ${s(880)}px; }
.mood .family { font-size: ${s(88)}px; line-height: 1.1; height: ${s(100)}px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mood .genres { font-size: ${s(48)}px; line-height: 1.2; height: ${s(58)}px; margin-top: ${s(18)}px; color: var(--ink2);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mood .track { font-size: ${s(36)}px; line-height: 1.2; height: ${s(44)}px; margin-top: ${s(14)}px; color: var(--ink3);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mood .figs { display: grid; grid-template-columns: repeat(3, 1fr); column-gap: ${s(40)}px; margin-top: ${s(52)}px; }
.mood .fig b { display: block; font-size: ${s(60)}px; font-weight: 500; line-height: 1; height: ${s(60)}px; letter-spacing: -0.02em; white-space: nowrap; }
.mood .fig span { display: block; font-size: ${s(26)}px; color: var(--ink3); line-height: 1.2; height: ${s(32)}px; margin-top: ${s(12)}px; white-space: nowrap; }
.mood .aura { position: absolute; left: ${s(860)}px; top: ${s(180)}px; width: ${s(360)}px; height: ${s(360)}px; transition: left 1s ease, top 1s ease; }
.mood .field { position: absolute; inset: ${s(62)}px; border-radius: 50%; background-color: var(--mood); filter: blur(var(--blur, ${s(60)}px));
  transition: background-color 4s linear, filter 4s linear; will-change: transform; }
.mood .trace { position: absolute; left: ${s(1040)}px; top: ${s(120)}px; width: ${s(800)}px; height: ${s(480)}px; overflow: visible; }
.mood .trace .line { fill: none; stroke-width: 8; stroke-linecap: round; stroke-linejoin: round; }
.mood .trace stop { stop-color: var(--mood); transition: stop-color 4s linear; }
.mood .trace .base { stroke: var(--ink3); stroke-opacity: 0.3; stroke-width: 2; }
.mood.empty .feel > :not(.why), .mood.empty .trace, .mood.empty .aura { opacity: 0.15; }
.mood.empty .why { position: static; margin-top: ${s(20)}px; font-size: ${s(52)}px; }
/* evening (SPEC-086 §5): the evening's time on the left in large type, the count under it; its tracks as
   vertical bands across the 560 px slot on the right. The evening strip is the same bands, 8 px, laid over
   the bottom of the deck (not inside a view: no view's layout moves). drawBands() draws both. */
.evening .tally { position: absolute; left: ${s(96)}px; top: ${s(132)}px; width: ${s(840)}px; }
.evening .time { font-size: ${s(180)}px; font-weight: 500; line-height: 0.9; letter-spacing: -0.03em; white-space: nowrap; }
.evening .time small { font-size: ${s(60)}px; color: var(--ink3); letter-spacing: 0; }
.evening .count { font-size: ${s(60)}px; color: var(--ink2); margin-top: ${s(40)}px; }
.evening .bands { position: absolute; left: ${s(1032)}px; top: ${s(80)}px; width: ${s(560)}px; height: ${s(560)}px; --cur-w: ${s(4)}px;
  background: color-mix(in srgb, var(--ink3) 12%, transparent); }
.evening .mosaic { position: absolute; left: ${s(936)}px; top: ${s(60)}px; width: ${s(904)}px; height: ${s(600)}px; display: none; }
.evening.mosaic .mosaic { display: block; }
.evening.mosaic .bands { display: none; }
.evening.empty .tally > :not(.why) { opacity: 0.15; }
.evening.empty .why { position: static; margin-top: ${s(20)}px; font-size: ${s(52)}px; }
.bands { display: flex; overflow: hidden; }
.bands b { flex: none; height: 100%; background-color: var(--c); }
.bands b.fp { background-color: color-mix(in srgb, var(--c) 14%, var(--field, #000)); }
.bands b.fp canvas { display: block; width: 100%; height: 100%; image-rendering: pixelated; }
.bands .cur { outline: var(--cur-w, 2px) solid var(--ink); outline-offset: calc(-1 * var(--cur-w, 2px)); }
.estrip { position: absolute; left: 0; right: 0; bottom: 0; height: ${s(8)}px; z-index: 4; pointer-events: none; --cur-w: 1px; }
.estrip.off { display: none; }
/* empty states (SPEC-085 Amendment 1): an offered view without data keeps its frame, dimmed, and says
   why in one line; what lives (the Rhythm view's wheel and grid) stays as it is */
.view .why { display: none; }
.view.empty .why { display: block; position: absolute; left: ${s(96)}px; right: ${s(96)}px; bottom: ${s(52)}px; font-size: ${s(64)}px;
  line-height: 1.1; color: var(--ink2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.view.empty > :not(.why):not(.live) { opacity: 0.15; }
.lyrics.empty .why { left: ${g.cover + g.side}px; }
.rhythm.empty .why { position: static; margin-top: ${s(20)}px; font-size: ${s(52)}px; }
.boomy.empty .why { position: static; margin-top: ${s(20)}px; font-size: ${s(52)}px; }
.room_curve.empty .why { position: static; margin-top: ${s(20)}px; font-size: ${s(52)}px; }
/* SPEC-091: comparing and after still listening, the plot keeps its before curve at full strength (the
   owner sees what is compared), and the longer reason may take a second line */
.room_curve.empty.comparing .curve { opacity: 1; }
.room_curve.empty.comparing .why { white-space: normal; max-height: ${s(116)}px; }
/* the track footer (SPEC-092 §6): title and artist readable from the sofa, the progress bar across. Fitted
   (the owner: "it can't look like this", the views squeezed): one row, the times at its right end ("1:14 / 4:59")
   instead of a row of their own under the bar, so the slot is 624-694 at 720 (was 592-698). It is kept on the
   music views whether a track plays or not, so nothing moves when one starts; each view's picture is laid out
   above it (.tf) */
.tfoot { position: absolute; left: ${s(96)}px; right: ${s(96)}px; bottom: ${s(26)}px; height: ${s(70)}px; z-index: 2; }
.tfoot .tline { height: ${s(52)}px; font-size: ${s(44)}px; line-height: ${s(52)}px; font-weight: 500; color: var(--ink);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tfoot:not(.nobar) .tline { padding-right: ${s(240)}px; }
.tfoot .ta { color: var(--ink2); font-weight: 400; margin-left: ${s(28)}px; }
.tfoot.nobar { height: ${s(52)}px; }
.tfoot .tbar { margin-top: ${s(12)}px; height: ${s(6)}px; border-radius: ${s(3)}px; overflow: hidden;
  background: color-mix(in srgb, var(--ink3) 28%, transparent); }
.tfoot .tbar b { display: block; height: 100%; width: 0; background: var(--tf-bar, var(--rhythm, var(--tint))); }
.tfoot .nodur .tbar { visibility: hidden; }
.tfoot .ttimes { position: absolute; right: 0; top: 0; height: ${s(52)}px; display: flex; align-items: baseline; justify-content: flex-end;
  font-size: ${s(30)}px; line-height: ${s(52)}px; color: var(--ink3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.tfoot .ttimes .t0 { color: var(--ink2); }
.tfoot .ttimes .t0:not(:empty) + .t1:not(:empty)::before { content: "/"; margin: 0 ${s(10)}px; color: var(--ink3); }
.lyrics .tfoot { left: ${g.cover + g.side}px; right: ${g.side}px; }
.view.tf .caption { display: none; }
.view.tf.empty .why { bottom: ${s(126)}px; }
/* the pictures above the footer: Rhythm and Boomy notes keep their tempo / note column and a 540 px wheel
   (560 without the footer), the grid just above the footer's row */
.rhythm.tf .tempo, .boomy.tf .head { top: ${s(92)}px; }
.rhythm.tf .wheel, .boomy.tf .wheel { left: ${s(1042)}px; top: ${s(40)}px; width: ${s(540)}px; height: ${s(540)}px; }
.rhythm.tf .grid, .boomy.tf .grid { top: ${s(468)}px; }
.mood.tf .feel { top: ${s(72)}px; }
.mood.tf .track { display: none; }
.mood.tf .trace { top: ${s(64)}px; height: ${s(480)}px; }
.lyrics.tf .lines { bottom: ${s(124)}px; }
.sound.tf .row { top: ${s(80)}px; bottom: ${s(128)}px; }
.sound.tf .kbps { margin-top: ${s(44)}px; }
/* track landscape (SPEC-092 §5): left the range, the balance and the key, chord and tempo in fixed slots;
   right the picture (one canvas: the key strip, the chord strip, the cells, the loudness ribbon, the minutes) */
.track_landscape .facts { position: absolute; left: ${s(96)}px; top: ${s(72)}px; width: ${s(780)}px; }
.track_landscape .rng { display: flex; align-items: baseline; white-space: nowrap; height: ${s(170)}px; }
.track_landscape .rng .v { display: inline-block; min-width: ${s(120)}px; font-size: ${s(200)}px; font-weight: 500; line-height: 0.8;
  letter-spacing: -0.03em; }
.track_landscape .rng small { font-size: ${s(60)}px; color: var(--ink3); margin-left: ${s(14)}px; }
.track_landscape .rng .lab { font-size: ${s(40)}px; color: var(--ink3); margin-left: ${s(32)}px; }
.track_landscape .bal { display: flex; gap: ${s(6)}px; height: ${s(16)}px; margin-top: ${s(40)}px; width: ${s(640)}px; }
.track_landscape .bal b { display: block; height: 100%; border-radius: ${s(8)}px; background: var(--c); }
.track_landscape .bal.none b { background: color-mix(in srgb, var(--ink3) 18%, transparent); }
.track_landscape .baltext { font-size: ${s(38)}px; line-height: ${s(48)}px; height: ${s(48)}px; color: var(--ink2); margin-top: ${s(18)}px; white-space: nowrap; }
.track_landscape .key { font-size: ${s(56)}px; line-height: ${s(64)}px; height: ${s(128)}px; margin-top: ${s(26)}px; color: var(--ink);
  overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; white-space: pre-line; }
.track_landscape .key.long { font-size: ${s(40)}px; line-height: ${s(52)}px; color: var(--ink2); }
.track_landscape .pic { position: absolute; left: ${s(936)}px; top: ${s(20)}px; width: ${s(904)}px; height: ${s(600)}px; }
.track_landscape.empty .why { position: static; margin-top: ${s(20)}px; font-size: ${s(52)}px; white-space: normal; }
.track_landscape.empty .key { display: none; }
@media (prefers-reduced-motion: reduce) { .view, .lyrics .cur { transition: none; } }
@media (prefers-reduced-motion: reduce) { .mood .aura { transition: none; } }
`;
}

class View {
  constructor(deck, name) {
    this.deck = deck; this.name = name; this.g = deck._geo;
    this.el = document.createElement("div"); this.el.className = `view ${name}`;
    this.s = (v) => Math.round(v * this.g.height / 720);
  }
  t(key, vars) { return this.deck._t(key, vars); }
  /** The empty state: "" fills the view again, a reason dims it and says why (SPEC-085 Amendment 1). */
  empty(why) {
    let el = this.el.querySelector(".why");
    if (!el) { el = document.createElement("div"); el.className = "why serif"; (this.whyHolder?.() ?? this.el).appendChild(el); }
    if (el.textContent !== why) el.textContent = why;
    this.el.classList.toggle("empty", !!why);
  }
  /** SPEC-092 §6: the track footer, on the music views unless track_footer is false (`always`: the
   * Track landscape, which has no older layout). Its slot is kept whether a track plays or not. */
  mountFooter(always = false, { bar = true } = {}) {
    if (!always && this.deck._cfg?.track_footer === false) return;
    const f = document.createElement("div");
    f.className = `tfoot live${bar ? "" : " nobar"}`;
    f.appendChild(trackLine());
    if (bar) f.appendChild(progressBar());
    this.el.appendChild(f);
    this.el.classList.add("tf");
    this.tfoot = f; this.tfShown = null; this.tfPlayer = null;
  }
  /** The player the footer follows (the deck's update); drawn at once, at `now` (tests pin it). */
  footer(player, now = Date.now()) {
    if (!this.tfoot) return;
    this.tfPlayer = player ?? null;
    this.footerFrame(now);
  }
  /** Every frame while shown: the texts and the bar, written only when they change (the time once a second). */
  footerFrame(now = Date.now()) {
    if (!this.tfoot) return;
    const m = footerModel(this.tfPlayer, now);
    const key = `${m.title}\u0000${m.artist}\u0000${m.elapsed}\u0000${m.total}\u0000${m.frac === null ? "" : m.frac.toFixed(4)}`;
    if (key === this.tfShown) return;
    this.tfShown = key;
    fillTrackLine(this.tfoot.querySelector(".tline"), m);
    const prog = this.tfoot.querySelector(".tprog");
    if (prog) fillProgress(prog, m);
  }
  caption(track) {
    if (!track?.title) return "";
    return `<div class="caption"><span class="serif">${esc(track.title)}</span>${esc(track.artist || "")}</div>`;
  }
  update() {}
  frame() {}
}

export class RoomView extends View {
  constructor(deck) {
    super(deck, "room");
    this.mean = new RollingMean(180000);
    this.el.innerHTML = `<div class="now"><div class="db"><span class="v">–</span><small>dB</small></div><div class="word serif"></div>
      <div class="peak quiet"></div></div><canvas class="evenings"></canvas>
      <div class="ring"><canvas></canvas><div class="share"><b></b><span></span></div></div>`;
    this.$ = (q) => this.el.querySelector(q);
  }
  update(d) {
    const now = Date.now();
    this.mean.add(now, d.levelDb);
    const lvl = this.mean.value(now);
    this.$(".db .v").textContent = fmt(lvl);
    const word = levelWord(lvl);
    this.$(".word").textContent = word ? this.t(`card.views.level.${word}`) : "";
    this.$(".peak").textContent = Number.isFinite(d.peakToday) ? this.t("card.views.peak_today", { n: fmt(d.peakToday) }) : "";
    const share = d.weekShare;
    this.$(".share b").textContent = Number.isFinite(share) ? `${fmt(share)} %` : "–";
    this.$(".share span").textContent = this.t("card.views.allowance");
    this.share = share; this.evenings = d.evenings || []; this.dirty = true;
  }
  frame() {
    if (!this.dirty) return; this.dirty = false;
    const s = this.s, cs = getComputedStyle(this.el);
    const col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    // the ring: this week's allowance, one thin arc
    const rc = this.$(".ring canvas"), R = s(440);
    rc.width = rc.height = R; const r = rc.getContext?.("2d"); if (!r) return; r.clearRect(0, 0, R, R);
    r.lineCap = "round"; r.lineWidth = s(8); r.strokeStyle = col("--ink3"); r.globalAlpha = 0.22;
    r.beginPath(); r.arc(R / 2, R / 2, R / 2 - s(12), 0, Math.PI * 2); r.stroke();
    const f = Math.max(0, Math.min(1, (this.share || 0) / 100));
    if (f > 0) { r.globalAlpha = 1; r.lineWidth = s(12); r.strokeStyle = col("--tint");
      r.beginPath(); r.arc(R / 2, R / 2, R / 2 - s(12), -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); r.stroke(); }
    // the evenings: a low-high line and the mean as a dot, 30-100 dB, with 80 dB marked
    const ec = this.$(".evenings"), W = s(520), H = s(440), top = s(40), bottom = s(70);
    ec.width = W; ec.height = H; const e = ec.getContext?.("2d"); if (!e) return; e.clearRect(0, 0, W, H);
    const y = (db) => top + (H - top - bottom) * (1 - (Math.max(30, Math.min(100, db)) - 30) / 70);
    e.font = `500 ${s(30)}px Manrope, sans-serif`; e.fillStyle = col("--ink3"); e.textAlign = "left";
    e.fillText(this.t("card.views.evenings"), 0, s(26));
    e.setLineDash([s(4), s(8)]); e.strokeStyle = col("--ink3"); e.globalAlpha = 0.5; e.lineWidth = 1;
    e.beginPath(); e.moveTo(0, y(80)); e.lineTo(W - s(56), y(80)); e.stroke(); e.setLineDash([]);
    e.globalAlpha = 1; e.textAlign = "right"; e.fillText("80", W, y(80) + s(10));
    const n = this.evenings.length, step = (W - s(80)) / Math.max(1, n);
    this.evenings.forEach((ev, i) => {
      const x = step * (i + 0.5);
      e.textAlign = "center"; e.fillStyle = col("--ink3");
      e.fillText(ev.date.toLocaleDateString(this.deck._locale(), { weekday: "short" }).slice(0, 2), x, H - s(14));
      if (ev.mean === null) { e.globalAlpha = 0.4; e.beginPath(); e.arc(x, H - bottom - s(4), s(3), 0, Math.PI * 2); e.fill(); e.globalAlpha = 1; return; }
      e.strokeStyle = col("--ink3"); e.lineWidth = s(4); e.lineCap = "round";
      e.beginPath(); e.moveTo(x, y(ev.min)); e.lineTo(x, y(ev.max)); e.stroke();
      e.fillStyle = col("--tint"); e.beginPath(); e.arc(x, y(ev.mean), s(12), 0, Math.PI * 2); e.fill();
    });
  }
}

export class LyricsView extends View {
  constructor(deck) {
    super(deck, "lyrics");
    this.el.innerHTML = `<img class="art" alt=""><div class="lines"><div class="cur serif"></div><div class="count"><i></i><i></i><i></i></div><div class="next serif"></div><div class="note quiet"></div></div><div class="cap"></div>`;
    this.$ = (q) => this.el.querySelector(q);
    this.mountFooter();
    this.$$ = (q) => this.el.querySelectorAll(q);
    this.cache = new Map(); this.key = null; this.lines = null; this.plain = null; this.shown = -2; this.status = "";
  }
  /** Asks LRCLIB once per track; `available` says whether there is something to show. */
  async load(track) {
    const key = [track.title, track.artist, track.album, Math.round(track.duration || 0)].join("|");
    if (key === this.key) return; this.key = key; this.lines = null; this.plain = null; this.shown = -2; this.status = "looking";
    if (this.cache.has(key)) return this._use(this.cache.get(key));
    const url = lrclibUrl(track);
    if (!url || !globalThis.fetch) { this.status = "none"; return; }
    let rec = null;
    try { const r = await fetch(url); if (r.ok) rec = await r.json(); } catch (err) { /* offline: no lyrics */ }
    // No timed lyrics for the exact track (another album, a length a few seconds off): search for them.
    if (!rec?.syncedLyrics && !rec?.instrumental) {
      try {
        const r = await fetch(lrclibSearchUrl(track));
        const hit = r.ok ? pickSynced(await r.json(), track.duration) : null;
        if (hit) rec = hit;
      } catch (err) { /* offline: keep what the lookup gave */ }
    }
    this.cache.set(key, rec);
    if (this.key === key) this._use(rec);
  }
  _use(rec) {
    this.shown = -2;
    if (rec?.instrumental) { this.status = "instrumental"; return; }
    const lines = parseLrc(rec?.syncedLyrics);
    if (lines.length) this.lines = lines;
    else if (rec?.plainLyrics) this.plain = String(rec.plainLyrics).split(/\r?\n/).filter((l) => l.trim());
    this.status = this.lines || this.plain ? "" : "none";
    this.deck._refresh();
  }
  get available() { return !!(this.lines || this.plain); }
  update(d) {
    this.player = d.player; this.track = d.track;
    const art = d.track?.art || "";
    if (art && this.$(".art").getAttribute("src") !== art) this.$(".art").src = art;
    this.$(".art").style.display = art ? "" : "none";
    this.$(".cap").innerHTML = this.caption(d.track);
  }
  frame() {
    if (!this.player) return;
    if (this.status) {   // looking, none found, instrumental: one quiet line where the lyrics would be
      if (this.shown === this.status) return; this.shown = this.status;
      this.$(".next").textContent = ""; this.$(".note").textContent = "";
      this.$(".lines").classList.remove("untimed");
      this.$$(".count i").forEach((d) => d.classList.toggle("on", false));
      const cur = this.$(".cur"); cur.className = "cur serif status"; cur.style.opacity = 1;
      cur.textContent = this.t({ looking: "card.views.lyrics_looking", none: "card.views.lyrics_none", instrumental: "card.views.lyrics_instrumental" }[this.status]);
      return;
    }
    // a line shows before it is sung (lyricAt's lead, 0.8 s), after a long gap dots count down to the
    // next one; input_number.<prefix>_lyrics_offset (s) moves it all for a player that reports late
    const offset = this.deck._num(`input_number.${this.deck._cfg.prefix}_lyrics_offset`) ?? 0;
    const raw = positionNow(this.player.attributes, this.player.state, Date.now());
    const pos = raw === null ? null : raw + offset;
    let i = -1, list = null, count = 0;
    if (this.lines) {
      list = this.lines.map((l) => l.text);
      if (pos !== null) ({ i, count } = lyricAt(this.lines, pos));
    }
    else if (this.plain) {
      list = this.plain; const dur = Number(this.player.attributes?.media_duration);
      i = pos !== null && dur > 0 ? Math.min(list.length - 1, Math.floor((pos / dur) * list.length)) : 0;
    }
    this.$$(".count i").forEach((d, k) => d.classList.toggle("on", k < count));
    // Untimed lyrics are only spread over the song: no line is the sung one, so none is lit, and a quiet
    // note says the place is a guess (they read as wrong lines otherwise, on every return to the view).
    const untimed = !this.lines && !!this.plain;
    this.$(".lines").classList.toggle("untimed", untimed);
    this.$(".note").textContent = untimed ? this.t("card.views.lyrics_untimed") : "";
    if (!list || i === this.shown) return;
    this.shown = i;
    const cur = this.$(".cur"), text = i < 0 ? "" : (list[i] || "♪");
    // the new line at once (no fade-out first: it would read late), then a short fade in
    cur.className = `cur serif${text.length > 90 ? " longer" : text.length > 50 ? " long" : ""}`;
    cur.textContent = text;
    this.$(".next").textContent = list[i + 1] ?? "";
    if (untimed) return;
    cur.style.transition = "none"; cur.style.opacity = 0.45;
    void cur.offsetWidth;   // the browser takes 0.45 before the fade starts
    cur.style.transition = ""; cur.style.opacity = 1;
  }
}

export class SoundView extends View {
  constructor(deck) {
    super(deck, "sound");
    this.crest = new Crest(); this.session = new RollingMean(3 * 3600000); this.now = new RollingMean(10000); this.needle = null;
    this.el.innerHTML = `<div class="row">
      <div class="inst"><div class="codec serif"></div><div class="depth"></div><div class="genre label"></div><div class="kbps big"></div><div class="label klabel"></div></div>
      <div class="inst"><div class="big crest"></div><canvas class="scale"></canvas><div class="label clabel"></div></div>
      <div class="inst"><div class="big lnow"></div><div class="label llabel"></div><div class="label lsession"></div></div>
    </div><div class="cap"></div>`;
    this.$ = (q) => this.el.querySelector(q);
    this.mountFooter();
  }
  update(d) {
    const now = Date.now();
    const codec = String(d.codec || "");
    this.$(".codec").textContent = codecWord(codec) || "–";
    const bits = bitDepth(codec), lossy = isLossy(codec);
    this.$(".depth").textContent = bits ? this.t("card.views.bits", { n: bits }) : codec ? this.t(lossy ? "card.views.lossy" : "card.views.lossless") : "";
    this.$(".genre").textContent = d.genre ? this.t("card.views.genre", { genre: d.genre }) : "";
    const kbps = Number(d.bitrate);
    this.$(".kbps").innerHTML = kbps > 0 ? `${fmt(kbps)}<small>kbps</small>` : "";
    this.$(".klabel").textContent = kbps > 0 ? this.t("card.views.bitrate_now") : "";
    const c = this.crest.feed(d.levelFs, d.peakFs, now);
    this.$(".crest").innerHTML = Number.isFinite(c) ? `${fmt(c)}<small>dB</small>` : "–";
    this.$(".clabel").textContent = this.t("card.views.dynamics_now");
    this.target = c;
    this.session.add(now, d.levelDb); this.now.add(now, d.levelDb);
    const ln = this.now.value(now), ls = this.session.value(now);
    this.$(".lnow").innerHTML = Number.isFinite(ln) ? `${fmt(ln)}<small>dB</small>` : "–";
    this.$(".llabel").textContent = this.t("card.views.level_now");
    this.$(".lsession").textContent = Number.isFinite(ls) ? this.t("card.views.session_avg", { n: fmt(ls) }) : "";
    this.$(".cap").innerHTML = this.caption(d.track);
  }
  frame(dt) {
    if (!Number.isFinite(this.target)) return;
    this.needle = this.needle === null ? this.target : this.needle + (this.target - this.needle) * Math.min(1, dt * 1.5);
    const cv = this.$(".scale"), s = this.s, W = cv.clientWidth || s(760), H = s(230);
    if (cv.width !== W) cv.width = W; cv.height = H;
    const x = cv.getContext?.("2d"), cs = getComputedStyle(this.el), col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    if (!x) return;
    x.clearRect(0, 0, W, H);
    const px = (v) => s(24) + (W - s(48)) * v / CREST_MAX, base = s(120);
    x.strokeStyle = col("--ink3"); x.fillStyle = col("--ink3"); x.font = `500 ${s(30)}px Manrope, sans-serif`; x.textAlign = "center";
    for (let v = 0; v <= CREST_MAX; v++) {
      const tall = v % 5 === 0; x.lineWidth = tall ? 2 : 1; x.globalAlpha = tall ? 0.9 : 0.45;
      x.beginPath(); x.moveTo(px(v), base); x.lineTo(px(v), base - (tall ? s(34) : s(16))); x.stroke();
      if (tall) { x.globalAlpha = 0.9; x.fillText(String(v), px(v), base + s(44)); }
    }
    x.globalAlpha = 0.7; x.textAlign = "left"; x.fillText(this.t("card.views.squeezed"), 0, H - s(4));
    x.textAlign = "right"; x.fillText(this.t("card.views.open"), W, H - s(4));
    x.globalAlpha = 1; x.strokeStyle = col("--tint"); x.lineWidth = s(6); x.lineCap = "round";
    x.beginPath(); x.moveTo(px(this.needle), base + s(6)); x.lineTo(px(this.needle), s(6)); x.stroke();
  }
}

export class ListeningView extends View {
  constructor(deck) {
    super(deck, "listening");
    this.el.innerHTML = `<div class="hours"><div class="h"><span class="v">–</span><small>h</small></div><div class="wk serif"></div><div class="tracks quiet"></div></div>
      <div class="shelf"></div><div class="quality"><div class="qbar"></div><div class="qtext"></div></div>`;
    this.$ = (q) => this.el.querySelector(q);
  }
  update(d) {
    this.$(".h .v").textContent = hrs(d.hoursWeek);
    this.$(".wk").textContent = this.t("card.views.this_week");
    this.$(".tracks").textContent = Number.isFinite(d.tracksWeek) ? this.t("card.views.tracks", { n: fmt(d.tracksWeek) }) : "";
    // the week's sources, the largest first, five rows at most (the rest summed as "Other"); each
    // source always in its own colour, its name and hours large enough for the sofa
    const all = (d.sources || []).filter((x) => x.hours > 0.05).sort((a, b) => b.hours - a.hours);
    const own = this.deck._cfg.source_colours || {};
    const coloured = all.map((x, k) => ({ ...x, colour: sourceColour(x.label, k, own) }));
    const rows = coloured.length > 5 ? [...coloured.slice(0, 4), { label: this.t("card.views.other"), hours: coloured.slice(4).reduce((s, x) => s + x.hours, 0), colour: "var(--ink3)" }] : coloured;
    const top = Math.max(...rows.map((x) => x.hours), 0.001);
    this.$(".shelf").innerHTML = rows.map((x) => `<div class="src" style="--c:${x.colour}"><span class="name">${esc(x.label)}</span>
      <span class="bar"><b style="width:${(100 * x.hours / top).toFixed(1)}%"></b></span><span class="hrs">${hrs(x.hours)} h</span></div>`).join("");
    const q = (d.quality || []).filter((x) => x.hours > 0.05), qt = q.reduce((s, x) => s + x.hours, 0);
    this.$(".qbar").innerHTML = q.map((x) => `<b style="width:${(100 * x.hours / (qt || 1)).toFixed(2)}%"></b>`).join("");
    this.$(".qtext").innerHTML = q.map((x) => `<span>${esc(x.label)} ${fmt(100 * x.hours / (qt || 1))} %</span>`).join("");
  }
}

/** Genres (2026-12-13): this week's genres as MusicBrainz names them, the largest first; a new week
 * with nothing yet shows all time. On the left how many genres, under it all time in one line. */
export class GenresView extends View {
  constructor(deck) {
    super(deck, "genres");
    this.el.innerHTML = `<div class="hours"><div class="h"><span class="v">–</span></div><div class="wk serif"></div><div class="all quiet"></div></div><div class="shelf"></div>`;
    this.$ = (q) => this.el.querySelector(q);
  }
  update(d) {
    const t = d.genres || genreTotals(null);
    const week = t.week.length > 0, shown = week ? t.week : t.all;
    this.$(".h .v").textContent = fmt(shown.length);
    this.$(".wk").textContent = this.t(week ? "card.views.genres.week" : "card.views.genres.in_all");
    this.$(".all").textContent = t.allCount ? this.t("card.views.genres.all", { n: fmt(t.allCount), h: hrs(t.allHours) }) : "";
    // the bars against the top genre: Other (many small genres summed) has its hours but no bar
    const rows = genreShelf(shown, 6), top = Math.max(...rows.filter((x) => x.label !== null).map((x) => x.hours), 0.001);
    this.$(".shelf").innerHTML = rows.map((x) => {
      const name = x.label === null ? this.t("card.views.genres.other", { n: fmt(x.count) }) : x.label;
      return `<div class="src" style="--c:${x.label === null ? "var(--ink3)" : "var(--tint)"}"><span class="name">${esc(name)}</span>
      <span class="${x.label === null ? "" : "bar"}">${x.label === null ? "" : `<b style="width:${(100 * x.hours / top).toFixed(1)}%"></b>`}</span><span class="hrs">${hrs(x.hours)} h</span></div>`;
    }).join("");
  }
}

export class VinylView extends View {
  constructor(deck) {
    super(deck, "vinyl");
    this.el.innerHTML = `<canvas></canvas><div class="side"><div class="min"></div><div class="say serif"></div><div class="hint"></div></div>`;
    this.$ = (q) => this.el.querySelector(q);
    this.side = { state: "off" };
  }
  update(d) {
    this.side = d.side || { state: "off" };
    const st = this.side.state;
    const m = st === "playing" ? Math.floor(this.side.elapsedS / 60) : st === "ended" ? Math.round((this.side.lengthS || 0) / 60) : null;
    this.$(".min").innerHTML = m === null ? "" : `${m}<small>min</small>`;
    this.$(".say").textContent = this.t(`card.views.side.${st === "off" ? "waiting" : st}`);
    this.$(".hint").textContent = st === "ended" ? this.t("card.views.side.turn") : "";
    this.dirty = true;
  }
  frame() {
    if (!this.dirty && this.side.state !== "playing") return; this.dirty = false;
    const s = this.s, H = this.g.height, W = s(780), cv = this.$("canvas");
    cv.width = W; cv.height = H;
    const x = cv.getContext?.("2d"), cs = getComputedStyle(this.el), col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    if (!x) return;
    const cx = s(400), cy = H / 2, R = s(320), label = s(108);
    x.clearRect(0, 0, W, H);
    x.strokeStyle = col("--ink3"); x.lineWidth = 1;
    for (let r = R; r > label + s(16); r -= s(6)) { x.globalAlpha = 0.2 + 0.12 * ((R - r) % s(36) === 0); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke(); }
    x.globalAlpha = 1; x.fillStyle = col("--fill"); x.beginPath(); x.arc(cx, cy, label, 0, Math.PI * 2); x.fill();
    x.fillStyle = col("--field"); x.beginPath(); x.arc(cx, cy, s(8), 0, Math.PI * 2); x.fill();
    // the stylus walks from the edge to the label over a typical side (22 min)
    const st = this.side.state, f = st === "playing" ? Math.min(1, this.side.elapsedS / 1320) : st === "ended" ? 1 : 0;
    const r = R - s(10) - f * (R - label - s(30)), ang = -Math.PI / 5;
    const sx = cx + r * Math.cos(ang), sy = cy + r * Math.sin(ang), px = cx + s(330), py = cy - s(300);
    x.strokeStyle = col("--tint"); x.globalAlpha = 0.35; x.lineWidth = s(10);
    x.beginPath(); x.arc(cx, cy, r, ang - 0.25, ang + 0.25); x.stroke();
    x.globalAlpha = 1; x.lineWidth = s(5); x.lineCap = "round";
    x.beginPath(); x.moveTo(px, py); x.lineTo(sx, sy); x.stroke();
    x.fillStyle = col("--tint"); x.beginPath(); x.arc(px, py, s(14), 0, Math.PI * 2); x.fill();
  }
}


/** The Sound map (SPEC-067 Amendment 2): on the left the room level now, its last 15 minutes and the
 * spectrum over the map's window; on the right the screen's room as the floor plan's sound map, the
 * floorplan-card the deck places in .plan. */

// The modes panel (SPEC-087): the floor plan card's `floorplan-modes` detail as the panel's lines.
const TICK_LIT = 0.01;          // a tone above 1 % of full drive counts as playing
const TICK_W = 1000;            // the tick strip's own units; the SVG stretches them to the column
const fixed = (n, digits, decimal) => n.toFixed(digits).replace(".", decimal);
// A third's nominal centre: whole hertz, but 31,5 keeps its decimal (rounded it reads as a 32 Hz band).
const TICK_STUB = 14;            // a tone that has not played: a stub of the full height (%)
const TICK_SPAN_DB = 12;          // the owner, 2026-12-13: at 24 dB the busy thirds all stood near full height
const tickHeight = (active, most) => {
  if (!(most > 0) || !(active > 0)) return TICK_STUB;
  const r = Math.max(0, Math.min(1, 1 + (10 * Math.log10(active / most)) / TICK_SPAN_DB));
  return Math.round(TICK_STUB + (100 - TICK_STUB) * r);
};
const thirdHz = (f, decimal) => (f < 40 && !Number.isInteger(f) ? fixed(f, 1, decimal) : String(Math.round(f)));
// The ringing line goes once less than this is left: a bar a few pixels long reads as noise.
const RING_MIN_S = 0.05;
// The floor plan's lead places (modes-looks.js PALETTES' accent).
const LEAD_ORANGE = "#E07A3F";

/** The lead's colour on the panel: always the plan's orange, whatever the cover (the owner,
 * 2026-12-13: the title's value, the lead's bar and tick and its places on the plan in one colour, so
 * the eye ties them together; a cover's tint made them red beside an orange plan). */
export function modesLead() {
  return LEAD_ORANGE;
}

/** The panel's HTML for one `floorplan-modes` detail: the lead's note (its third with thirds only, a
 * calm line in a quiet room), frequency, a bar for the time it keeps ringing, a poor fit, and every tone from 20 Hz to fmax on a log axis, the lead in the accent. */
export function modesPanel(detail, lang, decimal, fmax = 250, levelDb = NaN) {
  const h = { language: lang };
  const k = (key, vars) => esc(tr(h, `card.views.soundmap.modes.${key}`, vars));
  const lead = detail?.lead ?? null;
  // Only the fine fit names a note: a third holds several tones, so it names the band alone.
  const fine = !!lead && detail.source === "fine" && !!lead.note;
  const rows = [];
  if (!lead) rows.push(`<div class="head"><div class="note calm">${k("quiet")}</div></div>`);
  else if (!fine) {
    // The value in the lead's colour, as its places on the plan: the sentence around it in the ink.
    const mark = "\u0001";
    const value = `<span class="v">${esc(thirdHz(lead.third ?? lead.f, decimal))} Hz</span>`;
    rows.push(`<div class="head"><div class="note third">${k("third", { f: mark }).replace(`${mark} Hz`, value)}</div></div>`);
  }
  else rows.push(`<div class="head"><div class="note">${esc(lead.note)}</div><div class="freq">${fixed(lead.f, 1, decimal)} Hz</div></div>`);
  // How long the lead keeps ringing: the bar alone, emptying as it fades (the owner: no small words the
  // sofa cannot read). Its slot stays when it goes, so nothing under it moves.
  if (lead && Number.isFinite(lead.left) && lead.left > RING_MIN_S && Number.isFinite(lead.decay)) {
    const share = lead.decay > 0 ? Math.max(0, Math.min(1, lead.left / lead.decay)) : 0;
    rows.push(`<div class="ring"><span class="bar"><b style="width: ${Math.round(share * 100)}%"></b></span></div>`);
  } else if (lead) rows.push(`<div class="slot s-ring"></div>`);
  // The room's most active tones over the last seconds (the card's mostActive): thirds by band, the
  // fine fit by note and frequency; each bar its activity against the top's.
  const top = (detail?.top ?? []).filter((e) => Number.isFinite(e.f));
  // The room's level (the owner: the view needs its dB) on the list's top line, right: pinned with the
  // list, so it never moves either.
  const lvl = Number.isFinite(levelDb) ? `<span class="lvl">${fmt(levelDb)}<small> dB</small></span>` : "";
  // A poor fit (the plan may be wrong) on the same top line, left, in readable type: said only then.
  const poor = lead && detail.poorFit ? `<span class="poor">${k("poor_fit")}</span>` : "<span></span>";
  if (!top.length && (lvl || lead && detail.poorFit)) rows.push(`<div class="active"><div class="cap">${poor}${lvl}</div></div>`);
  if (top.length) {
    const row = (e) => {
      const lab = e.note ? `<span class="n">${esc(e.note)}</span> ${fixed(e.f, 1, decimal)} Hz` : `${thirdHz(e.third ?? e.f, decimal)} Hz`;
      const w = Math.round(Math.max(0, Math.min(1, e.share)) * 100);
      // Activity by the bar's length and its colour (faint to the ink as the share grows).
      return `<div class="row${e.lead ? " lead" : ""}"><span class="lab">${lab}</span><span class="bar"><b style="width: ${w}%; --share: ${(w / 100).toFixed(2)}"></b></span></div>`;
    };
    // Low to high, always: the order is the axis's; which is most active the bars say.
    const byF = [...top].sort((a, b) => a.f - b.f);
    // No caption over the list (the owner: fewer small words, unreadable from the sofa); the bars say it.
    rows.push(`<div class="active"><div class="cap">${poor}${lvl}</div>${byF.map(row).join("")}</div>`);
  }
  const span = Math.log(fmax / 20);
  const at = (f) => Math.round(TICK_W * Math.max(0, Math.min(1, Math.log(f / 20) / span)) * 10) / 10;
  const most = Math.max(0, ...(detail?.ticks ?? []).map((m) => (Number.isFinite(m.active) ? m.active : 0)));
  const ticks = (detail?.ticks ?? []).filter((m) => Number.isFinite(m.f)).map((m) => {
    // By index, not f: two tones of a symmetric room can share one frequency.
    const cls = lead && m.index === lead.index ? "tick on lead" : m.amp > TICK_LIT ? "tick on" : "tick";
    // Taller where the tone has been more active: 12 dB of activity under the most active spans the
    // height; below that a stub, so every tone of the room stays on the axis.
    const h = tickHeight(m.active, most);
    // The lead wide and drawn last, over the dense ticks around it: the eye finds it in the orange.
    if (cls.endsWith("lead")) return { lead: true, svg: `<rect class="${cls}" x="${at(m.f) - 4}" y="0" width="12" height="100"></rect>` };
    return { lead: false, svg: `<rect class="${cls}" x="${at(m.f)}" y="${100 - h}" width="4" height="${h}"></rect>` };
  }).sort((a, b) => a.lead - b.lead).map((r) => r.svg).join("");
  const marks = [20, 50, 100, fmax].filter((f, i, all) => f <= fmax && all.indexOf(f) === i)
    .map((f) => `<span style="left: ${at(f) / 10}%">${f} Hz</span>`).join("");
  rows.push(`<div class="axis"><svg class="ticks" viewBox="0 0 ${TICK_W + 4} 100" preserveAspectRatio="none">${ticks}</svg><div class="hz">${marks}</div></div>`);
  return rows.join("");
}

export class SoundMapView extends View {
  constructor(deck) {
    super(deck, "sound_map");
    this.el.innerHTML = `<div class="strip"><div class="db"><span class="v">–</span><small>dB</small></div>
      <div class="figs"></div><div class="win quiet"></div><canvas class="spec"></canvas>
      <div class="marks quiet"><span></span><span></span><span></span></div><div class="mapline quiet"></div></div><div class="plan"></div><div class="modes-panel"></div>`;
    this.$ = (q) => this.el.querySelector(q);
    // The bars glide to each new frame (a quick rise, a slower fall, a slow scale): fast but calm.
    this.smooth = new SmoothBands(); this.drawnAt = 0;
  }
  get holder() { return this.$(".plan"); }
  update(d) {
    this.$(".db .v").textContent = fmt(d.stripDb);
    // The modes panel shows the level too; a new reading redraws it with the last detail.
    if (fmt(d.stripDb) !== fmt(this._levelDb)) {
      this._levelDb = d.stripDb;
      if (this._modesArgs && this.el.classList.contains("modes")) this.modes(...this._modesArgs);
    }
    const f = d.levelFigures;
    this.$(".figs").textContent = this.t("card.views.soundmap.figures", { min: fmt(f?.min), avg: fmt(f?.avg), max: fmt(f?.max) });
    this.$(".win").textContent = this.t("card.views.soundmap.window");
    const marks = this.el.querySelectorAll(".marks span");
    ["31_hz", "1_khz", "16_khz"].forEach((k, i) => { marks[i].textContent = this.t(`card.views.soundmap.mark.${k}`); });
    const m = d.soundMap;
    const name = m ? this.t(`card.views.soundmap.map.${m.id}`) : "";
    this.$(".mapline").textContent = m?.id === "band" && m.octave ? this.t("card.views.soundmap.band", { map: name, octave: m.octave }) : name;
    this.spectrum = d.spectrum; this.spectrumAt = d.spectrumAt; this.feedBars = d.feedBars; this.floorAt = d.floorAt; this.dirty = true;
    const modes = m?.id === "modes";
    this.el.classList.toggle("modes", modes);
    if (!modes && this._modesHtml) { this._modesHtml = ""; this.$(".modes-panel").innerHTML = ""; }
  }
  /** The modes panel from the floor plan's `floorplan-modes` detail, in the screen's language. */
  modes(detail, lang, decimal) {
    if (!this.el.classList.contains("modes")) return;
    this._modesArgs = [detail, lang, decimal];
    const html = modesPanel(detail, lang, decimal, 250, this._levelDb);
    if (html !== this._modesHtml) { this._modesHtml = html; this.$(".modes-panel").innerHTML = html; }
  }
  frame() {
    // Live bars fall between frames: drawn every frame; the steady mean until its bars have settled.
    if (!this.dirty && !this.spectrumAt && this.smooth.settled) return; this.dirty = false;
    const cv = this.$(".spec"), s = this.s, W = cv.clientWidth || s(600), H = s(140);
    if (cv.width !== W) cv.width = W; cv.height = H;
    const x = cv.getContext?.("2d"); if (!x) return;
    x.clearRect(0, 0, W, H);
    const now = performance.now(), dt = this.drawnAt ? now - this.drawnAt : 0; this.drawnAt = now;
    const target = this.spectrumAt ? this.spectrumAt(Date.now()) : this.spectrum;
    // The live feed's rise is instant (SPEC-084); Home Assistant's data keeps its quick glide.
    this.smooth.riseMs = this.feedBars?.() ? 0 : 60;
    const shown = this.smooth.step(target, dt);
    if (!shown) return;
    // The loudest band at full height, 40 dB below it at the foot (as the floor plan's octave bars).
    const bands = shown.bands, top = shown.top, gap = s(4), w = (W - gap * (bands.length - 1)) / bands.length;
    const cs = getComputedStyle(this.el); x.fillStyle = cs.getPropertyValue("--tint").trim() || "#ccc";
    bands.forEach((db, k) => {
      const h = Math.max(s(3), H * Math.max(0, Math.min(1, (db - top + 40) / 40)));
      x.fillRect(k * (w + gap), H - h, w, h);
    });
  }
}

/** Rhythm (SPEC-085 §7): the tempo the live feed's tracker holds, large on the left with one bar of
 * its confidence; on the right the rhythm wheel, one bar of four beats: a hand turns once per bar with
 * the predicted beats, the tick it passes lights in the accent for 120 ms (at most three a second), and
 * the onsets of the last four bars sit as dots at their place in the bar, bass inside, treble outside,
 * larger when stronger, fading with age. A steady groove draws a still figure. Reduced motion: no hand,
 * no flashes; the dots stay. The deck shows it only while the tracker is locked or held (lib/rhythm.js). */
/** The track on top and its progress at the foot of the left column (Rhythm A2, Boomy notes A4, as
 * Spectrum's): the view's own, in place of SPEC-092's footer. */
function mountTop(view) {
  const tl = trackLine(); tl.classList.add("live"); view.el.prepend(tl);
  const pb = progressBar(); pb.classList.add("live"); view.el.append(pb);
  view.player = null; view.topShown = null;
}
function fillTop(view, now) {
  const m = footerModel(view.player, now);
  const key = `${m.title}\u0000${m.artist}\u0000${m.elapsed}\u0000${m.total}\u0000${m.frac === null ? "" : m.frac.toFixed(4)}`;
  if (key === view.topShown) return;
  view.topShown = key;
  fillTrackLine(view.el.querySelector(".tline"), m);
  fillProgress(view.el.querySelector(".tprog"), m);
}

export class RhythmView extends View {
  constructor(deck, name = "rhythm", { footer = true } = {}) {
    super(deck, name);
    this.el.innerHTML = `<div class="tempo none live"><div class="bpm"><span class="v">—</span><small>BPM</small></div><div class="conf"><b></b></div></div>
      <canvas class="wheel live"></canvas><canvas class="grid live"></canvas>`;
    this.$ = (q) => this.el.querySelector(q);
    this.onsets = new OnsetRing(); this.watch = new RhythmWatch(); this.clock = new BeatClock();
    this.cellsShown = null; this.lastAt = null;
    // what the last frame drew, for the tests (the canvas draws nothing without a 2D context)
    this.drawn = { state: "none", hand: null, lit: -1, dots: 0, cells: 0, step: -1 };
    // SPEC-085 Amendment 2: Rhythm itself (not the views built on it) draws the grid on the wheel, counts the
    // beats under the tempo and lays out its own track line and progress, as Spectrum does (no footer)
    this.seq = name === "rhythm";
    if (this.seq) {
      this.el.classList.add("seq");
      const pips = document.createElement("div"); pips.className = "pips";
      pips.innerHTML = [1, 2, 3, 4].map((n) => `<i>${n}</i>`).join("");
      this.$(".tempo").append(pips);
      mountTop(this);
    } else if (footer) this.mountFooter();   // SPEC-092 §6 (amended): Spectrum lays out its own; no footer here
  }
  footer(player, now = Date.now()) {
    if (!this.seq) return super.footer(player, now);
    this.player = player ?? null;
    this.footerFrame(now);
  }
  footerFrame(now = Date.now()) {
    if (!this.seq) return super.footerFrame(now);
    fillTop(this, now);
  }
  /** The reason sits in the left column, under the tempo, so the wheel and the strip stay whole. */
  whyHolder() { return this.$(".tempo"); }
  get lagMs() { const v = Number(this.deck._cfg?.display_lag_ms); return Number.isFinite(v) ? v : 0; }
  get reducedMotion() { return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true; }
  update() {
    this.el.setAttribute("aria-label", this.t(`card.views.${this.name}.name`));
  }
  /** The left column for one rhythm: the classes and the text change, never a slot. */
  show(r) {
    const state = r && ["searching", "locked", "held"].includes(r.state) ? r.state : "none";
    const tempo = this.$(".tempo");
    if (!tempo.classList.contains(state)) {
      tempo.classList.remove("none", "searching", "locked", "held"); tempo.classList.add(state);
    }
    const bpm = Number(r?.bpm);
    const text = state !== "none" && bpm > 0 ? String(Math.round(bpm)) : "—";
    const v = this.$(".bpm .v");
    if (v.textContent !== text) v.textContent = text;
    if (this.barIsLevel) return state;   // Spectrum's bar shows the level (SPEC-089 Amendment 3)
    const conf = state === "none" ? 0 : Math.max(0, Math.min(1, Number(r?.confidence) || 0));
    const width = `${Math.round(conf * 100)}%`;
    const b = this.$(".conf b");
    if (b.style.width !== width) b.style.width = width;
    return state;
  }
  frame(dt, now = performance.now()) {
    const feed = this.deck._feed;
    let raw = null;
    try { raw = feed?.rhythm?.() ?? null; } catch { raw = null; }
    this.watch.note(raw, now);
    const state = this.show(raw);
    const field = getComputedStyle(this.el).getPropertyValue("--field");
    const orange = rhythmColour(field);
    this.bands = bandColours(field);
    if (this.el.style.getPropertyValue("--rhythm") !== orange) this.el.style.setProperty("--rhythm", orange);
    this.orange = orange;
    // the wheel and the grid read the smoothed beat; the number and the bar read the tracker
    const r = this.clock.follow(raw, now);
    this.r = r; this.now = now;   // the shown beat, for a wheel drawn by a view built on this one (Spectrum)
    const dtMs = this.lastAt === null ? 1000 : now - this.lastAt; this.lastAt = now;
    // the onsets of the board the tracker follows (or the loudest), each frame taken once
    const mac = feed ? pickBoard(feed, r, this.deck._rhythmBoards?.() ?? []) : null;
    if (mac) { let f = null; try { f = feed.latest(mac, 1); } catch { f = null; } if (f) this.onsets.feed(mac, f, now); }
    this.onsets.prune(now);
    // the shown time: a screen that shows late draws each beat display_lag_ms early
    const t = now + this.lagMs, still = this.reducedMotion;
    const beat = state !== "none" && timed(r);
    const dots = beat ? this.onsets.dots(r, now) : [];
    const hand = beat && trusted(r) && !still ? barPhase(r, t) : null;
    const lit = beat && !still ? litTick(r, t) : -1;
    const grid = beat ? gridCells(this.onsets, r, t) : gridCells(this.onsets, null, t);
    const step = trusted(r) && !still ? grid.step : -1;
    this.cellsShown = still ? grid.cells : easeCells(this.cellsShown, grid.cells, dtMs);
    this.drawn = { state, hand, lit, dots: dots.length, cells: grid.cells.flat().filter((v) => v > 0).length, step };
    if (this.seq) {
      // the beat now in the bar, lit under the tempo while the beat is trusted (not with reduced motion)
      const beatNow = step >= 0 ? Math.floor(step / 4) : -1;
      this.$$pips ??= [...this.el.querySelectorAll(".pips i")];
      this.$$pips.forEach((p, i) => { if (p.classList.contains("on") !== (i === beatNow)) p.classList.toggle("on", i === beatNow); });
      this.drawn.beat = beatNow;
      this._drawSeq(state, this.cellsShown, step, hand);
      return;
    }
    this._draw(state, dots, hand, lit);
    this._drawGrid(state, this.cellsShown, step);
  }
  /** SPEC-085 Amendment 2: the bar's grid on the wheel, 16 steps on three rings (bass inside, treble
   * outside, the bands' colours), the beats set apart by wider gaps, the step now outlined, the hand. */
  _drawSeq(state, cells, step, hand) {
    const s = this.s, D = s(560), cv = this.$(".wheel");
    if (cv.width !== D) { cv.width = D; cv.height = D; }
    const x = cv.getContext?.("2d"); if (!x) return;
    const cs = getComputedStyle(this.el), col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    const c = D / 2, rIn = [s(92), s(166), s(232)], rOut = [s(156), s(224), s(276)];
    const ang = (k) => -Math.PI / 2 + (k / STEPS) * Math.PI * 2;
    x.clearRect(0, 0, D, D);
    for (let ring = 0; ring < 3; ring++) for (let k = 0; k < STEPS; k++) {
      const pad = k % 4 === 0 ? 0.045 : 0.03, a0 = ang(k) + pad, a1 = ang(k + 1) - pad;
      const arc = () => { x.beginPath(); x.arc(c, c, rOut[ring], a0, a1); x.arc(c, c, rIn[ring], a1, a0, true); x.closePath(); };
      x.globalAlpha = k % 4 === 0 ? 0.3 : 0.2; x.fillStyle = col("--ink3"); arc(); x.fill();
      const v = cells?.[ring]?.[k] ?? 0;
      if (v > 0) { x.globalAlpha = 0.25 + 0.75 * v; x.fillStyle = this.bands?.[ring] ?? col("--tint"); arc(); x.fill(); }
      if (k === step) { x.globalAlpha = state === "held" ? 0.4 : 0.9; x.strokeStyle = col("--ink"); x.lineWidth = s(4); arc(); x.stroke(); }
    }
    if (hand === null) return;
    const a = -Math.PI / 2 + hand * Math.PI * 2;
    x.globalAlpha = state === "held" ? 0.5 : 1; x.strokeStyle = col("--ink"); x.lineWidth = s(5); x.lineCap = "round";
    x.beginPath(); x.moveTo(c + s(40) * Math.cos(a), c + s(40) * Math.sin(a)); x.lineTo(c + s(276) * Math.cos(a), c + s(276) * Math.sin(a)); x.stroke();
  }
  /** The bar's grid: 16 steps in four groups (the beats), three rows (treble on top, bass at the foot);
   * a cell's ink its share of the last four bars' hits, the step "now" is in outlined in the accent. */
  _drawGrid(state, cells, step) {
    const s = this.s, cv = this.$(".grid"), W = s(640), H = s(108);
    if (cv.width !== W) cv.width = W; if (cv.height !== H) cv.height = H;
    const x = cv.getContext?.("2d"); if (!x) return;
    const cs = getComputedStyle(this.el), col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    x.clearRect(0, 0, W, H);
    const tint = this.orange ?? col("--tint");
    const gap = s(5), beatGap = s(20), rowGap = s(6);
    const cw = (W - (STEPS - 4) * gap - 3 * beatGap) / STEPS, ch = (H - 2 * rowGap) / 3;
    const left = (k) => k * (cw + gap) + Math.floor(k / 4) * (beatGap - gap);
    for (let row = 0; row < 3; row++) {
      const y = (2 - row) * (ch + rowGap);
      for (let k = 0; k < STEPS; k++) {
        const v = cells[row][k];
        x.fillStyle = col("--ink3"); x.globalAlpha = 0.1;
        x.fillRect(left(k), y, cw, ch);
        // the grid's rows and the wheel's rings share a colour per band (bass orange, middle green,
        // treble blue), fixed whatever the cover (the owner, 2026-12-14)
        if (v > 0) { x.globalAlpha = 0.25 + 0.75 * v; x.fillStyle = this.bands?.[row] ?? tint; x.fillRect(left(k), y, cw, ch); }
      }
    }
    if (step < 0) return;
    x.globalAlpha = state === "held" ? 0.4 : 0.8; x.strokeStyle = col("--ink2"); x.lineWidth = s(3);
    x.strokeRect(left(step) - s(3), s(1.5), cw + s(6), H - s(3));
  }

  _draw(state, dots, hand, lit) {
    const s = this.s, D = s(560), cv = this.$(".wheel");
    if (cv.width !== D) { cv.width = D; cv.height = D; }
    const x = cv.getContext?.("2d"); if (!x) return;
    const cs = getComputedStyle(this.el), col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    const c = D / 2, R = D / 2 - s(12), rings = [0.42, 0.62, 0.82].map((k) => R * k);
    const angle = (phase) => -Math.PI / 2 + phase * Math.PI * 2;
    x.clearRect(0, 0, D, D);
    // the rings (bass, middle, treble) and the bar's circle, faint: the frame the dots sit in
    x.strokeStyle = col("--ink3"); x.lineWidth = 1;
    for (const r of rings) { x.globalAlpha = 0.18; x.beginPath(); x.arc(c, c, r, 0, Math.PI * 2); x.stroke(); }
    x.globalAlpha = 0.35; x.lineWidth = s(2); x.beginPath(); x.arc(c, c, R, 0, Math.PI * 2); x.stroke();
    // the onsets: one dot each at its place in the bar, larger when stronger, fading with age
    for (const d of dots) {
      const a = angle(d.phase), r = rings[d.ring];
      x.fillStyle = this.bands?.[d.ring] ?? col("--tint");
      x.globalAlpha = 0.25 + 0.75 * Math.max(0, Math.min(1, d.fade));
      x.beginPath(); x.arc(c + r * Math.cos(a), c + r * Math.sin(a), s(6) + s(12) * d.size, 0, Math.PI * 2); x.fill();
    }
    // the four beat ticks; the one the hand just passed in the accent (held: the last lock, dimmer)
    for (let k = 0; k < BEATS; k++) {
      const a = angle(k / BEATS), on = k === lit;
      x.globalAlpha = on ? (state === "held" ? 0.6 : 1) : 0.6;
      x.strokeStyle = on ? (this.orange ?? col("--tint")) : col("--ink3"); x.lineWidth = on ? s(12) : s(6); x.lineCap = "round";
      x.beginPath(); x.moveTo(c + (R - s(30)) * Math.cos(a), c + (R - s(30)) * Math.sin(a));
      x.lineTo(c + (R + s(6)) * Math.cos(a), c + (R + s(6)) * Math.sin(a)); x.stroke();
    }
    if (hand === null) return;
    const a = angle(hand);
    x.globalAlpha = state === "held" ? 0.5 : 1; x.strokeStyle = col("--ink"); x.lineWidth = s(6); x.lineCap = "round";
    x.beginPath(); x.moveTo(c, c); x.lineTo(c + (R - s(18)) * Math.cos(a), c + (R - s(18)) * Math.sin(a)); x.stroke();
  }
}

/** Spectrum (SPEC-089): the Rhythm view's left column as it is (tempo, confidence, the bar's grid), and
 * on the right the bar's spectrogram: one board's 31 third octaves (SPEC-093: the room's, every board
 * averaged, while the deck has it fresh; a band at the microphones' floor empty) painted at their place in the bar
 * (bass rings inside, treble outside, the Rhythm bands' colours), each ring against its own loudest of
 * the last 10 s; each turn replaces the last, and the radar dims what the hand passed, so a change reads
 * against last turn's faint figure (Amendment 1). Under the bar the room's LAeq. Without a locked beat the
 * wheel turns once every 2 s and shows no ticks. Reduced motion: no hand, no flashes; it still paints. */
const LEVEL_HOLD_MS = 250;       // the Spectrum's number: 4 changes a second at most (alive, no flicker)

export class SpectrumView extends RhythmView {
  constructor(deck, name = "spectrum", { curve = null } = {}) {
    super(deck, name, { footer: false });
    this.el.classList.add("rhythm", "spectrum");   // the Rhythm view's slots and type, shared; Key spectrum shares Spectrum's
    this.ring = new SpectrumRing(); this.bars = new SpectrumBars(); this.paint = new BarPaint(); this.quietWatch = new QuietWatch();
    this.board = null; this.map = null; this.buf = null;
    // Amendment 2: the wheel is the radial spectrum (sketch A) by default; the card option
    // spectrum_wheel: paint keeps Amendment 1's painted spectrogram for comparison
    this.wheel = deck._cfg?.spectrum_wheel === "paint" ? "paint" : "bars";
    // Amendment 3 (the owner: "dB to the top, BPM near the grid"): the level in large type on top, its
    // bar under it (40-100 dB), the tempo smaller above the grid; the confidence is not drawn
    const spl = document.createElement("div"); spl.className = "spl"; spl.innerHTML = `<span class="v">—</span><small>dB</small>`;
    this.$(".tempo").prepend(spl);
    // the owner: small numbers under the bar, and no orange bar (too many colours): a neutral bar
    const scale = document.createElement("div"); scale.className = "scale";
    scale.innerHTML = `<span>${LEVEL_LO_DB}</span><span>${(LEVEL_LO_DB + LEVEL_HI_DB) / 2}</span><span>${LEVEL_HI_DB}</span>`;
    this.$(".conf").after(scale);
    // Amendment 6 (the owner: "more air on the left; the BPM right of the squares, between them and the
    // wheel, smaller"): the tempo leaves the column for its own slot at the grid's foot
    this.el.append(this.$(".bpm"));
    this.barIsLevel = true;
    // Amendment 8: the track's loudness curve (live-sound's landscape, SPEC-092) in the grid's place, and the
    // track line on top; spectrum_curve: line is sketch B (a cover, a tall line, the level on its tip),
    // spectrum_curve: none keeps Amendment 7's grid
    const cfg = deck._cfg ?? {};
    // spectrum_curve: none keeps Amendment 7's grid; so does a screen without live-sound's landscape
    const want = cfg.spectrum_curve;
    // Amendment 14: Key spectrum (its own view, built on this one) draws the key curve; Spectrum's options stay
    this.curve = curve ?? (!cfg.landscape_sensor || want === "none" ? null : want === "line" || want === "bars" ? want : "bands");
    this.edge = new LiveEdge();
    this.player = null; this.ls = null; this.art = "";
    if (this.curve) {
      this.el.classList.add("curve", `curve-${this.curve}`);
      if (this.curve !== "line") {
        this.el.classList.add("curve-top");   // the level and the tempo over the curve
        const pb = progressBar(); pb.classList.add("live"); this.el.append(pb);   // Amendment 10
      }
      const tl = trackLine(); tl.classList.add("live"); this.el.append(tl);
      const cv = document.createElement("canvas"); cv.className = "tcurve live"; this.el.append(cv);
      if (this.curve === "line") { const img = document.createElement("img"); img.className = "cover live"; img.alt = ""; img.style.display = "none"; this.el.prepend(img); }
    }
  }
  update(d) {
    super.update(d);
    if (!this.curve) return;
    this.ls = d?.landscape ?? null;
    const art = d?.track?.art || "";
    const img = this.$(".cover");
    if (img && art !== this.art) { this.art = art; if (art) img.src = art; img.style.display = art ? "" : "none"; this.el.classList.toggle("art", !!art); }
  }
  /** No footer here (SPEC-092 §6 amended): the track line is the view's own, the curve its progress. */
  footer(player) {
    this.player = player ?? null;
    if (!this.curve) return;
    const m = footerModel(this.player);
    fillTrackLine(this.$(".tline"), m);
  }
  /** Amendment 8 drops the bar's grid (spectrum_curve: none keeps it). */
  _drawGrid(...args) { if (!this.curve) super._drawGrid(...args); }
  /** What the curve draws at wall time `now`: the bars, the axis, the present and the times; null when
   * nothing plays. Exposed for the tests. */
  curveModel(now = Date.now()) {
    const p = this.player, a = p?.attributes ?? {};
    // a source without a title (an analogue input, a stream) still draws: the last 6 minutes scroll
    if (!p || p.state !== "playing" && p.state !== "paused") return null;
    const titled = !!a.media_title;
    const startMs = trackStart(a), pos = positionAt(p, now);
    const dur = Number(a.media_duration), hasDur = Number.isFinite(dur) && dur > 0;
    const L = this.ls?.L ?? null, cols = this.ls?.state?.cols ?? [];
    const bars = curveBars(L, cols);
    const lanes = this.curve === "bands" ? bandLanes(L, cols) : null;
    const nowMs = Number.isFinite(startMs) && pos !== null ? startMs + pos * 1000 : now;
    const reason = !L ? "none" : !bars.length && pos !== null && pos > 10 ? "late" : null;
    // the elapsed time only for a track (an untitled input's position is how long the input has been on)
    return { bars, lanes, startMs, durationS: hasDur ? dur : null, nowMs, elapsed: pos === null || !titled ? "" : clockOf(pos), total: hasDur ? clockOf(dur) : "", reason };
  }
  _drawCurve() {
    const cv = this.$(".tcurve"); if (!cv) return;
    const s = this.s, cw = s(this.axisW ?? 760), W = this.curve === "bands" ? cw + s(160) : cw + s(60), H = this.curve === "line" ? s(500) : s(250);
    if (cv.width !== W) cv.width = W; if (cv.height !== H) cv.height = H;
    const m = this.curveModel();
    // Amendment 10: with the level on top the times sit under the progress bar, not on the curve
    const pb = this.$(".tprog");
    if (pb) {
      const f = footerModel(this.player), key = `${f.elapsed}|${f.total}|${f.frac === null ? "" : f.frac.toFixed(4)}`;
      if (key !== this.progKey) { this.progKey = key; fillProgress(pb, f); }
      if (m) { m.elapsed = ""; m.total = ""; }
    }
    this.drawn = { ...this.drawn, curve: m ? { bars: m.bars.length, reason: m.reason } : null };
    const x = cv.getContext?.("2d"); if (!x) return;
    x.clearRect(0, 0, W, H);
    if (!m) return;
    const cs = getComputedStyle(this.el), col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    const font = cs.fontFamily || "sans-serif";
    const top = this.curve === "line" ? s(70) : s(12), ch = this.curve === "line" ? s(330) : s(226), foot = top + ch;
    const ax = timeAxis({ startMs: m.startMs, durationS: m.durationS, nowMs: m.nowMs, x0: 0, width: cw });
    const px = Math.max(0, Math.min(cw, ax.x(m.nowMs)));
    const accent = this.orange ?? col("--tint"), bands = this.bands ?? ["#c8560a", "#23864a", "#2a64b0"];
    // the rest of the track: a faint base line
    if (this.curve !== "bands" && this.curve !== "key") { x.globalAlpha = 0.3; x.fillStyle = col("--ink3"); x.fillRect(px, foot - s(3), cw - px, s(3)); }
    const yOf = (h) => foot - h * ch;
    // without a duration the axis is the last 6 minutes: older columns are off it
    const bars = m.bars.filter((b) => b.t1 > ax.t0);
    if (this.curve === "bars") {
      for (const b of bars) {
        const x0 = Math.max(0, ax.x(b.t0)), x1 = Math.min(px, ax.x(b.t1));
        if (x1 <= x0) continue;
        x.globalAlpha = b.music ? 0.25 + 0.75 * b.h : 0.15;
        x.fillStyle = b.group === null ? col("--ink3") : bands[b.group];
        x.fillRect(x0, yOf(b.h), Math.max(1, x1 - x0 - s(1)), b.h * ch);
      }
    } else if (this.curve === "key") {
      this._drawKeyCurve(x, m, ax, px, top, ch, cw, col, font);
    } else if (this.curve === "bands") {
      // treble on top, bass at the foot; middle and treble a line on its own scale with a faint fill under it
      // Amendment 13 (the owner: "the bass as bars, not as a line"): the bass lane is one bar per column
      const gap = s(14), lh = (ch - 2 * gap) / 3, cs3 = m.lanes.cols.filter((c) => c.t1 > ax.t0);
      // Amendment 11: each lane on a faint ground (A12: 20 %) (readable from the sofa), named at its right end; a lane
      // without data (a quiet track's treble under the mic's floor) a dashed base, so it reads as empty
      const names = [this.t("card.views.spectrum.lane_bass"), this.t("card.views.spectrum.lane_middle"), this.t("card.views.spectrum.lane_treble")];
      [2, 1, 0].forEach((g, k) => {
        const base = top + k * (lh + gap) + lh, r = g === 0 ? m.lanes.rawRange[g] : m.lanes.range[g];
        // 20 %: the screens' tone curve and contrast (colour_gamma, colour_contrast) crushed 7 % to black
        x.globalAlpha = 0.2; x.fillStyle = col("--ink"); x.fillRect(0, base - lh, cw, lh);
        x.globalAlpha = 1; x.fillStyle = r ? bands[g] : col("--ink3");
        x.font = `${s(26)}px ${font}`; x.textAlign = "left"; x.textBaseline = "middle";
        x.fillText(names[g], cw + s(16), base - lh / 2);
        if (!r) {
          x.globalAlpha = 0.5; x.strokeStyle = col("--ink3"); x.lineWidth = s(2); x.setLineDash?.([s(8), s(8)]);
          x.beginPath(); x.moveTo(0, base - s(1)); x.lineTo(px, base - s(1)); x.stroke(); x.setLineDash?.([]);
          return;
        }
        const yOf3 = (v) => base - Math.max(0, Math.min(1, (v - r.lo) / (r.hi - r.lo))) * (lh - s(4));
        if (g === 0) {
          // a bar per 4 s column from the lane's foot (3 px at its lowest, so a quiet column still shows),
          // brighter when louder (the grid's rule); a 2 px gap between columns
          for (const b of laneBars(m.lanes, 0)) {
            if (b.t1 <= ax.t0) continue;
            const x0 = Math.max(0, ax.x(b.t0)), x1 = Math.min(px, ax.x(b.t1)); if (x1 <= x0) continue;
            const h = s(3) + b.n * (lh - s(7));
            x.globalAlpha = 0.4 + 0.6 * b.n; x.fillStyle = bands[0];
            x.fillRect(x0, base - h, Math.max(1, x1 - x0 - s(2)), h);
          }
          return;
        }
        let run = [];
        const flush = () => {
          if (run.length > 1) {
            x.beginPath(); run.forEach(([X, Y], j) => (j ? x.lineTo(X, Y) : x.moveTo(X, Y)));
            x.globalAlpha = 1; x.strokeStyle = bands[g]; x.lineWidth = s(3); x.lineJoin = "round"; x.stroke();
            x.lineTo(run[run.length - 1][0], base); x.lineTo(run[0][0], base); x.closePath();
            x.globalAlpha = 0.2; x.fillStyle = bands[g]; x.fill();
          }
          run = [];
        };
        for (const c of cs3) {
          const v = c.lv[g];
          if (v === null) { flush(); continue; }
          run.push([Math.min(px, Math.max(0, ax.x((c.t0 + c.t1) / 2))), yOf3(v)]);
        }
        flush();
      });
    } else if (bars.length) {
      x.beginPath();
      bars.forEach((b, k) => { const X = Math.min(px, Math.max(0, ax.x((b.t0 + b.t1) / 2))); k ? x.lineTo(X, yOf(b.h)) : x.moveTo(X, yOf(b.h)); });
      const last = bars[bars.length - 1];
      x.lineTo(Math.min(px, ax.x(last.t1)), yOf(last.h));
      x.globalAlpha = 1; x.strokeStyle = col("--ink"); x.lineWidth = s(3); x.lineJoin = "round"; x.stroke();
      x.lineTo(Math.min(px, ax.x(last.t1)), foot); x.lineTo(Math.max(0, ax.x((bars[0].t0 + bars[0].t1) / 2)), foot); x.closePath();
      x.globalAlpha = 0.1; x.fillStyle = col("--ink"); x.fill();
    }
    // the present: the accent line with a dot where the curve is now, the elapsed time under it
    const tip = bars.length ? yOf(bars[bars.length - 1].h) : foot;
    x.globalAlpha = 1; x.fillStyle = accent; x.fillRect(px - s(1.5), top - s(8), s(3), ch + s(12));
    if (this.curve !== "bands" && this.curve !== "key") { x.beginPath(); x.arc(px, tip, s(8), 0, Math.PI * 2); x.fill(); }
    x.font = `${s(28)}px ${font}`; x.textBaseline = "top";
    const ty = foot + s(26);
    // the elapsed time under the present, kept clear of the total at the right (they met near the end)
    const tw = m.total ? x.measureText(m.total).width : 0, ew = m.elapsed ? x.measureText(m.elapsed).width : 0;
    if (m.elapsed) { x.textAlign = "center"; x.fillText(m.elapsed, Math.max(ew / 2, Math.min(cw - tw - s(24) - ew / 2, px)), ty); }
    if (m.total) { x.fillStyle = col("--ink3"); x.textAlign = "right"; x.fillText(m.total, cw, ty); }
    // B: the room's level rides on the tip, left of the present near the end
    if (this.curve === "line") {
      const db = this.drawn?.db, text = db === null || db === undefined ? "—" : String(Math.round(db));
      x.font = `500 ${s(80)}px ${font}`; x.textBaseline = "alphabetic"; x.fillStyle = col("--ink");
      const wNum = x.measureText(text).width, right = px + s(20) + wNum + s(60) > W;
      const nx = right ? px - s(20) - s(48) - wNum : px + s(20), ny = Math.max(s(70), tip - s(20));
      x.textAlign = "left"; x.fillText(text, nx, ny);
      x.font = `${s(30)}px ${font}`; x.fillStyle = col("--ink3"); x.fillText("dB", nx + wNum + s(8), ny);
    }
    if (m.reason) {
      x.font = `${s(30)}px ${font}`; x.fillStyle = col("--ink3"); x.textAlign = "left"; x.textBaseline = "alphabetic";
      x.fillText(m.reason === "late" ? this.t("card.views.spectrum.curve_late") : this.t("card.views.spectrum.curve_none"), 0, foot - s(16));
    }
  }
  /** Amendment 14: the key curve. On top the key strip (the local key's colour) with the key's name where it
   * changes (the key now always named), the chords under it; under them Track landscape's mosaic, each
   * column in its local key's family, the light by level; at the present line the live edge, the column
   * being formed, from the wheel's frames. The strips and the mosaic are kept in a layer redrawn when the
   * landscape or the axis changes; the edge is drawn on every frame. */
  _drawKeyCurve(x, m, ax, px, top, ch, cw, col, font) {
    const s = this.s, L = this.ls?.L ?? null, cols = (this.ls?.state?.cols ?? []).filter((i) => L && L.ends[i] > ax.t0);
    this.drawn = { ...this.drawn, edge: false };
    if (!L) return;
    const tk = trackKey(L, cols), keyAt = (i) => columnKey(L, i, tk);
    const LAB = top + s(20), KEY_Y = top + s(30), KEY_H = s(8), CH_Y = KEY_Y + KEY_H + s(4), CH_H = s(5), BODY = CH_Y + CH_H + s(10);
    const foot = top + ch, bh = foot - BODY, groups = L.groups;
    const changes = groups.reduce((n, g, b) => n + (b > 0 && g !== groups[b - 1] ? 1 : 0), 0);
    const rowH = (bh - changes * s(2)) / groups.length, rowY = [];
    { let y = foot; groups.forEach((g, b) => { if (b > 0 && g !== groups[b - 1]) y -= s(2); y -= rowH; rowY.push(y); }); }
    const top30 = trackTop(L, cols);
    const span = (i) => { const a = Math.max(0, ax.x(L.ends[i] - L.columnS * 1000)), b = Math.min(cw, ax.x(L.ends[i])); return b > a ? [a, b] : null; };
    const W = x.canvas.width, H = x.canvas.height;
    const layerKey = `${L.until}|${L.n}|${cols.length}|${m.startMs}|${m.durationS}|${W}|${H}|${m.durationS ? "" : Math.floor(m.nowMs / 1000)}`;
    if (layerKey !== this.keyLayerKey) {
      this.keyLayerKey = layerKey;
      const c = this.keyLayer ?? (globalThis.OffscreenCanvas ? new OffscreenCanvas(W, H) : document.createElement("canvas"));
      if (c.width !== W) c.width = W; if (c.height !== H) c.height = H;
      this.keyLayer = c;
      const y = c.getContext?.("2d");
      if (y) {
        y.clearRect(0, 0, W, H);
        // the key strip and its names, the chord strip
        const shown = { ...L, key: L.key.map((_, i) => keyAt(i)), keySource: L.key.map((_, i) => columnSource(L, i, tk)) }, labels = [];
        const lighter = L.keyRef?.some(Boolean);
        for (const run of keyRuns(shown, cols)) {
          const a = span(run.from), b = span(run.to); if (!a || !b) continue;
          y.globalAlpha = (run.key ? 1 : 0.5) * (lighter && run.source === "room" ? 0.55 : 1);
          y.fillStyle = keyColour(run.key); y.fillRect(a[0], KEY_Y, b[1] - a[0], KEY_H);
          if (run.key) {
            const names = this.t(`card.views.track_landscape.tonic.${run.key.mode}`).split(" ");
            labels.push([a[0], this.t(`card.views.track_landscape.${run.key.mode}`, { tonic: names[run.key.tonic] ?? "?" }), run.source]);
          }
        }
        // the key now is always named; an earlier name it would run into is left out
        y.globalAlpha = 1; y.fillStyle = col("--ink2"); y.font = `${s(26)}px ${font}`; y.textAlign = "left"; y.textBaseline = "alphabetic";
        let right = Infinity;
        // SPEC-095: the rightmost name (the key now) says whose it is once the player's key is in the ring
        const last = labels[labels.length - 1];
        if (last && lighter && last[2]) last[1] = `${last[1]} · ${this.t(`card.views.key_source.${last[2]}`)}`;
        for (let j = labels.length - 1; j >= 0; j--) {
          const [lx, name] = labels[j], w = y.measureText(name).width;
          if (lx + w + s(16) > right) continue;
          y.fillText(name, lx, LAB); right = lx;
        }
        for (const i of cols) { const ch2 = L.chord[i], sp = span(i); if (!ch2 || !sp) continue; y.fillStyle = chordColour(ch2); y.fillRect(sp[0], CH_Y, sp[1] - sp[0] - s(1), CH_H); }
        // the mosaic on its ground (A12: ink at 20 %, which the screen's tone curve keeps above black)
        y.globalAlpha = 0.2; y.fillStyle = col("--ink"); y.fillRect(0, BODY, cw, bh); y.globalAlpha = 1;
        for (const i of cols) {
          if (!isMusic(L, i)) continue; const sp = span(i); if (!sp) continue;
          const k = keyAt(i), fam = { bass: ramp(k, "bass"), middle: ramp(k, "middle"), treble: ramp(k, "treble") };
          for (let b = 0; b < L.bandsHz.length; b++) {
            const u = cellAt(L, i, b); if (!u) continue;
            const [r, g, bl] = rampAt(fam[groups[b]], levelOf(u, top30));
            y.fillStyle = `rgb(${r},${g},${bl})`; y.fillRect(sp[0], rowY[b], sp[1] - sp[0] - s(0.6), rowH - s(0.6));
          }
        }
      }
    }
    if (this.keyLayer?.getContext) x.drawImage(this.keyLayer, 0, 0);
    // the live edge: from the last published column to the present line (at least 6 px), in the key now
    const cells = this.edge.cells(L, performance.now(), m.nowMs);
    const last = cols.length ? L.ends[cols[cols.length - 1]] : m.startMs;
    if (!cells || top30 === null || !Number.isFinite(last)) return;
    const x1 = px, x0 = Math.max(0, Math.min(ax.x(last), px - s(6)));
    if (x1 - x0 < 1) return;
    const k = this._keyNow(), fam = { bass: ramp(k, "bass"), middle: ramp(k, "middle"), treble: ramp(k, "treble") };
    for (let b = 0; b < groups.length && b < cells.length; b++) {
      if (!cells[b]) continue;
      const [r, g, bl] = rampAt(fam[groups[b]], levelOf(cells[b], top30));
      x.fillStyle = `rgb(${r},${g},${bl})`; x.fillRect(x0, rowY[b], x1 - x0, rowH - s(0.6));
    }
    this.drawn = { ...this.drawn, edge: true };
  }
  /** Too quiet to draw: the board's LAeq under 35 dB for 3 s (unknown: not quiet). */
  quiet(now = performance.now()) { return this.quietWatch.quiet(now); }
  /** Rhythm's wheel replaced: the spectrogram, the ticks and the hand. */
  /** Amendment 14: the key now, the strip's right end (its local key, else the track's when clear); null
   * when unclear or without the landscape. */
  _keyNow() {
    const L = this.ls?.L ?? null, cols = this.ls?.state?.cols ?? [];
    if (!L || !cols.length) return null;
    const tk = trackKey(L, cols);
    return columnKey(L, cols[cols.length - 1], tk);
  }
  /** SPEC-095: whose the key now is ("player" | "room"), null without the player's key in the ring. */
  _keySourceNow() {
    const L = this.ls?.L ?? null, cols = this.ls?.state?.cols ?? [];
    if (!L || !cols.length || !L.keyRef?.some(Boolean)) return null;
    return columnSource(L, cols[cols.length - 1], trackKey(L, cols));
  }
  _draw(state, dots, hand, lit) {
    const feed = this.deck._feed, now = this.now ?? performance.now(), r = this.r;
    // Amendment 14: the wheel and the accent in the key's family (bass deep, middle the key's own colour,
    // treble pale); an unclear key keeps Rhythm's band colours rather than three greys on a live picture
    const key = this.curve === "key" ? this._keyNow() : null;
    if (clearKey(key)) {
      this.bands = [cellColour(key, "bass", 1), cellColour(key, "middle", 0.85), cellColour(key, "treble", 0.7)];
      this.orange = keyColour(key);
    }
    this.drawn = { ...this.drawn, key: clearKey(key) ? { tonic: key.tonic, mode: key.mode } : null };
    const locked = state !== "none" && trusted(r) && timed(r);
    const turnMs = locked ? BEATS * r.periodMs : FREE_TURN_MS;
    const phaseOf = locked ? (t) => barPhase(r, t) : freePhase;
    const was = this.board;
    this.board = feed ? spectrumBoard(feed, this.board, r, this.deck._rhythmBoards?.() ?? [], now, this.boardLiveAt) : null;
    if (this.board !== was) this.boardLiveAt = now;
    if (this.locked !== locked) { this.ring.clear(); this.locked = locked; }   // a new time line: start again
    // SPEC-093 Part A: the room's frame (every board, dB SPL, floor flags) while the deck chooses it; the
    // board's frames as before otherwise. A new source starts the scales again (dB SPL is not dBFS).
    const room = this.deck._liveChoice?.()?.room ?? null, source = room ? "room" : "board";
    if (source !== this.source) { if (this.source) { this.bars.reset(); this.ring.rescale(); } this.source = source; }
    if (room) {
      if (this.curve === "key") this.edge.feed(room, true, now);
      if (this.wheel === "bars") this.bars.feed(room, now);
      else if (this.ring.feed("room", room, now, phaseOf, turnMs)) this.fresh = true;
    }
    if (this.board) {
      let f = null; try { f = feed.latest(this.board, 1); } catch { f = null; }
      if (f) this.boardLiveAt = now;
      if (!room && f && this.curve === "key") this.edge.feed(f, false, now);
      if (room) { /* the board keeps the fallback and the quiet test; the bars and the number are the room's */ }
      else if (f && this.wheel === "bars") this.bars.feed(f, now);
      else if (f && this.ring.feed(this.board, f, now, phaseOf, turnMs)) this.fresh = true;
      let lv = null; try { lv = feed.latest(this.board, 4); } catch { lv = null; }
      if (lv) this.quietWatch.note(lv, now);
    }
    this.ring.decay(now, turnMs);
    // SPEC-093 Amendment 1: while the room is the source, the number is the room's LAeq (the energy mean
    // of the calibrated boards); otherwise, or when the room sends none, the board's as before
    const from = room && Number.isFinite(room.laeq) ? "room" : "board";
    const next = from === "room" ? room.laeq : this.quietWatch.level(now);
    // read from the sofa: the number changes at most 4 times a second (the room's frames come ~23/s, each a
    // 1 s LAeq, so a step between updates stays small), at once when its source changes or it starts or stops
    const held = this.dbHeld;
    const keep = held && held.from === from && (held.db === null) === (next === null) && now - held.at < LEVEL_HOLD_MS;
    if (!keep) this.dbHeld = { from, db: next, at: now };
    const db = this.dbHeld.db;
    const text = db === null ? "—" : String(Math.round(db));
    const v = this.$(".spl .v");
    if (v.textContent !== text) v.textContent = text;
    const width = `${Math.round(db === null ? 0 : Math.max(0, Math.min(1, (db - LEVEL_LO_DB) / (LEVEL_HI_DB - LEVEL_LO_DB))) * 100)}%`;
    const bar = this.$(".conf b");
    if (bar.style.width !== width) bar.style.width = width;
    const t = now + this.lagMs, still = this.reducedMotion;
    const shownHand = still ? null : phaseOf(t);
    this.drawn = { ...this.drawn, board: this.board, source, locked, hand: shownHand, db, wheel: this.wheel };
    if (this.curve) this._drawCurve();
    if (this.wheel === "bars") { this.bars.step(now); this._paintBars(); return; }
    this._paint(state, locked ? lit : -1, shownHand, locked);
  }
  /** Amendment 2 (sketch A): 31 bars from a ring outwards, bass at the top going clockwise, each as long
   * as its band is loud, a peak mark past it that holds and falls; five frequencies named round it.
   * SPEC-093 B1: the length on its group's own scale (bass, middle, treble; lib/spectrum.js groupTops). */
  /** Amendments 6-7: a faint track and a fading mosaic of painted cells (the painted wheel's look), the
   * bars now as brush bristles over it, five frequencies round it; no peak marks. */
  _paintBars() {
    const s = this.s, D = s(560), cv = this.$(".wheel");
    if (cv.width !== D) { cv.width = D; cv.height = D; }
    const x = cv.getContext?.("2d"); if (!x) return;
    const cs = getComputedStyle(this.el), col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    const c = D / 2, r0 = s(112), L = s(114), W = s(22), outer = r0 + L + s(14);
    const now = this.now ?? 0;
    this.paint.update(this.bars, now);
    if (!this.pmap || this.pmapD !== D) {
      this.pmap = barPaintMap(D, r0, L); this.pmapD = D;
      this.pbuf = typeof ImageData === "function" ? new ImageData(D, D) : null;
      this.poff = globalThis.OffscreenCanvas ? new OffscreenCanvas(D, D) : null;
    }
    const bandsHex = this.bands ?? ["#c8560a", "#23864a", "#2a64b0"], bands = bandsHex.map(rgbOf);
    x.clearRect(0, 0, D, D);
    if (this.pbuf && this.poff) {
      const px = this.pbuf.data, map = this.pmap, cells = this.paint.cells, g = this.paint.grain, per = PAINT_SUB * PAINT_RAD;
      for (let i = 0, n = map.length; i < n; i++) {
        const k = map[i], o = i * 4;
        if (k < 0) { px[o + 3] = 0; continue; }
        const c3 = bands[groupOf((k / per) | 0)];
        px[o] = c3[0]; px[o + 1] = c3[1]; px[o + 2] = c3[2];
        // Amendment 7: a faint track under every bar (12 %); the mosaic at full strength, its cells' changing
        // intensity is the pulse the owner likes ("the music's pulse shows in the mosaics' intensity")
        px[o + 3] = Math.round(255 * (0.12 + 0.88 * cells[k] * g[k]));
      }
      this.poff.getContext("2d").putImageData(this.pbuf, 0, 0);
      x.globalAlpha = 1; x.drawImage(this.poff, 0, 0);
    }
    // the frame: the outer circle, faint
    x.strokeStyle = col("--ink3"); x.lineWidth = s(2); x.globalAlpha = 0.3;
    x.beginPath(); x.arc(c, c, outer, 0, Math.PI * 2); x.stroke();
    // Amendment 7 (the owner: "between the brush and the mosaic; no dot; peaks out"): five bristles as a
    // light glaze over the mosaic, square ends, each a little longer or shorter, changing every 4 frames
    this.frameNo = (this.frameNo ?? 0) + 1;
    const BR = 5, bw = W / BR, seed = 1000 + (this.frameNo >> 2);
    x.lineCap = "butt"; x.lineWidth = bw * 1.1;
    for (let b = 0; b < BANDS; b++) {
      const v = this.bars.shown[b]; if (v <= 0.005) continue;
      const strength = barAlpha(this.bars.rel[b]);
      const a = -Math.PI / 2 + barTurn(b) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      x.strokeStyle = bandsHex[groupOf(b)];
      for (let k = 0; k < BR; k++) {
        const off = (k - (BR - 1) / 2) * bw, ox = -sa * off, oy = ca * off;
        const l = Math.max(0, v * L * (1 + 0.16 * (grain(b, k, seed) - 0.5)));
        // a light glaze, so the mosaic's cells show through it
        x.globalAlpha = 0.4 * strength * (0.7 + 0.3 * grain(b, k + 11, seed));
        x.beginPath(); x.moveTo(c + r0 * ca + ox, c + r0 * sa + oy); x.lineTo(c + (r0 + l) * ca + ox, c + (r0 + l) * sa + oy); x.stroke();
      }
    }
    // five frequencies, small, outside the bars: 63 Hz, 250 Hz, 1 kHz, 4 kHz, 16 kHz (bands 5, 11, 17, 23, 29)
    x.globalAlpha = 1; x.fillStyle = col("--ink3"); x.font = `${s(24)}px ${cs.fontFamily || "sans-serif"}`;
    x.textAlign = "center"; x.textBaseline = "middle";
    for (const [b, label] of [[5, "63"], [11, "250"], [17, "1k"], [23, "4k"], [29, "16k"]]) {
      const a = -Math.PI / 2 + barTurn(b) * Math.PI * 2;
      x.fillText(label, c + (outer + s(20)) * Math.cos(a), c + (outer + s(20)) * Math.sin(a));
    }
  }
  _paint(state, lit, hand, locked) {
    const s = this.s, D = s(560), cv = this.$(".wheel");
    if (cv.width !== D) { cv.width = D; cv.height = D; }
    const x = cv.getContext?.("2d"); if (!x) return;
    const cs = getComputedStyle(this.el), col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    const c = D / 2, R = D / 2 - s(12), hole = s(70), gap = s(8);
    const angle = (phase) => -Math.PI / 2 + phase * Math.PI * 2;
    // the spectrogram: one pixel lookup per wheel size, the band colours, the level as alpha
    if (!this.map || this.mapD !== D) {
      this.map = wheelMap(D, hole, R - s(4), gap); this.mapD = D;
      this.buf = typeof ImageData === "function" ? new ImageData(D, D) : null;
      this.off = globalThis.OffscreenCanvas ? new OffscreenCanvas(D, D) : null;
    }
    x.clearRect(0, 0, D, D);
    const bands = (this.bands ?? ["#c8560a", "#23864a", "#2a64b0"]).map(rgbOf);
    const rgb = Array.from({ length: BANDS }, (_, b) => bands[groupOf(b)]);
    // the picture is built again only for a new frame or every 50 ms (the radar): about 23 times a
    // second, not every animation frame; the hand and the ticks are drawn on it every frame
    const now = this.now ?? 0;
    if (this.buf && this.off && (this.fresh || !(now - (this.builtAt ?? -Infinity) < 50))) {
      this.fresh = false; this.builtAt = now;
      const px = this.buf.data, map = this.map, cells = this.ring.cells;
      // the radar: what the hand just painted at full strength, the last turn dim ahead of it
      const fade = new Float32Array(SECTORS);
      for (let k = 0; k < SECTORS; k++) fade[k] = radarFade(k, hand);
      for (let i = 0, n = map.length; i < n; i++) {
        const k = map[i], o = i * 4;
        if (k < 0) { px[o + 3] = 0; continue; }
        const v = cells[k] * fade[(k / BANDS) | 0], c3 = rgb[k % BANDS];
        px[o] = c3[0]; px[o + 1] = c3[1]; px[o + 2] = c3[2];
        // a faint track under every ring, so the frame reads before the sound fills it
        px[o + 3] = Math.round(255 * (0.07 + 0.93 * v));
      }
      this.off.getContext("2d").putImageData(this.buf, 0, 0);
    }
    if (this.off) { x.globalAlpha = 1; x.drawImage(this.off, 0, 0); }
    // the bar's circle, faint
    x.strokeStyle = col("--ink3"); x.globalAlpha = 0.35; x.lineWidth = s(2);
    x.beginPath(); x.arc(c, c, R, 0, Math.PI * 2); x.stroke();
    // the beat ticks only with a trusted beat (a free turn has no beats)
    if (locked) {
      for (let k = 0; k < BEATS; k++) {
        const a = angle(k / BEATS), on = k === lit;
        x.globalAlpha = on ? (state === "held" ? 0.6 : 1) : 0.6;
        x.strokeStyle = on ? (this.orange ?? col("--tint")) : col("--ink3"); x.lineWidth = on ? s(12) : s(6); x.lineCap = "round";
        x.beginPath(); x.moveTo(c + (R - s(14)) * Math.cos(a), c + (R - s(14)) * Math.sin(a));
        x.lineTo(c + (R + s(8)) * Math.cos(a), c + (R + s(8)) * Math.sin(a)); x.stroke();
      }
    }
    if (hand === null) return;
    const a = angle(hand);
    x.globalAlpha = state === "held" ? 0.5 : locked ? 1 : 0.6; x.strokeStyle = col("--ink"); x.lineWidth = s(5); x.lineCap = "round";
    x.beginPath(); x.moveTo(c + hole * Math.cos(a), c + hole * Math.sin(a)); x.lineTo(c + (R - s(2)) * Math.cos(a), c + (R - s(2)) * Math.sin(a)); x.stroke();
  }
}

/** Key spectrum (SPEC-089 Amendment 14): Spectrum and Track landscape in one view, as its own view: Spectrum's
 * left column and wheel, the key curve in the curve slot (the key strip, the chords, Track landscape's
 * mosaic with a live edge at the present line) and the wheel and the accent in the key now's colours. */
const KEY_AXIS_W = 880;   // Amendment 15: B, "not quite so wide" (the wheel at x 1200 in the CSS)
export class KeySpectrumView extends SpectrumView {
  constructor(deck) {
    super(deck, "key_spectrum", { curve: "key" });
    // Amendment 15: the level in the wheel's hole, the key now in the level's slot (in its colour); the wheel
    // further right and the curve's time axis wider (880 px)
    const k = document.createElement("div"); k.className = "kname"; this.$(".tempo").prepend(k);
    // SPEC-095: under the key now, whose it is (empty without the player's key)
    const src = document.createElement("div"); src.className = "ksrc"; k.after(src);
    const r = document.createElement("div"); r.className = "ringdb live"; r.innerHTML = `<span class="v">—</span><small>dB</small>`; this.el.append(r);
    this.axisW = KEY_AXIS_W;
  }
  _draw(...args) {
    super._draw(...args);
    const k = this._keyNow(), kn = this.$(".kname");
    let name = "—";
    if (clearKey(k)) {
      const names = this.t(`card.views.track_landscape.tonic.${k.mode}`).split(" ");
      name = this.t(`card.views.track_landscape.${k.mode}`, { tonic: names[k.tonic] ?? "?" });
    }
    if (kn.textContent !== name) kn.textContent = name;
    const source = clearKey(k) ? this._keySourceNow() : null, ks = this.$(".ksrc");
    const st = source ? this.t(`card.views.key_source.${source}`) : "";
    if (ks.textContent !== st) ks.textContent = st;
    const kc = clearKey(k) ? keyColour(k) : "";
    if (kn.style.color !== kc) kn.style.color = kc;
    const db = this.drawn?.db, text = db === null || db === undefined ? "—" : String(Math.round(db));
    const v = this.$(".ringdb .v"); if (v.textContent !== text) v.textContent = text;
  }
}

/** "#rrggbb" to [r, g, b]. */
const rgbOf = (hex) => { const m = String(hex).match(/^#?([0-9a-f]{6})$/i); const n = m ? parseInt(m[1], 16) : 0xcccccc; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };

const LEVEL_LO_DB = 40, LEVEL_HI_DB = 100;      // Spectrum's level bar (Amendment 3), as sketch A
const PULSE_BASE = 0.02, PULSE_ENERGY = 0.04;   // the aura grows on a beat by 2 % + 4 %·e
const SETTLE_MS = 300;                            // and settles in 300 ms
const BREATH_MS = 6000, BREATH = 0.02;            // without a beat: a slow breath, 6 s, ±2 %
const AURA_HALF = 180;                            // the aura's 360 px slot, centred on the trace's end
const TF_TRACE = { top: 64, height: 480 };          // the trace's slot above the track footer (CSS .mood.tf .trace)

/** Boomy notes (SPEC-088 §3, Amendment 1): the bass note the room holds now, from the feed's bass
 * frames (lib/boomy.js LiveBoomy), and what has boomed in this track. Left the note now, how far it
 * stands over its neighbours, the bar of that, one line of the track's booming notes and the track's
 * grid (its top three notes, the track in sixteenths, the part playing outlined); right the bass wheel,
 * live, the track's average a thin outline. Everything starts over with the next track. */
const LIVE_TOP = 3;   // the wheel's orange, named notes at most

export class BoomyView extends View {
  constructor(deck) {
    super(deck, "boomy");
    this.el.innerHTML = `<div class="head live"><div class="note"><span class="v">—</span><small></small></div><div class="conf"><b></b></div><div class="count"></div></div>
      <canvas class="grid live"></canvas><canvas class="wheel live"></canvas>`;
    this.$ = (q) => this.el.querySelector(q);
    this.drawn = { spokes: 0, booms: 0, rows: 0, gridAt: -Infinity, gridKey: null };
    this.shown = null;           // the wheel's eased levels
    this.playing = false;
    mountTop(this);              // Amendment 4: the track on top, its progress at the foot (no SPEC-092 footer)
  }
  footer(player, now = Date.now()) { this.player = player ?? null; this.footerFrame(now); }
  footerFrame(now = Date.now()) { fillTop(this, now); }
  whyHolder() { return this.$(".head"); }
  _set(q, text) { const e = this.$(q); if (e.textContent !== text) e.textContent = text; }
  update(d) {
    this.el.setAttribute("aria-label", this.t("card.views.boomy.name"));
    this.playing = !!d?.track;
    this.names = this.t("card.views.boomy.notes");
    const field = getComputedStyle(this.el).getPropertyValue("--field");
    this.orange = rhythmColour(field);
    if (this.el.style.getPropertyValue("--rhythm") !== this.orange) this.el.style.setProperty("--rhythm", this.orange);
    this.drawn.gridAt = -Infinity;
    this.frame(0);
  }
  /** Every frame while shown: the live reading, eased on the wheel (a quarter second); the track's
   * line and grid twice a second. */
  frame(dt, now = performance.now()) {
    const src = this.deck._boomyLive;
    const live = this.playing ? src?.read(now) : null;
    const levels = live?.music ? live.levels : null;
    const leader = live?.music ? live.leader : null;
    this._set(".note .v", leader ? noteLabel(midiName(NOTE_LO + leader.index), this.names) : "—");
    this._set(".note small", leader ? `+${Math.round(leader.db)} dB` : "");
    const width = `${Math.round(Math.min(1, Math.max(0, (leader?.db ?? 0) / FULL_DB)) * 100)}%`;
    if (this.$(".conf b").style.width !== width) this.$(".conf b").style.width = width;
    const track = this.playing && src?.trackRead ? src.trackRead() : { levels: null, booms: [], rows: [] };
    if (now - this.drawn.gridAt >= 500 || !dt) {
      this.drawn.gridAt = now;
      const names = track.booms.slice(0, ROWS).map((i) => noteLabel(midiName(NOTE_LO + i), this.names)).join(", ");
      this._set(".count", !track.levels ? "" : names ? this.t("card.views.boomy.track", { notes: names }) : this.t("card.views.boomy.track_none"));
      const col = this.playing ? src?.slot?.() ?? null : null;
      const key = JSON.stringify([track.rows, col, this.orange, this.s(1)]);
      if (key !== this.drawn.gridKey) { this.drawn.gridKey = key; this.drawn.rows = track.rows.length; this._drawGrid(track.rows, col, this.orange, this.names); }
    }
    const k = dt > 0 ? 1 - Math.exp(-dt / 0.25) : 1;
    const target = levels ?? new Array(NOTES).fill(null);
    if (!this.shown) this.shown = target.slice();
    let moved = !dt;
    this.shown = this.shown.map((v, i) => {
      const t = target[i];
      if (t === null) { if (v !== null) moved = true; return null; }
      const nv = v === null ? t : v + k * (t - v);
      if (v === null || Math.abs(nv - v) > 0.01) moved = true;
      return nv;
    });
    if (track.levels !== this._lastTrack) { this._lastTrack = track.levels; moved = true; }
    // each note's orange fades in and out (0.4 s) instead of switching
    // only the three strongest in orange and named (the owner, 2026-12-14: a tonal bass lit a dozen)
    const booms = new Set(live?.music ? live.booms.slice(0, LIVE_TOP) : []);
    this.heat ??= new Array(NOTES).fill(0);
    const kh = dt > 0 ? 1 - Math.exp(-dt / 0.4) : 1;
    this.heat = this.heat.map((h, i) => { const nh = h + kh * ((booms.has(i) ? 1 : 0) - h); if (Math.abs(nh - h) > 0.005) moved = true; return nh; });
    if (!moved) return;
    const sp = spokes().map((p, i) => ({ ...p, now: this.shown[i], booms: booms.has(i), heat: this.heat[i], hist: track.levels ? track.levels[i] : null }));
    this.drawn.spokes = sp.filter((x) => x.now !== null).length;
    this.drawn.booms = booms.size;
    this._drawWheel(sp, this.orange ?? "#f59a4a", this.names);
  }
  _ctx(q, W, H) {
    const cv = this.$(q);
    if (cv.width !== W) cv.width = W; if (cv.height !== H) cv.height = H;
    const x = cv.getContext?.("2d"); if (x) x.clearRect(0, 0, W, H);
    return x;
  }
  /** Amendment 4 (the owner picked sketch B, 2026-12-15): the note wheel. The twelve notes around (C at the
   * top, clockwise), the octaves 0-3 as rings (the lowest inside), so a note and its octaves share one wedge,
   * as a room's modes do. A cell is as bright as the note stands over its neighbours now (0-12 dB); the
   * booming ones (the three strongest) in the orange and named; a note the track's average holds 3 dB or
   * more over its neighbours outlined. */
  _drawWheel(sp, orange, names) {
    const s = this.s, D = s(560), x = this._ctx(".wheel", D, D); if (!x) return;
    const cs = getComputedStyle(this.el), col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    const c = D / 2, rIn = [s(62), s(110), s(160), s(210)], rOut = [s(100), s(152), s(202), s(252)];
    const ang = (k) => -Math.PI / 2 + (k / 12) * Math.PI * 2;
    const pcs = String(names || "C C♯ D D♯ E F F♯ G G♯ A A♯ B").split(" ");
    x.textAlign = "center"; x.textBaseline = "middle";
    x.globalAlpha = 1; x.fillStyle = col("--ink3"); x.font = `${s(26)}px Manrope, system-ui, sans-serif`;
    for (let k = 0; k < 12; k++) { const a = ang(k + 0.5); x.fillText(pcs[k] ?? "", c + s(270) * Math.cos(a), c + s(270) * Math.sin(a)); }
    x.globalAlpha = 0.8; x.font = `${s(22)}px Manrope, system-ui, sans-serif`;
    for (let o = 0; o < 4; o++) x.fillText(String(o), c, c - (rIn[o] + rOut[o]) / 2);
    sp.forEach((p, i) => {
      const midi = NOTE_LO + i, pc = midi % 12, oct = Math.floor(midi / 12) - 1;
      if (oct < 0 || oct > 3) return;
      const pad = 0.035, a0 = ang(pc) + pad, a1 = ang(pc + 1) - pad;
      const arc = () => { x.beginPath(); x.arc(c, c, rOut[oct], a0, a1); x.arc(c, c, rIn[oct], a1, a0, true); x.closePath(); };
      x.globalAlpha = 0.2; x.fillStyle = col("--ink3"); arc(); x.fill();
      const h = p.heat ?? (p.booms ? 1 : 0), lvl = p.now === null ? 0 : Math.max(0, Math.min(1, p.now / 12));
      if (lvl > 0) { x.globalAlpha = (0.15 + 0.6 * lvl) * (1 - h); x.fillStyle = col("--ink2"); arc(); x.fill(); }
      if (h > 0.02) { x.globalAlpha = (0.35 + 0.65 * lvl) * h; x.fillStyle = orange; arc(); x.fill(); }
      if (p.hist !== null && p.hist >= BOOM_DB) { x.globalAlpha = 0.7; x.strokeStyle = col("--ink2"); x.lineWidth = s(3); arc(); x.stroke(); }
      if (h > 0.5) {
        const am = (a0 + a1) / 2, rm = (rIn[oct] + rOut[oct]) / 2;
        x.globalAlpha = 1; x.fillStyle = col("--field") || "#000"; x.font = `500 ${s(24)}px Manrope, system-ui, sans-serif`;
        x.fillText(noteLabel(p.name, names), c + rm * Math.cos(am), c + rm * Math.sin(am));
      }
    });
  }
  /** The track's grid: its top three notes as rows, the track in sixteenths as columns (four groups of
   * four, as Rhythm's), each cell as strong as the note stood out there; the part playing outlined. */
  _drawGrid(rows, col, orange, names) {
    const s = this.s, W = s(880), H = s(140), x = this._ctx(".grid", W, H); if (!x) return;
    const cs = getComputedStyle(this.el), colr = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    const label = s(110), gap = s(6), group = s(18), rowGap = s(10);
    const cw = (W - label - (COLS - 1) * gap - 3 * (group - gap)) / COLS, ch = (H - 2 * rowGap) / ROWS;
    const left = (k) => label + k * (cw + gap) + Math.floor(k / 4) * (group - gap);
    x.font = `${s(34)}px Manrope, system-ui, sans-serif`; x.textBaseline = "middle";
    const cell = (k, y) => { x.beginPath(); x.roundRect ? x.roundRect(left(k), y, cw, ch, s(5)) : x.rect(left(k), y, cw, ch); };
    rows.forEach((row, r) => {
      const y = r * (ch + rowGap);
      x.globalAlpha = 1; x.fillStyle = colr("--ink2"); x.fillText(noteLabel(midiName(NOTE_LO + row.index), names), 0, y + ch / 2);
      row.cells.forEach((v, k) => {
        // every part of the track shows, played or not, so its length reads (the owner, 2026-12-14)
        x.globalAlpha = 0.22; x.fillStyle = colr("--ink3"); cell(k, y); x.fill();
        if (v) { x.globalAlpha = 0.25 + 0.75 * v; x.fillStyle = orange; cell(k, y); x.fill(); }
      });
    });
    if (!rows.length || col === null) return;
    x.globalAlpha = 0.85; x.strokeStyle = colr("--ink"); x.lineWidth = s(4);
    x.strokeRect(left(col) - s(4), s(2), cw + s(8), rows.length * (ch + rowGap) - rowGap - s(2));
  }
}

/** Room curve (SPEC-090): how the bass at one board differs from the bass at the reference board near
 * the speakers, note by note, from live-sound's long average of the music. Left the board's largest
 * deviation, one line naming the board and the model check; right a bar per note on the straight
 * semitone axis A0-B3, the range fitted to the curves (Amendment 3). The track on top and its progress
 * at the foot, as Rhythm and Boomy notes. The board is fixed (the deck picks it). A new reading eases in over
 * 0.6 s; between readings nothing is drawn. A statistic: shown with nothing playing too.
 *
 * Compare mode (SPEC-091), while the sensor carries `compare` (a "Mark before" was pressed): the same
 * slots. The number is the change in spread between the boards (after − before) with "more even" or
 * "less even" beside it (without a number the words large in its place); the line "<board>: after vs
 * before"; the model's slot lists the notes that clearly changed. The plot holds only the shown board's
 * after (bars) and before (a light tick per note): no model, no other boards. While after is listening, the before curve alone. */
const MINUS = "\u2212";
const signedDb = (v) => { const r = Math.round(v); return `${r < 0 ? MINUS : "+"}${Math.abs(r)} dB`; };
// the spread change to the tenth; from 10 dB whole decibels, so the number keeps within its slot
const signedDb1 = (v) => { const r = Math.round(v * 10) / 10; return `${r < 0 ? MINUS : "+"}${Math.abs(r) >= 10 ? Math.round(Math.abs(r)) : Math.abs(r).toFixed(1)} dB`; };
/** A short phrase on two lines, split at the space that keeps the longer line shortest ("more" / "even"). */
export function twoLines(text) {
  const words = String(text ?? "").split(" ").filter(Boolean);
  if (words.length < 2) return [words.join(" "), ""];
  let best = 1, worst = Infinity;
  for (let k = 1; k < words.length; k++) {
    const m = Math.max(words.slice(0, k).join(" ").length, words.slice(k).join(" ").length);
    if (m < worst) { worst = m; best = k; }
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

export class RoomCurveView extends View {
  constructor(deck) {
    super(deck, "room_curve");
    this.el.innerHTML = `<div class="head live"><div class="peak"><span class="v">—</span><span class="at"><small class="note"></small><small class="hz"></small></span></div>
      <div class="line"></div><div class="model"></div></div><canvas class="curve"></canvas>`;
    this.$ = (q) => this.el.querySelector(q);
    this.target = null;          // the newest reading: {mine, coh, before, beforeCoh, others: [{mac, db, coh}], model}
    this.shown = null;           // the curves as drawn, easing toward the target
    this.key = null;
    this.drawn = { full: 0, faint: 0, others: 0, model: false, before: 0, mac: null, fit: null, headline: null, range: null };
    mountTop(this);              // Amendment 3: the track on top, its progress at the foot, as Rhythm and Boomy notes
  }
  footer(player, now = Date.now()) { this.player = player ?? null; this.footerFrame(now); }
  footerFrame(now = Date.now()) { fillTop(this, now); }
  whyHolder() { return this.$(".head"); }
  _set(q, text) { const e = this.$(q); if (e.textContent !== text) e.textContent = text; }
  update(d) {
    this.el.setAttribute("aria-label", this.t("card.views.room_curve.name"));
    const compare = d?.roomCurve?.data?.compare ?? null;
    this.el.classList.toggle("comparing", !!compare);
    const field = getComputedStyle(this.el).getPropertyValue("--field");
    this.orange = rhythmColour(field);
    if (this.el.style.getPropertyValue("--rhythm") !== this.orange) this.el.style.setProperty("--rhythm", this.orange);
    const rc = d?.roomCurve ?? { data: { state: "none", boards: [] }, mac: null, names: new Map(), model: null };
    const data = rc.data ?? { state: "none", boards: [] };
    const board = data.boards.find((b) => b.mac === rc.mac) ?? null;
    const ready = data.state === "ready" && !!board;
    const names = this.t("card.views.boomy.notes");
    const name = board ? rc.names?.get?.(board.mac) ?? board.mac.slice(-5) : "";
    const cb = compare && board ? compare.boards.find((b) => b.mac === board.mac) ?? null : null;
    if (compare) this._compareSlots(compare, board, cb, name, names);
    else this._plainSlots(rc, data, board, ready, name, names);
    // Amendment 3: without a number the words take its slot, large, where the number stands
    this.el.classList.toggle("noval", !this.$(".peak .v").textContent);
    // Before a curve is ready, the plot holds only its axes: a curve from a few minutes of music is not
    // yet a measurement, and the empty state's line says how far it is. Comparing, the plot holds the
    // shown board's before and, once ready, its after: nothing else, so the two read against each other.
    const empty = { mine: null, coh: null, before: null, beforeCoh: null, others: [], model: null };
    const target = compare ? {
      ...empty, before: cb ? cb.before.db : null, beforeCoh: cb ? cb.before.coherence : null,
      ...(compare.state === "ready" && cb?.ready ? { mine: cb.after.db, coh: cb.after.coherence } : {}),
    } : ready ? {
      ...empty, mine: board.db, coh: board.coherence,
      others: data.boards.filter((b) => b !== board).map((b) => ({ mac: b.mac, db: b.db, coh: b.coherence })),
      model: Array.isArray(rc.model) ? rc.model.map((v) => (Number.isFinite(v) ? v : null)) : null,
    } : empty;
    // the key to the two curves; while after is listening only before is drawn, so only it is named
    this.legend = compare ? [compare.state === "ready" ? this.t("card.views.room_curve.compare.after") : "", this.t("card.views.room_curve.compare.before")] : null;
    const key = JSON.stringify([target, this.orange, this.s(1), this.legend]);
    if (key === this.key) return;
    this.key = key;
    this.target = target;
    // Off screen, the first reading or another board: drawn at once. On screen, frame() eases it in.
    if (!this.shown || !this.el.classList.contains("on") || this.drawn.mac !== rc.mac) this.frame(0);
    else { this.from = this.shown; this.progress = 0; }
    this.drawn.mac = rc.mac;
  }
  /** SPEC-091: the slots while comparing; the number and its words only once after is ready. */
  _compareSlots(compare, board, cb, name, names) {
    const ready = compare.state === "ready";
    const head = ready ? compareHeadline(compare) : null;
    this.drawn.headline = head?.cls ?? null;
    this.drawn.fit = null;
    const number = head && (head.cls === "more_even" || head.cls === "less_even");
    // no clear change and too few notes: no number (a "0.3 dB" would read as a result), the words alone
    this._set(".peak .v", number ? signedDb1(head.delta) : "");
    const [one, two] = head ? twoLines(this.t(`card.views.room_curve.compare.${head.cls}`)) : ["", ""];
    this._set(".peak .note", one);
    this._set(".peak .hz", two);
    this._set(".line", board ? this.t("card.views.room_curve.compare.vs", { board: name, minutes: Math.round(compare.afterMinutes) }) : "");
    const changed = ready && cb ? (cb.changed.length
      ? cb.changed.map((n) => `${noteLabel(n.note, names)} ${signedDb(n.db)}`).join(" · ")
      : this.t("card.views.room_curve.compare.none_changed")) : "";
    this._set(".model", changed);
  }
  _plainSlots(rc, data, board, ready, name, names) {
    this.drawn.headline = null;
    const peak = ready ? board.peak : null;
    // no dash without a reading: an empty slot, so nothing looks like a stray bar (the owner, 2026-12-14)
    this._set(".peak .v", peak ? signedDb(peak.db) : "");
    this._set(".peak .note", peak ? noteLabel(peak.note, names) : "");
    this._set(".peak .hz", peak && peak.hz ? `${Math.round(peak.hz)} Hz` : "");
    const ref = data.reference ? rc.names?.get?.(data.reference) ?? String(data.reference).slice(-5) : null;
    this._set(".line", board ? this.t(ref ? "card.views.room_curve.vs_board" : "card.views.room_curve.vs", { board: name, reference: ref, minutes: Math.round(board.minutes) }) : "");
    const fit = ready && rc.model ? modelFit(board.db, board.coherence, rc.model) : null;
    this.drawn.fit = fit?.cls ?? null;
    this._set(".model", fit ? this.t(`card.views.room_curve.model.${fit.cls}`) : "");
  }
  /** While a new reading eases in (0.6 s, smooth at both ends): the curves a step closer, drawn; then
   * nothing until the next reading. frame(0) draws the target at once. */
  frame(dt) {
    const t = this.target;
    if (!t) return;
    if (!dt || !this.shown) {
      this.from = null; this.progress = 1;
      this.shown = { mine: t.mine, before: t.before, model: t.model, others: t.others };
      this._draw(this.shown, t);
      return;
    }
    if (this.progress >= 1) return;
    this.progress = Math.min(1, this.progress + dt / EASE_S);
    const e = this.progress * this.progress * (3 - 2 * this.progress);
    const f = this.from;
    const mix = (a, b) => (b ? easeCurve(a ?? null, b, e) : null);
    this.shown = {
      mine: mix(f.mine, t.mine), before: mix(f.before, t.before), model: mix(f.model, t.model),
      others: t.others.map((o) => ({ ...o, db: mix(f.others.find((p) => p.mac === o.mac)?.db, o.db) })),
    };
    this._draw(this.shown, t);
  }
  /** Amendment 3: one bar per note from 0 dB (filled where trusted, an outline where faint, none under
   * γ² 0.3); comparing, before as a light tick per note over after's bars. Plain, the other boards
   * thin and grey and the model dashed, as lines. The range fits what is drawn (dbRange). */
  _draw(shown, t) {
    const s = this.s, CW = s(760), CH = s(624), cv = this.$(".curve");
    if (cv.width !== CW) cv.width = CW; if (cv.height !== CH) cv.height = CH;
    const x = cv.getContext?.("2d");
    const L = s(92), R = s(8), T = s(64), H = s(470), W = CW - L - R;
    // the range from the target, not the eased curves: it changes once per reading, not every frame
    const range = dbRange([{ db: t.mine, coherence: t.coh }, { db: t.before, coherence: t.beforeCoh },
      { db: t.model, coherence: null }, ...t.others.map((o) => ({ db: o.db, coherence: o.coh }))]);
    const ax = axis(W, H, range);
    const at = (p) => [L + p[0], T + p[1]];
    const mine = shown.mine ? noteBars(shown.mine, t.coh, ax) : [];
    const before = shown.before ? noteBars(shown.before, t.beforeCoh, ax) : [];
    const others = shown.others.map((o) => curveRuns(o.db, o.coh, ax));
    const model = shown.model ? curveRuns(shown.model, null, ax) : [];
    this.drawn.range = [range.lo, range.hi];
    this.drawn.before = before.length;
    this.drawn.full = mine.filter((b) => b.weight === "full").length;
    this.drawn.faint = mine.filter((b) => b.weight === "faint").length;
    this.drawn.others = others.filter((r) => r.length).length;
    this.drawn.model = model.length > 0;
    if (!x) return;
    x.clearRect(0, 0, CW, CH);
    const cs = getComputedStyle(this.el), col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    const orange = this.orange ?? "#f59a4a";
    const path = (run) => { x.beginPath(); run.points.forEach((p, k) => (k ? x.lineTo(...at(p)) : x.moveTo(...at(p)))); x.stroke(); };
    x.lineCap = "round"; x.lineJoin = "round"; x.setLineDash?.([]);
    // the grid: 0 and every 12 dB across, their labels left; C1, C2, C3 under the axis
    x.font = `${s(30)}px Manrope, system-ui, sans-serif`; x.textBaseline = "middle"; x.textAlign = "right";
    for (const g of ax.grid) {
      x.globalAlpha = g.db === 0 ? 0.5 : 0.2; x.strokeStyle = col("--ink3"); x.lineWidth = s(2);
      x.beginPath(); x.moveTo(L, T + g.y); x.lineTo(L + W, T + g.y); x.stroke();
      x.globalAlpha = 0.8; x.fillStyle = col("--ink3"); x.fillText(g.db > 0 ? `+${g.db}` : g.db < 0 ? `${MINUS}${-g.db}` : "0", L - s(16), T + g.y);
    }
    x.textAlign = "center"; x.textBaseline = "alphabetic";
    for (const m of ax.marks) {
      x.globalAlpha = 0.6; x.strokeStyle = col("--ink3"); x.lineWidth = s(3);
      x.beginPath(); x.moveTo(L + m.x, T + H + s(14)); x.lineTo(L + m.x, T + H + s(34)); x.stroke();
      x.globalAlpha = 0.8; x.fillStyle = col("--ink3"); x.fillText(m.name, L + m.x, T + H + s(72));
    }
    // the other boards, thin and grey, behind the bars
    x.strokeStyle = col("--ink3"); x.lineWidth = s(3);
    for (const runs of others) for (const r of runs) { x.globalAlpha = r.weight === "full" ? 0.55 : 0.25; path(r); }
    // the shown board: a bar per note, filled where trusted, an outline where faint
    const bw = (W / NOTES) * 0.56;
    x.fillStyle = orange; x.strokeStyle = orange; x.lineWidth = s(3); x.globalAlpha = 1;
    for (const b of mine) {
      const top = Math.min(b.y0, b.y), h = Math.max(s(4), Math.abs(b.y - b.y0));
      x.beginPath();
      if (b.weight === "full") { x.roundRect?.(L + b.x - bw / 2, T + top, bw, h, s(4)); x.fill(); }
      else { x.roundRect?.(L + b.x - bw / 2 + s(1.5), T + top, bw - s(3), h, s(4)); x.stroke(); }
    }
    // comparing: before, a light tick per note where it stood
    x.fillStyle = col("--ink");
    for (const b of before) { x.globalAlpha = b.weight === "full" ? 0.95 : 0.6; x.fillRect(L + b.x - bw / 2 - s(4), T + b.y - s(3), bw + s(8), s(6)); }
    // the model, dashed, over the bars
    if (model.length) {
      x.globalAlpha = 0.85; x.strokeStyle = col("--ink2"); x.lineWidth = s(3); x.setLineDash?.([s(12), s(10)]);
      for (const r of model) path(r);
      x.setLineDash?.([]);
    }
    // comparing: the key in the plot's top right, each word after its mark (a bar, a tick)
    if (this.legend) {
      x.globalAlpha = 1; x.textAlign = "right"; x.textBaseline = "alphabetic"; x.font = `${s(30)}px Manrope, system-ui, sans-serif`;
      let right = L + W;
      for (const [word, kind] of [[this.legend[1], "before"], [this.legend[0], "after"]]) {
        if (!word) continue;
        x.fillStyle = kind === "after" ? orange : col("--ink2"); x.fillText(word, right, s(30));
        const tw = x.measureText(word).width;
        if (kind === "after") { x.fillStyle = orange; x.fillRect(right - tw - s(34), s(4), s(14), s(30)); }
        else { x.fillStyle = col("--ink"); x.fillRect(right - tw - s(44), s(17), s(30), s(6)); }
        right -= tw + s(100);
      }
    }
    x.globalAlpha = 1;
  }
}

export class MoodView extends View {
  constructor(deck) {
    super(deck, "mood");
    const fig = (k) => `<div class="fig ${k}"><b>–</b><span></span></div>`;
    this.el.innerHTML = `<div class="feel live"><div class="family serif"></div><div class="genres"></div><div class="track"></div>
      <div class="figs">${fig("e")}${fig("bpm")}${fig("pos")}</div></div>
      <div class="aura"><div class="field"></div></div>
      <svg class="trace" viewBox="0 0 ${SLOT.width} ${SLOT.height}" preserveAspectRatio="none"><defs>
        <linearGradient id="mood-trace" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-opacity="0.25"></stop><stop offset="1" stop-opacity="1"></stop></linearGradient></defs>
        <line class="base" x1="0" y1="${SLOT.height}" x2="${SLOT.width}" y2="${SLOT.height}"></line>
        <path class="line" d="" stroke="url(#mood-trace)"></path></svg>`;
    this.$ = (q) => this.el.querySelector(q);
    // what frame() writes, found once
    this.els = { field: this.$(".field"), bpm: this.$(".fig.bpm b"), pos: this.$(".fig.pos b") };
    this.shown = { bpm: "–", pos: "–" };
    this.e = 0.5; this.position = null; this.traceKey = null;
    // what the last frame set and how often the trace was drawn, for the tests
    this.drawn = { scale: 1, traces: 0 };
    this.mountFooter();
  }
  /** The reason sits in the left column, under the figures; the trace and the aura dim. */
  whyHolder() { return this.$(".feel"); }
  get lagMs() { const v = Number(this.deck._cfg?.display_lag_ms); return Number.isFinite(v) ? v : 0; }
  get reducedMotion() { return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true; }
  set(q, text) { const el = this.$(q); if (el.textContent !== text) el.textContent = text; }
  update(d) {
    this.el.setAttribute("aria-label", this.t("card.views.mood.name"));
    const m = d?.mood ?? {}, genres = Array.isArray(m.genres) ? m.genres.slice(0, 3) : [];
    const c = moodColour({ genres, energy: m.energy, brightness: m.brightness });
    const family = c.family ? this.t(`card.views.mood.family.${c.family}`) : this.t("card.views.mood.unknown_genre");
    this.set(".family", family);
    this.$(".family").classList.toggle("quiet", !c.family);
    // a genre that only repeats the family's name (in English or translated) is left out
    const same = new Set(c.family ? [family, tr({ language: "en" }, `card.views.mood.family.${c.family}`)].map((s) => s.toLowerCase()) : []);
    this.set(".genres", genres.map(String).filter((g) => !same.has(g.toLowerCase())).join(" · "));
    const tk = m.track ?? {};
    this.set(".track", [tk.title, tk.artist].filter(Boolean).join(" · "));
    const known = typeof m.energy === "number" && Number.isFinite(m.energy);
    this.e = known ? Math.min(1, Math.max(0, m.energy)) : 0.5;
    this.set(".fig.e b", known ? `${Math.round(this.e * 100)} %` : "–");
    this.set(".fig.e span", this.t("card.views.mood.energy"));
    this.set(".fig.bpm span", this.t("card.views.mood.bpm"));
    this.position = m.position ?? null;
    const dur = Number(this.position?.duration);
    this.set(".fig.pos span", dur > 0 ? this.t("card.views.mood.of", { total: clock(dur) }) : this.t("card.views.mood.position"));
    const blur = `${Math.round(c.blurPx * this.g.height / 720 * 10) / 10}px`;
    if (this.el.style.getPropertyValue("--mood") !== c.css) this.el.style.setProperty("--mood", c.css);
    if (this.el.style.getPropertyValue("--blur") !== blur) this.el.style.setProperty("--blur", blur);
    this.trace(m.trace ?? {}, known ? this.e : null);
  }
  /** The line and the aura's place, drawn again only when a point comes or the track's duration changes
   * (points are in track seconds, so the player's position jitter cannot move them; the colour is the
   * CSS --mood, so it drifts without a redraw). The aura's centre is the line's end exactly; the
   * view's edge clips it. */
  trace(tc, energy) {
    const points = Array.isArray(tc.points) ? tc.points : [];
    const key = [points, tc.durationS ?? null, points.length ? null : energy];
    if (this.traceKey && key.every((v, i) => v === this.traceKey[i])) return;
    this.traceKey = key;
    const xy = traceLayout(points, tc);
    this.$(".trace .line").setAttribute("d", tracePath(xy));
    const grad = this.$(".trace linearGradient");
    if (xy.length) { grad.setAttribute("x1", String(xy[0].x)); grad.setAttribute("x2", String(Math.max(xy[xy.length - 1].x, xy[0].x + 1))); }
    const c = auraCentre(xy, energy), aura = this.$(".aura"), half = AURA_HALF;
    // with the track footer the trace's slot is y 64-504 (SPEC-092 §6): the aura rides the line there
    const y = this.tfoot ? TF_TRACE.top + ((c.y - SLOT.top) * TF_TRACE.height) / SLOT.height : c.y;
    aura.style.left = `${this.s(c.x - half)}px`; aura.style.top = `${this.s(y - half)}px`;
    this.drawn.traces += 1;
  }
  /** The aura's scale at performance time `now`. */
  scaleAt(r, now) {
    if (this.reducedMotion) return 1;
    const t = now + this.lagMs;
    if (trusted(r) && timed(r)) {
      // the last beat that may pulse (every second one above 180 BPM) and how long ago it was
      const b = beatAt(r, t), n = Math.floor(b), every = flashEvery(r.periodMs);
      const k = n - (((n % every) + every) % every), since = (b - k) * r.periodMs;
      if (since >= SETTLE_MS) return 1;
      const amp = (PULSE_BASE + PULSE_ENERGY * this.e) * (r.state === "held" ? 0.5 : 1);
      return 1 + amp * (1 - since / SETTLE_MS) ** 2;
    }
    return 1 + BREATH * Math.sin(2 * Math.PI * t / BREATH_MS);
  }
  frame(dt, now = performance.now()) {
    let r = null;
    try { r = this.deck._feed?.rhythm?.() ?? null; } catch { r = null; }
    const scale = this.scaleAt(r, now);
    this.drawn.scale = scale;
    const tf = scale === 1 ? "" : `scale(${scale.toFixed(4)})`, { field } = this.els;
    if (field.style.transform !== tf) field.style.transform = tf;
    // the measured tempo while the beat is trusted; the position runs on while playing. The DOM is
    // written only when the text changes (the position once a second).
    const bpm = Number(r?.bpm), bpmText = trusted(r) && bpm > 0 ? String(Math.round(bpm)) : "–";
    if (this.shown.bpm !== bpmText) { this.shown.bpm = bpmText; this.els.bpm.textContent = bpmText; }
    const p = this.position, pos = Number(p?.pos), dur = Number(p?.duration);
    const at = pos + (p?.playing && Number.isFinite(p?.at) ? Math.max(0, Date.now() - p.at) / 1000 : 0);
    const posText = Number.isFinite(pos) ? clock(dur > 0 ? Math.min(at, dur) : at) : "–";
    if (this.shown.pos !== posText) { this.shown.pos = posText; this.els.pos.textContent = posText; }
  }
}

/** A band's colour (SPEC-086 §5): the track's genres and its mean energy in % by lib/mood.js; no
 * brightness is stored, so it counts as 0.5, and a track without a reading as e = 0.5. */
const bandMood = (b) => moodColour({ genres: b.genres, energy: typeof b.energy === "number" ? b.energy / 100 : null, brightness: null });
export const bandColour = (b) => bandMood(b).css;

/** The evening's bands (lib/evening.js eveningBands) into `el`, `width` px across: the Evening view and
 * the evening strip both draw with this, so their colours and widths cannot differ. The DOM is written
 * only when the bands or the width change (true then). */
export function drawBands(el, bands, width, { fingerprints = false } = {}) {
  const list = Array.isArray(bands) ? bands : [];
  const key = JSON.stringify([width, list, fingerprints]);
  if (el._bandsKey === key) return false;
  el._bandsKey = key;
  const w = bandWidths(list.map((b) => b.minutes), width);
  const fp = list.map((b) => (fingerprints ? fingerprintColours(b) : null));
  el.innerHTML = list.map((b, i) => {
    const cls = [b.current ? "cur" : "", fp[i] ? "fp" : ""].filter(Boolean).join(" ");
    return `<b${cls ? ` class="${cls}"` : ""} style="width:${w[i]}px;--c:${bandColour(b)}">${fp[i] ? `<canvas width="${FP_COLS}" height="${FP_ROWS}"></canvas>` : ""}</b>`;
  }).join("");
  // SPEC-092 §7: each fingerprint painted cell by cell into its band's small canvas (scaled up by CSS)
  if (fingerprints) [...el.children].forEach((b, i) => {
    const c = fp[i]; if (!c) return;
    const x = b.firstElementChild?.getContext?.("2d"); if (!x) return;
    x.clearRect(0, 0, FP_COLS, FP_ROWS);
    for (let col = 0; col < FP_COLS; col++) for (let row = 0; row < FP_ROWS; row++) {
      const v = c[col * FP_ROWS + row]; if (!v) continue;
      x.fillStyle = v; x.fillRect(col, FP_ROWS - 1 - row, 1, 1);
    }
  });
  return true;
}

/** SPEC-092 §7: a band's fingerprint as 128 CSS colours (index col * 8 + row, row 0 the lowest band;
 * null where it holds nothing): in the track's key colours by group when the key is clear, else in its
 * mood colour, fainter where quieter. Null without a fingerprint. */
export function fingerprintColours(band) {
  const levels = fingerprintLevels(band?.fingerprint);
  if (!levels) return null;
  // a key from the strip's local keys carries `columns`, one from the chroma summed `confidence` (package.yaml.j2)
  const key = band.key && clearKey(band.key) && ((Number(band.key.confidence) || 0) > 0 || (Number(band.key.columns) || 0) > 0) ? band.key : null;
  const m = bandMood(band), [mr, mg, mb] = oklchRgb(m.l, m.c, m.hue);
  return levels.map((v, k) => {
    if (v < 0) return null;
    const row = k % FP_ROWS;
    if (key) { const [r, g, b] = rampAt(ramp(key, FP_GROUPS[row]), v); return `rgb(${r},${g},${b})`; }
    return `rgba(${mr},${mg},${mb},${(0.25 + 0.75 * v).toFixed(2)})`;
  });
}

/** Evening (SPEC-086 §5): on the left the evening's listening time in large type (1 h 58 min; under an
 * hour the minutes alone) and the track count under it; on the right the tracks as vertical bands across
 * the 560 px slot, oldest left, as wide as they played, the playing one last and outlined in the ink.
 * update() takes d.evening = eveningBands(...) ({count, minutes, bands}). */
export class EveningView extends View {
  constructor(deck) {
    super(deck, "evening");
    this.el.innerHTML = `<div class="tally live"><div class="time">–</div><div class="count"></div></div><div class="bands"></div><canvas class="mosaic"></canvas>`;
    this.$ = (q) => this.el.querySelector(q);
    this.drawn = { mode: "bands", tiles: [], step: null };
  }
  whyHolder() { return this.$(".tally"); }
  /** SPEC-092 Amendment "the Evening as a mosaic" (option B): with fingerprints, each track a tile as wide as
   * it played (lib/evening.js mosaicLayout) in the picture slot, painted with its fingerprint in its key's
   * colours (the groups 2 px apart, bass at the foot); a track without one in its mood colour, faint; the
   * playing one outlined in the ink. Drawn again only when the bands or the size change. */
  drawMosaic(bands) {
    const cv = this.$(".mosaic"), s = this.s, W = s(904), H = s(600);
    const key = JSON.stringify([W, H, bands]);
    if (this.mosaicKey === key) return;
    this.mosaicKey = key;
    if (cv.width !== W) cv.width = W; if (cv.height !== H) cv.height = H;
    const lay = mosaicLayout(bands.map((b) => b.minutes), { width: 904, height: 600, gap: 8 });
    this.drawn = { mode: "mosaic", step: lay.step, from: lay.from, tiles: lay.tiles };
    const x = cv.getContext?.("2d"); if (!x) return;
    x.clearRect(0, 0, W, H);
    const cs = getComputedStyle(this.el), ink = cs.getPropertyValue("--ink").trim() || "#f2efe9";
    const gapOf = (row) => (FP_GROUPS[row] === "treble" ? 2 : FP_GROUPS[row] === "middle" ? 1 : 0) * s(2);
    for (const t of lay.tiles) {
      const b = bands[t.i], X = s(t.x), Y = s(t.y), w = s(t.w), h = s(t.h), c = fingerprintColours(b);
      x.globalAlpha = 1;
      if (!c) { x.globalAlpha = 0.35; x.fillStyle = bandColour(b); x.fillRect(X, Y, w, h); x.globalAlpha = 1; }
      else {
        const inner = h - 2 * s(2);
        for (let col = 0; col < FP_COLS; col++) for (let row = 0; row < FP_ROWS; row++) {
          const v = c[col * FP_ROWS + row]; if (!v) continue;
          const x0 = X + Math.round((col * w) / FP_COLS), x1 = X + Math.round(((col + 1) * w) / FP_COLS);
          const y1 = Y + h - Math.round((row * inner) / FP_ROWS) - gapOf(row), y0 = Y + h - Math.round(((row + 1) * inner) / FP_ROWS) - gapOf(row);
          x.fillStyle = v; x.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
      }
      if (b.current) { const lw = s(3); x.strokeStyle = ink; x.lineWidth = lw; x.strokeRect(X + lw / 2, Y + lw / 2, w - lw, h - lw); }
    }
  }
  update(d) {
    this.el.setAttribute("aria-label", this.t("card.views.evening.name"));
    const e = d?.evening ?? { count: 0, minutes: 0, bands: [] };
    const { h, m } = hoursMinutes((Number(e.minutes) || 0) / 60);
    const time = !e.count ? "–" : h ? `${h}<small> h</small> ${m}<small> min</small>` : `${m}<small> min</small>`;
    const el = this.$(".time");
    if (el.innerHTML !== time) el.innerHTML = time;
    // the count in the language's plural forms (Polish has one, few and many)
    const form = new Intl.PluralRules(language(this.deck._hass)).select(e.count);
    const count = e.count ? this.t(`card.views.evening.tracks.${form}`, { count: fmt(e.count) }) : "";
    if (this.$(".count").textContent !== count) this.$(".count").textContent = count;
    // the mosaic once the evening has a fingerprint (a home with live-sound's landscape); the bands before
    const mosaic = (e.bands ?? []).some((b) => b.fingerprint);
    this.el.classList.toggle("mosaic", mosaic);
    if (mosaic) this.drawMosaic(e.bands);
    else { this.drawn = { mode: "bands", tiles: [], step: null }; this.mosaicKey = null; drawBands(this.$(".bands"), e.bands, this.s(560), { fingerprints: true }); }
  }
}

/** Track landscape (SPEC-092 §5): the playing track as a picture of how it sounded in the room. Right,
 * the track's columns from live-sound's landscape (x the track's time, y the bands with bass at the
 * foot, the light each cell's level against the track's loudest), coloured by the local key in three
 * colours per key (bass, middle, treble), the key strip and the chord strip above, the loudness ribbon
 * under it with a tick at each volume step, the minutes faint. Left, in fixed slots: the range (the big
 * number), the balance bar and its words, and "key · chord · tempo". The track footer at the bottom,
 * its bar in the key's colour. update() takes d.landscape = {L (lib/landscape.js parseLandscape),
 * state (landscapeState), player, followed}; the picture is drawn again when the data or the second
 * changes. */
// the picture's canvas in 720 px units (its CSS slot x 936-1840, y 20-620; the footer line below 642)
const LS = { W: 904, H: 600, X0: 64, PW: 824, LABEL_Y: 40, KEY_Y: 50, KEY_H: 6, CHORD_Y: 62, CHORD_H: 4, PIC_Y: 74, PIC_H: 420,
  RIB_Y: 506, RIB_H: 40, MIN_Y: 582, GROUP_GAP: 2 };
const BAND_MARKS = [63, 1000, 8000];
const kLabel = (hz) => (hz >= 1000 ? `${Math.round(hz / 1000)}k` : String(Math.round(hz)));

export class TrackLandscapeView extends View {
  constructor(deck) {
    super(deck, "track_landscape");
    this.el.innerHTML = `<div class="facts"><div class="rng"><span class="v">–</span><small>dB</small><span class="lab"></span></div>
      <div class="bal none"><b style="flex: 1"></b><b style="flex: 1"></b><b style="flex: 1"></b></div><div class="baltext"></div>
      <div class="key"></div></div><canvas class="pic"></canvas>`;
    this.$ = (q) => this.el.querySelector(q);
    this.data = null; this.drawnKey = null;
    this.drawn = { columns: 0, gaps: 0, runs: [], chords: 0, ticks: 0, present: null, minutes: 0, keyColour: null };
    // SPEC-092 §6 (amended): the title and artist alone; the present line is the progress, the times at
    // the picture's ends
    this.mountFooter(true, { bar: false });
  }
  whyHolder() { return this.$(".facts"); }
  _set(q, text) { const e = this.$(q); if (e.textContent !== text) e.textContent = text; }
  /** "D minor", "d-moll": a key's name in the screen's language. */
  keyName(key) {
    const names = this.t(`card.views.track_landscape.tonic.${key.mode}`).split(" ");
    return this.t(`card.views.track_landscape.${key.mode}`, { tonic: names[key.tonic] ?? "?" });
  }
  /** "Gm" / "g", "G": a chord's name. */
  chordName(chord) {
    const root = this.t("card.views.track_landscape.roots").split(" ")[chord.root] ?? "?";
    return this.t(`card.views.track_landscape.chord.${chord.quality}`, { root, low: root.toLowerCase() });
  }
  update(d) {
    this.el.setAttribute("aria-label", this.t("card.views.track_landscape.name"));
    const ls = d?.landscape ?? null;
    this.data = ls;
    const L = ls?.L ?? null, cols = ls?.state?.cols ?? [];
    const facts = L && cols.length ? nowFacts(L, cols) : { key: null, chord: null, bpm: null, harmony: L?.harmony ?? "ok" };
    this.facts = facts;
    // the range: the big number, its word (or that the volume is not followed)
    const followed = ls?.followed !== false;
    const r = L ? trackRange(L, cols, { followed }) : { db: null };
    this._set(".rng .v", r.db === null ? "–" : String(r.db));
    this._set(".rng .lab", this.t(followed ? "card.views.track_landscape.range" : "card.views.track_landscape.volume_not_followed"));
    // the balance: the key's three colours, as the picture's rows
    const bal = L ? balance(L, cols) : null;
    const barEl = this.$(".bal");
    barEl.classList.toggle("none", !bal);
    [...barEl.children].forEach((b, k) => {
      const g = GROUPS[k], grow = bal ? String(Math.max(1, bal[g])) : "1", c = cellColour(facts.key, g, 0.8);
      if (b.style.flexGrow !== grow) b.style.flexGrow = grow;
      if (b.style.getPropertyValue("--c") !== c) b.style.setProperty("--c", c);
    });
    this._set(".baltext", bal ? this.t("card.views.track_landscape.balance", bal) : "");
    // key, chord and tempo
    // what is not known is left out, not shown as "—" (which read as broken)
    const bpm = facts.bpm === null ? null : `${facts.bpm} BPM`;
    let line, long = false;
    if (facts.harmony === "no_chroma") { line = [this.t("card.views.track_landscape.no_chroma"), bpm].filter(Boolean).join(" · "); long = true; }
    else {
      // the track's key, and the strip's right end when it differs: the two keys on screen are named
      // SPEC-095: once the player's key is in the ring, every key named says whose it is
      const named = (k, source) => (L?.keyRef?.some(Boolean) && source
        ? `${this.keyName(k)} · ${this.t(`card.views.key_source.${source}`)}` : this.keyName(k));
      const key = !facts.key ? this.t("card.views.track_landscape.key_unclear")
        : facts.now ? this.t("card.views.track_landscape.key_now", { key: named(facts.key, facts.source), now: named(facts.now, facts.nowSource) })
        : named(facts.key, facts.source);
      // two fixed lines: the key, then the chord and the tempo (a long key no longer breaks inside them)
      const beat = [facts.chord ? this.chordName(facts.chord) : null, bpm].filter(Boolean).join(" · ");
      line = beat ? `${key}\n${beat}` : key;
    }
    this._set(".key", cols.length ? line : "");
    this.$(".key").classList.toggle("long", long);
    // the key's colour (key_colour), for the footer's bar and later views
    const kc = keyColour(facts.key);
    this.drawn.keyColour = kc;
    if (this.el.style.getPropertyValue("--tf-bar") !== kc) this.el.style.setProperty("--tf-bar", kc);
    this.drawnKey = null;
    this.frame();
  }
  frame() {
    const ls = this.data, now = Date.now();
    const key = `${ls?.L?.until ?? 0}|${ls?.L?.n ?? 0}|${ls?.state?.startMs ?? 0}|${Math.floor(now / 1000)}|${this.s(1)}|${!!ls?.L}`;
    if (key === this.drawnKey) return;
    this.drawnKey = key;
    this._draw(ls, now);
  }
  _draw(ls, now) {
    const s = this.s, cv = this.$(".pic"), W = s(LS.W), H = s(LS.H);
    if (cv.width !== W) cv.width = W; if (cv.height !== H) cv.height = H;
    const x = cv.getContext?.("2d");
    const L = ls?.L ?? null, cols = ls?.state?.cols ?? [], startMs = ls?.state?.startMs ?? null;
    const dur = Number(ls?.player?.attributes?.media_duration);
    const ax = timeAxis({ startMs, durationS: dur, nowMs: now, x0: LS.X0, width: LS.PW });
    const drawn = { columns: 0, gaps: 0, runs: [], chords: 0, ticks: 0, present: null, minutes: ax.minutes.length, keyColour: this.drawn.keyColour,
      times: ["", ""], trackKey: null };
    const tk = L ? trackKey(L, cols) : null;
    drawn.trackKey = tk;
    // the rows: bass at the foot, a 2 px gap between the groups
    const groups = L?.groups ?? [];
    const changes = groups.reduce((n, g, b) => n + (b > 0 && g !== groups[b - 1] ? 1 : 0), 0);
    const rowH = groups.length ? (LS.PIC_H - changes * LS.GROUP_GAP) / groups.length : 0;
    const rowY = [];
    { let y = LS.PIC_Y + LS.PIC_H; groups.forEach((g, b) => { if (b > 0 && g !== groups[b - 1]) y -= LS.GROUP_GAP; y -= rowH; rowY.push(y); }); }
    const top = L ? trackTop(L, cols) : null;
    const span = (i) => {
      const end = L.ends[i], from = Math.max(end - L.columnS * 1000, startMs ?? -Infinity);
      const a = Math.max(LS.X0, ax.x(from)), b = Math.min(LS.X0 + LS.PW, ax.x(end));
      return b > a ? [a, b] : null;
    };
    if (L) {
      for (const i of cols) { if (isMusic(L, i)) drawn.columns++; else drawn.gaps++; }
      // the strip follows the colours: a column without a local key takes the track's when it is clear
      const shown = { ...L, key: L.key.map((_, i) => columnKey(L, i, tk)), keySource: L.key.map((_, i) => columnSource(L, i, tk)) };
      drawn.runs = keyRuns(shown, cols).map((r) => ({ from: r.from, to: r.to, key: r.key, source: r.source,
        name: r.key ? this.keyName(r.key) : null }));
      drawn.chords = cols.filter((i) => L.chord[i]).length;
      drawn.ticks = L.volumeSteps.filter((v) => startMs !== null && v.at > startMs && v.at <= now).length;
      if (cols.length) drawn.present = ax.x(Math.min(now, L.ends[cols[cols.length - 1]]));
    }
    const m = footerModel(ls?.player ?? null, now);
    drawn.times = [m.elapsed, m.total];
    this.drawn = drawn;
    if (!x) return;
    const cs = getComputedStyle(this.el), col = (v) => cs.getPropertyValue(v).trim() || "#ccc";
    const k = s(1000) / 1000;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); x.setTransform(k, 0, 0, k, 0, 0);
    const font = (px) => `${px}px Manrope, system-ui, sans-serif`;
    // the picture's frame: a faint field, the minutes as faint lines with their times under the ribbon
    x.globalAlpha = 0.06; x.fillStyle = col("--ink3"); x.fillRect(LS.X0, LS.PIC_Y, LS.PW, LS.PIC_H); x.globalAlpha = 1;
    // the times at the picture's ends (§6 amended): the position now on the left, the duration on the
    // right; the minutes' labels keep clear of them
    x.font = font(28); x.textBaseline = "alphabetic"; x.fillStyle = col("--ink2");
    // the whole track: 0:00 at the left end, the position under the present line, the duration at the
    // right end (a stream: the position at the right end, nothing at the left)
    const nowX = ax.whole ? Math.max(LS.X0, Math.min(LS.X0 + LS.PW, ax.x(now))) : LS.X0 + LS.PW;
    const keep = [];
    if (ax.whole) {
      x.textAlign = "left"; x.fillText("0:00", LS.X0, LS.MIN_Y); keep.push(LS.X0 + 30);
      x.textAlign = "right"; x.fillText(m.total, LS.X0 + LS.PW, LS.MIN_Y); keep.push(LS.X0 + LS.PW - 30);
      if (nowX - LS.X0 > 110 && LS.X0 + LS.PW - nowX > 110) {
        x.fillStyle = col("--ink"); x.textAlign = "center"; x.fillText(m.elapsed, nowX, LS.MIN_Y); keep.push(nowX);
        x.fillStyle = col("--ink2");
      }
    } else { x.textAlign = "right"; x.fillText(m.elapsed, LS.X0 + LS.PW, LS.MIN_Y); keep.push(LS.X0 + LS.PW - 30); }
    x.font = font(24); x.textAlign = "center";
    for (const t of ax.minutes) {
      const px = ax.x(t);
      if (px <= LS.X0 || px >= LS.X0 + LS.PW) continue;
      x.globalAlpha = 0.18; x.fillStyle = col("--ink3"); x.fillRect(px - 0.5, LS.PIC_Y, 1, LS.RIB_Y + LS.RIB_H - LS.PIC_Y);
      if (keep.some((k) => Math.abs(px - k) < 90)) continue;
      x.globalAlpha = 0.8; x.fillText(clock(Math.round((t - startMs) / 1000)), px, LS.MIN_Y);
    }
    x.globalAlpha = 1;
    if (!L) return;
    // the bands' marks, small, left of the picture
    x.font = font(24); x.textAlign = "right"; x.textBaseline = "middle"; x.fillStyle = col("--ink3"); x.globalAlpha = 0.8;
    const marked = new Set();
    for (const hz of BAND_MARKS) {
      let best = -1; L.bandsHz.forEach((f, b) => { if (best < 0 || Math.abs(Math.log(f / hz)) < Math.abs(Math.log(L.bandsHz[best] / hz))) best = b; });
      if (best < 0 || marked.has(best)) continue; marked.add(best);
      x.fillText(kLabel(L.bandsHz[best]), LS.X0 - 12, rowY[best] + rowH / 2);
    }
    x.globalAlpha = 1;
    // the cells: one colour family per column (its local key), the light by level; a pause is a gap
    const gap = (b) => (b - 1 > 0.6 ? 0.6 : 0);
    for (const i of cols) {
      if (!isMusic(L, i)) continue;
      const sp = span(i); if (!sp) continue;
      const w = sp[1] - sp[0] - gap(sp[1] - sp[0]);
      const ck = columnKey(L, i, tk);
      const fam = { bass: ramp(ck, "bass"), middle: ramp(ck, "middle"), treble: ramp(ck, "treble") };
      for (let b = 0; b < L.bandsHz.length; b++) {
        const u = cellAt(L, i, b); if (!u) continue;
        const [r, g, bl] = rampAt(fam[L.groups[b]], levelOf(u, top));
        x.fillStyle = `rgb(${r},${g},${bl})`;
        x.fillRect(sp[0], rowY[b], w, rowH - (rowH > 6 ? 0.6 : 0));
      }
    }
    // the key strip (the middle colour) with the key's name where it changes; the chord strip under it
    let lastLabel = -Infinity;
    x.font = font(26); x.textAlign = "left"; x.textBaseline = "alphabetic";
    for (const run of drawn.runs) {
      const a = span(run.from), b = span(run.to); if (!a || !b) continue;
      // SPEC-095: with the player's key in the ring, the room's runs are drawn lighter
      x.fillStyle = keyColour(run.key); x.globalAlpha = (run.key ? 1 : 0.5) * (run.source === "room" && L?.keyRef?.some(Boolean) ? 0.55 : 1);
      x.fillRect(a[0], LS.KEY_Y, b[1] - a[0], LS.KEY_H);
      if (run.name && a[0] - lastLabel > 150) { x.globalAlpha = 1; x.fillStyle = col("--ink2"); x.fillText(run.name, a[0], LS.LABEL_Y); lastLabel = a[0]; }
    }
    x.globalAlpha = 1;
    for (const i of cols) {
      const c = L.chord[i]; if (!c) continue;
      const sp = span(i); if (!sp) continue;
      x.fillStyle = chordColour(c); x.fillRect(sp[0], LS.CHORD_Y, sp[1] - sp[0] - gap(sp[1] - sp[0]), LS.CHORD_H);
    }
    // the loudness ribbon: the room's real loudness, a tick where the volume was turned
    const loud = cols.filter((i) => isMusic(L, i) && L.loudness[i] !== null).map((i) => realLoudness(L, i));
    if (loud.length) {
      const lo = Math.min(...loud) - 2, hi = Math.max(...loud) + 2;
      const y = (v) => LS.RIB_Y + LS.RIB_H * (1 - (v - lo) / Math.max(1, hi - lo));
      x.strokeStyle = col("--ink2"); x.globalAlpha = 0.7; x.lineWidth = 2; x.lineJoin = "round";
      let open = false; x.beginPath();
      for (const i of cols) {
        const sp = span(i);
        if (!sp || !isMusic(L, i) || L.loudness[i] === null) { open = false; continue; }
        const px = (sp[0] + sp[1]) / 2, py = y(realLoudness(L, i));
        if (open) x.lineTo(px, py); else x.moveTo(px, py);
        open = true;
      }
      x.stroke();
      x.globalAlpha = 1; x.strokeStyle = col("--ink"); x.lineWidth = 2;
      for (const v of L.volumeSteps) {
        if (startMs === null || v.at <= startMs || v.at > now) continue;
        const px = ax.x(v.at); if (px < LS.X0 || px > LS.X0 + LS.PW) continue;
        x.beginPath(); x.moveTo(px, LS.RIB_Y - 4); x.lineTo(px, LS.RIB_Y + LS.RIB_H + 4); x.stroke();
      }
    }
    // the present: a thin light line from the key strip to the ribbon's foot
    if (drawn.present !== null) {
      x.globalAlpha = 0.9; x.fillStyle = col("--ink");
      x.fillRect(Math.min(drawn.present, LS.X0 + LS.PW) - 1, LS.KEY_Y, 2, LS.RIB_Y + LS.RIB_H - LS.KEY_Y);
      x.globalAlpha = 1;
    }
  }
}
