import { test } from "node:test";
import assert from "node:assert/strict";
import { about, fitBeside, fitTiles, wideOf } from "./appliance-fit.js";

// The page's sizes (design/tokens.js): the least and the most of name, large text and line; rest: the large text of one at rest.
const NEAR = { nm: [15, 24], big: [20, 64], ln: [13, 17], rest: 24, whole: 150 };
const FAR = { nm: [20, 36], big: [28, 116], ln: [20, 30], rest: 44, whole: 170 };
const tile = (name, big, ...said) => ({ name, big, said: [said, said.slice(0, 2), said.slice(0, 1)], rest: false });
const SOME = [tile("Zmywarka 2", "Usterka", "początek 20:53"), tile("Suszarka", "Można wyjąć", "od 20:42"), tile("Pralka 4", "24\u00a0min", "Płukanie", "koniec 21:37", "brak połączenia")];
const LONG = [tile("Waschmaschine Einliegerwohnung 12", "11\u00a0h 11\u00a0min", "Waschen", "Ende Sa. 08:24"), tile("Geschirrspüler Waschküche 3", "Jetzt ausräumen", "seit 20:42")];

test("the machine stays whole where it stands well beside or above the words, else its telling part is shown", () => {
  assert.equal(fitTiles(SOME, { w: 575, h: 280 }, NEAR).form, "beside");
  assert.equal(fitTiles(SOME, { w: 380, h: 320 }, NEAR).form, "above");
  for (const [w, h] of [[222, 202], [280, 160], [182, 88]]) assert.equal(fitTiles(SOME, { w, h }, NEAR).form, "crop", `${w}x${h}`);
  assert.equal(fitTiles(SOME, { w: 222, h: 202 }, FAR).form, "crop");
});

test("the low strip keeps its small whole pictures, unless its words need the room", () => {
  const rest = [{ ...tile("Pralka 2", "Wyłączone"), rest: true }, { ...tile("Waschmaschine Einliegerwohnung 2", "Aus"), rest: true }];
  assert.equal(fitTiles(rest, { w: 378, h: 92 }, NEAR, { strip: true }).form, "beside");
  assert.equal(fitTiles(rest, { w: 182, h: 92 }, NEAR, { strip: true }).form, "crop");
});

test("all tiles of a screen share form, picture and the size of name and line; only the large text goes by its own length", () => {
  const f = fitTiles(SOME, { w: 222, h: 202 }, NEAR);
  assert.deepEqual([typeof f.nm, typeof f.ln, f.items.length], ["number", "number", 3]);
  assert.ok(f.items[2].big > f.items[1].big, "24 min is larger than what is long");
});

test("the words are inside, and they decide how much is said and how large", () => {
  for (const t of [NEAR, FAR]) for (const list of [SOME, LONG]) for (const [w, h] of [[575, 280], [300, 176], [252, 176], [222, 202]]) {
    const f = fitTiles(list, { w, h }, t);
    for (const i of f.items) assert.ok(i.tw <= w && i.th <= h, `${w}x${h}: ${i.tw}x${i.th}`);
    assert.ok(f.nm >= t.nm[0] && f.ln >= t.ln[0]);
    if (f.form === "crop") for (const i of f.items) assert.ok(h - i.th >= h * .14 || w - i.tw >= w * .13, `${w}x${h}: something of the picture is clear of the words`);
  }
  assert.equal(fitTiles(SOME, { w: 575, h: 280 }, NEAR).level, 0, "with room all is said");
  assert.ok(fitTiles(SOME, { w: 182, h: 88 }, NEAR).level > 0, "with little not all");
});

test("fourteen on a tablet: the picture has nearly half of every tile", () => {
  for (const [w, h, t] of [[222, 202, NEAR], [230, 195, FAR]]) {
    const f = fitTiles([...SOME, tile("Zmywarka", "1\u00a0h 5\u00a0min", "Zmywanie", "koniec 22:18")], { w, h }, t);
    assert.ok(f.items.every((i) => h - i.th >= h * .42 || w - i.tw >= w * .38), JSON.stringify(f));
  }
});

test("a word is never broken where its tile can be as wide as it", () => {
  const w = wideOf(LONG, NEAR);
  assert.ok(w > 150 && w < 200, String(w));
  assert.ok(fitTiles(LONG, { w: Math.ceil(w), h: 200 }, NEAR).items.every((i) => i.whole));
});

test("where the least sizes have no room, tighter ones do, and at last the line below goes; never the picture", () => {
  const tight = { nm: [20, 36, 14], big: [30, 116, 17], ln: [20, 30, 14], rest: 44, whole: 170 };
  for (const list of [SOME, LONG]) {
    const f = fitTiles(list, { w: 200, h: 73 }, tight);
    assert.deepEqual([f.form, f.items.every((i) => i.th <= 73 && i.whole)], ["crop", true]);
  }
});

test("before the large text gets tight, name and line do: long names and an end on the next day, across the room", () => {
  const tight = { nm: [20, 36, 15], big: [30, 116, 17], ln: [20, 30, 15], rest: 44, whole: 170 };
  // The page's own font is a little narrower than the estimate.
  for (const [w, h] of [[252, 142], [252, 150]]) {
    const f = fitTiles(LONG, { w, h }, tight, { width: (s, part) => about(s, part) * .92 });
    assert.deepEqual([f.form, f.nm, f.ln], ["crop", 15, 15]);
    for (const i of f.items) assert.ok(i.big >= 30 && i.whole && i.tw <= w && i.th <= h && (h - i.th >= h * .14 || w - i.tw >= w * .13), JSON.stringify(f));
  }
});

test("a tile's power is the largest of its words, on a line of its own; in a strip, which is low, at the right of the state", () => {
  const at = (w, h, big, power, o) => fitTiles([{ ...tile("Oven", big), power }], { w, h }, NEAR, o), one = (f) => f.items[0];
  for (const [w, h] of [[380, 320], [575, 280], [222, 202]]) {
    const without = at(w, h, "Off"), on = at(w, h, "Off", "1800\u00a0W"), dash = at(w, h, "Unknown", "\u2014");
    assert.ok(one(on).power > one(on).big && one(on).th > one(without).th && !one(on).aside, `${w}x${h}`);
    assert.ok(on.items[0].whole && dash.items[0].whole);
  }
  const narrow = at(150, 240, "Jetzt ausräumen", "1800\u00a0W");
  assert.ok(one(narrow).whole && one(narrow).tw <= 150 && one(narrow).th > one(at(150, 240, "Jetzt ausräumen")).th, "its own line");
  const beside = (power) => fitBeside([{ ...tile("Dishwasher", "24\u00a0min", "Rinsing"), power }], { w: 380, h: 190 }, NEAR);
  assert.ok(beside("1800\u00a0W").tall <= beside().tall && beside("1800\u00a0W").items[0].whole);
});

test("a cost takes a line below the power, and the words give it its place", () => {
  const near = { nm: [15, 21], big: [20, 40], ln: [13, 18], rest: 30, whole: 150 }, one = (more) => fitTiles([{ name: "Dishwasher", big: "Rinsing", said: [["Ends 22:19"]], rest: false, ...more }], { w: 300, h: 330 }, near).items[0];
  const power = "1800\u00a0W", plain = one({ power }), paid = one({ power, cost: ["2.15\u00a0zł/h", "24 h: 9.10\u00a0zł"] });
  assert.ok(paid.whole && paid.th > plain.th && paid.th <= 330, `${paid.th} > ${plain.th}`);
  assert.deepEqual(one({ power, cost: undefined }), plain);
  assert.ok(one({ power: "5\u00a0W", cost: ["12.15\u00a0zł/h"] }).whole);
});

test("a home too full for whole machines says in large what they draw, all in one size, before the line below", () => {
  const near = { nm: [15, 21, 13], big: [20, 40, 15], ln: [13, 18, 12], rest: 30, whole: 150 }, name = (big, power, cost) => ({ name: "Oven", big, power, cost, said: [["Since 20:31"], ["Since 20:31"], ["Since 20:31"]], rest: false });
  const all = [name("Runs", "1789\u00a0W", ["1.05\u00a0€/h", "24 h: 0.46\u00a0€"]), name("Unknown", "\u2014"), name("Off", "0\u00a0W", ["24 h: 0.46\u00a0€"])];
  const f = fitTiles(all, { w: 166, h: 127 }, near, { even: true, aside: false });
  assert.equal(f.form, "crop");
  assert.deepEqual([new Set(f.items.map((i) => i.power)).size, new Set(f.items.map((i) => i.big)).size], [1, 1]);
  assert.ok(f.items[0].power >= 127 * .2 && f.items[0].power >= 1.8 * f.items[0].big, JSON.stringify(f.items[0]));
  assert.ok(f.items.every((i) => i.whole && i.th <= 127));
});

test("a sun beside the cost has its width counted", () => {
  const near = { nm: [15, 21], big: [20, 40], ln: [13, 18], rest: 30, whole: 150 }, one = (more) => fitTiles([{ name: "Dishwasher", big: "Rinsing", said: [["Ends 22:19"]], rest: false, power: "5\u00a0W", cost: "12.15\u00a0zł/h", ...more }], { w: 300, h: 330 }, near).items[0];
  assert.ok(one({ sun: true }).tw > one({}).tw || one({ sun: true }).big < one({}).big);
  assert.deepEqual(one({ sun: false }), one({}));
});
