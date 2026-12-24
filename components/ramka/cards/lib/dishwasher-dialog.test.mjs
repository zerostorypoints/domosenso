import { test } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import { openDishwasher } from "./dishwasher-dialog.js";

const FINISHED = Date.parse("2026-12-05T20:00:00Z");
const cycle = {
  cycle_id: "c1", finished_timestamp: new Date(FINISHED).toISOString(), status: "claimed",
  claimed_at: new Date(FINISHED).toISOString(), claimers: ["person.alex"],
};
const config = { entity: "sensor.dw", claimable: "binary_sensor.dw_claim", energy: "sensor.dw_energy" };
const seconds = (ms) => ms / 1000;

function fixture({ energyRows, priceRows, priceUnit = "CHF/kWh" }) {
  const calls = [];
  const hass = {
    language: "en",
    config: { time_zone: "UTC", currency: "CHF" },
    states: {
      "sensor.dw": { state: "idle", attributes: {} },
      "binary_sensor.dw_claim": { state: "off", attributes: {} },
      "sensor.price": { state: "0.30", attributes: { unit_of_measurement: priceUnit } },
    },
    services: {},
    callWS: async (message) => {
      calls.push(message);
      if (message.type === "energy/get_prefs") return {};
      if (message.type !== "history/history_during_period") return {};
      const id = message.entity_ids[0];
      if (id === "sensor.price") return { "sensor.price": priceRows ?? [] };
      return {
        "sensor.dw": [
          { lu: seconds(FINISHED - 3_600_000), lc: seconds(FINISHED - 3_600_000), s: "in_use", a: {} },
          { lu: seconds(FINISHED - 10_000), lc: seconds(FINISHED - 10_000), s: "idle", a: {} },
        ],
        ...(energyRows ? { "sensor.dw_energy": energyRows } : {}),
      };
    },
  };
  return { hass, calls };
}

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setImmediate(resolve)); };

async function show(t, hass, cfg, energy) {
  const trigger = document.createElement("button");
  document.body.append(trigger);
  const snapshot = { entry: { id: "e", deviceId: "d" }, cycles: [cycle] };
  const handle = openDishwasher({
    getHass: () => hass, config: cfg, lang: "en", t: (_, key) => key, trigger, energy,
    initial: snapshot, load: async () => snapshot, onClose: () => {},
  });
  t.after(() => { handle.close(false); trigger.remove(); });
  await settle();
  const root = document.querySelector("[data-ramka-dishwasher]").shadowRoot;
  return { handle, root, text: () => root.querySelector(".metrics")?.textContent ?? "" };
}

const energyRow = [{ lu: seconds(FINISHED - 5_000), s: "0.9", a: { unit_of_measurement: "kWh" } }];
const priceRow = [{ lu: seconds(FINISHED - 7_200_000), s: "0.30" }];

test("cycle detail shows cost next to energy", async (t) => {
  const { hass } = fixture({ energyRows: energyRow, priceRows: priceRow });
  const view = await show(t, hass, config, { price: "sensor.price" });
  assert.match(view.text(), /0\.9 kWh · 0\.27 CHF/);
});

test("cycle without energy shows no cost", async (t) => {
  const { hass } = fixture({ priceRows: priceRow });
  const view = await show(t, hass, { ...config, energy: undefined }, { price: "sensor.price" });
  assert.doesNotMatch(view.text(), /CHF|·/);
});

test("no price shows energy only", async (t) => {
  const { hass } = fixture({ energyRows: energyRow });
  const view = await show(t, hass, config, undefined);
  assert.match(view.text(), /0\.9 kWh/);
  assert.doesNotMatch(view.text(), /CHF|·/);
});

test("Wh readings are converted to kWh and an unavailable price gives no cost", async (t) => {
  const wh = [{ lu: seconds(FINISHED - 5_000), s: "900", a: { unit_of_measurement: "Wh" } }];
  const priced = fixture({ energyRows: wh, priceRows: priceRow });
  const view = await show(t, priced.hass, config, { price: "sensor.price" });
  assert.match(view.text(), /900 Wh · 0\.27 CHF/);
  view.handle.close(false);
  const gone = fixture({ energyRows: energyRow, priceRows: [{ lu: seconds(FINISHED - 7_200_000), s: "unavailable" }] });
  const second = await show(t, gone.hass, config, { price: "sensor.price" });
  assert.doesNotMatch(second.text(), /CHF/);
});

test("a price read that fails leaves the reading unchanged", async (t) => {
  const { hass } = fixture({ energyRows: energyRow, priceRows: priceRow });
  const real = hass.callWS;
  hass.callWS = async (m) => { if (m.entity_ids?.[0] === "sensor.price") throw new Error("down"); return real(m); };
  const view = await show(t, hass, config, { price: "sensor.price" });
  assert.match(view.text(), /0\.9 kWh/);
  assert.doesNotMatch(view.text(), /CHF/);
});

async function duty(t, { panorama, rewards, compatible = true, status = "unclaimed", offline = false, lost = false, disconnected = false } = {}) {
  const { hass } = fixture({});
  const timestamp = new Date(Date.now() - 1000).toISOString();
  hass.entities = {};
  for (const name of ["alex", "lee"]) {
    hass.entities["sensor." + name] = { platform: "dishwasher_duty", device_id: "d" };
    hass.states["sensor." + name] = { attributes: { person: "person." + name } };
    hass.states["person." + name] = { attributes: { friendly_name: name } };
  }
  const target = { cycle_id: "latest", finished_timestamp: timestamp, status, claimers: [], claimed_at: null };
  const old = Array.from({ length: 6 }, (_, i) => ({
    ...cycle, cycle_id: "past-" + i, claimed_at: timestamp, finished_timestamp: new Date(Date.now() - 10000 - i).toISOString(),
  }));
  const writes = [];
  const actions = ["mark_empty", "undo_empty", "cancel_claim"];
  hass.services.dishwasher_duty = { claim: { fields: { cycle_id: {} } }, claim_past_cycle: {},
    mark_empty: {}, undo_empty: {}, cancel_claim: {} };
  const registry = { id: "e", deviceId: "d" };
  const reader = hass.callWS;
  hass.callWS = async (msg) => msg.type === "call_service"
    ? { response: { total_cycles: 7, timeline: [target, ...old], cycle_actions: compatible ? [...actions,...(target.cycle_actions ?? [])] : [] } }
    : reader(msg);
  const { readDishwasherCycles } = await import("./dishwasher-data.js");
  const load = async () => {
    if (disconnected && writes.length) throw new Error("Lost connection");
    return { entry: registry, cycles: await readDishwasherCycles(hass, registry) };
  };
  const gate = hass.states[config.claimable];
  const sync = () => {
    gate.state = target.status === "unclaimed" ? "on" : "off";
    gate.last_updated = new Date().toISOString();
    gate.attributes = { cycle_id: target.cycle_id, claim_open_since: timestamp, current_claimers: target.claimers };
  };
  sync();
  hass.callService = async (domain, action, data) => {
    writes.push([domain, action, data]);
    if (offline) throw new Error("No response");
    if (action === "set_unload") Object.assign(target, {
      claimers: [...data.persons], unloaded_on: data.unloaded_on, status: data.persons.length ? "claimed" : "unclaimed",
      claimed_at: data.persons.length ? new Date().toISOString() : null,
    });
    if (action === "mark_empty") target.status = "empty";
    if (action === "undo_empty") target.status = "unclaimed";
    if (action === "claim") target.claimers = [...target.claimers, data.person];
    if (action === "cancel_claim") target.claimers = target.claimers.filter(id => id !== data.person);
    sync();
    if (lost) throw new Error("Reply lost after commit");
  };
  const trigger = document.createElement("button");
  const handle = openDishwasher({ getHass: () => hass, config: { ...config, rewards }, panorama, lang: "en", trigger, initial: await load(),
    t: (_, key) => key.split(".").at(-1), load, onClose: () => {} });
  t.after(() => handle.close(false));
  await settle();
  const root = document.querySelector("[data-ramka-dishwasher]").shadowRoot;
  return { root, writes, target, gate, sync, old, handle, hass, load, refresh: async () => handle.update(await load()) };
}

test("empty and undo select exactly one run and history never offers it for assignment", async t => {
  const { root, writes } = await duty(t);
  const mark = root.querySelector("[data-action=mark_empty]");
  assert.ok(mark);
  mark.click();
  mark.click();
  await settle();
  assert.deepEqual(writes, [["dishwasher_duty", "mark_empty", { config_entry_id: "e", cycle_id: "latest" }]]);
  assert.equal(root.querySelector(".choices"), null);
  assert.match(root.querySelector("main").textContent, /empty_cycle/);
  const tabs = root.querySelectorAll("nav button");
  tabs[1].click();
  assert.match(root.querySelector(".history").textContent, /empty_cycle/);
  assert.equal(root.querySelector(".history .pending"), null);
  tabs[0].click();
  root.querySelector("[data-action=undo_empty]").click();
  await settle();
  assert.equal(writes[1][1], "undo_empty");
  assert.ok(root.querySelector(".choices"));
});

test("month tally stays on Cycle while one participation settles, then updates only once", async t => {
  const { root, target, sync, refresh } = await duty(t);
  assert.equal(root.querySelector(".choices .count")?.textContent, "6");
  root.querySelector(".choices button").click();
  await settle();
  assert.match(root.querySelector(".unload-credit").textContent, /6.*pending/);
  assert.ok(root.querySelector("[data-action=cancel_claim]"));
  assert.equal(root.querySelectorAll(".join button").length, 1);
  target.claimed_at = new Date().toISOString();
  target.status = "claimed";
  sync();
  await refresh();
  await refresh();
  assert.equal(root.querySelector("nav button").getAttribute("aria-pressed"), "true");
  assert.equal(root.querySelector(".unload-credit .count").textContent, "7");
  assert.equal(root.querySelector("[data-action=cancel_claim]"), null);
});

test("another participant can join and withdraw only from the selected open cycle", async t => {
  const { root, writes } = await duty(t);
  root.querySelector(".choices button").click();
  await settle();
  assert.ok(root.querySelector(".join button"));
  root.querySelector(".join button").click();
  await settle();
  assert.equal(writes[1][2].person, "person.lee");
  root.querySelector("[data-action=cancel_claim]").click();
  await settle();
  assert.deepEqual(writes[2], ["dishwasher_duty", "cancel_claim", { config_entry_id: "e", cycle_id: "latest", person: "person.alex" }]);
  assert.equal(root.querySelector(".unload-names strong").textContent, "lee");
});

test("a legacy authority never enables an empty action through a newer client", async t => {
  const { root } = await duty(t, { compatible: false });
  assert.equal(root.querySelector("[data-action=mark_empty]"), null);
  assert.ok(root.querySelector(".choices button"));
});

test("a failed decision does not close the run or announce a successful unload", async t => {
  const { root, writes } = await duty(t, { offline: true });
  assert.ok(root.querySelector("[data-action=mark_empty]"));
  root.querySelector("[data-action=mark_empty]").click();
  await settle();
  assert.equal(writes.length, 1);
  assert.ok(root.querySelector(".choices"));
  assert.equal(root.querySelector(".notice").hidden, false);
  assert.equal(root.querySelector(".unload-credit"), null);
});

test("an interrupted write locks the dialog until the cycle can be read again", async t => {
  const { root, writes } = await duty(t, { offline: true, disconnected: true });
  root.querySelector("[data-action=mark_empty]").click();
  await settle();
  assert.equal(root.querySelector(".choices button:not(:disabled)"), null);
  assert.equal(root.querySelector("[data-action=mark_empty]:not(:disabled)"), null);
  root.querySelector("[data-action=refresh]").click();
  await settle();
  assert.equal(writes.length, 1);
});

test("a lost claim response is reconciled by reading, with no second write", async t => {
  const { root, writes } = await duty(t, { lost: true });
  root.querySelector(".choices button").click();
  await settle();
  assert.equal(writes.length, 1);
  assert.match(root.querySelector(".unload-credit").textContent, /6.*pending/);
  assert.equal(root.querySelector(".notice").hidden, true);
});

test("a background change never redirects a person choice to an older wash", async t => {
  const {root, old, target, sync, refresh} = await duty(t);
  Object.assign(old[0], {status:"unclaimed", claimed_at:null, claimers:[]});
  target.status = "empty";
  sync();
  await refresh();
  assert.ok(root.querySelector("[data-action=undo_empty]"));
  assert.equal(root.querySelector(".choices"), null);
});

test("an interrupted background read blocks decisions until refreshed", async t => {
  const {root, handle, refresh} = await duty(t);
  handle.unavailable();
  assert.ok(root.querySelector("[data-action=refresh]"));
  assert.equal(root.querySelector(".choices"), null);
  await refresh();
  assert.ok(root.querySelector(".choices"));
});

test("a newer empty decision wins over a queued refresh during a rejected claim", async t => {
  const {root, target, sync, refresh, hass} = await duty(t);
  hass.callService = async () => {
    await refresh();
    target.status = "empty";
    sync();
    throw Error("conflict");
  };
  root.querySelector(".choices button").click();
  await settle();
  assert.ok(root.querySelector("[data-action=undo_empty]"));
});

test("undo on another client restores the chooser for the same cycle", async t => {
  const {root, target, sync, refresh} = await duty(t, {status: "empty"});
  target.status = "unclaimed";
  sync();
  await refresh();
  assert.ok(root.querySelector(".choices button"));
});

test("the closing click cannot rearm the dialog idle timer", async t => {
  const { root } = await duty(t);
  const timers = t.mock.method(globalThis, "setTimeout", () => 0);
  root.querySelector(".close").click();
  assert.equal(timers.mock.calls.filter(({ arguments: args }) => args[1] === 45000).length, 0);
});

test("return from statistics keeps the pending participant even with older duties", async t => {
  const {root, old} = await duty(t);
  Object.assign(old[0], {status:"unclaimed", claimed_at:null, claimers:[]});
  root.querySelector(".choices button").click();
  await settle();
  const tabs = root.querySelectorAll("nav button");
  tabs[2].click();
  tabs[0].click();
  assert.ok(root.querySelector("[data-action=cancel_claim]"));
});

test("a new live ID resolves a collision without a changed timeline", async t => {
  const {root, gate, handle, load} = await duty(t);
  const fresh = await load();
  fresh.cycles.unshift({...fresh.cycles[0],cycle_id:"other"});
  delete gate.attributes.cycle_id;
  const before = await load();
  handle.update({...before, cycles:[]});
  handle.update(fresh);
  gate.attributes.cycle_id = "latest";
  handle.update(fresh);
  assert.ok(root.querySelector("[data-action=mark_empty]"));
});

test("returning from statistics resolves a previously ambiguous run by its live ID", async t => {
  const {root, gate, handle, load} = await duty(t);
  const fresh = await load();
  fresh.cycles.unshift({...fresh.cycles[0],cycle_id:"other"});
  delete gate.attributes.cycle_id;
  handle.update({...fresh, cycles:[]});
  handle.update(fresh);
  const tabs = root.querySelectorAll("nav button");
  tabs[2].click();
  gate.attributes.cycle_id = "latest";
  handle.update(fresh);
  tabs[0].click();
  assert.ok(root.querySelector("[data-action=mark_empty]"));
});

test("a live participant takes priority over a different run at the same time", async t => {
  const {root, gate, handle, load, target, sync} = await duty(t);
  const fresh = await load();
  fresh.cycles.unshift({...fresh.cycles[0],cycle_id:"other"});
  delete gate.attributes.cycle_id;
  handle.update({...fresh, cycles:[]});
  handle.update(fresh);
  const tabs = root.querySelectorAll("nav button");
  tabs[2].click();
  target.claimers = ["person.lee"];
  sync();
  const joined = await load();
  joined.cycles.unshift(fresh.cycles[0]);
  handle.update(joined);
  tabs[0].click();
  assert.ok(root.querySelector("[data-action=cancel_claim]"));
});

test("a pending share does not displace the advertised older assignment on entry", async t => {
  const {root, gate, handle, load, target, sync, old} = await duty(t);
  target.claimers = ["person.lee"];
  sync();
  Object.assign(old[0], {status:"unclaimed", claimed_at:null, claimers:[]});
  handle.update({...await load(),cycles:[]});
  handle.update(await load());
  assert.ok(root.querySelector(".choices"));
  assert.equal(root.querySelector("[data-action=cancel_claim]"), null);
});

test("a tied open cycle without an ID directs the user to history", async t => {
  const {root, gate, handle, load, target, sync} = await duty(t);
  target.claimers = ["person.lee"];
  sync();
  delete gate.attributes.cycle_id;
  const fresh = await load();
  fresh.cycles.unshift({...fresh.cycles[0],cycle_id:"other"});
  handle.update({...fresh,cycles:[]});
  handle.update(fresh);
  assert.match(root.querySelector("main").textContent, /changed/);
  assert.equal(root.querySelector("[data-action]"), null);
});

const rewards = {
  "person.alex": { scene: "rockets", message: "Great job, <Alex>!" },
  "person.extra": { scene: "strength" },
};

test("NG rewards only the verified cycle, separates pending credit and never writes on replay", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const { root, target, sync, refresh, writes } = await duty(t, { panorama, rewards, lost: true });
  const get = selector => root.querySelector(selector);
  assert.equal(root.querySelectorAll(".choices button").length, 2);
  assert.equal(get(".replay"), null);
  const choose = get(".choices button");
  choose.click();
  assert.equal(writes.length, 0);
  const commit = get("[data-action=confirm-selection]");
  commit.click();
  commit.click();
  assert.equal(get(".replay"), null);
  await settle();
  assert.equal(get(".reward-title").textContent, rewards["person.alex"].message);
  assert.equal(get(".reward-title alex"), null);
  assert.equal(get(".duty-result .count").textContent, "6");
  assert.ok(get(".pending"));
  get(".replay").click();
  get(".replay").click();
  target.claimed_at = new Date().toISOString();
  target.status = "claimed";
  sync();
  await refresh();
  await refresh();
  assert.equal(get(".duty-result .count").textContent, "7");
  assert.equal(get(".pending"), null);
  assert.equal(get("nav button").getAttribute("aria-pressed"), "true");
  assert.equal(writes.length, 1);
});

test("NG empty and undo are quiet and preserve the monthly tally", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const { root, writes } = await duty(t, { panorama, rewards });
  root.querySelector("[data-action=mark_empty]").click();
  await settle();
  assert.equal(root.querySelector("canvas, .replay, .celebration"), null);
  root.querySelector("[data-action=undo_empty]").click();
  await settle();
  assert.equal(root.querySelector(".choices .count").textContent, "6");
  assert.equal(writes.length, 2);
});

test("NG does not award on failed readback", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const { root } = await duty(t, { panorama, rewards, disconnected: true });
  root.querySelector(".choices button").click();
  root.querySelector("[data-action=confirm-selection]").click();
  await settle();
  assert.ok(root.querySelector("[data-action=refresh]"));
  assert.equal(root.querySelector(".replay, .celebration, canvas"), null);
});

test("NG reduced motion, shared participation, withdrawal and Classic isolation", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  Object.defineProperty(media, "matches", { value: true });
  t.mock.method(window, "matchMedia", () => media);
  const { root, writes, handle } = await duty(t, { panorama, rewards });
  const choose = () => root.querySelector(".choices button").click();
  choose();
  root.querySelector("[data-action=confirm-selection]").click();
  await settle();
  assert.ok(root.querySelector("canvas"));
  assert.ok(root.querySelector(".replay").hidden);
  choose();
  root.querySelector("[data-action=confirm-selection]").click();
  await settle();
  assert.equal(root.querySelectorAll(".duty-result").length, 2);
  assert.equal(root.querySelector(".reward-title").textContent, "thanks");
  root.querySelectorAll("[data-action=cancel_claim]")[1].click();
  await settle();
  assert.equal(writes.length, 3);
  assert.equal(root.querySelectorAll(".duty-result").length, 1);
  assert.equal(root.querySelector(".replay"), null);
  handle.close(false);
  const classic = await duty(t, { rewards });
  classic.root.querySelector(".choices button").click();
  await settle();
  assert.ok(classic.root.querySelector(".unload-credit"));
  assert.equal(classic.root.querySelector(".panorama"), null);
});

test("NG invalidates a local reward when another client withdraws and reassigns it", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const { root, target, refresh, sync, writes } = await duty(t, { panorama, rewards });
  root.querySelector(".choices button").click();
  root.querySelector("[data-action=confirm-selection]").click();
  await settle();
  assert.ok(root.querySelector(".replay"));
  target.claimers = [];
  sync();
  await refresh();
  assert.equal(root.querySelector(".panorama .choices .count")?.textContent, "6");
  assert.equal(root.querySelector(".replay"), null);
  target.claimers = ["person.alex"];
  sync();
  await refresh();
  assert.equal(root.querySelector(".replay, canvas"), null);
  assert.equal(root.querySelector(".reward-title").textContent, "done_by");
  assert.equal(writes.length, 1);
});

test("NG distinguishes finish from recording and counts only this month", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const { root, old, target, refresh, sync } = await duty(t, { panorama, rewards });
  old[0].claimed_at = new Date(Date.now() - 40 * 86400000).toISOString();
  await refresh();
  assert.equal(root.querySelector(".person .count").textContent, "5");
  root.querySelector(".choices button").click();
  root.querySelector("[data-action=confirm-selection]").click();
  await settle();
  target.claimed_at = new Date().toISOString();
  target.status = "claimed";
  sync();
  await refresh();
  assert.equal(root.querySelector(".receipt strong").textContent, "wash_finished");
  assert.match(root.querySelector("details").textContent, /recorded/);
  assert.equal(root.querySelector(".duty-result .count").textContent, "6");
});

test("NG labels the available actions and reserves the chooser artwork for selection", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const { root } = await duty(t, { panorama, rewards: {
    "person.alex": { scene: "plates", message: "Unexpected" },
    "person.lee": { scene: "unknown", message: "Unexpected" },
  } });
  for (const prompt of ["choose", "join"]) {
    const group = root.querySelector(".choices[role=group]");
    assert.ok(group);
    assert.equal(root.getElementById(group.getAttribute("aria-labelledby")).textContent, prompt);
    const choice = group.querySelector("button");
    assert.match(choice.getAttribute("aria-label"), /monthly_unloads/);
    choice.click();
    root.querySelector("[data-action=confirm-selection]").click();
    await settle();
    assert.equal(root.querySelector(".reward-title").textContent, "thanks");
  }
  assert.equal(root.querySelector(".choices"), null);
  assert.equal(root.querySelector(".legend strong").textContent, "shared");
});

async function podiumFixture(t) {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const result = await duty(t, { panorama, rewards: {
    ...rewards, "person.lee": { scene: "rainbow" }, "person.sam": { scene: "sweets" },
  } });
  const { root, hass, old, refresh } = result;
  for (const name of ["sam", "extra"]) {
    hass.entities["sensor." + name] = { platform: "dishwasher_duty", device_id: "d" };
    hass.states["sensor." + name] = { attributes: { person: "person." + name } };
  }
  const set = async (...counts) => {
    const ids = ["person.alex", "person.lee", "person.sam", "person.extra"];
    for (const [i, row] of old.entries()) {
      row.claimers = ids.filter((_, j) => i < counts[j]);
      row.status = row.claimers.length ? "claimed" : "empty";
      row.claimed_at = row.claimers.length ? new Date(Date.now() - 1000).toISOString() : null;
    }
    await refresh();
  };
  const tab = i => root.querySelectorAll("nav button")[i].click();
  return { ...result, set, tab, stage: () => root.querySelector(".podium-sky") };
}

test("NG podium shares first place, preserves competition ranks and has no winner at zero", async t => {
  const { root, set, tab, stage, writes } = await podiumFixture(t);
  await set(6, 6, 4, 3);
  tab(2);
  const ranks = () => Array.from(root.querySelectorAll(".race [data-rank]"), el => el.dataset.rank);
  assert.deepEqual(ranks(), ["1", "1", "3", "4"]);
  assert.match(stage().textContent, /alex.*6.*lee.*6/s);
  assert.equal(stage().querySelectorAll("canvas.incoming").length, 1);
  await set(6, 6, 6, 4);
  assert.deepEqual(ranks(), ["1", "1", "1", "4"]);
  await set(6, 6, 6, 6);
  assert.deepEqual(ranks(), ["1", "1", "1", "1"]);
  await set(0, 0, 0, 0);
  assert.equal(stage().querySelectorAll('[data-rank="1"]').length, 0);
  assert.match(stage().textContent, /no_month_claims/);
  assert.equal(root.querySelector(".leader-status").textContent, "");
  assert.deepEqual(writes, []);
});

test("NG hands off once per confirmed change, including a tie reached outside statistics", async t => {
  const { root, stage, set, tab, target, sync, refresh, writes } = await podiumFixture(t);
  tab(2);
  const fading = () => stage().querySelector(".outgoing");
  assert.equal(fading(), null);
  target.claimers = ["person.lee"];
  sync();
  await refresh();
  assert.equal(fading(), null);
  await set(5, 1, 0, 0);
  assert.equal(fading(), null);
  tab(0);
  await set(5, 5, 0, 0);
  assert.equal(stage(), null);
  tab(2);
  assert.ok(fading());
  tab(1);
  tab(2);
  assert.equal(fading(), null);
  await set(5, 6, 0, 0);
  assert.ok(fading());
  assert.equal(stage().querySelector('[data-rank="1"] .score').textContent, "6");
  assert.deepEqual(writes, []);
});

test("NG reduced motion and historical months use still podiums", async t => {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  Object.defineProperty(media, "matches", { value: true, configurable: true });
  t.mock.method(window, "matchMedia", () => media);
  const { root, old, set, tab, stage, refresh } = await podiumFixture(t);
  tab(2);
  await set(4, 5, 1, 1);
  assert.equal(stage().querySelector(".outgoing"), null);
  Object.defineProperty(media, "matches", { value: false });
  old[4].claimed_at = new Date(Date.now() - 32 * 86400000).toISOString();
  await refresh();
  root.querySelector('[data-month="-1"]').click();
  assert.equal(stage().querySelector(".outgoing"), null);
  root.querySelector('[data-month="1"]').click();
  assert.equal(stage().querySelector(".outgoing"), null);
});

test("NG keeps elapsed transition time and the mounted live region across a gate refresh", async t => {
  const { root, stage, tab, set, handle, load, gate, refresh } = await podiumFixture(t);
  let clock = 100;
  t.mock.method(performance, "now", () => clock);
  tab(2);
  const region = root.querySelector(".leader-status");
  await set(5, 5, 1, 0);
  const fading = () => stage().querySelector(".outgoing");
  assert.ok(fading());
  const initialCanvas = fading();
  clock += 400;
  gate.state = gate.state === "on" ? "off" : "on";
  await refresh();
  assert.notEqual(fading(), initialCanvas);
  assert.equal(region.closest('[aria-hidden="true"]'), null);
  assert.ok(fading());
  assert.ok(Number(fading().style.opacity) < .75);
  assert.equal(stage().querySelector("h3").hasAttribute("role"), false);
  assert.ok(region && region === root.querySelector(".leader-status"));
  assert.equal(region.textContent, "two_leaders");
  clock += 1900;
  handle.update(await load(), true);
  assert.equal(fading(), null);
  tab(1);
  assert.equal(region.textContent, "");
});

test("NG refresh clears the podium when Duty removes participants without a ledger change", async t => {
  const { root, set, tab, stage, hass, refresh } = await podiumFixture(t);
  tab(2);
  await set(5, 5, 1, 0);
  const status = root.querySelector(".leader-status");
  assert.equal(status.textContent, "two_leaders");
  const people = hass.entities;
  hass.entities = {};
  await refresh();
  assert.equal(status.textContent, "");
  assert.equal(stage(), null);
  assert.match(root.querySelector(".race").textContent, /no_people/);
  hass.entities = people;
  await refresh();
  assert.equal(stage().querySelectorAll('[data-rank="1"]').length, 2);
});

test("NG stages participants locally, cancels, confirms once and can undo a saved unload", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const {root, target, writes, hass, refresh} = await duty(t,{panorama,rewards,lost:true});
  hass.services.dishwasher_duty.set_unload = {};
  target.cycle_actions = ["set_unload"];
  await refresh();
  const pick = i => root.querySelectorAll(".board button.person")[i].click();
  const action = which => root.querySelector('[data-action="' + which + '-selection"]');
  pick(0);
  pick(1);
  assert.equal(root.querySelectorAll(".board [aria-pressed=true]").length,2);
  assert.equal(root.querySelector(".replay"),null);
  action("cancel").click();
  assert.equal(root.querySelectorAll(".board [aria-pressed=true]").length,0);
  assert.equal(writes.length,0);
  pick(0);
  pick(1);
  const confirm = action("confirm");
  confirm.click();
  confirm.click();
  await settle();
  assert.equal(writes.length,1);
  assert.equal(writes[0][1],"set_unload");
  assert.deepEqual(writes[0][2].persons,["person.alex","person.lee"]);
  assert.deepEqual(writes[0][2].expected_claimers,[]);
  assert.equal(writes[0][2].cycle_id,"latest");
  assert.equal(root.querySelectorAll(".duty-result").length,2);
  action("undo").click();
  assert.equal(writes.length,1);
  action("confirm").click();
  await settle();
  assert.deepEqual(writes[1][2].persons,[]);
  assert.deepEqual(writes[1][2].expected_claimers,["person.alex","person.lee"]);
  assert.equal(root.querySelectorAll(".duty-result").length,0);
});

test("NG never edits a different unload after a refresh or after leaving the cycle", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const {root,target,writes,hass,sync,refresh} = await duty(t,{panorama});
  hass.services.dishwasher_duty.set_unload = {};
  target.cycle_actions = ["set_unload"];
  await refresh();
  const pick = () => root.querySelector(".board button.person").click();
  pick();
  root.querySelectorAll("nav button")[1].click();
  root.querySelectorAll("nav button")[0].click();
  assert.equal(root.querySelectorAll(".board [aria-pressed=true]").length,0);
  pick();
  const stale = root.querySelector("[data-action=confirm-selection]");
  Object.assign(target,{status:"claimed",claimers:["person.lee"],claimed_at:new Date().toISOString()});
  sync();
  await refresh();
  stale.click();
  assert.equal(writes.length,0);
  assert.match(root.querySelector(".duty-result").textContent,/lee/);
});

test("NG does not offer an inert confirmation for an unchanged open co-claim", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const { root, target, sync, hass, writes, refresh } = await duty(t, { panorama });
  hass.services.dishwasher_duty.set_unload = {};
  target.cycle_actions = ["set_unload"];
  target.claimers = ["person.alex"];
  sync();
  await refresh();
  const confirm = () => root.querySelector("[data-action=confirm-selection]");
  assert.equal(Boolean(confirm()), false);
  root.querySelectorAll(".board button.person")[1].click();
  assert.ok(confirm());
  root.querySelector("[data-action=cancel-selection]").click();
  assert.equal(Boolean(confirm()), false);
  assert.equal(writes.length, 0);
});

test("NG drops staged participants if Duty loses batch support", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const { root, target, writes, hass, refresh } = await duty(t, { panorama });
  hass.services.dishwasher_duty.set_unload = {};
  target.cycle_actions = ["set_unload"];
  await refresh();
  for (let i = 0; i < 2; i++) root.querySelectorAll(".board button.person")[i].click();
  const confirm = () => root.querySelector("[data-action=confirm-selection]");
  const old = confirm();
  assert.ok(old);
  target.cycle_actions = [];
  await refresh();
  old.click();
  confirm()?.click();
  await settle();
  assert.equal(writes.length, 0);
  assert.equal(confirm(), null);
});

test("NG cannot edit a different claim with the current window timestamp", async t => {
  const { panorama } = await import("../ng/widgets/dishwasher.js");
  const { root, target, hass, gate, load, handle } = await duty(t, { panorama });
  handle.close(false);
  hass.services.dishwasher_duty.set_unload = {};
  Object.assign(target, { cycle_actions:["set_unload"], claimers:["person.lee"],
    status:"claimed", claimed_at: new Date().toISOString() });
  gate.attributes.cycle_id = "not-yet-loaded";
  const next = openDishwasher({ getHass: () => hass, config, panorama, lang:"en",
    trigger: document.createElement("button"), initial: await load(), load, onClose: () => {},
    t: (_, key) => key.split(".").at(-1) });
  t.after(() => next.close(false));
  await settle();
  const visible = document.querySelector("[data-ramka-dishwasher]").shadowRoot;
  assert.notEqual(root, visible);
  assert.equal(Boolean(visible.querySelector(".board button.person")), false);
  assert.equal(Boolean(visible.querySelector("[data-action=undo-selection]")), false);
});

for (const ng of [false, true]) {
  test((ng ? "NG" : "Classic") + " counts last month's unload in its own month after a later edit", async t => {
    const panorama = ng ? (await import("../ng/widgets/dishwasher.js")).panorama : undefined;
    const { root, old, refresh } = await duty(t, { panorama });
    const now = new Date();
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 12)).toISOString();
    Object.assign(old[0], { finished_timestamp: day, unloaded_on: day.slice(0, 10),
      claimers: ["person.lee"], claimed_at: now.toISOString() });
    await refresh();
    root.querySelectorAll("nav button")[2].click();
    const score = () => [...root.querySelectorAll(".score")].find(el =>
      el.parentElement.textContent.includes("lee"))?.textContent;
    assert.equal(score(), "0");
    root.querySelector('[data-month="-1"]').click();
    assert.equal(score(), "1");
  });
}
