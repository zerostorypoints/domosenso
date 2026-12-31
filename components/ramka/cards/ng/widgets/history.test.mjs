import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { highSince } from "./air-data.js";
import { hourly, hourPoints, meanRows, clearHistory, MAX_AGE, FAIL_AGE, HOUR } from "./history.js";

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
  assert.deepEqual(x.map(r => r.t), [T-4*HOUR, T-HOUR]);
  assert.equal(hourPoints(x, 1300, T)[1][2], true);
});

test("Air can draw a missing last or internal hour from five-minute samples without asserting continuity", async () => {
  const calls = [];
  const samples = Array.from({length:11}, (_,i) => ({start:T-HOUR+i*MAX_AGE, mean:i, min:i-1, max:i+1}));
  const hass = { callWS: async q => {
    calls.push(q);
    if (q.period === "hour") return { x:[{start:T-2*HOUR,mean:8}], y:[{start:T-2*HOUR,mean:8},{start:T,mean:7}] };
    return { x:samples, y:samples };
  }};
  const scope = { starts:{} };
  const {x,y} = await hourly(hass,["x","y"],T+1,scope);
  assert.deepEqual(x.map(r=>r.mean),[8,5]);
  assert.deepEqual(y.map(r=>r.mean),[8,5,7]);
  assert.deepEqual(x[1],{t:T-HOUR, mean:5, min:-1, max:11, beforeGap:true});
  await hourly(hass,["y","x"],T+1000,scope);
  assert.deepEqual(calls.map(q=>q.period ?? q.type),["hour","history/history_during_period","5minute"]);
  assert.equal(Date.parse(calls.at(-1).end_time),T);
});

test("Sparse, repeated, rebound and failed samples cannot hide a real break", async () => {
  const partial = Array.from({length:10}, (_,i) => ({start:T-HOUR+i*MAX_AGE, mean:i}));
  for (const fail of [true,false]) {
    const hass = {callWS: async q => {
      if (q.period === "hour") return { x:[{start:T-2*HOUR,mean:7}], y:[{start:T-HOUR,mean:5}] };
      if (fail) throw Error("not available");
      return { x:[...partial,...partial], z:Array.from({length:12},(_,i)=>({start:T-HOUR+i*MAX_AGE,mean:i})) };
    }};
    const {x,y,z} = await hourly(hass,["x","y","z"],T,{starts:{z:T-5000}});
    assert.deepEqual(x.map(r => r.mean), [7]);
    assert.equal(hourPoints(x, 8, T).at(-1)[2], true, "no line to live across the missing hour");
    assert.equal(y.length,1);
    assert.deepEqual(z,[]);
  }
});

test("after reload Recorder outages break even complete hourly means, in one batch", async () => {
  const calls = [];
  const hours = [4,3,2,1].map(n => ({ start:T-n*HOUR, mean:1500 }));
  const lost = T-2*HOUR, back = lost+44*60000;
  const hass = { callWS: async q => {
    calls.push(q);
    if (q.period === "hour") return { x:hours, y:hours };
    return { x:[{s:"1500",lu:(lost-HOUR)/1000}, {s:"unavailable",lu:lost/1000}, {s:"1500",lu:back/1000}] };
  }};
  const scope = { starts:{} };
  const {x,y} = await hourly(hass, ["x","y"], T, scope);
  assert.deepEqual(x.map(r => r.mean), [1500,1500,1500,1500]);
  assert.equal(x[1].breakAfter, true);
  assert.equal(x[2].beforeGap, true);
  assert.ok(!x[3].beforeGap && !y.some(r => r.beforeGap || r.breakAfter));
  await hourly(hass, ["y","x"], T+1, scope);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].entity_ids, ["x","y"]);
});

test("a failed refresh retains only this session and scope, and retries after 30 seconds", async () => {
  let calls = 0, fail = false;
  const hass = { connection:{}, callWS: async () => {
    calls++;
    if (fail) throw Error("offline");
    return { x:[{start:T-HOUR, mean:calls}] };
  }};
  const read = (at, h = hass, binding = "a") => hourly(h, ["x"], at, {binding});
  const first = await read(T);
  fail = true;
  assert.deepEqual(await read(T+MAX_AGE), first);
  assert.deepEqual(await read(T+MAX_AGE+FAIL_AGE-1), first);
  assert.equal(calls, 2);
  assert.deepEqual(await read(T+MAX_AGE, hass, "b"), {});
  assert.deepEqual(await read(T+MAX_AGE, {...hass,connection:{}}), {});
  fail = false;
  assert.equal((await read(T+MAX_AGE+FAIL_AGE)).x[0].mean, 5);
});

for (const failure of ["history", "statistics", "both"]) {
  test(`Air keeps the gap and readings but suspends high CO₂ duration on failure of ${failure}`, async () => {
    let historyCalls = 0, statsCalls = 0;
    const hass = { callWS: async q => {
      if (q.period === "hour") {
        if (++statsCalls === 2 && failure !== "history") throw Error("statistics offline");
        return { x:[3,2,1].map(n => ({ start:T-n*HOUR, mean:1500+n })) };
      }
      if (++historyCalls === 2 && failure !== "statistics") throw Error("history offline");
      return { x:[{state:"unknown",last_changed:new Date(T-2*HOUR).toISOString()},
        {state:"1500",last_changed:new Date(T-HOUR).toISOString()}] };
    }};
    const read = now => hourly(hass, ["x"], now, {starts:{}});
    const first = await read(T);
    const points = [[T-2.5*HOUR,1503], [T-0.5*HOUR,1501,true]];
    assert.deepEqual(hourPoints(first.x, null, T), points);
    assert.equal(highSince(first.x, 1200), T-HOUR);

    for (const at of [T+MAX_AGE, T+MAX_AGE+FAIL_AGE-1]) {
      const {x} = await read(at);
      assert.deepEqual(hourPoints(x, null, at), points);
      assert.equal(highSince(x, 1200), null);
      assert.equal(highSince(first.x, 1200), T-HOUR, "the previous result stays intact");
    }
    assert.deepEqual([historyCalls, statsCalls], [2,2]);
    const recovered = await read(T+MAX_AGE+FAIL_AGE);
    assert.equal(highSince(recovered.x, 1200), T-HOUR);
    assert.deepEqual([historyCalls, statsCalls], [3,3]);
  });
}

for (const failure of ["5minute", "hour"]) {
  test(`fresh outages still split cached Air rows when ${failure} statistics fail`, async () => {
    let refresh = 0;
    const hours = [4,3,2,1].map(n => ({ start:T-n*HOUR, mean:1500 }));
    const hass = { callWS: async q => {
      if (refresh === 2 || (refresh && q.period === failure)) throw Error("offline");
      if (q.period === "hour") return { x:hours, y:refresh ? hours.slice(0,2) : hours };
      return refresh ? { x:[{s:"unknown",lu:(T-2*HOUR)/1000}, {s:"1500",lu:(T-HOUR)/1000}] } : {};
    }};
    const read = now => hourly(hass, ["x","y"], now, {starts:{}});
    const first = await read(T);
    for (refresh = 1; refresh <= 2; refresh++) {
      const {x,y} = await read(T+MAX_AGE+(refresh-1)*FAIL_AGE);
      assert.deepEqual(x.map(r => r.t), [T-4*HOUR,T-3*HOUR,T-HOUR]);
      assert.equal(x[1].breakAfter, true);
      assert.equal(highSince(x, 1200), null);
      assert.equal(y.length, 4);
      assert.deepEqual(first.x.map(r => r.t), hours.map(r => r.start));
    }
  });
}

test("weekly Climate applies fresh outages to cached rows when statistics fail", async () => {
  let offline = false;
  const hass = { states:{}, callWS: async q => {
    if (q.period) {
      if (offline) throw Error("statistics offline");
      return { x:[3,2,1].map(n => ({ start:T-n*HOUR, mean:20 })) };
    }
    return offline ? { x:[{s:"unknown",lu:(T-2*HOUR)/1000}, {s:"20",lu:(T-HOUR)/1000}] } : {};
  }};
  const read = now => hourly(hass, ["x"], now, {climate:true, days:7});
  assert.equal((await read(T)).x.length, 3);
  offline = true;
  const {x} = await read(T+MAX_AGE);
  assert.deepEqual(x.map(r => r.t), [T-3*HOUR,T-HOUR]);
  assert.equal(x[0].breakAfter, true);
});

test("two interruptions in one hour stop the line at the first one", async () => {
  const hour = T-2*HOUR, at = m => hour+m*60000;
  const hass = { states:{}, callWS: async q => q.period
    ? { x:[3,2,1].map(n => ({start:T-n*HOUR, mean:20})) }
    : { x:[5,10,20,25].map((m,i) => ({s:i%2 ? "20" : "unknown", lu:at(m)/1000})) } };
  for (const scope of [{starts:{}}, {climate:true, days:7}]) {
    const {x} = await hourly(hass, ["x"], T, scope);
    const both = meanRows({x,y:x.map(r => ({...r,mean:22}))}, ["x","y"]);
    assert.equal(both[1].mean, 21);
    assert.equal(hourPoints(both, null, T)[1][0], at(5));
    assert.equal(both[1].breakAfter, true);
    assert.equal(x[1].plotAt, at(5));
    assert.equal(x[1].breakAfter, true);
    assert.equal(hourPoints(x, null, T)[2][2], true);
  }
});
