import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { hourly, clearHistory, MAX_AGE, FAIL_AGE, HOUR } from "./history.js";

beforeEach(() => clearHistory());
const T = Date.UTC(2026, 11, 6, 20);

test("a failed read is not asked again for 30 s, then it is", async () => {
  let calls = 0;
  const hass = { callWS: () => { calls++; return Promise.reject(new Error("socket closed")); } };
  assert.deepEqual(await hourly(hass, ["sensor.a"], T), {});
  await hourly(hass, ["sensor.a"], T + 1000);
  await hourly(hass, ["sensor.a"], T + FAIL_AGE - 1);
  assert.equal(calls, 1);
  await hourly(hass, ["sensor.a"], T + FAIL_AGE);
  assert.equal(calls, 2);
});

test("a good answer is kept for 5 minutes", async () => {
  let calls = 0;
  const hass = { callWS: () => { calls++; return Promise.resolve({ "sensor.a": [{ start: T - 3600e3, mean: 21, min: 20, max: 22 }] }); } };
  const r = await hourly(hass, ["sensor.a"], T);
  assert.deepEqual(r["sensor.a"], [{ t: T - 3600e3, mean: 21, min: 20, max: 22 }]);
  await hourly(hass, ["sensor.a"], T + MAX_AGE - 1);
  assert.equal(calls, 1);
  await hourly(hass, ["sensor.a"], T + MAX_AGE);
  assert.equal(calls, 2);
});

test("hourly partitions identical entities by connection, user and binding", async () => {
  const a = { connection: {}, user: { id: "a" }, callWS: async () => ({
    "sensor.a": [{start: T - HOUR, mean: 33}, {start: T, mean: 33}] }) };
  const ids = ["sensor.a"];
  const ask = hourly(a, ids, T);
  assert.notEqual(ask, hourly({ ...a, connection: {} }, ids, T));
  assert.equal(ask, hourly({ ...a }, ids, T));
  assert.notEqual(ask, hourly({ ...a, user: { id: "b" } }, ids, T));
  const result = await hourly(a, ids, T, { binding: "new", fromMs: T - 1000 });
  assert.deepEqual(result["sensor.a"].map(row => row.t), [T]);
});

test("empty or disconnected history cannot trigger a new Ambient update forever", () => {
  assert.equal(hourly({}, []), hourly({}, ["sensor.air"]));
});

test("Air sparks cannot bridge missing hours", async () => {
  const hass = {callWS:async () => ({ x:[{start:T-4*HOUR,mean:1300}, {start:T-HOUR,mean:1300}] })};
  const {x} = await hourly(hass,["x"],T,{starts:{}});
  assert.deepEqual(x,[{t:T-HOUR,mean:1300,min:null,max:null}]);
});
