// One device of the home, of a kind that has pictures, as a picture that moves as it works: layered pictures, moved by
// transforms, and one small canvas for water, foam, mist, spray and air.
//
//   const m = mountMachine(host, { machine, motion, size, asleep });
//   m.update({ machine, motion, size, asleep }); m.destroy();
//
// machine: appliance-data.js's; motion "full" | "calm" | "still"; size "page" | "far" | "sheet" is set on the
// element for the caller's styles. `now` (a function giving ms) replaces Date.now for the display. The
// machine fills its host, standing on its lower edge; the open door gets its room from the host's width. The
// picture says nothing to a screen reader: the caller writes name and state, which also stay when the picture fails.
//
// All machines share one requestAnimationFrame loop. It runs only while something moves or blends and
// stops while the page is hidden or a machine is asleep.
import { ARMS, GEOMETRY } from "../art/appliances/geometry.js";
import { blows, filled, FOAM, FOLDS, GARMENTS, HEAP, armWidth, blendFrame, frameAt, isLit, isOpen, loaded, moving, newFrame, sceneOf, stillFor, toneOf, waterLevel } from "../design/appliance-motion.js";
import { airPainter, paintDigits, paintGlass, painter } from "../design/appliance-paint.js";
import { applianceCss } from "../design/tokens.js";
import { kindOf as factsOf } from "./appliance-kinds.js";
import { KITCHEN_CSS, KITCHEN_MOVES, bubblesHtml, embersHtml, steamHtml, tankEmberHtml } from "./appliance-kitchen.js";
import { plainPicture } from "./appliance-plain.js";
import { PLACES, PRINTER_CSS, PRINTER_MOVES, cutOf, headAt, liftOf } from "./appliance-printer.js";

const BLEND = 500;                 // ms from one state to the next
const PAINT = 1000 / 30 - 3;       // ms between two paintings of the canvas, a little less than 30 a second
const HALF = .5;                   // the canvas's resolution
const SLOW_FPS = 20, SLOW_FOR = 5; // under so many frames a second, for so many seconds: one step quieter

// As fontFace in design/tokens.js: the pictures carry this module's version, /local/ files are kept for a month.
export const pictureUrl = (name) => new URL(`../art/appliances/${name}.webp`, import.meta.url).href + new URL(import.meta.url).search;

// How many ms the display counts: to the end while it runs, to the start while it waits; 0 for nothing, also past it.
function countdown(machine, now) {
  const to = machine.state === "running" ? machine.ends : machine.state === "delayed" ? machine.starts : null;
  const left = to ? to.getTime() - now : 0;
  return left > 0 ? left : 0;
}
// The same as "h:mm", or "".
export function displayText(machine, now) {
  const minutes = Math.ceil(countdown(machine, now) / 60000);
  return minutes ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}` : "";
}

// ---- The loop all machines share ----------------------------------------------------------------

const live = new Set();
let asked = 0, before = null, slowFor = 0, counted = 0, countedFrom = 0, longest = 0;
// What slow drawing has taken: 1 the water and what else is `full`, 2 all motion. A tablet whose graphics are the limit draws
// `calm` nearly as slowly as `full`, so it is measured again.
let level = 0;

function wake() {
  if (!asked && [...live].some((m) => m.wants())) asked = requestAnimationFrame(tick);
}
function rest() {
  if (asked && ![...live].some((m) => m.wants())) { cancelAnimationFrame(asked); asked = 0; before = null; }
}
function tick(now) {
  asked = 0;
  const gone = before == null ? 0 : now - before;
  measure(now, gone);
  before = now;
  // After a pause of the page the motion goes on where it was.
  const dt = Math.min(100, Math.max(0, gone));
  let more = false;
  for (const m of live) if (m.wants()) { m.step(dt, now); more = m.wants() || more; }
  if (more) asked ||= requestAnimationFrame(tick); else before = null;
}
function count(from) { counted = longest = 0; countedFrom = from; }
function measure(now, gone) {
  if (level === 2) return;
  // The first frame after a rest or a hidden page, or a page that was blocked for long.
  if (!gone || gone > 1000) { count(now); slowFor = 0; return; }
  counted++; longest = Math.max(longest, gone);
  const span = now - countedFrom;
  if (span < 1000) return;
  // Slow is what is slow also without its longest frame: that one may be a moment in which the page did something else.
  slowFor = counted > 1 && (counted - 1) * 1000 / (span - longest) < SLOW_FPS ? slowFor + 1 : 0;
  count(now);
  if (slowFor < SLOW_FOR) return;
  slowFor = 0;
  level = [...live].some((m) => m.full()) ? 1 : 2;
  for (const m of live) m.refresh();
}
// The motion was chosen anew, or the tablet has slept: what slow drawing took is given back, and measured from the beginning.
export function measureAnew() {
  slowFor = 0; count(before ?? 0);
  if (!level) return;
  level = 0;
  for (const m of live) m.refresh();
}

// ---- One machine --------------------------------------------------------------------------------

// How long a door's turn may take, in ms: a little more than its transition.
const TURN = 600;
// The bowl of a cooking processor, here and in the still picture: its window is high and narrow, its food a disc seen from above, that turns.
export const FOOD_CSS = `.bowl { position: absolute; left: 50%; top: 0; width: auto; height: 100%; aspect-ratio: 1; transform: translateX(-50%); }
.food { position: absolute; left: 50%; top: 84%; width: 134%; aspect-ratio: 1; transform: translate(-50%, -50%) scaleY(.4); }
`;
const CSS = `
:host { ${applianceCss()} display: block; position: relative; width: 100%; height: 100%; container-type: size; pointer-events: none; }
img, canvas, i { position: absolute; display: block; margin: 0; }
/* --room: how high the picture may be for the host's width; more than 125cqw lets its clear margins hang over the sides. */
/* --mid: how far down its frame the machine's middle is: that is the host's middle, so that none stands lower than another. */
.frame { --high: min(100cqh, var(--room, 125cqw)); position: absolute; left: 50%; bottom: calc(50cqh - var(--high) * (1 - var(--mid, .5))); height: var(--high); aspect-ratio: 880 / 1100; margin-left: calc(var(--high) * -.4);
  transform-origin: 50% calc(var(--mid, .5) * 100%); }
.frame::before { content: ""; position: absolute; left: 7%; width: 86%; bottom: 1.6%; height: 6%; background: var(--app-floor); }
.frame[data-slim]::before { left: 19%; width: 62%; }
.frame[data-waiting] { opacity: 0 !important; }
.picture { left: 0; top: 0; width: 100%; height: 100%; }
.open { left: -50%; width: 150%; opacity: 0; }
.hole { position: absolute; overflow: hidden; background: var(--app-hole); transform: translateZ(0); }
.round, .round > canvas, .round > i { border-radius: 50%; }
.flat { border-radius: 2.4% / 2.8%; }
.fill { left: 0; top: 0; width: 100%; height: 100%; }
.rack { left: 0; top: 50%; width: 100%; aspect-ratio: 1; transform: translateY(-50%); position: absolute; }
${FOOD_CSS}.arm { left: 0; width: 100%; height: 6.25%; }
.cloth, .drum, .arm, canvas.live, .light, .shade, .shake { will-change: transform, opacity; }
.under { left: 6%; width: 88%; top: 58%; height: 44%; background: var(--app-under); }
.shade { background: var(--app-shade); }
.lip { box-shadow: var(--app-lip); }
.light, .glass, .lip { position: absolute; pointer-events: none; }
.pause { left: 50%; top: 50%; width: 13cqh; height: 13cqh; max-width: 40%; margin: -6.5cqh 0 0 -6.5cqh; border-radius: 50%; background: var(--app-mark-back); opacity: 0; will-change: opacity; }
/* A few times when it stops, then it rests: a pause may last for hours. */
:host([data-scene="paused"][data-motion="full"]) .pause { animation: pulse 2.4s ease-in-out 3; }
:host([data-asleep]) .pause { animation-play-state: paused; }
@keyframes pulse { 50% { opacity: .4; } }
.pause::before, .pause::after { content: ""; position: absolute; top: 28%; height: 44%; width: 11%; border-radius: 99px; background: var(--app-mark); }
.pause::before { left: 33%; } .pause::after { right: 33%; }
.lamp { mix-blend-mode: overlay; background: var(--app-lamp); opacity: 0; transition: opacity .5s; }
:host([data-scene="mist"]) .lamp { background: var(--app-lamp-warm); }
:host(:is([data-scene="spray"], [data-scene="mist"])) .lamp { opacity: 1; }
.standby { background: var(--app-standby); opacity: 0; transition: opacity .5s; }
/* A unit on the wall stands on nothing. Its air comes out of the outlet and is gone before the floor. */
.frame[data-wall]::before { display: none; }
.air { left: 4%; width: 92%; top: 38.4%; height: 60%; position: absolute; }
.plume { background: var(--app-air); }
/* Only a door that opens or shuts before one's eyes moves the picture; a page that opens, or a new size, does not. */
:host([data-turning]) .frame { transition: transform .5s ease, bottom .5s ease; }
:host([data-turning]) .glass, :host([data-turning]) .open { transition: opacity .5s ease; }
/* A display without digits still says that the machine is on. */
:host([data-lit]) .standby { opacity: 1; }
:host([data-scene="offline"]) .frame { filter: grayscale(1) contrast(.75); opacity: .82; }
:host([data-open]) .frame { transform: var(--open, none); }
:host([data-open]) .open { opacity: 1; }
:host([data-open]) .glass { opacity: 0; }
:host([data-motion="still"]) * { transition: none; }
`;
// The screen of a TV, here and in the still picture; `height` is the frame's, so wide that the TV just fits its place.
export const screenCss = (height) => `/* A TV is low: at the floor it would leave the card empty above it. Its middle, 73.2 % down the picture, is the host's middle. A cut-out (data-part) has its own place. */
:host(:not([data-part])) .frame[data-screen] { height: ${height}; bottom: calc(50cqh - ${height} * .268); }
.frame[data-screen]::before { left: 27%; width: 46%; bottom: 2.4%; height: 4.6%; }
.wall { left: -9%; width: 118%; top: 40%; height: 64%; background: var(--app-scene-wall); }
.screen { position: absolute; overflow: hidden; background: var(--app-hole); }
.scene { position: absolute; left: 0; top: 0; width: 100%; height: 100%; background: var(--app-scene); }
.patch { width: 84%; height: 130%; }
.patch[data-tone="water"] { left: -18%; top: -46%; background: var(--app-scene-water); }
.patch[data-tone="heat"] { left: 44%; top: 6%; background: var(--app-scene-heat); }
.patch[data-tone="light"] { left: 26%; top: -62%; background: var(--app-scene-light); }
.sheen { left: 0; top: 0; width: 100%; height: 100%; background: var(--app-sheen); }
`;
// Where the middle of what is seen is, from the frame's top; of a unit on the wall with the air under it, while it blows.
export const middleOf = (geo, blowing = false) => (geo.wall && blowing ? .575 : geo.box[1] + geo.box[3] / 2);
export const TV_HIGH = "min(100cqh, 122cqw)";
export const PATCHES = ["water", "heat", "light"];
// It drifts by itself: transforms only, so the loop above rests while a TV is on.
const DRIFT_CSS = `
:host([data-scene="screen"][data-motion="full"]) .patch { animation: drift 23s ease-in-out infinite alternate; }
:host([data-scene="screen"][data-motion="full"]) .patch[data-tone="heat"] { animation-name: drift-back; animation-duration: 31s; }
:host([data-scene="screen"][data-motion="full"]) .patch[data-tone="light"] { animation-duration: 17s; animation-delay: -6s; }
:host([data-asleep]) .patch { animation-play-state: paused; }
@keyframes drift { to { transform: translate(34%, 22%) scale(1.18); } }
@keyframes drift-back { to { transform: translate(-38%, -20%) scale(.86); } }
`;
// The plume below a unit on the wall, by the light's colour.
export const AIR_CSS = `\n.plume[data-tone="water"] { --app-air: var(--app-air-water); } .plume[data-tone="heat"] { --app-air: var(--app-air-heat); } .plume { --app-air: var(--app-air-light); }`;
const TONES = ["water", "heat", "alert", "light", "on", "lamp", "lamp-warm"].map((t) => `.light[data-tone="${t}"] { background: var(--app-glow-${t}); box-shadow: var(--app-halo-${t}); }`).join("\n") + AIR_CSS;

const kindOf = (machine) => factsOf(machine).picture;
// The kinds of appliance-kitchen.js.
const OWN = { oven: 1, hob: 1, kettle: 1, coffee: 1, espresso: 1, "espresso-grinder": 1, fridge: 1, battery: 1, "floor-heating": 1, "water-heater": 1 };
// Where the steam of a kettle is: left of its spout and above it.
export const spoutBox = ({ spout: [x, y] }) => [x - .13, y - .13, .2, .15];
// Over the coffee in the cup of a coffee machine, up to its spouts: the picture has the handle at its right and air above.
export const cupSteam = ({ cup: [x, y, w, h] }) => [x + w * .14, y + h * .2 - .1, w * .54, .12];
const CONE = .03;                  // how much larger a cone looks at its furthest
const pct = (v) => `${+(v * 100).toFixed(3)}%`;
const place = (el, x, y, w, h) => { Object.assign(el.style, { left: pct(x), top: pct(y), width: pct(w), height: pct(h) }); return el; };

export function mountMachine(host, options) {
  if (!kindOf(options.machine)) return plainPicture(host, options.machine);
  const el = document.createElement("div"), root = el.attachShadow({ mode: "open" });
  el.setAttribute("aria-hidden", "true");
  host.append(el);
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  let opts = options, kind = null, L = null, paint = null, failed = false, gone = false, noOpen = false;
  let scene = null, held = "run", heldTime = 0, motion = "still";
  // What is shown, where the blend began, where the scene is; and the frame before, for the drum's speed.
  const shown = newFrame(), from = newFrame(), target = newFrame(), aside = newFrame();
  // flow is the water's own time, spun the spray arms': they stand while the machine does.
  let time = 0, flow = 0, spun = 0, k = 1, angle = 0, speed = 0, speedFrom = 0, lastDrum = 0, load = 0, loadFrom = 0, loadTo = 0;
  // Two lights, so that one colour can give way to another: the one that is lit, both as shown and where the blend began.
  let lit = 0;
  const glow = [0, 0], glowFrom = [0, 0];
  // The parts whose picture failed: each with the mark that keeps its place.
  let lost = [];
  let painted = -Infinity, text = null, minute = 0, width = 0, sized = false, nap = 0, turning = 0;

  // ---- Building: once per kind of machine

  const layer = (tag, name, classes, parent) => {
    const node = document.createElement(tag);
    node.dataset.layer = name; node.className = classes;
    parent.append(node);
    return node;
  };
  const picture = (name, classes, parent, label = name) => {
    const img = layer("img", label, classes, parent);
    img.alt = ""; img.draggable = false; img.decoding = ["body", "open", "dishwasher-inside", "cooker-inside", "oven-inside", "kettle-inside", "water-heater-inside", "floor-heating-glow", "printer-inside", "printer-bed", "printer-head", "drum"].includes(label) ? "sync" : "async";   // no window without its racks or its drum, no opening without its door
    img.addEventListener("error", () => {
      // An error of a picture that has been replaced says nothing about the new ones.
      if (img.getRootNode() !== root) return;
      if (label === "body") { fail(); return; }
      const place = document.createComment("");
      img.replaceWith(place);
      lost.push({ img, place, src: pictureUrl(name) });
      if (label === "open") { noOpen = true; change(false, false, true); }
    });
    img.src = pictureUrl(name);
    return img;
  };

  function build() {
    kind = kindOf(opts.machine);
    failed = noOpen = false; lost = [];
    delete el.dataset.failed;
    const geo = GEOMETRY[`${kind}-closed`], aspect = geo.w / geo.h, dish = kind === "dishwasher", speaker = kind === "speaker", bowl = kind === "cooker", oven = kind === "oven", kettle = kind === "kettle", tank = kind === "water-heater", printer = kind === "printer";
    const style = document.createElement("style");
    style.textContent = `${CSS}\n${TONES}${geo.screen ? `\n${screenCss(TV_HIGH)}.frame[data-screen] { margin-left: calc(${TV_HIGH} * -.4); }${DRIFT_CSS}` : ""}${Object.hasOwn(OWN, kind) ? KITCHEN_CSS + KITCHEN_MOVES : ""}${printer ? PRINTER_CSS + PRINTER_MOVES : ""}`;
    const frame = document.createElement("div");
    frame.className = "frame";
    // Nothing is seen before the machine's own picture: else its drum would hang in the air.
    frame.dataset.waiting = "";
    frame.toggleAttribute("data-slim", geo.box[2] < .6);
    root.replaceChildren(style, frame);
    const shake = layer("div", "shake", "picture shake", frame);
    shake.style.position = "absolute";
    glow.fill(0); lit = 0;
    text = null; width = 0; spun = 0;
    if (geo.wall) { buildWall(geo, frame, shake); return; }
    if (geo.screen) { buildScreen(geo, frame, shake); return; }
    if (geo.pot) { buildHob(geo, frame, shake); return; }
    if (geo.cup) { buildCoffee(geo, frame, shake); return; }
    if (geo.shut) { buildShut(geo, frame, shake); return; }
    if (geo.store) { buildStore(geo, frame, shake); return; }
    if (geo.mat) { buildFloor(geo, frame, shake); return; }
    // A hair larger than the opening, so that its edge lies behind the machine's.
    const [x, y, w, h] = geo.window ? geo.window : [geo.glass.cx - geo.glass.r, geo.glass.cy - geo.glass.r * aspect, geo.glass.r * 2, geo.glass.r * 2 * aspect];
    const over = .004, shape = geo.window ? "flat" : "round";
    const hole = layer("div", "hole", `hole ${shape}`, shake);
    place(hole, x - over, y - over, w + 2 * over, h + 2 * over);
    L = { frame, shake, hole };
    const cloth = (name, size) => {
      const img = picture(name, "cloth", hole);
      Object.assign(img.style, { left: pct(.5 - size / 4), top: pct(.5 - size / 4), width: pct(size / 2), height: pct(size / 2) });
      return img;
    };
    if (dish) {
      const rack = layer("div", "rack", "rack", hole);
      picture("dishwasher-inside", "fill", rack);
      L.arms = ARMS.map((a) => { const arm = picture(a.name, "arm", rack); arm.style.top = pct(a.y - .03125); return arm; });
      picture("dishwasher-hubs", "fill", rack);
    } else if (bowl) {
      picture("cooker-inside", "bowl", hole);
      L.food = layer("div", "food", "food", hole);
      L.stew = picture("cooker-food", "fill cloth", L.food);
    } else if (oven) {
      picture("oven-inside", "oven-in", hole);
      L.food = picture("oven-dish", "dish", hole);
      L.embers = layer("div", "embers", "embers", hole); L.embers.innerHTML = embersHtml();
    } else if (kettle) {
      picture("kettle-inside", "bowl", hole);
      L.food = layer("div", "water", "water", hole);
      L.bubbles = layer("div", "bubbles", "bubbles", L.food); L.bubbles.innerHTML = bubblesHtml();
    } else if (tank) {
      picture("water-heater-inside", "fill", hole);
      L.tank = layer("div", "water", "water tank", hole);
      L.embers = layer("div", "embers", "embers", hole); L.embers.innerHTML = tankEmberHtml();
    } else if (printer) {
      picture("printer-inside", "chamber", hole);
      L.lift = layer("div", "lift", "lift", hole);
      Object.assign(picture("printer-bed", "bed", L.lift).style, PLACES.bed);
      L.print = picture("printer-print", "print", L.lift); Object.assign(L.print.style, PLACES.print);
      L.head = picture("printer-head", "head", hole); Object.assign(L.head.style, PLACES.head);
      grow();
    } else if (speaker) L.cone = picture("speaker-woofer", "fill cloth", hole);
    else {
      L.drum = picture("drum", "fill drum", hole);
      L.drumFast = picture("drum-fast", "fill drum", hole);
      L.pieces = [];
      GARMENTS.forEach((g, i) => { if (g.back) L.pieces[i] = cloth(g.name, g.size); });
      L.under = layer("i", "under", "under", hole);
      L.heap = cloth("laundry", HEAP.size);
      L.folds = FOLDS.map((f) => cloth(f.name, HEAP.size));
      GARMENTS.forEach((g, i) => { if (!g.back) L.pieces[i] = cloth(g.name, g.size); });
      L.ring = picture("laundry-spin", "fill cloth", hole);
      L.ringFast = picture("laundry-fast", "fill cloth", hole);
    }
    L.shade = layer("i", "shade", "fill shade", hole);
    if (dish) layer("i", "lamp", "fill lamp", hole);
    paint = null;
    // Neither water nor steam: nothing tells of them.
    const wet = !speaker && !bowl && !oven && !kettle && !tank && !printer;
    if (wet) L.live = layer("canvas", "live", "fill live", hole);
    // The rack's picture is square, the window is not.
    if (wet) paint = painter(L.live, dish ? "window" : "drum", dish ? ARMS.map((a) => .5 + (a.y - .5) * w / (h / aspect)) : []);
    if (kind === "washer") L.foam = FOAM.map((f, i) => {
      const img = picture("foam", "cloth", hole, `foam-${i}`);
      return place(img, .5 - f.w / 4, .5 - f.h / 4, f.w / 2, f.h / 2);
    });
    picture(`${kind}-closed`, "picture", shake, "body").addEventListener("load", () => { delete frame.dataset.waiting; });
    if (GEOMETRY[`${kind}-open`]) picture(`${kind}-open`, "picture open", shake, "open");
    L.lights = ["a", "b"].map((n) => place(layer("i", `light-${n}`, `light ${shape}`, shake), x, y, w, h));
    if (!speaker) L.glass = place(layer("canvas", "glass", `glass ${shape}`, shake), x, y, w, h);
    place(layer("i", "lip", `lip ${shape}`, shake), x, y, w, h);
    if (geo.display) L.standby = place(layer("i", "standby", "standby", shake), ...geo.display);
    if (geo.display) L.digits = place(layer("canvas", "digits", "digits", shake), ...geo.display);
    if (geo.spout) steamAt(shake, "spout", spoutBox(geo));
    L.pause = layer("i", "pause", "pause", hole);
    resize();
  }
  // The bed and what is printed of the print, by the percent.
  function grow() {
    const lift = liftOf(opts.machine), cut = cutOf(opts.machine);
    if (L.lift.style.transform !== lift) L.lift.style.transform = lift;
    if (L.print.style.clipPath !== cut) L.print.style.clipPath = cut;
  }
  function steamAt(parent, from, box) {
    L.steam = place(layer("div", "steam", "steam", parent), ...box);
    L.steam.dataset.from = from; L.steam.innerHTML = steamHtml();
  }
  // Seen from above, it lies on nothing. The glow lies under the pot: around it, as of the zone it stands on.
  function buildHob(geo, frame, shake) {
    frame.dataset.wall = "";
    L = { frame, shake };
    paint = null;
    picture("hob-closed", "picture", shake, "body").addEventListener("load", () => { delete frame.dataset.waiting; });
    L.lights = ["a", "b"].map((n) => place(layer("i", `light-${n}`, "light round", shake), ...geo.window));
    L.hole = L.food = place(picture("hob-pot", "", shake), ...geo.pot);
    steamAt(shake, "pot", geo.pot);
    L.standby = place(layer("i", "standby", "standby", shake), ...geo.display);
    L.digits = place(layer("canvas", "digits", "digits", shake), ...geo.display);
    resize();
  }
  // The cup stands in front of the machine, on its tray, only while it is on.
  function buildCoffee(geo, frame, shake) {
    L = { frame, shake };
    paint = null;
    picture(`${kind}-closed`, "picture", shake, "body").addEventListener("load", () => { delete frame.dataset.waiting; });
    L.lights = ["a", "b"].map((n) => place(layer("i", `light-${n}`, "light soft", shake), ...geo.window));
    L.hole = L.food = place(picture("coffee-cup", "", shake), ...geo.cup);
    steamAt(shake, "cup", cupSteam(geo));
    L.standby = place(layer("i", "standby", "standby", shake), ...geo.display);
    L.digits = place(layer("canvas", "digits", "digits", shake), ...geo.display);
    resize();
  }
  // Nothing is seen of what is in it: only its display tells that it works.
  function buildShut(geo, frame, shake) {
    L = { frame, shake };
    paint = null;
    picture(`${kind}-closed`, "picture", shake, "body").addEventListener("load", () => { delete frame.dataset.waiting; });
    L.lights = ["a", "b"].map((n) => place(layer("i", `light-${n}`, "light flat", shake), ...geo.window));
    L.hole = L.standby = place(layer("i", "standby", "standby", shake), ...geo.display);
    L.digits = place(layer("canvas", "digits", "digits", shake), ...geo.display);
    resize();
  }
  // How full it is stands behind the glass of its window.
  function buildStore(geo, frame, shake) {
    L = { frame, shake };
    paint = null;
    L.hole = place(layer("div", "hole", "hole flat", shake), ...geo.window);
    L.charge = layer("div", "charge", "charge", L.hole);
    picture("battery-closed", "picture", shake, "body").addEventListener("load", () => { delete frame.dataset.waiting; });
    L.lights = ["a", "b"].map((n) => place(layer("i", `light-${n}`, "light flat", shake), ...geo.window));
    L.standby = place(layer("i", "standby", "standby", shake), ...geo.display);
    L.digits = place(layer("canvas", "digits", "digits", shake), ...geo.display);
    resize();
  }
  // Seen from above like the hob, with the tiles left out over its cable. The glowing cable is a picture of its own, exactly over the cold one.
  function buildFloor(geo, frame, shake) {
    frame.dataset.wall = "";
    L = { frame, shake };
    paint = null;
    picture("floor-heating-closed", "picture", shake, "body").addEventListener("load", () => { delete frame.dataset.waiting; });
    L.lights = ["a", "b"].map((n) => place(layer("i", `light-${n}`, "light soft", shake), ...geo.window));
    L.hole = L.embers = layer("div", "embers", "embers cable", shake);
    picture("floor-heating-glow", "fill", L.embers);
    L.standby = place(layer("i", "standby", "standby", shake), ...geo.display);
    L.digits = place(layer("canvas", "digits", "digits", shake), ...geo.display);
    resize();
  }
  // Shut, and over it the same unit with its flap open; below the outlet the air: a soft plume and streaks that sink in it.
  function buildWall(geo, frame, shake) {
    frame.dataset.wall = "";
    const air = layer("div", "air", "air", shake);
    L = { frame, shake, hole: air };
    L.plume = layer("i", "plume", "fill plume", air);
    L.live = layer("canvas", "live", "fill live", air);
    // Air that dies down keeps its colour.
    paint = airPainter(L.live, () => L.plume.dataset.tone ?? toneOf(scene));
    picture(`${kind}-closed`, "picture", shake, "body").addEventListener("load", () => { delete frame.dataset.waiting; });
    L.flap = picture(`${kind}-open`, "picture", shake, "flap");
    L.lights = ["a", "b"].map((n) => place(layer("i", `light-${n}`, "light flat", shake), ...geo.window));
    L.standby = place(layer("i", "standby", "standby", shake), ...geo.display);
    L.digits = place(layer("canvas", "digits", "digits", shake), ...geo.display);
    resize();
  }

  // Behind its frame the screen: black glass, and over it the light of what is on.
  function buildScreen(geo, frame, shake) {
    frame.dataset.screen = "";
    const wall = layer("i", "wall", "wall", shake), hole = place(layer("div", "screen", "screen", shake), ...geo.window), scene = layer("div", "scene", "scene", hole);
    for (const tone of PATCHES) layer("i", `patch-${tone}`, "patch", scene).dataset.tone = tone;
    layer("i", "sheen", "sheen", hole);
    L = { frame, shake, hole, wall, scene };
    paint = null;
    picture(`${kind}-closed`, "picture", shake, "body").addEventListener("load", () => { delete frame.dataset.waiting; });
    L.lights = ["a", "b"].map((n) => place(layer("i", `light-${n}`, "light flat", shake), ...geo.window));
    resize();
  }

  // A picture of the machine itself is missing: name and state, written by the caller, are all there is, until
  // the state changes or the page is seen again; then it is tried once more.
  function fail() {
    failed = true;
    el.dataset.failed = "";
    root.replaceChildren();
    L = paint = null;
    clearTimeout(minute); clearTimeout(nap);
    rest();
  }

  // The parts that failed are tried once more, as the machine itself is.
  function retry() {
    const parts = lost;
    lost = []; noOpen = false;
    for (const { img, place, src } of parts) { place.replaceWith(img); img.src = src; }
  }

  // ---- Sizes. Without one (a hidden container, a host taken out of the page) the machine is at rest.

  function resize() {
    if (!L) return;
    const box = L.frame.offsetWidth, high = L.frame.offsetHeight;
    const was = sized;
    sized = box > 0 || !observer;
    if (!box) { if (was && !sized) rest(); return; }
    // Room for the open door: beside the machine if the host is wide enough, else the machine steps back.
    const open = GEOMETRY[`${kind}-open`];
    if (open) {
      const [left, , span] = open.box, all = span * high * 1.2, scale = Math.min(1, el.clientWidth * .96 / all);
      const middle = (left + span / 2) * high * 1.2 - high * .4 - box / 2;   // the open picture's middle, from the frame's
      el.style.setProperty("--open", `translateX(${(-middle * scale).toFixed(1)}px) scale(${scale.toFixed(4)})`);
    }
    if (box !== width) redraw(box, high);
    if (!was) { showDigits(); wake(); }
  }

  function redraw(box, high) {
    width = box;
    const dpr = globalThis.devicePixelRatio || 1, geo = GEOMETRY[`${kind}-closed`];
    const w = L.hole.clientWidth, h = L.hole.clientHeight;
    paint?.size(w * dpr * HALF, h * dpr * HALF);
    // A new size empties the canvas; a machine that stands paints no next frame.
    if (scene) paintNow();
    if (L.glass) {
      L.glass.width = Math.round(w * dpr); L.glass.height = Math.round(h * dpr);
      paintGlass(L.glass, geo.window ? "window" : "drum");
    }
    if (!L.digits) return;
    L.digits.width = Math.round(geo.display[2] * box * dpr); L.digits.height = Math.round(geo.display[3] * high * dpr);
    text = null;
    showDigits();
  }

  // ---- The display: only its digits, once a minute

  function showDigits() {
    clearTimeout(minute);
    if (!L?.digits || gone) return;
    const now = (opts.now ?? Date.now)(), time = displayText(opts.machine, now), next = time || (isLit(opts.machine) && opts.word) || "", left = countdown(opts.machine, now);
    const shownText = `${next}|${toneOf(scene)}`;
    el.toggleAttribute("data-lit", !next && isLit(opts.machine));
    if (shownText !== text) { text = shownText; paintDigits(L.digits, next, toneOf(scene) === "heat"); }
    if (time && !resting()) minute = setTimeout(showDigits, (left % 60000 || 60000) + 20);
  }

  // ---- State

  const resting = () => Boolean(document.hidden || opts.asleep || !sized);
  const wanted = () => (reduced?.matches || opts.motion === "still" || level === 2 ? "still" : level && opts.motion === "full" ? "calm" : opts.motion);

  const visible = () => (noOpen && kindOf(opts.machine) === kind ? { ...opts.machine, door: null } : opts.machine);

  // again: a new state is not needed to try lost pictures once more; losing: one was lost just now, so none is tried.
  function change(first, again = false, losing = false) {
    if (gone) return;
    if (lost.length && !losing && (again || sceneOf(visible()) !== scene)) retry();
    const seen = visible(), next = sceneOf(seen), motionNow = wanted(), full = loaded(seen) ? 1 : 0;
    if (failed && !again && next === scene && kindOf(seen) === kind) return;
    if (failed || kindOf(seen) !== kind) { build(); first = true; }
    el.dataset.size = opts.size;
    if (L?.charge) L.charge.style.height = `${seen.level ?? 0}%`;
    if (L?.lift) grow();
    const door = isOpen(seen);
    const middle = middleOf(GEOMETRY[`${kindOf(seen)}-closed`], blows(next)).toFixed(4), was = el.style.getPropertyValue("--mid");
    if (!first && !losing && !resting() && (door !== el.hasAttribute("data-open") || (was && was !== middle))) {
      el.toggleAttribute("data-turning", true);
      clearTimeout(turning);
      turning = setTimeout(() => el.toggleAttribute("data-turning", false), TURN);
    }
    el.toggleAttribute("data-open", door);
    el.style.setProperty("--mid", middle);
    el.toggleAttribute("data-asleep", Boolean(opts.asleep));
    if (first || next !== scene || motionNow !== motion || full !== loadTo) {
      clearTimeout(nap); nap = 0;
      const turned = !first && scene !== "paused" && moving(scene, motion);
      if (next === "paused" && scene !== "paused") {
        // What it was doing: seen just now, else what its phase says.
        held = turned ? scene : sceneOf({ ...opts.machine, state: "running" });
        heldTime = turned ? time : 0;
      }
      copy(from, shown);
      // The mark pulses in CSS: it leaves from where the pulse has it.
      const pulse = scene === "paused" && L?.pause ? globalThis.getComputedStyle?.(L.pause).opacity : "";
      if (pulse) from.pause = Number(pulse);
      loadFrom = load; loadTo = full; speedFrom = speed;
      // A machine already turning goes on turning, a paused one where it stopped; one at rest starts from rest.
      if (next !== scene || first) time = scene === "paused" && next === held ? heldTime : turned && next !== "anticrease" ? 800 : 0;
      scene = next; motion = motionNow;
      el.dataset.scene = scene; el.dataset.motion = motion;
      k = first || motion === "still" || resting() ? 1 : 0;
      aim();
      lastDrum = target.drum;
      light();
      if (L.plume && target.air) L.plume.dataset.tone = toneOf(scene);
      if (k === 1) speed = 0;
      show(true);
    }
    showDigits();
    if (self.wants()) wake(); else rest();
  }

  // The frame the scene is at. Paused: the machine as it was, its laundry fallen to the bottom.
  function aim() {
    if (scene !== "paused") { frameAt(scene, time, motion, target); return; }
    frameAt(held, 0, "still", target);
    frameAt(held, heldTime, motion, aside);
    target.water = aside.water; target.foam = aside.foam; target.mist = aside.mist; target.spray = 0; target.head = aside.head;
    frameAt("paused", 0, motion, aside);
    target.dim = aside.dim; target.glow = aside.glow; target.pause = aside.pause; target.drum = 0;
  }

  // A light of the same colour goes on burning; only another colour takes the other lamp.
  function light() {
    const tone = toneOf(scene);
    if (L.lights[lit].dataset.tone !== tone) {
      lit = 1 - lit;
      if (L.lights[lit].dataset.tone !== tone) { L.lights[lit].dataset.tone = tone; glow[lit] = 0; }
    }
    glowFrom[0] = glow[0]; glowFrom[1] = glow[1];
  }

  // ---- Showing: a style is written, and its text made, only when its numbers have changed

  const fade = (node, v) => {
    const now = v < .004 ? 0 : v > .996 ? 1 : v;
    if (node.shownAt === now) return;
    if (!node.shownAt !== !now || node.shownAt === undefined) node.style.visibility = now ? "visible" : "hidden";
    node.shownAt = now;
    node.style.opacity = now;
  };
  // Whether a, b, c, d differ from the node's last ones.
  const moved = (node, a, b = 0, c = 0, d = 0) => {
    const m = (node.movedTo ??= new Float64Array(4).fill(NaN));
    if (m[0] === a && m[1] === b && m[2] === c && m[3] === d) return false;
    m[0] = a; m[1] = b; m[2] = c; m[3] = d;
    return true;
  };
  const turn = (node, deg) => { if (moved(node, deg)) node.style.transform = `rotate(${deg.toFixed(2)}deg)`; };
  const move = (node, p, size) => {
    const s = p.squash, x = p.x / size * 100, y = (p.y / size + s * .22) * 100, deg = p.turn % 360;
    if (moved(node, x, y, s, deg)) node.style.transform = `translate(${x.toFixed(2)}%,${y.toFixed(2)}%) scale(${(1 + s * .6).toFixed(3)},${(1 - s).toFixed(3)}) rotate(${deg.toFixed(2)}deg)`;
  };

  function paintNow(now = -Infinity) {
    painted = now;
    if (!paint) return;
    fade(L.live, (motion !== "calm" || L.flap) && paint.draw(shown, flow, spun) ? 1 : 0);
  }

  function show(force, now = 0) {
    if (!L) return;
    blendFrame(shown, from, target, k);
    load = loadFrom + (loadTo - loadFrom) * k;
    const f = shown, l = f.laundry;
    if (L.drum) {
      const fast = Math.min(1, Math.max(0, (Math.abs(speed) - 300) / 250)), ring = l.ring * load, heap = (1 - l.ring) * load;
      const deg = angle % 360;
      turn(L.drum, deg); turn(L.drumFast, deg);
      fade(L.drumFast, fast);
      fade(L.heap, heap); fade(L.under, heap); move(L.heap, l, HEAP.size);
      for (let i = 0; i < FOLDS.length; i++) { fade(L.folds[i], heap); if (heap) move(L.folds[i], l.folds[i], HEAP.size); }
      for (let i = 0; i < GARMENTS.length; i++) { fade(L.pieces[i], heap); if (heap) move(L.pieces[i], l.pieces[i], GARMENTS[i].size); }
      turn(L.ring, deg); turn(L.ringFast, deg);
      fade(L.ring, ring * (1 - fast)); fade(L.ringFast, ring * fast);
      if (moved(L.shake, f.shake)) L.shake.style.transform = f.shake ? `translate(${f.shake.toFixed(2)}px,${(f.shake * -.4).toFixed(2)}px)` : "none";
    } else if (L.food) {
      fade(L.food, load); if (L.stew) turn(L.stew, angle % 360);
    } else if (L.head) {
      if (moved(L.head, f.head)) L.head.style.transform = headAt(f.head);
    } else if (L.cone) {
      if (moved(L.cone, f.cone)) L.cone.style.transform = `scale(${(1 + CONE * f.cone).toFixed(4)})`;
    } else if (L.flap) {
      fade(L.flap, f.air); fade(L.plume, f.air);
    } else if (L.scene) {
      fade(L.scene, f.screen); fade(L.wall, f.screen);
    } else if (L.arms) for (let i = 0; i < L.arms.length; i++) {
      const w = armWidth(i, spun);
      if (moved(L.arms[i], w)) L.arms[i].style.transform = `scaleX(${w.toFixed(3)})`;
    }
    if (L.foam) for (let i = 0; i < FOAM.length; i++) {
      const foam = FOAM[i], node = L.foam[i], seen = f.foam * Math.min(1, f.water * 3);
      fade(node, seen);
      if (!seen) continue;
      // It drifts to the lower side and rocks with the water.
      const x = foam.x + f.tilt * 1.1 + .07 * Math.sin(flow / 1900 + i * 2.2), y = waterLevel(f) + f.tilt * x + .012 * Math.sin(flow / 420 + i * 1.7);
      if (moved(node, x, y, f.tilt)) node.style.transform = `translate(${(x / foam.w * 100).toFixed(2)}%,${(y / foam.h * 100).toFixed(2)}%) rotate(${(f.tilt * 50).toFixed(2)}deg)${i % 2 ? " scaleX(-1)" : ""}`;
    }
    if (L.steam) fade(L.steam, f.steam);
    if (L.bubbles) fade(L.bubbles, f.steam);
    if (L.embers) fade(L.embers, f.ember);
    if (L.tank) fade(L.tank, filled(visible()) ? 1 : 0);
    if (L.shade) fade(L.shade, f.dim);
    if (L.pause) fade(L.pause, f.pause);
    for (let i = 0; i < 2; i++) {
      glow[i] = glowFrom[i] + ((i === lit ? target.glow : 0) - glowFrom[i]) * k;
      fade(L.lights[i], glow[i]);
    }
    if (force || now - painted >= PAINT) paintNow(now);
  }

  const self = {
    wants: () => !gone && !failed && !resting() && !nap && (k < 1 || moving(scene, motion)),
    step(dt, now) {
      time += dt;
      flow += dt; spun += dt * shown.spray;
      const blending = k < 1;
      k = Math.min(1, k + dt / BLEND);
      aim();
      const turned = target.drum - lastDrum;
      lastDrum = target.drum;
      // The drum keeps its angle; only its speed blends.
      const by = turned * k + speedFrom * dt / 1000 * (1 - k);
      angle += by;
      if (dt) speed = by * 1000 / dt;
      // The blend's last frame is painted, whatever the canvas's pace: it may be the last for long.
      show(blending && k === 1, now);
      const still = k === 1 && motion !== "still" ? stillFor(scene, time) : 0;
      if (still) nap = setTimeout(() => { nap = 0; time += still; wake(); }, still);
    },
    refresh: () => change(false),
    full: () => motion === "full" && self.wants(),
  };

  const onVisible = () => {
    if (failed && !document.hidden) { change(true, true); return; }
    if (lost.length && !document.hidden) change(false, true);
    if (resting()) rest(); else wake();
    showDigits();
  };
  const onReduced = () => change(false);
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  document.addEventListener("visibilitychange", onVisible);
  reduced?.addEventListener?.("change", onReduced);
  live.add(self);
  change(true);
  observer?.observe(el);

  return {
    update(next) {
      if (gone) return;
      opts = next;
      change(false);
    },
    destroy() {
      if (gone) return;
      gone = true;
      live.delete(self);
      rest();
      clearTimeout(minute); clearTimeout(nap); clearTimeout(turning);
      document.removeEventListener("visibilitychange", onVisible);
      reduced?.removeEventListener?.("change", onReduced);
      observer?.disconnect();
      root.replaceChildren();
      L = paint = null;
      el.remove();
    },
  };
}

function copy(out, f) {
  for (const key of ["drum", "shake", "tilt", "water", "foam", "mist", "glow", "spray", "dim", "pause", "cone", "air", "screen", "steam", "ember", "head"]) out[key] = f[key];
  const a = out.laundry, b = f.laundry;
  Object.assign(a, { x: b.x, y: b.y, turn: b.turn, squash: b.squash, ring: b.ring });
  a.pieces.forEach((p, i) => Object.assign(p, b.pieces[i]));
  a.folds.forEach((p, i) => Object.assign(p, b.folds[i]));
}
