import {test} from "node:test";
import assert from "node:assert/strict";
import {readSends, sendRows} from "./send-history.js";

const now = Date.parse("2026-10-15T08:00:00Z");
const id = "sensor.test";
function row(stage, delta, n=1) {
  const record = {stage, attempt:"water-1000000"+n, at:new Date(now-delta).toISOString(),
    topic:"water", channel:"mobile", count:2, target:"personal"};
  return {a:{record}};
}
test("Recorder stages join by attempt only, omit private attributes and reject injected topics", () => {
  const bad = row("attempt",10,3);
  bad.a.record.topic = "command_screen_on";
  const rows = sendRows([bad, row("attempt",300),row("returned",200),row("returned",200),
    row("attempt",100,2),row("attempt",900,4),row("delivered",1,5)],now-500,now);
  assert.deepEqual(rows.map(r=>[r.stage,r.at]), [["attempt",now-100],["returned",now-300]]);
  assert.ok(!JSON.stringify(rows).includes("personal"));
});
test("history reads just the safe entity and does not turn permission errors into an empty period", async () => {
  let request;
  const hass = {callWS: async req=>{request=req;return {[id]:[row("attempt",100)]}}};
  const result = await readSends(hass,id,now-500,now);
  assert.deepEqual(request.entity_ids,[id]);
  assert.equal(request.include_start_time_state,false);
  assert.equal(result.rows.length,1);
  await assert.rejects(readSends({callWS:async()=>{throw Error("blocked")}},id,now-500,now));
});
test("a busy week shows the latest 50 attempts and declares the cut", async () => {
  const rows = Array.from({length:55}, (_,i)=>row("attempt",i+1,i+1));
  const data = await readSends({callWS:async()=>({[id]:rows})},id,now-500,now);
  assert.equal(data.rows.length,50);
  assert.equal(data.rows.at(-1).at,now-50);
  assert.equal(data.truncated,true);
});
