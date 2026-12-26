// What is drawn, not pictured, on a machine: water, mist, drops and the dishwasher's jets on one small
// canvas in its opening, the reflection on its glass and the digits on its display. Colours: APPLIANCE.
//
// The moving canvas is cheap on purpose: gradients and sprites are made once per size, a frame only fills a few
// paths and copies sprites. Lengths in the opening are its half width (R) and x, y from its centre.
import { armAngle, waterLevel } from "./appliance-motion.js";
import { APPLIANCE } from "./tokens.js";

const ink = (name, a) => `rgba(${APPLIANCE[name]},${a})`;
const TWO_PI = Math.PI * 2;
const STEPS = 18;

const sheet = (w, h) => {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
};

// ---- Sprites ------------------------------------------------------------------------------------

function blobSprite(size, name) {
  const c = sheet(size, size), g = c.getContext("2d"), r = size / 2;
  const fill = g.createRadialGradient(r, r, 0, r, r, r);
  for (const [at, a] of [[0, .5], [.35, .3], [.7, .09], [1, 0]]) fill.addColorStop(at, ink(name, a));
  g.fillStyle = fill; g.fillRect(0, 0, size, size);
  return c;
}

// A jet: narrow and bright at the nozzle (bottom), wide and gone at the top.
function jetSprite(w, h) {
  const c = sheet(w, h), g = c.getContext("2d");
  const fill = g.createLinearGradient(0, h, 0, 0);
  for (const [at, a] of [[0, 1], [.15, .85], [.55, .45], [1, 0]]) fill.addColorStop(at, ink("shine", a));
  g.fillStyle = fill;
  for (const wide of [1, .55, .22]) {
    g.globalAlpha = .8;
    g.beginPath();
    g.moveTo(w / 2 - w * .05, h); g.lineTo(w / 2 - w * wide / 2, 0); g.lineTo(w / 2 + w * wide / 2, 0); g.lineTo(w / 2 + w * .05, h);
    g.fill();
  }
  return c;
}

// A drop on the glass: a dark upper edge, a light lower one and a spark, as a lens shows it.
function dropSprite(size) {
  const c = sheet(size, size * 1.35), g = c.getContext("2d"), w = c.width, h = c.height;
  const fill = g.createLinearGradient(0, 0, 0, h);
  fill.addColorStop(0, ink("dark", .75)); fill.addColorStop(.5, ink("light", .18)); fill.addColorStop(1, ink("shine", .95));
  g.fillStyle = fill;
  g.beginPath(); g.ellipse(w / 2, h / 2, w * .42, h * .44, 0, 0, TWO_PI); g.fill();
  g.fillStyle = ink("shine", .95);
  g.beginPath(); g.ellipse(w * .37, h * .3, w * .1, h * .09, 0, 0, TWO_PI); g.fill();
  return c;
}

// ---- The opening's canvas -----------------------------------------------------------------------

// kind "drum" or "window"; arms: how far down each spray arm is, a fraction of the height. draw(frame, ms, turned) paints one frame, frame as appliance-motion's, turned the time in
// ms the spray arms have run; it says whether there was anything to paint.
export function painter(canvas, kind, arms = []) {
  const g = canvas.getContext?.("2d") ?? null;
  let W = 0, H = 0, R = 0, water = null, sprites = null, last = 0, blank = true;
  // Drops on the glass: x, y, size, speed, wait; and splashes: x, y, vx, vy, life.
  const DROPS = kind === "window" ? 26 : 12, SPLASH = 20;
  const drops = new Float32Array(DROPS * 5), splash = new Float32Array(SPLASH * 5);
  const wet = new Uint8Array(8);
  let nextSplash = 0;
  const newDrop = (i, anywhere) => {
    const o = i * 5, spread = kind === "window" ? .97 : .62;
    drops[o] = (Math.random() * 2 - 1) * spread;
    drops[o + 1] = kind === "window" ? (anywhere ? Math.random() * 2 - 1 : -1 + Math.random() * .5) : (anywhere ? Math.random() * 1.1 - .65 : -.65 + Math.random() * .4);
    drops[o + 2] = .55 + Math.random() * .75;
    drops[o + 3] = 0;
    drops[o + 4] = Math.random() * 4;
  };
  for (let i = 0; i < DROPS; i++) newDrop(i, true);

  function size(w, h) {
    w = Math.round(w); h = Math.round(h);
    if (!g || (w === W && h === H) || w < 2 || h < 2) return;
    W = canvas.width = w; H = canvas.height = h; R = W / 2; blank = true;
    water = g.createLinearGradient(0, H * .6, 0, H);
    water.addColorStop(0, ink("waterTop", .26)); water.addColorStop(.3, ink("waterDeep", .36)); water.addColorStop(1, ink("waterDeep", .66));
    sprites = { blob: blobSprite(Math.max(24, R * 1.1), "light"), drop: dropSprite(Math.max(4, R * .075)), jet: jetSprite(Math.max(6, R * .2), H * .48) };
  }

  // The surface's height at x (radii): tilted by the drum, with two waves running over it.
  let level = 0, slope = 0, swell = 0, clock = 0;
  const surface = (x) => level + slope * x + swell * (Math.sin(x * 5.2 + clock * 5.1) * .6 + Math.sin(x * 9.7 - clock * 7.3) * .4);

  function drawWater(frame, dt) {
    clock += dt;
    level = waterLevel(frame);
    slope = frame.tilt;
    swell = .012 + .16 * Math.abs(frame.tilt);
    const back = -.045 - .3 * Math.abs(frame.tilt);
    // The far edge of the surface, then the near one: between them one looks onto the water.
    g.fillStyle = ink("waterTop", .2);
    g.beginPath();
    for (let i = 0; i <= STEPS; i++) { const x = i / STEPS * 2 - 1; g.lineTo((x + 1) * R, H / 2 + (surface(x * .9 + .3) + back * (1 - x * x)) * R); }
    for (let i = STEPS; i >= 0; i--) { const x = i / STEPS * 2 - 1; g.lineTo((x + 1) * R, H / 2 + surface(x) * R); }
    g.fill();
    g.fillStyle = water;
    g.beginPath();
    for (let i = 0; i <= STEPS; i++) { const x = i / STEPS * 2 - 1; g.lineTo((x + 1) * R, H / 2 + surface(x) * R); }
    g.lineTo(W, H); g.lineTo(0, H);
    g.fill();
    // The lit line where water meets glass.
    for (const [width, name, a] of LINE) {
      g.strokeStyle = ink(name, a * Math.min(1, frame.water * 3)); g.lineWidth = Math.max(.7, R * width);
      g.beginPath();
      for (let i = 0; i <= STEPS; i++) { const x = i / STEPS * 2 - 1; g.lineTo((x + 1) * R, H / 2 + surface(x) * R); }
      g.stroke();
    }
  }

  // Garments that fall into the water throw it up.
  function splashes(frame, dt) {
    const pieces = frame.laundry.pieces;
    for (let i = 0; i < pieces.length; i++) {
      const inWater = pieces[i].y > .36 ? 1 : 0;
      if (inWater && !wet[i] && pieces[i].squash < 0) {
        for (let k = 0; k < 5; k++) {
          const o = nextSplash * 5; nextSplash = (nextSplash + 1) % SPLASH;
          splash[o] = pieces[i].x + (Math.random() - .5) * .3; splash[o + 1] = level - .02;
          splash[o + 2] = (Math.random() - .5) * 1.5; splash[o + 3] = -1.2 - Math.random() * 1.5; splash[o + 4] = 1;
        }
      }
      wet[i] = inWater;
    }
    const s = sprites.drop;
    for (let i = 0; i < SPLASH; i++) {
      const o = i * 5;
      if (splash[o + 4] <= 0) continue;
      splash[o + 3] += 9 * dt; splash[o] += splash[o + 2] * dt; splash[o + 1] += splash[o + 3] * dt; splash[o + 4] -= dt * 1.6;
      if (splash[o + 1] > level) { splash[o + 4] = 0; continue; }
      g.globalAlpha = Math.max(0, Math.min(1, splash[o + 4] * 1.4)) * frame.water;
      g.drawImage(s, (splash[o] + 1) * R - s.width / 2, H / 2 + splash[o + 1] * R - s.height / 2);
    }
    g.globalAlpha = 1;
  }

  // Drops cling to the glass, let go, run down with a tail, stop, run on.
  function drawDrops(alpha, dt, floor) {
    const s = sprites.drop, half = H / W;
    for (let i = 0; i < DROPS; i++) {
      const o = i * 5;
      drops[o + 4] -= dt;
      if (drops[o + 4] < 0) {
        if (drops[o + 3] > 0) { drops[o + 3] = 0; drops[o + 4] = .3 + Math.random() * 2.4; } else { drops[o + 3] = .25 + Math.random() * .7; drops[o + 4] = .2 + Math.random() * .6; }
      }
      drops[o + 1] += drops[o + 3] * dt;
      if (drops[o + 1] > floor) newDrop(i, false);
      const w = s.width * drops[o + 2], h = s.height * drops[o + 2] * (1 + drops[o + 3] * .5);
      const x = (drops[o] + 1) * R, y = H / 2 + drops[o + 1] * half * R;
      g.globalAlpha = alpha;
      if (drops[o + 3] > 0) {
        g.fillStyle = TAIL;
        g.fillRect(x - w * .1, y - h * 2.6, w * .2, h * 2.4);
      }
      g.drawImage(s, x - w / 2, y - h / 2, w, h);
    }
    g.globalAlpha = 1;
  }

  function drawMist(alpha, ms) {
    const s = sprites.blob, t = ms / 1000;
    for (let i = 0; i < 7; i++) {
      const k = 1.1 + .35 * (i % 3), w = s.width * k * 1.25, h = s.height * k;
      const x = Math.sin(t * (.11 + .023 * i) + i * 2.4) * .7, y = Math.cos(t * (.09 + .017 * i) + i * 1.7) * .55;
      g.globalAlpha = alpha * (.5 + .25 * Math.sin(t * .37 + i * 1.3));
      g.drawImage(s, (x + 1) * R - w / 2, H / 2 + y * H / 2 - h / 2, w, h);
    }
    g.globalAlpha = 1;
  }

  // Two arms seen from the side: their nozzles run to and fro as they turn, bright in front, faint behind.
  function drawSpray(alpha, ms, turned) {
    const s = sprites.jet, t = ms / 1000;
    g.globalCompositeOperation = "lighter";
    for (let arm = 0; arm < arms.length; arm++) {
      const y = H * arms[arm], turn = armAngle(arm, turned);
      for (let i = 0; i < 8; i++) {
        const side = i % 2 ? Math.PI : 0, out = (1 + (i >> 1)) / 4;
        const a = turn + side, x = W * (.5 + .285 * out * Math.cos(a)), near = .5 + .5 * Math.sin(a);
        const lean = Math.cos(a) * .32 * out + .1 * Math.sin(t * 9 + i);
        const tall = (.72 + .28 * near) * (.9 + .1 * Math.sin(t * 23 + i * 4));
        g.setTransform(tall * (.7 + .5 * near), 0, Math.sin(lean) * -tall, tall, x, y);
        // Seen end-on all jets lie over each other: each gives less then.
        g.globalAlpha = alpha * (.3 + .7 * near) * (.3 + .7 * Math.abs(Math.cos(a)));
        g.drawImage(s, -s.width / 2, -s.height);
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
  }

  return {
    size,
    draw(frame, ms, turned) {
      if (!g || !W) return false;
      const dt = Math.min(.1, Math.max(0, (ms - last) / 1000));
      last = ms;
      const empty = Math.max(frame.water, frame.mist, frame.spray) <= .01;
      if (empty && blank) return false;
      g.clearRect(0, 0, W, H);
      blank = empty;
      if (empty) return false;
      if (kind === "window") {
        if (frame.spray > .01) drawSpray(frame.spray, ms, turned);
        drawMist(frame.mist, ms);
        drawDrops(Math.max(frame.spray, frame.mist * .8), dt, .97);
        return true;
      }
      if (frame.water > .01) { drawWater(frame, dt); splashes(frame, dt); drawDrops(Math.min(1, frame.water * 1.5), dt, .4); }
      if (frame.mist > .01) { drawMist(frame.mist, ms); drawDrops(frame.mist * .8, dt, .7); }
      return true;
    },
  };
}
// The air that comes out of a unit on the wall: soft streaks that sink, spread a little and are gone before the lower edge. tone():
// their colour. As painter() above; the same moment gives the same picture, so it is there too where nothing moves.
const STREAKS = 26;
export function airPainter(canvas, tone) {
  const g = canvas.getContext?.("2d") ?? null, sprites = new Map();
  let W = 0, H = 0, blank = true;
  const part = (n, i) => { const v = Math.sin(n * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); };
  return {
    size(w, h) {
      w = Math.round(w); h = Math.round(h);
      if (!g || (w === W && h === H) || w < 2 || h < 2) return;
      W = canvas.width = w; H = canvas.height = h; blank = true;
    },
    draw(frame, ms) {
      if (!g || !W) return false;
      const empty = frame.air <= .01;
      if (empty && blank) return false;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, W, H);
      blank = empty;
      if (empty) return false;
      const name = tone();
      if (!sprites.has(name)) sprites.set(name, blobSprite(64, name));
      const s = sprites.get(name);
      for (let i = 0; i < STREAKS; i++) {
        const at = ms / 1000 * (.2 + .1 * part(i, 1)) + part(i, 2), n = Math.floor(at), p = at - n;
        const u = (i + .2 + .6 * part(n, i)) / STREAKS, out = (u - .5) * .22, long = H * (.5 + .3 * part(n, i + 40)), wide = W * (.09 + .1 * part(n, i + 80));
        const y = p * (H - long * .45), x = W * (.1 + .8 * u + out * p * .5) + W * .008 * Math.sin(ms / 900 + i);
        g.setTransform(1, 0, out * .5, 1, x, y);
        g.globalAlpha = frame.air * .5 * Math.sin(Math.PI * Math.min(1, p * 1.02)) * (1 - p * .45);
        g.drawImage(s, -wide / 2, -long * .3, wide, long);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      return true;
    },
  };
}
const LINE = [[.05, "water", .22], [.016, "shine", .7]];
const TAIL = ink("shine", .32);

// ---- Glass and digits, drawn once ----------------------------------------------------------------

// A closed door: darker towards the edge, with a window's light on it. Drawn, so it stays still over a turning drum.
export function paintGlass(canvas, kind) {
  const g = canvas.getContext?.("2d"), w = canvas.width, h = canvas.height;
  if (!g || w < 2) return;
  g.clearRect(0, 0, w, h);
  if (kind === "window") {
    g.fillStyle = ink("dark", .2); g.fillRect(0, 0, w, h);
    const sheen = g.createLinearGradient(0, 0, w * .9, h * .7);
    sheen.addColorStop(0, ink("shine", .15)); sheen.addColorStop(.55, ink("shine", .04)); sheen.addColorStop(1, ink("shine", 0));
    g.fillStyle = sheen;
    g.filter = `blur(${w * .004}px)`;
    for (const [a, b] of [[.06, .36], [.41, .49]]) {
      g.beginPath(); g.moveTo(w * a + w * .12, -4); g.lineTo(w * b + w * .12, -4); g.lineTo(w * b - w * .2, h + 4); g.lineTo(w * a - w * .2, h + 4); g.fill();
    }
    g.filter = "none";
    return;
  }
  const r = w / 2;
  const deep = g.createRadialGradient(r, r, r * .3, r, r, r);
  deep.addColorStop(0, ink("dark", .1)); deep.addColorStop(.7, ink("dark", .2)); deep.addColorStop(1, ink("dark", .55));
  g.fillStyle = deep; g.fillRect(0, 0, w, h);
  g.translate(r, r);
  // The dome's wide, faint sky.
  const sky = g.createLinearGradient(0, -r, 0, r * .25);
  sky.addColorStop(0, ink("light", .13)); sky.addColorStop(1, ink("light", 0));
  g.fillStyle = sky;
  g.filter = `blur(${r * .02}px)`;
  g.beginPath(); g.arc(0, 0, r * .93, Math.PI * 1.04, Math.PI * 1.96); g.quadraticCurveTo(r * .1, -r * .12, -r * .92, -r * .12); g.fill();
  // Two panes of a window, bent by the glass, and their pale echo on the other side.
  g.filter = `blur(${r * .012}px)`;
  const pane = (from, to, inner, outer, a) => {
    const fill = g.createRadialGradient(0, 0, r * inner, 0, 0, r * outer);
    fill.addColorStop(0, ink("shine", a * .35)); fill.addColorStop(1, ink("shine", a));
    g.fillStyle = fill;
    g.beginPath(); g.arc(0, 0, r * outer, from, to); g.arc(0, 0, r * inner, to - .05, from + .05, true); g.fill();
  };
  pane(3.42, 3.82, .66, .86, .4); pane(3.87, 4.22, .66, .86, .46);
  pane(.42, .9, .82, .89, .2);
  g.filter = "none";
  g.setTransform(1, 0, 0, 1, 0, 0);
}

// Seven segments, as bits: top, upper right, lower right, bottom, lower left, upper left, middle.
const SEGMENTS = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];

// A word on the display, as wide as it lets it be.
function paintWord(g, w, h, text, tone) {
  let size = h * .54;
  const font = () => { g.font = `600 ${size}px ui-monospace, "Roboto Mono", monospace`; };
  font();
  const wide = g.measureText(text).width;
  if (wide > w * .84) { size *= w * .84 / wide; font(); }
  g.textAlign = "center"; g.textBaseline = "middle";
  g.shadowColor = ink(tone, .85); g.shadowBlur = h * .14; g.fillStyle = ink(tone, 1);
  g.fillText(text, w / 2, h * .52);
  g.shadowBlur = 0;
}

// "1:05" or a word on the machine's display, the time right-aligned, unlit segments just visible; nothing for "".
export function paintDigits(canvas, text, warm) {
  const g = canvas.getContext?.("2d"), w = canvas.width, h = canvas.height;
  if (!g || w < 2) return;
  g.clearRect(0, 0, w, h);
  if (!text) return;
  const tone = warm ? "digitsHeat" : "digits";
  if (!/^[\d:]+$/.test(text)) { paintWord(g, w, h, text, tone); return; }
  const high = h * .56, wide = high * .5, gap = high * .2, thick = high * .1, top = (h - high) / 2;
  g.lineCap = "round"; g.lineWidth = thick;
  g.transform(1, 0, -.07, 1, h * .035, 0);
  let x = w - h * .3;
  for (const ch of [...text].reverse()) {
    g.shadowColor = ink(tone, .85); g.shadowBlur = high * .22;
    if (ch === ":") {
      x -= thick * 1.2; g.fillStyle = ink(tone, 1);
      for (const at of [.3, .7]) { g.beginPath(); g.arc(x, top + high * at, thick * .62, 0, TWO_PI); g.fill(); }
      x -= gap;
      continue;
    }
    const l = x - wide, r = x, m = top + high / 2, b = top + high, e = thick * .8;
    const lines = [[l + e, top, r - e, top], [r, top + e, r, m - e], [r, m + e, r, b - e], [l + e, b, r - e, b], [l, m + e, l, b - e], [l, top + e, l, m - e], [l + e, m, r - e, m]];
    lines.forEach(([x1, y1, x2, y2], i) => {
      const lit = SEGMENTS[ch] >> i & 1;
      g.shadowBlur = lit ? high * .22 : 0;
      g.strokeStyle = ink(tone, lit ? 1 : .07);
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    });
    x = l - gap;
  }
  g.setTransform(1, 0, 0, 1, 0, 0); g.shadowBlur = 0;
}
