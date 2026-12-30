// How a washer, a dryer and a dishwasher move: from a machine's state and phase to a scene, from a
// scene and its time to positions. Pure: no DOM, no clock.
//
// Lengths are radii of the opening, x to the right and y down from its centre; angles are degrees,
// clockwise. Laundry is a heap at the bottom and a few single garments: the drum carries a garment up
// its rising side, lets it go near the top, it falls in an arc, squashes as it lands and slides back.

export const SCENES = ["off", "offline", "ready", "on", "delayed", "run", "wash", "rinse", "drain", "spin", "steam", "dry", "cool",
  "anticrease", "done", "paused", "error", "open", "spray", "mist", "play", "quiet", "shut", "chill", "warm", "breeze", "screen", "black", "cook",
  "bake", "simmer", "boil", "brew", "hum", "rest", "coil", "heat", "store", "give", "plate", "print"];

const RAMP = 0.8;                 // seconds to start turning and to stop
const LEG = 9, REST = 2;          // wash: one way, still, the other way, still
const GRAVITY = 20;               // radii per second squared: a little lighter than real, easier to watch
const TWO_PI = Math.PI * 2, RAD = Math.PI / 180;

// Turns a minute of each turning scene, and the angle from the bottom at which a garment lets go.
const TURNS = {
  run: { rpm: 30, release: 112 }, wash: { rpm: 45, release: 128, bothWays: true }, rinse: { rpm: 45, release: 128, bothWays: true },
  drain: { rpm: 20, release: 88 }, steam: { rpm: 15, release: 78 }, dry: { rpm: 40, release: 124 }, cool: { rpm: 40, release: 124 },
  anticrease: { rpm: 60 / (4 - RAMP), release: 88, stop: 4, every: 20 }, spin: { rpm: 100, release: 0 },
  cook: { rpm: 7, release: 0 },
};
// How dark it is inside (dim) and how strong the machine's own light is (glow).
const LIGHT = {
  off: [.62, 0], offline: [.7, 0], ready: [.6, .12], on: [.04, .9], delayed: [.3, .4], run: [.16, .4], wash: [.12, .7], rinse: [.1, .7],
  drain: [.14, .6], spin: [.14, .6], steam: [.14, .6], dry: [.1, 1], cool: [.14, .5], anticrease: [.24, .3], done: [.14, .4],
  paused: [.36, .3], error: [.45, .8], open: [0, .25], spray: [.02, 1], mist: [.06, .9], play: [0, 0], quiet: [.22, 0],
  shut: [0, 0], chill: [0, .22], warm: [0, .26], breeze: [0, .12], screen: [0, 0], black: [0, 0], cook: [.04, .3],
  bake: [.03, .5], simmer: [0, .9], boil: [0, .5], brew: [0, .5], hum: [0, .9], rest: [0, 0], coil: [0, .3], heat: [0, .35],
  store: [0, 0], give: [0, 0], plate: [.08, .35], print: [.02, .3],
};
// The colour of that light, a name of APPLIANCE's tones in tokens.js.
const TONES = { wash: "water", rinse: "water", drain: "water", spin: "water", steam: "water", dry: "heat", cool: "heat", error: "alert", on: "on", spray: "lamp", mist: "lamp-warm", chill: "water", warm: "heat", plate: "heat", bake: "heat", simmer: "heat", boil: "water", brew: "heat", hum: "water", coil: "heat", heat: "heat" };
// What works in the kitchen, known by its power: that it works, not what it does.
const KITCHEN = { cooker: "cook", oven: "bake", hob: "simmer", kettle: "boil", coffee_machine: "brew" };
// What a thermostat switches in a bathroom: the cable in the floor, the water in its tank.
const HEATS = { floor_heating: "coil", water_heater: "heat" };
// A battery: it takes, or it gives.
const STORES = { charging: "store", discharging: "give", at_rest: "rest" };
// Steam, over a pot and out of a spout.
const STEAM = { simmer: .8, boil: 1, brew: .7 };
// The air conditioner's: what it does with the air that comes out of it.
const AIR = { off: "shut", cooling: "chill", drying: "chill", heating: "warm", fan: "breeze", auto: "breeze" };
export const blows = (scene) => ["chill", "warm", "breeze"].includes(scene);
export const toneOf = (scene) => TONES[scene] ?? "light";

const PHASES = {
  washer: { prewash: "wash", wash: "wash", rinse: "rinse", drain: "drain", spin: "spin", steam: "steam", dry: "dry", cool: "cool", anticrease: "anticrease" },
  dryer: { steam: "steam", dry: "dry", cool: "cool", anticrease: "anticrease" },
};

// Whether the open picture is shown: only for a machine that is known not to run, and for one
// that has such a picture.
const OPENS = ["washer", "dryer", "washer_dryer"];
export const isOpen = ({ kind, state, door }) => door === "open" && OPENS.includes(kind) && state !== "running" && state !== "offline";

// The scene of a machine. A fault keeps its own light, whether the door is open or not.
// Whether the machine's display is lit: it is switched on, as far as is known. One that is done may have switched itself off.
export const isLit = ({ state, powered }) => (state === "offline" ? false : typeof powered === "boolean" ? powered : ["delayed", "running", "paused", "done", "chilling", "warming", "charging", "discharging", "at_rest"].includes(state));

export function sceneOf(machine) {
  const { kind, state, phase } = machine;
  if (state === "offline" || state === "error") return state;
  if (kind === "air_conditioner") return AIR[state] ?? "shut";
  if (kind === "tv") return state === "showing" ? "screen" : "black";
  if (kind === "speaker") return state === "playing" ? "play" : "quiet";
  if (Object.hasOwn(HEATS, kind)) return state === "warming" ? HEATS[kind] : state === "at_rest" ? "rest" : "off";
  if (kind === "battery") return STORES[state] ?? "off";
  if (kind === "fridge") return state === "chilling" ? "hum" : state === "at_rest" ? "rest" : "off";
  if (state === "running" && Object.hasOwn(KITCHEN, kind)) return KITCHEN[kind];
  if (state === "running" && kind === "printer_3d") return phase === "prepare" ? "plate" : "print";
  if (state === "running") return kind === "dishwasher" ? (phase === "dry" ? "mist" : "spray") : (PHASES[kind === "dryer" ? "dryer" : "washer"][phase] ?? "run");
  if (isOpen(machine)) return "open";
  if (state === "ready" && machine.powered === true) return "on";
  if (state === "done") return phase === "anticrease" && kind !== "dishwasher" ? "anticrease" : "done";
  return ["ready", "delayed", "paused"].includes(state) ? state : "off";
}

export function moving(scene, motion) {
  if (motion === "still") return false;
  return scene in TURNS || scene === "play" || scene === "print" || (motion !== "calm" && (scene === "spray" || scene === "mist" || blows(scene)));
}

// How long a scene that moves stands still from this moment on, in ms: anticrease between two turns.
export function stillFor(scene, ms) {
  const { stop, every } = TURNS[scene] ?? {};
  const at = every ? ms % (every * 1000) : 0;
  return at >= stop * 1000 ? every * 1000 - at : 0;
}

// Whether laundry is shown. Off and ready are taken for empty; after a fault only what a run left in it.
export const loaded = ({ kind, state, since }) =>
  kind !== "dishwasher" && (state === "error" ? Boolean(since) : ["delayed", "running", "paused", "done"].includes(state));

// A 3D printer: how low the bed stands and how much of the print there is, both 0..1. Between two prints the bed is down and empty. A print
// whose percent nobody tells is shown half done, as a washer is shown with laundry.
export function grown(machine) {
  if (sceneOf(machine) === "plate") return { bed: 0, print: 0 };
  // After a fault the run is closed, but what was printed still stands there.
  if (!loaded(machine) && !(machine.state === "error" && machine.print?.percent != null)) return { bed: 1, print: 0 };
  const done = machine.state === "done" ? 1 : clamp((machine.print?.percent ?? 50) / 100);
  return { bed: done, print: done };
}
// Its head over the print, -1..1 of the way it goes: strokes of uneven length, as a layer has them. Beside the print it waits.
const ASIDE = 2.05;
const stroke = (s) => Math.sin(s * 2.3) * (.72 + .28 * Math.sin(s * .61));

// A tank is always full, whether it heats or not; of one out of reach nothing is claimed.
export const filled = ({ kind, state }) => kind === "water_heater" && state !== "offline";

// The garments, as the pictures are called; the first ones lie behind the heap. `size` is the side of
// the square picture; rest: where it lies while nothing turns; r: how far out the drum carries it.
export const HEAP = { size: 1.5, x: 0, y: .34 };
// Parts of the same picture that lie on the heap where they are in it, and move a little on their own:
// `lag` in cycles behind it, how far they lean and slide, how much they give.
export const FOLDS = [
  { name: "laundry-top", lag: .14, slide: .19, lean: 26, sink: .06, give: .13 },
  { name: "laundry-front", lag: -.09, slide: .05, lean: 8, sink: .02, give: .09 },
];
const BASE = { lag: 0, slide: .09, lean: 16, sink: .04, give: .05 };
export const GARMENTS = [
  { name: "garment-grey", back: true, size: .74, r: .6, rest: [.26, .02, 14] },
  { name: "garment-white", back: true, size: .7, r: .62, rest: [-.3, .04, -20] },
  { name: "garment-shirt", size: .72, r: .56, rest: [-.08, .2, 6] },
  { name: "garment-towel", size: .56, r: .6, rest: [.3, .44, -24] },
  { name: "garment-teal", size: .62, r: .58, rest: [-.34, .5, 10] },
];

// The dishwasher's arms: how wide each looks from the side as it turns, and where it is in its turn, in radians.
const ARM_SPEED = [3.1, -2.6];
export const armAngle = (arm, ms) => ms / 1000 * ARM_SPEED[arm];
export const armWidth = (arm, ms) => Math.hypot(Math.cos(armAngle(arm, ms)), .1);

// Foam floats on the water: two patches of the foam picture, x, width and height of each.
export const FOAM = [{ x: -.52, w: 1.4, h: .5 }, { x: .5, w: 1.35, h: .46 }];
// The water's level at the middle, in radii below the centre.
export const waterLevel = (frame) => 1.04 - .62 * frame.water;

const piece = () => ({ x: 0, y: 0, turn: 0, squash: 0 });
export const newFrame = () => ({
  drum: 0, laundry: { x: 0, y: 0, turn: 0, squash: 0, ring: false, pieces: GARMENTS.map(piece), folds: FOLDS.map(piece) },
  shake: 0, tilt: 0, water: 0, foam: 0, mist: 0, glow: 0, spray: 0, dim: 0, pause: 0, cone: 0, air: 0, screen: 0, steam: 0, ember: 0, head: 0,
});

const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => { const c = clamp(v); return c * c * (3 - 2 * c); };
const mix = (a, b, k) => a + (b - a) * k;
const wrap = (deg) => deg - 360 * Math.round(deg / 360);
const chance = (n, i) => { const v = Math.sin(n * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); };

// Degrees turned after t seconds at `speed`, starting from rest and stopping at `stop`.
function travelled(t, speed, stop) {
  if (t <= 0) return 0;
  if (t < RAMP) return speed * t * t / (2 * RAMP);
  if (t <= stop - RAMP) return speed * (t - RAMP / 2);
  if (t < stop) return speed * (stop - RAMP) - speed * (stop - t) ** 2 / (2 * RAMP);
  return speed * (stop - RAMP);
}

// One garment after `time` seconds at full speed, into `out` (x, y, turn, squash), seen for a clockwise drum.
const START = -20;                // degrees from the bottom where the drum takes it along
function tumble(out, i, time, speed, release) {
  const g = GARMENTS[i], w = speed * RAD;
  const highest = release + 12;
  const cycle = (highest - START) / speed + .72 + .16 * i;
  const at = time / cycle + i * .37;
  const n = Math.floor(at), t = (at - n) * cycle;
  const letGo = highest - 26 * chance(n, i);
  const lift = (letGo - START) / speed;
  const from = 200 * n + 70 * chance(n, i + 9), to = 200 * (n + 1) + 70 * chance(n + 1, i + 9);
  const x0 = -g.r * Math.sin(letGo * RAD), y0 = g.r * Math.cos(letGo * RAD);
  const vx = -g.r * w * Math.cos(letGo * RAD), vy = -g.r * w * Math.sin(letGo * RAD);
  const floor = Math.max(y0 + .02, .5);
  const fall = (-vy + Math.sqrt(vy * vy + 2 * GRAVITY * (floor - y0))) / GRAVITY;
  const startX = -g.r * Math.sin(START * RAD), startY = g.r * Math.cos(START * RAD);
  out.squash = 0;
  if (t < lift) {
    const a = (START + t * speed) * RAD;
    out.x = -g.r * Math.sin(a); out.y = g.r * Math.cos(a);
    out.turn = from + t * speed;
  } else {
    const k = (t - lift) / (cycle - lift);
    const f = Math.min(t - lift, fall);
    out.turn = mix(from + letGo - START, to, 1 - (1 - k) * (1 - k));
    out.x = x0 + vx * f; out.y = y0 + vy * f + GRAVITY * f * f / 2;
    const r = Math.hypot(out.x, out.y);
    if (r > .72) { out.x *= .72 / r; out.y *= .72 / r; }
    const landed = t - lift - fall;
    if (landed < 0) out.squash = -.1 * smooth(f / fall);
    else {
      const slide = smooth(landed / (cycle - lift - fall));
      out.x = mix(out.x, startX, slide); out.y = mix(out.y, startY, slide);
      // From stretched by the fall to flat, and back.
      out.squash = landed < .06 ? mix(-.1, .24, landed / .06) : .24 * Math.exp(-(landed - .06) * 7) * (1 - slide);
    }
  }
}

const scratch = piece();
function turning(out, scene, seconds) {
  const { rpm, release, bothWays, stop = Infinity, every = Infinity } = TURNS[scene];
  const speed = rpm * 6;
  let t = seconds, dir = 1, end = stop, base = 0;
  if (bothWays) {
    t = seconds % (2 * (LEG + REST));
    end = LEG;
    if (t >= LEG + REST) { dir = -1; t -= LEG + REST; base = speed * (LEG - RAMP); }
  } else if (every < Infinity) {
    const n = Math.floor(seconds / every);
    t = seconds - n * every;
    base = n * speed * (stop - RAMP);
  }
  const way = travelled(t, speed, end);
  out.drum = base + dir * way;
  if (scene === "spin" || scene === "cook") return;
  const up = smooth(t / RAMP), down = end === Infinity ? 1 : smooth((end - t) / RAMP);
  const lively = up * down;
  const total = end === Infinity ? 0 : speed * (end - RAMP);
  const l = out.laundry;
  for (let i = 0; i < GARMENTS.length; i++) {
    const [rx, ry, rt] = GARMENTS[i].rest, p = l.pieces[i];
    // A garment comes to lie the way it rests: the way there from its first and its last angle.
    tumble(scratch, i, 0, speed, release);
    let settle = (1 - up) * wrap(rt - dir * scratch.turn);
    if (total) { tumble(scratch, i, total / speed, speed, release); settle += (1 - down) * wrap(rt - dir * scratch.turn); }
    tumble(p, i, way / speed, speed, release);
    p.x = mix(rx, dir * p.x, lively); p.y = mix(ry, p.y, lively);
    p.turn = dir * p.turn + settle; p.squash *= lively;
  }
  // The heap leans on the rising side, climbs a little and slumps back.
  const at = way / speed / 1.7;
  lean(l, BASE, at, dir, lively);
  for (let i = 0; i < FOLDS.length; i++) lean(l.folds[i], FOLDS[i], at, dir, lively);
  out.tilt = dir * lively * (.09 + .05 * climb(at));
}
function climb(at) {
  const u = at - Math.floor(at);
  return u < .68 ? smooth(u / .68) : 1 - smooth((u - .68) / .32);
}
function lean(out, part, at, dir, lively) {
  const c = climb(at - part.lag);
  out.x = HEAP.x - dir * lively * (.05 + part.slide * c);
  out.y = HEAP.y + lively * (.1 - part.sink * c);
  out.turn = dir * lively * (5 + part.lean * c);
  out.squash = lively * part.give * Math.sin((at - part.lag) * TWO_PI);
}

// How far a loudspeaker's cone stands out, about 0..1: a beat that dies away, and a softer one between two. It is not the
// music's own: Home Assistant does not know that.
function beat(s) {
  const at = s / .62, n = Math.floor(at), t = at - n, soft = (t + .5) % 1;
  return smooth(t / .06) * Math.exp(-5 * t) + .35 * smooth(soft / .06) * Math.exp(-6 * soft) * (.6 + .4 * chance(n, 3));
}

// The frame of a scene after ms: drum, laundry { x, y, turn, squash, ring, pieces }, tilt (the water's
// slope, positive: higher on the left), shake in px, the rest 0..1. `out` is filled and returned.
export function frameAt(scene, ms, motion, out = newFrame()) {
  const time = motion === "still" ? 0 : ms, l = out.laundry, full = motion !== "calm";
  out.drum = 0; out.shake = 0; out.tilt = 0; out.water = 0; out.foam = 0; out.mist = 0; out.spray = 0; out.pause = 0; out.cone = 0; out.air = blows(scene) ? 1 : 0; out.screen = scene === "screen" ? 1 : 0; out.steam = STEAM[scene] ?? 0; out.ember = ["bake", "coil", "heat"].includes(scene) ? 1 : 0;
  out.head = scene === "print" ? stroke(time / (full ? 1000 : 2000)) : ASIDE;
  [out.dim, out.glow] = LIGHT[scene];
  l.x = HEAP.x; l.y = HEAP.y; l.turn = 0; l.squash = 0; l.ring = scene === "spin";
  for (let i = 0; i < GARMENTS.length; i++) {
    const p = l.pieces[i], rest = GARMENTS[i].rest;
    p.x = rest[0]; p.y = rest[1]; p.turn = rest[2]; p.squash = 0;
  }
  for (let i = 0; i < FOLDS.length; i++) {
    const p = l.folds[i];
    p.x = HEAP.x; p.y = HEAP.y; p.turn = 0; p.squash = 0;
  }
  if (scene in TURNS) turning(out, scene, time / 1000);
  if (scene === "paused") out.pause = 1;
  if (scene === "play" && motion !== "still") out.cone = beat(time / 1000) * (full ? 1 : .5);
  if (scene === "cool" && motion !== "still") out.glow = .12 + .88 * Math.exp(-time / 9000);
  if (!full) return out;
  if (scene === "wash" || scene === "rinse") out.water = 1;
  if (scene === "wash") out.foam = 1;
  if (scene === "drain") out.water = .06 + .94 * Math.exp(-time / 7000);
  if (scene === "steam") out.mist = 1;
  if (scene === "mist") out.mist = .8;
  if (scene === "spray") { out.spray = 1; out.mist = .2; }
  if (scene === "spin" && motion !== "still") out.shake = .6 * Math.sin(time * .083) + .4 * Math.sin(time * .131);
  return out;
}

// out = a towards b by k; angles go the short way.
export function blendFrame(out, a, b, k) {
  for (const key of ["shake", "tilt", "water", "foam", "mist", "glow", "spray", "dim", "pause", "cone", "air", "screen", "steam", "ember", "head"]) out[key] = mix(a[key], b[key], k);
  out.drum = b.drum;
  const l = out.laundry, la = a.laundry, lb = b.laundry;
  l.ring = mix(+la.ring, +lb.ring, k);
  blendPiece(l, la, lb, k);
  for (let i = 0; i < l.pieces.length; i++) blendPiece(l.pieces[i], la.pieces[i], lb.pieces[i], k);
  for (let i = 0; i < l.folds.length; i++) blendPiece(l.folds[i], la.folds[i], lb.folds[i], k);
  return out;
}
function blendPiece(out, a, b, k) {
  const turn = b.turn - (1 - k) * wrap(b.turn - a.turn);
  out.x = mix(a.x, b.x, k); out.y = mix(a.y, b.y, k); out.squash = mix(a.squash, b.squash, k);
  out.turn = turn;
}
