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
  assert.deepEqual(printerStatus(hass, item), { key: "running", remaining: "1h 22m", progress: 37 });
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
    assert.deepEqual(printerStatus(hass, item), { key, remaining: null, progress: null });
  }
});

test("preparing and paused printers report valid zero progress, rejecting bad values", () => {
  const hass = { states: {
    [item.entity]: { state: "slicing" },
    [item.printer.progress]: { state: "0" },
    [item.printer.remaining]: { state: "", attributes: { unit_of_measurement: "min" } },
  } };
  assert.deepEqual(printerStatus(hass, item), { key: "prepare", remaining: null, progress: 0 });
  hass.states[item.entity].state = "pause";
  hass.states[item.printer.progress].state = "101";
  assert.deepEqual(printerStatus(hass, item), { key: "pause", remaining: null, progress: null });
});

function showHistory(t, hass, printer = {}, rotationHold) {
  const trigger = document.createElement("button");
  document.body.append(trigger);
  let closeCount = 0;
  const handle = openPrinter({
    getHass: () => hass,
    item: { ...item, printer: { ...item.printer, ...printer } },
    lang: "en",
    t: (_, key) => key,
    rotationHold,
    trigger,
    onClose: () => { closeCount += 1; },
  });
  t.after(() => { handle.close(false); trigger.remove(); });
  const host = document.querySelector("[data-ramka-printer]");
  return { ...handle, host, root: host.shadowRoot, trigger, closeCount: () => closeCount };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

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
  assert.match(entries[0].textContent, /<a>Latest print<\/a>.*card\.printer\.failed/);
  assert.match(entries[1].textContent, /First print.*card\.printer\.finish/);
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
  assert.match(entries[1].textContent, /Folio.*card\.printer\.finish/);
});
