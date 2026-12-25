// How a washer, a dryer and a dishwasher move: from a machine's state and phase to a scene, from a
// scene and its time to positions. Pure: no DOM, no clock.
//
// Lengths are radii of the opening, x to the right and y down from its centre; angles are degrees,
// clockwise. Laundry is a heap at the bottom and a few single garments: the drum carries a garment up
// its rising side, lets it go near the top, it falls in an arc, squashes as it lands and slides back.

export const SCENES = ["off", "offline", "ready", "delayed", "run", "wash", "rinse", "drain", "spin", "steam", "dry", "cool",
  "anticrease", "done", "paused", "error", "open", "spray"];

const RAMP = 0.8;                 // seconds to start turning and to stop
const LEG = 9, REST = 2;          // wash: one way, still, the other way, still
const PULSE = 2400;               // ms of the pause mark
const GRAVITY = 20;               // radii per second squared: a little lighter than real, easier to watch
const TWO_PI = Math.PI * 2, RAD = Math.PI / 180;

// Turns a minute of each turning scene, and the angle from the bottom at which a garment lets go.
const TURNS = {
  run: { rpm: 30, release: 112 }, wash: { rpm: 45, release: 128, bothWays: true }, rinse: { rpm: 45, release: 128, bothWays: true },
  drain: { rpm: 20, release: 88 }, steam: { rpm: 15, release: 78 }, dry: { rpm: 40, release: 124 }, cool: { rpm: 40, release: 124 },
  anticrease: { rpm: 60 / (4 - RAMP), release: 88, stop: 4, every: 20 }, spin: { rpm: 100, release: 0 },
};
// How dark it is inside (dim) and how strong the machine's own light is (glow).
const LIGHT = {
  off: [.62, 0], offline: [.7, 0], ready: [.42, .12], delayed: [.45, .1], run: [.16, .4], wash: [.12, .7], rinse: [.1, .7],
  drain: [.14, .6], spin: [.14, .6], steam: [.14, .6], dry: [.1, 1], cool: [.14, .5], anticrease: [.24, .3], done: [.14, .4],
  paused: [.36, .3], error: [.45, .8], open: [0, .25], spray: [.06, .8],
};
// The colour of that light, a name of APPLIANCE's tones in tokens.js.
const TONES = { wash: "water", rinse: "water", drain: "water", spin: "water", steam: "water", dry: "heat", cool: "heat", error: "alert" };
export const toneOf = (scene) => TONES[scene] ?? "light";

const PHASES = {
  washer: { prewash: "wash", wash: "wash", rinse: "rinse", drain: "drain", spin: "spin", steam: "steam", dry: "dry", cool: "cool", anticrease: "anticrease" },
  dryer: { steam: "steam", dry: "dry", cool: "cool", anticrease: "anticrease" },
};

// The scene of a machine. A door only counts when it does not run, and only where there is an open picture.
export function sceneOf(machine) {
  const { kind, state, phase, door } = machine;
  if (state === "offline" || state === "error") return state;
  if (state === "running") return kind === "dishwasher" ? "spray" : (PHASES[kind === "dryer" ? "dryer" : "washer"][phase] ?? "run");
  if (door === "open" && kind !== "dishwasher") return "open";
  if (state === "done") return phase === "anticrease" && kind !== "dishwasher" ? "anticrease" : "done";
  return ["ready", "delayed", "paused"].includes(state) ? state : "off";
}

export function moving(scene, motion) {
  if (motion === "still") return false;
  return scene in TURNS || (motion !== "calm" && (scene === "spray" || scene === "paused"));
}

// Whether laundry is shown: a machine that is off is taken for empty.
export const loaded = (machine) => machine.kind !== "dishwasher" && !["off", "offline"].includes(machine.state);

// The garments, as the pictures are called; the first ones lie behind the heap. `size` is the side of
// the square picture; rest: where it lies while nothing turns; r: how far out the drum carries it.
export const HEAP = { size: 1.5, x: 0, y: .34 };
export const GARMENTS = [
  { name: "garment-grey", back: true, size: .74, r: .6, rest: [.26, .02, 14] },
  { name: "garment-white", back: true, size: .7, r: .62, rest: [-.3, .04, -20] },
  { name: "garment-shirt", size: .72, r: .56, rest: [-.08, .2, 6] },
  { name: "garment-towel", size: .56, r: .6, rest: [.3, .44, -24] },
  { name: "garment-teal", size: .62, r: .58, rest: [-.34, .5, 10] },
];

// Foam floats on the water: two patches of the foam picture, x, width and height of each.
export const FOAM = [{ x: -.52, w: 1.4, h: .5 }, { x: .5, w: 1.35, h: .46 }];
// The water's level at the middle, in radii below the centre.
export const waterLevel = (frame) => 1.04 - .62 * frame.water;

const piece = () => ({ x: 0, y: 0, turn: 0, squash: 0 });
export const newFrame = () => ({
  drum: 0, laundry: { x: 0, y: 0, turn: 0, squash: 0, ring: false, pieces: GARMENTS.map(piece) },
  shake: 0, tilt: 0, water: 0, foam: 0, mist: 0, glow: 0, spray: 0, dim: 0, pause: 0,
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
  if (scene === "spin") return;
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
  const u = (way / speed / 1.7) % 1;
  const climb = u < .68 ? smooth(u / .68) : 1 - smooth((u - .68) / .32);
  l.x = HEAP.x - dir * lively * (.05 + .1 * climb);
  l.y = HEAP.y + lively * (.1 - .05 * climb);
  l.turn = dir * lively * (5 + 20 * climb);
  l.squash = lively * .05 * Math.sin(u * TWO_PI);
  out.tilt = dir * lively * (.09 + .05 * climb);
}

// The frame of a scene after ms: drum, laundry { x, y, turn, squash, ring, pieces }, tilt (the water's
// slope, positive: higher on the left), shake in px, the rest 0..1. `out` is filled and returned.
export function frameAt(scene, ms, motion, out = newFrame()) {
  const time = motion === "still" ? 0 : ms, l = out.laundry, full = motion !== "calm";
  out.drum = 0; out.shake = 0; out.tilt = 0; out.water = 0; out.foam = 0; out.mist = 0; out.spray = 0; out.pause = 0;
  [out.dim, out.glow] = LIGHT[scene];
  l.x = HEAP.x; l.y = HEAP.y; l.turn = 0; l.squash = 0; l.ring = scene === "spin";
  for (let i = 0; i < GARMENTS.length; i++) {
    const p = l.pieces[i], rest = GARMENTS[i].rest;
    p.x = rest[0]; p.y = rest[1]; p.turn = rest[2]; p.squash = 0;
  }
  if (scene in TURNS) turning(out, scene, time / 1000);
  if (scene === "spin") l.turn = out.drum;
  if (scene === "paused") out.pause = motion === "full" ? .7 + .3 * Math.cos(time / PULSE * TWO_PI) : 1;
  if (scene === "cool" && motion !== "still") out.glow = .12 + .88 * Math.exp(-time / 9000);
  if (!full) return out;
  if (scene === "wash" || scene === "rinse") out.water = 1;
  if (scene === "wash") out.foam = 1;
  if (scene === "drain") out.water = .06 + .94 * Math.exp(-time / 7000);
  if (scene === "steam") out.mist = 1;
  if (scene === "spray") { out.spray = 1; out.mist = .2; }
  if (scene === "spin" && motion !== "still") out.shake = .6 * Math.sin(time * .083) + .4 * Math.sin(time * .131);
  return out;
}

// out = a towards b by k; angles go the short way.
export function blendFrame(out, a, b, k) {
  for (const key of ["shake", "tilt", "water", "foam", "mist", "glow", "spray", "dim", "pause"]) out[key] = mix(a[key], b[key], k);
  out.drum = b.drum;
  const l = out.laundry, la = a.laundry, lb = b.laundry;
  l.ring = mix(+la.ring, +lb.ring, k);
  blendPiece(l, la, lb, k);
  for (let i = 0; i < l.pieces.length; i++) blendPiece(l.pieces[i], la.pieces[i], lb.pieces[i], k);
  return out;
}
function blendPiece(out, a, b, k) {
  const turn = b.turn - (1 - k) * wrap(b.turn - a.turn);
  out.x = mix(a.x, b.x, k); out.y = mix(a.y, b.y, k); out.squash = mix(a.squash, b.squash, k);
  out.turn = turn;
}
