// SPEC-093 Part A: the room frame (type 17) in the client, the source the music views draw from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANALYSIS_SOURCE, Latest, ROOM, decodeMessage, decodeRoom, roomAt } from "./live-core.js";

const SRC = [0x02, 0x44, 0x53, 0x41, 0x00, 0x00];

function relay(frame, { mac = SRC, ageUs = 30000, rxMs = 1e12 } = {}) {
  const b = Buffer.alloc(19 + frame.length);
  b.writeDoubleLE(rxMs, 0);
  b.writeInt32LE(ageUs, 8);
  Buffer.from(mac).copy(b, 12);
  frame.copy(b, 19);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
function header(type, grid, seq = 1) {
  const h = Buffer.alloc(19);
  h.write("DS", 0); h[2] = 1; h[3] = type; h[4] = 1; h.writeUInt16LE(seq, 5);
  h.writeBigInt64LE(BigInt(grid), 7);
  return h;
}

// The vector shared with the analysis's encoder (live_analysis tests): a frame at grid 123456, seq 7.
// Bands: band i = 20 + i dB SPL (u8 40 + 2i), band 3 = 60.5 dB (121), band 30 no value (255);
// floor bits 22, 29 and 30 (0x60400000); 3 boards; the room's LAeq 61.0 dB (610 = 0x0262, Amendment 1);
// 2 reserved zero bytes.
export const ROOM_VECTOR_HEX =
  "44530111" + "01" + "0700" + "40e2010000000000" + "00000000" +
  "282a2c7930323436383a3c3e40424446484a4c4e50525456585a5c5e6062ff" +
  "00004060" + "03" + "62020000";

test("SPEC-093: type 17 decodes from the shared vector: dB SPL as sent, NaN for 255, the floor bits, the boards", () => {
  const frame = Buffer.from(ROOM_VECTOR_HEX, "hex");
  assert.equal(frame.length, 19 + 40);
  const msg = decodeMessage(relay(frame));
  assert.equal(msg.type, ROOM);
  assert.equal(msg.mac, ANALYSIS_SOURCE);
  assert.equal(msg.grid, 123456);
  assert.equal(msg.seq, 7);
  const r = decodeRoom(msg);
  assert.equal(r.bands.length, 31);
  assert.equal(r.bands[0], 20);
  assert.equal(r.bands[3], 60.5);
  assert.equal(r.bands[29], 49);
  assert.ok(Number.isNaN(r.bands[30]), "255: no value");
  assert.deepEqual(r.floor.flatMap((f, i) => (f ? [i] : [])), [22, 29, 30]);
  assert.equal(r.boards, 3);
  assert.equal(r.laeq, 61, "bytes 36-37: the room's LAeq × 10 (Amendment 1)");
});

test("SPEC-093 Amendment 1: LAeq 0xFFFF is none; a 36 B body has none", () => {
  const frame = Buffer.from(ROOM_VECTOR_HEX, "hex");
  frame.writeUInt16LE(0xffff, 19 + 36);
  assert.equal(decodeRoom(decodeMessage(relay(frame))).laeq, null);
  assert.equal(decodeRoom(decodeMessage(relay(Buffer.concat([header(17, 5), Buffer.alloc(36)])))).laeq, null);
  const r = roomAt({ msg: decodeMessage(relay(Buffer.from(ROOM_VECTOR_HEX, "hex"))), at: 1000 }, 1000);
  assert.equal(r.laeq, 61, "roomAt carries it");
});

test("SPEC-093: a type 17 body under 36 B is ignored; another type is not a room", () => {
  assert.equal(decodeRoom(decodeMessage(relay(Buffer.concat([header(17, 5), Buffer.alloc(35)])))), null);
  assert.ok(decodeRoom(decodeMessage(relay(Buffer.concat([header(17, 5), Buffer.alloc(36)])))));
  assert.equal(decodeRoom(decodeMessage(relay(Buffer.concat([header(16, 5), Buffer.alloc(40)])))), null);
  assert.equal(roomAt(null, 0), null);
});

test("SPEC-093: the newest room frame wins; its age is the relay's plus the time since receipt; it never makes the feed live", () => {
  const l = new Latest();
  const body = (db) => Buffer.concat([Buffer.alloc(31, db * 2), Buffer.alloc(9)]);
  l.put(decodeMessage(relay(Buffer.concat([header(17, 10), body(40)]), { ageUs: 20000 })), 1000);
  l.put(decodeMessage(relay(Buffer.concat([header(17, 11), body(50)]), { ageUs: 20000 })), 1040);
  const r = roomAt(l.entry(ANALYSIS_SOURCE, ROOM), 1100);
  assert.equal(r.grid, 11);
  assert.equal(r.bands[5], 50);
  assert.equal(r.at, 1040);
  assert.equal(r.ageMs, 20 + 60);
  assert.equal(r.floor.some(Boolean), false);
  assert.equal(l.status(1100), "down", "derived frames alone keep the feed down (SPEC-085 §6)");
});
