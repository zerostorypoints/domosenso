import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demoHass, hostOf } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { clearPages, hasPage, registerPage } from "../shell/pages.js";
import { CALENDAR, sentence } from "./calendar.js";

const NOW = new Date(2026, 11, 6, 20, 0);
const iso = (d, h, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const ev = (summary, d, h1, h2, extra = {}) => ({ summary, start: { dateTime: iso(d, h1) }, end: { dateTime: iso(d, h2) }, ...extra });
const EVENTS = {
  "calendar.family": [ev("Swimming", 6, 10, 11), ev("Dinner with friends", 6, 18, 22, { location: "At home" }), ev("Parents' meeting", 7, 8, 9),
    { summary: "Ski weekend", start: { date: "2026-12-12" }, end: { date: "2026-12-13" } }],
  "calendar.work": [ev("Dentist", 7, 16, 17)],
};

function hassOf(todo = true) {
  const h = demoHass({ "calendar.work": { state: "off", attributes: { friendly_name: "Work" } }, "calendar.family": { state: "on", attributes: { friendly_name: "Family" } } });
  h.callApi = (m, path) => Promise.resolve(EVENTS[path.split("?")[0].split("/")[1]] ?? []);
  h.callWS = (req) => Promise.resolve(req.type === "todo/item/list" ? { items: [{ summary: "Put the bins out", status: "needs_action" }, { summary: "Done", status: "completed" }] } : {});
  return h;
}
const CONFIG = (extra = {}) => ({ calendar: { entities: ["calendar.family", "calendar.work"], ...extra } });
const ctxOf = (hass, config = CONFIG()) => Object.assign(makeContext({ hass, config, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } }), { now: () => NOW, refresh() {} });
const settle = () => new Promise((r) => setTimeout(r, 10));

beforeEach(() => { clearPages(); registerPage("calendar", CALENDAR); });

test("registered only with calendar entities", () => {
  assert.ok(hasPage("calendar", ctxOf(hassOf())));
  assert.equal(hasPage("calendar", ctxOf(hassOf(), {})), false);
  assert.equal(hasPage("calendar", ctxOf(hassOf(), { calendar: { entities: [] } })), false);
});

test("today large with the now chip and past events dimmed, the next six days beside it", async () => {
  const host = hostOf();
  const h = CALENDAR.mount(host, ctxOf(hassOf()), {});
  await settle();
  const rows = [...host.querySelectorAll(".tev")];
  assert.equal(rows.length, 2);
  assert.ok(rows[0].classList.contains("past"));
  assert.ok(rows[1].classList.contains("now"));
  assert.match(rows[1].textContent, /Dinner with friends.*now.*At home/);
  assert.equal(host.querySelectorAll(".wd").length, 6);
  assert.match(host.querySelector(".wd").textContent, /Mon.*7.*Parents' meeting.*Dentist/);
  assert.match(host.querySelector(".cal-week").textContent, /Ski weekend/);
  assert.equal(host.querySelector(".legend").children.length, 2);
  h.destroy();
});

test("the sentence says what is on now, else what is next", async () => {
  const ctx = ctxOf(hassOf());
  const host = hostOf();
  const h = CALENDAR.mount(host, ctx, {});
  await settle();
  assert.equal(sentence(ctx), "Dinner with friends until 22:00");
  assert.equal(sentence(Object.assign(ctx, { now: () => new Date(2026, 11, 6, 12) })), "Next: Dinner with friends at 18:00");
  assert.equal(sentence(Object.assign(ctx, { now: () => new Date(2026, 11, 6, 23) })), "Nothing planned today");
  h.destroy();
});

test("the to-do list appears only with a todo key", async () => {
  const a = hostOf();
  const ha = CALENDAR.mount(a, ctxOf(hassOf(), CONFIG()), {});
  await settle();
  assert.equal(a.querySelector(".cal-todo").textContent, "");
  ha.destroy();
  const b = hostOf();
  const hb = CALENDAR.mount(b, ctxOf(hassOf(), CONFIG({ todo: "todo.family" })), {});
  await settle();
  assert.match(b.querySelector(".cal-todo").textContent, /To do.*Put the bins out/);
  assert.doesNotMatch(b.querySelector(".cal-todo").textContent, /Done/);
  assert.deepEqual(hb.entities, ["calendar.family", "calendar.work", "todo.family"]);
  hb.destroy();
});
