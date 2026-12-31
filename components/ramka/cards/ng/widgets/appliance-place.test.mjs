import { test } from "node:test";
import assert from "node:assert/strict";
import { about } from "./appliance-fit.js";
import { GAP, MOST, filledBy, linesOf, needOf, pictureIn, placesOf, wordsIn } from "./appliance-place.js";

const BOXES = { tablet: { w: 1164, h: 624 }, upright: { w: 706, h: 990 }, low: { w: 984, h: 410 }, wide: { w: 1804, h: 890 }, phone: { w: 366, h: 610 } };
const area = (t) => t.w * t.h, apart = (a, b) => a.x + a.w <= b.x + .5 || b.x + b.w <= a.x + .5 || a.y + a.h <= b.y + .5 || b.y + b.h <= a.y + .5;

test("what works stands in front, the first the largest; nothing lies over anything, and only a phone is higher than its screen", () => {
  for (const [name, box] of Object.entries(BOXES)) for (const far of [false, true]) for (let on = 0; on <= 8; on++) for (const off of [0, 1, 6, 10]) {
    if (!(on + off)) continue;
    const at = placesOf(on, off, box, { far }), all = [...at.tiles, ...at.rows], says = `${name} far:${far} ${on}+${off}`;
    assert.equal(all.length, on + off, says);
    all.forEach((a, i) => { assert.ok(a.x >= -.5 && a.x + a.w <= box.w + .5 && a.h >= 44, `${says} #${i}`); for (const b of all.slice(i + 1)) assert.ok(apart(a, b), says); });
    if (on) { assert.ok(at.tiles.length <= Math.min(on, MOST) && at.tiles.length, says); assert.ok(at.tiles.slice(1).every((t) => area(t) <= area(at.tiles[0]) + 1), says); }
    if (name === "tablet" || name === "wide" || name === "upright") assert.ok(at.high <= box.h + 1, `${says}: ${at.high} > ${box.h}`);
  }
});

test("nothing works: all are tiles of one size; on a phone they are the list", () => {
  const { tiles, rows, list } = placesOf(0, 14, BOXES.tablet);
  assert.deepEqual([tiles.length, rows.length, list, new Set(tiles.map((t) => `${t.w}x${t.h}`)).size], [14, 0, null, 1]);
  assert.deepEqual([placesOf(0, 14, BOXES.phone).tiles.length, placesOf(0, 14, BOXES.phone).rows.length], [0, 14]);
});

test("the list's card holds its rows and stands under the tiles", () => {
  const { tiles, rows, list } = placesOf(4, 10, BOXES.tablet), foot = Math.max(...tiles.map((t) => t.y + t.h));
  assert.equal(Math.round(list.y - foot), GAP);
  assert.ok(rows.every((r) => r.y >= list.y && r.y + r.h <= list.y + list.h));
});

test("a picture is in the middle of its tile's height, whatever its shape, and gives way to words that need the room", () => {
  const shapes = [filledBy({ box: [.13, .1, .74, .8] }), filledBy({ box: [.07, .2, .86, .69] }), filledBy({ screen: true, box: [0, 0, 1, 1] }), filledBy({ box: [.1, .1, .5, .7] }, { open: true })];
  for (const shape of shapes) for (const at of [{ w: 514, h: 360 }, { w: 636, h: 172 }, { w: 311, h: 172 }, { w: 250, h: 300 }]) {
    const p = pictureIn(shape, at);
    assert.ok(Math.abs(p.y + p.h / 2 - at.h / 2) < .01 && p.left > 0 && p.left < at.w, JSON.stringify([shape, at, p]));
    const moved = pictureIn(shape, at, p.left + 20);
    assert.ok(Math.abs(moved.left - p.left - 20) < .01 && moved.w === p.w);
    assert.ok(pictureIn(shape, at, 5000).left < at.w, "never wholly out of the tile");
  }
});

test("two devices in one picture are not cut by the edge, and leave the words their half", () => {
  for (const size of [{ w: 610, h: 480 }, { w: 378, h: 199 }, { w: 646, h: 496 }]) {
    const p = pictureIn(filledBy({ box: [.07, .35, .86, .6], pair: true }), size), right = p.left + p.w * .86;
    assert.ok(right <= size.w && p.left >= size.w * .4, `${size.w}: ${p.left} to ${right}`);
    assert.ok(pictureIn(filledBy({ box: [.07, .35, .86, .6] }), size).left + size.w * .5 > size.w, "one alone still runs over it");
  }
});

test("a machine with its door open is not cut by the edge", () => {
  for (const at of [{ w: 514, h: 360 }, { w: 281, h: 145 }]) { const shape = filledBy({ box: [.1, .1, .8, .8] }, { open: true }), p = pictureIn(shape, at); assert.ok(p.left + p.w * shape[0] <= at.w); }
});

test("lines break at spaces only", () => {
  const one = () => 1;
  assert.deepEqual([linesOf("a b", 10, 100, one), linesOf("a b", 10, 25, one), linesOf("a", 10, 5, one)], [1, 2, Infinity]);
});

const PX = { nm: [14, 18], sub: [13, 16], big: [24, 64], val: [15, 24], cap: [13, 14] };
const said = (over) => ({ name: "Dishwasher", room: "Kitchen", large: "1960\u00a0W", state: "Rinsing", facts: [{ value: "24\u00a0min", label: "left" }, { value: "21:37", label: "ends" }, { value: "1.15", label: "24 h" }], ...over });
test("the watts are the largest of a tile's words, the numbers under them larger than their names", () => {
  const roomy = wordsIn([{ ...said(), left: 330 }], { h: 360 }, PX, about);
  assert.deepEqual([roomy.beside, roomy.bare, roomy.counts], [false, false, [3]]);
  assert.ok(roomy.big > 1.4 * roomy.val && roomy.val > 1.2 * roomy.cap && roomy.val > roomy.nm, JSON.stringify(roomy));
});
test("in a low tile the numbers stand beside the watts, then fewer of them, from the end; all of it stays in the tile", () => {
  assert.equal(wordsIn([{ ...said(), left: 400 }], { h: 112 }, PX, about).beside, true);
  const counts = [420, 330, 260, 200, 150].map((left) => wordsIn([{ ...said(), left }], { h: 200 }, PX, about).counts[0]);
  assert.deepEqual(counts, [...counts].sort((a, b) => b - a));
  assert.ok(counts[0] === 3 && counts.at(-1) < 3, String(counts));
  for (let h = 100; h < 420; h += 5) for (let left = 150; left < 460; left += 10) {
    const at = wordsIn([{ ...said(), left }], { h }, PX, about), row = at.counts[0] ? at.val * 1.15 + at.cap * 1.25 : 0;
    const high = at.nm * 1.22 + (at.bare ? 0 : at.sub * 1.22) + (at.beside ? Math.max(row, at.big * 1.05) : row + at.big * 1.05);
    assert.ok(high <= h - 2 * at.pad + 1, `${left}x${h}: ${high} ${JSON.stringify(at)}`);
  }
});

test("tiles of one size have words of one size: those of the one with the least room", () => {
  const alone = wordsIn([{ ...said(), left: 330 }], { h: 172 }, PX, about), both = wordsIn([{ ...said(), left: 330 }, { ...said({ name: "Waschmaschine Einliegerwohnung" }), left: 170 }], { h: 172 }, PX, about);
  assert.ok(both.nm < alone.nm && both.rooms.length === 2 && both.rooms[0] > both.rooms[1]);
});

test("a long word says how much of the tile it cannot do without", () => {
  const need = (name) => needOf(said({ name, large: "1\u00a0W", state: "On", facts: [] }), { h: 172 }, PX, about);
  assert.ok(need("Einliegerwohnungsgeschirrspüler") > need("TV"));
  assert.equal(need("TV one two three"), need("TV three one two"), "the longest word, not the whole name");
});
