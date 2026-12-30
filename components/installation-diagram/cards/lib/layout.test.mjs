import { test } from "node:test";
import assert from "node:assert/strict";
import { layout, wrap } from "./layout.js";
import { CHANGEOVER, DIAGRAM, WIRED } from "../testing/home.mjs";

for (const [name, diagram] of [["plain", DIAGRAM], ["wired", WIRED], ["changeover", CHANGEOVER]]) test(`${name}: lines run at right angles from edge to edge, and none crosses a block that is not its own`, () => {
  const { boxes, wires, width, height } = layout(diagram);
  wires.forEach((all, i) => all.forEach(({ points }) => {
    const l = diagram.lines[i];
    for (let n = 1; n < points.length; n++) {
      const [a, b] = [points[n - 1], points[n]];
      assert.ok(a[0] === b[0] || a[1] === b[1], `${l.from} ${l.to}`);
      for (const [id, x] of Object.entries(boxes)) {
        const inside = Math.max(a[0], b[0]) > x.x && Math.min(a[0], b[0]) < x.x + x.w && Math.max(a[1], b[1]) > x.y && Math.min(a[1], b[1]) < x.y + x.h;
        assert.ok(!inside, `${l.from} to ${l.to} crosses ${id}`);
      }
    }
    for (const [x, y] of points) assert.ok(x >= 0 && y >= 0 && x <= width && y <= height);
  }));
});

test("a line with wires has one for each phase; the same phase meets at a junction", () => {
  const { wires } = layout(WIRED), of = (from, to) => wires[WIRED.lines.findIndex((l) => l.from === from && l.to === to)];
  assert.deepEqual(of("string", "behind").map((w) => w.phase), ["l1", "l2", "l3"]);
  assert.deepEqual(of("bus_main", "rest").map((w) => w.phase), ["l1", "l3"]);
  of("main", "bus_main").forEach((w, n) => assert.deepEqual(w.points.at(-1), of("bus_main", "tap_workshop")[n].points[0]));
  assert.deepEqual(of("string", "behind")[1].points.at(-1), of("hybrid", "behind")[0].points.at(-1), "the hybrid joins L2");
  assert.deepEqual(of("bus_main", "rest")[1].points[0], of("main", "bus_main")[2].points.at(-1));
});

test("a dot stands where three wires meet, and only there", () => {
  assert.equal(layout(DIAGRAM).dots.length, 1);
  const { dots, boxes } = layout(WIRED);
  assert.equal(dots.length, 8, "three where each meter meets the bus, the workshop's tap, L2 behind the contactor");
  assert.ok(dots.some((d) => d.x === boxes.behind.cx && d.y === boxes.behind.cy));
});

test("the wires of a meter pass through it from north to south", () => {
  const { wires, boxes } = layout(WIRED);
  WIRED.lines.forEach((l, i) => wires[i].forEach(({ points }) => {
    for (const [id, [x, y]] of [[l.from, points[0]], [l.to, points.at(-1)]]) {
      const b = boxes[id];
      if (["main", "green"].includes(id)) assert.ok((y === b.y || y === b.y + b.h) && x > b.x && x < b.x + b.w, `${l.from} ${l.to}`);
    }
  }));
});

test("an arrow points along its line and stands clear of a contact; a stub has none", () => {
  const { wires } = layout(WIRED), of = (from, to) => wires[WIRED.lines.findIndex((l) => l.from === from && l.to === to)];
  assert.deepEqual(of("grid", "main").map((w) => w.arrow.angle), [90, 90, 90]);
  assert.equal(of("bus_main", "tap_workshop")[0].arrow.angle, 0);
  assert.equal(of("behind", "green")[0].arrow, null);
  for (const w of of("string", "behind")) assert.ok(w.arrow.y - w.contact.y >= 23, "half a contact and the arrow's own back");
});

test("two lines on one side of a block stand apart", () => {
  const { wires } = layout(DIAGRAM), of = (from, to) => wires[DIAGRAM.lines.findIndex((l) => l.from === from && l.to === to)][0].points;
  assert.ok(of("house", "rest")[0][0] < of("house", "workshop")[0][0]);
});

test("a line without corners of its own turns once; boxes do not overlap", () => {
  const d = { blocks: [{ id: "a", kind: "grid", at: [2, 1] }, { id: "b", kind: "loads", at: [3, 2.5] }], lines: [{ from: "a", to: "b" }] };
  assert.equal(layout(d).wires[0][0].points.length, 3);
  assert.equal(layout(d).boxes.a.x, layout({ ...d, blocks: d.blocks.map((b) => ({ ...b, at: [b.at[0] + 4, b.at[1]] })) }).boxes.a.x, "the picture starts at its first block");
  for (const diagram of [DIAGRAM, WIRED]) for (const boxes of [Object.values(layout(diagram).boxes).filter((b) => b.w)]) for (const a of boxes) for (const b of boxes) assert.ok(a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
});

test("items wrap between them", () => assert.deepEqual(wrap(["washer", "dryer", "floor heating", "hot water"]), ["washer, dryer,", "floor heating,", "hot water"]));

test("a current transformer sits on its phase, clear of the arrow", () => {
  const all = layout(WIRED).wires[WIRED.lines.findIndex((l) => l.ct)];
  assert.deepEqual(all.map((w) => !!w.ct), [false, true, false]);
  assert.ok(Math.abs(all[1].ct.x - all[1].arrow.x) > 30 && all[1].ct.y === all[1].arrow.y);
});

test("a changeover contact: one wire to it, and each line begins at its own output", () => {
  const { wires, changeovers, boxes, today, width } = layout(CHANGEOVER), [{ common, outputs, trunk }] = changeovers;
  assert.equal(wires.length, CHANGEOVER.lines.length);
  assert.deepEqual(trunk.points, [[boxes.solar.x, boxes.solar.cy], [common.x, common.y]]);
  const to = Object.fromEntries(outputs.map((o) => [CHANGEOVER.lines[o.line].to, { o, points: wires[o.line][0].points }]));
  assert.ok(to.string.o.x < common.x && to.hybrid.o.x === common.x && to.string.o.y > common.y);
  for (const [id, { o, points }] of Object.entries(to)) {
    assert.deepEqual(points[0], [o.x, o.y]);
    assert.deepEqual(points.at(-1), [boxes[id].cx, boxes[id].y]);
  }
  assert.equal(width, layout(WIRED).width, "the day stands in room that was free");
  for (const [x, y] of wires.flat().flatMap((w) => w.points)) assert.ok(x > today.x + today.w || y > today.y + today.h);
  for (const b of Object.values(boxes)) assert.ok(b.x >= today.x + today.w || b.y >= today.y + today.h);
});

test("a wire below a changeover contact stays under it when its block has another line on that side", () => {
  const home = { ...CHANGEOVER, blocks: [...CHANGEOVER.blocks, { id: "spare", kind: "grid", at: [2.9, -1] }], lines: [...CHANGEOVER.lines, { from: "spare", to: "hybrid", via: [[2.9, 0.4], [2.5, 0.4]], power: { sum: [] } }] };
  const { wires, changeovers: [{ outputs }] } = layout(home), own = outputs.find((o) => home.lines[o.line].to === "hybrid");
  const points = wires[own.line][0].points;
  assert.deepEqual(points[0], [own.x, own.y]);
  assert.equal(points.at(-1)[0], own.x);
  assert.notEqual(wires.at(-1)[0].points.at(-1)[0], own.x, "the other line stands beside it");
});
