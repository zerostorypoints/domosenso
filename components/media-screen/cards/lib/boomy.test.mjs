import { test } from "node:test";
import assert from "node:assert/strict";
import { boomyData, noteLabel, spokes, gridRows, historyLine, NOTES, NOTE_LO, BIN_HZ, notesFromBass, levelNotes, boomingNotes, LiveBoomy, bassOf } from "./boomy.js";

test("the sensor read: none without it, unavailable or an unknown state", () => {
  assert.equal(boomyData(null).state, "none");
  assert.equal(boomyData({ state: "unavailable", attributes: { state: "ready" } }).state, "none");
  assert.equal(boomyData({ state: "G1", attributes: { state: "odd" } }).state, "none");
  const d = boomyData({ state: "G1", attributes: { state: "ready", top: { note: "G1" }, needed_minutes: 20 } });
  assert.deepEqual([d.state, d.top.note, d.needed], ["ready", "G1", 20]);
});

test("note names in the language's spelling", () => {
  assert.equal(noteLabel("G#1", "C Cis D Dis E F Fis G Gis A B H"), "Gis1");
  assert.equal(noteLabel("A#0", "C Cis D Dis E F Fis G Gis A B H"), "B0");
  assert.equal(noteLabel("B2", "C Cis D Dis E F Fis G Gis A B H"), "H2");
  assert.equal(noteLabel("C#2", "C C♯ D D♯ E F F♯ G G♯ A A♯ B"), "C♯2");
  assert.equal(noteLabel("G1", ""), "G1");
});

test("spokes: A0 at the top, clockwise, C on the octave ticks; booming from the week once ready, else the evening", () => {
  const levels = Array.from({ length: NOTES }, (_, i) => i / 10);
  const sp = spokes({ week: { ready: true, notes: [{ midi: 31 }], levels }, evening: { notes: [{ midi: 40 }], levels } });
  assert.equal(sp.length, 39);
  assert.deepEqual([sp[0].name, sp[0].angle, sp[38].name], ["A0", 0, "B3"]);
  assert.deepEqual(sp.filter((x) => x.octave).map((x) => x.name), ["C1", "C2", "C3"]);
  assert.deepEqual(sp.filter((x) => x.booms).map((x) => x.name), ["G1"]);
  const eve = spokes({ week: { ready: false, notes: [], levels: null }, evening: { notes: [{ midi: 40 }], levels } });
  assert.deepEqual(eve.filter((x) => x.booms).map((x) => x.name), ["E2"]);
  assert.equal(eve[3].week, null);
});

test("the grid: the top three notes as rows, the last seven days as columns, today last; days missing are empty", () => {
  const daily = [{ notes: ["G1"] }, { notes: [] }, { notes: ["G1", "D#2"] }];
  const rows = gridRows({ week: { notes: [{ note: "G1" }, { note: "D#2" }, { note: "B1" }, { note: "C2" }], daily } });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].days, [false, false, false, false, true, false, true]);
  assert.deepEqual(rows[1].days, [false, false, false, false, false, false, true]);
  assert.deepEqual(gridRows({ week: { notes: [], daily: [] }, evening: { notes: [{ note: "E2" }] } })[0].note, "E2");
});

test("the line under the bar: the week once ready, else the evening, else the minutes counted", () => {
  const names = "C Cis D Dis E F Fis G Gis A B H";
  assert.deepEqual(historyLine({ week: { ready: true, notes: [{ note: "G#1" }, { note: "D2" }] } }, names), { key: "card.views.boomy.week", vars: { notes: "Gis1, D2" } });
  assert.deepEqual(historyLine({ week: { ready: false }, evening: { ready: true, notes: [{ note: "E2" }] } }, names).vars.notes, "E2");
  assert.equal(historyLine({ state: "ready", week: { ready: true, notes: [] }, evening: { ready: true, notes: [] } }, names).key, "card.views.boomy.nothing");
  assert.deepEqual(historyLine({ state: "listening", evening: { minutes: 12.7 }, needed: 20 }, names), { key: "card.views.boomy.collecting", vars: { n: 12, of: 20 } });
  assert.equal(historyLine({ state: "none" }, names), null);
});

// a type-2 frame: every bin 40 dB below ref, the note `boost` dB louder
const G1 = 31 - NOTE_LO;
function frame(boost, refDb = 10, note = G1) {
  const mag = new Float32Array(205).fill(40);
  for (let i = 0; i < mag.length; i++) if (Math.round(12 * Math.log2((i + 1) * BIN_HZ / 440)) + 69 - NOTE_LO === note) mag[i] = 40 - boost;
  return { mag, refDb };
}

test("live: a note's mean power per bin in absolute dB; levelled against its neighbours", () => {
  const db = notesFromBass(frame(9).mag, 10);
  assert.equal(db.length, NOTES);
  assert.ok(Math.abs(db[G1] - (10 - 31)) < 1e-6 && Math.abs(db[G1 + 3] - (10 - 40)) < 1e-6);
  const lev = levelNotes(db);
  assert.ok(Math.abs(lev[G1] - 9) < 1e-6 && Math.abs(lev[G1 + 3]) < 1e-6);
  assert.deepEqual(boomingNotes(lev), [G1]);
  assert.equal(notesFromBass(new Float32Array(205).fill(127.5), 10), null, "no reading");
});

test("live: the leader is the note booming now, over the last seconds; silence and a stale feed give none", () => {
  const L = new LiveBoomy();
  L.put([["a", frame(0, -30)]], 0);                                   // the quiet room: the floor
  for (let t = 1; t <= 20; t++) L.put([["a", frame(12)]], t * 500);   // music with G1 12 dB up
  let r = L.read(10000);
  assert.ok(r.music);
  assert.equal(r.leader.index, G1);
  assert.ok(Math.abs(r.leader.db - 12) < 0.1);
  assert.equal(L.read(10000 + 3500).leader, null, "no frame for over 3 s");
  const Q = new LiveBoomy();
  for (let t = 0; t <= 10; t++) Q.put([["a", frame(12, -30)]], t * 500);
  assert.equal(Q.read(5000).music, false, "no louder than the floor: no music");
  assert.equal(Q.read(5000).leader, null);
});

test("live: a new note takes over only 1 dB higher than the one shown; the sensor's board is preferred", () => {
  const L = new LiveBoomy();
  L.put([["a", frame(0, -30)]], 0);
  for (let t = 1; t <= 20; t++) L.put([["a", frame(8)]], t * 500);
  assert.equal(L.read(10000).leader.index, G1);
  const two = (b1, b2) => { const f = frame(b1); const g = frame(b2, 10, G1 + 7); for (let i = 0; i < f.mag.length; i++) f.mag[i] = Math.min(f.mag[i], g.mag[i]); return f; };
  for (let t = 21; t <= 60; t++) L.put([["a", two(8, 8.5)]], t * 500);
  assert.equal(L.read(30000).leader.index, G1, "0.5 dB higher: G1 stays");
  for (let t = 61; t <= 100; t++) L.put([["a", two(8, 10)]], t * 500);
  assert.equal(L.read(50000).leader.index, G1 + 7, "2 dB higher: D2 takes over");
  const B = new LiveBoomy();
  B.put([["a", frame(0)], ["b", frame(6)]], 0, "b");
  assert.equal(B.mac, "b");
});

test("bassOf reads the payload's ref and magnitudes", () => {
  const buf = new ArrayBuffer(10 + 2 * 3), v = new DataView(buf);
  v.setInt8(8, -12); v.setUint8(9, 3); v.setUint8(10, 20); v.setUint8(11, 255); v.setUint8(12, 0);
  const b = bassOf(v);
  assert.equal(b.refDb, -12);
  assert.deepEqual([...b.mag], [10, 127.5, 0]);
});
