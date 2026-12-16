import { test } from "node:test";
import assert from "node:assert/strict";
import { roomCurveData, pickBoard, trustShare, noteWeight, axis, curveRuns, modelFit, easeCurve, boardNames, notesHz, NOTES, dbRange, noteBars } from "./room-curve.js";

// Fictional boards: the reference near the speakers, three others.
const REF = "aa:bb:cc:dd:ee:10";
const SOFA = "aa:bb:cc:dd:ee:11", DESK = "aa:bb:cc:dd:ee:12", DOOR = "aa:bb:cc:dd:ee:13";
const flat = (v) => new Array(NOTES).fill(v);
const board = (mac, db, coh = 0.9, extra = {}) => ({ mac, db: typeof db === "number" ? flat(db) : db, coherence: typeof coh === "number" ? flat(coh) : coh,
  delay_ms: 2.1, ready: true, minutes: 42, peak: { note: "E1", hz: 41.2, db: 9.1 }, ...extra });
const sensor = (attrs, state = "42") => ({ state, attributes: { state: "ready", reference: REF, horizon: "long", notes: notesHz(), needed_minutes: 10, minutes: 42, boards: [], ...attrs } });

test("roomCurveData: the contract read; no sensor, unavailable or an unknown state is none", () => {
  assert.equal(roomCurveData(null).state, "none");
  assert.equal(roomCurveData({ state: "unavailable", attributes: { state: "ready" } }).state, "none");
  assert.equal(roomCurveData(sensor({ state: "odd" })).state, "none");
  const d = roomCurveData(sensor({ boards: [board("AA:BB:CC:DD:EE:11", 3)] }));
  assert.equal(d.state, "ready");
  assert.equal(d.reference, REF);
  assert.equal(d.horizon, "long");
  assert.equal(d.needed, 10);
  assert.equal(d.minutes, 42);
  assert.equal(d.boards[0].mac, SOFA, "MACs lower case");
  assert.deepEqual(d.boards[0].peak, { note: "E1", hz: 41.2, db: 9.1 });
  const short = roomCurveData(sensor({ boards: [{ mac: DESK, db: [1, 2], coherence: null, peak: null }] }));
  assert.equal(short.boards[0].db.length, NOTES, "a list of the wrong length: no readings");
  assert.ok(short.boards[0].db.every((v) => v === null));
  assert.equal(short.boards[0].peak, null);
  assert.equal(roomCurveData(sensor({ state: "listening", minutes: 4.6 })).minutes, 4.6);
});

test("pickBoard: the override; else the farthest placed board; else the largest mean |dB|; ready ones first", () => {
  const data = roomCurveData(sensor({ boards: [board(SOFA, 2), board(DESK, -6), board(DOOR, 4)] }));
  assert.equal(pickBoard(data), DESK, "no plan: the curve that differs most");
  const at = new Map([[REF, { x: 0, y: 0 }], [SOFA, { x: 4, y: 3 }], [DESK, { x: 1, y: 1 }], [DOOR, { x: 2, y: 2 }]]);
  assert.equal(pickBoard(data, { positions: at }), SOFA, "the plan: the farthest from the reference");
  assert.equal(pickBoard(data, { positions: new Map([[SOFA, { x: 4, y: 3 }]]) }), DESK, "the reference not placed: by level");
  assert.equal(pickBoard(data, { override: "AA:BB:CC:DD:EE:13", positions: at }), DOOR, "room_curve_board wins");
  assert.equal(pickBoard(data, { override: "aa:bb:cc:dd:ee:99" }), DESK, "an override the sensor does not list: ignored");
  const some = roomCurveData(sensor({ boards: [board(SOFA, 2), board(DESK, -6, 0.9, { ready: false })] }));
  assert.equal(pickBoard(some), SOFA, "a ready board before one still listening");
  assert.equal(pickBoard(roomCurveData(sensor({}))), null);
});

test("trustShare and noteWeight: γ² ≥ 0.8 full, 0.3-0.8 faint, under 0.3 or no reading a gap", () => {
  const coh = flat(0.9).map((v, i) => (i < 13 ? 0.5 : i < 20 ? 0.1 : v));
  assert.equal(trustShare(coh), 19 / 39);
  assert.equal(trustShare(flat(null)), 0);
  assert.deepEqual([noteWeight(3, 0.85), noteWeight(3, 0.8), noteWeight(3, 0.5), noteWeight(3, 0.29), noteWeight(null, 0.9), noteWeight(3, null)],
    ["full", "full", "faint", null, null, null]);
});

test("axis: A0 left, B3 right, one step per semitone; +18 top, −18 bottom, clamped; 0 and ±12 lines; C1 C2 C3", () => {
  const ax = axis(380, 360);
  assert.equal(ax.x(0), 0);
  assert.equal(ax.x(38), 380);
  assert.equal(ax.x(19), 190, "straight, not log: the middle note in the middle");
  assert.deepEqual([ax.y(18), ax.y(0), ax.y(-18), ax.y(30), ax.y(-30)], [0, 180, 360, 0, 360]);
  assert.deepEqual(ax.grid.map((g) => [g.db, g.y]), [[12, 60], [0, 180], [-12, 300]]);
  assert.deepEqual(ax.marks.map((m) => m.name), ["C1", "C2", "C3"]);
  assert.deepEqual(ax.marks.map((m) => m.x), [3, 15, 27].map((i) => (i / 38) * 380));
});

test("axis, Amendment 3: a fitted range; a line at 0 and every 12 dB inside it", () => {
  const ax = axis(380, 360, { lo: -24, hi: 12 });
  assert.deepEqual([ax.y(12), ax.y(0), ax.y(-24), ax.y(-30)], [0, 120, 360, 360]);
  assert.deepEqual(ax.grid.map((g) => g.db), [12, 0, -12, -24]);
  assert.deepEqual([ax.lo, ax.hi], [-24, 12]);
});

test("dbRange: ±12 at least, widened in 6 dB steps by every drawn note, at most ±36; gaps and unknown notes do not count", () => {
  const one = (db, coherence = flat(0.9)) => dbRange([{ db, coherence }]);
  assert.deepEqual(one(flat(0)), { lo: -12, hi: 12 });
  assert.deepEqual(one(flat(0).map((v, i) => (i === 3 ? -19.4 : i === 9 ? 13 : v))), { lo: -24, hi: 18 });
  assert.deepEqual(one(flat(0).map((v, i) => (i === 3 ? -19.4 : v)), flat(0.9).map((v, i) => (i === 3 ? 0.2 : v))), { lo: -12, hi: 12 }, "a gap (γ² < 0.3) is not drawn");
  assert.deepEqual(one(flat(0).map((v, i) => (i === 3 ? -19.4 : v)), flat(0.9).map((v, i) => (i === 3 ? 0.5 : v))), { lo: -24, hi: 12 }, "a faint note is drawn");
  assert.deepEqual(one(flat(-50)), { lo: -36, hi: 12 });
  assert.deepEqual(dbRange([{ db: flat(0).map((v, i) => (i === 0 ? 20 : v)), coherence: null }, null, { db: null }]), { lo: -12, hi: 24 }, "the model: every known note");
});

test("noteBars: a bar per drawn note from 0 dB, full or faint, none for a gap", () => {
  const ax = axis(380, 360);
  const db = flat(0).map((_, i) => i - 19);
  const coh = flat(0.9).map((v, i) => (i < 2 ? 0.1 : i < 5 ? 0.5 : v));
  const bars = noteBars(db, coh, ax);
  assert.equal(bars.length, 37);
  assert.deepEqual(bars.slice(0, 4).map((b) => [b.i, b.weight]), [[2, "faint"], [3, "faint"], [4, "faint"], [5, "full"]]);
  assert.deepEqual([bars[0].x, bars[0].y0, bars[0].y], [ax.x(2), ax.y(0), ax.y(-17)]);
  assert.deepEqual(noteBars(null, null, ax), []);
});

test("curveRuns: the shown board's drawing data: full runs, faint runs, gaps; the model all full", () => {
  const ax = axis(380, 360);
  const db = flat(0).map((_, i) => i - 19);
  const coh = flat(0.9).map((v, i) => (i >= 10 && i < 15 ? 0.5 : i === 25 ? 0.1 : v));
  const runs = curveRuns(db, coh, ax);
  // 0-9 full, 9-15 faint (each segment touching a faint note), 15-24 full, gap at 25, 26-38 full
  assert.deepEqual(runs.map((r) => [r.weight, r.points.length]), [["full", 10], ["faint", 7], ["full", 10], ["full", 13]]);
  assert.deepEqual(runs[0].points[0], [0, ax.y(-19)]);
  const model = curveRuns(db.map((v, i) => (i === 5 ? null : v)), null, ax);
  assert.deepEqual(model.map((r) => [r.weight, r.points.length]), [["full", 5], ["full", 33]]);
  assert.deepEqual(curveRuns(flat(null), flat(0.9), ax), []);
});

test("modelFit: RMS over the trusted notes: ±3 dB fits, ±6 roughly, more does not fit; none without a model", () => {
  const db = flat(0).map((_, i) => Math.sin(i));
  const coh = flat(0.9).map((v, i) => (i % 2 ? 0.2 : v));
  const off = (d) => db.map((v, i) => v + (i % 2 ? 40 : d));
  assert.equal(modelFit(db, coh, off(2.9)).cls, "fits", "the untrusted notes (40 dB off) do not count");
  assert.equal(modelFit(db, coh, off(3)).cls, "fits");
  assert.equal(modelFit(db, coh, off(-5)).cls, "roughly");
  assert.equal(modelFit(db, coh, off(6.5)).cls, "no_fit");
  assert.ok(Math.abs(modelFit(db, coh, off(4)).rms - 4) < 1e-9);
  assert.equal(modelFit(db, coh, null), null);
  assert.equal(modelFit(db, flat(0.1), off(0)), null, "fewer than 3 trusted notes: no verdict");
});

test("easeCurve: a step of the way; a new or gone note at once", () => {
  assert.deepEqual(easeCurve(null, [1, 2], 0.5), [1, 2]);
  assert.deepEqual(easeCurve([0, null, 4], [2, 3, null], 0.5), [1, 3, null]);
});

test("boardNames: Home Assistant's device names by MAC, the shared words cut; the sensor's; else the MAC's tail", () => {
  const hass = { devices: {
    d1: { name: "Audio sensor Sofa", connections: [["mac", "AA:BB:CC:DD:EE:11"]] },
    d2: { name: "Audio sensor Desk", name_by_user: null, connections: [["mac", DESK]] },
    d3: { name: "x", name_by_user: "Audio sensor Door", connections: [["mac", DOOR]] },
  } };
  assert.deepEqual([...boardNames(hass, [SOFA, DESK, DOOR]).values()], ["Sofa", "Desk", "Door"]);
  const none = boardNames({}, [SOFA, "aa:bb:cc:dd:ee:14"], new Map([[SOFA, "Shelf"]]));
  assert.deepEqual([...none.values()], ["Shelf", "ee:14"]);
  assert.deepEqual([...boardNames(hass, [SOFA]).values()], ["Audio sensor Sofa"], "one name: nothing to cut");
});

test("boardNames: a MAC on several devices (a router's host name too) takes the board's own name (SPEC-090 Amendment 1)", () => {
  const hass = { devices: {
    r1: { name: "audio-sensor-sofa", connections: [["mac", SOFA]] },
    d1: { name: "Audio sensor Living room · sofa", connections: [["mac", SOFA]] },
    d2: { name: "Audio sensor Living room · desk", connections: [["mac", DESK]] },
    r2: { name: "audio-sensor-desk", connections: [["mac", DESK]] },
  } };
  assert.deepEqual([...boardNames(hass, [SOFA, DESK]).values()], ["sofa", "desk"]);
});

// ---- SPEC-091: before and after ----------------------------------------------------------------------------

import { compareData, compareHeadline } from "./room-curve.js";

test("compareData: null without a mark; the contract read, MACs lower case, at most five changes", () => {
  assert.equal(roomCurveData(sensor({})).compare, null);
  assert.equal(compareData(null), null);
  assert.equal(compareData({ state: "odd" }), null, "an unknown state: no comparison");
  const changed = Array.from({ length: 7 }, (_, i) => ({ note: "E1", hz: 41.2, db: -4 + i }));
  const c = roomCurveData(sensor({ compare: { since: "2026-12-14T21:30:00Z", state: "ready", before_minutes: 42, after_minutes: 14,
    needed_minutes: 10, spread_before: 4.1, spread_after: 2.3,
    boards: [{ mac: "AA:BB:CC:DD:EE:11", before: { db: flat(1), coherence: flat(0.9) }, after: { db: flat(2), coherence: flat(0.85) }, changed }] } })).compare;
  assert.equal(c.state, "ready");
  assert.deepEqual([c.beforeMinutes, c.afterMinutes, c.needed, c.spreadBefore, c.spreadAfter], [42, 14, 10, 4.1, 2.3]);
  assert.equal(c.boards[0].mac, SOFA);
  assert.equal(c.boards[0].after.db[0], 2);
  assert.equal(c.boards[0].changed.length, 5);
  const listening = compareData({ state: "listening", spread_after: null, boards: [{ mac: DESK, before: { db: flat(1), coherence: flat(0.9) }, after: { db: [1], coherence: null } }] });
  assert.equal(listening.spreadAfter, null);
  assert.ok(listening.boards[0].after.db.every((v) => v === null), "a list of the wrong length: no readings");
  assert.deepEqual(listening.boards[0].changed, []);
});

test("compareHeadline: more even, less even, no clear change under 0.5 dB, not enough notes", () => {
  const h = (b, a) => compareHeadline({ spreadBefore: b, spreadAfter: a });
  assert.deepEqual(h(4.1, 2.3), { cls: "more_even", delta: -1.8 });
  assert.deepEqual(h(2.3, 4.1), { cls: "less_even", delta: 1.8 });
  assert.equal(h(4.1, 3.7).cls, "no_change");
  assert.equal(h(4.1, 4.5).cls, "no_change");
  assert.equal(h(4.1, 3.6).cls, "more_even", "−0.5 dB as shown is a change");
  assert.deepEqual(h(null, 3), { cls: "no_notes", delta: null });
  assert.equal(h(3, null).cls, "no_notes");
  assert.equal(compareHeadline(null).cls, "no_notes");
});
