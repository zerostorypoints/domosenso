// worker.js (run in-process with stubbed globals) and client.js (mocked fetch, Worker, rAF).
import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workerText = readFileSync(new URL("./worker.js", import.meta.url), "utf8");

function relay(type, grid, { mac = 1, ageUs = 5000, payload = "00" } = {}) {
  const h = Buffer.alloc(19);
  h.write("DS", 0); h[2] = 1; h[3] = type; h[4] = 1; h.writeBigInt64LE(BigInt(grid), 7);
  const frame = Buffer.concat([h, Buffer.from(payload.padEnd(100, "0"), "hex")]);
  const b = Buffer.alloc(19 + frame.length);
  b.writeInt32LE(ageUs, 8);
  b[17] = mac;
  frame.copy(b, 19);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
const flush = () => new Promise((r) => setImmediate(r));

// ---- worker.js in-process
const posted = [];
const sockets = [];
let wsThrows = 0;
class FakeWS {
  constructor(url) {
    if (wsThrows > 0) { wsThrows--; throw new Error("blocked"); }
    this.url = url; this.closed = false; sockets.push(this);
  }
  close() { this.closed = true; this.onclose?.(); }
}
globalThis.WebSocket = FakeWS;
globalThis.onmessage = null;
globalThis.postMessage = (msg, transfer) => posted.push(msg);
await import("./worker.js");
const send = (data) => globalThis.onmessage({ data });
const deliver = (ws, buf) => ws.onmessage({ data: buf });

beforeEach(() => {
  send({ close: true });
  posted.length = 0; sockets.length = 0; wsThrows = 0;
  mock.timers.reset();
});

test("worker: nothing before the page's first tick; then held until it", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  send({ url: "ws://x/live" });
  const ws = sockets[0];
  ws.onopen();
  posted.length = 0;
  deliver(ws, relay(1, 10, { mac: 1 })); deliver(ws, relay(1, 12, { mac: 1 }));
  deliver(ws, relay(1, 12, { mac: 2 })); deliver(ws, relay(4, 12, { mac: 1 }));
  assert.equal(posted.length, 0);
  send({ tick: true });
  assert.equal(posted.length, 3);
  const newest = posted.find((p) => new Uint8Array(p.msg)[17] === 1 && new Uint8Array(p.msg)[22] === 1);
  assert.equal(new DataView(newest.msg).getBigInt64(19 + 7, true), 12n); // the newer replaced the older
  posted.length = 0;
  send({ tick: true });
  assert.equal(posted.length, 0);
});

test("worker: armed by a tick, the first frame per (mac, type) is posted at once; one per tick", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  send({ url: "ws://x/live" });
  const ws = sockets[0];
  ws.onopen();
  send({ tick: true });
  posted.length = 0;
  const grid = (p) => new DataView(p.msg).getBigInt64(19 + 7, true);
  deliver(ws, relay(1, 10, { mac: 1 }));
  assert.equal(posted.length, 1); // no wait for the next display frame
  assert.equal(grid(posted[0]), 10n);
  deliver(ws, relay(1, 10, { mac: 2 })); deliver(ws, relay(4, 10, { mac: 1 }));
  assert.equal(posted.length, 3); // other boards and types are armed too
  deliver(ws, relay(1, 12, { mac: 1 })); deliver(ws, relay(1, 14, { mac: 1 }));
  assert.equal(posted.length, 3); // a second frame of (1, type 1) waits for the tick
  send({ tick: true });
  assert.equal(posted.length, 4);
  assert.equal(grid(posted[3]), 14n); // the newest of the held ones
  deliver(ws, relay(1, 16, { mac: 1 }));
  assert.equal(posted.length, 4); // (1, type 1) already had its post for this tick
  send({ tick: true });
  assert.equal(posted.length, 5);
  send({ tick: true });
  deliver(ws, relay(1, 18, { mac: 1 }));
  assert.equal(posted.length, 6); // nothing was held at that tick, so it re-armed
  send({ close: true });
  send({ url: "ws://x/live" });
  posted.length = 0; // {open: false} from the close
  deliver(sockets.at(-1), relay(1, 20, { mac: 1 }));
  assert.equal(posted.length, 0); // close disarms
});

test("worker: the room frame (type 17, SPEC-093) is kept newest-wins like the rhythm", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  send({ url: "ws://x/live" });
  const ws = sockets[0];
  send({ tick: true });
  posted.length = 0;
  deliver(ws, relay(17, 10, { mac: 1 })); deliver(ws, relay(17, 11, { mac: 1 })); deliver(ws, relay(17, 12, { mac: 1 }));
  assert.equal(posted.length, 1, "the first at once, the rest held");
  send({ tick: true });
  assert.equal(posted.length, 2);
  assert.equal(new DataView(posted[1].msg).getBigInt64(19 + 7, true), 12n, "the newest of the held ones");
});

test("worker: types 2 and 3 are posted at once, every one", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  send({ url: "ws://x/live" });
  const ws = sockets[0];
  posted.length = 0;
  deliver(ws, relay(2, 4)); deliver(ws, relay(2, 4)); deliver(ws, relay(3, 5)); deliver(ws, relay(3, 5));
  assert.equal(posted.length, 4);
});

test("worker: reconnect delays 500, 1000 ... 8000, reset on open", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  send({ url: "ws://x/live" });
  const waits = [];
  for (const d of [500, 1000, 2000, 4000, 8000, 8000]) {
    const n = sockets.length;
    sockets.at(-1).onclose();
    mock.timers.tick(d - 1);
    assert.equal(sockets.length, n, `not before ${d}`);
    mock.timers.tick(1);
    assert.equal(sockets.length, n + 1, `after ${d}`);
    waits.push(d);
  }
  sockets.at(-1).onopen();
  const n = sockets.length;
  sockets.at(-1).onclose();
  mock.timers.tick(500);
  assert.equal(sockets.length, n + 1);
});

test("worker: close stops the reconnect", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  send({ url: "ws://x/live" });
  sockets[0].onclose();
  send({ close: true });
  mock.timers.tick(10_000);
  assert.equal(sockets.length, 1);
});

test("worker: a WebSocket constructor that throws is retried", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  wsThrows = 2;
  send({ url: "ws://x/live" });
  assert.equal(sockets.length, 0);
  mock.timers.tick(500);
  assert.equal(sockets.length, 0);
  mock.timers.tick(1000);
  assert.equal(sockets.length, 1);
});

// ---- client.js with mocks
let workers, rafs, fetchPlan;
class FakeWorker {
  constructor(url) { this.url = url; this.sent = []; this.terminated = false; workers.push(this); }
  postMessage(m) { this.sent.push(m); }
  terminate() { this.terminated = true; }
}
function installMocks() {
  workers = []; rafs = []; fetchPlan = [];
  globalThis.Worker = FakeWorker;
  globalThis.requestAnimationFrame = (cb) => { rafs.push(cb); return rafs.length; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.fetch = async (url) => {
    const ok = fetchPlan.length ? fetchPlan.shift() : true;
    if (ok === "throw") throw new Error("down");
    return { ok, status: ok ? 200 : 503, text: async () => "// worker" };
  };
}
const { openLiveFeed } = await import("./client.js");
const nowAt = () => performance.timeOrigin + performance.now();

test("client: end to end latest, status, subscribe(2), subscribe(3), close", async () => {
  installMocks();
  mock.timers.enable({ apis: ["setTimeout"] });
  const feed = await openLiveFeed("http://relay:8124/");
  assert.equal(feed.status(), "down");
  await flush();
  const w = workers[0];
  assert.deepEqual(w.sent[0], { url: "ws://relay:8124/live" });
  assert.equal(feed.latest("00:00:00:00:00:01"), null);

  rafs.shift()(); // the page's tick reaches the worker
  assert.deepEqual(w.sent.at(-1), { tick: true });

  w.onmessage({ data: { msg: relay(1, 100, { mac: 1 }), at: nowAt() } });
  assert.equal(feed.status(), "live");
  assert.equal(feed.latest("00:00:00:00:00:01").type, 1);
  assert.equal(feed.latest("00:00:00:00:00:09"), null);
  w.onmessage({ data: { msg: relay(1, 100, { mac: 1 }), at: nowAt() - 2000 } });
  assert.equal(feed.status(), "down");

  const two = []; const three = []; const decays = [];
  const un = feed.subscribe(2, (g, f) => two.push([g, f]));
  feed.subscribe(3, (g, f) => three.push([g, f]));
  feed.onDecay((m) => decays.push(m));
  feed.subscribe(2, () => { throw new Error("one bad card"); });
  w.onmessage({ data: { msg: relay(2, 200, { mac: 1 }), at: nowAt() } });
  w.onmessage({ data: { msg: relay(2, 200, { mac: 2 }), at: nowAt() } });
  assert.equal(two.length, 1);
  assert.equal(two[0][0], 200n);
  assert.equal(two[0][1].size, 2);
  w.onmessage({ data: { msg: relay(3, 300, { mac: 1, payload: "0a" }), at: nowAt() } });
  w.onmessage({ data: { msg: relay(3, 300, { mac: 1, payload: "0b" }), at: nowAt() } });
  assert.equal(three.length, 2);
  assert.equal(three[1][1].get("00:00:00:00:00:01").getUint8(0), 0x0b);
  assert.equal(decays.length, 2);
  un();
  assert.throws(() => feed.subscribe(1, () => {}));

  // SPEC-093: the room frame, from the analysis's source id, read back by room()
  assert.equal(feed.room(), null);
  const room = Buffer.alloc(19 + 19 + 40);
  room.writeInt32LE(1000, 8); Buffer.from([0x02, 0x44, 0x53, 0x41, 0, 0]).copy(room, 12);
  room.write("DS", 19); room[21] = 1; room[22] = 17; room.writeBigInt64LE(77n, 26);
  room.fill(120, 38, 38 + 31); room[38 + 35] = 2;
  w.onmessage({ data: { msg: room.buffer.slice(room.byteOffset, room.byteOffset + room.length), at: nowAt() } });
  const r = feed.room();
  assert.equal(r.bands[0], 60); assert.equal(r.boards, 2); assert.equal(r.grid, 77);
  assert.ok(r.ageMs >= 1 && r.ageMs < 100);

  feed.close();
  assert.equal(w.terminated, true);
  assert.deepEqual(w.sent.at(-1), { close: true });
});

test("client: a relay that is down at load is retried with back-off; the feed is usable meanwhile", async () => {
  installMocks();
  mock.timers.enable({ apis: ["setTimeout"] });
  fetchPlan.push("throw", false);
  const feed = await openLiveFeed("http://relay:8124");
  await flush();
  assert.equal(workers.length, 0);
  assert.equal(feed.status(), "down");
  assert.equal(feed.latest("00:00:00:00:00:01"), null);
  mock.timers.tick(500); await flush();
  assert.equal(workers.length, 0);
  mock.timers.tick(999); await flush();
  assert.equal(workers.length, 0);
  mock.timers.tick(1); await flush();
  assert.equal(workers.length, 1);
  feed.close();
});

test("client: close before the relay answers starts no worker", async () => {
  installMocks();
  mock.timers.enable({ apis: ["setTimeout"] });
  fetchPlan.push("throw");
  const feed = await openLiveFeed("http://relay:8124");
  await flush();
  feed.close();
  mock.timers.tick(10_000); await flush();
  assert.equal(workers.length, 0);
});
