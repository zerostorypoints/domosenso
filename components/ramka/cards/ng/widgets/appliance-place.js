// Where the devices of a whole home stand (pages/appliances-home.js), and how a large tile's words and picture share it.
// It only calculates. What works stands in front, in at most MOST large tiles, the first of them the largest; the rest is a
// list under them. Where nothing works all are tiles of one size.

export const GAP = 14, MOST = 5;
const PHONE = 560, UPRIGHT = 760;
// A list's row: as high as it likes to be, and as low as a finger still hits it; how wide it is at least; the list's own edge.
const ROW = 60, LOW_ROW = 48, ROW_W = 340, NARROW_ROW = 300, EDGE = 5;
// The large tiles: how high they are together at least before the rows give way, and one of them.
const STAGE = 300, LEAST_H = 126, LEAST_W = 220, HERO_H = 190;

const isUpright = (w, h) => w < UPRIGHT || w < h * 1.25;

// The large tiles in a w x h box: [{x, y, w, h}], the first for what draws the most.
function tilesIn(n, w, h) {
  if (!n) return [];
  if (w < PHONE) {
    const hero = Math.max(HERO_H, h * 1.3 / (n + .3) - GAP), low = Math.max(LEAST_H, n > 1 ? (h - hero - GAP * (n - 1)) / (n - 1) : 0);
    return Array.from({ length: n }, (_, i) => ({ x: 0, y: i ? hero + GAP + (i - 1) * (low + GAP) : 0, w, h: i ? low : hero }));
  }
  const at = (x, y, tw, th) => ({ x, y, w: tw, h: th }), half = (h - GAP) / 2;
  if (n === 1) return [at(0, 0, w, h)];
  if (isUpright(w, h)) {
    // Upright: the first over the whole width, the others in pairs, a last one alone as wide as two.
    const rows = Math.ceil((n - 1) / 2), one = Math.max(LEAST_H, (h - rows * GAP) / (rows + 1.3)), hero = Math.max(LEAST_H * 1.2, h - rows * (one + GAP)), side = (w - GAP) / 2;
    return [at(0, 0, w, hero), ...Array.from({ length: n - 1 }, (_, i) => at(i % 2 ? side + GAP : 0, hero + GAP + Math.floor(i / 2) * (one + GAP), i === n - 2 && i % 2 === 0 ? w : side, one))];
  }
  // Low and wide: one row.
  if (half < LEAST_H) {
    const share = (w - GAP * (n - 1)) / (n + .5);
    return Array.from({ length: n }, (_, i) => at(i ? share * 1.5 + GAP + (i - 1) * (share + GAP) : 0, 0, i ? share : share * 1.5, h));
  }
  const first = Math.round((w - GAP) * (n > 3 ? .447 : .53)), left = first + GAP, rest = w - left, side = (rest - GAP) / 2, low = half + GAP;
  const hero = at(0, 0, first, h);
  if (n === 2) return [hero, at(left, 0, rest, h)];
  if (n === 3) return [hero, at(left, 0, rest, half), at(left, low, rest, half)];
  if (n === 4) return [hero, at(left, 0, rest, half), at(left, low, side, half), at(left + side + GAP, low, side, half)];
  return [hero, at(left, 0, side, half), at(left + side + GAP, 0, side, half), at(left, low, side, half), at(left + side + GAP, low, side, half)];
}

// Tiles of one size: the columns that leave each of them the most.
function even(n, w, h) {
  if (!n) return [];
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols), tw = (w - GAP * (cols - 1)) / cols, th = (h - GAP * (rows - 1)) / rows, size = Math.min(tw / 1.7, th) - (cols * rows - n) * .5;
    if (cols > 1 && tw < LEAST_W) break;
    if (!best || size > best.size) best = { cols, tw, th, size };
  }
  const { cols, tw } = best, th = Math.max(best.th, LEAST_H - 14);
  return Array.from({ length: n }, (_, i) => ({ x: (i % cols) * (tw + GAP), y: Math.floor(i / cols) * (th + GAP), w: tw, h: th }));
}

// on: how many work, off: how many do not. -> {tiles, rows: [{x, y, w, h}], list: the card behind the rows or null, high: of all}. What works
// beyond the tiles comes first in the rows. far: read from across the room, so the rows are higher.
export function placesOf(on, off, { w, h }, { far = false } = {}) {
  const all = on + off, end = (list) => Math.max(0, ...list.map((r) => r.y + r.h));
  if (!on && w >= PHONE) { const tiles = even(all, w, h); return { tiles, rows: [], list: null, high: end(tiles) }; }
  // Low and wide there is one row of tiles: no more of them than have room in it.
  const most = w >= UPRIGHT && h < STAGE + LOW_ROW * 2 ? Math.max(1, Math.min(MOST, Math.floor((w + GAP) / (LEAST_W + GAP) - .5))) : MOST, n = Math.min(on, most), left = all - n;
  const wide = far ? ROW_W * 1.2 : ROW_W, gap = n && left ? GAP : 0, front = !n ? 0 : isUpright(w, h) ? LEAST_H * 1.2 + Math.ceil((n - 1) / 2) * (LEAST_H + GAP) : STAGE, free = h - gap - EDGE * 2 - front;
  let cols = Math.max(1, Math.min(left, 4, Math.floor(w / wide)));
  // A list too long for the screen rather has narrower columns.
  if (w >= PHONE && cols < left && Math.ceil(left / cols) * LOW_ROW > free && w / (cols + 1) >= NARROW_ROW) cols++;
  const lines = Math.ceil(left / cols), room = lines ? free / lines : 0, row = Math.max(LOW_ROW, Math.min(far ? ROW * 1.25 : ROW, w < PHONE ? ROW : room)), high = lines ? lines * row + EDGE * 2 : 0;
  const tiles = tilesIn(n, w, Math.max(w < PHONE ? 0 : LEAST_H, h - gap - high)), top = end(tiles) + gap;
  const rows = Array.from({ length: left }, (_, i) => ({ x: (i % cols) * (w / cols), y: top + EDGE + Math.floor(i / cols) * row, w: w / cols, h: row }));
  return { tiles, rows, list: left ? { x: 0, y: top, w, h: high } : null, high: left ? top + high : end(tiles) };
}

// How much of its frame (880 x 1100, its middle in the frame's) a picture fills: [width, height, whole: how much of a tile's width one may have that is never cut: with its door open, or two devices in one picture].
const FRAME = .8, PAIR = .46, OPEN = [.96, .64, .58], BLOWS = [.92, .81], SCREEN = [.898, .35];
export function filledBy(geo, { open = false, blows = false } = {}) {
  if (open) return OPEN;
  if (geo.screen) return SCREEN;
  return blows ? BLOWS : [geo.box[2], geo.box[3], ...(geo.pair ? [PAIR] : [])];
}
// The picture's place in a tile: at its right and in the middle of its height; a wide one runs out over the edge. -> {x, y, w, h} of the frame, and left: where what is seen of it begins.
// need: how much of the tile's left the words cannot do without; the picture gives way to the right, by half of itself at most.
export function pictureIn([fw, fh, whole], { w, h }, need = 0) {
  const wide = w > h * 2.1, ratio = fw * FRAME / fh, over = wide || whole ? 0 : ratio > .85 ? .24 : ratio > .65 ? .08 : 0;
  const seen = Math.min(w * (wide ? .34 : w < 330 ? .42 : ratio > .85 ? whole ?? .58 : .5), h * .86 * ratio), best = wide ? Math.min(w * .8, w - seen / 2 - 16) : over ? w - seen * (.5 - over) : Math.min(w * .82, w - seen / 2 - Math.min(24, h * .08));
  const middle = best + Math.min(seen * .5, Math.max(0, need - (best - seen / 2)));
  const fwide = seen / fw, high = fwide / FRAME;
  return { x: middle - fwide / 2, y: (h - high) / 2, w: fwide, h: high, left: middle - seen / 2 };
}

// How many lines words take that break at their spaces; Infinity where one word alone is too wide.
export function linesOf(text, size, room, width, part) {
  let lines = 1, at = 0;
  for (const word of String(text).split(" ")) {
    const w = width(word, part) * size;
    if (w > room) return Infinity;
    const next = at ? at + width(" ", part) * size + w : w;
    if (next > room && at) { lines++; at = w; } else at = next;
  }
  return lines;
}

// How wide the large text is, in em, and in how many lines: a number stands on one, words may take two. -> [em, lines]
function wideOf(text, width) {
  const words = String(text).split(" "), all = width(text, "big");
  if (/\d/.test(text) || words.length < 2) return [all, 1];
  return [Math.min(...words.slice(1).map((_, i) => Math.max(width(words.slice(0, i + 1).join(" "), "big"), width(words.slice(i + 1).join(" "), "big")))), 2];
}

const padOf = (h) => (h > 260 ? 24 : h > 170 ? 16 : 11), AIR = 8, LIGHT = 1.02;
// The least that a tile's words need from its left edge on: its longest word, its number and the first of its facts, each at its smallest.
export function needOf(tile, { h }, px, width) {
  const longest = (text, part) => Math.max(0, ...String(text).split(" ").map((word) => width(word, part))), fact = tile.facts[0];
  return padOf(h) + AIR + 1 + Math.max(longest(tile.name, "nm") * px.nm[0] + LIGHT * px.nm[0], longest(tile.state, "sub") * px.sub[0] + LIGHT * px.nm[0], wideOf(tile.large, width)[0] * px.big[0], fact ? width(fact.value, "val") * px.val[0] : 0);
}

// The words' sizes for tiles of one size, so that they are level from tile to tile:
// {pad, nm, sub, big, val, cap, gap, beside, bare, counts: [how many facts, per tile], rooms: [per tile]}.
// tiles: [{name, state, large, facts: [{value, label}], left}]; px: {nm, sub, big, val, cap: [least, most]}.
// The facts stand in one row under the large number, in a low tile beside it (beside); what has no room at their least size is left
// out from the end. bare: also without the state under the name.
export const TIGHT = 1.22;
const LABEL = .68, SPACE = .8, STEPS = [{ k: 1 }, { k: .86 }, { k: 1, beside: true }, { k: .86, beside: true }, { k: .86, beside: true, bare: true }, { k: .86, bare: true, none: true }];
export function wordsIn(tiles, { h }, px, width) {
  const pad = padOf(h), rooms = tiles.map((t) => t.left - pad - AIR), between = (v, [least, most]) => Math.max(least, Math.min(most, v));
  let best = px.nm[1];
  while (best > px.nm[0] && !tiles.every((t, i) => linesOf(t.name, best, rooms[i] - best * LIGHT, width, "nm") <= 2)) best -= .5;
  // A name of one long word rather gets smaller than it runs into the picture.
  if (best <= px.nm[0]) best = px.nm[0] * (tiles.every((t, i) => linesOf(t.name, px.nm[0], rooms[i] - px.nm[0] * LIGHT, width, "nm") <= 2) ? 1 : .88);
  const wides = tiles.map((t) => wideOf(t.large, width)), wide = Math.min(...wides.map(([em], i) => rooms[i] / em)), high = Math.max(...wides.map(([, n]) => n));
  // How many of a tile's facts stand in so much width.
  const countOf = (t, room, val, cap) => {
    let x = 0, n = 0;
    for (const f of t.facts) { x += (n ? val * SPACE : 0) + Math.max(width(f.value, "val") * val, width(f.label, "sub") * cap); if (x > room) break; n++; }
    return n;
  };
  let last = null;
  for (const { k, beside = false, bare = false, none = false } of STEPS) {
    const nm = best * k, sub = between(nm * .84, [px.sub[0], px.sub[1]]), some = !none && tiles.some((t) => t.facts.length);
    const head = Math.max(...tiles.map((t, i) => Math.min(3, linesOf(t.name, nm, rooms[i] - nm * LIGHT, width, "nm")) * nm * TIGHT + (!bare && t.state ? Math.min(3, linesOf(t.state, sub, rooms[i] - nm * LIGHT, width, "sub")) * sub * TIGHT : 0)));
    const free = h - 2 * pad - head - 8, top = between(nm * 1.2, px.val);
    const at = (val) => {
      const cap = between(val * LABEL, px.cap), row = some ? val * 1.15 + cap * 1.25 : 0;
      const big = Math.min(px.big[1], h * (beside ? .3 : .34), wide * .98, (free - (beside ? 0 : row + (some ? val * .5 : 0))) / (1.05 * high));
      const counts = tiles.map((t, i) => (none ? 0 : countOf(t, rooms[i] - (beside ? wides[i][0] * big + val * SPACE : 0), val, cap)));
      return { pad, nm, sub, big, val, cap, gap: val * SPACE, beside, bare, counts, rooms, low: beside && row > free };
    };
    // As large as all facts have room for; where even the least has none, large, and fewer of them.
    let fit = at(top);
    for (let val = top; val >= (beside ? 0 : top * .7) && val >= px.val[0]; val -= .5) { const one = at(val); if (one.counts.every((n, i) => n === tiles[i].facts.length)) { fit = one; break; } }
    if (tiles.some((t, i) => t.facts.length && !fit.counts[i])) fit = at(px.val[0]);
    last = fit;
    if (fit.low || (some && tiles.some((t, i) => t.facts.length && !fit.counts[i]))) continue;
    if (fit.big >= Math.min(px.big[1], h * .16, wide * .98)) return fit;
  }
  return { ...last, big: Math.max(Math.min(px.big[0], wide * .98), last.big) };
}
