// Where the blocks and lines of a description stand, in the drawing's own units. No DOM.
const COL = 250, ROW = 120, WIDTH = 202, HEIGHT = 84, LINE = 16, EDGE = 14, APART = 14, LETTERS = 20, WIRE = 16, CONTACT = 17;
const PHASES = { l1: -1, l2: 0, l3: 1 };
// A changeover contact: how far its outputs stand below its common point, and beside each other.
const DROP = 36, SPREAD = 28, STATS = { w: 420, h: 96 };

export function wrap(items = []) {
  const out = [];
  items.forEach((item, i) => {
    const text = i < items.length - 1 ? `${item},` : item, last = out.at(-1);
    if (last != null && last.length + 1 + text.length <= LETTERS) out[out.length - 1] = `${last} ${text}`;
    else out.push(text);
  });
  return out;
}

// {width, height, boxes: {id: {x, y, w, h, cx, cy, items: lines of text}},
//  wires: [per line its wires: {phase, points, contact: {x, y, vertical}, arrow: {x, y, angle} or null,
//  ct: {x, y, label: {x, y}} or null}],
//  dots: [{x, y}, where three or more wires meet, or wires of a bus turn into a drop]}
// A line with `wires: true` is drawn as one wire per phase, L1 above or left of L2, L3 below or right of it, so
// that wires of the same phase meet at a junction; any other line is one wire. An arrow points from `from` to `to`.
// changeovers: [{id, common: {x, y}, outputs: [{line, x, y}], trunk: one wire}]: a switch with a place is one contact. One wire
// leads from the block its lines come from to its common point, and each line begins at an output, in the order of where they lead.
// today: {x, y, w, h} where the day's numbers stand, or null.
export function layout({ blocks: own, lines: all, switches = {}, today = null }) {
  const lines = [...all], blocks = [...own], places = [];
  for (const [id, { at: [c, r] }] of Object.entries(switches)) {
    const mine = all.map((l, i) => ({ l, i, to: own.find((b) => b.id === l.to)?.at[0] })).filter(({ l }) => l.switch === id);
    if (!mine.length) continue;
    const outputs = mine.map(({ l, i, to }) => {
      const point = `${id} ${i}`, side = Math.sign(to - c);
      blocks.push({ id: point, kind: "point", at: [c + side * SPREAD / COL, r + DROP / ROW] });
      lines[i] = { from: point, to: l.to, power: l.power };
      return { line: i, point };
    });
    blocks.push({ id: `${id} common`, kind: "point", at: [c, r] });
    places.push({ id, outputs, trunk: lines.push({ from: mine[0].l.from, to: `${id} common`, power: mine[0].l.power }) - 1 });
  }
  const corners = [...blocks, ...(today ? [today] : [])], left = Math.min(...corners.map((b) => b.at[0])), top = Math.min(...corners.map((b) => b.at[1]));
  const at = ([c, r]) => [EDGE + WIDTH / 2 + (c - left) * COL, EDGE + HEIGHT / 2 + (r - top) * ROW];
  const boxes = Object.fromEntries(blocks.map((b) => {
    const [cx, cy] = at(b.at), items = wrap(b.items);
    if (b.kind === "junction" || b.kind === "point") return [b.id, { x: cx, y: cy, w: 0, h: 0, cx, cy, items }];
    return [b.id, { x: cx - WIDTH / 2, y: cy - HEIGHT / 2, w: WIDTH, h: HEIGHT + Math.max(0, items.length - 1) * LINE, cx, cy, items }];
  }));

  // Each line as segments, horizontal and vertical in turn: {across: its x or y, vertical, sign}.
  const roads = lines.map((l) => {
    const points = [at(blocks.find((b) => b.id === l.from).at), ...(l.via ?? []).map(at), at(blocks.find((b) => b.id === l.to).at)];
    const segments = [];
    const go = (a, b) => {
      if (a[0] === b[0] && a[1] === b[1]) return;
      if (a[0] !== b[0] && a[1] !== b[1]) { go(a, [b[0], a[1]]); go([b[0], a[1]], b); return; }
      const vertical = a[0] === b[0], last = segments.at(-1);
      if (last?.vertical === vertical) { last.sign = Math.sign(vertical ? b[1] - a[1] : b[0] - a[0]); return; }
      segments.push({ vertical, across: vertical ? a[0] : a[1], sign: Math.sign(vertical ? b[1] - a[1] : b[0] - a[0]) });
    };
    for (let i = 1; i < points.length; i++) go(points[i - 1], points[i]);
    return { l, segments, start: points[0], end: points.at(-1) };
  });

  // Lines on the same side of a block run side by side, in the order of where they lead.
  // The wire at a changeover contact stays under it: the others stand beside that one.
  const sides = {}, points = new Set(blocks.filter((b) => b.kind === "point").map((b) => b.id));
  roads.forEach(({ l, segments, start, end }, i) => {
    if (l.wires) return;
    const first = segments[0], last = segments.at(-1), fixed = segments.length === 1 && (points.has(l.from) || points.has(l.to));
    (sides[`${l.from} ${first.vertical} ${first.sign}`] ??= []).push({ i, end: 0, fixed, to: end[first.vertical ? 0 : 1] });
    (sides[`${l.to} ${last.vertical} ${-last.sign}`] ??= []).push({ i, end: 1, fixed, to: start[last.vertical ? 0 : 1] });
  });
  const shift = lines.map(() => [0, 0]);
  for (const side of Object.values(sides)) {
    side.sort((a, b) => a.to - b.to);
    const still = side.findIndex((s) => s.fixed), middle = still < 0 ? (side.length - 1) / 2 : still;
    side.forEach((s, n) => { shift[s.i][s.end] = (n - middle) * APART; });
  }

  const path = ({ l, segments }, i, off) => {
    const s = segments.map((x) => ({ ...x, across: x.across + off }));
    if (s.length === 1) s[0].across += shift[i][0] || shift[i][1];
    else { s[0].across += shift[i][0]; s.at(-1).across += shift[i][1]; }
    const edge = (id, seg, sign) => {
      const b = boxes[id];
      if (!b.w) return seg.vertical ? [seg.across, b.cy + off] : [b.cx + off, seg.across];
      return seg.vertical ? [seg.across, sign > 0 ? b.y + b.h : b.y] : [sign > 0 ? b.x + b.w : b.x, seg.across];
    };
    const corners = s.slice(1).map((b, n) => (b.vertical ? [b.across, s[n].across] : [s[n].across, b.across]));
    return [edge(l.from, s[0], s[0].sign), ...corners, edge(l.to, s.at(-1), -s.at(-1).sign)];
  };
  // A contact stands in the middle of a line's longest part, the arrow there or, beside a contact, after it;
  // those of its wires stand in one row.
  const wires = roads.map((road, i) => {
    // At a junction the outer wires of a bus end earlier or later than the middle one: keep clear of them all.
    const points = path(road, i, 0), clear = (n, way) => {
      const id = n === 0 ? road.l.from : n === points.length - 1 ? road.l.to : null, by = road.l.wires && id && !boxes[id].w ? WIRE : 0;
      return [points[n][0] + way[0] * by, points[n][1] + way[1] * by];
    };
    const parts = points.slice(1).map((q, n) => {
      const p = points[n], way = [Math.sign(q[0] - p[0]), Math.sign(q[1] - p[1])], a = clear(n, way), b = clear(n + 1, way.map((v) => -v));
      return { a, b, long: (b[0] - a[0]) * way[0] + (b[1] - a[1]) * way[1] };
    });
    const { a, b, long } = parts.reduce((x, y) => (y.long > x.long + 0.5 ? y : x)), way = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])], vertical = way[0] === 0;
    const on = road.l.on_when ? (long / 2 + CONTACT) / 2 : 0, room = long >= (on ? 2 * CONTACT + 26 : 26);
    return (road.l.wires ? Object.keys(road.l.phases).sort() : [null]).map((phase) => {
      const off = phase ? PHASES[phase] * WIRE : 0, x = (a[0] + b[0]) / 2 + (vertical ? off : 0), y = (a[1] + b[1]) / 2 + (vertical ? 0 : off);
      // A current transformer: a ring on its wire, its name beside all wires of the line.
      const t = 0.22, ct = road.l.ct === phase && phase ? { x: vertical ? x : a[0] + (b[0] - a[0]) * t, y: vertical ? a[1] + (b[1] - a[1]) * t : y } : null;
      if (ct) ct.label = vertical ? { x: x - off + 2 * WIRE + 10, y: ct.y + 5 } : { x: ct.x, y: y - off - WIRE - 12 };
      return { phase, ct, points: path(road, i, off), contact: { x, y, vertical }, arrow: room ? { x: x + way[0] * on, y: y + way[1] * on, angle: Math.atan2(way[1], way[0]) * 180 / Math.PI } : null };
    });
  });
  const paths = wires.flat().map((w) => w.points), ends = {};
  for (const b of blocks) if (b.kind === "junction") lines.forEach((l, i) => wires[i].forEach((w) => {
    if (l.from !== b.id && l.to !== b.id) return;
    const [x, y] = !l.wires ? [boxes[b.id].cx, boxes[b.id].cy] : l.from === b.id ? w.points[0] : w.points.at(-1);
    const [p, q] = l.from === b.id ? w.points : w.points.slice(-2), e = (ends[`${b.id} ${x} ${y}`] ??= { x, y, n: 0, ways: new Set() });
    e.n++;
    if (l.wires) e.ways.add(p[0] === q[0]);
  }));
  const dots = Object.values(ends).filter((e) => e.n > 2 || e.ways.size > 1).map(({ x, y }) => ({ x, y }));
  const [x, y] = today ? at(today.at) : [];
  const stats = today && { x: x - WIDTH / 2, y: y - HEIGHT / 2, ...STATS };
  const spot = (id) => ({ x: boxes[id].cx, y: boxes[id].cy });
  const changeovers = places.map(({ id, outputs, trunk }) => ({ id, common: spot(`${id} common`), outputs: outputs.map(({ line, point }) => ({ line, ...spot(point) })), trunk: wires[trunk][0] }));
  const taken = [...Object.values(boxes), ...(stats ? [stats] : [])];
  return { boxes, wires: wires.slice(0, all.length), dots, changeovers, today: stats, width: Math.max(...taken.map((b) => b.x + b.w), ...paths.flat().map((p) => p[0])) + EDGE, height: Math.max(...taken.map((b) => b.y + b.h), ...paths.flat().map((p) => p[1])) + EDGE };
}
