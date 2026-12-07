import { test } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import { openPrinter, printerStatus } from "./printer.js";

const item = {
  entity: "sensor.printer_status",
  printer: { progress: "sensor.printer_progress", remaining: "sensor.printer_remaining" },
};

test("a running printer reports compact remaining time and percentage", () => {
  const hass = { states: {
    [item.entity]: { state: "RUNNING" },
    [item.printer.remaining]: { state: "1.36666666666667", attributes: { unit_of_measurement: "h" } },
    [item.printer.progress]: { state: "37", attributes: { unit_of_measurement: "%" } },
  } };
  assert.deepEqual(printerStatus(hass, item), { key: "running", remaining: "1h 22m", progress: 37, stage: null, layer: null });
  hass.states[item.printer.remaining] = { state: "17", attributes: { unit_of_measurement: "min" } };
  assert.equal(printerStatus(hass, item).remaining, "17m");
});

test("the tile keeps canonical states and drops stale telemetry from inactive states", () => {
  const hass = { states: {
    [item.printer.remaining]: { state: "11" },
    [item.printer.progress]: { state: "78" },
  } };
  for (const [state, key] of [
    ["finish", "finish"], ["failed", "failed"], ["idle", "idle"],
    ["offline", "offline"], ["unavailable", "offline"], ["unknown", "offline"],
  ]) {
    hass.states[item.entity] = { state };
    assert.deepEqual(printerStatus(hass, item), { key, remaining: null, progress: null, stage: null, layer: null });
  }
});

test("preparing and paused printers report valid zero progress, rejecting bad values", () => {
  const hass = { states: {
    [item.entity]: { state: "slicing" },
    [item.printer.progress]: { state: "0" },
    [item.printer.remaining]: { state: "", attributes: { unit_of_measurement: "min" } },
  } };
  assert.deepEqual(printerStatus(hass, item), { key: "prepare", remaining: null, progress: 0, stage: null, layer: null });
  hass.states[item.entity].state = "pause";
  hass.states[item.printer.progress].state = "101";
  assert.deepEqual(printerStatus(hass, item), { key: "pause", remaining: null, progress: null, stage: null, layer: null });
});

test("the stage, layer and a live cancel come from the printer's device by translation key", () => {
  const entities = {
    [item.entity]: { entity_id: item.entity, device_id: "p2s" },
    "sensor.p2s_stage_x": { entity_id: "sensor.p2s_stage_x", device_id: "p2s", translation_key: "stage" },
    "sensor.p2s_layer": { entity_id: "sensor.p2s_layer", device_id: "p2s", translation_key: "current_layer" },
    "sensor.p2s_layers": { entity_id: "sensor.p2s_layers", device_id: "p2s", translation_key: "total_layers" },
    "binary_sensor.p2s_print_error": { entity_id: "binary_sensor.p2s_print_error", device_id: "p2s" },
    "sensor.other_current_stage": { entity_id: "sensor.other_current_stage", device_id: "x1c" },
  };
  const hass = {
    entities,
    formatEntityState: ({ state }) => ({ calibrating_extrusion: "Kalibracja ekstruzji" })[state] ?? state,
    states: {
      [item.entity]: { state: "running" },
      "sensor.p2s_stage_x": { state: "calibrating_extrusion" },
      "sensor.p2s_layer": { state: "8" },
      "sensor.p2s_layers": { state: "21" },
      "sensor.other_current_stage": { state: "paused_user" },
    },
  };
  assert.deepEqual(printerStatus(hass, item), { key: "running", remaining: null, progress: null,
    stage: "Kalibracja ekstruzji", layer: [8, 21] });
  // While printing the stage says nothing the layer does not; an untranslated stage reads as words.
  hass.states["sensor.p2s_stage_x"].state = "printing";
  assert.equal(printerStatus(hass, item).stage, null);
  hass.states["sensor.p2s_stage_x"].state = "check_quick_release";
  assert.equal(printerStatus(hass, item).stage, "Check quick release");
  // A configured entity wins over the device's.
  hass.states["sensor.mine"] = { state: "calibrating_extrusion" };
  assert.equal(printerStatus(hass, { ...item, printer: { ...item.printer, stage: "sensor.mine" } }).stage, "Kalibracja ekstruzji");

  hass.states[item.entity].state = "failed";
  assert.equal(printerStatus(hass, item).key, "failed");
  hass.states["binary_sensor.p2s_print_error"] = { state: "on", attributes: { code: "0300_400C" } };
  assert.equal(printerStatus(hass, item).key, "cancelled");
});

function showHistory(t, hass, printer = {}, rotationHold, energy) {
  const trigger = document.createElement("button");
  document.body.append(trigger);
  let closeCount = 0;
  const handle = openPrinter({
    getHass: () => hass,
    item: { ...item, printer: { ...item.printer, ...printer } },
    lang: "en",
    t: (_, key) => key,
    rotationHold,
    energy,
    trigger,
    onClose: () => { closeCount += 1; },
  });
  t.after(() => { handle.close(false); trigger.remove(); });
  const host = document.querySelector("[data-ramka-printer]");
  return { ...handle, host, root: host.shadowRoot, trigger, closeCount: () => closeCount };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const settleAll = async () => { for (let i = 0; i < 50; i += 1) await settle(); };

test("a configured history sensor shows file names as plain text, newest first", async (t) => {
  const historyEntity = "sensor.printer_history";
  const hass = { states: {
    [historyEntity]: { state: "2", attributes: { files: [
      { name: "First print", modified: 1_790_000_000, status: "finish" },
      { name: "<a>Latest print</a>", modified: "2026-12-04T12:30:00Z", status: "failed" },
    ] } },
  } };
  const { host, root } = showHistory(t, hass, { history_entity: historyEntity });
  assert.ok(host.hasAttribute("data-own-tap"));
  assert.ok(host.hasAttribute("data-own-swipe"));
  assert.equal(root.querySelector("dialog").getAttribute("aria-labelledby"), "printer-history");
  await settle();
  const entries = root.querySelectorAll("li");
  assert.equal(entries.length, 2);
  assert.match(entries[0].textContent, /<a>Latest print<\/a>card\.printer\.failed/);
  assert.equal(entries[0].dataset.status, "failed");
  // A finished print carries no status word; its dot says it.
  assert.equal(entries[1].querySelector(".name").textContent, "First print");
  assert.equal(entries[1].querySelector(".status"), null);
  assert.equal(entries[1].dataset.status, "finish");
  assert.equal(root.querySelector("a"), null);
  assert.equal(entries[0].querySelector("time").dateTime, "2026-12-04T12:30:00.000Z");
});

test("Bambu Lab history resolves the status sensor's device and requests only that printer's cache", async (t) => {
  const hass = {
    callWS: async (message) => {
      if (message.type === "config/entity_registry/get" && message.entity_id === item.entity) {
        return { platform: "bambu_lab", device_id: "device-printer" };
      }
      if (message.type === "config/device_registry/list") return [
        { id: "device-other", identifiers: [["bambu_lab", "other"]] },
        { id: "device-printer", identifiers: [["other", "unused"], ["bambu_lab", "A+B&1"]] },
      ];
      assert.fail(`Unexpected websocket call: ${message.type}`);
    },
    callApi: async (method, path) => {
      assert.equal(method, "GET");
      assert.equal(path, "bambu_lab/print_history?serial=A%2BB%261");
      return { files: [{ filename: "Platter.gcode.3mf", modified: "2026-12-01T17:23:45.123456" }] };
    },
  };
  const { root } = showHistory(t, hass);
  assert.equal(root.querySelector('[role="status"]').textContent, "card.printer.loading");
  await settle();
  assert.match(root.querySelector("li")?.textContent ?? "", /Platter\.gcode\.3mf/);
});

test("an empty cache and an unauthenticated request have distinct history messages", async (t) => {
  const dialog = showHistory(t, { callApi: async () => ({ files: [] }) }, { serial: "printer" });
  await settle();
  assert.equal(dialog.root.querySelector('[role="status"]').textContent, "card.printer.empty");
  dialog.close();

  const error = showHistory(t, { callApi: async () => { throw new Error("unauthorized"); } }, { serial: "printer" });
  await settle();
  assert.equal(error.root.querySelector('[role="status"]').textContent, "card.printer.error");
});

test("Escape closes the dialog, restores focus, and releases the rotation hold", async (t) => {
  const calls = [];
  const hass = {
    callApi: () => new Promise(() => {}),
    callService: async (...args) => calls.push(args),
  };
  const { host, root, trigger, closeCount } = showHistory(t, hass, { serial: "printer" }, {
    start: "script.hold", timer: "timer.hold",
  });
  await settle();
  root.querySelector("dialog").dispatchEvent(new Event("cancel", { cancelable: true }));
  await settle();
  assert.equal(host.isConnected, false);
  assert.ok(document.activeElement === trigger);
  assert.equal(closeCount(), 1);
  assert.deepEqual(calls, [["script", "hold"], ["timer", "cancel", { entity_id: "timer.hold" }]]);
});

test("the Recorder fallback requires a recorded run before a terminal status", async (t) => {
  const task = "sensor.printer_task";
  const hass = {
    callApi: async () => ({ files: [] }),
    callWS: async ({ type, entity_ids }) => {
      assert.equal(type, "history/history_during_period");
      assert.deepEqual(entity_ids, [item.entity, task]);
      return {
        [item.entity]: [
          { s: "finish", lu: 1_790_000_001 },
          { s: "running", lu: 1_790_000_002 },
          { s: "finish", lu: 1_790_000_003 },
          { s: "offline", lu: 1_790_000_004 },
          { s: "finish", lu: 1_790_000_005 },
          { s: "prepare", lu: 1_790_000_006 },
          { s: "pause", lu: 1_790_000_007 },
          { s: "failed", lu: 1_790_000_008 },
          { s: "init", lu: 1_790_000_009 },
          { s: "finish", lu: 1_790_000_010 },
        ],
        [task]: [
          { s: "Folio", lu: 1_790_000_002 },
          { s: "Pen holder", lu: 1_790_000_006 },
        ],
      };
    },
  };
  const { root } = showHistory(t, hass, { serial: "printer", task });
  await settle();
  const entries = root.querySelectorAll("li");
  assert.equal(entries.length, 2);
  assert.match(entries[0].textContent, /Pen holder.*card\.printer\.failed/);
  assert.equal(entries[1].querySelector(".name").textContent, "Folio");
  assert.equal(entries[1].dataset.status, "finish");
});

test("the Recorder fallback marks a printer-reported cancel and groups prints by day on a time axis", async (t) => {
  const task = "sensor.printer_task";
  const error = "binary_sensor.printer_print_error";
  const at = (iso) => Date.parse(iso) / 1000;
  const reads = [];
  const hass = {
    config: { time_zone: "Europe/Zurich" },
    locale: { time_zone: "server" },
    entities: {
      [item.entity]: { entity_id: item.entity, device_id: "p2s" },
      [error]: { entity_id: error, device_id: "p2s", translation_key: "print_error" },
      "binary_sensor.other_print_error": { entity_id: "binary_sensor.other_print_error", device_id: "x1c" },
    },
    callApi: async () => ({ files: [] }),
    callWS: async ({ entity_ids, minimal_response }) => {
      reads.push([entity_ids, minimal_response]);
      if (entity_ids[0] === error) return { [error]: [
        { s: "off", lu: at("2026-11-07T22:00:00Z") },
        { s: "on", a: { code: "0300_400C" }, lu: at("2026-11-07T23:20:05Z") },
        { s: "off", lu: at("2026-11-07T23:27:00Z") },
      ] };
      return {
        [item.entity]: [
          { s: "running", lu: at("2026-11-07T06:04:00Z") },
          { s: "finish", lu: at("2026-11-07T08:26:00Z") },
          { s: "running", lu: at("2026-11-07T23:05:00Z") },
          { s: "failed", lu: at("2026-11-07T23:20:00Z") },
          { s: "running", lu: at("2026-11-07T23:28:00Z") },
          { s: "failed", lu: at("2026-11-07T23:39:00Z") },
        ],
        [task]: [
          { s: "Black", lu: at("2026-11-07T06:00:00Z") },
          { s: "White", lu: at("2026-11-07T23:27:00Z") },
        ],
      };
    },
  };
  const { root } = showHistory(t, hass, { serial: "printer", task });
  await settleAll();
  assert.deepEqual(reads.map(([ids, minimal]) => [ids[0], minimal]).sort(), [[error, false], [item.entity, true]]);
  const sections = [...root.querySelectorAll("section")];
  assert.deepEqual(sections.map((section) => section.querySelector("h3").textContent), ["Sunday", "Saturday"]);
  const [white, black] = sections[0].querySelectorAll("li");
  assert.deepEqual([white.dataset.status, black.dataset.status], ["failed", "cancelled"]);
  assert.equal(black.querySelector(".status").textContent, "card.printer.cancelled");
  assert.equal(black.querySelector(".times").textContent, "00:05\u201300:20");
  assert.equal(black.querySelector(".duration").textContent, "15m");
  const blocks = [...sections[0].querySelectorAll(".axis .block")];
  assert.deepEqual(blocks.map((block) => block.dataset.status), ["failed", "cancelled"]);
  assert.equal(blocks[1].style.insetInlineStart, `${5 / 14.4}%`);
  const finished = sections[1].querySelector("li");
  assert.equal(finished.querySelector(".times").textContent, "07:04\u201309:26");
  assert.equal(finished.querySelector(".duration").textContent, "2h 22m");
  assert.equal(root.querySelector("header .count b").textContent, "3");
});

test("a print over midnight starts the next day's axis at 00", async (t) => {
  const historyEntity = "sensor.printer_history";
  const hass = {
    config: { time_zone: "UTC" },
    locale: { time_zone: "server" },
    states: { [historyEntity]: { state: "1", attributes: { files: [{
      name: "Night", status: "finish", started: Date.parse("2026-11-05T22:00:00Z") / 1000,
      modified: Date.parse("2026-11-06T01:30:00Z") / 1000,
    }] } } },
  };
  const { root } = showHistory(t, hass, { history_entity: historyEntity });
  await settle();
  const block = root.querySelector(".axis .block");
  assert.equal(block.style.insetInlineStart, "0%");
  assert.equal(block.style.width, `${90 / 14.4}%`);
  assert.equal(root.querySelector(".times").textContent, "22:00\u201301:30");
  assert.equal(root.querySelector(".duration").textContent, "3h 30m");
});

// --- Energy and cost of each print (SPEC-066) ---

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const TASK = "sensor.printer_task";
const HISTORY = "sensor.printer_history";
const ENERGY = { loads: [{ id: "printer", meter: "sensor.desk_energy", activity: item.entity }] };
// Whole five minutes two days ago, so the 5-minute statistics line up with the runs.
const T0 = Math.floor((Date.now() - 2 * DAY) / (5 * MIN)) * 5 * MIN;

// Prints are {name, from, to} (to null: still running); the list comes from a history sensor
// whose entries end `offset` after the runs. The meter gives 0.015 kWh every 5 minutes and the
// grid price is a fixed 0.30 CHF/kWh, so a 70-minute print is 0.21 kWh and 0.063 CHF.
// `power` (watts) puts a power entity on the meter's device, so runs get a baseline.
// `unlisted` prints ran (activity and task history) but are not in the history sensor's list.
// `prefsError` is what energy/get_prefs throws.
function energyHass(prints, { offset = 10 * MIN, prefs, fail, power, unlisted = [], prefsError } = {}) {
  const sent = [];
  const activity = [{ s: "idle", lu: (T0 - 3 * DAY) / 1000 }];
  const tasks = [];
  for (const print of [...prints, ...unlisted].sort((a, b) => a.from - b.from)) {
    tasks.push({ s: print.name, lu: (print.from - MIN) / 1000 });
    activity.push({ s: "running", lu: print.from / 1000 });
    if (print.to) activity.push({ s: "finish", lu: print.to / 1000 });
  }
  const files = prints.map((print) => ({
    name: print.name, modified: ((print.to ?? Date.now()) + offset) / 1000, status: print.to ? "finish" : undefined,
  }));
  return {
    sent,
    config: { currency: "CHF" },
    states: {
      [HISTORY]: { state: String(files.length), attributes: { files } },
      "sensor.desk_power": { state: String(power), attributes: { device_class: "power" } },
    },
    entities: power === undefined ? {} : {
      "sensor.desk_energy": { device_id: "desk" }, "sensor.desk_power": { device_id: "desk" },
    },
    async callWS(msg) {
      sent.push(msg);
      if (fail && msg.type !== "energy/get_prefs") throw new Error("offline");
      if (msg.type === "energy/get_prefs" && prefsError) throw prefsError;
      if (msg.type === "energy/get_prefs") return prefs ?? {
        device_consumption: [{ stat_consumption: "sensor.desk_energy", name: "Desk" }],
        energy_sources: [{ type: "grid", flow_from: [{ number_energy_price: 0.3 }] }],
      };
      if (msg.type === "history/history_during_period") {
        const [entity] = msg.entity_ids;
        if (entity === "sensor.desk_power") return { [entity]: [{ s: String(power), lu: (T0 - DAY) / 1000 }] };
        return { [entity]: entity === item.entity ? activity : entity === TASK ? tasks : [] };
      }
      if (msg.type === "recorder/statistics_during_period") {
        const start = Date.parse(msg.start_time);
        const end = Date.parse(msg.end_time);
        const rows = [];
        for (let t = start; t < end; t += 5 * MIN) rows.push({ start: t, change: 0.015 });
        return { [msg.statistic_ids[0]]: rows };
      }
      throw new Error(`unexpected ${msg.type}`);
    },
  };
}

const showEnergy = (t, hass, energy = ENERGY) => showHistory(t, hass, { history_entity: HISTORY, task: TASK }, undefined, energy);
const rowsOf = (root) => [...root.querySelectorAll("li")];
const energyOf = (row) => row.querySelector(".energy").firstChild?.textContent ?? "";

test("print rows show energy when a load matches", async (t) => {
  const hass = energyHass([{ name: "Folio", from: T0, to: T0 + 70 * MIN }]);
  const { root } = showEnergy(t, hass);
  await settle();
  assert.equal(rowsOf(root).length, 1);
  await settleAll();
  const [row] = rowsOf(root);
  assert.equal(energyOf(row), "0.21 kWh");
  assert.equal(row.querySelector(".cost").textContent, "0.06 CHF");
});

test("entries match runs by name within 30 minutes", async (t) => {
  const prints = [{ name: "Folio", from: T0, to: T0 + 70 * MIN }];
  const far = showEnergy(t, energyHass(prints, { offset: 40 * MIN }));
  await settleAll();
  assert.equal(energyOf(rowsOf(far.root)[0]), "");
  assert.equal(far.root.querySelector(".total"), null);
  far.close();

  const renamed = energyHass(prints);
  renamed.states[HISTORY].attributes.files[0].name = "Pen holder";
  const other = showEnergy(t, renamed);
  await settleAll();
  assert.equal(energyOf(rowsOf(other.root)[0]), "");
});

test("a cache entry in the home's wall time matches its run", async (t) => {
  const end = T0 + 70 * MIN;
  const hass = energyHass([{ name: "Folio", from: T0, to: end }]);
  hass.config.time_zone = "Asia/Kolkata";
  // 05:30 ahead of UTC, written without an offset, as the Bambu Lab cache does.
  const wall = new Date(end + 5.5 * 60 * MIN + 5 * MIN).toISOString().slice(0, 19);
  hass.states[HISTORY].attributes.files[0].modified = wall;
  const { root } = showEnergy(t, hass);
  await settleAll();
  assert.ok(energyOf(rowsOf(root)[0]), "no energy");
});

test("running print shows no energy", async (t) => {
  const now = Date.now();
  const hass = energyHass([
    { name: "Folio", from: T0, to: T0 + 70 * MIN },
    { name: "Live", from: now - 30 * MIN, to: null },
  ], { offset: -5 * MIN });
  const { root } = showEnergy(t, hass);
  await settleAll();
  const [live, folio] = rowsOf(root);
  assert.match(live.textContent, /Live/);
  assert.equal(energyOf(live), "");
  assert.ok(energyOf(folio));
});

test("header shows the total of listed runs", async (t) => {
  const hass = energyHass([
    { name: "Folio", from: T0, to: T0 + 70 * MIN },
    { name: "Pen holder", from: T0 + 3 * 60 * MIN, to: T0 + 3 * 60 * MIN + 70 * MIN },
  ]);
  const { root } = showEnergy(t, hass);
  await settleAll();
  assert.ok(rowsOf(root).every((row) => energyOf(row)));
  const total = root.querySelector("header .total");
  assert.ok(total, "no total");
  assert.equal(total.querySelector("b").textContent, "0.42 kWh");
  assert.equal(root.querySelector("header .total-cost b").textContent, "0.13 CHF");
  assert.equal(root.querySelector("header .count b").textContent, "2");
  // Both runs have no baseline, so the total includes the other devices too.
  assert.equal(total.querySelector("span").textContent, "card.energy.withOthers");
  // Every row includes other devices, so the rows do not repeat it.
  assert.equal(root.querySelector(".energy small"), null);
  // Each day's heading carries its own total (the two prints may fall on either side of midnight).
  const days = [...root.querySelectorAll(".day-total")].map((day) => day.textContent);
  assert.ok(days.length && days.every((text) => /kWh\u2002\d/.test(text)), days.join(" | "));
});

test("a total including a provisional run is approximate", async (t) => {
  // The second print ended 20 minutes ago: its after-baseline does not exist yet.
  const end = Math.floor((Date.now() - 20 * MIN) / (5 * MIN)) * 5 * MIN;
  const hass = energyHass([
    { name: "Folio", from: T0, to: T0 + 70 * MIN },
    { name: "Pen holder", from: end - 70 * MIN, to: end },
  ], { power: 0 });
  const { root } = showEnergy(t, hass);
  await settleAll();
  const [recent] = rowsOf(root);
  assert.ok(energyOf(recent).startsWith("\u2248 "), recent.textContent);
  const total = root.querySelector("header .total");
  assert.ok(total.querySelector("b").textContent.startsWith("\u2248 "), total.textContent);
  assert.equal(total.querySelector("span").textContent, "card.printer.energy");
});

test("no energy section leaves the list unchanged", async (t) => {
  const prints = [{ name: "Folio", from: T0, to: T0 + 70 * MIN }];
  const plain = energyHass(prints);
  const none = showEnergy(t, plain, null);
  await settleAll();
  const unrelated = energyHass(prints);
  const other = showEnergy(t, unrelated, { loads: [{ id: "kiln", meter: "sensor.desk_energy", activity: "sensor.kiln" }] });
  await settleAll();
  for (const [hass, { root }] of [[plain, none], [unrelated, other]]) {
    assert.equal(hass.sent.length, 0);
    assert.equal(rowsOf(root).length, 1);
    assert.equal(energyOf(rowsOf(root)[0]), "");
    assert.equal(root.querySelector(".total, .note"), null);
  }
});

test("a load whose meter is not in Energy preferences says so once below the list", async (t) => {
  const hass = energyHass([{ name: "Folio", from: T0, to: T0 + 70 * MIN }], { prefs: { device_consumption: [] } });
  const { root } = showEnergy(t, hass);
  await settleAll();
  assert.equal(energyOf(rowsOf(root)[0]), "");
  assert.equal(root.querySelector(".panel .note")?.textContent, "card.energy.noMeter");
});

test("an energy reading that fails leaves the list without energy", async (t) => {
  const hass = energyHass([{ name: "Folio", from: T0, to: T0 + 70 * MIN }], { fail: true });
  const { root } = showEnergy(t, hass);
  await settleAll();
  assert.equal(rowsOf(root).length, 1);
  assert.equal(energyOf(rowsOf(root)[0]), "");
  assert.equal(root.querySelector(".total"), null);
  assert.equal(root.querySelector('[role="status"]').hidden, true);
});

test("a failed Energy preferences read shows no energy and no note; Energy not configured says no meter", async (t) => {
  const prints = [{ name: "Folio", from: T0, to: T0 + 70 * MIN }];
  const broken = showEnergy(t, energyHass(prints, { prefsError: new Error("socket closed") }));
  await settleAll();
  assert.equal(energyOf(rowsOf(broken.root)[0]), "");
  assert.equal(broken.root.querySelector(".total, .note"), null);
  broken.close();
  const unset = showEnergy(t, energyHass(prints, { prefsError: { code: "not_found", message: "No prefs" } }));
  await settleAll();
  assert.equal(unset.root.querySelector(".panel .note")?.textContent, "card.energy.noMeter");
});

test("runs not in the list are not read", async (t) => {
  const listed = { name: "Folio", from: T0, to: T0 + 70 * MIN };
  const unlisted = [
    { name: "Old", from: T0 - DAY, to: T0 - DAY + 70 * MIN },
    { name: "Later", from: T0 + 5 * 60 * MIN, to: T0 + 6 * 60 * MIN },
  ];
  const hass = energyHass([listed], { unlisted });
  const { root } = showEnergy(t, hass);
  await settleAll();
  assert.ok(energyOf(rowsOf(root)[0]), "the listed print has energy");
  const reads = hass.sent.filter((m) => m.type === "recorder/statistics_during_period")
    .map((m) => [Date.parse(m.start_time), Date.parse(m.end_time)]);
  assert.deepEqual(reads, [[listed.from, listed.to]]);
});
