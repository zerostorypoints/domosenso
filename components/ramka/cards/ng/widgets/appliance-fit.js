// How a room's tiles show their machines (widgets/appliance-tile.js): the words first, then as much of the picture as they
// leave. It only calculates; all tiles of a screen have one size and one form.
//
//   fitTiles(tiles, {w, h}, sizes, {strip, width}) -> {form, nm, ln, level, pad, pw, high, art, items: [{big, aside, tw, th, whole}]}
//
// form: "beside" and "above": the whole machine; "crop": its telling part, large in the upper right corner, faded out
// before the words at the lower left. tw, th: the corner the words take, their distance to the edge included. high: the
// highest words, above which all machines stand level.
// tiles: {name, big, power, cost, said, rest}; power: what stands right of the large text, in the name's size (none: null); cost: a line below it (none: ""), with the sign of the sun (sun: true); said: the line below in several lengths, each a list of parts, the longest first.
// sizes: [least, most, tight] of name, large text and line, in px; tight: where even the least has no room; whole: how high
// a whole machine is at least. width(text, "nm" | "big" | "pw" | "ln"): how wide a text is, in em; without it about so wide.

// About how wide a text is, in em of the font's light weight. Its digits are tabular: all as wide as one another.
const wide = (c) => (/[mwMW]/.test(c) ? .82 : /[ijl.\u00a0]/.test(c) ? .24 : /[frt]/.test(c) ? .34 : /[A-Z]/.test(c) ? .64 : /[0-9]/.test(c) ? .57 : .53);
export const widthOf = (text) => [...text].reduce((n, c) => n + (c === " " ? .24 : wide(c)), 0);

const PAD = { x: 16, y: 13, low: 8, gap: 14 };
// The name is set stronger than what widthOf measures; before it stands its light.
const LIGHT = .78, SPACE = .26, DOT = " \u00b7";
export const about = (text, part) => widthOf(text) * (part === "nm" ? 1.08 : 1);
// A machine without its margin is about so much wider than high.
const MACHINE = .74;

// Words, or pieces that stay together, in lines of a width: {n, w, whole}, in em; whole: no piece is wider than the line.
function flow(pieces, most) {
  let n = 1, x = 0, w = 0;
  for (const p of pieces) {
    if (x && x + SPACE + p > most) { n++; x = 0; }
    x += (x ? SPACE : 0) + p;
    w = Math.max(w, x);
  }
  return { n, w, whole: pieces.every((p) => p <= most) };
}
const words = (s, part, width) => s.split(" ").map((x) => width(x, part));
const nameOf = (t, width) => { const all = words(t.name, "nm", width); all[0] += LIGHT; return all; };
const lineOf = (said, col, width) => said.flatMap((s, i, all) => { const w = width(s + (i < all.length - 1 ? DOT : ""), "ln"); return w <= col ? [w] : words(s, "ln", width); });

// The large text with the power (px) at its right (aside), or under it: {w, h, aside}, in px.
const POWER_GAP = .6, COST = .9, SUN = 1.4;
const powerWide = (t, nm, width) => (t.power ? Math.max(width(t.power, "pw"), t.cost ? (width(t.cost, "pw") + (t.sun ? SUN : 0)) * COST : 0) * nm : 0);
function powerIn(col, b, size, pw, nm, paid) {
  const low = paid ? nm * COST * 1.25 : 0;
  const w = b.w * size, h = b.n * size * 1.12;
  if (!pw) return { w, h, aside: false };
  const aside = b.n === 1 && w + POWER_GAP * nm + pw <= col + .01;
  return aside ? { w: w + POWER_GAP * nm + pw, h: Math.max(h, nm * 1.25) + low, aside } : { w: Math.max(w, pw), h: h + nm * 1.25 + low, aside };
}

// The words of a tile in a column: the large text as large as it may be on one line, else in several.
function block(t, col, { nm, big, ln }, least, level, width) {
  // The power stands beside the large text, which gives way to it as far as it may; else it has a line of its own.
  const one = width(t.big, "big"), pw = powerWide(t, nm, width), beside = pw ? pw + POWER_GAP * nm : 0, small = Math.min(least, big), fits = pw > 0 && one * small + beside <= col;
  const size = Math.max(small, Math.min(big, (fits ? col - beside : col) / one)), said = lineOf(t.said[level] ?? [], col / ln, width);
  const a = flow(nameOf(t, width), col / nm), b = one * size <= col + .01 ? { n: 1, w: one, whole: true } : flow(words(t.big, "big", width), col / size), c = said.length ? flow(said, col / ln) : { n: 0, w: 0, whole: true };
  const row = powerIn(col, b, size, pw, nm, t.cost);
  return { big: size, aside: row.aside, w: Math.max(a.w * nm, row.w, c.w * ln), h: a.n * nm * 1.25 + row.h + (c.n ? ln * (.2 + c.n * 1.35) : 0), whole: a.whole && b.whole && c.whole && pw <= col };
}

const between = ([least, most], goal) => Math.max(least, Math.min(most, goal));
// How much of their growth name and line keep, and the large text, which is what is read from afar and gives way last.
const STEPS = [[1, 1], [.6, 1], [.3, 1], [0, 1], [0, .75], [0, .5], [0, .25], [0, 0]], TIGHT = [-1, -1];

// The whole machine beside its words, for the whole home (pages/appliances-home.js): every machine so high (`tall`), in a
// place of `slot` times that width, and every text of one size, which goes with the machine's. The machines get as large as
// the words leave them; null where that is less than LEAST. A run with a curve has `cv` px for it under its words.
const LEAST = 76, CURVE = { least: 62, most: 96, gap: 14 };
export function fitBeside(tiles, { w, h }, sizes, { slot = MACHINE, width = about } = {}) {
  const pad = h < 150 ? PAD.low : PAD.y, inner = { w: w - 2 * PAD.x - 2, h: h - 2 * pad }, most = Math.floor(Math.min(inner.h, (inner.w - PAD.gap) / slot));
  const at = (tall, level) => {
    const col = inner.w - tall * slot - PAD.gap, nm = between(sizes.nm, tall * .08), big = between(sizes.big, tall * .165), ln = between(sizes.ln, tall * .067);
    const items = tiles.map((t) => {
      // A time stays on one line.
      const a = flow(nameOf(t, width), col / nm), b = flow(/\d/.test(t.big) ? [width(t.big, "big")] : words(t.big, "big", width), col / big);
      const pw = powerWide(t, nm, width), said = powerIn(col, b, big, pw, nm, t.cost);
      let lines = 0, whole = a.whole && b.whole && a.n < 3 && b.n < 3 && pw <= col, row = [];
      const close = () => { if (row.length) lines += flow(row, col / ln).n; row = []; };
      (t.said[level] ?? []).forEach((s, i, all) => {
        const long = width(s + (i < all.length - 1 ? DOT : ""), "ln");
        if (long <= col / ln) { row.push(long); return; }
        // A part that is longer than a line has lines of its own.
        close();
        const f = flow(words(s, "ln", width), col / ln);
        lines += f.n; whole &&= f.whole;
      });
      close();
      return { big, whole, aside: said.aside, h: a.n * nm * 1.25 + said.h + big * .12 + (lines ? ln * (.4 + lines * 1.35) : 0) };
    });
    return items.every((i) => i.whole && i.h <= tall * .94) ? { form: "beside", nm, ln, level, pad, tall, pw: tall * slot, items } : null;
  };
  const found = [0, 1, 2].map((level) => { for (let tall = most; tall >= LEAST; tall -= 3) { const f = at(tall, level); if (f) return f; } return null; });
  // Fewer words only where they give the machines clearly more.
  const top = Math.max(0, ...found.map((f) => f?.tall ?? 0)), best = found.find((f) => f && f.tall >= top * .8);
  if (!best) return null;
  return { ...best, items: best.items.map((i, n) => { const free = best.tall * .925 - i.h - CURVE.gap; return { big: i.big, aside: i.aside, tw: 0, th: 0, whole: true, cv: tiles[n].curve && free >= CURVE.least ? Math.min(CURVE.most, free) : 0 }; }) };
}

// even: the large texts of all tiles are of one size.
export function fitTiles(tiles, { w, h }, sizes, { strip = false, width = about, even = false } = {}) {
  const pad = strip || h < 120 ? PAD.low : PAD.y;
  // A pixel to spare: a line that is just full must not break.
  const inner = { w: w - 2 * PAD.x - 1, h: h - 2 * pad };
  // The words in a column, by the shares of what they may grow over their least size.
  const say = (col, [s, sBig], level, k) => {
    const grow = ([least, most, tight = least], goal, by = s) => by < 0 ? tight : least + (between([least, most], goal) - least) * by;
    const size = { nm: grow(sizes.nm, h * k.nm), big: grow(sizes.big, h * k.big, sBig), ln: grow(sizes.ln, h * k.ln) };
    const items = tiles.map((t) => block(t, col, t.rest ? { ...size, big: Math.min(size.big, sizes.rest) } : size, sizes.big[0], level, width));
    if (even) { const big = Math.min(...items.map((i) => i.big)); for (const i of items) i.big = big; }
    return { ...size, level, items, high: Math.max(...items.map((i) => i.h)), whole: items.every((i) => i.whole) };
  };
  const done = (form, f, more = {}) => ({ form, nm: f.nm, ln: f.ln, level: f.level, pad, ...more,
    items: f.items.map((i) => ({ big: i.big, aside: i.aside, tw: Math.min(w, Math.ceil(i.w + PAD.x)), th: Math.min(h, Math.ceil(i.h + pad)), whole: i.whole })) });

  // Beside the words.
  const pw = inner.h * MACHINE, col = inner.w - pw - PAD.gap;
  if (strip || (w > h * 1.35 && inner.h >= sizes.whole)) for (const s of strip ? STEPS : STEPS.slice(0, 5)) {
    const f = say(col, s, 0, { nm: .11, big: .26, ln: .09 });
    if (f.whole && f.high <= inner.h) return done("beside", f, { pw });
  }
  // Above them.
  if (!strip) for (const s of STEPS.slice(0, 5)) {
    const f = say(inner.w, s, 0, { nm: .1, big: .17, ln: .075 }), high = inner.h - f.high - 8;
    // A tile far higher than wide has room to spare over the machine: still better than a part of it.
    if (f.whole && high >= sizes.whole && (high * MACHINE <= inner.w || (h > w * 1.2 && inner.w >= sizes.whole))) return done("above", f, { high: f.high });
  }
  // Its telling part. Fewer words before they get small; then a little less of the picture; the large text gets tight last.
  const LARGE = STEPS.slice(0, 5), tries = [[1, [0, 1, 2], LARGE], [.75, [2], LARGE], [.5, [2], LARGE], [.35, [2], STEPS], [.35, [2], [[-1, 0]]], [0, [2, 3], [TIGHT]]];
  let last = null;
  for (const [need, levels, steps] of tries) for (const level of levels) for (const s of steps) {
    const f = last = say(inner.w, s, level, { nm: .085, big: .2, ln: .066 });
    // How much of the tile every picture has for itself, over the words or beside them.
    const clear = Math.min(...f.items.map((i) => Math.max((h - i.h - pad) / h / .44, (w - i.w - PAD.x) / w / .4)));
    if (f.high <= inner.h && f.whole && clear >= need) return done("crop", f, { art: artOf(w, h) });
  }
  return done("crop", last, { art: artOf(w, h) });
}

// The width of the telling part and where it stands: over the right edge, and the upper one or, in a low tile, both.
function artOf(w, h) {
  const low = w > h * 2, size = Math.min(w * .86, h * (low ? 1.35 : .98));
  return { size, soft: h * .17, right: -.24 * size, top: low ? (h - size) / 2 : -.15 * size };
}

// How wide a tile is at least, so that no word of a name breaks.
export const wideOf = (tiles, sizes, width = about) => Math.max(0, ...tiles.flatMap((t) => nameOf(t, width))) * sizes.nm[0] + 2 * PAD.x + 1;
