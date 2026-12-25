// One washer, dryer or dishwasher as a picture that moves as it works: layered pictures, moved by
// transforms, and one small canvas for water, foam, mist and spray.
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
import { GEOMETRY } from "../art/appliances/geometry.js";
import { FOAM, GARMENTS, HEAP, blendFrame, frameAt, loaded, moving, newFrame, sceneOf, toneOf, waterLevel } from "../design/appliance-motion.js";
import { paintDigits, paintGlass, painter } from "../design/appliance-paint.js";
import { applianceCss } from "../design/tokens.js";

const BLEND = 500;                 // ms from one state to the next
const PAINT = 1000 / 30 - 3;       // ms between two paintings of the canvas, a little less than 30 a second
const HALF = .5;                   // the canvas's resolution
const SLOW_FPS = 20, SLOW_FOR = 5; // under so many frames a second, for so many seconds: calm

// As fontFace in design/tokens.js: the pictures carry this module's version, /local/ files are kept for a month.
export const pictureUrl = (name) => new URL(`../art/appliances/${name}.webp`, import.meta.url).href + new URL(import.meta.url).search;

// "h:mm" to the end while it runs, to the start while it waits, else nothing.
export function displayText(machine, now) {
  const to = machine.state === "running" ? machine.ends : machine.state === "delayed" ? machine.starts : null;
  if (!to) return "";
  const minutes = Math.max(0, Math.ceil((to.getTime() - now) / 60000));
  return Number.isFinite(minutes) ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}` : "";
}

// ---- The loop all machines share ----------------------------------------------------------------

const live = new Set();
let asked = 0, before = null, slow = false, slowFor = 0, counted = 0, countedFrom = 0;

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
function measure(now, gone) {
  if (slow) return;
  if (!gone || gone > 1000) { counted = 0; countedFrom = now; if (gone > 1000) slowFor = 0; return; }
  counted++;
  const span = now - countedFrom;
  if (span < 1000) return;
  slowFor = counted * 1000 / span < SLOW_FPS ? slowFor + 1 : 0;
  counted = 0; countedFrom = now;
  if (slowFor >= SLOW_FOR) { slow = true; for (const m of live) m.refresh(); }
}

// ---- One machine --------------------------------------------------------------------------------

const CSS = `
:host { ${applianceCss()} display: block; position: relative; width: 100%; height: 100%; container-type: size; pointer-events: none; }
img, canvas, i { position: absolute; display: block; margin: 0; }
.frame { position: absolute; left: 50%; bottom: 0; height: min(100cqh, 125cqw); aspect-ratio: 880 / 1100; margin-left: calc(min(100cqh, 125cqw) * -.4);
  transform-origin: 50% 96%; transition: transform .5s ease; }
.picture { left: 0; top: 0; width: 100%; height: 100%; }
.open { left: -50%; width: 150%; opacity: 0; }
.hole { position: absolute; overflow: hidden; background: var(--app-hole); transform: translateZ(0); }
.round, .round > canvas, .round > i { border-radius: 50%; }
.flat { border-radius: 2.4% / 2.8%; }
.fill { left: 0; top: 0; width: 100%; height: 100%; }
.inside { object-fit: cover; }
.cloth, .drum, canvas.live, .light, .shade, .shake { will-change: transform, opacity; }
.under { left: 6%; width: 88%; top: 58%; height: 44%; background: var(--app-under); }
.shade { background: var(--app-shade); }
.lip { box-shadow: var(--app-lip); }
.light, .glass, .lip { position: absolute; pointer-events: none; }
.pause { left: 50%; top: 50%; width: 13cqh; height: 13cqh; max-width: 40%; margin: -6.5cqh 0 0 -6.5cqh; border-radius: 50%; background: var(--app-mark-back); opacity: 0; will-change: opacity; }
.pause::before, .pause::after { content: ""; position: absolute; top: 28%; height: 44%; width: 11%; border-radius: 99px; background: var(--app-mark); }
.pause::before { left: 33%; } .pause::after { right: 33%; }
.standby { background: var(--app-standby); opacity: 0; transition: opacity .5s; }
.glass, .open { transition: opacity .5s ease; }
:host([data-scene="ready"]) .standby, :host([data-scene="delayed"]) .standby, :host([data-scene="done"]) .standby, :host([data-scene="open"]) .standby { opacity: .3; }
:host([data-scene="offline"]) .frame { filter: grayscale(1) contrast(.75); opacity: .82; }
:host([data-scene="open"]) .frame { transform: var(--open, none); }
:host([data-scene="open"]) .open { opacity: 1; }
:host([data-scene="open"]) .glass { opacity: 0; }
:host([data-motion="still"]) * { transition: none; }
`;
const TONES = ["water", "heat", "alert", "light"].map((t) => `.light[data-tone="${t}"] { background: var(--app-glow-${t}); box-shadow: var(--app-halo-${t}); }`).join("\n");

const kindOf = (machine) => (machine.kind === "dishwasher" ? "dishwasher" : machine.kind === "dryer" ? "dryer" : "washer");
const pct = (v) => `${+(v * 100).toFixed(3)}%`;
const place = (el, x, y, w, h) => { Object.assign(el.style, { left: pct(x), top: pct(y), width: pct(w), height: pct(h) }); return el; };

export function mountMachine(host, options) {
  const el = document.createElement("div"), root = el.attachShadow({ mode: "open" });
  el.setAttribute("aria-hidden", "true");
  host.append(el);
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  let opts = options, kind = null, L = null, paint = null, failed = false, gone = false;
  let scene = null, held = "run", heldTime = 0, motion = "still";
  // What is shown, where the blend began, where the scene is; and the frame before, for the drum's speed.
  const shown = newFrame(), from = newFrame(), target = newFrame(), aside = newFrame();
  // flow is the water's own time: it stands while the machine is paused.
  let time = 0, flow = 0, k = 1, angle = 0, speed = 0, speedFrom = 0, lastDrum = 0, load = 0, loadFrom = 0, loadTo = 0;
  let painted = -Infinity, text = null, minute = 0, width = 0;

  // ---- Building: once per kind of machine

  const layer = (tag, name, classes, parent) => {
    const node = document.createElement(tag);
    node.dataset.layer = name; node.className = classes;
    parent.append(node);
    return node;
  };
  const picture = (name, classes, parent, label = name) => {
    const img = layer("img", label, classes, parent);
    img.alt = ""; img.draggable = false; img.decoding = "async";
    img.addEventListener("error", () => (label === "body" ? fail() : img.remove()));
    img.src = pictureUrl(name);
    return img;
  };

  function build() {
    kind = kindOf(opts.machine);
    const geo = GEOMETRY[`${kind}-closed`], aspect = geo.w / geo.h, dish = kind === "dishwasher";
    const style = document.createElement("style");
    style.textContent = `${CSS}\n${TONES}`;
    const frame = document.createElement("div");
    frame.className = "frame";
    root.replaceChildren(style, frame);
    const shake = layer("div", "shake", "picture shake", frame);
    shake.style.position = "absolute";
    // A hair larger than the opening, so that its edge lies behind the machine's.
    const [x, y, w, h] = dish ? geo.window : [geo.glass.cx - geo.glass.r, geo.glass.cy - geo.glass.r * aspect, geo.glass.r * 2, geo.glass.r * 2 * aspect];
    const over = .004, shape = dish ? "flat" : "round";
    const hole = layer("div", "hole", `hole ${shape}`, shake);
    place(hole, x - over, y - over, w + 2 * over, h + 2 * over);
    L = { frame, shake, hole };
    const cloth = (name, size) => {
      const img = picture(name, "cloth", hole);
      Object.assign(img.style, { left: pct(.5 - size / 4), top: pct(.5 - size / 4), width: pct(size / 2), height: pct(size / 2) });
      return img;
    };
    if (dish) picture("dishwasher-inside", "fill inside", hole);
    else {
      L.drum = picture("drum", "fill drum", hole);
      L.drumFast = picture("drum-fast", "fill drum", hole);
      L.pieces = [];
      GARMENTS.forEach((g, i) => { if (g.back) L.pieces[i] = cloth(g.name, g.size); });
      L.under = layer("i", "under", "under", hole);
      L.heap = cloth("laundry", HEAP.size);
      GARMENTS.forEach((g, i) => { if (!g.back) L.pieces[i] = cloth(g.name, g.size); });
      L.ring = picture("laundry-spin", "fill cloth", hole);
      L.ringFast = picture("laundry-fast", "fill cloth", hole);
    }
    L.shade = layer("i", "shade", "fill shade", hole);
    L.live = kind === "dryer" ? null : layer("canvas", "live", "fill live", hole);
    paint = L.live && painter(L.live, dish ? "window" : "drum");
    if (kind === "washer") L.foam = FOAM.map((f, i) => {
      const img = picture("foam", "cloth", hole, `foam-${i}`);
      return place(img, .5 - f.w / 4, .5 - f.h / 4, f.w / 2, f.h / 2);
    });
    picture(`${kind}-closed`, "picture", shake, "body");
    if (GEOMETRY[`${kind}-open`]) picture(`${kind}-open`, "picture open", shake, "open");
    L.lights = ["a", "b"].map((n) => place(layer("i", `light-${n}`, `light ${shape}`, shake), x, y, w, h));
    L.glass = place(layer("canvas", "glass", `glass ${shape}`, shake), x, y, w, h);
    place(layer("i", "lip", `lip ${shape}`, shake), x, y, w, h);
    L.standby = place(layer("i", "standby", "standby", shake), ...geo.display);
    L.digits = place(layer("canvas", "digits", "digits", shake), ...geo.display);
    L.pause = layer("i", "pause", "pause", hole);
    L.last = new Map();
    text = null; width = 0;
    resize();
  }

  // A picture of the machine itself is missing: name and state, written by the caller, are all there is.
  function fail() {
    failed = true;
    el.dataset.failed = "";
    root.replaceChildren();
    L = paint = null;
    clearTimeout(minute);
    rest();
  }

  // ---- Sizes

  function resize() {
    if (!L) return;
    const box = L.frame.offsetWidth, high = L.frame.offsetHeight;
    if (!box) return;
    // Room for the open door: beside the machine if the host is wide enough, else the machine steps back.
    const open = GEOMETRY[`${kind}-open`];
    if (open) {
      const [left, , span] = open.box, all = span * high * 1.2, scale = Math.min(1, el.clientWidth * .96 / all);
      const middle = (left + span / 2) * high * 1.2 - high * .4 - box / 2;   // the open picture's middle, from the frame's
      el.style.setProperty("--open", `translateX(${(-middle * scale).toFixed(1)}px) scale(${scale.toFixed(4)})`);
    }
    if (box === width) return;
    width = box;
    const dpr = globalThis.devicePixelRatio || 1, geo = GEOMETRY[`${kind}-closed`];
    const w = L.hole.clientWidth, h = L.hole.clientHeight;
    paint?.size(w * dpr * HALF, h * dpr * HALF);
    painted = -Infinity;
    L.glass.width = Math.round(w * dpr); L.glass.height = Math.round(h * dpr);
    paintGlass(L.glass, kind === "dishwasher" ? "window" : "drum");
    L.digits.width = Math.round(geo.display[2] * box * dpr); L.digits.height = Math.round(geo.display[3] * high * dpr);
    text = null;
    showDigits();
  }

  // ---- The display: only its digits, once a minute

  function showDigits() {
    clearTimeout(minute);
    if (!L || gone) return;
    const now = (opts.now ?? Date.now)(), next = displayText(opts.machine, now);
    const shownText = `${next}|${toneOf(scene)}`;
    if (shownText !== text) { text = shownText; paintDigits(L.digits, next, toneOf(scene) === "heat"); }
    if (next && !resting()) minute = setTimeout(showDigits, 60000 - now % 60000 + 50);
  }

  // ---- State

  const standing = () => scene === "paused" && k === 1;
  const resting = () => Boolean(document.hidden || opts.asleep);
  const wanted = () => (reduced?.matches || opts.motion === "still" ? "still" : slow && opts.motion === "full" ? "calm" : opts.motion);

  function change(first) {
    if (failed || gone) return;
    if (kindOf(opts.machine) !== kind) { build(); first = true; }
    const next = sceneOf(opts.machine), move = wanted(), full = loaded(opts.machine) ? 1 : 0;
    el.dataset.size = opts.size;
    if (first || next !== scene || move !== motion || full !== loadTo) {
      const turned = !first && scene !== "paused" && moving(scene, motion);
      if (next === "paused" && scene !== "paused") {
        // What it was doing: seen just now, else what its phase says.
        held = turned ? scene : sceneOf({ ...opts.machine, state: "running" });
        heldTime = turned ? time : 0;
      }
      copy(from, shown);
      loadFrom = load; loadTo = full; speedFrom = speed;
      // A machine already turning goes on turning, a paused one where it stopped; one at rest starts from rest.
      if (next !== scene || first) time = scene === "paused" && next === held ? heldTime : turned && next !== "anticrease" ? 800 : 0;
      scene = next; motion = move;
      el.dataset.scene = scene; el.dataset.motion = motion;
      k = first || motion === "still" || resting() ? 1 : 0;
      aim();
      lastDrum = target.drum;
      if (L.live) L.live.style.display = motion === "calm" ? "none" : "";
      light(first);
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
    target.water = aside.water; target.foam = aside.foam; target.mist = aside.mist; target.spray = 0;
    frameAt("paused", time, motion, aside);
    target.dim = aside.dim; target.glow = aside.glow; target.pause = aside.pause; target.drum = 0;
  }

  let lit = 0;
  function light(first) {
    const tone = toneOf(scene);
    if (!first && L.lights[lit].dataset.tone === tone) return;
    lit = 1 - lit;
    L.lights[lit].dataset.tone = tone;
  }

  // ---- Showing

  const set = (node, prop, value) => {
    const key = `${node.dataset.layer}.${prop}`;
    if (L.last.get(key) === value) return;
    L.last.set(key, value);
    node.style[prop] = value;
  };
  const fade = (node, v) => {
    set(node, "opacity", v < .004 ? "0" : v > .996 ? "1" : v.toFixed(3));
    set(node, "visibility", v < .004 ? "hidden" : "visible");
  };
  const move = (node, p, size) => {
    const s = p.squash;
    set(node, "transform", `translate(${(p.x / size * 100).toFixed(2)}%,${((p.y / size + s * .22) * 100).toFixed(2)}%) scale(${(1 + s * .6).toFixed(3)},${(1 - s).toFixed(3)}) rotate(${(p.turn % 360).toFixed(2)}deg)`);
  };

  function show(force, now = 0) {
    if (!L) return;
    blendFrame(shown, from, target, k);
    load = loadFrom + (loadTo - loadFrom) * k;
    const f = shown, l = f.laundry;
    if (L.drum) {
      const fast = Math.min(1, Math.max(0, (Math.abs(speed) - 300) / 250)), ring = l.ring * load, heap = (1 - l.ring) * load;
      const turn = `rotate(${(angle % 360).toFixed(2)}deg)`;
      set(L.drum, "transform", turn); set(L.drumFast, "transform", turn);
      fade(L.drumFast, fast);
      fade(L.heap, heap); fade(L.under, heap); move(L.heap, l, HEAP.size);
      for (let i = 0; i < GARMENTS.length; i++) { fade(L.pieces[i], heap); if (heap) move(L.pieces[i], l.pieces[i], GARMENTS[i].size); }
      set(L.ring, "transform", turn); set(L.ringFast, "transform", turn);
      fade(L.ring, ring * (1 - fast)); fade(L.ringFast, ring * fast);
      set(L.shake, "transform", f.shake ? `translate(${f.shake.toFixed(2)}px,${(f.shake * -.4).toFixed(2)}px)` : "none");
    }
    if (L.foam) for (let i = 0; i < FOAM.length; i++) {
      const foam = FOAM[i], node = L.foam[i], seen = f.foam * Math.min(1, f.water * 3);
      fade(node, seen);
      if (!seen) continue;
      // It drifts to the lower side and rocks with the water.
      const x = foam.x + f.tilt * 1.1 + .07 * Math.sin(flow / 1900 + i * 2.2), y = waterLevel(f) + f.tilt * x + .012 * Math.sin(flow / 420 + i * 1.7);
      set(node, "transform", `translate(${(x / foam.w * 100).toFixed(2)}%,${(y / foam.h * 100).toFixed(2)}%) rotate(${(f.tilt * 50).toFixed(2)}deg)${i % 2 ? " scaleX(-1)" : ""}`);
    }
    fade(L.shade, f.dim);
    fade(L.pause, f.pause);
    fade(L.lights[lit], f.glow * (L.lights[1 - lit].dataset.tone ? k : 1));
    fade(L.lights[1 - lit], from.glow * (1 - k));
    if (paint && motion !== "calm" && (force || (now - painted >= PAINT && !standing()))) { painted = now; paint.draw(f, flow); }
  }

  const self = {
    wants: () => !gone && !failed && !resting() && (k < 1 || moving(scene, motion)),
    step(dt, now) {
      time += dt;
      if (!standing()) flow += dt;
      k = Math.min(1, k + dt / BLEND);
      aim();
      const turned = target.drum - lastDrum;
      lastDrum = target.drum;
      // The drum keeps its angle; only its speed blends.
      const by = turned * k + speedFrom * dt / 1000 * (1 - k);
      angle += by;
      if (dt) speed = by * 1000 / dt;
      show(k === 1 && !moving(scene, motion), now);
    },
    refresh: () => change(false),
  };

  const onVisible = () => { if (resting()) rest(); else wake(); showDigits(); };
  const onReduced = () => change(false);
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  document.addEventListener("visibilitychange", onVisible);
  reduced?.addEventListener?.("change", onReduced);
  observer?.observe(el);
  live.add(self);
  change(true);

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
      clearTimeout(minute);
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
  for (const key of ["drum", "shake", "tilt", "water", "foam", "mist", "glow", "spray", "dim", "pause"]) out[key] = f[key];
  const a = out.laundry, b = f.laundry;
  Object.assign(a, { x: b.x, y: b.y, turn: b.turn, squash: b.squash, ring: b.ring });
  a.pieces.forEach((p, i) => Object.assign(p, b.pieces[i]));
}
