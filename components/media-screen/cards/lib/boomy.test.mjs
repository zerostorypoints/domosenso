import { test } from "node:test";
import assert from "node:assert/strict";
import { boomyData, noteLabel, spokes, NOTES, NOTE_LO, BIN_HZ, COLS, notesFromBass, levelNotes, boomingNotes, LiveBoomy, bassOf } from "./boomy.js";

test("the sensor read: none without it, unavailable or an unknown state", () => {
  assert.equal(boomyData(null).state, "none");
  assert.equal(boomyData({ state: "unavailable", attributes: { state: "ready" } }).state, "none");
  assert.equal(boomyData({ state: "G1", attributes: { state: "odd" } }).state, "none");
  const d = boomyData({ state: "G1", attributes: { state: "ready", top: { note: "G1" }, needed_minutes: 20 } });
  assert.deepEqual([d.state, d.top.note, d.needed], ["ready", "G1", 20]);
});

test("spokes: A0 at the top, clockwise; C on the octave ticks", () => {
  const sp = spokes();
  assert.equal(sp.length, 39);
  assert.deepEqual([sp[0].name, sp[0].angle, sp[38].name], ["A0", 0, "B3"]);
  assert.deepEqual(sp.filter((x) => x.octave).map((x) => x.name), ["C1", "C2", "C3"]);
});

test("note names in the language's spelling", () => {
  assert.equal(noteLabel("G#1", "C Cis D Dis E F Fis G Gis A B H"), "Gis1");
  assert.equal(noteLabel("A#0", "C Cis D Dis E F Fis G Gis A B H"), "B0");
  assert.equal(noteLabel("B2", "C Cis D Dis E F Fis G Gis A B H"), "H2");
  assert.equal(noteLabel("C#2", "C C♯ D D♯ E F F♯ G G♯ A A♯ B"), "C♯2");
  assert.equal(noteLabel("G1", ""), "G1");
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

test("the track: its average and grid over the music it heard; a new track starts over, the same key keeps it", () => {
  const L = new LiveBoomy();
  let col = 0;
  L.track("a\u0000x", () => col);
  L.put([["a", frame(0, -30)]], 0);
  for (let t = 1; t <= 20; t++) { col = t <= 10 ? 0 : 5; L.put([["a", frame(t <= 10 ? 9 : 3)]], t * 500); }
  let tr = L.trackRead();
  assert.deepEqual(tr.booms, [G1]);
  assert.ok(Math.abs(tr.levels[G1] - 6) < 1e-6, "the mean of 9 and 3");
  assert.equal(tr.rows.length, 1);
  assert.equal(tr.rows[0].cells.length, COLS);
  assert.ok(Math.abs(tr.rows[0].cells[0] - 9 / 12) < 1e-6 && Math.abs(tr.rows[0].cells[5] - 3 / 12) < 1e-6);
  assert.equal(tr.rows[0].cells[1], null, "a part not played yet");
  L.track("a\u0000x", () => col);
  assert.equal(L.trackRead().booms.length, 1, "the same track keeps its average");
  L.track("b\u0000y", () => null);
  assert.deepEqual(L.trackRead(), { levels: null, booms: [], rows: [] }, "the next track starts over");
});

test("live, against flicker: a booming note stays over 2 dB and 3 s after it drops; music and the leader hold 3 s", () => {
  const L = new LiveBoomy();
  L.put([["a", frame(0, -30)]], 0);
  for (let t = 1; t <= 20; t++) L.put([["a", frame(6)]], t * 500);
  assert.equal(L.read(10000).leader.index, G1);
  for (let t = 21; t <= 40; t++) L.put([["a", frame(2.5)]], t * 500);   // under 3 dB, over 2 dB
  assert.deepEqual(L.read(20000).booms, [G1], "kept while over 2 dB");
  for (let t = 41; t <= 60; t++) L.put([["a", frame(0)]], t * 500);
  const at = (ms) => L.read(ms).booms.includes(G1);
  // the average falls under 2 dB within a few seconds of flat frames; the note then holds 3 s more
  let gone = null;
  for (let ms = 20500; ms <= 30000; ms += 500) { if (!at(ms)) { gone = ms; break; } }
  assert.ok(gone !== null, "it does go");
  const Q = new LiveBoomy();
  Q.put([["a", frame(0, -30)]], 0);
  for (let t = 1; t <= 10; t++) Q.put([["a", frame(6)]], t * 500);
  assert.equal(Q.read(5000).music, true);
  Q.put([["a", frame(6, -30)]], 5500);                                   // one quiet frame
  assert.equal(Q.read(5600).music, true, "a moment's quiet: music holds");
  assert.equal(Q.read(5600).leader?.index, G1, "the note holds");
});

test("live: the quiet floor is kept per board in the store, so a page loaded during music still hears music", () => {
  const mem = new Map(), store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  let wall = 1_000_000;
  const A = new LiveBoomy({ store, wall: () => wall });
  A.put([["a", frame(0, -30)]], 0);                                  // the quiet room
  for (let t = 1; t <= 30; t++) A.put([["a", frame(6)]], t * 500);   // music; the floor is stored
  assert.ok(mem.has("media-screen.boomy.floor.a"));
  wall += 60_000;                                                    // a reload a minute later, music playing
  const B = new LiveBoomy({ store, wall: () => wall });
  for (let t = 0; t <= 10; t++) B.put([["a", frame(6)]], t * 500);
  assert.equal(B.read(5000).music, true, "the stored floor: music at once");
  const C = new LiveBoomy();
  for (let t = 0; t <= 10; t++) C.put([["a", frame(6)]], t * 500);
  assert.equal(C.read(5000).music, false, "without a store it takes the music for the quiet");
  const broken = new LiveBoomy({ store: { getItem: () => "{oops", setItem: () => { throw new Error("full"); } } });
  for (let t = 0; t <= 10; t++) broken.put([["a", frame(6)]], t * 500);
  assert.equal(broken.read(5000).levels.length, NOTES, "a broken store changes nothing else");
});
