import { test } from "node:test";
import assert from "node:assert/strict";
import { makeContext } from "../core/context.js";
import { costIds, costOf, forgetDays, homeCost, homeRate, onDays, ownCost, ownRate, rateText, roomCost, roomRate } from "./cost.js";

const NB = "\u00a0", DISH = "sensor.energy_meter_device_d_power", RATE = "sensor.energy_meter_device_d_cost_rate";
const st = (state, unit = "PLN/h", more = {}) => ({ state: String(state), attributes: { unit_of_measurement: unit, ...more } });
const ctxOf = (states, lang = "pl") => makeContext({ hass: { language: lang, states }, config: {}, size: { w: 1280, h: 800 } });
const machine = (power = DISH, more = {}) => ({ state: "running", readings: { power }, ...more });

test("a power and a counter have their cost beside them, where the home counts costs", () => {
  const hass = { states: { [RATE]: st(1), "sensor.energy_meter_device_d_cost": st(2, "PLN") } };
  assert.deepEqual([costOf(hass, DISH), costOf(hass, "sensor.energy_meter_device_d_energy"), costOf(hass, "sensor.plug_power"), costOf(hass, "sensor.energy_meter_device_x_power"), costOf(hass, null)], [RATE, "sensor.energy_meter_device_d_cost", null, null, null]);
});

test("a rate is in two decimals with the currency's sign, never less than nothing by rounding", () => {
  const says = (state, unit, lang) => rateText(ctxOf({ [RATE]: st(state, unit) }, lang), RATE);
  assert.deepEqual([says("2.149"), says("-0.001"), says("0.5", "GBP/h", "de"), says("0.5", "EUR/h", "en")], [`2,15${NB}zł/h`, `0,00${NB}zł/h`, `0,50${NB}£/h`, `0.50${NB}€/h`]);
  assert.deepEqual([says("unavailable"), says("unknown"), rateText(ctxOf({}), RATE)], ["—", "—", "—"]);
  assert.equal(rateText(ctxOf({ [RATE]: st(2, "PLN/h", { complete: false }) }), RATE), `~2,00${NB}zł/h`);
});

test("a device: its rate, a dash for one with a power only, nothing where the dash of its power says it all or costs are off", () => {
  const all = { [RATE]: st(2.15), [DISH]: st(1800, "W"), "sensor.plug_power": st(5, "W") };
  const of = (states, m) => ownRate(ctxOf(states), m);
  assert.equal(of(all, machine()), `2,15${NB}zł/h`);
  assert.equal(of(all, machine("sensor.plug_power")), "—");
  assert.deepEqual([of(all, machine(undefined, { readings: {} })), of(all, machine(DISH, { state: "offline" })), of({ ...all, [DISH]: st("unavailable", "W") }, machine()), of({ [DISH]: st(1800, "W") }, machine())], ["", "", "", ""]);
});

test("a room and the whole home: only where costs are counted, and one dash is enough", () => {
  const ROOM = "sensor.energy_meter_area_kitchen", power = { [`${ROOM}_power`]: st(1950, "W") }, both = { ...power, [`${ROOM}_cost_rate`]: st(2.33) };
  assert.equal(roomRate(ctxOf(both), `${ROOM}_power`), `2,33${NB}zł/h`);
  assert.equal(roomRate(ctxOf(power), `${ROOM}_power`), "");
  assert.equal(homeRate(ctxOf({ ...both, "sensor.energy_cost_rate": st(3.1) })), `3,10${NB}zł/h`);
  assert.deepEqual([homeRate(ctxOf(both)), homeRate(ctxOf({ ...power, "sensor.energy_cost_rate": st(3.1) }))], ["—", ""], "the home's own price without devices that have one says nothing here");
});

test("what a screen has to follow for them", () => {
  const hass = { states: { [RATE]: st(1) } };
  assert.deepEqual(costIds(hass, [machine(), machine("sensor.plug_power")]), [RATE]);
});

// What the Recorder says a counter counted: {id: number}, null: it fails.
function homeWith(states, counted) {
  const asked = [], hass = { language: "pl", states, connection: {}, callWS: async (m) => { asked.push(m); if (counted === null) throw new Error("away"); return { change: counted[m.statistic_id] ?? null }; } };
  const ctx = makeContext({ hass, config: {}, size: { w: 1280, h: 800 } });
  return { ctx: { ...ctx, hass, lang: "pl", t: (k, v) => (k === "ng.appliances.cost_day" ? `24 h: ${v.cost}` : k) }, asked };
}
const answered = () => new Promise((r) => { const stop = onDays(() => { stop(); r(); }); });
const COST = "sensor.energy_meter_device_d_cost", PAID = { [DISH]: st(1800, "W"), [RATE]: st(2.15), [COST]: st(7, "PLN") };

test("the last 24 hours come from the Recorder: a dash until it has answered, one question for all who show it", async () => {
  forgetDays();
  const { ctx, asked } = homeWith(PAID, { [COST]: 1.234 }), there = answered();
  assert.deepEqual(ownCost(ctx, machine()), [`2,15${NB}zł/h`, "24 h: —"]);
  ownCost(ctx, machine());
  await there;
  assert.deepEqual(ownCost(ctx, machine()), [`2,15${NB}zł/h`, `24 h: 1,23${NB}zł`]);
  assert.equal(asked.length, 1);
  const { type, statistic_id, types, fixed_period: p } = asked[0];
  assert.deepEqual([type, statistic_id, types, Date.parse(p.end_time) - Date.parse(p.start_time)], ["recorder/statistic_during_period", COST, ["change"], 24 * 3600e3]);
});

test("the last answer stays while the next is fetched, and when that fails", async (t) => {
  forgetDays();
  t.mock.timers.enable({ apis: ["Date"], now: 1e12 });
  const counted = { [COST]: 1 }, { ctx, asked } = homeWith(PAID, counted);
  let there = answered(); ownCost(ctx, machine()); await there;
  t.mock.timers.setTime(1e12 + 301e3); counted[COST] = 2;
  there = answered();
  assert.equal(ownCost(ctx, machine()).at(-1), `24 h: 1,00${NB}zł`);
  await there;
  assert.equal(ownCost(ctx, machine()).at(-1), `24 h: 2,00${NB}zł`);
  t.mock.timers.setTime(1e12 + 602e3); ctx.hass.callWS = async () => { asked.push(0); throw new Error("away"); };
  there = answered(); ownCost(ctx, machine()); await there;
  assert.equal(ownCost(ctx, machine()).at(-1), `24 h: 2,00${NB}zł`);
  assert.equal(asked.length, 3, "a failed question is not asked again at once");
});

test("a device that draws nothing says the day alone; a room and the home have both; no costs, nothing", async () => {
  forgetDays();
  const ROOM = "sensor.energy_meter_area_kitchen", states = { ...PAID, [DISH]: st(0, "W"), [RATE]: st(0), [`${ROOM}_power`]: st(5, "W"), [`${ROOM}_cost_rate`]: st(0), [`${ROOM}_cost`]: st(9, "PLN"), "sensor.energy_cost_rate": st(3), "sensor.energy_cost_today": st(1, "PLN") };
  const { ctx } = homeWith(states, { [COST]: .5, [`${ROOM}_cost`]: 4, "sensor.energy_cost_today": 18.66 }), there = answered(), all = () => [ownCost(ctx, machine()), roomCost(ctx, `${ROOM}_power`), homeCost(ctx)];
  all(); await there;
  assert.deepEqual(all(), [[`24 h: 0,50${NB}zł`], [`0,00${NB}zł/h`, `24 h: 4,00${NB}zł`], [`3,00${NB}zł/h`, `24 h: 18,66${NB}zł`]]);
  assert.deepEqual(ownCost(homeWith({ [DISH]: st(5, "W"), [COST]: st(1, "PLN") }, {}).ctx, machine()), []);
});

test("what the sun gives for nothing is said: a device at work costs 0.00 an hour, beside its day", () => {
  const at = (watts) => ownCost(homeWith({ [DISH]: st(watts, "W"), [COST]: st(1, "PLN"), [`${DISH.replace(/_power$/, "")}_cost_rate`]: st(0, "PLN/h") }, {}).ctx, machine());
  assert.deepEqual(at(1800), [`0,00${NB}zł/h`, "24 h: \u2014"]);
  assert.deepEqual(at(2), ["24 h: \u2014"], "at rest it is no news");
});

// A home whose Recorder answers when the test says so: asks = [{id, yes(value), no()}].
function slowHome(states) {
  const asks = [], hass = { language: "pl", states, connection: {}, callWS: (q) => new Promise((yes, no) => asks.push({ id: q.statistic_id, yes: (v) => yes({ change: v }), no: () => no(new Error("no")) })) };
  return { asks, ctx: makeContext({ hass, config: {}, size: { w: 1280, h: 800 } }) };
}
const soon = () => new Promise((r) => setImmediate(r));
const day = (ctx, power = DISH) => ownCost(ctx, machine(power)).at(-1);

test("an answer is shown though another never comes, and an old one that comes late changes nothing", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.UTC(2026, 0, 5, 12) });
  forgetDays();
  const OTHER = "sensor.energy_meter_device_e_power", { asks, ctx } = slowHome({ ...PAID, [OTHER]: st(5, "W"), "sensor.energy_meter_device_e_cost": st(1, "PLN"), "sensor.energy_meter_device_e_cost_rate": st(1) });
  let drawn = 0; const stop = onDays(() => { drawn++; });
  day(ctx); day(ctx, OTHER);
  asks[1].yes(3); await soon(); t.mock.timers.tick(100);
  assert.deepEqual([drawn, day(ctx, OTHER)], [1, `24 h: 3,00${NB}zł`]);
  t.mock.timers.tick(301000);
  day(ctx);
  asks.at(-1).yes(2); await soon();
  asks[0].yes(1); await soon();
  assert.equal(day(ctx), `24 h: 2,00${NB}zł`);
  stop();
});

test("the cost of 24 hours that nobody could renew for an hour is a dash again", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.UTC(2026, 0, 5, 12) });
  forgetDays();
  const { asks, ctx } = slowHome(PAID);
  day(ctx); asks[0].yes(4); await soon();
  t.mock.timers.tick(50 * 60000); day(ctx); asks.at(-1).no(); await soon();
  assert.equal(day(ctx), `24 h: 4,00${NB}zł`);
  t.mock.timers.tick(11 * 60000);
  assert.equal(day(ctx), "24 h: \u2014");
});
