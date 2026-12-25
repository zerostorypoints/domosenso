import test from "node:test";
import assert from "node:assert/strict";
import { createTakeover } from "./ambient-takeover.js";

// A fake clock with one list of timers; `shown` follows what a refresh finds, as Ambient does.
function setup(memory) {
  let t = 1000, id = 0, claims = [];
  const timers = new Map(), log = [];
  const takeover = createTakeover({
    now: () => t, schedule: (f, ms) => { timers.set(++id, { f, at: t + ms }); return id; }, cancel: (i) => timers.delete(i),
    refresh: () => log.push(takeover.sync(claims)), memory,
  });
  const pass = (ms) => {
    const end = t + ms;
    for (;;) {
      const [next] = [...timers].filter(([, x]) => x.at <= end).sort(([, a], [, b]) => a.at - b.at);
      if (!next) break;
      timers.delete(next[0]); t = next[1].at; next[1].f();
    }
    t = end;
  };
  return { takeover, timers, log, pass, back: (ms) => { t -= ms; for (const x of timers.values()) x.at -= ms; }, now: () => t, set: (...c) => takeover.sync(claims = c), again: () => takeover.sync(claims) };
}
const music = { id: "music", key: "playing" }, laundry = { id: "laundry", key: "washer:running" }, kitchen = { id: "kitchen", key: "dishwasher:running" };

test("one claim shows, without a timer; no claim is null", () => {
  const s = setup();
  assert.equal(s.set(), null);
  assert.equal(s.set(music), "music");
  assert.equal(s.timers.size, 0);
});

test("two alternate every 20 s, the newer first", () => {
  const s = setup();
  s.set(music);
  s.pass(7000);
  assert.equal(s.set(music, laundry), "laundry");
  s.pass(19999);
  assert.equal(s.again(), "laundry");
  s.pass(1);
  assert.equal(s.again(), "music");
  s.pass(20000);
  assert.equal(s.again(), "laundry");
  assert.equal(s.timers.size, 1);
});

test("readings that come meanwhile do not hold up the turn; three take turns in a round", () => {
  const s = setup(), seen = [];
  s.set(music, laundry, kitchen);
  for (let i = 0; i < 4; i++) { seen.push(s.again()); for (let k = 0; k < 20; k++) { s.pass(1000); s.again(); } }
  assert.deepEqual(seen, ["music", "laundry", "kitchen", "music"]);
});

test("dismiss hides only the one on screen and says what comes next", () => {
  const s = setup();
  s.set(music, laundry);
  assert.equal(s.takeover.dismiss(), "laundry");
  assert.equal(s.again(), "laundry");
  assert.equal(s.timers.size, 0, "one alone does not turn");
  assert.equal(s.takeover.dismiss(), null);
  assert.equal(s.again(), null);
  assert.equal(s.takeover.dismiss(), null, "nothing on screen");
});

test("a dismissed claim returns, first, when its key changes, not for a phase", () => {
  const s = setup();
  s.set(music, laundry);
  s.pass(20000);
  assert.equal(s.again(), "laundry");
  s.takeover.dismiss();
  assert.equal(s.set(music, { ...laundry, phase: "spin" }), "music");
  assert.equal(s.set(music, { ...laundry, key: "washer:done" }), "laundry");
});

test("a claim that ends and comes back with the same key shows again", () => {
  const s = setup();
  s.set(music); s.takeover.dismiss();
  assert.equal(s.again(), null);
  s.set();
  assert.equal(s.set(music), "music");
});

test("a claim ends at `until` without any reading", () => {
  const s = setup();
  assert.equal(s.set({ ...laundry, until: s.now() + 5000 }), "laundry");
  s.pass(5000);
  assert.deepEqual(s.log, [null]);
  assert.equal(s.timers.size, 0);
  assert.equal(s.set({ ...laundry, until: s.now() }), null, "one that is over already");
});

test("an emptied list gives null and leaves no timer; so does destroy", () => {
  const s = setup();
  s.set(music, { ...laundry, until: s.now() + 90000 });
  assert.equal(s.timers.size, 1);
  assert.equal(s.set(), null);
  assert.equal(s.timers.size, 0);
  s.set(music, laundry);
  s.takeover.destroy();
  assert.equal(s.timers.size, 0);
  assert.equal(s.set(music, laundry), null);
  assert.equal(s.timers.size, 0);
});

test("hours of turns keep one timer", () => {
  const s = setup();
  s.set(music, laundry);
  s.pass(6 * 3600e3);
  assert.equal(s.timers.size, 1);
  assert.equal(s.log.length, 6 * 180);
});

test("a dismissal lives on in the memory of the next controller, for a claim that one has not seen end", () => {
  const memory = new Map(), a = setup(memory);
  a.set(laundry); a.takeover.dismiss(); a.takeover.destroy();
  const b = setup(memory);
  assert.equal(b.set(), null);
  assert.equal(b.set(laundry), null, "still dismissed");
  assert.equal(b.set({ ...laundry, key: "washer:done" }), "laundry");
});

test("a clock set back does not stop the turns", () => {
  const s = setup();
  s.set(music, laundry);
  s.back(10 * 60e3);
  s.again();
  s.pass(20000);
  assert.equal(s.again(), "laundry");
});
