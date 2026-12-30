import test from "node:test";
import assert from "node:assert/strict";
import { grown, isLit, SCENES, sceneOf, isOpen, moving, frameAt, loaded, blendFrame, newFrame, stillFor, armWidth } from "./appliance-motion.js";

const machine = (over) => ({ kind: "washer", state: "running", phase: null, door: "closed", ...over });

test("every row of the motion table has its scene", () => {
  const rows = [
    ["off", { state: "off" }], ["offline", { state: "offline" }], ["ready", { state: "ready" }], ["on", { state: "ready", powered: true }], ["ready", { state: "ready", powered: null }],
    ["delayed", { state: "delayed" }], ["run", {}], ["wash", { phase: "prewash" }], ["wash", { phase: "wash" }],
    ["rinse", { phase: "rinse" }], ["drain", { phase: "drain" }], ["spin", { phase: "spin" }],
    ["steam", { phase: "steam" }], ["steam", { kind: "dryer", phase: "steam" }],
    ["dry", { kind: "dryer", phase: "dry" }], ["cool", { kind: "dryer", phase: "cool" }],
    ["wash", { kind: "washer_dryer", phase: "wash" }], ["dry", { kind: "washer_dryer", phase: "dry" }],
    ["play", { kind: "speaker", state: "playing" }], ["quiet", { kind: "speaker", state: "stopped" }], ["quiet", { kind: "speaker", state: "off" }],
    ["shut", { kind: "air_conditioner", state: "off" }], ["chill", { kind: "air_conditioner", state: "cooling" }], ["chill", { kind: "air_conditioner", state: "drying" }],
    ["warm", { kind: "air_conditioner", state: "heating" }], ["breeze", { kind: "air_conditioner", state: "fan" }], ["breeze", { kind: "air_conditioner", state: "auto" }],
    ["offline", { kind: "air_conditioner", state: "offline" }],
    ["screen", { kind: "tv", state: "showing" }], ["black", { kind: "tv", state: "off" }], ["offline", { kind: "tv", state: "offline" }],
    ["cook", { kind: "cooker" }], ["done", { kind: "cooker", state: "done" }], ["off", { kind: "cooker", state: "no_data" }],
    ["bake", { kind: "oven" }], ["simmer", { kind: "hob" }], ["boil", { kind: "kettle" }], ["brew", { kind: "coffee_machine" }], ["done", { kind: "kettle", state: "done" }], ["off", { kind: "hob", state: "no_data" }],
    ["hum", { kind: "fridge", state: "chilling" }], ["rest", { kind: "fridge", state: "at_rest" }], ["off", { kind: "fridge", state: "no_data" }], ["offline", { kind: "fridge", state: "offline" }], ["rest", { kind: "fridge", state: "at_rest", door: "open" }], ["ready", { kind: "oven", state: "ready", door: "open" }],
    ["coil", { kind: "floor_heating", state: "warming" }], ["rest", { kind: "floor_heating", state: "at_rest" }], ["off", { kind: "floor_heating", state: "no_data" }], ["offline", { kind: "floor_heating", state: "offline" }],
    ["heat", { kind: "water_heater", state: "warming" }], ["rest", { kind: "water_heater", state: "at_rest" }], ["off", { kind: "water_heater", state: "no_data" }], ["offline", { kind: "water_heater", state: "offline" }],
    ["store", { kind: "battery", state: "charging" }], ["give", { kind: "battery", state: "discharging" }], ["rest", { kind: "battery", state: "at_rest" }], ["off", { kind: "battery", state: "no_data" }], ["offline", { kind: "battery", state: "offline" }],
    ["plate", { kind: "printer_3d", phase: "prepare" }], ["print", { kind: "printer_3d", phase: "print" }], ["print", { kind: "printer_3d" }], ["done", { kind: "printer_3d", state: "done" }], ["ready", { kind: "printer_3d", state: "ready" }],
    ["run", { kind: "dryer" }], ["anticrease", { kind: "dryer", state: "done", phase: "anticrease" }],
    ["done", { state: "done" }], ["paused", { state: "paused", phase: "spin" }], ["error", { state: "error" }],
    ["open", { state: "off", door: "open" }], ["open", { state: "ready", door: "open" }],
    ["open", { state: "done", door: "open" }], ["open", { state: "paused", door: "open" }],
    ["error", { state: "error", door: "open" }], ["offline", { state: "offline", door: "open" }],
    ["spray", { kind: "dishwasher" }], ["spray", { kind: "dishwasher", phase: "wash" }],
    ["mist", { kind: "dishwasher", phase: "dry" }],
    ["done", { kind: "dishwasher", state: "done", door: "open" }],   // no open picture of it
    ["off", { state: "a new word" }],
  ];
  for (const [scene, over] of rows) assert.equal(sceneOf(machine(over), "full"), scene, JSON.stringify(over));
  assert.deepEqual(new Set(rows.map(([s]) => s)), new Set(SCENES));
});

test("standing scenes do not move", () => {
  for (const s of ["off", "offline", "ready", "delayed", "done", "paused", "error", "open"]) {
    assert.equal(moving(s, "full"), false, s);
    assert.deepEqual(frameAt(s, 0, "full"), frameAt(s, 5000, "full"), s);
  }
});

test("a printer: the bed is as low as the print is tall, by the percent", () => {
  const of = (state, percent, over) => grown(machine({ kind: "printer_3d", state, since: new Date(), print: { percent }, ...over }));
  assert.deepEqual([of("running", 0), of("running", 42), of("paused", 60), of("error", 60, { since: null })], [{ bed: 0, print: 0 }, { bed: .42, print: .42 }, { bed: .6, print: .6 }, { bed: .6, print: .6 }]);
  assert.deepEqual([of("done", null), of("ready", null), of("offline", null), of("error", null, { since: null })], [{ bed: 1, print: 1 }, { bed: 1, print: 0 }, { bed: 1, print: 0 }, { bed: 1, print: 0 }], "between two prints it is empty");
  assert.deepEqual(of("running", 3, { phase: "prepare" }), { bed: 0, print: 0 });
  assert.deepEqual([of("running", null), of("running", 250)], [{ bed: .5, print: .5 }, { bed: 1, print: 1 }]);
  assert.deepEqual(grown(machine({ kind: "printer_3d" })), { bed: .5, print: .5 }, "without a reading at all");
});
test("its head goes over the print while it prints, slower when calm, and waits beside it else", () => {
  const head = (scene, ms, motion = "full") => frameAt(scene, ms, motion).head;
  for (let ms = 0; ms < 60000; ms += 70) assert.ok(Math.abs(head("print", ms)) <= 1);
  assert.equal(head("print", 2000, "calm"), head("print", 1000));
  assert.equal(head("print", 5000, "still"), 0);
  assert.ok(head("done", 0) > 1.5 && head("plate", 900) === head("ready", 0));
  assert.deepEqual(["full", "calm", "still"].map((m) => moving("print", m)), [true, true, false]);
  assert.equal(moving("plate", "full"), false);
});

test("what works in the kitchen moves by CSS alone: the loop of the machines rests", () => {
  for (const s of ["bake", "simmer", "boil", "brew", "hum", "rest"]) assert.equal(moving(s, "full"), false, s);
  assert.deepEqual(["simmer", "boil", "bake", "hum"].map((s) => { const f = frameAt(s, 0, "still"); return [f.steam > 0, f.ember]; }), [[true, 0], [true, 0], [false, 1], [false, 0]]);
});

test("wash turns both ways and rests", () => {
  const drum = (ms) => frameAt("wash", ms, "full").drum;
  assert.ok(drum(4000) > drum(1000) && drum(9000) > drum(8000));
  assert.ok(Math.abs(drum(5000) - drum(4000) - 270) < 1e-6);   // 45 turns a minute
  assert.equal(drum(9000), drum(10000));
  assert.equal(drum(10999), drum(9000));
  assert.ok(drum(13000) < drum(11000) && drum(20000) < drum(13000));
  assert.ok(Math.abs(drum(20000)) < 1e-6 && Math.abs(drum(21999)) < 1e-6);
});

test("the other speeds: run 30, dry 40 turns a minute, spin 600 degrees a second, anticrease one turn in 20 s", () => {
  const speed = (s) => frameAt(s, 4000, "full").drum - frameAt(s, 3000, "full").drum;
  assert.ok(Math.abs(speed("run") - 180) < 1e-6 && Math.abs(speed("dry") - 240) < 1e-6 && Math.abs(speed("spin") - 600) < 1e-6);
  const a = (ms) => frameAt("anticrease", ms, "full").drum;
  assert.ok(Math.abs(a(4000) - 360) < 1e-6);
  assert.equal(a(4000), a(19999));
  assert.ok(Math.abs(a(24000) - 720) < 1e-6);
});

test("laundry is carried up the rising side, falls inside the drum and rests at the bottom", () => {
  // Clockwise, seen from the front, the left side rises.
  let highest = 1, leftMost = 0;
  for (let ms = 1000; ms < 8000; ms += 20) for (const p of frameAt("wash", ms, "full").laundry.pieces) {
    assert.ok(Math.hypot(p.x, p.y) < .85, `${ms}: ${p.x} ${p.y}`);
    if (p.y < highest) { highest = p.y; leftMost = p.x; }
  }
  assert.ok(highest < -.35 && leftMost < 0, `${highest} ${leftMost}`);
  for (const p of frameAt("wash", 9500, "full").laundry.pieces) assert.ok(p.y > 0);
  // The other way round it is the mirror image.
  let right = 0;
  for (let ms = 12000; ms < 19000; ms += 20) for (const p of frameAt("wash", ms, "full").laundry.pieces) if (p.y < -.35) right += p.x;
  assert.ok(right > 0);
});

test("no piece jumps between two frames", () => {
  for (const s of ["wash", "run", "dry", "drain", "steam", "anticrease"]) {
    const a = newFrame(), b = newFrame();
    for (let ms = 0; ms < 45000; ms += 8) {
      frameAt(s, ms, "full", a); frameAt(s, ms + 8, "full", b);
      a.laundry.pieces.forEach((p, i) => {
        const n = b.laundry.pieces[i];
        assert.ok(Math.hypot(n.x - p.x, n.y - p.y) < .09, `${s} ${ms} piece ${i}`);
        const turned = n.turn - p.turn;
        assert.ok(Math.abs(turned - 360 * Math.round(turned / 360)) < 14, `${s} ${ms} piece ${i} turn ${p.turn} ${n.turn}`);
      });
      a.laundry.folds.forEach((p, i) => {
        const n = b.laundry.folds[i];
        assert.ok(Math.hypot(n.x - p.x, n.y - p.y) < .02 && Math.abs(n.turn - p.turn) < 2, `${s} ${ms} fold ${i}`);
      });
    }
  }
});

test("only washers have water, only dishwashers spray", () => {
  for (const s of SCENES) {
    const f = frameAt(s, 1000, "full");
    assert.equal(f.water > 0, ["wash", "rinse", "drain"].includes(s), s);
    assert.equal(f.foam > 0, s === "wash", s);
    assert.equal(f.spray > 0, s === "spray", s);
    assert.equal(f.mist > 0, ["steam", "spray", "mist"].includes(s), s);
  }
  for (const phase of ["prewash", "wash", "rinse", "drain", "spin"]) {
    assert.equal(sceneOf(machine({ kind: "dryer", phase })), "run", phase);
    assert.equal(sceneOf(machine({ kind: "dishwasher", phase })), "spray", phase);
  }
});

test("draining the level sinks", () => {
  const water = (ms) => frameAt("drain", ms, "full").water;
  assert.ok(water(0) > water(5000) && water(5000) > water(15000) && water(60000) > 0);
});

test("cooling, the dryer's glow fades", () => {
  const glow = (ms, motion = "full") => frameAt("cool", ms, motion).glow;
  assert.ok(glow(0) > .9 && glow(10000) < glow(3000) && glow(60000) < .2 && glow(60000) > 0);
  assert.equal(glow(0, "still"), glow(60000, "still"));
});

test("an open door while it runs is not the open picture", () => {
  assert.equal(sceneOf(machine({ door: "open", phase: "wash" })), "wash");
});

test("still never moves, calm has no water, foam or mist", () => {
  for (const s of SCENES) {
    assert.equal(moving(s, "still"), false, s);
    assert.deepEqual(frameAt(s, 0, "still"), frameAt(s, 7000, "still"), s);
    const f = frameAt(s, 3000, "calm");
    assert.deepEqual([f.water, f.foam, f.mist, f.spray, f.shake], [0, 0, 0, 0, 0], s);
  }
  assert.equal(moving("dry", "calm"), true);
  assert.equal(moving("spray", "calm"), false);
  assert.ok(frameAt("dry", 0, "still").glow > .5);
});

test("shake is at most 1", () => {
  let most = 0;
  for (let ms = 0; ms < 5000; ms += 7) most = Math.max(most, Math.abs(frameAt("spin", ms, "full").shake));
  assert.ok(most > .3 && most <= 1);
});

test("only a paused machine has the pause mark", () => {
  for (const s of SCENES) assert.equal(frameAt(s, 700, "full").pause, s === "paused" ? 1 : 0, s);
});

test("the folds of the heap lag behind each other and lie together at rest", () => {
  const rest = frameAt("done", 0, "full").laundry;
  for (const f of rest.folds) assert.deepEqual([f.x, f.y, f.turn, f.squash], [rest.x, rest.y, 0, 0]);
  const top = (turn, i) => { let at = 0, most = -1; for (let ms = 2000; ms < 3700; ms += 10) { const v = turn(frameAt("dry", ms, "full").laundry, i); if (v > most) { most = v; at = ms; } } return at; };
  const heap = top((l) => l.turn), tops = [0, 1].map((i) => top((l) => l.folds[i].turn));
  assert.ok(new Set([heap, ...tops]).size === 3, `${heap} ${tops}`);
});

test("anticrease stands still from its turn to the next, nothing else does while it moves", () => {
  assert.equal(stillFor("anticrease", 1000), 0);
  assert.equal(stillFor("anticrease", 5000), 15000);
  assert.equal(stillFor("anticrease", 24500), 15500);
  assert.equal(stillFor("wash", 10000), 0);
});

test("a spray arm seen from the side narrows and widens, never to nothing", () => {
  let least = 1, most = 0;
  for (let ms = 0; ms < 5000; ms += 10) { const w = armWidth(0, ms); least = Math.min(least, w); most = Math.max(most, w); }
  assert.ok(least > .05 && least < .2 && most > .98 && most <= 1.01);
});

test("the open picture: never while it runs, of an unreachable machine or a dishwasher", () => {
  for (const state of ["off", "ready", "delayed", "paused", "done", "error"]) {
    assert.equal(isOpen(machine({ state, door: "open" })), true, state);
    assert.equal(isOpen(machine({ state, door: null })), false, state);
    assert.equal(isOpen(machine({ state, door: "open", kind: "dishwasher" })), false, state);
  }
  assert.equal(isOpen(machine({ door: "open" })), false);
  assert.equal(isOpen(machine({ state: "offline", door: "open" })), false);
});

test("laundry is shown only where there is some", () => {
  const since = new Date(0);
  for (const door of ["open", "closed"]) {
    for (const state of ["off", "offline", "ready"]) assert.equal(loaded(machine({ state, door })), false, state);
    for (const state of ["delayed", "running", "paused", "done"]) assert.equal(loaded(machine({ state, door })), true, state);
    assert.equal(loaded(machine({ state: "error", door, since })), true);
    assert.equal(loaded(machine({ state: "error", door, since: null })), false);
  }
  assert.equal(loaded(machine({ kind: "dishwasher" })), false);
});

test("a blend goes from one frame to the other, a turn the short way", () => {
  const a = frameAt("done", 0, "full"), b = frameAt("wash", 3000, "full"), out = newFrame();
  a.laundry.turn = 350; b.laundry.turn = 10;
  assert.equal(blendFrame(out, a, b, 0).water, a.water);
  assert.equal(blendFrame(out, a, b, .5).water, b.water / 2);
  assert.equal(((blendFrame(out, a, b, .5).laundry.turn % 360) + 360) % 360, 0);
  assert.equal(blendFrame(out, a, b, 1).laundry.pieces[2].x, b.laundry.pieces[2].x);
});

test("the heap and its folds stay together when a spin begins or ends", () => {
  for (const ms of [0, 700, 5000]) {
    const l = frameAt("spin", ms, "full").laundry;
    for (const part of [l, ...l.folds]) assert.deepEqual([part.x, part.y, part.turn, part.squash], [l.x, l.y, 0, 0], `${ms}`);
  }
});

test("a display is lit while the machine is on, as far as is known", () => {
  const lit = (state, powered) => isLit({ state, powered });
  assert.deepEqual([lit("ready", true), lit("ready", null), lit("off", false), lit("done", false), lit("done", null), lit("running", null), lit("offline", true)], [true, false, false, false, true, true, false]);
});
