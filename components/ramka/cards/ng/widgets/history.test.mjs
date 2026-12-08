import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { hourly, clearHistory, MAX_AGE, FAIL_AGE } from "./history.js";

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
