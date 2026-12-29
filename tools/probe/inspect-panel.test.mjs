import test from "node:test";
import assert from "node:assert/strict";
import { inspectPanel } from "./inspect-panel.mjs";

test("only list registry matches and same-origin fetched modules, without query strings", () => {
  const view = { _page: { id: "climate" }, _ctxNow: { ui: "dashboard" },
    _config: { prefix: "wall", secret: "hidden" }, shadowRoot: {querySelector:k => k === ".tr-wrap"} };
  const registry = {pageOf:k=>k !== "fake", hasPage:(k,c)=>k==="climate" && c.ui==="dashboard"};
  const env = {location:new URL("https://example.test/wall-display/0"),
    performance:{getEntriesByType:()=>["/local/wall.js?token=hidden","/api/history","https://cdn.test/local/fake.js"]
      .map(path=>({name:new URL(path,env.location).href}))}};
  const r = inspectPanel(view,registry,["air","climate","fake"],env);
  assert.deepEqual(r,{dashboard:"wall-display",prefix:"wall",mounted:"climate",variant:"climateTrends",
    registered:["air","climate"],available:["climate"],modules:["www/wall.js"]});
  assert.throws(()=>inspectPanel({},registry,[],env));
});
