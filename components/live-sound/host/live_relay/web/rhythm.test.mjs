// SPEC-085 §6: derived frames in the client, the rhythm a page draws from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANALYSIS_SOURCE, Latest, decodeMessage, decodeRhythm, rhythmAt } from "./live-core.js";

const SRC = [0x02, 0x44, 0x53, 0x41, 0x00, 0x00];
const BOARD = [0xaa, 0xbb, 0xcc, 0x00, 0x00, 0x01];

function relay(frame, { mac = SRC, ageUs = 30000, rxMs = 1e12 } = {}) {
  const b = Buffer.alloc(19 + frame.length);
  b.writeDoubleLE(rxMs, 0);
  b.writeInt32LE(ageUs, 8);
  Buffer.from(mac).copy(b, 12);
  frame.copy(b, 19);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
function header(type, grid) {
  const h = Buffer.alloc(19);
  h.write("DS", 0); h[2] = 1; h[3] = type; h[4] = 1; h.writeUInt16LE(1, 5);
  h.writeBigInt64LE(BigInt(grid), 7);
  return h;
}
function rhythmFrame(grid, { bpm = 120, conf = 200, state = 2, nextUs = 0, periodUs = 500000, index = 7 } = {}) {
  const p = Buffer.alloc(24);
  p.writeUInt16LE(Math.round(bpm * 100), 0); p[2] = conf; p[3] = state;
  p.writeBigUInt64LE(BigInt(nextUs), 4); p.writeUInt32LE(periodUs, 12); p.writeUInt32LE(index, 16); p[20] = 0;
  return Buffer.concat([header(16, grid), p]);
}
const startUs = (grid) => Math.floor((grid * 128000) / 6);

test("derived types 16-31 decode with a body; others stay unknown", () => {
  for (const t of [16, 31]) assert.equal(decodeMessage(relay(Buffer.concat([header(t, 5), Buffer.alloc(3)]))).type, t);
  for (const t of [5, 15, 32]) assert.equal(decodeMessage(relay(Buffer.concat([header(t, 5), Buffer.alloc(30)]))), null);
  const r = decodeRhythm(decodeMessage(relay(rhythmFrame(5, { bpm: 118.25 }))));
  assert.equal(r.bpm, 118.25); assert.equal(r.state, "locked"); assert.equal(r.beatIndex, 7);
  assert.equal(decodeRhythm(decodeMessage(relay(Buffer.concat([header(16, 5), Buffer.alloc(10)])))), null);
});

test("derived frames alone never make the feed live", () => {
  const l = new Latest();
  l.put(decodeMessage(relay(rhythmFrame(5))), 1000);
  assert.equal(l.status(1010), "down");
  assert.deepEqual(l.macs(16), [ANALYSIS_SOURCE]);
});

test("next beat placed from receipt, age and the beat's TSF, rolled forward", () => {
  const grid = 3_000_000;
  const ageUs = 40000;
  // receipt's TSF = frame start + age; the next beat 200 ms after that
  const nextUs = startUs(grid) + ageUs + 200000;
  const msg = decodeMessage(relay(rhythmFrame(grid, { nextUs, periodUs: 500000 }), { ageUs }));
  const at = 5_000_000, origin = 4_000_000;
  let r = rhythmAt({ msg, at }, at + 10, origin);
  assert.ok(Math.abs(r.nextBeatAt - (at + 200 - origin)) < 1e-6);
  assert.equal(r.periodMs, 500); assert.equal(r.beatIndex, 7);
  r = rhythmAt({ msg, at }, at + 760, origin);            // that beat passed, and the next too
  assert.ok(Math.abs(r.nextBeatAt - (at + 1200 - origin)) < 1e-6);
  assert.equal(r.beatIndex, 9);
});

test("stale after 1 s, unknown age gives no beat time, none has no beat", () => {
  const msg = decodeMessage(relay(rhythmFrame(10, { nextUs: 1e9 })));
  assert.equal(rhythmAt({ msg, at: 0 }, 971, 0), null);       // 30 ms at the relay + 971 ms since
  assert.notEqual(rhythmAt({ msg, at: 0 }, 969, 0), null);
  const unknown = decodeMessage(relay(rhythmFrame(10, { nextUs: 1e9 }), { ageUs: -2147483648 }));
  assert.equal(rhythmAt({ msg: unknown, at: 0 }, 10, 0).nextBeatAt, null);
  const none = decodeMessage(relay(rhythmFrame(10, { state: 0, bpm: 0, nextUs: 0, periodUs: 0 })));
  const r = rhythmAt({ msg: none, at: 0 }, 10, 0);
  assert.equal(r.state, "none"); assert.equal(r.nextBeatAt, null);
  assert.equal(rhythmAt(null, 0, 0), null);
});

test("a board's frame keeps a two-digit type apart in macs()", () => {
  const l = new Latest();
  l.put(decodeMessage(relay(Buffer.concat([header(1, 5), Buffer.alloc(47)]), { mac: BOARD })), 0);
  l.put(decodeMessage(relay(rhythmFrame(5))), 0);
  assert.deepEqual(l.macs(1), ["aa:bb:cc:00:00:01"]);
  assert.deepEqual(l.macs(16), [ANALYSIS_SOURCE]);
});
