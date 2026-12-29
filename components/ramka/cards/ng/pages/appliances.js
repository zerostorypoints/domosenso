// Appliances (`appliances`, SPEC-101): the washers, dryers, dishwashers, speakers and air conditioners of the component appliances, one view
// per space of the home. A space is an Area of Home Assistant and the page's `sub`; the rail has an entry
// for all (shell/rail.js); with more than one the page has a row of rooms on top (widgets/appliance-rooms.js).
//
// A machine is a card: its picture as it works (widgets/appliance.js) and beside it, large, what matters now: the time
// left, what it does, or that it can be emptied. One machine has the room to itself; two stand side by side; three too,
// with the words under the picture. Upright they stand one above the other. The order is the home's; what works is
// brighter, what rests steps back. One or two have room for more (`data-roomy`): what it draws and has used, or the settings, each
// large and with its name, and of one machine with a meter the power since the start (widgets/appliance-run.js). More machines still are one screen (widgets/appliance-layout.js): what is on stays
// large as long as there is room, else it is a tile; what rests is a tile, a name or part of a number. A swipe leads to the next space.
// The words are widgets/appliance-data.js's; a tap opens the machine's sheet (widgets/appliance-sheet.js).
import { HOME, mountHome } from "./appliances-home.js";
import { registerPage } from "../shell/pages.js";
import { CHEVRON, esc } from "../widgets/base.js";
import { applianceIds, besideName, clock, displayWord, facts, lines, machines as machinesOf, meterIds, progress, sentence, partName, settingIds, spaces, span, untold } from "../widgets/appliance-data.js";
import { costIds } from "../widgets/cost.js";
import { sunIds } from "../widgets/sun-sign.js";
import { figureOf, isKnown, ownPower, placeIds } from "../widgets/room-power.js";
import { TOKENS } from "../design/tokens.js";
import { mountMachine } from "../widgets/appliance.js";
import { wideOf } from "../widgets/appliance-fit.js";
import { columnsFor, layoutOf } from "../widgets/appliance-layout.js";
import { openResting } from "../widgets/appliance-list-sheet.js";
import { courseOf, readCourse, readRun, runOf } from "../widgets/appliance-run.js";
import { CURVE_CSS, CURVE_HTML, clockHtml, html, writeCurve } from "../widgets/appliance-curve.js";
import { METERED_CSS, meteredTile } from "../widgets/appliance-metered.js";
import { ROOMS_CSS, mountRooms } from "../widgets/appliance-rooms.js";
import { openMachine } from "../widgets/appliance-sheet.js";
import { kindOf } from "../widgets/appliance-kinds.js";
import { slotOf } from "../widgets/appliance-still.js";
import { NAME_CSS, TILE_CSS, arrange, fitter, nameOf, restingCount, sizesOf, text, tile, watts, weightOf, widthOf } from "../widgets/appliance-tile.js";

const TICK_MS = 15000;
// The page's lists of widgets/appliance-layout.js and the form of a machine in each.
const FORMS = { large: "large", tiles: "tile", names: "name" };
// After a lift the click still comes: only then may a machine change its place.
const SETTLE_MS = 300;
// Upright: how high a large card is at least, and what header, strip and gaps take; a strip's tile.
const LARGE_H = 200, HEAD_H = 100, STRIP_H = 92, STRIP_W = 200, GAP = 14;
// The names at rest take three rows at most, by the width their words will have.
// What else is in the line of a large card's name: its state, and the padding.
const NAME_BESIDE = 250;
const NAME_ROWS = 3, NAME_EM = parseFloat(TOKENS.scale["--t-lead"]) * 1.08, NAME_PAD = 32, NAME_GAP = 8;

const CSS = `
.apl { height: 100%; display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.apl .row { flex: 1; min-height: 0; display: grid; gap: var(--gap); grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
.apl[data-orient="portrait"] .row { grid-auto-flow: row; grid-auto-columns: auto; grid-template-columns: minmax(0, 1fr); grid-auto-rows: minmax(288px, 1fr); overflow-y: auto; scrollbar-width: none; }
.apl .none { padding: 18px 20px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); font-size: var(--t-body); color: var(--muted); }
/* More than three machines: tiles fill the room, or stand in a low strip under the large ones; names are one quiet row. */
.apl[data-many] { gap: var(--gap); overflow-y: auto; scrollbar-width: none; }
.apl .tiles { flex: 1 0 auto; display: grid; gap: var(--gap); grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); grid-auto-rows: minmax(74px, 1fr); }
.apl[data-strip] .tiles { flex: none; grid-auto-rows: 92px; }
.apl[data-strip] .apt .pic { opacity: 1; }
.apl[data-strip][data-orient="portrait"] .row { grid-auto-rows: minmax(0, 1fr); }
.apl[data-strip][data-orient="portrait"] .apc :is(.bar, .sm) { margin-top: 8px; }
/* On a phone the page is scrolled: a large machine keeps the height its picture and words need. */
.stage[data-form="phone"] .apl[data-strip][data-orient="portrait"] .row { flex: none; grid-auto-rows: 300px; overflow: visible; }
.stage[data-form="phone"] .apl[data-strip][data-curves][data-orient="portrait"] .row { grid-auto-rows: 372px; }
.apl[data-strip]:not([data-words="under"]) .apc .sm { display: flex; flex-wrap: wrap; column-gap: 14px; }
.apl[data-strip][data-count="1"] .apc .big { --most: min(var(--v-hero), 14vh); }
/* A long name among more than three: two lines, in every card, so that the machines stand level. */
.apl[data-long] .apc { --top: 48px; }
.apl[data-long] .apc .nm { font-size: var(--t-title); line-height: 1.25; white-space: normal; text-wrap: balance; overflow: visible; }
.apl .names { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 4px; }
.apl .names .lb { margin-right: 8px; font-size: var(--t-lead); color: var(--faint); }
.apl :is(.apt, .apn) { cursor: pointer; -webkit-tap-highlight-color: transparent; }
.apl :is(.apt, .apn):focus-visible { outline: 2px solid var(--tungsten); outline-offset: -2px; }
.apl .apn svg { width: 18px; height: 18px; }
/* The picture has a clear margin of its own (a tenth on each side), which needs no room: --room lets it hang over, so
   that the machine itself fills the cell. The cell begins a little before the card's padding: an open door may too. */
.apc { position: relative; overflow: hidden; min-width: 0; min-height: 0; margin: 0; padding: 22px 26px 18px; border: 0; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card);
  color: var(--text); font: inherit; text-align: left; cursor: pointer; display: grid; -webkit-tap-highlight-color: transparent;
  grid-template: "top top" var(--top) "pic say" minmax(0, 1fr) "set set" 24px / minmax(0, var(--pic)) minmax(0, 1fr); --pic: 67.5%; --top: 32px; --room: 150cqw; --live: var(--faint); }
.apc > span, .apc .say > span { display: block; }
.apc[data-weight="work"] { --live: var(--tungsten); }
.apc:is([data-weight="wait"], [data-weight="on"]) { --live: var(--text); }
.apc[data-weight="alert"] { --live: var(--alert); }
.apc:focus-visible { outline: 2px solid var(--tungsten); outline-offset: -2px; }
.apc .top { grid-area: top; display: flex; align-items: center; gap: 14px; min-width: 0; }
.apc .nm { flex: 0 1 auto; min-width: 0; font-size: var(--t-sheet); font-weight: 500; letter-spacing: -.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apc .st { margin-left: auto; flex: none; font-size: var(--t-lead); color: var(--muted); display: flex; align-items: center; gap: 9px; }
/* What it draws, as large as the state above it, and small what that costs. */
.apc .pw { margin-top: 14px; font-size: min(var(--most, var(--v-l)), calc(100cqw / var(--wp, 4))); line-height: 1.08; font-weight: 300; letter-spacing: -.035em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.apc .pw i { font-style: normal; font-weight: 400; font-size: .5em; letter-spacing: 0; color: var(--muted); }
.apc[data-weight="work"] .pw { color: var(--live); }
.apc .ct { margin-top: 6px; font-size: max(var(--least, 0px), min(var(--t-lead), 11cqw)); line-height: 1.4; color: var(--muted); font-variant-numeric: tabular-nums; }
.apc .ct span { display: inline-block; white-space: nowrap; }
/* Beside the picture they stand one under the other: the state gives the power its size and keeps the height it had. */
.apl[data-words="beside"] .say:has(> .pw:not([hidden])) > .big.big { --most: var(--v-s); }
.apl[data-words="beside"] .say:has(> .pw:not([hidden])) > .bar { margin-top: 12px; }
.apl[data-words="beside"] .say:has(> .pw:not([hidden])) > .sm { margin-top: 8px; font-size: max(var(--least, 0px), min(var(--t-lead), 11cqw)); }
.apl[data-words="beside"] .say > .pw { --most: var(--v-m); margin-top: 8px; }
.apl[data-words="beside"] .say > .ct { margin-top: 2px; }
.apl[data-roomy][data-count="1"] .apc:not([data-titled]) .say:has(> .pw:not([hidden])) > .big.big { --most: var(--v-m); }
.apl[data-roomy][data-count="1"] .say > .pw { --most: var(--v-l); }
@media (max-height: 740px) { .apl[data-roomy][data-count="1"] .apc:not([data-titled]) .say:has(> .pw:not([hidden])) > .big.big { --most: var(--v-s); } .apl[data-roomy][data-count="1"] .say > .pw { --most: var(--v-m); } }
@media (max-height: 700px), (max-width: 560px) {
  .apl[data-words="beside"][data-count="2"] .say:has(> .pw:not([hidden])) > .big.big { --most: 28px; }
  .apl[data-words="beside"][data-count="2"] .say > .ph { margin-bottom: 0; font-size: var(--t-lead); }
  .apl[data-words="beside"][data-count="2"] .say:has(> .pw:not([hidden])) > .bar { margin-top: 8px; }
  .apl[data-words="beside"][data-count="2"] .say > .pw { --most: 40px; margin-top: 4px; }
  .apl[data-words="beside"][data-count="2"] .say:has(> .pw:not([hidden])) > .sm { margin-top: 4px; }
}
/* Words under the picture have the card's width and little height: state and power share a line, and the time and the cost the next. */
.apl[data-words="under"] .say:has(> .pw:not([hidden])) { display: grid; grid-template: "ph ph" auto "big pw" auto "bar bar" auto "sm ct" auto / minmax(0, 1fr) auto; column-gap: 16px; }
.apl[data-words="under"] .say:has(> .pw:not([hidden])) > :is(.big, .pw) { font-size: min(var(--most, var(--v-l)), calc(92cqw / (var(--whole) + var(--wp)))); font-weight: 300; align-self: baseline; }
.apl[data-words="under"] .say > .ph { grid-area: ph; } .apl[data-words="under"] .say > .big { grid-area: big; } .apl[data-words="under"] .say > .bar { grid-area: bar; }
.apl[data-words="under"] .say > .pw { grid-area: pw; margin-top: 0; } .apl[data-words="under"] .say > .sm { grid-area: sm; }
.apl[data-words="under"] .say > .ct { grid-area: ct; margin-top: 16px; text-align: right; }
.apl[data-words="under"] .say > .ct span { display: block; }
.apl[data-words="under"] .say:has(> .ct[hidden]) > .sm { grid-column: 1 / -1; }
.apl[data-count="3"][data-words="beside"] .say:has(> .pw:not([hidden])) > .ph { margin-bottom: 0; font-size: var(--t-lead); }
.apc .st::before { content: ""; width: 9px; height: 9px; border-radius: 50%; background: var(--live); }
.apc .pic { grid-area: pic; position: relative; align-self: center; margin-left: -10px; width: calc(100% + 10px); max-height: 100%; aspect-ratio: 2 / 3; min-height: 0; min-width: 0; }
.apc .say { grid-area: say; align-self: center; min-width: 0; margin-left: 8px; container-type: inline-size; }
.apc .ph { font-size: var(--t-amb-now); color: var(--muted); margin-bottom: 6px; overflow-wrap: anywhere; }
/* As large as its longest word (--w, in em) lets it be: what is large must not break or be cut. */
.apc .big { --most: var(--v-l); font-size: min(var(--most), calc(100cqw / var(--w))); line-height: 1.06; font-weight: 300; letter-spacing: -.035em; font-variant-numeric: tabular-nums; }
.apc:is([data-weight="rest"], [data-weight="on"]) .big { --most: var(--v-s); letter-spacing: -.02em; }
/* A song's title is as long as it likes: smaller, and at most four lines, a long one three. */
.apc[data-titled] .big { --most: var(--v-s); line-height: 1.16; letter-spacing: -.02em; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; overflow-wrap: anywhere; }
.apl[data-roomy][data-count="1"] .apc[data-titled] .big { --most: var(--v-l); }
.apl[data-roomy] .apc[data-titled="long"] .big.big { --most: var(--v-xs); -webkit-line-clamp: 3; }
.apl[data-roomy][data-count="1"] .apc[data-titled="long"] .big.big { --most: var(--v-s); }
@media (max-height: 700px) { .apl[data-roomy][data-count="1"] .apc[data-titled="long"] .big.big { --most: var(--v-xs); } }
.apc .bar { height: 4px; margin-top: 20px; border-radius: 2px; background: var(--divider); overflow: hidden; }
.apc .bar i { display: block; height: 100%; border-radius: 2px; background: var(--live); transform-origin: 0 50%; transition: transform .6s ease; }
.apc .sm { margin-top: 16px; font-size: min(var(--t-amb-pill), 14cqw); line-height: 1.45; color: var(--muted); font-variant-numeric: tabular-nums; }
.apc .sm span { display: block; }
.apc .sm span:first-child { color: var(--text); }
.apc .set { grid-area: set; align-self: end; font-size: var(--t-lead); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apc[data-weight="rest"] :is(.nm, .big, .pw) { color: var(--muted); }
.apc[data-weight="alert"] .big { color: var(--alert); }

/* One or two machines, and no others: the picture leaves room for what is measured or set, each large under its name. */
.apc :is(.facts, .curve) { display: none; }
.apl[data-roomy] .apc { --pic: 60%; grid-template: "top top" var(--top) "pic say" minmax(0, 1fr) "curve curve" auto "facts facts" auto "set set" auto / minmax(0, var(--pic)) minmax(0, 1fr); padding: 24px 30px; }
/* An open door stands beside the machine. */
.apl[data-roomy] .apc[data-ajar] { --pic: 67.5%; }
.apl[data-roomy] .apc .pic { height: 100%; width: 100%; margin-left: -8px; aspect-ratio: auto; }
.apl[data-roomy] .apc .say { margin-left: 16px; }
.apl[data-roomy] .apc .st { font-size: var(--t-amb-pill); }
.apl[data-roomy] .apc .facts:not([hidden]) { grid-area: facts; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); margin-top: 14px; padding-top: 20px; border-top: 1px solid var(--divider); }
/* Upright a card keeps the height its parts need; what is more is scrolled. */
.apl[data-roomy][data-count="2"][data-orient="portrait"] .row { grid-auto-rows: minmax(max-content, 1fr); }
.apl[data-roomy][data-count="2"][data-orient="portrait"] .apc { min-height: 480px; }
.apc .fact { display: flex; flex-direction: column; justify-content: space-between; min-width: 0; container-type: inline-size; }
.apc .fact + .fact { padding-left: 20px; border-left: 1px solid var(--divider); }
.apc .fact > span { display: block; font-size: min(var(--t-lead), 17cqw); line-height: 1.3; color: var(--muted); overflow-wrap: anywhere; }
/* As large as its words let it be (--w, in em); a long program takes a second line. */
.apc .fact b { --most: var(--v-fact); display: block; margin-top: 4px; font-size: max(var(--t-body), min(var(--most), calc(100cqw / var(--w)))); line-height: 1.15; font-weight: 350; letter-spacing: -.025em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.apc .fact i { margin-left: .18em; font-style: normal; font-size: .55em; letter-spacing: 0; color: var(--muted); white-space: nowrap; }
.apc[data-weight="rest"] .fact b { color: var(--muted); }
.apl[data-roomy] .apc .set:not([hidden]) { margin-top: 12px; }

/* With a door open all pictures have the shape in which the machine beside its door is as large as one that is shut. */
.apl[data-ajar] .apc .pic.pic { height: auto; width: 100%; max-height: 100%; aspect-ratio: 1.14; margin-left: 0; }
.apl[data-ajar][data-roomy] .apc { --pic: 67.5%; }
.apl[data-ajar][data-orient="portrait"] .apc .pic.pic { max-height: 24vh; }

/* One machine: the room is its own. */
.apl[data-roomy][data-count="1"][data-orient="landscape"] .apc[data-ajar] { --pic: 50%; }
.apl[data-roomy][data-count="1"][data-orient="landscape"] .apc { --pic: 38%; grid-template: "top top" var(--top) "pic say" minmax(0, 1fr) "pic facts" auto "pic curve" minmax(0, 1.1fr) "pic set" auto / minmax(0, var(--pic)) minmax(0, 1fr); }
/* Without a curve the words and what is set stand in the middle, together. */
.apl[data-roomy][data-count="1"][data-orient="landscape"] .apc[data-chart=""] { grid-template: "top top" var(--top) "pic say" minmax(0, 1.25fr) "pic facts" minmax(0, 1fr) "pic set" auto / minmax(0, var(--pic)) minmax(0, 1fr); }
.apl[data-roomy][data-count="1"][data-orient="landscape"] .apc[data-chart=""] :is(.say, .facts) { align-self: end; }
.apl[data-roomy][data-count="1"][data-orient="landscape"] .apc[data-chart=""] .facts { align-self: start; margin-top: 44px; }
.apl[data-roomy][data-count="1"][data-orient="portrait"] .apc { grid-template: "top top" var(--top) "pic say" minmax(0, 1fr) "facts facts" auto "curve curve" auto "set set" auto / minmax(0, var(--pic)) minmax(0, 1fr); }
.apl[data-roomy][data-count="1"][data-orient="landscape"] .apc :is(.say, .facts, .curve, .course, .set) { margin-left: 44px; }
.apl[data-roomy][data-count="1"][data-orient="landscape"] .apc .facts { margin-top: 0; padding-top: 0; border-top: 0; }
.apl[data-roomy][data-count="1"][data-orient="landscape"] .apc:not([data-weight="rest"], [data-weight="on"]) .big { --most: min(var(--v-hero), 11.5vh); }
.apl[data-roomy][data-count="1"] .apc .fact b { --most: var(--v-m); }
.apl[data-roomy][data-count="1"][data-orient="landscape"] .apc[data-chart="course"] { grid-template-rows: var(--top) minmax(0, 1.2fr) auto minmax(0, .9fr) auto; }
.apl[data-roomy][data-count="1"][data-orient="landscape"] .apc[data-chart="course"] .course { margin-top: 48px; }

/* Power since the start: its most and least stand left of it, the clock under it. */
.apl[data-roomy] .apc .curve:not([hidden]) { grid-area: curve; display: flex; flex-direction: column; min-height: 0; margin-top: 18px; }
.apl[data-roomy][data-count="1"] .apc .curve:not([hidden]) { margin-top: 28px; }
.apc :is(.curve, .course) :is(b, em) { font-weight: 400; font-style: normal; }
.apc :is(.curve, .course) > :is(.hd, .when) { flex: none; display: block; font-size: var(--t-lead); line-height: 1.3; color: var(--muted); font-variant-numeric: tabular-nums; }
.apc .when { position: relative; }
.apc .when:not(:empty) { display: flex; justify-content: space-between; }
.apc .when .at { position: absolute; transform: translateX(-50%); }
/* Beside another machine the curve needs the height of the settings' line; they are in the machine's sheet. */
.apl[data-roomy][data-count="2"] .apc[data-chart="power"] .set { display: none; }
.apl[data-roomy][data-count="2"][data-orient="portrait"] .apc[data-chart="power"] { min-height: 520px; }
.apl[data-roomy][data-count="2"][data-orient="portrait"] .apc[data-chart="power"] :is(.curve .hd, .sm span + span) { display: none; }
@media (max-height: 700px) {
  .apl[data-roomy][data-count="2"][data-orient="landscape"] .apc[data-chart="power"] :is(.curve .hd, .sm span + span) { display: none; }
  .apl[data-roomy][data-count="2"][data-orient="landscape"] .apc[data-chart="power"] .bar { margin-top: 10px; }
  .apl[data-roomy][data-count="2"][data-orient="landscape"] .apc[data-chart="power"] .sm { margin-top: 8px; }
}
/* Under a row of rooms a low screen has no height for the curve's clock too. */
@media (max-height: 640px) { .apw:has(> .apr) .apl[data-roomy][data-count="2"][data-orient="landscape"] .apc .curve .when { display: none; } }
.apl[data-roomy] .apc .plot { flex: none; height: clamp(52px, 11.5vh, 100px); margin: 16px 0 8px var(--axis); }
.apl[data-roomy][data-count="1"][data-orient="landscape"] .apc .plot { flex: 1; height: auto; }
.apl[data-roomy][data-count="1"][data-orient="portrait"] .apc .plot { height: 180px; }
.apc .curve .when { margin-left: var(--axis); container-type: inline-size; }
@container (max-width: 380px) { .apc .curve .at { display: none; } }

/* The course of a program: a band of its parts. */
.apc .course { display: none; }
.apl[data-roomy] .apc .course:not([hidden]) { display: block; min-width: 0; grid-area: curve; margin-top: 18px; }
.apc .course :is(.parts, .band) { display: flex; gap: 3px; }
.apc .parts span { min-width: 0; overflow: hidden; container-type: inline-size; font-size: var(--t-lead); line-height: 1.3; height: 1.3em; color: var(--muted); }
.apc .parts [data-as="now"] { color: var(--text); }
/* A name that has no room is left out, not cut. */
.apc .parts b { display: block; width: max-content; max-width: calc((100cqw - var(--w) * 1.04em) * 9999); overflow: hidden; white-space: nowrap; }
.apc .band { margin: 8px 0; }
.apc .band i { height: 12px; min-width: 2px; border-radius: 3px; background: color-mix(in oklab, var(--live) 45%, var(--card-tone)); }
.apc .band i:first-child { border-radius: 6px 3px 3px 6px; }
.apc .band i:last-child { border-radius: 3px 6px 6px 3px; }
.apc .band [data-as="now"] { background: var(--live); }
.apc .band :is([data-as="left"], [data-as="paused"]) { background: var(--divider); }
/* Among three or more the bar shows its parts, without words. */
.apc .bar[data-parts] { display: flex; gap: 2px; height: 6px; background: none; }
.apc .bar[data-parts] i { min-width: 2px; border-radius: 2px; background: color-mix(in oklab, var(--live) 45%, var(--card-tone)); transition: none; }
.apc .bar[data-parts] [data-as="now"] { background: var(--live); }
.apc .bar[data-parts] :is([data-as="left"], [data-as="paused"]) { background: var(--divider); }

/* Three: the words under the picture, each on one line, so that the machines stand level. */
.apl[data-words="under"] .apc { grid-template: "top" var(--top) "pic" minmax(0, 1fr) "say" 170px "set" 30px / minmax(0, 1fr); padding: 20px 22px; }
.apl[data-words="under"] .apc .pic { height: 100%; width: 100%; aspect-ratio: auto; margin-left: 0; }
.apl[data-words="under"] .apc .say { align-self: start; margin-left: 0; padding-top: 4px; }
.apl:is([data-words="under"], [data-count="3"]) .apc .big { font-size: min(var(--most), calc(100cqw / var(--whole))); white-space: nowrap; }
.apl[data-words="under"] .apc .sm { display: flex; flex-wrap: wrap; column-gap: 12px; font-size: min(var(--t-amb-pill), 6.9cqw); }
/* Upright the height decides how large the machine is. */
.apl[data-orient="portrait"] .apc { --pic: 62%; }
.apl[data-orient="portrait"] .apc .say { margin-left: 14px; }
.apl[data-orient="portrait"][data-count="3"] .apc { --pic: 40%; }

/* Among three or more, where there is less room: the line and its two numbers, in a row that every card has, so that the machines stand level. */
.apl:not([data-roomy]) .apc .curve:not([hidden]) { grid-area: curve; display: flex; margin: 20px 4px 10px 0; }
.apl:not([data-roomy]) :is(.apc, .apt) .curve > :is(.hd, .when) { display: none; }
.apl:not([data-roomy]) .apc .curve { --axis: 64px; }
.apl[data-curves][data-count="3"][data-orient="portrait"]:not([data-strip]) .row { grid-auto-rows: minmax(350px, 1fr); }
.apl[data-curves] .apc { grid-template: "top top" var(--top) "pic say" minmax(0, 1fr) "curve curve" 66px "set set" 24px / minmax(0, var(--pic)) minmax(0, 1fr); }
.apl[data-curves][data-words="under"] .apc { grid-template: "top" var(--top) "pic" minmax(0, 1fr) "say" 166px "curve" 66px "set" 30px / minmax(0, 1fr); }
${METERED_CSS}${CURVE_CSS}${TILE_CSS}${NAME_CSS}`;

let LIVE = null;                     // the mounted page, for the step the app calls on a swipe

// The room on screen; null for the whole home, which is what a home of more than one room opens with, and for none.
const current = (ctx, all) => all.find((s) => s.id === ctx.route?.sub) ?? (all.length === 1 ? all[0] : null);
const wholeHome = (ctx, all = spaces(ctx)) => all.length > 1 && !current(ctx, all);
// The views a swipe leads through: the whole home, then its rooms.
const subsOf = (all) => (all.length > 1 ? [HOME, ...all.map((s) => s.id)] : all.map((s) => s.id));
const placeOf = (ctx, all = spaces(ctx)) => (wholeHome(ctx, all) ? { id: HOME, title: ctx.t("ng.appliances.whole_home") } : current(ctx, all));
const knows = (ctx) => machinesOf(ctx).length > 0;
const stripColumns = (n, w) => { const c = Math.min(n, Math.max(2, Math.floor(w / STRIP_W))); return c > 2 && n % c === 1 ? c - 1 : c; };
function namesThatFit(ctx, rest, w) {
  const chip = (words) => words.reduce((n, s) => n + widthOf(s) * NAME_EM + NAME_GAP, NAME_PAD);
  let rows = 1, x = chip([ctx.t("ng.appliances.rest_label")]) - NAME_PAD + NAME_GAP;
  const place = (size) => { if (x + size > w && x > 0) { rows++; x = 0; } x += Math.min(w, size); return rows <= NAME_ROWS; };
  const sizes = rest.map((m) => chip([m.name, besideName(ctx, m), ownPower(ctx, m)].filter(Boolean))), number = chip([restingCount(ctx, rest), "mm"]);
  let n = 0;
  for (let i = 0; i < sizes.length; i++) {
    if (!place(sizes[i])) return n;
    // So many names, if the number still finds its place after them.
    if (rows < NAME_ROWS || x + number <= w) n = i + 1;
  }
  return rest.length;
}
// Upright the large ones share the height with the strip of the others.
function mostLarge(n, { w, h, upright }) {
  if (!upright) return 3;
  let most = 3;
  while (most > 0 && n > most && most * (LARGE_H + GAP) + Math.ceil((n - most) / stripColumns(n - most, w)) * (STRIP_H + GAP) > h) most--;
  return most;
}
const dotOf = (space) => (space.machines.some((m) => m.state === "error") ? "alert" : space.machines.some((m) => m.state === "done") ? "routine" : undefined);
export const APPLIANCES = {
  available: (ctx) => !!ctx?.config?.appliances_page,
  title: (ctx) => current(ctx, spaces(ctx))?.title ?? ctx.t("ng.rail.appliances"),
  // What the room on show, or the home, draws now, beside its name (shell/header.js).
  figure: (ctx) => figureOf(ctx, placeOf(ctx)),
  sentence(ctx) { const all = spaces(ctx), space = wholeHome(ctx, all) ? { id: HOME, machines: all.flatMap((s) => s.machines) } : current(ctx, all); return space ? sentence(ctx, space, new Date()) : ""; },
  // One entry: the room, or for more than one the home, with the most urgent of their dots.
  rail(ctx) {
    const all = spaces(ctx);
    if (all.length < 2) return all.map((s) => ({ sub: s.id, label: s.title, icon: s.icon, dot: dotOf(s), current: true }));
    return [{ label: ctx.t("ng.rail.appliances"), icon: "appliances", dot: ["alert", "routine"].find((d) => all.some((s) => dotOf(s) === d)), current: true }];
  },
  watch: applianceIds,
  views: (ctx) => Math.max(1, subsOf(spaces(ctx)).length),
  step(dir) { LIVE?.step(dir); },

  mount(host, ctx) {
    const style = document.createElement("style"), root = document.createElement("div"), body = document.createElement("div");
    style.textContent = `.apw { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: var(--gap); } .apw > .apr { flex: none; } .apw > .apb { flex: 1; min-height: 0; }
/* Upright the header has less room: the sentence stands under the title, whole. */
@media (min-width: 561px) { .stage:has(.apw[data-orient="portrait"]) .tl { flex-direction: column; align-items: flex-start; gap: 0; } .stage:not([data-form="phone"]):has(.apw[data-orient="portrait"]) .tl:has(> .fig) { grid-template: "h h" auto "f p" auto / auto minmax(0, 1fr); align-items: baseline; gap: 0 12px; } .stage:not([data-form="phone"]):has(.apw[data-orient="portrait"]) .tl:has(> .fig) h1 { grid-area: h; } .stage:not([data-form="phone"]):has(.apw[data-orient="portrait"]) .tl > .fig { font-size: var(--t-sheet); max-width: none; margin-block: -10px; } .stage:has(.apw[data-orient="portrait"]) .tl > * { max-width: 100%; } .stage:has(.apw[data-orient="portrait"]) .tl h1 { font-size: var(--t-sheet); line-height: 1.2; } .stage:has(.apw[data-orient="portrait"]) .tl p { font-size: var(--t-sub); } }
${ROOMS_CSS}`;
    root.className = "apw"; body.className = "apb";
    root.append(body); host.append(style, root);
    let bar = null, home = null, view = null;
    // The row of rooms, and what it leaves of the screen for the view under it.
    function inner() {
      const all = spaces(ctx), menu = ctx.form === "phone" && ctx.size?.orientation === "portrait" ? 58 : 0;      // a phone's menu lies under the page
      if (all.length < 2) { bar?.destroy(); bar = null; return menu ? { ...ctx, size: { ...ctx.size, h: ctx.size.h - menu } } : ctx; }
      if (!bar) { bar = mountRooms(root, HOME); root.prepend(root.lastChild); }
      bar.update(ctx, all, current(ctx, all)?.id ?? null);
      return ctx.size ? { ...ctx, size: { ...ctx.size, h: ctx.size.h - bar.high - GAP - menu } } : ctx;
    }
    function update(c) {
      ctx = c;
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      const within = inner(), whole = wholeHome(ctx);
      if (view && whole === home) { view.update(within); return; }
      // What had the focus goes with the view: the row's button for the new one takes it.
      const held = body.contains(root.getRootNode().activeElement);
      view?.destroy();
      home = whole;
      view = (home ? mountHome : mountRoom)(body, within);
      if (held) root.querySelector('.apr [aria-pressed="true"]')?.focus({ preventScroll: true });
    }
    update(ctx);
    const live = { step(dir) {
      const all = subsOf(spaces(ctx)), i = Math.max(0, all.indexOf(ctx.route?.sub));
      if (all.length > 1) ctx.go({ page: "appliances", sub: all[(i + (dir < 0 ? -1 : 1) + all.length) % all.length] });
    } };
    LIVE = live;
    return {
      update,
      onCover(c) { ctx = c; view.onCover(inner()); },
      destroy() { if (LIVE === live) LIVE = null; bar?.destroy(); view.destroy(); host.replaceChildren(); },
      get entities() { return [...view.entities, ...placeIds(ctx.hass, placeOf(ctx)), ...costIds(ctx.hass, spaces(ctx).flatMap((s) => s.machines)), ...sunIds(ctx.hass, spaces(ctx).flatMap((s) => s.machines.map((m) => m.readings?.power)))]; },
    };
  },
};

function mountRoom(host, ctx) {
  const { config } = ctx;
  const style = document.createElement("style"), root = document.createElement("div");
  style.textContent = CSS;
  root.className = "apl";
  root.innerHTML = `<div class="row"></div><div class="none"></div><div class="tiles"></div><div class="names"><span class="lb"></span><button type="button" class="apn" data-more aria-haspopup="dialog"><span class="nm"></span>${CHEVRON}</button></div>`;
  host.append(style, root);
  const [row, none, tiles, names] = root.children, label = names.firstChild, more = names.lastChild;
  const hosts = { large: row, tiles, names };
  const cards = new Map();         // machine id -> {form, el, write(m, now), update(m)?, destroy()}
  const fingers = new Map();       // the pointers that are down, and of what kind: id -> pointerType
  const fitted = fitter(tiles);
  let plan = null, settle = null;

  function write(card, m, now) {
    const { el, parts } = card, { roomy } = plan, s = lines(ctx, m, now), done = progress(m, now);
    const small = roomy && m.climate ? [] : [...s.small], run = roomy ? card.run : null, told = roomy ? facts(ctx, m, run?.used ?? null) : [];
    // A door among the facts is not said once more above them.
    if (kindOf(m).always && told.some((f) => f.key === "door")) small.length = 0;
    // Three beside each other have no room for both times: its end is what one waits for.
    if (!roomy && s.power && m.state === "running" && m.ends > now && m.contact !== false) small.splice(1, 1);
    const titled = roomy && !!s.title;
    if (titled) { s.big = s.title; small.splice(0, small.length, ...(s.artist ? [s.artist] : [])); }
    if (titled) el.dataset.titled = widthOf(s.title) > 12 ? "long" : ""; else delete el.dataset.titled;
    if (roomy && s.big === s.status && m.state === "running") {
      // With an end unknown, how long it has worked is worth a word.
      if (m.kind === "dishwasher") s.big = ctx.t("ng.appliances.room.washes_up");
      if (m.since && m.contact !== false && now - m.since >= 60000) small.splice(0, 1, ctx.t("ng.appliances.room.since_for", { time: clock(ctx, m.since, now), span: span(ctx, Math.floor((now - m.since) / 60000) * 60000) }));
    }
    const settings = told.some((f) => ["program", "temperature", "spin", "door"].includes(f.key)) ? [] : s.settings;
    const status = s.status === s.big ? "" : s.status;
    el.dataset.state = m.state;
    el.toggleAttribute("data-ajar", m.door === "open" && slotOf(m) > 1);
    el.dataset.weight = weightOf(m);
    text(parts.nm, m.name); watts(parts.pw, s.power, parts.ct, s.cost, s.sun?.html); el.style.setProperty("--wp", (widthOf(s.power ?? "") * .9).toFixed(2)); text(parts.st, status, true); parts.st.hidden = !status && el.dataset.weight === "rest"; text(parts.ph, s.phase);
    text(parts.big, s.big); parts.big.style.setProperty("--w", Math.max(...s.big.split(" ").map(widthOf)).toFixed(2));
    el.style.setProperty("--whole", widthOf(s.big).toFixed(2));
    list(parts.sm, small);
    text(parts.set, settings.join(" · "));
    factsInto(parts.facts, told);
    const powered = !!m.readings.power && writeCurve(ctx, parts.curve, card.run, m, now);
    if (!powered) parts.curve.hidden = true;
    const past = card.rows && !(roomy && m.readings.power) ? partsOf(card.rows, m, now) : null, course = roomy ? past : null;
    parts.course.hidden = !course;
    if (course) courseInto(parts.course, course, m, now);
    el.dataset.chart = powered ? "power" : course ? "course" : "";
    root.toggleAttribute("data-curves", !roomy && [...row.children].some((one) => one.dataset.chart === "power"));
    parts.bar.hidden = done === null || !!course;
    parts.bar.toggleAttribute("data-parts", !!past && !course);
    html(parts.bar, past && !course ? past.band : "<i></i>");
    if (done !== null && !past) parts.bar.firstElementChild.style.transform = `scaleX(${+done.toFixed(4)})`;
    const label = [m.name, status, s.phase, s.big, ...small, ...told.map((f) => `${f.label} ${f.value} ${f.unit}`.trim()), ...settings, s.power && isKnown(s.power) && s.power, ...(s.cost ?? []), s.sun?.label].filter(Boolean).join(", ");
    if (el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
  }

  // The run is read beside the words, which do not wait for it.
  function follow(card, m, now) {
    const key = m.since?.getTime();
    if (card.of !== key) { card.of = key; card.run = card.rows = null; }
    const kept = () => !card.gone && card.of === key;
    if (card.parts && !m.readings.power) readCourse(ctx.hass, m, now).then((rows) => {
      if (!kept() || !rows || rows === card.rows) return;
      card.rows = rows;
      card.draw();
    });
    if (!m.readings.power && !(plan.roomy && m.readings.energy)) return;
    if (card.run?.whole && m.state === "done") return;
    readRun(ctx.hass, m, now).then((run) => {
      if (!kept() || !run || run === card.run) return;
      card.run = run;
      card.draw();
    });
  }
  // What the machine did when, and what is left: one band, its parts named where they have the room.
  function partsOf(rows, m, now) {
    const past = runOf(m, now);
    if (!past) return null;
    const live = m.state !== "done", end = m.state === "running" && m.ends > now ? m.ends.getTime() : past.to, x = (t) => ((t - past.from) / (end - past.from)) * 100, did = courseOf(rows, m, past);
    const all = did.map((p, i) => ({ name: partName(ctx, m, p.key), w: x(p.to) - x(p.from), as: live && i === did.length - 1 ? "now" : p.key === "paused" ? "paused" : "past" })).filter((p) => p.w > 0);
    if (end > past.to) all.push({ name: "", w: 100 - x(past.to), as: "left" });
    return { ...past, end, here: x(past.to), all, band: all.map((p) => `<i data-as="${p.as}" style="width:${p.w.toFixed(2)}%"></i>`).join("") };
  }
  function courseInto(el, { from, to, end, here, all, band }, m, now) {
    const [names, strip, foot] = el.children, at = (t) => clock(ctx, new Date(t), now), word = ctx.t("ng.appliances.room.now");
    html(names, all.map((p) => `<span data-as="${p.as}" style="width:${p.w.toFixed(2)}%;--w:${widthOf(p.name).toFixed(2)}"><b>${esc(p.name)}</b></span>`).join(""));
    html(strip, band);
    html(foot, clockHtml(at(from), end > to && here > 22 && here < 78 ? [[word, here]] : [], end > to || m.state === "done" ? at(end) : word));
  }

  const options = (m) => ({ machine: m, word: displayWord(ctx, m), motion: ctx.settings?.appliances_motion ?? "full", size: "page",
    asleep: isResting(ctx) });

  function build(m) {
    const el = document.createElement("button");
    el.type = "button"; el.className = "apc"; el.dataset.machine = m.id;
    el.setAttribute("aria-haspopup", "dialog");
    el.innerHTML = '<span class="top"><b class="nm"></b><span class="st"></span></span><span class="pic"></span>'
      + '<span class="say"><span class="ph"></span><span class="big"></span><span class="bar"><i></i></span><span class="pw"></span><span class="ct"></span><span class="sm"></span></span><span class="facts"></span>'
      + CURVE_HTML
      + '<span class="course" aria-hidden="true"><span class="parts"></span><span class="band"></span><span class="when"></span></span><span class="set"></span>';
    const parts = Object.fromEntries(["nm", "st", "pw", "ct", "ph", "big", "bar", "sm", "facts", "curve", "course", "set"].map((k) => [k, el.querySelector(`.${k}`)]));
    const card = { el, parts, m, run: null, rows: null, of: null, gone: false, draw: () => write(card, card.m, new Date()) }, picture = mountMachine(el.querySelector(".pic"), options(m));
    return { el, write(one, now) { card.m = one; follow(card, one, now); write(card, one, now); }, update: (one) => picture.update(options(one)), destroy() { card.gone = true; picture.destroy(); el.remove(); } };
  }
  function small(make, m) {
    const it = make("button", m);
    it.el.dataset.machine = m.id;
    it.el.setAttribute("aria-haspopup", "dialog");
    const { write } = it;
    return Object.assign(it, { write: (one, now) => write(ctx, one, now) });
  }
  const MAKE = { large: build, tile: (m) => meteredTile(() => ctx, m, () => fitted.fit()), name: (m) => small(nameOf, m) };

  // Who stands where. Under a finger nobody changes places: the machines are the new ones, their places the old.
  function planFor(space) {
    const { w = 1280, h = 800 } = ctx.size ?? {}, upright = ctx.size?.orientation === "portrait";
    const room = { w: w - HEAD_H, h: h - HEAD_H, upright };
    if ((fingers.size || settle) && plan?.space === space?.id) {
      const now = new Map(space?.machines.map((m) => [m.id, m]));
      const kept = Object.fromEntries(["large", "tiles", "names", "more"].map((k) => [k, plan[k].map((m) => now.get(m.id) ?? m)]));
      return { ...plan, ...kept, upright };
    }
    const all = space?.machines ?? [], l = layoutOf(all, { most: mostLarge(all.length, room), fit: (rest) => namesThatFit(ctx, rest, room.w) });
    const strip = l.large.length > 0 && l.tiles.length > 0;
    const cols = strip ? stripColumns(l.tiles.length, room.w)
      : columnsFor(l.tiles.length, room.w, room.h - (l.names.length || l.more.length ? 60 : 0), wideOf(l.tiles, sizesOf(root, false), fitted.width) + GAP);
    return { ...l, space: space?.id, strip, cols, upright, name: (upright ? room.w : room.w / Math.max(1, l.large.length) - GAP) - NAME_BESIDE };
  }

  function draw() {
    const now = new Date(), space = current(ctx, spaces(ctx)), within = root.getRootNode(), was = within.activeElement;
    plan = planFor(space);
    const { large, upright } = plan;
    plan.roomy = large.length > 0 && large.length < 3 && !plan.tiles.length && !plan.names.length && !plan.more.length;
    root.toggleAttribute("data-roomy", plan.roomy);
    root.dataset.count = large.length;
    root.dataset.orient = upright ? "portrait" : "landscape";
    root.dataset.words = large.length > 2 && !upright ? "under" : "beside";
    // A door that stands open needs room: all large machines of the room then have the same scale.
    root.toggleAttribute("data-ajar", large.some((m) => m.door === "open" && slotOf(m) > 1));
    root.toggleAttribute("data-long", plan.tiles.length + plan.names.length > 0 && large.some((m) => widthOf(m.name) * NAME_EM * 1.45 > plan.name));
    root.toggleAttribute("data-many", plan.tiles.length + plan.names.length > 0);
    root.toggleAttribute("data-strip", plan.strip);
    root.style.setProperty("--cols", plan.cols);
    none.hidden = !!space; row.hidden = !large.length; tiles.hidden = !plan.tiles.length; names.hidden = !plan.names.length && !plan.more.length;
    text(none, space ? "" : ctx.t(knows(ctx) ? "ng.appliances.none_here" : "ng.appliances.none"), true);
    const focused = root.contains(was) ? was.dataset.machine ?? (was === more ? "" : null) : null;
    const shown = new Set();
    for (const [list, form] of Object.entries(FORMS)) {
      const els = plan[list].map((m) => {
        let card = cards.get(m.id);
        if (card?.form !== form) { card?.destroy(); cards.set(m.id, card = { ...MAKE[form](m), form }); } else card.update?.(m);
        card.write(m, now);
        shown.add(m.id);
        return card.el;
      });
      arrange(hosts[list], list === "names" ? [label, ...els, more] : els);
    }
    for (const [id, card] of cards) if (!shown.has(id)) { card.destroy(); cards.delete(id); }
    fitted.set(plan.tiles.map((m) => cards.get(m.id)), { strip: plan.strip });
    text(label, !plan.names.length ? "" : ctx.t(plan.names.some(untold) ? "ng.appliances.others_label" : "ng.appliances.rest_label"));
    more.hidden = !plan.more.length;
    text(more.firstChild, plan.more.length ? restingCount(ctx, plan.more) : "", true);
    // A machine that has taken another form, or that was moved, has lost the focus.
    if (focused !== null && within.activeElement !== was) (cards.get(focused)?.el ?? (more.hidden ? null : more))?.focus({ preventScroll: true });
  }

  // The room holds still while a finger is down and a moment after the last one, for the click that follows.
  const press = (e) => {
    clearTimeout(settle); settle = null;
    // A first finger says that no other of its kind is down: one whose lift never came is forgotten.
    if (e.isPrimary) for (const [id, type] of fingers) if (type === e.pointerType) fingers.delete(id);
    fingers.set(e.pointerId, e.pointerType);
  };
  const lifted = () => { if (!fingers.size) { clearTimeout(settle); settle = setTimeout(() => { settle = null; draw(); }, SETTLE_MS); } };
  const lift = (e) => { if (fingers.delete(e.pointerId)) lifted(); };
  // Lifts that happen elsewhere are not told here.
  const away = (e) => { if (fingers.size && (e.type === "blur" ? e.target === window : document.hidden)) { fingers.clear(); lifted(); } };
  root.addEventListener("pointerdown", press);
  window.addEventListener("blur", away, true);
  document.addEventListener("visibilitychange", away);
  for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, lift, true);

  root.addEventListener("click", (e) => {
    const el = e.target.closest?.("[data-machine], [data-more]");
    if (el === more) openResting(ctx, plan.more.map((m) => m.id)); else if (el) openMachine(ctx, el.dataset.machine);
  });

  // The minutes go down without a word from Home Assistant.
  const timer = setInterval(() => { const now = new Date(); for (const list of Object.keys(FORMS)) for (const m of plan[list]) cards.get(m.id).write(m, now); fitted.fit(); }, TICK_MS);
  draw();
  return {
    update(c) { ctx = c; draw(); },
    onCover(c) { ctx = c; for (const m of plan.large) cards.get(m.id)?.update(m); },
    destroy() {
      clearInterval(timer); clearTimeout(settle); fitted.destroy();
      for (const type of ["pointerup", "pointercancel"]) window.removeEventListener(type, lift, true);
      window.removeEventListener("blur", away, true); document.removeEventListener("visibilitychange", away);
      for (const card of cards.values()) card.destroy();
      cards.clear();
      host.replaceChildren();
    },
    get entities() { return [...plan.large.flatMap((m) => [m.entity, ...settingIds(m), m.readings.energy]), ...[...plan.tiles, ...plan.names, ...plan.more].flatMap((m) => [m.entity, ...meterIds(m)]), modeOf(config), config.helpers?.appliances_motion].filter(Boolean); },
  };
}

export const modeOf = (config) => `input_select.${config.prefix}_mode`;
// The mode of the tablet's screen as the home has it, on whatever device this runs.
export const isTabletOff = (ctx) => !!ctx.config.screen?.tablet && ctx.state(modeOf(ctx.config)).value === "off";
// Whether this is the wall tablet with its screen off: nothing moves then. A `local` screen is opened by phones too, which the home's mode
// does not move (core/store.js); there the tablet is the one that is signed in as the kiosk user.
export function isAsleep(ctx) {
  const { local, kiosk_user: kiosk } = ctx.config;
  if (!isTabletOff(ctx)) return false;
  return !local || (!!kiosk && ctx.hass?.user?.name?.toLowerCase() === String(kiosk).toLowerCase());
}
// Nothing moves under a sheet either (ramka-app.js, `covered`): its blur would be drawn anew with every frame.
export const isResting = (ctx) => isAsleep(ctx) || !!ctx.covered;
function list(el, items) {
  el.hidden = !items.length;
  const html = items.map((s) => `<span>${esc(s)}</span>`).join("");
  if (el.innerHTML !== html) el.innerHTML = html;
}

function factsInto(el, told) {
  el.hidden = !told.length;
  const html = told.map((f) => `<span class="fact" data-fact="${f.key}" style="--w:${(widthOf(f.value) * 1.04 + (f.unit ? widthOf(f.unit) * .55 + .24 : 0)).toFixed(2)}"><span>${esc(f.label)}</span><b>${esc(f.value)}${f.unit ? `<i>${esc(f.unit)}</i>` : ""}</b></span>`).join("");
  if (el.innerHTML !== html) el.innerHTML = html;
}

registerPage("appliances", APPLIANCES);
