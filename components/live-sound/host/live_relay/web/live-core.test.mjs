import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeMessage, decodeDecay, decayEvent, Latest, StepGrouper, payloadView } from "./live-core.js";

const dir = new URL("../../../../../tests/fixtures/live_frame/", import.meta.url);
const vectors = (f) => JSON.parse(readFileSync(new URL(f, dir), "utf8"));

// A relay message: 19-byte prefix then the frame.
function relay(hex, { mac = [0xaa, 0xbb, 0xcc, 0x00, 0x00, 0x01], ageUs = 5000, rssi = -40, rxMs = 1e12 } = {}) {
  const frame = Buffer.from(hex, "hex");
  const b = Buffer.alloc(19 + frame.length);
  b.writeDoubleLE(rxMs, 0);
  b.writeInt32LE(ageUs, 8);
  Buffer.from(mac).copy(b, 12);
  b.writeInt8(rssi, 18);
  frame.copy(b, 19);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
const frameHex = (type, grid, seq = 1, payload = "00") => {
  const h = Buffer.alloc(19);
  h.write("DS", 0); h[2] = 1; h[3] = type; h[4] = 1; h.writeUInt16LE(seq, 5);
  h.writeBigInt64LE(BigInt(grid), 7);
  return h.toString("hex") + payload;
};

test("type 1 vectors decode to their bands, onsets, grid, seq", () => {
  for (const v of vectors("vectors.json")) {
    const m = decodeMessage(relay(v.hex));
    assert.equal(m.type, 1);
    assert.equal(m.seq, v.seq);
    assert.equal(m.grid, v.grid);
    assert.equal(m.mac, "aa:bb:cc:00:00:01");
    assert.equal(m.rssi, -40);
    assert.equal(m.ageMs, 5);
    v.bands.forEach((b, i) => assert.ok(Math.abs(m.bands[i] - b) <= 0.25, `band ${i}`));
    if (v.onsets) assert.deepEqual([...m.onsets], v.onsets);
  }
  assert.equal(decodeMessage(relay(vectors("vectors.json")[2].hex)).bands[0], -127.5);
});

test("types 2-4 keep the payload after the header", () => {
  for (const [f, type, size] of [["vectors_type2.json", 2, 439], ["vectors_type4.json", 4, 41], ["vectors_type3.json", 3, 35]]) {
    for (const v of vectors(f)) {
      const m = decodeMessage(relay(v.hex));
      assert.equal(m.type, type);
      assert.equal(m.body.length, v.hex.length / 2 - 19);
      assert.ok(v.hex.length / 2 <= size);
      assert.equal(m.body[0], Buffer.from(v.hex, "hex")[19]);
    }
  }
});

test("type 3 payload decodes like the vector", () => {
  for (const v of vectors("vectors_type3.json")) {
    const d = decodeDecay(payloadView(decodeMessage(relay(v.hex))));
    assert.equal(d.kind, v.kind);
    assert.equal(d.index, v.index);
    assert.equal(d.startTsfUs, BigInt(v.start_tsf_us));
    assert.equal(d.edtMs, v.edt_ms);
    assert.equal(d.t20Ms, v.t20_ms);
    assert.ok(Math.abs(d.r2 - v.r2) < 0.003);
    assert.equal(d.rangeDb, v.range_db);
  }
});

test("unknown version, type or a short message decode to null", () => {
  assert.equal(decodeMessage(new ArrayBuffer(10)), null);
  const v = vectors("vectors.json")[0].hex;
  assert.equal(decodeMessage(relay(v.slice(0, 4) + "02" + v.slice(6))), null);
  assert.equal(decodeMessage(relay(v.slice(0, 6) + "09" + v.slice(8))), null);
});

test("age unknown (INT32_MIN) is ageMs null", () => {
  const m = decodeMessage(relay(vectors("vectors.json")[2].hex, { ageUs: -2147483648 }));
  assert.equal(m.ageMs, null);
  assert.equal(m.grid, -1);
});

const msgWith = (ageUs) => decodeMessage(relay(vectors("vectors.json")[0].hex, { ageUs }));

test("Latest.get: 149 ms drawn, 151 ms not; time since receipt counts", () => {
  const l = new Latest();
  l.put(msgWith(100_000), 1000);
  assert.ok(l.get("aa:bb:cc:00:00:01", 1, 1049)); // 149
  assert.equal(l.get("aa:bb:cc:00:00:01", 1, 1051), null); // 151
  assert.equal(l.get("aa:bb:cc:00:00:01", 2, 1000), null);
});

test("negative age (clock skew) counts as 0", () => {
  const l = new Latest();
  l.put(msgWith(-90_000), 0);
  assert.ok(l.get("aa:bb:cc:00:00:01", 1, 150));
  assert.equal(l.get("aa:bb:cc:00:00:01", 1, 151), null);
});

test("unknown age is drawn, ages from receipt, ageMs stays null", () => {
  const l = new Latest();
  l.put(msgWith(-2147483648), 0);
  const m = l.get("aa:bb:cc:00:00:01", 1, 10);
  assert.ok(m);
  assert.equal(m.ageMs, null);
  assert.equal(l.get("aa:bb:cc:00:00:01", 1, 400), null);
});

test("status: live, stale, down after 1 000 ms", () => {
  const l = new Latest();
  assert.equal(l.status(0), "down");
  l.put(msgWith(0), 0);
  assert.equal(l.status(100), "live");
  assert.equal(l.status(500), "stale");
  assert.equal(l.status(999), "stale");
  assert.equal(l.status(1000), "down");
});

// fake clock and timers
function clock() {
  let now = 0;
  const timers = new Map();
  let id = 0;
  return {
    now: () => now,
    setTimer: (fn, ms) => { timers.set(++id, { fn, at: now + ms }); return id; },
    clearTimer: (t) => timers.delete(t),
    advance(ms) {
      now += ms;
      for (const [k, t] of [...timers]) if (t.at <= now) { timers.delete(k); t.fn(); }
    },
  };
}
const t2 = (grid, mac) => decodeMessage(relay(frameHex(2, grid, 1, "0102"), { mac: [0, 0, 0, 0, 0, mac] }));

function prime(g, c) { // learn the three boards, then forget the first step
  g.put(t2(100, 1)); g.put(t2(100, 2)); g.put(t2(100, 3));
  c.advance(60);
}

test("type 2: three boards of one step give one callback with three entries", () => {
  const c = clock(); const got = [];
  const g = new StepGrouper((grid, f) => got.push([grid, f]), c);
  prime(g, c);
  got.length = 0;
  g.put(t2(104, 1)); g.put(t2(104, 2));
  assert.equal(got.length, 0);
  g.put(t2(104, 3));
  assert.equal(got.length, 1);
  assert.equal(got[0][0], 104n);
  assert.deepEqual([...got[0][1].keys()].sort(), ["00:00:00:00:00:01", "00:00:00:00:00:02", "00:00:00:00:00:03"]);
  assert.equal(got[0][1].get("00:00:00:00:00:01").getUint8(0), 1);
  c.advance(100);
  assert.equal(got.length, 1);
});

test("type 2: a missing board fires after 60 ms with two", () => {
  const c = clock(); const got = [];
  const g = new StepGrouper((grid, f) => got.push(f), c);
  prime(g, c);
  got.length = 0;
  g.put(t2(104, 1)); g.put(t2(104, 2));
  c.advance(59);
  assert.equal(got.length, 0);
  c.advance(1);
  assert.equal(got.length, 1);
  assert.equal(got[0].size, 2);
  g.put(t2(104, 3)); // late: ignored
  assert.equal(got.length, 1);
});

test("type 2 cold start: the first frame waits the 60 ms, it does not fire alone", () => {
  const c = clock(); const got = [];
  const g = new StepGrouper((grid, f) => got.push(f), c);
  g.put(t2(100, 1));
  assert.equal(got.length, 0);
  c.advance(59);
  assert.equal(got.length, 0);
  c.advance(1);
  assert.equal(got.length, 1);
  assert.equal(got[0].size, 1);
});

test("type 2: a board silent for 2 s is no longer waited for", () => {
  const c = clock(); const got = [];
  const g = new StepGrouper((grid, f) => got.push([grid, f]), c);
  g.put(t2(100, 1)); g.put(t2(100, 2));
  assert.equal(got.length, 1); // both boards of the first step
  c.advance(2500);
  g.put(t2(104, 1));
  assert.equal(got.length, 2); // at once, no 60 ms wait
  assert.equal(got[1][0], 104n);
  assert.equal(got[1][1].size, 1);
});

test("type 2: no clock (grid -1) is ignored", () => {
  const c = clock(); const got = [];
  const g = new StepGrouper((grid, f) => got.push(f), c);
  g.put(t2(-1, 1));
  c.advance(100);
  assert.equal(got.length, 0);
});

test("type 2: a board in another clock epoch (age unknown) resets nothing for the others", () => {
  const c = clock(); const got = [];
  const g = new StepGrouper((grid, f) => got.push([grid, f]), c);
  prime(g, c);
  got.length = 0;
  // a board that roamed to another AP on the same channel: the relay sends age unknown, its grid
  // is far behind (or ahead of) the others'
  const roamed = decodeMessage(relay(frameHex(2, 10, 1, "0102"), { mac: [0, 0, 0, 0, 0, 4], ageUs: -2147483648 }));
  assert.equal(roamed.ageMs, null);
  g.put(roamed);
  g.put(t2(104, 1)); g.put(t2(104, 2)); g.put(t2(104, 3));
  assert.equal(got.length, 1); // the three boards still complete the step at once: nothing reset
  assert.equal(got[0][0], 104n);
  assert.equal(got[0][1].size, 3);
  c.advance(100);
  assert.equal(got.length, 1);
});

test("type 2: a clock reset (grid jumps back) is accepted after the reset", () => {
  const c = clock(); const got = [];
  const g = new StepGrouper((grid) => got.push(grid), c);
  g.put(t2(100000, 1)); c.advance(60);
  g.put(t2(100004, 1)); // not cold: fires at once
  assert.deepEqual(got, [100000n, 100004n]);
  g.put(t2(100004 - 64, 1)); // 64 behind: still just late, ignored
  c.advance(100);
  assert.equal(got.length, 2);
  g.put(t2(10, 1)); // far behind: a reset
  c.advance(60);
  assert.deepEqual(got.slice(2), [10n]);
  g.put(t2(14, 1));
  assert.equal(got.at(-1), 14n);
});

test("type 2: one bogus far-future grid silences nothing for long", () => {
  const c = clock(); const got = [];
  const g = new StepGrouper((grid) => got.push(grid), c);
  g.put(t2(100, 1)); c.advance(60);
  g.put(t2(104, 1));
  g.put(t2(9_000_000_000, 1)); // the bogus one is emitted (it cannot be told from a real jump)
  g.put(t2(108, 1)); // the next real frame is "behind" it: reset, accepted after the wait
  c.advance(60);
  assert.deepEqual(got.slice(-2), [9_000_000_000n, 108n]);
  g.put(t2(112, 1));
  assert.equal(got.at(-1), 112n);
});

test("type 3: two events are two callbacks, each with its own frame", () => {
  const mk = (grid, seq, payload) => decodeMessage(relay(frameHex(3, grid, seq, payload)));
  const a = decayEvent(mk(200, 1, "0a")), b = decayEvent(mk(200, 2, "0b"));
  assert.equal(a[0], 200n);
  assert.equal(a[1].size, 1);
  assert.equal(a[1].get("aa:bb:cc:00:00:01").getUint8(0), 0x0a);
  assert.equal(b[1].get("aa:bb:cc:00:00:01").getUint8(0), 0x0b);
});
