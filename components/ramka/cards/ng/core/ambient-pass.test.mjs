import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createPass, plantDwells } from "./ambient-pass.js";

const start = () => {
  mock.timers.enable({ apis:["Date","setTimeout"], now:1000 });
  return createPass({ now:Date.now, refresh:mock.fn() });
};
afterEach(() => mock.timers.reset());
const stops = [
  { key:"overview", page:"overview", dwellsMs:[20000] },
  { key:"plants", page:"plants", dwellsMs:[10000,10000] },
];

test("plant groups never wrap early", () => {
  for (const count of [0,1,6]) assert.deepEqual(plantDwells(count, NaN),[20000]);
  for (const count of [7,11,12]) assert.deepEqual(plantDwells(count,10000),[10000,10000]);
  assert.deepEqual(plantDwells(13,10000),[10000,10000,10000]);
  assert.deepEqual(plantDwells(7,6000),[6000,14000]);
});
test("overlapping holds preserve the final group", () => {
  const p = start();
  p.sync(stops,"a");
  p.move("screen",1);
  mock.timers.tick(10000);
  mock.timers.tick(7000);
  p.hold("sheet",true);
  p.hold("alarm",true);
  p.hold("sheet",false);
  mock.timers.tick(60000);
  p.hold("alarm",false);
  assert.deepEqual([p.snapshot().view,p.snapshot().remainingMs],[1,3000]);
  mock.timers.tick(3000);
  assert.equal(p.snapshot().key,"overview");
  assert.equal(p.snapshot().passId,2);
  p.destroy();
});
test("manual move resets dwell, sync reconciles keys and destroy cancels", () => {
  const p = start();
  p.sync(stops,"a");
  p.move("screen",-1);
  mock.timers.tick(8500);
  p.move("view",1);
  assert.equal(p.snapshot().remainingMs,10000);
  p.sync([stops[0],{...stops[1],dwellsMs:[20000]}],"a");
  assert.equal(p.snapshot().view,0);
  p.destroy();
  mock.timers.tick(50000);
  assert.equal(p.snapshot().key,"plants");
});

test("shortened stop list skips a failed break without losing the next view", () => {
  const p = start();
  const photo = {key:"break-1",page:"photos",dwellsMs:[10000,10000]};
  p.sync([stops[0],photo,stops[1]],"a");
  p.move("screen",1);
  p.sync(stops,"a");
  assert.equal(p.snapshot().key,"plants");
  assert.equal(p.snapshot().remainingMs,10000);
  p.destroy();
});

test("losing the last picture advances instead of replaying the first", () => {
  const p = start();
  const album = n => [stops[0],{key:"break-1",page:"photos",dwellsMs:Array(n).fill(10000)},stops[1]];
  p.sync(album(2),"a");
  p.move("screen",1);
  p.move("view",1);
  p.sync(album(1),"a");
  assert.equal(p.snapshot().key,"plants");
});

test("loading timeout and image errors respect overlapping interruptions and teardown", () => {
  const p=start(), failed=mock.fn();
  p.sync(stops,"a");
  const finish=p.waitForPhoto(failed);
  mock.timers.tick(8000);
  p.hold("hidden",true);
  p.hold("timer",true);
  mock.timers.tick(15000);
  p.hold("hidden",false);
  mock.timers.tick(15000);
  p.hold("timer",false);
  mock.timers.tick(3999);
  assert.equal(failed.mock.callCount(),0);
  mock.timers.tick(1);
  assert.equal(failed.mock.callCount(),1);
  const broken=p.waitForPhoto(failed);
  finish(true);
  p.hold("timer",true);
  broken(true);
  mock.timers.tick(15000);
  assert.equal(failed.mock.callCount(),1);
  p.hold("timer",false);
  mock.timers.tick(1);
  assert.equal(failed.mock.callCount(),2);
  p.waitForPhoto(failed);
  p.destroy();
  mock.timers.tick(60000);
  assert.equal(failed.mock.callCount(),2);
});

test("swiping the only photo cannot spend its dwell before it loads", () => {
  const p=start(), failed=mock.fn();
  p.sync([stops[0],{key:"break-1",page:"photos",dwellsMs:[3000]}],"a");
  p.move("screen",1);
  const finish=p.waitForPhoto(failed);
  mock.timers.tick(4000);
  p.move("view",1);
  mock.timers.tick(4000);
  assert.equal(p.snapshot().key,"break-1");
  finish();
  mock.timers.tick(2999);
  assert.equal(p.snapshot().key,"break-1");
  mock.timers.tick(1);
  assert.equal(p.snapshot().key,"overview");
  assert.equal(failed.mock.callCount(),0);
  p.destroy();
});

test("paused: the screen stays and its own views go round; resumed, it goes on to the next screen", () => {
  const p = start();
  p.sync([{ key: "overview", page: "overview", dwellsMs: [1000] }, { key: "break-1", page: "photos", dwellsMs: [1000, 1000] }, { key: "climate", page: "climate", dwellsMs: [1000] }], "a");
  p.pause(true);
  for (let i = 0; i < 5; i++) mock.timers.tick(1000);
  assert.equal(p.snapshot().key, "overview");
  p.move("screen", 1);
  const seen = [];
  for (let i = 0; i < 4; i++) { seen.push(p.snapshot().view); mock.timers.tick(1000); }
  assert.deepEqual([p.snapshot().key, seen], ["break-1", [0, 1, 0, 1]]);
  p.pause(false);
  for (let i = 0; i < 2; i++) mock.timers.tick(1000);
  assert.equal(p.snapshot().key, "climate");
  p.destroy();
});
