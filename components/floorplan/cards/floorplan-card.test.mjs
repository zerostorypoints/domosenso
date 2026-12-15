import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shadowText } from "./testing/dom-env.mjs";
import { withPlan } from "./lib/plan.js";
import { colourAt } from "./lib/maps.js";
import { STYLE } from "./lib/style.js";
import { SOUND, readSensor, sensorLevel, THIRD_OCTAVE as THIRD_CENTRES } from "./lib/sound.js";
import { LINK_COLOURS, IDLE_KEY, dotRadius, lineWidth } from "./lib/traffic.js";
import materials from "./lib/materials.json" with { type: "json" };

await import("./floorplan-card.js");
const load = (lang) => JSON.parse(readFileSync(new URL(`../translations/${lang}.json`, import.meta.url), "utf8"));
const LANGS = { en: load("en"), de: load("de"), pl: load("pl") };
const at = (dict, key) => key.split(".").reduce((node, part) => node?.[part], dict);
const EN = (key) => at(LANGS.en, key);

const sq = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

// The demo home: a living room and a kitchen side by side, an office upstairs.
const planOf = (points = []) => ({
  schema: 1,
  floors: [{
    floor_id: "ground",
    rooms: [
      { area_id: "living_room", polygon: sq(0, 0, 5, 4) },
      { area_id: "kitchen", polygon: sq(5, 0, 3, 4) },
    ],
    points,
  }],
});
const dashboardOf = (plan) => ({
  title: "Floor plan",
  views: [{ path: "plan", type: "panel", cards: [{ type: "custom:floorplan-card", ...(plan ? { plan } : {}) }] }],
});

// A fake hass whose callWS records every call and answers from `answers` (a function or a value per type).
function hassOf({ admin = true, language = "en", dashboard, answers = {} } = {}) {
  const calls = [];
  return {
    calls,
    language,
    locale: { language },
    user: { is_admin: admin },
    areas: {
      living_room: { area_id: "living_room", name: "Living room" },
      kitchen: { area_id: "kitchen", name: "Kitchen" },
      office: { area_id: "office", name: "Office" },
    },
    floors: {},
    devices: {
      d_climate: { id: "d_climate", name: "Climate sensor", area_id: "living_room" },
      d_office: { id: "d_office", name: "Office sensor", area_id: "office" },
    },
    entities: {
      "sensor.alex_temperature": { entity_id: "sensor.alex_temperature", device_id: "d_climate" },
      "sensor.alex_humidity": { entity_id: "sensor.alex_humidity", device_id: "d_climate" },
      "sensor.office_temperature": { entity_id: "sensor.office_temperature", device_id: "d_office" },
      "plant.monstera": { entity_id: "plant.monstera", device_id: null, area_id: "kitchen" },
    },
    states: {
      "sensor.alex_temperature": { state: "21.5", attributes: { device_class: "temperature", unit_of_measurement: "°C" } },
      "sensor.alex_humidity": { state: "48", attributes: { device_class: "humidity", unit_of_measurement: "%" } },
      "sensor.office_temperature": { state: "19", attributes: { device_class: "temperature", unit_of_measurement: "°C" } },
      "plant.monstera": { state: "ok", attributes: { friendly_name: "Monstera" } },
    },
    async callWS(msg) {
      calls.push(msg);
      const answer = answers[msg.type];
      if (typeof answer === "function") return answer(msg);
      if (answer !== undefined) return answer;
      if (msg.type === "lovelace/config") {
        if (!dashboard) throw { code: "config_not_found", message: "not found" };
        return structuredClone(dashboard);
      }
      return null;
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
// The dashboard's calls: the card also reads config_entries/get once, for device categories.
const dashboardCalls = (hass) => hass.calls.filter((c) => c.type !== "config_entries/get");
const RECT = { left: 0, top: 0, width: 800, height: 400, right: 800, bottom: 400, x: 0, y: 0 };

async function make(config, hass) {
  const card = document.createElement("floorplan-card");
  document.body.appendChild(card);
  card.setConfig(config);
  card.hass = hass;
  await settle();
  card.shadowRoot.querySelector("svg").getBoundingClientRect = () => RECT;
  return card;
}
const $ = (card, sel) => card.shadowRoot.querySelector(sel);
const click = (node) => node.dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true }));
const pointer = (node, type, x, y, id = 1, isPrimary = false) => node.dispatchEvent(new window.PointerEvent(type, {
  bubbles: true, composed: true, cancelable: true, clientX: x, clientY: y, pointerId: id, button: 0, isPrimary,
}));
// The plan point under a client point, from the svg's viewBox and the rectangle it fills (meet).
function planAt(card, cx, cy) {
  const [x, y, w, h] = $(card, "svg").getAttribute("viewBox").split(" ").map(Number);
  const s = Math.min(RECT.width / w, RECT.height / h);
  return [x + (cx - (RECT.width - w * s) / 2) / s, y + (cy - (RECT.height - h * s) / 2) / s];
}
function clientAt(card, px, py) {
  const [x, y, w, h] = $(card, "svg").getAttribute("viewBox").split(" ").map(Number);
  const s = Math.min(RECT.width / w, RECT.height / h);
  return [(px - x) * s + (RECT.width - w * s) / 2, (py - y) * s + (RECT.height - h * s) / 2];
}

test("registers once and offers itself in the picker from translations", () => {
  assert.ok(customElements.get("floorplan-card"));
  const entries = window.customCards.filter((c) => c.type === "floorplan-card");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, EN("card.floorplan.name"));
});

test("loads the plan from the dashboard when config has none", async () => {
  const hass = hassOf({ dashboard: dashboardOf(planOf()) });
  const card = await make({}, hass);
  assert.deepEqual(dashboardCalls(hass)[0], { type: "lovelace/config", url_path: "floorplan" });
  assert.equal(card.shadowRoot.querySelectorAll("polygon.room").length, 2);
  const text = shadowText(card);
  assert.ok(text.includes("Living room") && text.includes("Kitchen"), text);
});

test("the Controls plan offers a receiver map and distinguishes zero reports from a missing receiver", async () => {
  const hass = hassOf({ dashboard: dashboardOf(planOf()), admin: false });
  const card = await make({ edit: false, layers: ["climate", "plants"], layer_choice: "one" }, hass);
  const control = "[data-action=ble_reception]";
  assert.equal($(card, control), null);
  const state = { state: "ready", attributes: {
    window_start: "2026-01-01T00:00:00Z", window_end: "2026-01-02T00:00:00Z",
    receivers: ["living_room"],
    devices: [{ label: "Alex", counts: { living_room: 5 } }, { label: "Sam", provisional: true, counts: {} }],
  } };
  card.hass = { ...hass, states: { ...hass.states, "sensor.floorplan_ble_reception": state } };
  assert.ok($(card, control));
  assert.ok($(card, ".bar").hasAttribute("data-own-tap"));
  click($(card, control));
  assert.equal($(card, "[data-ble-area=living_room]").textContent, "5");
  assert.equal($(card, "[data-metric=latest]"), null);
  assert.equal($(card, "[data-ble-area=kitchen]"), null);
  assert.equal($(card, ".ble-reception .no-sensor").getAttribute("data-area"), "kitchen");
  assert.ok(shadowText(card).includes(EN("card.floorplan.ble.description")));
  click($(card, "[data-action=ble_device][data-device='1']"));
  assert.equal($(card, "[data-ble-area=living_room]").textContent, "0");
  assert.ok(shadowText(card).includes(EN("card.floorplan.ble.provisional")));
  click($(card, control));
  assert.equal($(card, ".ble-reception"), null);
  assert.ok($(card, "[data-action=map][data-map=temperature]"));
});

test("most receptions displays one leader or all receiving areas on a tie", async () => {
  const plan = planOf();
  plan.floors[0].rooms.push({ area_id: "office", polygon: sq(8, 0, 4, 4) });
  const source = "sensor.floorplan_ble_reception";
  const end = Math.floor(Date.now() / 60000) * 60000;
  const iso = (time) => new Date(time).toISOString();
  const hass = hassOf();
  const reading = (counts, time = end, incomplete = false) => ({
    state: "ready", attributes: {
      window_start: iso(time - 3600000), window_end: iso(time), receivers: ["living_room", "kitchen", "office"],
      devices: [{ label: "Alex", counts: { living_room: 30 }, latest_window: {
        start: iso(time - 60000), end: iso(time), counts, coverage_incomplete: incomplete,
      } }],
    },
  });
  hass.states[source] = reading({ living_room: 5, kitchen: 4, office: 2 });
  const card = await make({ plan }, hass);
  const update = (state) => { card.hass = { ...hass, states: { ...hass.states, [source]: state } }; };
  const areas = () => [...card.shadowRoot.querySelectorAll("[data-ble-area]")].map((node) => node.dataset.bleArea);
  const leaders = () => [...card.shadowRoot.querySelectorAll("[data-ble-leader]")].map((node) => node.dataset.bleArea);

  click($(card, "[data-action=ble_reception]"));
  assert.ok($(card, "[data-metric=latest]"));
  click($(card, "[data-metric=latest]"));
  assert.deepEqual(areas(), ["living_room"]);
  assert.deepEqual(leaders(), ["living_room"]);

  update(reading({ living_room: 5, kitchen: 5, office: 2 }, end, true));
  assert.deepEqual(areas(), ["living_room", "kitchen", "office"]);
  assert.deepEqual(leaders(), ["living_room", "kitchen"]);
  assert.ok(shadowText(card).includes(EN("card.floorplan.ble.incomplete")));
  update(reading({}));
  assert.deepEqual(areas(), []);
  assert.ok(shadowText(card).includes(EN("card.floorplan.ble.window_empty")));
  update(reading({ living_room: 5 }, end - 180000));
  assert.deepEqual(areas(), []);
  assert.ok(shadowText(card).includes(EN("card.floorplan.ble.window_stale")));
  card.remove();
});

test("the rolling receiver map defaults to observed minutes and distinguishes incomplete zeroes", async () => {
  const report = { state: "ready", attributes: {
    window_start: "2026-01-01T00:00:00Z", window_end: "2026-01-02T00:00:00Z",
    receivers: ["living_room", "kitchen"],
    devices: [{ label: "Alex", counts: { living_room: 30 }, minutes: { living_room: 4 }, available: false }],
    coverage: { expected_polls: 30, successful_polls: 20, incomplete_polls: 1, incomplete_areas: ["kitchen"] },
  } };
  const hass = hassOf();
  hass.states["sensor.floorplan_ble_reception"] = report;
  const card = await make({ plan: planOf() }, hass);
  click($(card, "[data-action=ble_reception]"));
  assert.equal($(card, "[data-ble-area=living_room]").textContent, "4");
  assert.equal($(card, "[data-ble-area=kitchen]").textContent, "—");
  assert.ok(shadowText(card).includes(EN("card.floorplan.ble.incomplete")));
  assert.ok(shadowText(card).includes(EN("card.floorplan.ble.device_unavailable")));
  click($(card, "[data-action=ble_metric][data-metric=counts]"));
  assert.equal($(card, "[data-ble-area=living_room]").textContent, "30");
});

test("the receiver map keeps well-sampled zeroes when another area or watch has gaps", async () => {
  const hass = hassOf();
  hass.states["sensor.floorplan_ble_reception"] = { state: "ready", attributes: {
    window_start: "2026-01-01T00:00:00Z", window_end: "2026-01-02T00:00:00Z",
    receivers: ["living_room", "kitchen"], devices: [
      { label: "Alex", counts: {}, minutes: {} },
      { label: "Sam", counts: {}, minutes: {}, available: true, coverage_incomplete: true },
    ],
    coverage: { expected_polls: 10, successful_polls: 10, incomplete_polls: 1, incomplete_areas: ["kitchen"] },
  } };
  const card = await make({ plan: planOf() }, hass);
  click($(card, "[data-action=ble_reception]"));
  assert.equal($(card, "[data-ble-area=living_room]").textContent, "0");
  assert.equal($(card, "[data-ble-area=kitchen]").textContent, "—");
  click($(card, "[data-action=ble_device][data-device='1']"));
  assert.equal($(card, "[data-ble-area=living_room]").textContent, "—");
});

test("the receiver map ignores unavailable or malformed series and does not appear in a fixed room", async () => {
  const hass = hassOf();
  const source = "sensor.floorplan_ble_reception";
  const card = await make({ plan: planOf() }, hass);
  const attributes = { window_start: "2026-01-01T00:00:00Z", window_end: "2026-01-02T00:00:00Z",
    receivers: ["living_room"], devices: [{ label: "Alex", counts: { living_room: -5 } }] };
  const withData = (state, attrs = attributes) => ({ ...hass, states: { ...hass.states, [source]: { state, attributes: attrs } } });
  card.hass = withData("ready");
  assert.equal($(card, "[data-action=ble_reception]"), null);
  attributes.devices[0].counts.living_room = 5;
  card.hass = withData("ready", { ...attributes });
  assert.ok($(card, "[data-action=ble_reception]"));
  click($(card, "[data-action=ble_reception]"));
  card.hass = withData("unavailable");
  assert.equal($(card, ".ble-reception"), null);
  const scoped = await make({ plan: planOf(), area: "living_room" }, withData("ready"));
  assert.equal($(scoped, "[data-action=ble_reception]"), null);
});

test("a plan in the config is drawn without asking the dashboard", async () => {
  const hass = hassOf();
  const card = await make({ plan: planOf() }, hass);
  assert.equal(dashboardCalls(hass).length, 0);
  assert.equal(card.shadowRoot.querySelectorAll("polygon.room").length, 2);
});

for (const [lang, dict] of Object.entries(LANGS)) {
  test(`no plan message in ${lang}`, async () => {
    const noDashboard = await make({}, hassOf({ language: lang }));
    assert.ok(shadowText(noDashboard).includes(at(dict, "card.floorplan.no_plan")), shadowText(noDashboard));
    const noPlan = await make({}, hassOf({ language: lang, dashboard: dashboardOf(null) }));
    assert.ok(shadowText(noPlan).includes(at(dict, "card.floorplan.no_plan")));
    assert.equal(noPlan.shadowRoot.querySelector("[data-action=edit]"), null);
  });
}

test("an unknown schema is refused with a message", async () => {
  const card = await make({ plan: { schema: 2, floors: [] } }, hassOf());
  assert.ok(shadowText(card).includes(EN("card.floorplan.unsupported")), shadowText(card));
  assert.equal(card.shadowRoot.querySelectorAll("polygon.room").length, 0);
});

test("non-admin has no edit button", async () => {
  const card = await make({ plan: planOf() }, hassOf({ admin: false }));
  assert.equal($(card, "[data-action=edit]"), null);
  assert.ok($(card, "[data-action=zoom_in]"));
});

test("edit: false hides it for an admin", async () => {
  const admin = await make({ plan: planOf() }, hassOf());
  assert.ok($(admin, "[data-action=edit]"));
  const embedded = await make({ plan: planOf(), edit: false }, hassOf());
  assert.equal($(embedded, "[data-action=edit]"), null);
});

test("view mode: a tap on a room selects nothing and changes nothing", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  const room = $(card, "polygon.room");
  pointer(room, "pointerdown", 100, 100);
  pointer(room, "pointerup", 100, 100);
  assert.equal(card.shadowRoot.querySelector(".selected"), null);
  assert.equal($(card, ".area-panel select"), null);
});

test("entering edit mode puts unplaced points at their room's centre", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  const points = card._doc.floors[0].points;
  assert.deepEqual(points.map((p) => [p.device_id ?? p.entity_id, p.x, p.y, p.placed]), [
    ["d_climate", 2.5, 2.6, false],
    ["plant.monstera", 6.5, 2.6, false],
  ]);
  assert.equal(card.shadowRoot.querySelectorAll("g.marker.unplaced").length, 2);
});

test("drag sets placed and moves the marker", async () => {
  const card = await make({ plan: planOf([{ device_id: "d_climate", x: 1, y: 1, placed: false }]) }, hassOf());
  click($(card, "[data-action=edit]"));
  const marker = $(card, 'g.marker[data-key="d_climate"]');
  const [sx, sy] = clientAt(card, 1, 1);
  const [ex, ey] = clientAt(card, 3, 2.5);
  pointer(marker, "pointerdown", sx, sy);
  pointer($(card, "svg"), "pointermove", ex, ey);
  pointer($(card, "svg"), "pointerup", ex, ey);
  const point = card._doc.floors[0].points.find((p) => p.device_id === "d_climate");
  assert.ok(Math.abs(point.x - 3) < 1e-9 && Math.abs(point.y - 2.5) < 1e-9, JSON.stringify(point));
  assert.equal(point.placed, true);
  assert.equal($(card, 'g.marker[data-key="d_climate"]').getAttribute("transform"), "translate(3 2.5)");
});

// `via`: a detour first, for a drop closer to the start than a tap's few pixels.
const drag = (card, from, to, node, via) => {
  const [sx, sy] = clientAt(card, ...from);
  const [ex, ey] = clientAt(card, ...to);
  pointer(node, "pointerdown", sx, sy);
  if (via) pointer($(card, "svg"), "pointermove", ...clientAt(card, ...via));
  pointer($(card, "svg"), "pointermove", ex, ey);
  pointer($(card, "svg"), "pointerup", ex, ey);
};
const corner = (card, area, index) => $(card, `circle.corner[data-area="${area}"][data-index="${index}"]`);
const round = (pt) => pt.map((v) => Math.round(v * 1e6) / 1e6);

test("dragging a corner moves the neighbour's shared corner with it", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  // living_room corner 1 is (5, 0), shared with the kitchen's corner 0.
  drag(card, [5, 0], [5.5, 0], corner(card, "living_room", 1));
  const [living, kitchen] = card._doc.floors[0].rooms;
  assert.deepEqual(round(living.polygon[1]), [5.5, 0]);
  assert.deepEqual(kitchen.polygon[0], living.polygon[1]);
});

test("a corner dropped within 0.05 m of another room's corner or wall snaps onto it", async () => {
  const plan = planOf();
  plan.floors[0].rooms[1].polygon = sq(5.02, 0, 3, 4);           // a 2 cm gap between the rooms
  const card = await make({ plan }, hassOf());
  click($(card, "[data-action=edit]"));
  drag(card, [5, 0], [5.01, 0.01], corner(card, "living_room", 1), [5.5, 1]);
  assert.deepEqual(card._doc.floors[0].rooms[0].polygon[1], [5.02, 0]);
  drag(card, [5, 4], [5.01, 3.9], corner(card, "living_room", 2), [5.5, 3]);
  assert.deepEqual(round(card._doc.floors[0].rooms[0].polygon[2]), [5.02, 3.9]);
});

test("double-click inserts a corner on an edge and removes a corner", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  const edge = $(card, 'line.edge[data-area="kitchen"][data-edge="0"]');   // (5,0)–(8,0)
  const [cx, cy] = clientAt(card, 6, 0);
  edge.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true, composed: true, clientX: cx, clientY: cy }));
  const kitchen = () => card._doc.floors[0].rooms[1].polygon;
  assert.equal(kitchen().length, 5);
  assert.ok(Math.abs(kitchen()[1][0] - 6) < 1e-9 && Math.abs(kitchen()[1][1]) < 1e-9, JSON.stringify(kitchen()));
  $(card, 'circle.corner[data-area="kitchen"][data-index="1"]')
    .dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true, composed: true }));
  assert.deepEqual(kitchen(), sq(5, 0, 3, 4));
});

const tap = (card, px, py, target) => {
  const [x, y] = clientAt(card, px, py);
  const node = target || $(card, "svg");
  pointer(node, "pointerdown", x, y);
  pointer($(card, "svg"), "pointerup", x, y);
};

test("join: two rooms become one, keeping the first one's area", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="join"]'));
  tap(card, 2, 2, $(card, 'polygon.room[data-area="living_room"]'));
  tap(card, 6, 2, $(card, 'polygon.room[data-area="kitchen"]'));
  const rooms = card._doc.floors[0].rooms;
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].area_id, "living_room");
});

test("split: two wall points and an area for the new half", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="split"]'));
  tap(card, 2, 0.01);
  tap(card, 2, 3.99);
  const select = $(card, ".area-panel select");
  assert.ok(select, "an area select for the new room");
  assert.ok(shadowText(card).includes(EN("card.floorplan.area.for_split")));
  select.value = "office";
  select.dispatchEvent(new window.Event("change", { bubbles: true, composed: true }));
  const rooms = card._doc.floors[0].rooms;
  assert.deepEqual(rooms.map((r) => r.area_id), ["living_room", "office", "kitchen"]);
});

test("link: a tapped room gets another area, or a new one created by name", async () => {
  const hass = hassOf({ answers: { "config/area_registry/create": (msg) => ({ area_id: "pantry", name: msg.name }) } });
  const card = await make({ plan: planOf() }, hass);
  click($(card, "[data-action=edit]"));
  tap(card, 6, 2, $(card, 'polygon.room[data-area="kitchen"]'));
  const select = $(card, ".area-panel select");
  assert.ok(select);
  const living = [...select.options].find((o) => o.value === "living_room");
  assert.ok(living.disabled, "an area with a room on this floor is not offered");
  $(card, ".area-panel input").value = "Pantry";
  click($(card, "[data-action=create_area]"));
  await settle();
  assert.deepEqual(hass.calls.at(-1), { type: "config/area_registry/create", name: "Pantry" });
  assert.equal(card._doc.floors[0].rooms[1].area_id, "pantry");
  assert.ok(!hass.calls.some((c) => /delete|device_registry/.test(c.type)));
});

test("wheel zoom keeps the point under the cursor", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  const before = planAt(card, 300, 120);
  const wheel = new window.WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true });
  Object.defineProperties(wheel, { clientX: { value: 300 }, clientY: { value: 120 } });
  $(card, "svg").dispatchEvent(wheel);
  const w0 = Number($(card, "svg").getAttribute("viewBox").split(" ")[2]);
  const after = planAt(card, 300, 120);
  assert.ok(Math.abs(before[0] - after[0]) < 1e-9 && Math.abs(before[1] - after[1]) < 1e-9, `${before} ${after}`);
  assert.ok(wheel.defaultPrevented);
  click($(card, "[data-action=zoom_out]"));
  assert.ok(Number($(card, "svg").getAttribute("viewBox").split(" ")[2]) > w0);
  click($(card, "[data-action=fit]"));
  click($(card, "[data-action=zoom_in]"));
  assert.ok(Number($(card, "svg").getAttribute("viewBox").split(" ")[2]) < 9);
});

test("dragging the background pans", async () => {
  const card = await make({ plan: planOf() }, hassOf({ admin: false }));
  const [x0, y0] = $(card, "svg").getAttribute("viewBox").split(" ").map(Number);
  const room = $(card, "polygon.room");
  pointer(room, "pointerdown", 400, 200);
  pointer($(card, "svg"), "pointermove", 450, 200);
  pointer($(card, "svg"), "pointerup", 450, 200);
  const [x1, y1] = $(card, "svg").getAttribute("viewBox").split(" ").map(Number);
  assert.ok(x1 < x0, `${x0} -> ${x1}`);
  assert.equal(y1, y0);
});

test("save sends withPlan", async () => {
  const plan = planOf([{ device_id: "d_climate", x: 1, y: 1, placed: true }, { entity_id: "plant.monstera", x: 6, y: 1, placed: true }]);
  const dashboard = dashboardOf(plan);
  const hass = hassOf({ dashboard });
  const card = await make({}, hass);
  click($(card, "[data-action=edit]"));
  const marker = $(card, 'g.marker[data-key="d_climate"]');
  const [sx, sy] = clientAt(card, 1, 1);
  const [ex, ey] = clientAt(card, 2, 3);
  pointer(marker, "pointerdown", sx, sy);
  pointer($(card, "svg"), "pointermove", ex, ey);
  pointer($(card, "svg"), "pointerup", ex, ey);
  click($(card, "[data-action=save]"));
  await settle();
  const types = dashboardCalls(hass).map((c) => c.type);
  assert.deepEqual(types, ["lovelace/config", "lovelace/config", "lovelace/config/save"]);
  const save = hass.calls.at(-1);
  assert.equal(save.url_path, "floorplan");
  assert.deepEqual(save.config, withPlan(dashboard, card._doc));
  assert.equal(save.config.views[0].cards[0].plan.floors[0].points[0].placed, true);
  assert.ok(shadowText(card).includes(EN("card.floorplan.saved")), shadowText(card));
});

test("save refuses a changed dashboard", async () => {
  let current = dashboardOf(planOf());
  const hass = hassOf({ answers: { "lovelace/config": () => structuredClone(current) } });
  const card = await make({}, hass);
  click($(card, "[data-action=edit]"));
  current = dashboardOf(planOf([{ entity_id: "plant.monstera", x: 7, y: 3, placed: true }]));
  click($(card, "[data-action=save]"));
  await settle();
  assert.ok(!hass.calls.some((c) => c.type === "lovelace/config/save"));
  assert.ok(shadowText(card).includes(EN("card.floorplan.changed_elsewhere")), shadowText(card));
});

test("empty plan shows the tray and the hint", async () => {
  const card = await make({ plan: { schema: 1, floors: [{ floor_id: null, rooms: [], points: [] }] } }, hassOf());
  assert.ok(shadowText(card).includes(EN("card.floorplan.hint.empty")), shadowText(card));
  click($(card, "[data-action=edit]"));
  const items = [...card.shadowRoot.querySelectorAll(".tray [data-key]")].map((n) => n.getAttribute("data-key"));
  assert.deepEqual(items.sort(), ["d_climate", "d_office", "plant.monstera"]);
  assert.ok(shadowText(card).includes(EN("card.floorplan.tray.title")));
  assert.ok(shadowText(card).includes(EN("card.floorplan.hint.empty")));
});

// ---- staging feedback: drag feedback, marker names, distances to the walls ------------------

test("a tray drag starts no text selection or native drag", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  const item = $(card, '.tray [data-key="d_office"]');
  assert.equal(pointer(item, "pointerdown", 790, 390), false, "pointerdown on a tray item is default-prevented");
  pointer(item, "pointerup", 790, 390);
  assert.match(card.shadowRoot.querySelector("style").textContent, /\.tray \{[^}]*user-select: none/);
});

test("a tray drag shows a ghost marker under the pointer, gone after the drop", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  const item = $(card, '.tray [data-key="d_office"]');
  const [ex, ey] = clientAt(card, 6, 3);
  pointer(item, "pointerdown", 790, 390);
  pointer(item, "pointermove", 900, 395);     // right of the plan's 800 px
  assert.ok(!$(card, "g.ghost"), "no ghost while the pointer is outside the plan");
  pointer(item, "pointermove", ex, ey);
  const ghost = $(card, "g.ghost");
  assert.ok(ghost, "a ghost follows the pointer over the plan");
  const [, gx, gy] = ghost.getAttribute("transform").match(/translate\(([-\d.]+) ([-\d.]+)\)/).map(Number);
  assert.ok(Math.abs(gx - 6) < 1e-6 && Math.abs(gy - 3) < 1e-6, ghost.getAttribute("transform"));
  assert.ok(ghost.textContent.includes("Office sensor"), ghost.textContent);
  pointer(item, "pointerup", ex, ey);
  assert.ok(!$(card, "g.ghost"));
});

test("markers carry no names on the plan, only readings: the name is in the tooltip", async () => {
  const hass = photoHass();
  hass.states["sensor.office_temperature"] = { state: "unavailable", attributes: { device_class: "temperature" } };
  const pts = [{ device_id: "d_climate", x: 1, y: 1, placed: true }, { device_id: "d_office", x: 6, y: 1, placed: true },
    { entity_id: "plant.monstera", x: 6, y: 3, placed: true }];
  const card = await make({ plan: planOf(pts) }, hass);
  const lines = (key) => [...$(card, `g.marker[data-key="${key}"]`).querySelectorAll("text")].map((n) => n.textContent);
  for (const editing of [false, true]) {
    if (editing) click($(card, "[data-action=edit]"));
    assert.deepEqual(lines("d_climate").map((l) => l.replace(/\s/g, "")), ["21.5°C", "48%"], `climate, editing ${editing}`);
    assert.deepEqual(lines("d_office"), [], "no reading: no text, no dash");
    assert.deepEqual(lines("plant.monstera"), [], "a plant's value is its name: no text");
  }
});

test("a room's name sits at the widest spot inside it, shrunk to fit a narrow room", async () => {
  // An L-shaped hall whose centroid falls outside it, and a narrow room with a long name.
  const plan = { schema: 1, floors: [{ floor_id: "ground", points: [], rooms: [
    { area_id: "living_room", polygon: [[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]] },
    { area_id: "kitchen", polygon: [[5, 0], [6, 0], [6, 4], [5, 4]] },
  ] }] };
  const hass = hassOf();
  hass.areas.kitchen.name = "A very long kitchen name";
  const card = await make({ plan }, hass);
  const label = (area) => [...card.shadowRoot.querySelectorAll("text.label")]
    .find((n) => n.textContent === hass.areas[area].name);
  const hall = label("living_room");
  const [hx, hy] = [Number(hall.getAttribute("x")), Number(hall.getAttribute("y"))];
  assert.ok(hy > 0 && hy < 1 && hx > 0 && hx < 4, `in the hall's wide arm: ${hx}, ${hy}`);
  const kitchen = label("kitchen");
  const living = Number(hall.getAttribute("font-size"));
  assert.ok(Number(kitchen.getAttribute("font-size")) < living, "the long name in the 1 m room is smaller");
});

test("a dragged or tapped point shows its distance to the room's walls", async () => {
  const card = await make({ plan: planOf([{ device_id: "d_climate", x: 1, y: 1.5, placed: true }]) }, hassOf());
  click($(card, "[data-action=edit]"));
  assert.equal(card.shadowRoot.querySelectorAll(".dim.to-wall").length, 0, "nothing before a point is picked");
  const node = $(card, 'g.marker[data-key="d_climate"]');
  const [sx, sy] = clientAt(card, 1, 1.5);
  const [ex, ey] = clientAt(card, 2, 1);
  pointer(node, "pointerdown", sx, sy);
  pointer(node, "pointermove", ex, ey);
  // Living room is 5 × 4 m from (0, 0): at (2, 1) the walls are 2, 3, 1 and 3 m away.
  const texts = () => [...card.shadowRoot.querySelectorAll("text.dim.to-wall")].map((n) => n.textContent).sort();
  assert.deepEqual(texts(), ["1.00 m", "2.00 m", "3.00 m", "3.00 m"]);
  pointer(node, "pointerup", ex, ey);
  assert.deepEqual(texts(), ["1.00 m", "2.00 m", "3.00 m", "3.00 m"], "stays after the drop: the point is selected");
  assert.equal(card.shadowRoot.querySelectorAll("line.to-wall").length, 4);
});

// A plant with a photo, as the plants component gives it (entity_picture).
function photoHass(opts) {
  const hass = hassOf(opts);
  hass.states["plant.monstera"] = { state: "ok", attributes: { friendly_name: "Monstera", entity_picture: "/local/plants/monstera.jpg" } };
  return hass;
}
const tip = (card) => $(card, ".tip");
const tipShown = (card) => tip(card) && !tip(card).hidden;

test("hovering a plant on the plan shows a tooltip with its photo and name", async () => {
  const card = await make({ plan: planOf([{ entity_id: "plant.monstera", x: 6, y: 2, placed: true }]) }, photoHass());
  assert.ok(!tipShown(card), "no tooltip before hovering");
  const [mx, my] = clientAt(card, 6, 2);
  pointer($(card, 'g.marker[data-key="plant.monstera"]'), "pointermove", mx, my);
  assert.ok(tipShown(card), "the tooltip shows over the marker");
  assert.equal(tip(card).querySelector("img")?.getAttribute("src"), "/local/plants/monstera.jpg");
  assert.ok(tip(card).textContent.includes("Monstera"), tip(card).textContent);
  const [ex, ey] = clientAt(card, 2, 2);
  pointer($(card, "polygon.room"), "pointermove", ex, ey);
  assert.ok(!tipShown(card), "gone once the pointer leaves the marker");
});

test("a sensor without a photo gets a tooltip with its name and readings, no image", async () => {
  const card = await make({ plan: planOf([{ device_id: "d_climate", x: 1, y: 1, placed: true }]) }, photoHass());
  const [mx, my] = clientAt(card, 1, 1);
  pointer($(card, 'g.marker[data-key="d_climate"]'), "pointermove", mx, my);
  assert.ok(tipShown(card));
  assert.ok(!tip(card).querySelector("img"));
  assert.ok(tip(card).textContent.includes("Climate sensor") && tip(card).textContent.includes("21.5"), tip(card).textContent);
});

test("hovering a plant in the tray shows its photo; a drag hides the tooltip", async () => {
  const hass = photoHass();
  hass.entities["plant.monstera"] = { entity_id: "plant.monstera", device_id: null, area_id: null };
  const card = await make({ plan: planOf() }, hass);
  click($(card, "[data-action=edit]"));
  const item = $(card, '.tray [data-key="plant.monstera"]');
  assert.ok(item, "the plant is in the tray");
  pointer(item, "pointermove", 790, 390);
  assert.equal(tip(card)?.querySelector("img")?.getAttribute("src"), "/local/plants/monstera.jpg");
  pointer(item, "pointerdown", 790, 390);
  assert.ok(!tipShown(card), "a drag hides it");
  pointer(item, "pointerup", 790, 390);
});

test("a photo URL that is not a path or http(s) is not used", async () => {
  const hass = photoHass();
  hass.states["plant.monstera"].attributes.entity_picture = "javascript:alert(1)";
  const card = await make({ plan: planOf([{ entity_id: "plant.monstera", x: 6, y: 2, placed: true }]) }, hass);
  const [mx, my] = clientAt(card, 6, 2);
  pointer($(card, 'g.marker[data-key="plant.monstera"]'), "pointermove", mx, my);
  assert.ok(tipShown(card));
  assert.ok(!tip(card).querySelector("img"));
});

// ---- Amendment 5: categories, colours, layers ------------------------------------------------

// The demo home plus a lamp, a dimmer, a mesh access point (its integration from its config entry).
function categoryHass(opts) {
  const hass = hassOf({ ...opts, answers: { "config_entries/get": [{ entry_id: "e_mesh", domain: "tplink_deco" }], ...(opts?.answers || {}) } });
  Object.assign(hass.devices, {
    d_lamp: { id: "d_lamp", name: "Lamp", area_id: "office" },     // no room on the plan: stays in the tray
    d_dimmer: { id: "d_dimmer", name: "Dimmer", area_id: "living_room" },
    d_mesh: { id: "d_mesh", name: "Mesh node", area_id: "kitchen", config_entries: ["e_mesh"] },
  });
  Object.assign(hass.entities, {
    "light.lamp": { entity_id: "light.lamp", device_id: "d_lamp", platform: "hue" },
    "event.dimmer": { entity_id: "event.dimmer", device_id: "d_dimmer", platform: "hue" },
    "switch.mesh_led": { entity_id: "switch.mesh_led", device_id: "d_mesh", platform: "tplink_deco" },
  });
  Object.assign(hass.states, {
    "light.lamp": { state: "on", attributes: {} },
    "event.dimmer": { state: "unknown", attributes: {} },
    "switch.mesh_led": { state: "on", attributes: {} },
  });
  return hass;
}
const pt = (key, x, y) => ({ device_id: key, x, y, placed: true });
const markerOf = (card, key) => $(card, `g.marker[data-key="${key}"]`);

test("a marker's colour and shape come from its category", async () => {
  const pts = [pt("d_climate", 1, 1), pt("d_lamp", 2, 1), pt("d_dimmer", 3, 1), pt("d_mesh", 6, 1)];
  const card = await make({ plan: planOf(pts) }, categoryHass());
  await settle();
  const shape = (key) => markerOf(card, key).firstElementChild;
  assert.ok(markerOf(card, "d_climate").classList.contains("cat-climate"));
  assert.match(shape("d_climate").getAttribute("style"), /var\(--floorplan-climate, #[0-9a-f]{6}\)/);
  assert.equal(shape("d_lamp").tagName.toLowerCase(), "circle");
  assert.equal(shape("d_dimmer").tagName.toLowerCase(), "rect", "a switch is a square");
  assert.ok(markerOf(card, "d_mesh").classList.contains("cat-radio"), "its integration read from config_entries/get");
  assert.equal(shape("d_mesh").tagName.toLowerCase(), "polygon", "a radio is a diamond");
});

test("layer chips hide and show a category's markers; the choice is remembered", async () => {
  window.localStorage.clear();
  const pts = [pt("d_climate", 1, 1), pt("d_lamp", 2, 1)];
  const card = await make({ plan: planOf(pts) }, categoryHass());
  await settle();
  const chip = (id) => $(card, `.layers [data-layer="${id}"]`);
  assert.ok(chip("climate") && chip("light"), "a chip per category on the plan");
  assert.ok(!chip("shading"), "none for a category with no point");
  click(chip("light"));
  assert.ok(!markerOf(card, "d_lamp"), "light hidden");
  assert.ok(markerOf(card, "d_climate"));
  assert.equal(chip("light").getAttribute("aria-pressed"), "false");
  const again = await make({ plan: planOf(pts) }, categoryHass());
  await settle();
  assert.ok(!markerOf(again, "d_lamp"), "remembered per browser");
  click($(again, '.layers [data-layer="light"]'));
  assert.ok(markerOf(again, "d_lamp"));
  window.localStorage.clear();
});

test("config layers fixes the categories shown, without chips", async () => {
  const pts = [pt("d_climate", 1, 1), pt("d_lamp", 2, 1)];
  const card = await make({ plan: planOf(pts), layers: ["climate"] }, categoryHass());
  await settle();
  assert.ok(markerOf(card, "d_climate"));
  assert.ok(!markerOf(card, "d_lamp"));
  assert.ok(!$(card, ".layers [data-layer]"));
});

test("layer_choice one: a chip per listed layer, exactly one on, the choice remembered", async () => {
  window.localStorage.clear();
  const pts = [pt("d_climate", 1, 1), pt("d_lamp", 2, 1), pt("d_dimmer", 3, 1)];
  const config = { plan: planOf(pts), layers: ["climate", "light"], layer_choice: "one" };
  const card = await make(config, categoryHass());
  await settle();
  const chip = (id) => $(card, `.layers [data-layer="${id}"]`);
  assert.ok(chip("climate") && chip("light") && !chip("plants"), "chips for the listed layers only");
  assert.equal(chip("climate").getAttribute("aria-pressed"), "true", "the first one is on");
  assert.equal(chip("light").getAttribute("aria-pressed"), "false");
  assert.ok(markerOf(card, "d_climate") && !markerOf(card, "d_lamp"));
  assert.ok(chip("light").hasAttribute("data-own-tap"), "the chips keep their taps to themselves");
  click(chip("light"));
  assert.ok(!markerOf(card, "d_climate") && markerOf(card, "d_lamp") && markerOf(card, "d_dimmer"));
  assert.equal(chip("light").getAttribute("aria-pressed"), "true");
  click(chip("light"));
  assert.ok(markerOf(card, "d_lamp"), "tapping the chosen one keeps it: always one layer");
  const again = await make(config, categoryHass());
  await settle();
  assert.ok(markerOf(again, "d_lamp") && !markerOf(again, "d_climate"), "remembered");
  window.localStorage.clear();
});

test("tray items carry their category's coloured dot", async () => {
  const card = await make({ plan: planOf() }, categoryHass());
  await settle();
  click($(card, "[data-action=edit]"));
  for (const d of card.shadowRoot.querySelectorAll(".tray details")) d.open = true;
  const dot = $(card, '.tray [data-key="d_lamp"] .dot');
  assert.ok(dot, card.shadowRoot.querySelector(".tray").innerHTML);
  assert.match(dot.getAttribute("style"), /--floorplan-light/);
});

test("a tapped point's category can be overridden, and set back to what it is", async () => {
  const card = await make({ plan: planOf([pt("d_climate", 1, 1)]) }, categoryHass());
  await settle();
  click($(card, "[data-action=edit]"));
  const [x, y] = clientAt(card, 1, 1);
  pointer(markerOf(card, "d_climate"), "pointerdown", x, y);
  pointer(markerOf(card, "d_climate"), "pointerup", x, y);
  const select = $(card, ".point-panel select.category");
  assert.ok(select, "a category select for the tapped point");
  // The selected option (happy-dom misreads select.value after innerHTML).
  assert.equal(select.querySelector("option[selected]")?.value, "climate");
  select.value = "security";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(card._doc.floors[0].points[0].category, "security");
  assert.ok(markerOf(card, "d_climate").classList.contains("cat-security"));
  const again = $(card, ".point-panel select.category");
  again.value = "climate";
  again.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.ok(!("category" in card._doc.floors[0].points[0]), "its own category: no override stored");
});

test("a point whose device is gone keeps a fallback marker", async () => {
  const card = await make({ plan: planOf([pt("d_gone", 1, 1)]) }, categoryHass());
  await settle();
  assert.ok(markerOf(card, "d_gone").classList.contains("cat-other"));
});

// ---- Amendment 5, stage 2: one point per physical device, registry links --------------------

// categoryHass plus an amplifier's Cast device (no room on the plan: it waits in the tray) and two
// bulbs behind the mesh node standing in as a bridge.
function stage2Hass() {
  const hass = categoryHass();
  Object.assign(hass.devices, {
    d_amp_cast: { id: "d_amp_cast", name: "Speaker (Cast)", area_id: "office" },
    d_bulb1: { id: "d_bulb1", name: "Bulb 1", area_id: "living_room", via_device_id: "d_mesh" },
    d_bulb2: { id: "d_bulb2", name: "Bulb 2", area_id: "living_room", via_device_id: "d_mesh" },
  });
  Object.assign(hass.entities, {
    "media_player.amp_cast": { entity_id: "media_player.amp_cast", device_id: "d_amp_cast", platform: "cast" },
    "light.bulb1": { entity_id: "light.bulb1", device_id: "d_bulb1", platform: "hue" },
    "light.bulb2": { entity_id: "light.bulb2", device_id: "d_bulb2", platform: "hue" },
  });
  Object.assign(hass.states, {
    "media_player.amp_cast": { state: "idle", attributes: {} },
    "light.bulb1": { state: "on", attributes: {} }, "light.bulb2": { state: "on", attributes: {} },
  });
  return hass;
}

test("a device dropped from the tray onto a marker joins that point as the same hardware", async () => {
  const card = await make({ plan: planOf([pt("d_climate", 1, 1)]) }, stage2Hass());
  await settle();
  click($(card, "[data-action=edit]"));
  for (const d of card.shadowRoot.querySelectorAll(".tray details")) d.open = true;
  const item = $(card, '.tray [data-key="d_amp_cast"]');
  assert.ok(item, "the Cast device waits in the tray");
  const [x, y] = clientAt(card, 1, 1);
  pointer(item, "pointerdown", 790, 390);
  pointer(item, "pointermove", x + 2, y + 1);
  pointer(item, "pointerup", x + 2, y + 1);
  const point = card._doc.floors[0].points.find((p) => p.device_id === "d_climate");
  assert.deepEqual(point.also, ["d_amp_cast"]);
  assert.ok(!card._doc.floors[0].points.some((p) => p.device_id === "d_amp_cast"), "not a point of its own");
  assert.ok(!$(card, '.tray [data-key="d_amp_cast"]'));
});

test("the point panel lists joined devices; separating one puts it back in the tray", async () => {
  const card = await make({ plan: planOf([{ ...pt("d_climate", 1, 1), also: ["d_amp_cast"] }]) }, stage2Hass());
  await settle();
  click($(card, "[data-action=edit]"));
  const [x, y] = clientAt(card, 1, 1);
  pointer(markerOf(card, "d_climate"), "pointerdown", x, y);
  pointer(markerOf(card, "d_climate"), "pointerup", x, y);
  const button = $(card, '.point-panel [data-action="separate"][data-device="d_amp_cast"]');
  assert.ok(button, $(card, ".point-panel")?.innerHTML);
  assert.ok($(card, ".point-panel").textContent.includes("Speaker (Cast)"));
  click(button);
  assert.ok(!("also" in card._doc.floors[0].points[0]));
  for (const d of card.shadowRoot.querySelectorAll(".tray details")) d.open = true;
  assert.ok($(card, '.tray [data-key="d_amp_cast"]'), "back in the tray");
});

test("hovering or tapping a point draws its registry links; nothing else does", async () => {
  const pts = [pt("d_mesh", 6, 1), pt("d_bulb1", 1, 1), pt("d_bulb2", 3, 1), pt("d_climate", 2, 3)];
  const card = await make({ plan: planOf(pts) }, stage2Hass());
  await settle();
  const links = () => card.shadowRoot.querySelectorAll("line.link").length;
  assert.equal(links(), 0, "no links until a point is hovered");
  const [mx, my] = clientAt(card, 6, 1);
  pointer(markerOf(card, "d_mesh"), "pointermove", mx, my);
  assert.equal(links(), 2, "the hub to both bulbs");
  const [bx, by] = clientAt(card, 1, 1);
  pointer(markerOf(card, "d_bulb1"), "pointermove", bx, by);
  assert.equal(links(), 1, "a bulb to its hub");
  const [cx, cy] = clientAt(card, 2, 3);
  pointer(markerOf(card, "d_climate"), "pointermove", cx, cy);
  assert.equal(links(), 0, "a point with no registry link");
  click($(card, "[data-action=edit]"));
  pointer(markerOf(card, "d_mesh"), "pointerdown", mx, my);
  pointer(markerOf(card, "d_mesh"), "pointerup", mx, my);
  assert.equal(links(), 2, "a tapped point keeps its links while picked");
});

test("a joined point's tooltip names every device it stands for", async () => {
  const card = await make({ plan: planOf([{ ...pt("d_climate", 1, 1), also: ["d_amp_cast"] }]) }, stage2Hass());
  await settle();
  const [x, y] = clientAt(card, 1, 1);
  pointer(markerOf(card, "d_climate"), "pointermove", x, y);
  const text = $(card, ".tip").textContent;
  assert.ok(text.includes("Climate sensor") && text.includes("Speaker (Cast)"), text);
});

// ---- clusters: a room's unplaced devices as one dot that opens into their list ----------------

const clusterOf = (card, area) => $(card, `g.cluster[data-cluster="${area}"]`);

test("a room's unplaced devices are one dot with their count; placed ones and a lone one are not", async () => {
  const card = await make({ plan: planOf([pt("d_bulb2", 1, 3)]) }, stage2Hass());
  await settle();
  click($(card, "[data-action=edit]"));
  // Living room: climate, dimmer, bulb 1 put down by edit mode (bulb 2 is placed); kitchen: the mesh node and the plant.
  const living = clusterOf(card, "living_room");
  assert.ok(living, card.shadowRoot.querySelector("svg").innerHTML.slice(0, 300));
  assert.equal(living.querySelector("text").textContent, "3");
  for (const key of ["d_climate", "d_dimmer", "d_bulb1"]) assert.ok(!markerOf(card, key), `${key} is in the cluster`);
  assert.ok(markerOf(card, "d_bulb2"), "a placed device keeps its own marker");
  assert.equal(clusterOf(card, "kitchen").querySelector("text").textContent, "2");
  const lone = await make({ plan: planOf([{ device_id: "d_climate", x: 1, y: 1, placed: false }]) }, hassOf());
  assert.ok(markerOf(lone, "d_climate") && !$(lone, "g.cluster"), "one unplaced device is its own marker");
});

test("tapping a cluster lists its devices; dragging one out places it and the count drops", async () => {
  const card = await make({ plan: planOf() }, stage2Hass());
  await settle();
  click($(card, "[data-action=edit]"));
  const living = clusterOf(card, "living_room");
  const [cx, cy] = living.getAttribute("transform").match(/translate\(([-\d.]+) ([-\d.]+)\)/).slice(1).map(Number);
  const [sx, sy] = clientAt(card, cx, cy);
  pointer(living, "pointerdown", sx, sy);
  pointer(living, "pointerup", sx, sy);
  const items = [...card.shadowRoot.querySelectorAll(".cluster-list [data-point]")];
  assert.deepEqual(items.map((n) => n.getAttribute("data-point")).sort(), ["d_bulb1", "d_bulb2", "d_climate", "d_dimmer"]);
  assert.ok(items.every((n) => n.querySelector(".dot")), "each with its category's dot");
  assert.ok($(card, ".cluster-list").textContent.includes("Climate sensor"));
  const item = $(card, '.cluster-list [data-point="d_climate"]');
  const [ex, ey] = clientAt(card, 4, 3);
  pointer(item, "pointerdown", 100, 100);
  pointer(item, "pointermove", ex, ey);
  assert.ok($(card, ".cluster-list").hidden, "the list is out of the way while a device is dragged");
  pointer(item, "pointerup", ex, ey);
  assert.ok(!$(card, ".cluster-list").hidden, "and back after the drop");
  const climate = card._doc.floors[0].points.find((p) => p.device_id === "d_climate");
  assert.ok(climate.placed && Math.abs(climate.x - 4) < 1e-6 && Math.abs(climate.y - 3) < 1e-6, JSON.stringify(climate));
  assert.ok(markerOf(card, "d_climate"), "placed: its own marker now");
  assert.equal(clusterOf(card, "living_room").querySelector("text").textContent, "3");
  assert.equal(card.shadowRoot.querySelectorAll(".cluster-list [data-point]").length, 3, "the list stays open, shorter");
});

test("a link to a device inside a cluster ends at the cluster's dot, named", async () => {
  // The hub is placed; both bulbs wait unplaced in the living room's cluster with the climate sensor.
  const plan = planOf([pt("d_mesh", 6, 1), { device_id: "d_bulb1", x: 2, y: 2, placed: false },
    { device_id: "d_bulb2", x: 2.2, y: 2, placed: false }, { device_id: "d_climate", x: 2.4, y: 2, placed: false }]);
  const card = await make({ plan }, stage2Hass());
  await settle();
  const [mx, my] = clientAt(card, 6, 1);
  pointer(markerOf(card, "d_mesh"), "pointermove", mx, my);
  const lines = [...card.shadowRoot.querySelectorAll("line.link")];
  assert.equal(lines.length, 1, "one line to the cluster, not one per hidden bulb");
  const [cx, cy] = clusterOf(card, "living_room").getAttribute("transform").match(/translate\(([-\d.]+) ([-\d.]+)\)/).slice(1).map(Number);
  assert.ok(Math.abs(Number(lines[0].getAttribute("x2")) - cx) < 1e-6 && Math.abs(Number(lines[0].getAttribute("y2")) - cy) < 1e-6);
  const label = $(card, "text.link-label");
  assert.ok(label && label.textContent.includes("Bulb 1") && label.textContent.includes("Bulb 2"), label?.textContent);
});

test("a link label names two devices of a cluster, then counts the rest", async () => {
  const hass = stage2Hass();
  for (const n of [3, 4, 5]) {
    hass.devices[`d_bulb${n}`] = { id: `d_bulb${n}`, name: `Bulb ${n}`, area_id: "living_room", via_device_id: "d_mesh" };
    hass.entities[`light.bulb${n}`] = { entity_id: `light.bulb${n}`, device_id: `d_bulb${n}`, platform: "hue" };
    hass.states[`light.bulb${n}`] = { state: "on", attributes: {} };
  }
  const bulbs = [1, 2, 3, 4, 5].map((n, i) => ({ device_id: `d_bulb${n}`, x: 2 + i * 0.1, y: 2, placed: false }));
  const card = await make({ plan: planOf([pt("d_mesh", 6, 1), ...bulbs]) }, hass);
  await settle();
  const [mx, my] = clientAt(card, 6, 1);
  pointer(markerOf(card, "d_mesh"), "pointermove", mx, my);
  assert.equal($(card, "text.link-label").textContent, "Bulb 1, Bulb 2 +3");
});

test("a tap elsewhere closes the cluster list; hovering a cluster names its devices", async () => {
  const card = await make({ plan: planOf() }, stage2Hass());
  await settle();
  click($(card, "[data-action=edit]"));
  const living = clusterOf(card, "living_room");
  const [cx, cy] = living.getAttribute("transform").match(/translate\(([-\d.]+) ([-\d.]+)\)/).slice(1).map(Number);
  const [sx, sy] = clientAt(card, cx, cy);
  pointer(living, "pointermove", sx, sy);
  assert.ok($(card, ".tip").textContent.includes("Bulb 1"), $(card, ".tip").textContent);
  pointer(clusterOf(card, "living_room"), "pointerdown", sx, sy);
  pointer(clusterOf(card, "living_room"), "pointerup", sx, sy);
  assert.ok($(card, ".cluster-list [data-point]"));
  const [rx, ry] = clientAt(card, 6.5, 3.5);
  pointer($(card, "polygon.room"), "pointerdown", rx, ry);
  pointer($(card, "polygon.room"), "pointerup", rx, ry);
  assert.ok(!$(card, ".cluster-list [data-point]"), "closed");
});

// ---- roles: a radar wired to a Bluetooth proxy ------------------------------------------------

function radarHass() {
  const hass = categoryHass();
  hass.devices.d_proxy = { id: "d_proxy", name: "Office proxy", area_id: "kitchen" };
  hass.devices.d_adapter = { id: "d_adapter", name: "Adapter", via_device_id: "d_proxy" };
  Object.assign(hass.entities, {
    "binary_sensor.proxy_presence": { entity_id: "binary_sensor.proxy_presence", device_id: "d_proxy", platform: "esphome", original_name: "Presence" },
    "light.proxy_led": { entity_id: "light.proxy_led", device_id: "d_proxy", platform: "esphome" },
  });
  Object.assign(hass.states, {
    "binary_sensor.proxy_presence": { state: "on", attributes: { device_class: "occupancy" } },
    "light.proxy_led": { state: "off", attributes: {} },
  });
  return hass;
}

test("a further role is a ring in its colour around the dot", async () => {
  const card = await make({ plan: planOf([pt("d_proxy", 6, 1), pt("d_climate", 1, 1)]) }, radarHass());
  await settle();
  const proxy = markerOf(card, "d_proxy");
  assert.equal(proxy.firstElementChild.tagName.toLowerCase(), "polygon", "still a radio's diamond");
  const rings = [...proxy.querySelectorAll("circle.role-ring")];
  assert.equal(rings.length, 1);
  assert.match(rings[0].getAttribute("style"), /--floorplan-security/);
  assert.equal(markerOf(card, "d_climate").querySelectorAll("circle.role-ring").length, 0);
});

test("a dot shows while any of its roles' layers is on; the chips list every role", async () => {
  window.localStorage.clear();
  const card = await make({ plan: planOf([pt("d_proxy", 6, 1)]) }, radarHass());
  await settle();
  const chip = (id) => $(card, `.layers [data-layer="${id}"]`);
  assert.ok(chip("radio") && chip("security"), "both of its roles have a chip");
  click(chip("radio"));
  assert.ok(markerOf(card, "d_proxy"), "radio off, presence on: still shown");
  click(chip("security"));
  assert.ok(!markerOf(card, "d_proxy"), "both off: hidden");
  window.localStorage.clear();
});

test("the tooltip lists a device's presence sensors with their state", async () => {
  const card = await make({ plan: planOf([pt("d_proxy", 6, 1)]) }, radarHass());
  await settle();
  const [x, y] = clientAt(card, 6, 1);
  pointer(markerOf(card, "d_proxy"), "pointermove", x, y);
  assert.ok($(card, ".tip").textContent.includes("Presence: on"), $(card, ".tip").textContent);
});

test("the tooltip names a dot's category and what its ring means", async () => {
  const card = await make({ plan: planOf([pt("d_proxy", 6, 1), pt("d_climate", 1, 1)]) }, radarHass());
  await settle();
  const [x, y] = clientAt(card, 6, 1);
  pointer(markerOf(card, "d_proxy"), "pointermove", x, y);
  const tip = $(card, ".tip");
  assert.ok(tip.textContent.includes("Radios and hubs"), tip.textContent);
  assert.ok(tip.textContent.includes(`${EN("card.floorplan.roles.also")} Presence and security`), tip.textContent);
  assert.match(tip.querySelector(".tip-roles .ring").getAttribute("style"), /--floorplan-security/);
  const [cx, cy] = clientAt(card, 1, 1);
  pointer(markerOf(card, "d_climate"), "pointermove", cx, cy);
  assert.ok(tip.textContent.includes("Climate") && !tip.querySelector(".tip-roles .ring"), "no ring, no ring line");
});

test("the layer bar explains the rings when a dot has one", async () => {
  const card = await make({ plan: planOf([pt("d_proxy", 6, 1)]) }, radarHass());
  await settle();
  assert.ok($(card, ".layers .ring-legend")?.textContent.includes(EN("card.floorplan.roles.legend")));
  const plain = await make({ plan: planOf([pt("d_climate", 1, 1)]) }, radarHass());
  await settle();
  assert.ok(!$(plain, ".layers .ring-legend"), "no ring on the plan, no legend");
});

// ---- reading labels laid out clear of walls and each other ------------------------------------

test("a dot's readings go above it when below would cross a wall", async () => {
  const card = await make({ plan: planOf([pt("d_climate", 2, 3.95)]) }, hassOf());
  const texts = [...markerOf(card, "d_climate").querySelectorAll("text.value")];
  assert.equal(texts.length, 2);
  assert.ok(texts.every((t) => Number(t.getAttribute("y")) < 0), texts.map((t) => t.getAttribute("y")).join());
});

test("readings that cannot stay beside their dot get a leader line to it", async () => {
  // The climate sensor's two readings in a ring of eight unrelated dots, apart enough not to stack.
  const ring = [[2, 1.75], [2, 2.25], [1.75, 2], [2.25, 2], [1.82, 1.82], [2.18, 2.18], [1.82, 2.18], [2.18, 1.82]];
  const hass = hassOf();
  ring.forEach((_, i) => {
    hass.devices[`d_r${i}`] = { id: `d_r${i}`, name: `Dot ${i}`, area_id: "living_room" };
    hass.entities[`light.r${i}`] = { entity_id: `light.r${i}`, device_id: `d_r${i}`, platform: "hue" };
    hass.states[`light.r${i}`] = { state: "on", attributes: {} };
  });
  const card = await make({ plan: planOf([pt("d_climate", 2, 2), ...ring.map((at, i) => pt(`d_r${i}`, ...at))]) }, hass);
  await settle();
  assert.ok(markerOf(card, "d_climate").querySelector("line.leader"), "a leader to the dot");
});

// ---- dots stay in rooms; a dot dropped on a dot stacks --------------------------------------

function dragMarker(card, key, from, to) {
  const [sx, sy] = clientAt(card, ...from);
  const [ex, ey] = clientAt(card, ...to);
  pointer(markerOf(card, key), "pointerdown", sx, sy);
  pointer($(card, "svg"), "pointermove", ex, ey);
  pointer($(card, "svg"), "pointerup", ex, ey);
}
const pointAt = (card, key) => card._doc.floors[0].points.find((p) => (p.device_id ?? p.entity_id) === key);

test("a dot dragged out of every room stays on the nearest wall, during the drag and after", async () => {
  const card = await make({ plan: planOf([pt("d_climate", 1, 1)]) }, hassOf());
  click($(card, "[data-action=edit]"));
  const [sx, sy] = clientAt(card, 1, 1);
  const [ox, oy] = clientAt(card, -1, 2);
  pointer(markerOf(card, "d_climate"), "pointerdown", sx, sy);
  pointer($(card, "svg"), "pointermove", ox, oy);
  assert.deepEqual([pointAt(card, "d_climate").x, pointAt(card, "d_climate").y], [0, 2], "held at the wall while dragged");
  pointer($(card, "svg"), "pointerup", ox, oy);
  assert.deepEqual([pointAt(card, "d_climate").x, pointAt(card, "d_climate").y], [0, 2]);
  dragMarker(card, "d_climate", [0, 2], [3, 6]);
  assert.deepEqual([pointAt(card, "d_climate").x, pointAt(card, "d_climate").y], [3, 4]);
  dragMarker(card, "d_climate", [3, 4], [6, 2]);
  assert.deepEqual([pointAt(card, "d_climate").x, pointAt(card, "d_climate").y], [6, 2], "into another room is fine");
});

test("a device dropped from the tray outside every room lands on the nearest wall", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  for (const d of card.shadowRoot.querySelectorAll(".tray details")) d.open = true;
  const item = $(card, '.tray [data-key="d_office"]');
  const [ex, ey] = clientAt(card, 9, 2);
  pointer(item, "pointerdown", 790, 390);
  pointer(item, "pointermove", ex, ey);
  pointer(item, "pointerup", ex, ey);
  assert.deepEqual([pointAt(card, "d_office").x, pointAt(card, "d_office").y], [8, 2]);
});

test("a dot dropped on another dot snaps onto it and the two become one dot with their list", async () => {
  const card = await make({ plan: planOf([pt("d_climate", 1, 1), pt("d_lamp", 3, 2)]) }, categoryHass());
  await settle();
  click($(card, "[data-action=edit]"));
  dragMarker(card, "d_climate", [1, 1], [3.05, 2.03]);
  assert.deepEqual([pointAt(card, "d_climate").x, pointAt(card, "d_climate").y], [3, 2], "snapped onto the other dot");
  assert.ok(pointAt(card, "d_climate").placed);
  const stack = $(card, 'g.cluster[data-cluster^="at:"]');
  assert.ok(stack, "one dot for both");
  assert.equal(stack.querySelector("text").textContent, "2");
  assert.ok(!markerOf(card, "d_climate") && !markerOf(card, "d_lamp"));
  const [cx, cy] = clientAt(card, 3, 2);
  pointer(stack, "pointerdown", cx, cy);
  pointer(stack, "pointerup", cx, cy);
  assert.deepEqual([...card.shadowRoot.querySelectorAll(".cluster-list [data-point]")].map((n) => n.getAttribute("data-point")).sort(),
    ["d_climate", "d_lamp"]);
  const item = $(card, '.cluster-list [data-point="d_lamp"]');
  const [ex, ey] = clientAt(card, 4, 3);
  pointer(item, "pointerdown", 100, 100);
  pointer(item, "pointermove", ex, ey);
  pointer(item, "pointerup", ex, ey);
  assert.ok(markerOf(card, "d_lamp") && markerOf(card, "d_climate"), "dragged out: two markers again");
  assert.ok(!$(card, 'g.cluster[data-cluster^="at:"]'));
});

test("placed dots too close to tell apart on screen are one dot; zoomed in they part", async () => {
  // Two lamps on one spot and a third 7 mm off: the third used to hide under the stack's dot.
  const pts = [pt("d_lamp", 2.071, 3.528), pt("d_dimmer", 2.071, 3.528), pt("d_climate", 2.078, 3.527)];
  const card = await make({ plan: planOf(pts) }, categoryHass());
  await settle();
  const stack = $(card, 'g.cluster[data-cluster^="at:"]');
  assert.equal(stack?.querySelector("text").textContent, "3");
  assert.ok(!markerOf(card, "d_climate"), "no marker hidden under the dot");
  const far = await make({ plan: planOf([pt("d_lamp", 2, 2), pt("d_climate", 2.1, 2)]) }, categoryHass());
  await settle();
  assert.ok($(far, 'g.cluster[data-cluster^="at:"]'), "10 cm at the fitted zoom (about 10 px): one dot");
  for (let i = 0; i < 12; i++) click($(far, "[data-action=zoom_in]"));
  assert.ok(!$(far, 'g.cluster[data-cluster^="at:"]') && markerOf(far, "d_lamp") && markerOf(far, "d_climate"),
    "zoomed in: two markers");
});

test("a dot dropped near, not on, another dot keeps its place", async () => {
  const card = await make({ plan: planOf([pt("d_climate", 1, 1), pt("d_lamp", 3, 2)]) }, categoryHass());
  await settle();
  click($(card, "[data-action=edit]"));
  dragMarker(card, "d_climate", [1, 1], [3.6, 2]);
  assert.deepEqual([pointAt(card, "d_climate").x, pointAt(card, "d_climate").y], [3.6, 2]);
  assert.ok(!$(card, 'g.cluster[data-cluster^="at:"]'));
});

test("a sensor dragged from the tray lands on the plan, placed", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  const item = $(card, '.tray [data-key="d_office"]');
  const [ex, ey] = clientAt(card, 6, 3);
  pointer(item, "pointerdown", 790, 390);
  pointer(item, "pointermove", ex, ey);
  pointer(item, "pointerup", ex, ey);
  const point = card._doc.floors[0].points.find((p) => p.device_id === "d_office");
  assert.ok(point && point.placed && Math.abs(point.x - 6) < 1e-9 && Math.abs(point.y - 3) < 1e-9, JSON.stringify(point));
  assert.equal($(card, '.tray [data-key="d_office"]'), null);
});

test("values show the temperature and humidity of one device on one marker", async () => {
  const card = await make({ plan: planOf([{ device_id: "d_climate", x: 1, y: 1, placed: true }]) }, hassOf({ admin: false }));
  const markers = card.shadowRoot.querySelectorAll("g.marker");
  assert.equal(markers.length, 1);
  const text = markers[0].textContent;
  assert.ok(text.includes("21.5 °C") && text.includes("48 %"), text);
  const quiet = await make({ plan: planOf([{ device_id: "d_climate", x: 1, y: 1, placed: true }]), values: false }, hassOf());
  assert.ok(!quiet.shadowRoot.querySelector("g.marker").textContent.includes("21.5"));
});

test("a floor select appears in edit mode when the plan has more than one floor", async () => {
  const plan = planOf();
  plan.floors.push({ floor_id: "upstairs", rooms: [{ area_id: "office", polygon: sq(0, 0, 4, 3) }], points: [] });
  const card = await make({ plan, floor: "upstairs" }, hassOf());
  assert.equal(card.shadowRoot.querySelectorAll("polygon.room").length, 1);
  click($(card, "[data-action=edit]"));
  const select = $(card, "select.floor");
  assert.ok(select);
  select.value = "ground";
  select.dispatchEvent(new window.Event("change", { bubbles: true, composed: true }));
  assert.equal(card.shadowRoot.querySelectorAll("polygon.room").length, 2);
});

test("a plan with no floors shows the hint and edits as one empty floor", async () => {
  const card = await make({ plan: { schema: 1, floors: [] } }, hassOf());
  assert.ok(shadowText(card).includes(EN("card.floorplan.hint.empty")), shadowText(card));
  click($(card, "[data-action=edit]"));
  assert.ok($(card, '.tray [data-key="d_climate"]'));
  click($(card, '[data-action=tool][data-tool="split"]'));
  tap(card, 1, 1);
  tap(card, 2, 2);
  assert.equal($(card, ".area-panel select"), null);
  click($(card, "[data-action=cancel]"));
  assert.ok(shadowText(card).includes(EN("card.floorplan.hint.empty")));
});

test("a pointerup that never came does not leave the card pinching", async () => {
  const card = await make({ plan: planOf() }, hassOf({ admin: false }));
  const svg = $(card, "svg");
  pointer(svg, "pointerdown", 100, 100, 7, true);              // its pointerup is lost
  const [x0, , w0] = svg.getAttribute("viewBox").split(" ").map(Number);
  pointer(svg, "pointerdown", 400, 200, 8, true);
  pointer(svg, "pointermove", 450, 200, 8);
  pointer(svg, "pointerup", 450, 200, 8);
  const [x1, , w1] = svg.getAttribute("viewBox").split(" ").map(Number);
  assert.equal(w1, w0, "no zoom");
  assert.ok(x1 < x0, `panned: ${x0} -> ${x1}`);
});

test("lostpointercapture ends a drag", async () => {
  const card = await make({ plan: planOf() }, hassOf({ admin: false }));
  const svg = $(card, "svg");
  pointer(svg, "pointerdown", 100, 100, 3);
  pointer(svg, "lostpointercapture", 100, 100, 3);
  assert.equal(card._pointers.size, 0);
  assert.equal(card._drag, null);
});

test("a new reading while editing keeps the typed area name and redraws the value", async () => {
  const hass = hassOf();
  const card = await make({ plan: planOf([{ device_id: "d_climate", x: 1, y: 1, placed: true }]) }, hass);
  click($(card, "[data-action=edit]"));
  tap(card, 6, 2, $(card, 'polygon.room[data-area="kitchen"]'));
  const input = $(card, ".area-panel input");
  input.value = "Pan";
  card.hass = { ...hass, states: { ...hass.states,
    "sensor.alex_temperature": { ...hass.states["sensor.alex_temperature"], state: "22.0" } } };
  assert.equal($(card, ".area-panel input"), input);
  assert.equal(input.value, "Pan");
  assert.ok($(card, 'g.marker[data-key="d_climate"]').textContent.includes("22.0 °C"));
});

test("an area created from the card shows by name once Home Assistant lists it", async () => {
  const hass = hassOf({ answers: { "config/area_registry/create": (msg) => ({ area_id: "pantry", name: msg.name }) } });
  const card = await make({ plan: planOf() }, hass);
  click($(card, "[data-action=edit]"));
  tap(card, 6, 2, $(card, 'polygon.room[data-area="kitchen"]'));
  $(card, ".area-panel input").value = "Pantry";
  click($(card, "[data-action=create_area]"));
  await settle();
  card.hass = { ...hass, areas: { ...hass.areas, pantry: { area_id: "pantry", name: "Pantry" } } };
  assert.ok($(card, "svg").textContent.includes("Pantry"), $(card, "svg").textContent);
});

test("cancel is disabled while saving", async () => {
  let release;
  const dashboard = dashboardOf(planOf());
  const hass = hassOf({ answers: { "lovelace/config": () => structuredClone(dashboard),
    "lovelace/config/save": () => new Promise((resolve) => { release = resolve; }) } });
  const card = await make({}, hass);
  click($(card, "[data-action=edit]"));
  tap(card, 6, 2, $(card, 'polygon.room[data-area="kitchen"]'));
  click($(card, '[data-action=tool][data-tool="join"]'));
  tap(card, 2, 2, $(card, 'polygon.room[data-area="living_room"]'));
  tap(card, 6, 2, $(card, 'polygon.room[data-area="kitchen"]'));
  assert.ok(!$(card, "[data-action=save]").disabled, "the join made the plan dirty");
  click($(card, "[data-action=save]"));
  await settle();
  assert.ok($(card, "[data-action=cancel]").disabled);
  release();
  await settle();
});

// ---- Task 9: grouped tray, grid, dimensions --------------------------------------------------

const EMPTY_PLAN = () => ({ schema: 1, floors: [{ floor_id: "ground", rooms: [], points: [] }] });
// A second sensor in the office, so its tray group holds two.
function officeHass(opts) {
  const hass = hassOf(opts);
  hass.devices.d_office2 = { id: "d_office2", name: "Desk sensor", area_id: "office" };
  hass.entities["sensor.desk_co2"] = { entity_id: "sensor.desk_co2", device_id: "d_office2" };
  hass.states["sensor.desk_co2"] = { state: "600", attributes: { device_class: "carbon_dioxide", unit_of_measurement: "ppm" } };
  return hass;
}
const group = (card, key) => $(card, `.tray details[data-group="${key}"]`);
const summary = (card, key) => $(card, `.tray summary[data-group="${key}"]`);
const tapNode = (node) => {
  pointer(node, "pointerdown", 790, 390);
  pointer(node, "pointerup", 790, 390);
};

test("the tray groups sensors by room, collapsed, with counts", async () => {
  const card = await make({ plan: EMPTY_PLAN() }, officeHass());
  click($(card, "[data-action=edit]"));
  const groups = [...card.shadowRoot.querySelectorAll(".tray details[data-group]")];
  assert.deepEqual(groups.map((g) => g.getAttribute("data-group")), ["kitchen", "living_room", "office"]);
  assert.ok(groups.every((g) => !g.hasAttribute("open")), "all collapsed when there are several");
  assert.ok(summary(card, "office").textContent.includes("Office"));
  assert.ok(summary(card, "office").textContent.includes("2"), summary(card, "office").textContent);
  assert.deepEqual([...group(card, "office").querySelectorAll("[data-key]")].map((n) => n.getAttribute("data-key")),
    ["d_office2", "d_office"], "items by name: Desk sensor, Office sensor");
});

test("one group starts open; sensors without a room are grouped last under the no-room name", async () => {
  const hass = hassOf();
  hass.entities["sensor.alex_temperature"].device_id = null;
  hass.entities["sensor.alex_humidity"].device_id = null;
  delete hass.entities["sensor.office_temperature"];
  delete hass.states["sensor.office_temperature"];
  const card = await make({ plan: planOf() }, hass);
  click($(card, "[data-action=edit]"));
  const groups = [...card.shadowRoot.querySelectorAll(".tray details[data-group]")];
  assert.deepEqual(groups.map((g) => g.getAttribute("data-group")), ["none"]);
  assert.ok(groups[0].hasAttribute("open"));
  assert.ok(groups[0].textContent.includes(EN("card.floorplan.tray.no_room")), groups[0].textContent);
});

test("a tap on a group's summary opens it, and it stays open through a hass update", async () => {
  const hass = officeHass();
  const card = await make({ plan: EMPTY_PLAN() }, hass);
  click($(card, "[data-action=edit]"));
  tapNode(summary(card, "office"));
  assert.ok(group(card, "office").hasAttribute("open"));
  assert.ok(!group(card, "kitchen").hasAttribute("open"));
  // A renamed area changes the stamp's first line: a full render.
  card.hass = { ...hass, areas: { ...hass.areas, kitchen: { area_id: "kitchen", name: "Galley" } } };
  assert.ok(summary(card, "kitchen").textContent.includes("Galley"), "re-rendered");
  assert.ok(group(card, "office").hasAttribute("open"));
  tapNode(summary(card, "office"));
  assert.ok(!group(card, "office").hasAttribute("open"));
  const press = new window.MouseEvent("click", { bubbles: true, composed: true, cancelable: true, detail: 0 });
  summary(card, "office").dispatchEvent(press);
  assert.ok(group(card, "office").hasAttribute("open"), "a keyboard click (detail 0) toggles it too");
  assert.ok(press.defaultPrevented, "the details element does not toggle itself as well");
});

test("a group dragged onto the plan places all its sensors round the drop point, not placed", async () => {
  const card = await make({ plan: EMPTY_PLAN() }, officeHass());
  click($(card, "[data-action=edit]"));
  const node = summary(card, "office");
  const [ex, ey] = clientAt(card, 3, 2);
  pointer(node, "pointerdown", 790, 390);
  pointer(node, "pointermove", ex, ey);
  pointer(node, "pointerup", ex, ey);
  const points = card._doc.floors[0].points;
  assert.deepEqual(points.map((p) => p.device_id).sort(), ["d_office", "d_office2"]);
  assert.ok(points.every((p) => p.placed === false));
  for (const p of points) assert.ok(Math.abs(Math.hypot(p.x - 3, p.y - 2) - 0.3) < 0.002, JSON.stringify(p));
  assert.equal(group(card, "office"), null, "the group left the tray");
  assert.ok(group(card, "kitchen"));
});

test("a corner dropped with nothing near snaps to the 5 cm grid", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  drag(card, [0, 4], [0.12, 4.33], corner(card, "living_room", 3));
  assert.deepEqual(card._doc.floors[0].rooms[0].polygon[3], [0.1, 4.35]);
});

test("an inserted corner and the ends of a split go to the grid along their wall", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  const edge = $(card, 'line.edge[data-area="kitchen"][data-edge="0"]');   // (5,0)–(8,0)
  const [cx, cy] = clientAt(card, 6.03, 0);
  edge.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true, composed: true, clientX: cx, clientY: cy }));
  assert.deepEqual(card._doc.floors[0].rooms[1].polygon[1], [6.05, 0]);
  click($(card, '[data-action=tool][data-tool="split"]'));
  tap(card, 2.52, 0.01);
  tap(card, 2.52, 3.99);
  assert.deepEqual(card._pendingSplit.a.map((v) => Math.round(v * 1e6) / 1e6), [2.5, 0]);
  assert.deepEqual(card._pendingSplit.b.map((v) => Math.round(v * 1e6) / 1e6), [2.5, 4]);
});

const texts = (card, sel) => [...card.shadowRoot.querySelectorAll(sel)].map((n) => n.textContent);

test("edit mode: a grid, every room's floor area, and the selected room's wall lengths (pl: comma)", async () => {
  const card = await make({ plan: planOf() }, hassOf({ language: "pl" }));
  assert.equal(card.shadowRoot.querySelectorAll("line.grid").length, 0, "no grid in view mode");
  assert.deepEqual(texts(card, "text.dim"), [], "no dimensions in view mode");
  click($(card, "[data-action=edit]"));
  assert.ok(card.shadowRoot.querySelectorAll("line.grid").length > 0);
  const m2 = at(LANGS.pl, "card.floorplan.units.m2");
  assert.deepEqual(texts(card, "text.dim.area"), [`20,0 ${m2}`, `12,0 ${m2}`]);
  assert.deepEqual(texts(card, "text.dim.wall"), [], "no room selected yet");
  tap(card, 2, 2, $(card, 'polygon.room[data-area="living_room"]'));
  const m = at(LANGS.pl, "card.floorplan.units.m");
  assert.deepEqual(texts(card, "text.dim.wall"), [`5,00 ${m}`, `4,00 ${m}`, `5,00 ${m}`, `4,00 ${m}`]);
});

test("while a corner is dragged its room's wall lengths follow it", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  const [sx, sy] = clientAt(card, 5, 0);
  const [ex, ey] = clientAt(card, 5.5, 0);
  pointer(corner(card, "living_room", 1), "pointerdown", sx, sy);
  pointer($(card, "svg"), "pointermove", ex, ey);
  assert.deepEqual(texts(card, "text.dim.wall"), ["5.50 m", "4.03 m", "5.00 m", "4.00 m"]);
  assert.ok(texts(card, "text.dim.area").includes("21.0 m²"), texts(card, "text.dim.area").join(" "));
  pointer($(card, "svg"), "pointerup", ex, ey);
  assert.deepEqual(texts(card, "text.dim.wall"), [], "nothing selected once the drag is over");
});

test("a group tap keeps a half-typed area name", async () => {
  const card = await make({ plan: planOf() }, officeHass());
  click($(card, "[data-action=edit]"));
  tap(card, 2, 2, $(card, 'polygon.room[data-area="living_room"]'));
  const input = $(card, ".area-panel input");
  input.value = "Pantr";
  const wasOpen = group(card, "office").hasAttribute("open");     // the lone group starts open
  tapNode(summary(card, "office"));
  assert.equal(group(card, "office").hasAttribute("open"), !wasOpen);
  // ok, not equal: a failing equal on a DOM node renders the whole happy-dom graph and never ends.
  assert.ok($(card, ".area-panel input") === input, "the panel was not rebuilt");
  assert.equal(input.value, "Pantr");
  tapNode(summary(card, "office"));
  assert.equal($(card, ".area-panel input").value, "Pantr");
});

// ---- maps (Amendment 7) ------------------------------------------------------------------------

function mapsHass(opts) {
  const hass = categoryHass(opts);
  Object.assign(hass.entities, {
    "sensor.alex_co2": { entity_id: "sensor.alex_co2", device_id: "d_climate" },
    "light.dimmer_lamp": { entity_id: "light.dimmer_lamp", device_id: "d_dimmer", platform: "hue" },
  });
  Object.assign(hass.states, {
    "sensor.alex_co2": { state: "900", attributes: { device_class: "carbon_dioxide", unit_of_measurement: "ppm", state_class: "measurement" } },
    "light.lamp": { state: "on", attributes: { brightness: 255 } },
    "light.dimmer_lamp": { state: "off", attributes: {} },
    "plant.monstera": { state: "ok", attributes: { friendly_name: "Monstera",
      sensors: { temperature: "sensor.m_t", brightness: "sensor.m_lx", moisture: "sensor.m_m" } } },
    "sensor.m_t": { state: "19.2", attributes: { device_class: "temperature" } },
    "sensor.m_lx": { state: "640", attributes: { device_class: "illuminance" } },
    "sensor.m_m": { state: "31", attributes: { device_class: "moisture" } },
  });
  return hass;
}
const plantPt = (x, y) => ({ entity_id: "plant.monstera", x, y, placed: true });
const lines = (card, key) => [...markerOf(card, key).querySelectorAll("text.value")].map((n) => [n.textContent, n.classList.contains("main")]);

test("maps: a reading map is heat inside each room, hatched where a room has no sensor", async () => {
  window.localStorage.clear();
  const card = await make({ plan: planOf([pt("d_climate", 1, 1)]), layers: ["climate"] }, mapsHass());
  await settle();
  const chips = [...card.shadowRoot.querySelectorAll(".bar [data-action=map]")].map((b) => b.getAttribute("data-map"));
  assert.deepEqual(chips, ["temperature", "humidity", "carbon_dioxide"]);
  const cells = card.shadowRoot.querySelectorAll(".heat rect");
  assert.ok(cells.length > 0);
  for (const c of cells) assert.ok(Number(c.getAttribute("x")) < 5, "heat stays in the living room");
  assert.equal(card.shadowRoot.querySelectorAll(".heat .no-sensor").length, 1, "the kitchen is hatched");
  const legend = $(card, ".bar .legend");
  assert.ok(legend, "the legend sits in the bar, never over the plan");
  assert.ok(!$(card, ".body .legend"));
  assert.ok(legend.textContent.includes("17.0 °C") && legend.textContent.includes("24.0 °C"), legend.textContent);
  assert.ok(legend.textContent.includes(EN("card.floorplan.maps.no_sensor")));
  assert.deepEqual(lines(card, "d_climate")[0], ["21.5 °C", true], "the map's reading first, marked");
  click($(card, '.bar [data-map="carbon_dioxide"]'));
  assert.deepEqual(lines(card, "d_climate")[0], ["900 ppm", true]);
  const again = await make({ plan: planOf([pt("d_climate", 1, 1)]), layers: ["climate"] }, mapsHass());
  await settle();
  assert.equal($(again, '.bar [data-map="carbon_dioxide"]').getAttribute("aria-pressed"), "true", "remembered");
  window.localStorage.clear();
});

test("maps: a plant shows its three readings, and a point of another layer counts on the map", async () => {
  window.localStorage.clear();
  const card = await make({ plan: planOf([plantPt(6, 1), pt("d_climate", 1, 1)]), layers: ["plants"] }, mapsHass());
  await settle();
  assert.deepEqual(lines(card, "plant.monstera"), [["640 lx", true], ["19.2 °C", false], ["31 %", false]]);
  click($(card, '.bar [data-map="temperature"]'));
  assert.ok(markerOf(card, "d_climate"), "a room thermometer counts on the plants' temperature map");
  assert.equal(card.shadowRoot.querySelectorAll(".heat .no-sensor").length, 0, "both rooms have a temperature");
  window.localStorage.clear();
});

test("maps: 24 h shows each reading's figure from the hourly statistics", async () => {
  window.localStorage.clear();
  const rows = (vals) => vals.map(([mean, min, max]) => ({ start: 0, mean, min, max }));
  const hass = mapsHass({ answers: { "recorder/statistics_during_period": {
    "sensor.alex_temperature": rows([[20, 18, 22], [22, 21, 24]]),
    "sensor.alex_co2": rows([[700, 500, 1200]]),
  } } });
  const card = await make({ plan: planOf([pt("d_climate", 1, 1), { ...pt("d_office", 6, 1), placed: false }]), layers: ["climate"] }, hass);
  await settle();
  click($(card, '.bar [data-action=day][data-day="1"]'));
  await settle();
  const call = hass.calls.find((c) => c.type === "recorder/statistics_during_period");
  assert.deepEqual(call.types, ["mean", "min", "max"]);
  assert.equal(call.period, "hour");
  assert.deepEqual(call.statistic_ids, ["sensor.alex_co2", "sensor.alex_humidity", "sensor.alex_temperature",
    "sensor.office_temperature"], "an unplaced point's too: its label shows the figure");
  assert.ok(Math.abs(Date.parse(call.start_time) - (Date.now() - 24 * 3600e3)) < 60e3);
  assert.deepEqual(lines(card, "d_climate"), [["21.0 °C", true], ["1200 ppm", false]],
    "temperature: the mean; CO2: the highest; humidity without statistics left out");
  click($(card, '.bar [data-map="carbon_dioxide"]'));
  assert.ok(shadowText(card).includes("24 h, highest"));
  window.localStorage.clear();
});

// The living room names its own sensor; a thermometer on an amplifier stands in its corner.
function roomSensorHass(opts) {
  const hass = mapsHass(opts);
  hass.areas.living_room.temperature_entity_id = "sensor.alex_temperature";
  hass.entities["sensor.amp_temperature"] = { entity_id: "sensor.amp_temperature", device_id: null, area_id: "living_room" };
  hass.states["sensor.amp_temperature"] = { state: "33", attributes: { device_class: "temperature", unit_of_measurement: "°C", state_class: "measurement" } };
  return hass;
}
const ampPt = { entity_id: "sensor.amp_temperature", x: 4.5, y: 3.5, placed: true };
const fills = (card, pred) => [...card.shadowRoot.querySelectorAll(".heat rect")]
  .filter((r) => pred(Number(r.getAttribute("x")), Number(r.getAttribute("y")))).map((r) => r.getAttribute("fill"));

test("maps: a room's own sensor colours the room, another sensor in it is a spot", async () => {
  window.localStorage.clear();
  const plan = planOf([pt("d_climate", 1, 1), ampPt]);
  plan.floors[0].open_spaces = [["living_room", "kitchen"]];
  const card = await make({ plan, layers: ["climate"] }, roomSensorHass());
  await settle();
  const far = fills(card, (x, y) => x < 3);
  assert.ok(far.length > 0 && far.every((f) => f === colourAt("temperature", 21.5)), "the room's value away from the amplifier");
  assert.ok(fills(card, (x, y) => x > 4.3 && x < 4.6 && y > 3.3 && y < 3.6).includes(colourAt("temperature", 33)), "hot at the amplifier");
  assert.ok(fills(card, (x) => x > 5 && x < 5.5).length > 0, "the kitchen, open to it, is coloured");
  const [mx, my] = clientAt(card, 1, 1);
  pointer($(card, 'g.marker[data-key="d_climate"]'), "pointermove", mx, my);
  assert.ok(tip(card).textContent.includes(EN("card.floorplan.maps.room_sensor")), tip(card).textContent);
  // Without the area's sensor the amplifier's heat spreads over the room, as before.
  const before = roomSensorHass();
  delete before.areas.living_room.temperature_entity_id;
  const old = await make({ plan, layers: ["climate"] }, before);
  await settle();
  assert.ok(fills(old, (x) => x < 3).some((f) => f !== colourAt("temperature", 21.5)));
  window.localStorage.clear();
});

// Decision record of #219 (agreement 11): the home inputs' selected sensor for a room (option
// `rooms`, as Pocket passes them) is the room's own, ahead of the one its HA area names; the
// home's room name replaces the area's.
test("maps and names: the home inputs' room gives its own sensor and its name", async () => {
  window.localStorage.clear();
  const hass = roomSensorHass();
  delete hass.areas.living_room.temperature_entity_id;
  const rooms = [{ id: "lounge", area: "living_room", name: "Lounge", climate: { temperature: "sensor.alex_temperature" } }];
  const card = await make({ plan: planOf([pt("d_climate", 1, 1), ampPt]), layers: ["climate"], rooms }, hass);
  await settle();
  const far = fills(card, (x, y) => x < 3);
  assert.ok(far.length > 0 && far.every((f) => f === colourAt("temperature", 21.5)), "the selected sensor colours the room");
  assert.ok(shadowText(card).includes("Lounge"), "the home's name for the room");
  window.localStorage.clear();
});

test("maps: a room whose own sensor is unavailable is hatched", async () => {
  window.localStorage.clear();
  const hass = roomSensorHass();
  hass.states["sensor.alex_temperature"] = { state: "unavailable", attributes: { device_class: "temperature" } };
  const card = await make({ plan: planOf([pt("d_climate", 1, 1), ampPt]), layers: ["climate"] }, hass);
  await settle();
  assert.equal(card.shadowRoot.querySelectorAll(".heat .no-sensor").length, 2, "the living room and the kitchen");
  assert.equal(card.shadowRoot.querySelectorAll(".heat rect").length, 0, "no amplifier heat as the room's");
  window.localStorage.clear();
});

test("maps: 24 h takes the room sensor's mean, and fetches it though it is not placed", async () => {
  window.localStorage.clear();
  const rows = (vals) => vals.map((mean) => ({ start: 0, mean, min: mean, max: mean }));
  const hass = roomSensorHass({ answers: { "recorder/statistics_during_period": {
    "sensor.alex_temperature": rows([20, 22]), "sensor.amp_temperature": rows([33]) } } });
  const card = await make({ plan: planOf([ampPt]), layers: ["climate"] }, hass);
  await settle();
  click($(card, '.bar [data-action=day][data-day="1"]'));
  await settle();
  const call = hass.calls.find((c) => c.type === "recorder/statistics_during_period");
  assert.ok(call.statistic_ids.includes("sensor.alex_temperature"), call.statistic_ids.join());
  assert.ok(fills(card, (x) => x < 3).every((f) => f === colourAt("temperature", 21)));
  window.localStorage.clear();
});

test("maps: lamps glow when on and are grey when off, with no 24 h switch", async () => {
  window.localStorage.clear();
  const card = await make({ plan: planOf([pt("d_lamp", 2, 1), pt("d_dimmer", 3, 1)]), layers: ["light"] }, mapsHass());
  await settle();
  click($(card, '.bar [data-map="lamps"]'));
  assert.ok(markerOf(card, "d_lamp").querySelector("circle.glow"));
  assert.ok(!markerOf(card, "d_dimmer").querySelector("circle.glow"));
  assert.match(markerOf(card, "d_dimmer").querySelector(".shape").getAttribute("style"), /disabled-text-color/);
  assert.deepEqual(lines(card, "d_lamp"), [["100 %", false]]);
  assert.deepEqual(lines(card, "d_dimmer"), [["off", false]]);
  assert.ok(!$(card, ".bar [data-action=day]"), "no 24-hour figure for lamps");
  assert.equal(card.shadowRoot.querySelectorAll(".heat").length, 0);
  window.localStorage.clear();
});

test("maps: none in edit mode, with maps: false, or with several layers shown", async () => {
  window.localStorage.clear();
  const pts = [pt("d_climate", 1, 1), pt("d_lamp", 2, 1)];
  const off = await make({ plan: planOf(pts), layers: ["climate"], maps: false }, mapsHass());
  await settle();
  assert.ok(!$(off, ".bar [data-action=map]") && !$(off, ".heat"));
  const several = await make({ plan: planOf(pts) }, mapsHass());
  await settle();
  assert.ok(!$(several, ".bar [data-action=map]"), "climate and light both on: no map");
  click($(several, '.layers [data-layer="light"]'));
  assert.ok($(several, ".bar [data-action=map]"), "climate alone: its maps");
  click($(several, "[data-action=edit]"));
  assert.ok(!$(several, ".heat") && !$(several, ".bar [data-action=map]"));
  window.localStorage.clear();
});

test("layer_choice one: the bars keep their taps; fill sizes the card to the screen", async () => {
  window.localStorage.clear();
  const card = await make({ plan: planOf([pt("d_climate", 1, 1)]), layers: ["climate", "light"], layer_choice: "one", fill: true }, mapsHass());
  await settle();
  assert.ok($(card, ".bar").hasAttribute("data-own-tap"), "zoom, fit and the maps");
  assert.ok($(card, ".layers").hasAttribute("data-own-tap"));
  assert.equal(card.style.height, `${Math.max(280, window.innerHeight - 8)}px`);
  assert.equal(card.getGridOptions().rows, "auto");
  const plain = await make({ plan: planOf() }, mapsHass());
  assert.ok(!$(plain, ".bar").hasAttribute("data-own-tap"));
  assert.equal(plain.style.height, "");
  window.localStorage.clear();
});

test("view mode: a room's name moves off a reading laid over it; edit mode keeps it in the middle", async () => {
  window.localStorage.clear();
  const nameAt = (card, text) => {
    const n = [...card.shadowRoot.querySelectorAll("text.label")].find((x) => x.textContent === text);
    return [Number(n.getAttribute("x")), Number(n.getAttribute("y"))];
  };
  // The kitchen (5..8 x 0..4): its name sits mid-room; a thermometer just above that spot.
  const plan = planOf([pt("d_climate", 6.5, 1.7)]);
  plan.floors[0].points[0].device_id = "d_climate";
  const card = await make({ plan, layers: ["climate"] }, mapsHass());
  await settle();
  const [x, y] = nameAt(card, "Kitchen");
  assert.ok(Math.abs(x - 6.5) > 0.3 || Math.abs(y - 2) > 0.5, `moved off the middle: ${x}, ${y}`);
  click($(card, "[data-action=edit]"));
  const [ex, ey] = nameAt(card, "Kitchen");
  assert.ok(Math.abs(ex - 6.5) < 0.01, `edit mode: in the middle, ${ex}, ${ey}`);
  window.localStorage.clear();
});

test("the plan is laid out again when its size changes, not when it stays", async () => {
  const card = await make({ plan: planOf([pt("d_climate", 1, 1)]) }, mapsHass());
  await settle();
  let draws = 0;
  const draw = card._drawSvg.bind(card);
  card._drawSvg = (...a) => { draws += 1; return draw(...a); };
  card._drawSvg(false);       // drawn at RECT
  draws = 0;
  card._resized();
  assert.equal(draws, 0, "same size: no redraw");
  $(card, "svg").getBoundingClientRect = () => ({ ...RECT, width: 1100, height: 600, right: 1100, bottom: 600 });
  card._resized();
  assert.equal(draws, 1, "a new size: laid out again");
  card._resized();
  assert.equal(draws, 1);
});

test("open spaces: the Open tool joins two rooms' heat; the walls between them are dashed; Close off parts them", async () => {
  window.localStorage.clear();
  const plan = planOf([pt("d_climate", 1, 1)]);
  const card = await make({ plan }, mapsHass());
  await settle();
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="open"]'));
  tap(card, 2, 2, $(card, 'polygon.room[data-area="living_room"]'));
  tap(card, 6, 2, $(card, 'polygon.room[data-area="kitchen"]'));
  assert.deepEqual(card._doc.floors[0].open_spaces, [["living_room", "kitchen"]]);
  assert.equal(card.shadowRoot.querySelectorAll("line.wall-line.none").length, 1, "the shared wall once, as no wall");
  // The plan view of the climate layer: the kitchen has no sensor but shares the living room's.
  click($(card, '[data-action=tool][data-tool="move"]'));
  tap(card, 6, 3, $(card, 'polygon.room[data-area="kitchen"]'));
  assert.ok(shadowText(card).includes("Open to: Living room"), shadowText(card));
  click($(card, "[data-action=close_room]"));
  assert.ok(!("open_spaces" in card._doc.floors[0]), "closed off: no open space left");
  window.localStorage.clear();
});

test("open spaces: a grouped room without a sensor takes the group's heat on the map", async () => {
  window.localStorage.clear();
  const plan = planOf([pt("d_climate", 1, 1)]);
  plan.floors[0].open_spaces = [["living_room", "kitchen"]];
  const card = await make({ plan, layers: ["climate"] }, mapsHass());
  await settle();
  assert.equal(card.shadowRoot.querySelectorAll(".heat .no-sensor").length, 0, "the kitchen is not hatched");
  assert.ok([...card.shadowRoot.querySelectorAll(".heat rect")].some((c) => Number(c.getAttribute("x")) > 5));
  window.localStorage.clear();
});

// ---- openings: doors, windows and doorways (SPEC-028 Amendment 9) ---------------------------

function doorHass(state = "off") {
  const hass = hassOf();
  hass.devices.d_door = { id: "d_door", name: "Door sensor", area_id: "kitchen" };
  hass.entities["binary_sensor.kitchen_door"] = { entity_id: "binary_sensor.kitchen_door", device_id: "d_door" };
  hass.states["binary_sensor.kitchen_door"] = { state, attributes: { device_class: "door", friendly_name: "Kitchen door" } };
  return hass;
}
const withOpenings = (openings, points = []) => {
  const plan = planOf(points);
  plan.floors[0].openings = openings;
  return plan;
};
const DOOR = { rooms: ["kitchen", "living_room"], at: [5, 2], entity: "binary_sensor.kitchen_door" };

test("openings are drawn by kind and state: a door's leaf and swing, a window's panes, a doorway's gap", async () => {
  const plan = withOpenings([
    { rooms: ["living_room", "kitchen"], at: [5, 1] },
    { rooms: ["living_room", "kitchen"], at: [5, 3], state: "closed" },
    { kind: "window", rooms: ["living_room", null], at: [2, 0] },
    { kind: "opening", rooms: ["kitchen", null], at: [6.5, 4] },
  ]);
  const card = await make({ plan }, hassOf());
  const g = [...card.shadowRoot.querySelectorAll("g.opening")];
  assert.deepEqual(g.map((n) => n.getAttribute("class")),
    ["opening door open", "opening door closed", "opening window closed", "opening opening open"]);
  assert.ok(g[0].querySelector("line.leaf") && g[0].querySelector("path.swing"), "an open door swings");
  assert.ok(g[1].querySelector("line.leaf") && !g[1].querySelector("path.swing"), "a closed one lies in its gap");
  assert.equal(g[2].querySelectorAll("line.pane").length, 2);
  assert.ok(g[3].querySelector("line.gap") && !g[3].querySelector("line.leaf"));
});

test("a linked opening follows its sensor live; an unavailable one is drawn unknown", async () => {
  const hass = doorHass("off");
  const card = await make({ plan: withOpenings([DOOR]) }, hass);
  assert.equal($(card, "g.opening").getAttribute("class"), "opening door closed linked");
  card.hass = { ...hass, states: { ...hass.states, "binary_sensor.kitchen_door": { ...hass.states["binary_sensor.kitchen_door"], state: "on" } } };
  assert.equal($(card, "g.opening").getAttribute("class"), "opening door open linked");
  card.hass = { ...hass, states: { ...hass.states, "binary_sensor.kitchen_door": { state: "unavailable", attributes: {} } } };
  assert.equal($(card, "g.opening").getAttribute("class"), "opening door open linked unknown");
});

test("a linked sensor's dot stands on its opening and is not dragged off it", async () => {
  const card = await make({ plan: withOpenings([DOOR], [pt("d_door", 6, 3)]) }, doorHass());
  const marker = $(card, 'g.marker[data-key="d_door"]');
  assert.equal(marker.getAttribute("transform"), "translate(5 2)");
  click($(card, "[data-action=edit]"));
  const [sx, sy] = clientAt(card, 5, 2);
  const [ex, ey] = clientAt(card, 6.5, 1);
  pointer($(card, 'g.marker[data-key="d_door"]'), "pointerdown", sx, sy);
  pointer($(card, "svg"), "pointermove", ex, ey);
  pointer($(card, "svg"), "pointerup", ex, ey);
  assert.deepEqual([card._doc.floors[0].points[0].x, card._doc.floors[0].points[0].y], [6, 3], "the plan's point is untouched");
});

test("the Doors & windows tool: a wall tap adds a door; its panel sets kind, width and sensor; drag slides it; remove", async () => {
  const card = await make({ plan: planOf() }, doorHass());
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="openings"]'));
  tap(card, 5, 2, $(card, 'polygon.room[data-area="living_room"]'));
  const opening = () => card._doc.floors[0].openings?.[0];
  assert.deepEqual(opening(), { kind: "door", rooms: ["living_room", "kitchen"], at: [5, 2] });
  const field = (name) => $(card, `.opening-panel [data-field="${name}"]`);
  const change = (node, value) => {
    node.value = value;
    node.dispatchEvent(new window.Event("change", { bubbles: true, composed: true }));
  };
  assert.equal(field("entity").options[1].value, "binary_sensor.kitchen_door", "the rooms' door sensor offered first");
  change(field("entity"), "binary_sensor.kitchen_door");
  change(field("width"), "0.9");
  assert.deepEqual(opening(), { kind: "door", rooms: ["living_room", "kitchen"], at: [5, 2], entity: "binary_sensor.kitchen_door", width: 0.9 });
  change(field("kind"), "opening");
  assert.equal(opening().entity, undefined, "a doorway has no sensor");
  assert.equal(field("entity"), null);
  // Slid along the shared wall, then onto the kitchen's outer wall.
  const [sx, sy] = clientAt(card, 5, 2);
  const [ex, ey] = clientAt(card, 6.5, 4.02);
  pointer($(card, "g.opening line.hit"), "pointerdown", sx, sy);
  pointer($(card, "svg"), "pointermove", ex, ey);
  pointer($(card, "svg"), "pointerup", ex, ey);
  assert.deepEqual(opening().rooms, ["kitchen", null]);
  click($(card, "[data-action=remove_opening]"));
  assert.ok(!("openings" in card._doc.floors[0]));
});

test("a door's panel swaps its hinge and side and makes it sliding; a selected opening measures its wall", async () => {
  const card = await make({ plan: withOpenings([{ rooms: ["living_room", "kitchen"], at: [5, 2] }]) }, doorHass());
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="openings"]'));
  const opening = () => card._doc.floors[0].openings[0];
  const [sx, sy] = clientAt(card, 5, 2);
  pointer($(card, "g.opening line.hit"), "pointerdown", sx, sy);
  pointer($(card, "svg"), "pointerup", sx, sy);
  assert.ok($(card, "g.opening.selected"));
  assert.equal(card.shadowRoot.querySelectorAll("text.dim.to-wall").length, 2, "the free wall either side");
  click($(card, "[data-action=swap_hinge]"));
  assert.equal(opening().hinge, "right");
  click($(card, "[data-action=swap_side]"));
  assert.equal(opening().opens, "kitchen");
  const style = $(card, '.opening-panel [data-field="sliding"]');
  style.value = "true";
  style.dispatchEvent(new window.Event("change", { bubbles: true, composed: true }));
  assert.equal(opening().sliding, true);
  assert.ok($(card, "g.opening.sliding line.track"));
  click($(card, "[data-action=fill_wall]"));
  assert.ok(opening().width > 0.8, "across the free wall");
  const kind = $(card, '.opening-panel [data-field="kind"]');
  kind.value = "fixed";
  kind.dispatchEvent(new window.Event("change", { bubbles: true, composed: true }));
  assert.deepEqual(Object.keys(opening()).sort(), ["at", "kind", "rooms", "width"]);
  assert.equal($(card, '.opening-panel [data-field="entity"]'), null, "fixed glass has no sensor");
  assert.equal($(card, "[data-action=swap_hinge]"), null);
});

// ---- Wi-Fi maps on the radio layer (SPEC-044) --------------------------------------------------

// Two mesh nodes: one in the kitchen on 2.4 and 5 GHz, one in the living room on 5 GHz only.
function wifiHass(opts) {
  const hass = categoryHass(opts);
  hass.devices.d_mesh2 = { id: "d_mesh2", name: "Mesh satellite", area_id: "living_room", config_entries: ["e_mesh"] };
  hass.entities["switch.mesh2_led"] = { entity_id: "switch.mesh2_led", device_id: "d_mesh2", platform: "tplink_deco" };
  hass.states["switch.mesh2_led"] = { state: "on", attributes: {} };
  hass.states["binary_sensor.door"] = { state: "off", attributes: { device_class: "door" } };
  return hass;
}
const APS = [{ device_id: "d_mesh", bands: ["2.4", "5"] }, { device_id: "d_mesh2", bands: ["5"] }];
function wifiPlan(aps = APS) {
  const plan = planOf([pt("d_mesh", 6.5, 2), pt("d_mesh2", 1, 2)]);
  plan.floors[0].access_points = aps;
  plan.floors[0].openings = [{ kind: "door", rooms: ["living_room", "kitchen"], at: [5, 2], entity: "binary_sensor.door" }];
  return plan;
}
const mapChips = (card) => [...card.shadowRoot.querySelectorAll(".bar [data-action=map]")].map((b) => b.getAttribute("data-map"));
const cellsOf = (card) => [...card.shadowRoot.querySelectorAll(".heat rect[data-dbm]")];

test("wifi maps: the radio layer offers the bands its access points serve, then Serving, without Now / 24 h", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, wifiHass());
  await settle();
  assert.deepEqual(mapChips(card), ["wifi_24", "wifi_5", "serving", "confidence"], "nobody serves 6 GHz");
  assert.equal($(card, '.bar [data-map="wifi_24"]').getAttribute("aria-pressed"), "true", "the first band by default");
  assert.equal($(card, '.bar [data-map="wifi_5"]').textContent, EN("card.floorplan.maps.wifi_5"));
  assert.ok(!$(card, ".bar [data-action=day]"), "no Now / 24 h on a radio map");
  window.localStorage.clear();
});

test("wifi maps: 5 GHz draws cells with their dBm; the legend is -90 to -30 dBm with marks at -67 and -75", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, wifiHass());
  await settle();
  click($(card, '.bar [data-map="wifi_5"]'));
  const cells = cellsOf(card);
  assert.ok(cells.length > 0);
  const dbm = (x, y) => Number(cells.find((c) => Math.abs(Number(c.getAttribute("x")) - x) < 0.1
    && Math.abs(Number(c.getAttribute("y")) - y) < 0.1).getAttribute("data-dbm"));
  assert.ok(dbm(1.05, 1.95) > dbm(3.45, 3.75), "stronger beside an access point");
  assert.ok(cells.every((c) => c.getAttribute("fill").startsWith("rgb(")));
  const legend = $(card, ".bar .legend");
  assert.ok(legend.textContent.includes("-90 dBm") && legend.textContent.includes("-30 dBm"), legend.textContent);
  assert.deepEqual([...legend.querySelectorAll(".mark")].map((m) => m.getAttribute("data-mark")), ["-67", "-75"]);
  assert.ok(!legend.textContent.includes(EN("card.floorplan.maps.no_sensor")), "every room has a prediction");
  window.localStorage.clear();
});

test("wifi maps: Serving colours each cell by its access point on the band chosen beside it and hatches handover", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, wifiHass());
  await settle();
  click($(card, '.bar [data-map="serving"]'));
  const bands = [...card.shadowRoot.querySelectorAll(".bar [data-action=band]")];
  assert.deepEqual(bands.map((b) => b.getAttribute("data-band")), ["2.4", "5"]);
  assert.equal(bands[0].getAttribute("aria-pressed"), "true", "the first offered band by default");
  const aps = () => new Set(cellsOf(card).map((c) => c.getAttribute("data-ap")));
  assert.deepEqual([...aps()], ["d_mesh"], "2.4 GHz: one access point serves everything");
  assert.equal(card.shadowRoot.querySelectorAll(".heat .handover").length, 0);
  click($(card, '.bar [data-band="5"]'));
  assert.deepEqual([...aps()].sort(), ["d_mesh", "d_mesh2"]);
  const fills = new Map(cellsOf(card).map((c) => [c.getAttribute("data-ap"), c.getAttribute("fill")]));
  assert.notEqual(fills.get("d_mesh"), fills.get("d_mesh2"));
  const handover = card.shadowRoot.querySelectorAll(".heat .handover").length;
  assert.ok(handover > 0 && handover < cellsOf(card).length, "a zone between them, not everywhere");
  const legend = $(card, ".bar .legend");
  assert.ok(legend.textContent.includes("Mesh node") && legend.textContent.includes("Mesh satellite"), legend.textContent);
  assert.ok(legend.textContent.includes(EN("card.floorplan.wifi.handover")));
  const again = await make({ plan: wifiPlan(), layers: ["radio"] }, wifiHass());
  await settle();
  assert.equal($(again, '.bar [data-band="5"]').getAttribute("aria-pressed"), "true", "the band is remembered");
  window.localStorage.clear();
});

test("wifi maps: an access point's label lists its bands", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, wifiHass());
  await settle();
  assert.deepEqual(lines(card, "d_mesh"), [["2.4 · 5 GHz", true]]);
  assert.deepEqual(lines(card, "d_mesh2"), [["5 GHz", true]]);
  const pl = await make({ plan: wifiPlan(), layers: ["radio"] }, Object.assign(wifiHass(), { language: "pl", locale: { language: "pl" } }));
  await settle();
  assert.deepEqual(lines(pl, "d_mesh"), [["2,4 · 5 GHz", true]]);
  window.localStorage.clear();
});

test("wifi maps: wifi false offers none; without access points the bar says how to get one", async () => {
  window.localStorage.clear();
  const off = await make({ plan: wifiPlan(), layers: ["radio"], wifi: false }, wifiHass());
  await settle();
  assert.ok(!$(off, ".bar [data-action=map]") && !$(off, ".heat"));
  assert.ok(!$(off, ".bar").textContent.includes(EN("card.floorplan.wifi.hint.no_access_points")));
  const none = await make({ plan: wifiPlan([]), layers: ["radio"] }, wifiHass());
  await settle();
  assert.ok(!$(none, ".bar [data-action=map]") && !$(none, ".heat rect"));
  assert.ok($(none, ".bar").textContent.includes(EN("card.floorplan.wifi.hint.no_access_points")));
  window.localStorage.clear();
});

test("wifi maps: the coverage is computed once per cache key; a door opening computes it again", async () => {
  window.localStorage.clear();
  const hass = wifiHass();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, hass);
  await settle();
  let runs = 0;
  const predict = card._predict.bind(card);
  card._predict = (...args) => (runs++, predict(...args));
  click($(card, '.bar [data-map="wifi_5"]'));
  assert.equal(runs, 1);
  pointer(markerOf(card, "d_mesh"), "pointerover", 10, 10);
  card.hass = { ...hass, states: { ...hass.states, "switch.mesh_led": { state: "off", attributes: {} } } };
  assert.equal(runs, 1, "a redraw, another state: the same cells");
  click($(card, '.bar [data-map="serving"]'));
  assert.equal(runs, 2, "Serving on its first band, 2.4 GHz");
  click($(card, '.bar [data-band="5"]'));
  click($(card, '.bar [data-map="wifi_24"]'));
  click($(card, '.bar [data-map="wifi_5"]'));
  assert.equal(runs, 2, "Serving on 5 GHz and both band maps: from the cache");
  const before = cellsOf(card).map((c) => c.getAttribute("data-dbm")).join();
  card.hass = { ...card._hass, states: { ...card._hass.states, "binary_sensor.door": { state: "on", attributes: { device_class: "door" } } } };
  assert.equal(runs, 3, "an open door is a new prediction");
  assert.notEqual(cellsOf(card).map((c) => c.getAttribute("data-dbm")).join(), before);
  window.localStorage.clear();
});

test("wifi maps: a card narrower than 600 px draws 0.3 m cells", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, wifiHass());
  await settle();
  const width = () => Number(cellsOf(card)[0].getAttribute("width"));
  click($(card, '.bar [data-map="wifi_5"]'));
  assert.ok(Math.abs(width() - 0.16) < 1e-9, String(width()));
  $(card, "svg").getBoundingClientRect = () => ({ ...RECT, width: 500, right: 500 });
  click($(card, '.bar [data-map="wifi_24"]'));
  assert.ok(Math.abs(width() - 0.31) < 1e-9, String(width()));
  window.localStorage.clear();
});

// ---- Wi-Fi edit tools (SPEC-044): walls, opening materials, access points, floors ---------------

const change = (node, value) => {
  node.value = value;
  node.dispatchEvent(new window.Event("change", { bubbles: true, composed: true }));
};
const optionValues = (select) => [...select.querySelectorAll("option")].map((o) => o.value);
const materialIds = (cls) => Object.keys(materials.materials).filter((id) => materials.materials[id].for.includes(cls));

test("the Walls tool: a tap on a wall selects its segment; its material, the defaults and the floor", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="walls"]'));
  assert.ok($(card, ".hint").textContent.includes(EN("card.floorplan.hint.walls")));
  assert.equal($(card, ".wall-panel [data-field=wall]"), null, "no wall yet");
  tap(card, 5.02, 1, $(card, 'polygon.room[data-area="living_room"]'));
  const sel = $(card, "line.wall-selected");
  assert.ok(sel, "the tapped segment is drawn selected");
  assert.deepEqual(["x1", "y1", "x2", "y2"].map((a) => Number(sel.getAttribute(a))).sort(), [0, 4, 5, 5]);
  const field = (name) => $(card, `.wall-panel [data-field="${name}"]`);
  assert.deepEqual(optionValues(field("wall")), materialIds("wall"), "only wall materials");
  assert.equal(field("wall").querySelector("option[selected]").value, "concrete_thin", "thin concrete inside by default");
  for (const id of ["concrete_thin", "concrete_thick", "glass", "double", "low_e", "triple_low_e"]) {
    assert.ok(optionValues(field("wall")).includes(id), `the wall picker offers ${id}`);
  }
  change(field("wall"), "brick");
  assert.deepEqual(card._doc.floors[0].walls, [{ at: [5, 2], material: "brick" }]);
  click($(card, '[data-action=wall_default][data-which="interior"]'));
  assert.deepEqual(card._doc.wifi, { defaults: { interior: "brick" } });
  assert.ok(!("walls" in card._doc.floors[0]), "the wall now has the default");
  change(field("height"), "3.1");
  change(field("slab"), "reinforced_concrete");
  assert.equal(card._doc.floors[0].height, 3.1);
  assert.equal(card._doc.floors[0].slab, "reinforced_concrete");
  assert.deepEqual(optionValues(field("slab")), materialIds("slab"));
  tap(card, 2.5, 2, $(card, 'polygon.room[data-area="living_room"]'));
  assert.equal($(card, "line.wall-selected"), null, "a tap inside a room selects no wall");
});

test("wifi false: no Walls tool, no material or access point fields", async () => {
  const card = await make({ plan: withOpenings([{ kind: "window", rooms: ["living_room", null], at: [0, 2] }]), wifi: false }, hassOf());
  click($(card, "[data-action=edit]"));
  assert.equal($(card, '[data-tool="walls"]'), null);
  click($(card, '[data-action=tool][data-tool="openings"]'));
  const [sx, sy] = clientAt(card, 0, 2);
  pointer($(card, "g.opening line.hit"), "pointerdown", sx, sy);
  pointer($(card, "svg"), "pointerup", sx, sy);
  assert.ok($(card, ".opening-panel"));
  assert.equal($(card, '.opening-panel [data-field="material"]'), null);
});

test("the opening panel's Material: window materials for a window, door materials for a door, none for a doorway", async () => {
  const card = await make({ plan: withOpenings([{ kind: "window", rooms: ["living_room", null], at: [0, 2] }]) }, hassOf());
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="openings"]'));
  const [sx, sy] = clientAt(card, 0, 2);
  pointer($(card, "g.opening line.hit"), "pointerdown", sx, sy);
  pointer($(card, "svg"), "pointerup", sx, sy);
  const field = (name) => $(card, `.opening-panel [data-field="${name}"]`);
  assert.deepEqual(optionValues(field("material")), ["glass", "double", "low_e", "triple_low_e"]);
  assert.equal(field("material").querySelector("option[selected]").value, "double", "the window's default");
  change(field("material"), "low_e");
  assert.equal(card._doc.floors[0].openings[0].material, "low_e");
  change(field("kind"), "door");
  assert.equal(card._doc.floors[0].openings[0].material, "low_e", "a glazed door keeps its glazing");
  assert.deepEqual(optionValues(field("material")), ["wood", "glass", "double", "low_e", "triple_low_e", "metal"]);
  change(field("material"), "metal");
  assert.equal(card._doc.floors[0].openings[0].material, "metal");
  change(field("kind"), "window");
  assert.ok(!("material" in card._doc.floors[0].openings[0]), "metal is no window: dropped");
  change(field("kind"), "door");
  change(field("kind"), "opening");
  assert.equal(field("material"), null, "a doorway has no material");
  assert.ok(!("material" in card._doc.floors[0].openings[0]));
});

test("the Walls tool: an outdoor room's own edge is No wall until a material is chosen; No wall again removes it", async () => {
  const plan = planOf();
  plan.wifi = { outdoor: ["kitchen"] };
  const card = await make({ plan }, hassOf());
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="walls"]'));
  tap(card, 7.98, 2, $(card, 'polygon.room[data-area="kitchen"]'));      // the kitchen's east edge
  const field = () => $(card, '.wall-panel [data-field="wall"]');
  assert.deepEqual(optionValues(field()), ["", ...materialIds("wall")]);
  assert.equal(field().querySelector("option[selected]").value, "");
  assert.equal(field().querySelector('option[value=""]').textContent, EN("card.floorplan.wall.none"));
  assert.equal($(card, "[data-action=wall_default]"), null, "no wall is no default for the others");
  change(field(), "glass");
  assert.deepEqual(card._doc.floors[0].walls, [{ at: [8, 2], material: "glass" }]);
  change(field(), "");
  assert.ok(!("walls" in card._doc.floors[0]));
  tap(card, 5.02, 1, $(card, 'polygon.room[data-area="living_room"]'));    // the wall to the outdoor kitchen
  assert.ok(!optionValues(field()).includes(""), "an indoor room's wall is always some material");
});

test("the Walls tool's floor panel: an Outdoors switch per room marks it; the Wi-Fi map changes", async () => {
  window.localStorage.clear();
  const plan = wifiPlan();
  plan.floors[0].openings = [];
  const card = await make({ plan, layers: ["radio"] }, wifiHass());
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="walls"]'));
  const boxes = () => [...card.shadowRoot.querySelectorAll('.wall-panel input[data-field="outdoor"]')];
  assert.deepEqual(boxes().map((b) => b.getAttribute("data-area")), ["living_room", "kitchen"]);
  assert.ok($(card, ".wall-panel").textContent.includes(EN("card.floorplan.wall.outdoor")));
  assert.ok(boxes().every((b) => !b.checked));
  const box = boxes()[1];
  box.checked = true;
  box.dispatchEvent(new window.Event("change", { bubbles: true, composed: true }));
  assert.deepEqual(card._doc.wifi, { outdoor: ["kitchen"] });
  assert.ok(boxes()[1].checked, "drawn on");
  tap(card, 5.02, 1, $(card, 'polygon.room[data-area="living_room"]'));
  assert.equal($(card, '.wall-panel [data-field="wall"]').querySelector("option[selected]").value, "concrete_thick",
    "the wall to an outdoor room is exterior");
  const dbm = async (doc) => {
    const view = await make({ plan: doc, layers: ["radio"] }, wifiHass());
    await settle();
    click($(view, '.bar [data-map="wifi_24"]'));          // the kitchen's node alone serves 2.4 GHz
    return cellsOf(view).map((c) => c.getAttribute("data-dbm")).join();
  };
  assert.notEqual(await dbm(card._doc), await dbm(plan), "an outdoor kitchen: its wall is exterior, the living room darker");
  const off = boxes()[1];
  off.checked = false;
  off.dispatchEvent(new window.Event("change", { bubbles: true, composed: true }));
  assert.ok(!("wifi" in card._doc));
  window.localStorage.clear();
});

test("the opening panel: a door to an outdoor room shows double glazing and closed as its defaults", async () => {
  const plan = withOpenings([{ rooms: ["living_room", "kitchen"], at: [5, 2] }]);
  plan.wifi = { outdoor: ["kitchen"] };
  const card = await make({ plan }, hassOf());
  assert.ok($(card, "g.opening").classList.contains("closed"), "drawn closed, as predicted");
  const indoor = await make({ plan: withOpenings([{ rooms: ["living_room", "kitchen"], at: [5, 2] }]) }, hassOf());
  assert.ok($(indoor, "g.opening").classList.contains("open"), "between two indoor rooms: open");
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="openings"]'));
  const [sx, sy] = clientAt(card, 5, 2);
  pointer($(card, "g.opening line.hit"), "pointerdown", sx, sy);
  pointer($(card, "svg"), "pointerup", sx, sy);
  const field = (name) => $(card, `.opening-panel [data-field="${name}"]`);
  assert.equal(field("material").querySelector("option[selected]").value, "double");
  assert.equal(field("state").querySelector("option[selected]").value, "closed");
  change(field("material"), "wood");
  assert.equal(card._doc.floors[0].openings[0].material, "wood", "wood is a choice of its own here");
});

const OFFER_KEY = "domosenso.floorplan.ap_offered";
function nodeHass() {
  const hass = wifiHass();
  hass.entities["device_tracker.mesh_node"] = { entity_id: "device_tracker.mesh_node", device_id: "d_mesh", platform: "tplink_deco" };
  hass.states["device_tracker.mesh_node"] = { state: "home", attributes: { device_type: "deco" } };
  return hass;
}

test("a Deco node point is offered 'Use as access point?' once; accepting marks it", async () => {
  window.localStorage.clear();
  const plan = planOf([pt("d_mesh", 6.5, 2), pt("d_climate", 1, 1)]);
  const card = await make({ plan }, nodeHass());
  click($(card, "[data-action=edit]"));
  const offer = $(card, ".ap-offer");
  assert.ok(offer && offer.textContent.includes(EN("card.floorplan.wifi.offer").replace("{name}", "Mesh node")), offer?.textContent);
  click($(card, '.ap-offer [data-answer="yes"]'));
  assert.deepEqual(card._doc.floors[0].access_points, [{ device_id: "d_mesh", bands: ["2.4", "5"] }]);
  assert.equal($(card, ".ap-offer"), null);
  // Unmarked again in a new card: not offered a second time in this browser.
  const again = await make({ plan }, nodeHass());
  click($(again, "[data-action=edit]"));
  assert.equal($(again, ".ap-offer"), null);
  window.localStorage.clear();
  const declined = await make({ plan }, nodeHass());
  click($(declined, "[data-action=edit]"));
  click($(declined, '.ap-offer [data-answer="no"]'));
  assert.ok(!("access_points" in declined._doc.floors[0]));
  assert.deepEqual(JSON.parse(window.localStorage.getItem(OFFER_KEY)), ["d_mesh"]);
  assert.equal($(declined, ".ap-offer"), null);
  window.localStorage.clear();
});

test("a corrupt stored offer list (not a list) is read as none: the card still starts and offers", async () => {
  for (const bad of ["5", "{\"d_mesh\": true}", "null"]) {
    window.localStorage.clear();
    window.localStorage.setItem(OFFER_KEY, bad);
    const card = await make({ plan: planOf([pt("d_mesh", 6.5, 2)]) }, nodeHass());
    click($(card, "[data-action=edit]"));
    assert.ok($(card, ".ap-offer"), `offered after ${bad}`);
  }
  window.localStorage.clear();
});

test("German confidence levels: hoch, mittel, niedrig (not tief)", () => {
  assert.deepEqual(at(LANGS.de, "card.floorplan.wifi.confidence"), { high: "hoch", medium: "mittel", low: "niedrig" });
  assert.ok(!at(LANGS.de, "card.floorplan.wifi.confidence_legend").includes("tief"));
});

test("a point's panel marks it as access point with its bands, transmit power and mount height", async () => {
  window.localStorage.clear();
  window.localStorage.setItem(OFFER_KEY, JSON.stringify(["d_mesh"]));
  const card = await make({ plan: planOf([pt("d_mesh", 6.5, 2)]) }, nodeHass());
  click($(card, "[data-action=edit]"));
  const [x, y] = clientAt(card, 6.5, 2);
  pointer(markerOf(card, "d_mesh"), "pointerdown", x, y);
  pointer(markerOf(card, "d_mesh"), "pointerup", x, y);
  const ap = () => card._doc.floors[0].access_points?.[0];
  const check = (sel, on) => {
    const box = $(card, sel);
    box.checked = on;
    box.dispatchEvent(new window.Event("change", { bubbles: true, composed: true }));
  };
  assert.equal($(card, '.point-panel [data-field="ap_tx"]'), null, "not an access point yet");
  check('.point-panel [data-field="ap"]', true);
  assert.deepEqual(ap(), { device_id: "d_mesh", bands: ["2.4", "5"] });
  check('.point-panel [data-field="ap_band"][data-band="6"]', true);
  assert.deepEqual(ap().bands, ["2.4", "5", "6"]);
  change($(card, '.point-panel [data-field="ap_tx"][data-band="5"]'), "20");
  change($(card, '.point-panel [data-field="ap_mount"]'), "2.2");
  assert.deepEqual(ap(), { device_id: "d_mesh", bands: ["2.4", "5", "6"], tx: { "5": 20 }, mount: 2.2 });
  check('.point-panel [data-field="ap_band"][data-band="5"]', false);
  assert.deepEqual(ap(), { device_id: "d_mesh", bands: ["2.4", "6"], mount: 2.2 }, "tx kept only for its bands");
  change($(card, '.point-panel [data-field="ap_mount"]'), "9");
  assert.equal(ap().mount, 2.2, "out of range: refused");
  assert.ok($(card, ".message").textContent.includes(EN("card.floorplan.refused")));
  check('.point-panel [data-field="ap"]', false);
  assert.ok(!("access_points" in card._doc.floors[0]));
  window.localStorage.clear();
});

test("after an edit the Wi-Fi map shows the change", async () => {
  window.localStorage.clear();
  // One access point in the kitchen: the living room's cells are behind the shared wall.
  const card = await make({ plan: wifiPlan([APS[0]]), layers: ["radio"] }, wifiHass());
  await settle();
  click($(card, '.bar [data-map="wifi_5"]'));
  const before = cellsOf(card).map((c) => c.getAttribute("data-dbm")).join();
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="walls"]'));
  tap(card, 5.02, 1, $(card, 'polygon.room[data-area="living_room"]'));
  change($(card, '.wall-panel [data-field="wall"]'), "metal");
  card._leaveEdit(card._doc);
  card._render();
  assert.ok(cellsOf(card).map((c) => c.getAttribute("data-dbm")).join() !== before, "a metal wall: other cells");
  window.localStorage.clear();
});

// ---- Network traffic on the radio layer (SPEC-047) ----------------------------------------------

const NODE1 = "02:00:00:00:aa:01";   // the kitchen node (d_mesh)
const NODE2 = "02:00:00:00:aa:02";   // the living room node (d_mesh2)
// wifiHass plus the router's trackers: both nodes, a wired client on the kitchen node (100 Mbit/s) and a 5 GHz one
// on the living room node (10 Mbit/s), and the integration's freshness sensor and polling switch.
function trafficHass({ updatedAgoS = 5, polling = "on" } = {}) {
  const hass = wifiHass();
  const ent = (id, device) => { hass.entities[id] = { entity_id: id, device_id: device, platform: "tplink_deco" }; };
  const tracker = (id, device, attributes) => { ent(id, device); hass.states[id] = { state: "home", attributes, last_updated: new Date().toISOString() }; };
  tracker("device_tracker.node1", "d_mesh", { device_type: "deco", mac: NODE1 });
  tracker("device_tracker.node2", "d_mesh2", { device_type: "deco", mac: NODE2 });
  const client = (id, mac, node, link, down) => tracker(`device_tracker.${id}`, null,
    { device_type: "client", friendly_name: id, mac, deco_mac: node, connection_type: link, down_kilobytes_per_s: down, up_kilobytes_per_s: 0 });
  client("nas", "02:00:00:00:bb:01", NODE1, "wired", 12500);
  client("laptop", "02:00:00:00:bb:02", NODE2, "band5", 1250);
  ent("sensor.router_client_last_successful_update", "d_mesh");
  hass.states["sensor.router_client_last_successful_update"] = { state: new Date(Date.now() - updatedAgoS * 1000).toISOString(), attributes: {} };
  ent("switch.router_polling", "d_mesh");
  hass.states["switch.router_polling"] = { state: polling, attributes: {} };
  return hass;
}
const trafficCells = (card) => [...card.shadowRoot.querySelectorAll(".heat rect[data-mbps]")];

test("traffic maps offered only when a traffic rule finds client trackers", async () => {
  window.localStorage.clear();
  const on = await make({ plan: wifiPlan(), layers: ["radio"] }, trafficHass());
  await settle();
  assert.deepEqual(mapChips(on), ["wifi_24", "wifi_5", "serving", "confidence", "traffic_heat", "traffic_links"]);
  assert.equal($(on, '.bar [data-map="traffic_heat"]').textContent, EN("card.floorplan.maps.traffic_heat"));
  const off = await make({ plan: wifiPlan(), layers: ["radio"] }, wifiHass());
  await settle();
  assert.deepEqual(mapChips(off), ["wifi_24", "wifi_5", "serving", "confidence"], "no router trackers: no traffic maps");
  window.localStorage.clear();
});

test("traffic: false offers neither traffic map", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"], traffic: false }, trafficHass());
  await settle();
  assert.deepEqual(mapChips(card), ["wifi_24", "wifi_5", "serving", "confidence"]);
  window.localStorage.clear();
});

test("traffic heat draws cells coloured on the mbps scale", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, trafficHass());
  await settle();
  click($(card, '.bar [data-map="traffic_heat"]'));
  const cells = trafficCells(card);
  assert.ok(cells.length > 0);
  assert.ok(cells.every((c) => c.getAttribute("fill") === colourAt("mbps", Number(c.getAttribute("data-mbps")))));
  const wired = cells.reduce((a, c) => (Number(c.getAttribute("data-mbps")) > Number(a.getAttribute("data-mbps")) ? c : a));
  assert.ok(Number(wired.getAttribute("data-mbps")) > 99 && Number(wired.getAttribute("data-mbps")) <= 100, "the wired client's 100 Mbit/s at its access point");
  assert.ok(Math.abs(Number(wired.getAttribute("x")) + 0.075 - 6.5) < 0.1);
  assert.ok(!$(card, ".heat [filter]"), "no blur: the heat paints");
  assert.ok(!$(card, ".banner"), "live: no banner");
  assert.ok(!$(card, '.bar [data-action="calib"]') && !$(card, '.bar [data-action="ranges"]'), "no Wi-Fi-only switches");
  window.localStorage.clear();
});

test("not live: banner with the time as HH:MM, no heat cells", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, trafficHass({ updatedAgoS: 3600 }));
  await settle();
  click($(card, '.bar [data-map="traffic_heat"]'));
  assert.equal(trafficCells(card).length, 0);
  const banner = $(card, ".banner");
  // The update is an hour old, so between 00:00 and 01:00 it falls on the previous day and the banner names it.
  assert.ok(banner && !banner.textContent.includes("{time}") && /^Router data from (\S+ \d+ \S+, )?\d\d:\d\d, not live$/.test(banner.textContent), banner?.textContent);
  window.localStorage.clear();
});

test("integration unavailable: the maps stay, with the reason", async () => {
  window.localStorage.clear();
  const hass = trafficHass();
  hass.states["device_tracker.node1"] = { ...hass.states["device_tracker.node1"], state: "not_home" };
  hass.states["device_tracker.node2"] = { ...hass.states["device_tracker.node2"], state: "not_home" };
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, hass);
  await settle();
  assert.ok(mapChips(card).includes("traffic_heat"));
  click($(card, '.bar [data-map="traffic_heat"]'));
  assert.equal($(card, ".banner").textContent, EN("card.floorplan.traffic.unavailable"));
  window.localStorage.clear();
});

test("a tracker's rate change redraws the heat, at most once a second", async () => {
  window.localStorage.clear();
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  try {
    const hass = trafficHass();
    const card = await make({ plan: wifiPlan(), layers: ["radio"] }, hass);
    await settle();
    click($(card, '.bar [data-map="traffic_heat"]'));
    const peak = () => Math.round(Math.max(...trafficCells(card).map((c) => Number(c.getAttribute("data-mbps")))) / 10) * 10;
    assert.equal(peak(), 100);
    const next = (down) => ({ ...hass, states: { ...hass.states,
      "device_tracker.nas": { ...hass.states["device_tracker.nas"], attributes: { ...hass.states["device_tracker.nas"].attributes, down_kilobytes_per_s: down } } } });
    card.hass = next(25000);
    assert.equal(peak(), 100, "within a second: the drawn heat is kept");
    now += 1500;
    card.hass = next(50000);
    await settle();
    assert.equal(peak(), 400, "a second later: redrawn");
  } finally { Date.now = real; }
  window.localStorage.clear();
});

test("legend: 0.1 to 1000 Mbit/s with marks 1, 10, 100", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, trafficHass());
  await settle();
  click($(card, '.bar [data-map="traffic_heat"]'));
  const legend = $(card, ".bar .legend");
  assert.ok(legend.textContent.includes("0.1 Mbit/s") && legend.textContent.includes("1000 Mbit/s"), legend.textContent);
  assert.deepEqual([...legend.querySelectorAll(".mark")].map((m) => m.getAttribute("data-mark")), ["1", "10", "100"]);
  window.localStorage.clear();
});

test("not live with no update time: the banner reads a dash", async () => {
  window.localStorage.clear();
  const hass = trafficHass();
  delete hass.entities["sensor.router_client_last_successful_update"];
  delete hass.states["sensor.router_client_last_successful_update"];
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, hass);
  await settle();
  click($(card, '.bar [data-map="traffic_heat"]'));
  assert.equal($(card, ".banner").textContent, "Router data from \u2014, not live");
  window.localStorage.clear();
});

test("an unplaced Wi-Fi client paints its full total over its access point's serving cells of its band", async () => {
  window.localStorage.clear();
  const hass = trafficHass();
  hass.states["device_tracker.nas"] = { ...hass.states["device_tracker.nas"], attributes: { ...hass.states["device_tracker.nas"].attributes, down_kilobytes_per_s: 0 } };
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, hass);
  await settle();
  click($(card, '.bar [data-map="traffic_heat"]'));
  const serving = card._wifi("5", 0.15, false).cells.filter((c) => c.ap === "d_mesh2");
  const painted = trafficCells(card).filter((c) => Number(c.getAttribute("data-mbps")) > 0);
  assert.ok(serving.length > 20);
  assert.ok(painted.every((c) => Number(c.getAttribute("data-mbps")) === 10), "10 Mbit/s on each cell, not divided");
  assert.ok(Math.abs(painted.length - serving.length) <= 2, `${painted.length} cells for ${serving.length} serving cells`);
  window.localStorage.clear();
});

test("a wired client whose device is an unplaced point paints at its access point", async () => {
  window.localStorage.clear();
  const hass = trafficHass();
  for (const id of ["device_tracker.nas", "device_tracker.laptop"]) {
    hass.states[id] = { ...hass.states[id], attributes: { ...hass.states[id].attributes, down_kilobytes_per_s: 0 } };
  }
  // Sam's streamer: a registry device with its MAC, auto-placed (placed: false) in the living room, wired on its node.
  hass.devices.d_streamer = { id: "d_streamer", name: "Streamer", area_id: "living_room", connections: [["mac", "02:00:00:00:bb:03"]] };
  hass.entities["device_tracker.streamer"] = { entity_id: "device_tracker.streamer", device_id: null, platform: "tplink_deco" };
  for (const [id, device, platform] of [["media_player.streamer_cast", "d_cast", "cast"], ["media_player.streamer_up", "d_up", "upnp"]]) {
    hass.entities[id] = { entity_id: id, device_id: device, platform };
    hass.states[id] = { state: "idle", attributes: {} };
  }
  hass.states["device_tracker.streamer"] = { state: "home", last_updated: new Date().toISOString(), attributes: { device_type: "client",
    friendly_name: "streamer", mac: "02:00:00:00:bb:03", deco_mac: NODE2, connection_type: "wired", down_kilobytes_per_s: 100, up_kilobytes_per_s: 8.75 } };
  const plan = wifiPlan();
  plan.floors[0].points.push({ device_id: "d_streamer", x: 2.5, y: 2.4, placed: false });
  const card = await make({ plan, layers: ["radio"] }, hass);
  await settle();
  click($(card, '.bar [data-map="traffic_heat"]'));
  const cells = trafficCells(card);
  assert.ok(cells.length > 0, "the streamer's 0.87 Mbit/s glows");
  const top = cells.reduce((a, c) => (Number(c.getAttribute("data-mbps")) > Number(a.getAttribute("data-mbps")) ? c : a));
  assert.ok(Number(top.getAttribute("data-mbps")) > 0.85, top.getAttribute("data-mbps"));
  const [x, y] = [Number(top.getAttribute("x")) + 0.075, Number(top.getAttribute("y")) + 0.075];
  assert.ok(Math.hypot(x - 1, y - 2) < 0.15, `at the living room node, not the unplaced point: ${x}, ${y}`);
  window.localStorage.clear();
});

test("a throttled heat is rebuilt once the second is up, with the last update", async () => {
  window.localStorage.clear();
  const hass = trafficHass();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, hass);
  await settle();
  click($(card, '.bar [data-map="traffic_heat"]'));
  const peak = () => Math.round(Math.max(...trafficCells(card).map((c) => Number(c.getAttribute("data-mbps")))) / 10) * 10;
  const next = (down) => ({ ...hass, states: { ...hass.states,
    "device_tracker.nas": { ...hass.states["device_tracker.nas"], attributes: { ...hass.states["device_tracker.nas"].attributes, down_kilobytes_per_s: down } } } });
  card.hass = next(25000);
  await new Promise((r) => setTimeout(r, 200));
  card.hass = next(50000);
  assert.equal(peak(), 100, "throttled");
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(peak(), 400, "the second update shows without a further hass");
  window.localStorage.clear();
});

test("clients() is not read again for an update that changes no tracker", async () => {
  window.localStorage.clear();
  const hass = trafficHass();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, hass);
  await settle();
  click($(card, '.bar [data-map="traffic_heat"]'));
  let reads = 0;
  const read = card._readClients.bind(card);
  card._readClients = () => { reads += 1; return read(); };
  card.hass = { ...hass, states: { ...hass.states, "light.lamp": { state: "off", attributes: {} } } };
  card.hass = { ...hass, states: { ...hass.states, "light.lamp": { state: "on", attributes: {} } } };
  assert.equal(reads, 0);
  card.hass = { ...hass, states: { ...hass.states, "device_tracker.nas": { ...hass.states["device_tracker.nas"] } } };
  assert.equal(reads, 1, "a tracker's state object changed");
  window.localStorage.clear();
});

test("a router gone silent shows the banner without any state change, on the router's interval", async () => {
  window.localStorage.clear();
  const { mock } = await import("node:test");
  mock.timers.enable({ apis: ["setInterval", "Date"], now: Date.now() });
  try {
    const hass = trafficHass({ updatedAgoS: 5 });
    const card = await make({ plan: wifiPlan(), layers: ["radio"] }, hass);
    await settle();
    click($(card, '.bar [data-map="traffic_heat"]'));
    assert.ok(!$(card, ".banner"));
    mock.timers.tick(30000);
    assert.ok(!$(card, ".banner"), "35 s old: still live");
    mock.timers.tick(90000);
    assert.ok($(card, ".banner"), "125 s old with no update: not live");
    click($(card, '.bar [data-map="wifi_5"]'));
    assert.equal(card._tickMs, 0, "another map: no timer");
  } finally { mock.timers.reset(); }
  window.localStorage.clear();
});

// ---- Traffic links, the Idle switch and the tap panel (SPEC-047 T2) ------------------------------

// trafficHass plus a radio device ("Phone", on the mesh integration) so its marker shows on the radio layer.
function phoneHass(opts) {
  const hass = trafficHass(opts);
  hass.devices.d_phone = { id: "d_phone", name: "Phone", config_entries: ["e_mesh"] };
  hass.entities["switch.phone_led"] = { entity_id: "switch.phone_led", device_id: "d_phone", platform: "tplink_deco" };
  hass.states["switch.phone_led"] = { state: "on", attributes: {} };
  return hass;
}
const linksCard = async (config = {}, hass = trafficHass(), plan = wifiPlan()) => {
  const card = await make({ plan, layers: ["radio"], ...config }, hass);
  await settle();
  click($(card, '.bar [data-map="traffic_links"]'));
  return card;
};
const lineOf = (card, mac) => $(card, `.traffic-links line[data-mac="${mac}"]`);
const dotOf = (card, mac) => $(card, `g.client[data-mac="${mac}"]`);
const NAS = "02:00:00:00:bb:01";
const LAPTOP = "02:00:00:00:bb:02";
const translateOf = (node) => node.getAttribute("transform").match(/translate\(([-\d.]+) ([-\d.]+)\)/).slice(1).map(Number);
const hoverNode = (card, node, cx, cy) => pointer(node, "pointermove", cx, cy);

test("links: a client label's halo is 3 px at any zoom, a stroke in plan metres", async () => {
  window.localStorage.clear();
  const card = await linksCard();
  const halo = () => Number(dotOf(card, LAPTOP).querySelector("text.client-label").getAttribute("stroke-width"));
  assert.ok(Math.abs(halo() - 3 * card._px()) < 1e-6, String(halo()));
  assert.ok(halo() < 0.1, "metres, not 3 m");
  const before = halo();
  click($(card, "[data-action=zoom_in]"));
  assert.ok(halo() < before, "scales with the zoom");
  window.localStorage.clear();
});

test("links: a client whose device's point is not yet dragged sits on its access point's ring", async () => {
  window.localStorage.clear();
  const hass = trafficHass();
  hass.devices.d_streamer = { id: "d_streamer", name: "Streamer", area_id: "living_room", connections: [["mac", "02:00:00:00:bb:03"]] };
  hass.entities["device_tracker.streamer"] = { entity_id: "device_tracker.streamer", device_id: null, platform: "tplink_deco" };
  hass.states["device_tracker.streamer"] = { state: "home", last_updated: new Date().toISOString(), attributes: { device_type: "client",
    friendly_name: "streamer", mac: "02:00:00:00:bb:03", deco_mac: NODE2, connection_type: "wired", down_kilobytes_per_s: 100, up_kilobytes_per_s: 8.75 } };
  const plan = wifiPlan();
  plan.floors[0].points.push({ device_id: "d_streamer", x: 2.5, y: 3.4, placed: false });
  const card = await linksCard({}, hass, plan);
  const dot = dotOf(card, "02:00:00:00:bb:03");
  assert.ok(dot && dot.classList.contains("unplaced"), "a disc with a dotted rim, not a ring round a marker");
  const [x, y] = translateOf(dot);
  assert.ok(Math.abs(Math.hypot(x - 1, y - 2) - 1.2) < 0.01, `on the living room node's ring: ${x}, ${y}`);
  assert.ok(Math.hypot(x - 2.5, y - 3.4) > 0.5, "not at the undragged spot");
  window.localStorage.clear();
});

test("links: solid for wired, dashed for Wi-Fi, coloured by link", async () => {
  window.localStorage.clear();
  const card = await linksCard();
  const wired = lineOf(card, NAS);
  const wifi = lineOf(card, LAPTOP);
  assert.ok(wired && wifi);
  assert.equal(wired.getAttribute("stroke-dasharray"), null, "wired is solid");
  assert.ok(wifi.getAttribute("stroke-dasharray"), "Wi-Fi is dashed");
  assert.equal(wired.getAttribute("stroke"), LINK_COLOURS.wired);
  assert.equal(wifi.getAttribute("stroke"), LINK_COLOURS["5"]);
  assert.ok(Number(wired.getAttribute("stroke-width")) > Number(wifi.getAttribute("stroke-width")), "100 Mbit/s is thicker than 10");
  assert.equal(Number(wired.getAttribute("stroke-width")), lineWidth(100));
  assert.ok(!$(card, ".heat rect[data-mbps]"), "the links map paints no heat");
  window.localStorage.clear();
});

test("an unplaced client sits on its access point's ring with a dotted rim", async () => {
  window.localStorage.clear();
  const card = await linksCard();
  const dot = dotOf(card, NAS);
  const [x, y] = translateOf(dot);
  assert.ok(Math.abs(Math.hypot(x - 6.5, y - 2) - 1.2) < 0.01, `on the 1.2 m ring around the kitchen node: ${x},${y}`);
  assert.ok(dot.classList.contains("unplaced"));
  assert.ok(dot.querySelector("circle").getAttribute("stroke-dasharray"), "a dotted rim");
  const line = lineOf(card, NAS);
  assert.ok(Math.abs(Number(line.getAttribute("x2")) - 6.5) < 1e-6 && Math.abs(Number(line.getAttribute("y2")) - 2) < 1e-6, "the line ends at the access point");
  assert.ok(Math.abs(Number(line.getAttribute("x1")) - x) < 1e-6, "and starts at the dot");
  window.localStorage.clear();
});

test("a lone placed client is a ring round its marker, no disc; sharing a point they spread on a 0.3 m ring", async () => {
  window.localStorage.clear();
  const plan = wifiPlan();
  plan.floors[0].points.push({ device_id: "d_phone", x: 3, y: 1, placed: true, mac: LAPTOP });
  const one = await linksCard({}, phoneHass(), plan);
  const ring = $(one, `circle.client-ring[data-mac="${LAPTOP}"]`);
  assert.ok(ring, "a ring");
  assert.ok(Math.abs(Number(ring.getAttribute("cx")) - 3) < 1e-6 && Math.abs(Number(ring.getAttribute("cy")) - 1) < 1e-6, "centred on the point");
  const markerR = Number(markerOf(one, "d_phone").querySelector(".shape").getAttribute("r"));
  assert.ok(Number(ring.getAttribute("r")) > markerR, `${ring.getAttribute("r")} > ${markerR}`);
  assert.equal(ring.getAttribute("fill"), "none");
  assert.equal(ring.getAttribute("stroke"), LINK_COLOURS["5"]);
  assert.equal(Number(ring.getAttribute("stroke-width")), lineWidth(10));
  assert.ok(!dotOf(one, LAPTOP), "no disc at the point");
  const line = lineOf(one, LAPTOP);
  assert.ok(Math.abs(Number(line.getAttribute("x2")) - 1) < 1e-6, "still joined to its access point");
  const stale = await linksCard({}, phoneHass({ updatedAgoS: 3600 }), plan);
  assert.ok($(stale, `circle.client-ring[data-mac="${LAPTOP}"]`).classList.contains("stale"));
  assert.ok(/\.client-ring \{[^}]*pointer-events: none/.test(STYLE), "the ring takes no taps");
  window.localStorage.clear();
  // two clients of one device (the registry lists both MACs): they spread on a 0.3 m ring around its point
  const hass = phoneHass();
  hass.entities["device_tracker.tv"] = { entity_id: "device_tracker.tv", device_id: null, platform: "tplink_deco" };
  hass.states["device_tracker.tv"] = { state: "home", last_updated: new Date().toISOString(), attributes: { device_type: "client", friendly_name: "tv",
    mac: "02:00:00:00:bb:03", deco_mac: NODE2, connection_type: "band5", down_kilobytes_per_s: 125, up_kilobytes_per_s: 0 } };
  hass.devices.d_phone.connections = [["mac", LAPTOP], ["mac", "02:00:00:00:bb:03"]];
  const shared = wifiPlan();
  shared.floors[0].points.push({ device_id: "d_phone", x: 3, y: 1, placed: true });
  const many = await linksCard({}, hass, shared);
  const a = translateOf(dotOf(many, LAPTOP));
  const b = translateOf(dotOf(many, "02:00:00:00:bb:03"));
  assert.ok(Math.abs(Math.hypot(a[0] - 3, a[1] - 1) - 0.3) < 0.01 && Math.abs(Math.hypot(b[0] - 3, b[1] - 1) - 0.3) < 0.01, `${a} ${b}`);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.5, "apart");
  assert.ok(!$(many, "circle.client-ring"), "offset dots, no ring");
  // the marker's tip: a heading row per client before its rows
  const [mx, my] = clientAt(many, 3, 1);
  hoverNode(many, markerOf(many, "d_phone"), mx, my);
  const rows = tipRows(many);
  assert.ok(rows.indexOf("laptop") > 0 && rows.indexOf("tv") > rows.indexOf("laptop"), rows.join(" | "));
  assert.ok(rows[rows.indexOf("laptop") + 1].startsWith("Access point"), rows.join(" | "));
  window.localStorage.clear();
});

test("an access point is labelled with its clients' total and count", async () => {
  window.localStorage.clear();
  const card = await linksCard();
  const label = (key) => [...markerOf(card, key).querySelectorAll("text.value")].map((n) => n.textContent).join(" ");
  assert.equal(label("d_mesh"), "100.00 Mbit/s \u00b7 1");
  assert.equal(label("d_mesh2"), "10.00 Mbit/s \u00b7 1");
  window.localStorage.clear();
});

test("Idle on: idle clients small and unlabelled; off: hidden; remembered", async () => {
  window.localStorage.clear();
  const hass = phoneHass();
  hass.entities["device_tracker.printer"] = { entity_id: "device_tracker.printer", device_id: null, platform: "tplink_deco" };
  hass.states["device_tracker.printer"] = { state: "home", last_updated: new Date().toISOString(), attributes: { device_type: "client", friendly_name: "printer",
    mac: "02:00:00:00:bb:09", deco_mac: NODE1, connection_type: "band5", down_kilobytes_per_s: 0, up_kilobytes_per_s: 0 } };
  const card = await linksCard({}, hass);
  const idle = $(card, '.bar [data-action="idle"]');
  assert.equal(idle.textContent, EN("card.floorplan.traffic.idle"));
  assert.equal(idle.getAttribute("aria-pressed"), "true", "on by default");
  const P = "02:00:00:00:bb:09";
  assert.ok(dotOf(card, P), "drawn");
  const radius = (mac) => Number(dotOf(card, mac).querySelector("circle").getAttribute("r"));
  assert.ok(Math.abs(radius(P) / radius(NAS) - dotRadius(0) / dotRadius(100)) < 1e-3, "small");
  assert.ok(!dotOf(card, P).querySelector("text"), "unlabelled");
  assert.ok(dotOf(card, NAS).querySelector("text"), "an active client is labelled");
  click(idle);
  assert.ok(!dotOf(card, P) && !lineOf(card, P), "off: hidden, dot and line");
  assert.ok(dotOf(card, NAS), "the others stay");
  assert.equal($(card, '.bar [data-action="idle"]').getAttribute("aria-pressed"), "false");
  assert.equal(window.localStorage.getItem(IDLE_KEY), "false", "remembered");
  const again = await linksCard({}, hass);
  assert.ok(!dotOf(again, P), "a new card starts with Idle off");
  click($(again, '.bar [data-map="traffic_heat"]'));
  assert.ok(!$(again, '.bar [data-action="idle"]'), "the switch belongs to the links map");
  window.localStorage.clear();
});

test("dots and lines keep their size in screen pixels when zooming", async () => {
  window.localStorage.clear();
  const card = await linksCard();
  assert.ok(/\.client-line \{[^}]*vector-effect: non-scaling-stroke/.test(STYLE), "line widths are screen pixels");
  const r = () => Number(dotOf(card, NAS).querySelector("circle").getAttribute("r"));
  const before = r();
  click($(card, '.bar [data-action="zoom_in"]'));
  assert.ok(r() < before, "fewer metres per pixel: a smaller radius in plan units");
  window.localStorage.clear();
});

test("not live: every client dot and line is grey, the banner stays", async () => {
  window.localStorage.clear();
  const card = await linksCard({}, phoneHass({ updatedAgoS: 3600 }));
  assert.ok($(card, ".banner"));
  for (const mac of [NAS, LAPTOP]) {
    assert.ok(dotOf(card, mac).classList.contains("stale"), "dot");
    assert.ok(lineOf(card, mac).classList.contains("stale"), "line");
  }
  const live = await linksCard();
  assert.ok(!dotOf(live, NAS).classList.contains("stale"));
  window.localStorage.clear();
});

test("heat: a client at 0.05 Mbit/s draws no cell (below the scale's floor)", async () => {
  window.localStorage.clear();
  const hass = phoneHass();
  const attrs = (id, down) => ({ ...hass.states[id], attributes: { ...hass.states[id].attributes, down_kilobytes_per_s: down } });
  hass.states["device_tracker.nas"] = attrs("device_tracker.nas", 0);
  hass.states["device_tracker.laptop"] = attrs("device_tracker.laptop", 6.25);   // 0.05 Mbit/s
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, hass);
  await settle();
  click($(card, '.bar [data-map="traffic_heat"]'));
  assert.equal(trafficCells(card).length, 0);
  window.localStorage.clear();
});

const tipRows = (card) => [...tip(card).querySelectorAll(".tip-name, .tip-value")].map((n) => n.textContent);

test("tap a client: name, router name when different, access point, link, down and up, matched_by, updated", async () => {
  window.localStorage.clear();
  const plan = wifiPlan();
  plan.floors[0].points.push({ device_id: "d_phone", x: 3, y: 1, placed: true, mac: LAPTOP });
  const card = await linksCard({}, phoneHass(), plan);
  // an unplaced client on its ring: its own target
  const [nx, ny] = translateOf(dotOf(card, NAS));
  const [cx, cy] = clientAt(card, nx, ny);
  hoverNode(card, dotOf(card, NAS), cx, cy);
  assert.ok(tipShown(card));
  const rows = tipRows(card);
  assert.equal(rows[0], "nas");
  assert.ok(!rows.some((r) => r.startsWith(EN("card.floorplan.traffic.router_name").split("{")[0])), "no router name: it is the name");
  assert.ok(rows.includes("Access point: Mesh node"), rows.join(" | "));
  assert.ok(rows.includes("Link: Wired"), rows.join(" | "));
  assert.ok(rows.includes("\u2193 100.00 Mbit/s") && rows.includes("\u2191 0.00 Mbit/s"), rows.join(" | "));
  assert.ok(rows.includes("Not matched to a device"), rows.join(" | "));
  assert.ok(rows.some((r) => /^Updated \d+ s ago$/.test(r)), rows.join(" | "));
  // a client matched to a point: the device's name, the router's name beside it
  pointer($(card, "polygon.room"), "pointermove", 700, 390);
  const [lx, ly] = clientAt(card, 3, 1);
  hoverNode(card, markerOf(card, "d_phone"), lx, ly);
  const rows2 = tipRows(card);
  assert.equal(rows2[0], "Phone");
  assert.ok(rows2.includes("Router name: laptop"), rows2.join(" | "));
  assert.ok(rows2.includes("Link: 5 GHz") && rows2.includes("Matched by the point's MAC"), rows2.join(" | "));
  window.localStorage.clear();
});

test("a finger's tap on a client dot opens the same panel; a tap elsewhere closes it", async () => {
  window.localStorage.clear();
  const card = await linksCard();
  const touch = (node, type, x, y) => node.dispatchEvent(new window.PointerEvent(type, {
    bubbles: true, composed: true, cancelable: true, clientX: x, clientY: y, pointerId: 7, button: 0, isPrimary: true, pointerType: "touch" }));
  const [nx, ny] = translateOf(dotOf(card, NAS));
  const [cx, cy] = clientAt(card, nx, ny);
  touch(dotOf(card, NAS), "pointerdown", cx, cy);
  touch(dotOf(card, NAS), "pointerup", cx, cy);
  assert.ok(tipShown(card), "the tap opens it");
  assert.equal(tipRows(card)[0], "nas");
  window.localStorage.clear();
});

test("a placed client whose device's layer is hidden is a tappable disc at its point; with the marker shown, a ring", async () => {
  window.localStorage.clear();
  const plan = wifiPlan();
  plan.floors[0].points.push({ device_id: "d_climate", x: 3, y: 1, placed: true, mac: LAPTOP });
  const card = await linksCard({}, trafficHass(), plan);      // the climate layer is not shown: no marker there
  assert.ok(!markerOf(card, "d_climate"));
  assert.ok(!$(card, "circle.client-ring"), "no ring without a marker");
  const dot = dotOf(card, LAPTOP);
  const [x, y] = translateOf(dot);
  assert.ok(Math.abs(x - 3) < 1e-6 && Math.abs(y - 1) < 1e-6, "a disc at the point");
  const [cx, cy] = clientAt(card, 3, 1);
  hoverNode(card, dot, cx, cy);
  assert.ok(tipShown(card));
  assert.equal(tipRows(card)[0], "Climate sensor");
  const shown = await linksCard({}, phoneHass(), (() => { const p = wifiPlan(); p.floors[0].points.push({ device_id: "d_phone", x: 3, y: 1, placed: true, mac: LAPTOP }); return p; })());
  assert.ok(markerOf(shown, "d_phone") && $(shown, "circle.client-ring") && !dotOf(shown, LAPTOP), "marker shown: a ring");
  window.localStorage.clear();
});

test("an open tip is refreshed: new rates and age, and closed when the client goes", async () => {
  window.localStorage.clear();
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  try {
    const hass = trafficHass();
    const card = await linksCard({}, hass);
    const touch = (node, type, x, y) => node.dispatchEvent(new window.PointerEvent(type, {
      bubbles: true, composed: true, cancelable: true, clientX: x, clientY: y, pointerId: 7, button: 0, isPrimary: true, pointerType: "touch" }));
    const [nx, ny] = translateOf(dotOf(card, NAS));
    const [cx, cy] = clientAt(card, nx, ny);
    touch(dotOf(card, NAS), "pointerdown", cx, cy);
    touch(dotOf(card, NAS), "pointerup", cx, cy);
    assert.ok(tipShown(card) && card._pinned);
    assert.ok(tipRows(card).includes("\u2193 100.00 Mbit/s"));
    const nas = hass.states["device_tracker.nas"];
    now += 20000;
    card.hass = { ...hass, states: { ...hass.states, "device_tracker.nas": { ...nas, last_reported: new Date(now).toISOString(),
      attributes: { ...nas.attributes, down_kilobytes_per_s: 25000 } } } };
    await settle();
    assert.ok(tipShown(card), "still open");
    const rows = tipRows(card);
    assert.ok(rows.includes("\u2193 200.00 Mbit/s"), rows.join(" | "));
    assert.ok(rows.some((r) => /^Updated [0-5] s ago$/.test(r)), rows.join(" | "));
    const gone = { ...hass.states };
    delete gone["device_tracker.nas"];
    const entities = { ...hass.entities };
    delete entities["device_tracker.nas"];
    card.hass = { ...hass, entities, states: gone };
    await settle();
    assert.ok(!tipShown(card), "the client is gone: the tip closes");
    assert.equal(card._pinned, null);
  } finally { Date.now = real; }
  window.localStorage.clear();
});

test("tap an access point: clients vs node rates, and clients on access points not on the plan", async () => {
  window.localStorage.clear();
  const hass = trafficHass();
  const sensor = (id, state) => {
    hass.entities[id] = { entity_id: id, device_id: "d_mesh", platform: "tplink_deco" };
    hass.states[id] = { state, attributes: {} };
  };
  sensor("sensor.kitchen_node_down", "13750");   // 110 Mbit/s
  sensor("sensor.kitchen_node_up", "0");
  hass.entities["device_tracker.guest"] = { entity_id: "device_tracker.guest", device_id: null, platform: "tplink_deco" };
  hass.states["device_tracker.guest"] = { state: "home", last_updated: new Date().toISOString(), attributes: { device_type: "client", friendly_name: "guest phone",
    mac: "02:00:00:00:bb:07", deco_mac: "02:00:00:00:ee:ee", connection_type: "band5", down_kilobytes_per_s: 250, up_kilobytes_per_s: 0 } };
  const card = await linksCard({}, hass);
  const [mx, my] = clientAt(card, 6.5, 2);
  hoverNode(card, markerOf(card, "d_mesh"), mx, my);
  const rows = tipRows(card);
  assert.ok(rows.includes("Clients 100.00 \u00b7 node 110.00 Mbit/s"), rows.join(" | "));
  assert.ok(rows.includes(EN("card.floorplan.traffic.off_plan")), rows.join(" | "));
  assert.ok(rows.includes("guest phone: 2.00 Mbit/s"), rows.join(" | "));
  assert.ok(!dotOf(card, "02:00:00:00:bb:07"), "no access point on the plan: no dot");
  window.localStorage.clear();
});

for (const lang of ["de", "pl"]) {
  test(`traffic tap panel strings exist in ${lang}, translated`, () => {
    const same = ["down", "up", "ap_label", "clients_total"];     // symbols and loanwords read alike
    const words = ["idle", "router_name", "access_point", "link", "matched.link", "matched.registry", "matched.none", "updated_ago",
      "clients_vs_node", "off_plan", "links.wired"];
    for (const k of [...same, ...words]) {
      const own = at(LANGS[lang], `card.floorplan.traffic.${k}`);
      assert.ok(own && typeof own === "string", `${k} missing`);
      assert.deepEqual([...own.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), [...at(LANGS.en, `card.floorplan.traffic.${k}`).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), `${k}: same placeholders`);
    }
    for (const k of words) assert.notEqual(at(LANGS[lang], `card.floorplan.traffic.${k}`), at(LANGS.en, `card.floorplan.traffic.${k}`), `${k} is translated`);
  });
}

// ---- Wi-Fi calibration from the devices' signal sensors (SPEC-044 S2) ---------------------------

const DBM = { device_class: "signal_strength", unit_of_measurement: "dBm", state_class: "measurement" };
const BSSID_24 = "02:00:00:00:00:01";
const BSSID_5 = "02:00:00:00:00:02";
// wifiHass, the kitchen node's BSSIDs, and an ESPHome sensor reporting its Wi-Fi signal and the BSSID it is on.
function sourceHass({ dbm = "-52", bssid = BSSID_24, ...opts } = {}) {
  const hass = wifiHass(opts);
  hass.devices.d_atom = { id: "d_atom", name: "Alex's sensor", area_id: "kitchen" };
  hass.devices.d_sam = { id: "d_sam", name: "Sam's sensor", area_id: "living_room" };
  const add = (id, device_id, platform, state, attributes = {}) => {
    hass.entities[id] = { entity_id: id, device_id, platform };
    hass.states[id] = { state, attributes };
  };
  add("sensor.mesh_bssid_2_4_ghz", "d_mesh", "tplink_deco", BSSID_24);
  add("sensor.mesh_bssid_5_ghz", "d_mesh", "tplink_deco", BSSID_5);
  add("sensor.atom_wi_fi_signal", "d_atom", "esphome", dbm, DBM);
  if (bssid) add("sensor.atom_connected_ap_bssid", "d_atom", "esphome", bssid);
  return hass;
}
const ATOM = pt("d_atom", 7, 3.5);
const sourcePlan = (extra = []) => {
  const plan = wifiPlan();
  plan.floors[0].points.push(ATOM, ...extra);
  return plan;
};
const calibChips = (card) => [...card.shadowRoot.querySelectorAll(".bar [data-action=calib]")];
const pressed = (card, sel) => $(card, sel)?.getAttribute("aria-pressed");
const dbmNear = (card, x, y) => Number(cellsOf(card).find((c) => Math.abs(Number(c.getAttribute("x")) - x) < 0.1
  && Math.abs(Number(c.getAttribute("y")) - y) < 0.1).getAttribute("data-dbm"));

test("calibration: Predicted / Calibrated replaces nothing without observations; with one, Calibrated is the default and remembered", async () => {
  window.localStorage.clear();
  const plain = await make({ plan: wifiPlan(), layers: ["radio"] }, wifiHass());
  await settle();
  assert.deepEqual(calibChips(plain), [], "nothing to calibrate with: no switch");
  const card = await make({ plan: sourcePlan(), layers: ["radio"] }, sourceHass({ dbm: "-75" }));
  await settle();
  assert.deepEqual(calibChips(card).map((b) => b.getAttribute("data-calib")), ["predicted", "calibrated"]);
  assert.equal(calibChips(card)[0].textContent, EN("card.floorplan.wifi.predicted"));
  assert.equal(pressed(card, '.bar [data-calib="calibrated"]'), "true", "Calibrated by default");
  assert.ok(!$(card, ".bar [data-action=day]"), "no Now / 24 h");
  click($(card, '.bar [data-map="wifi_24"]'));     // drawn again at the card's width: 0.15 m cells
  const calibrated = dbmNear(card, 6.9, 3.45);
  click($(card, '.bar [data-calib="predicted"]'));
  assert.equal(pressed(card, '.bar [data-calib="predicted"]'), "true");
  const predicted = dbmNear(card, 6.9, 3.45);
  assert.ok(Math.abs(calibrated + 75) < Math.abs(predicted + 75), `calibrated ${calibrated} nearer -75 dBm than predicted ${predicted}`);
  click($(card, '.bar [data-map="serving"]'));
  assert.equal(calibChips(card).length, 2, "Serving has the switch too");
  click($(card, '.bar [data-map="confidence"]'));
  assert.deepEqual(calibChips(card), [], "Confidence has none");
  const again = await make({ plan: sourcePlan(), layers: ["radio"] }, sourceHass());
  await settle();
  click($(again, '.bar [data-map="wifi_24"]'));
  assert.equal(pressed(again, '.bar [data-calib="predicted"]'), "true", "the choice is remembered");
  window.localStorage.clear();
});

test("calibration: Confidence draws high, medium and low in three fills on the band chosen beside it, with a legend", async () => {
  window.localStorage.clear();
  // On the kitchen node's 5 GHz, some 30 dB below its prediction: high beside the reading, medium where that node
  // serves, low where the living room's node serves.
  const card = await make({ plan: sourcePlan(), layers: ["radio"] }, sourceHass({ dbm: "-60", bssid: BSSID_5 }));
  await settle();
  click($(card, '.bar [data-map="confidence"]'));
  click($(card, '.bar [data-band="5"]'));
  const cells = cellsOf(card);
  const levels = new Map(cells.map((c) => [c.getAttribute("data-conf"), c.getAttribute("fill")]));
  assert.deepEqual([...levels.keys()].sort(), ["high", "low", "medium"]);
  assert.equal(new Set(levels.values()).size, 3, "three distinct fills");
  const near = cells.find((c) => Math.abs(Number(c.getAttribute("x")) - 6.9) < 0.1 && Math.abs(Number(c.getAttribute("y")) - 3.45) < 0.1);
  assert.equal(near.getAttribute("data-conf"), "high");
  const legend = $(card, ".bar .legend");
  for (const level of ["high", "medium", "low"]) {
    assert.ok(legend.textContent.includes(EN(`card.floorplan.wifi.confidence.${level}`)), legend.textContent);
  }
  assert.equal(legend.querySelectorAll(".swatch").length, 3);
  window.localStorage.clear();
});

test("calibration: the fit runs once per plan and readings, not per band nor on an unrelated update; a changed reading fits again", async () => {
  window.localStorage.clear();
  const hass = sourceHass();
  const card = await make({ plan: sourcePlan(), layers: ["radio"] }, hass);
  await settle();
  let fits = 0;
  const run = card._runFit.bind(card);
  card._runFit = (...args) => (fits++, run(...args));
  card._wifiMemo.clear();
  card._fitMemo = null;
  click($(card, '.bar [data-map="wifi_5"]'));
  assert.equal(fits, 1);
  click($(card, '.bar [data-map="wifi_24"]'));
  click($(card, '.bar [data-map="serving"]'));
  click($(card, '.bar [data-map="confidence"]'));
  assert.equal(fits, 1, "one fit for every band and map");
  const setState = (id, state) => {
    card.hass = { ...card._hass, states: { ...card._hass.states, [id]: { ...card._hass.states[id], state } } };
  };
  setState("switch.mesh_led", "off");
  assert.equal(fits, 1, "another entity's state: no new fit");
  setState("sensor.atom_wi_fi_signal", "-52.1");
  assert.equal(fits, 1, "within 0.5 dB: the same fit");
  setState("sensor.atom_wi_fi_signal", "-58");
  assert.equal(fits, 2, "a changed reading: a new fit");
  window.localStorage.clear();
});

test("calibration: the observations are built again for a signal, BSSID or tracker state, not for another entity's", async () => {
  window.localStorage.clear();
  const hass = sourceHass();
  hass.entities["device_tracker.atom"] = { entity_id: "device_tracker.atom", device_id: null, platform: "tplink_deco" };
  hass.states["device_tracker.atom"] = { state: "home", attributes: { mac: "02:00:00:00:00:aa", connection_type: "band5" } };
  const card = await make({ plan: sourcePlan(), layers: ["radio"] }, hass);
  await settle();
  let builds = 0;
  const build = card._buildObservations.bind(card);
  card._buildObservations = (...args) => (builds++, build(...args));
  const setState = (id, state) => {
    card.hass = { ...card._hass, states: { ...card._hass.states, [id]: { ...card._hass.states[id], state } } };
    card._observations();
  };
  card._observations();
  setState("switch.mesh_led", "off");
  assert.equal(builds, 0, "another entity's state: the same observations");
  setState("sensor.atom_wi_fi_signal", "-60");
  assert.equal(builds, 1, "a signal sensor");
  setState("sensor.atom_connected_ap_bssid", BSSID_5);
  assert.equal(builds, 2, "the device's BSSID");
  setState("sensor.mesh_bssid_5_ghz", "02:00:00:00:00:03");
  assert.equal(builds, 3, "an access point's BSSID");
  setState("device_tracker.atom", "not_home");
  assert.equal(builds, 4, "a router tracker");
  window.localStorage.clear();
});

test("calibration: a signal source's label shows its dBm, band and access point; its 24 h mean once the statistics arrive", async () => {
  window.localStorage.clear();
  const card = await make({ plan: sourcePlan(), layers: ["radio"] }, sourceHass());
  await settle();
  assert.deepEqual(lines(card, "d_atom"), [["−52 dBm · 2.4 · Mesh node", true]]);
  assert.deepEqual(lines(card, "d_mesh"), [["2.4 · 5 GHz", true]], "an access point still lists its bands");
  const unknown = await make({ plan: sourcePlan(), layers: ["radio"] }, sourceHass({ bssid: null }));
  await settle();
  assert.deepEqual(lines(unknown, "d_atom"), [["−52 dBm · 2.4 · —", true]], "access point unknown");
  const pl = await make({ plan: sourcePlan(), layers: ["radio"] }, sourceHass({ language: "pl" }));
  await settle();
  assert.deepEqual(lines(pl, "d_atom"), [["−52 dBm · 2,4 · Mesh node", true]]);
  const hass = sourceHass({ answers: { "recorder/statistics_during_period": { "sensor.atom_wi_fi_signal": [{ mean: -60 }, { mean: -62 }] } } });
  const day = await make({ plan: sourcePlan(), layers: ["radio"] }, hass);
  await settle();
  const stats = hass.calls.find((c) => c.type === "recorder/statistics_during_period");
  assert.ok(stats && stats.statistic_ids.includes("sensor.atom_wi_fi_signal") && stats.period === "hour", JSON.stringify(stats));
  assert.ok(Date.now() - Date.parse(stats.start_time) - 24 * 3600 * 1000 < 60 * 1000, "the last 24 hours");
  assert.deepEqual(lines(day, "d_atom"), [["−61 dBm · 2.4 · Mesh node", true]], "the mean of the hourly means");
  window.localStorage.clear();
});

const registryCalls = (hass) => hass.calls.filter((c) => c.type === "config/entity_registry/list");
const DISABLED = [
  { entity_id: "sensor.sam_wi_fi_signal", device_id: "d_sam", platform: "esphome", disabled_by: "integration" },
  { entity_id: "sensor.sam_uptime", device_id: "d_sam", platform: "esphome", disabled_by: "integration" },
];

test("disabled sources: in edit mode an admin's card lists the plan's switched-off Wi-Fi signal sensors, read once per edit session", async () => {
  window.localStorage.clear();
  const hass = sourceHass({ answers: { "config/entity_registry/list": DISABLED } });
  const card = await make({ plan: sourcePlan([pt("d_sam", 2, 2)]), layers: ["radio"] }, hass);
  await settle();
  assert.equal(registryCalls(hass).length, 0, "view mode never asks");
  click($(card, "[data-action=edit]"));
  await settle();
  const list = $(card, ".area-panel .wifi-disabled");
  assert.ok(list, $(card, ".area-panel").innerHTML);
  assert.ok(list.textContent.includes(EN("card.floorplan.wifi.disabled")), list.textContent);
  assert.ok(list.textContent.includes("Sam's sensor") && list.textContent.includes("sensor.sam_wi_fi_signal"), list.textContent);
  assert.ok(!list.textContent.includes("sensor.sam_uptime"));
  click($(card, '[data-action=tool][data-tool="walls"]'));
  card.hass = { ...card._hass, states: { ...card._hass.states } };
  await settle();
  assert.equal(registryCalls(hass).length, 1, "once per edit session");
  click($(card, "[data-action=cancel]"));
  click($(card, "[data-action=edit]"));
  await settle();
  assert.equal(registryCalls(hass).length, 2, "a new edit session reads it again");
  window.localStorage.clear();
});

test("disabled sources: view mode and a non-admin (the kiosk user) never read the entity registry", async () => {
  window.localStorage.clear();
  for (const admin of [true, false]) {
    const hass = sourceHass({ admin, answers: { "config/entity_registry/list": DISABLED } });
    const card = await make({ plan: sourcePlan([pt("d_sam", 2, 2)]), layers: ["radio"] }, hass);
    await settle();
    for (const map of ["wifi_24", "serving", "confidence"]) click($(card, `.bar [data-map="${map}"]`));
    card.hass = { ...card._hass, states: { ...card._hass.states } };
    await settle();
    assert.equal(registryCalls(hass).length, 0, `admin ${admin}`);
    assert.equal($(card, ".wifi-disabled"), null);
  }
  window.localStorage.clear();
});

// ---- survey panel, next spots and manual readings (SPEC-044 S3) --------------------------------

// The survey page's server: `routes` answers a path with a value (as JSON), or {status, text} for an error.
function surveyFetch(routes) {
  const calls = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    const call = { url: String(url), method: options.method ?? "GET", body: options.body ? JSON.parse(options.body) : null };
    calls.push(call);
    const answer = await routes[call.url]?.(call);
    const failed = answer && typeof answer.status === "number";
    return { ok: !failed, status: failed ? answer.status : 200, json: async () => answer, text: async () => (failed ? answer.text : "") };
  };
  return { calls, restore: () => { globalThis.fetch = saved; } };
}
const LINK = { band: "5", channel: 36, dbm: -58.2, noise: -92, bssid: null };
const SAMPLE = { floor_id: "ground", x: 2, y: 1, t: "2026-11-11T19:30:00Z", band: "5", channel: 36, dbm: -58.2, noise: -92, source: "survey" };
const MANUAL = { floor_id: "ground", x: 3, y: 3, t: "2026-11-11T19:31:00Z", band: "2.4", dbm: -63, source: "manual" };
const sampleDots = (card) => [...card.shadowRoot.querySelectorAll("g.sample")];

test("survey: the panel shows the laptop's live link from /survey/link every 2 s; without one it says so", async () => {
  window.localStorage.clear();
  let link = LINK;
  const f = surveyFetch({ "survey/link": () => ({ link }) });
  const every = [];
  const setI = globalThis.setInterval;
  globalThis.setInterval = (fn, ms) => (every.push(ms), setI(fn, ms));
  try {
    const card = await make({ plan: wifiPlan(), survey: true }, wifiHass());
    await settle();
    await settle();
    assert.deepEqual(every, [2000], "one poll, every 2 s");
    assert.ok(f.calls.some((c) => c.url === "survey/link" && c.method === "GET"));
    const text = $(card, ".survey .survey-link").textContent;
    assert.equal(text, "5 GHz · channel 36 · −58 dBm · noise −92 dBm");
    assert.ok($(card, ".survey .survey-help").textContent.includes("10 s"));
    // A poll still waiting for its answer is not doubled.
    let release;
    f.calls.length = 0;
    const slow = surveyFetch({ "survey/link": () => new Promise((r) => { release = r; }) });
    const first = card._pollLink();
    await card._pollLink();
    assert.equal(slow.calls.length, 1, "one request in flight at a time");
    release({ link: null });
    await first;
    slow.restore();
    link = null;
    await card._pollLink();
    assert.equal($(card, ".survey-link").textContent, EN("card.floorplan.survey.no_link"));
    card.remove();
    const before = f.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(f.calls.length, before, "a removed card stops polling");
    const plain = await make({ plan: wifiPlan(), layers: ["radio"] }, wifiHass());
    await settle();
    assert.equal($(plain, ".survey").innerHTML, "", "no Survey panel without survey: true");
    assert.equal(f.calls.filter((c) => c.url === "survey/link").length, before, "and no polling");
    plain.remove();
  } finally {
    globalThis.setInterval = setI;
    f.restore();
    window.localStorage.clear();
  }
});

test("survey: a tap marks the spot, I'm here posts it and waits 10 s, then the sample is drawn or the skip shown", async () => {
  window.localStorage.clear();
  let answer;
  const f = surveyFetch({ "survey/link": () => ({ link: LINK }), "survey/sample": () => new Promise((r) => { answer = r; }) });
  try {
    const card = await make({ plan: wifiPlan(), survey: true }, wifiHass());
    await settle();
    const here = () => $(card, "[data-action=survey_here]");
    assert.ok(here().disabled, "no spot yet");
    assert.equal(sampleDots(card).length, 0);
    let tapped = 0;
    card.addEventListener("room-tap", () => tapped++);
    tap(card, 2, 1);
    assert.equal(tapped, 0, "a survey tap is a spot, not a room");
    assert.ok($(card, "circle.survey-spot"));
    assert.ok(!here().disabled);
    click(here());
    await settle();
    const post = f.calls.find((c) => c.url === "survey/sample");
    assert.equal(post.method, "POST");
    assert.equal(post.body.floor_id, "ground");
    assert.ok(Math.abs(post.body.x - 2) < 0.01 && Math.abs(post.body.y - 1) < 0.01, JSON.stringify(post.body));
    assert.ok($(card, ".survey .survey-progress"), "the 10 s wait shows");
    assert.ok(here().disabled, "one sample at a time");
    answer({ sample: SAMPLE });
    await settle();
    await settle();
    assert.equal($(card, ".survey-progress"), null);
    assert.deepEqual(card._doc.wifi.samples, [SAMPLE]);
    assert.deepEqual(card._loaded.wifi.samples, [SAMPLE], "the file has it: a later save is not refused");
    assert.ok($(card, ".survey-note").textContent.includes("−58 dBm"), $(card, ".survey-note").textContent);
    assert.ok($(card, '.bar [data-map="wifi_24"][aria-pressed="true"]'), "the survey page opens on a band map");
    assert.equal(sampleDots(card).length, 0, "a band map shows no sample dots, on the survey page too");
    click($(card, '.bar [data-map="confidence"]'));
    assert.equal(sampleDots(card).length, 1, "the new sample on the Confidence map");
    assert.equal(sampleDots(card)[0].querySelector("text").textContent, "−58");
    assert.equal($(card, "circle.survey-spot"), null, "the next stop is tapped again");
    tap(card, 3, 3);
    click(here());
    await settle();
    answer({ sample: null, skipped: "too few readings" });
    await settle();
    await settle();
    assert.ok($(card, ".survey-note").textContent.includes("too few readings"));
    assert.equal(card._doc.wifi.samples.length, 1);
    f.calls.length = 0;
    click(here());
    await settle();
    answer({ status: 400, text: "plan has 2000 samples" });
    await settle();
    await settle();
    assert.ok($(card, ".survey-note").textContent.includes("plan has 2000 samples"));
    card.remove();
  } finally {
    f.restore();
    window.localStorage.clear();
  }
});

test("survey: the next spots are drawn and listed: rooms without a reading before far cells", async () => {
  window.localStorage.clear();
  const f = surveyFetch({ "survey/link": () => ({ link: LINK }) });
  try {
    const card = await make({ plan: wifiPlan(), survey: true }, wifiHass());
    await settle();
    assert.equal(card.shadowRoot.querySelectorAll("circle.next-spot").length, 3);
    const items = [...card.shadowRoot.querySelectorAll(".survey-next li")];
    assert.equal(items.length, 3);
    // No reading yet, one access point on 2.4 GHz (no handover): both rooms, then a far cell.
    assert.deepEqual(items.map((li) => li.textContent), ["room", "room", "far"].map((w) => EN(`card.floorplan.survey.why.${w}`)));
    assert.deepEqual([...card.shadowRoot.querySelectorAll("circle.next-spot")].map((c) => c.getAttribute("data-why")), ["room", "room", "far"]);
    card.remove();
  } finally {
    f.restore();
    window.localStorage.clear();
  }
});

test("samples: dots with their dBm on the Confidence map and in edit mode only; every floor's samples calibrate", async () => {
  window.localStorage.clear();
  const plan = wifiPlan();
  plan.floors.push({ floor_id: "upstairs", rooms: [], points: [] });
  plan.wifi = { samples: [MANUAL, { ...SAMPLE, floor_id: "upstairs" }] };
  const card = await make({ plan, layers: ["radio"] }, wifiHass());
  await settle();
  assert.equal(sampleDots(card).length, 0, "not on a band map");
  assert.deepEqual(calibChips(card).map((b) => b.getAttribute("data-calib")), ["predicted", "calibrated"], "samples calibrate");
  assert.deepEqual(card._observations().list.map((o) => [o.floorId, o.source]), [["ground", "manual"], ["upstairs", "survey"]]);
  click($(card, '.bar [data-map="confidence"]'));
  assert.equal(sampleDots(card).length, 1, "this floor's");
  assert.equal(sampleDots(card)[0].querySelector("text").textContent, "−63");
  click($(card, "[data-action=edit]"));
  assert.equal(sampleDots(card).length, 1, "edit mode");
  window.localStorage.clear();
});

test("add reading: a tap places a manual reading; dBm, band and access point go into the plan and are saved", async () => {
  window.localStorage.clear();
  const hass = wifiHass({ dashboard: dashboardOf(wifiPlan()) });
  const card = await make({ layers: ["radio"] }, hass);
  await settle();
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="reading"]'));
  assert.equal($(card, '[data-tool="reading"]').textContent, EN("card.floorplan.tool.reading"));
  assert.equal($(card, ".hint").textContent, EN("card.floorplan.hint.reading"));
  assert.equal($(card, ".reading-panel"), null, "nothing tapped yet");
  tap(card, 2, 1);
  assert.ok($(card, "circle.reading-spot"));
  const field = (name) => $(card, `.reading-panel [data-field="${name}"]`);
  assert.deepEqual([...field("band").options].map((o) => o.value), ["2.4", "5"]);
  assert.deepEqual([...field("ap").options].map((o) => o.value), ["", "d_mesh", "d_mesh2"]);
  field("dbm").value = "5";
  click($(card, "[data-action=add_reading]"));
  assert.equal(card._doc.wifi, undefined, "5 dBm is refused");
  assert.ok($(card, ".message").textContent.includes(EN("card.floorplan.refused")));
  field("dbm").value = "-63";
  field("band").value = "5";
  field("ap").value = "d_mesh2";
  click($(card, "[data-action=add_reading]"));
  const [got] = card._doc.wifi.samples;
  assert.deepEqual({ ...got, x: 0, y: 0, t: 0 }, { floor_id: "ground", x: 0, y: 0, t: 0, band: "5", dbm: -63, ap: "d_mesh2", source: "manual" });
  assert.ok(Math.abs(got.x - 2) < 0.01 && Math.abs(got.y - 1) < 0.01);
  assert.equal(sampleDots(card).length, 1, "drawn at once");
  assert.equal($(card, ".reading-panel"), null, "the next reading is tapped again");
  click($(card, "[data-action=save]"));
  await settle();
  await settle();
  const saved = hass.calls.find((c) => c.type === "lovelace/config/save");
  assert.deepEqual(saved.config.views[0].cards[0].plan.wifi.samples, [got]);
  window.localStorage.clear();
});

// ---- Amendment 3: wall weights, half-height walls, ranges -----------------------------------------

const all = (card, sel) => [...card.shadowRoot.querySelectorAll(sel)];
const onLine = (l, x) => Number(l.getAttribute("x1")) === x && Number(l.getAttribute("x2")) === x;

test("wall weights: walls are lines by weight on the plan and every map; rooms keep their fill unstroked; the key", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, wifiHass());
  await settle();
  assert.ok(all(card, "polygon.room").every((r) => r.classList.contains("walled")));
  assert.equal(all(card, "line.wall-line.heavy").length, 6, "thick concrete outside by default");
  assert.deepEqual(all(card, "line.wall-line.solid").filter((l) => onLine(l, 5)).length, 2, "thin concrete inside, the door cut out");
  click($(card, '.bar [data-map="wifi_5"]'));
  assert.equal(all(card, ".heat polygon.wall").length, 0, "no room outlines over the heat");
  assert.ok(all(card, "line.wall-line").length >= 8, "the walls over the map");
  const key = $(card, ".bar .wall-key");
  assert.deepEqual(all(card, ".bar .wall-key .wall-swatch").map((s) => s.className), ["wall-swatch light", "wall-swatch solid", "wall-swatch heavy"]);
  for (const w of ["light", "solid", "heavy"]) assert.ok(key.textContent.includes(EN(`card.floorplan.wall.weight.${w}`)));
  click($(card, '.bar [data-map="serving"]'));
  assert.ok($(card, ".bar .wall-key"), "on every Wi-Fi map");
  click($(card, "[data-action=edit]"));
  assert.ok($(card, ".bar .wall-key"), "in edit mode");
  const glass = wifiPlan();
  glass.floors[0].walls = [{ at: [5, 0.5], material: "low_e", height: "half" }, { at: [8, 2], material: "double" }];
  const other = await make({ plan: glass, layers: ["radio"] }, wifiHass());
  await settle();
  const inner = all(other, "line.wall-line").filter((l) => onLine(l, 5));
  assert.ok(inner.length === 2 && inner.every((l) => l.getAttribute("class") === "wall-line solid glass half"), inner.map((l) => l.getAttribute("class")).join());
  assert.deepEqual(all(other, "line.wall-line").filter((l) => onLine(l, 8)).map((l) => l.getAttribute("class")), ["wall-line light glass"]);
  const off = await make({ plan: wifiPlan(), layers: ["radio"], wifi: false }, wifiHass());
  await settle();
  assert.equal(all(off, "line.wall-line").length + all(off, ".wall-key").length, 0, "wifi false: outlines as before");
  window.localStorage.clear();
});

test("the Walls tool: Half height lowers the selected wall; its material stays; no wall has nothing to lower", async () => {
  const card = await make({ plan: planOf() }, hassOf());
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="walls"]'));
  tap(card, 5.02, 1, $(card, 'polygon.room[data-area="living_room"]'));
  const half = () => $(card, '.wall-panel input[data-field="half"]');
  assert.ok(half() && !half().checked);
  assert.ok($(card, ".wall-panel").textContent.includes(EN("card.floorplan.wall.half")));
  half().checked = true;
  half().dispatchEvent(new window.Event("change", { bubbles: true, composed: true }));
  assert.deepEqual(card._doc.floors[0].walls, [{ at: [5, 2], material: "concrete_thin", height: "half" }]);
  assert.ok(half().checked);
  assert.deepEqual(all(card, "line.wall-line").filter((l) => onLine(l, 5)).map((l) => l.getAttribute("class")), ["wall-line light half"],
    "14 dB halved: light, dashed");
  change($(card, '.wall-panel [data-field="wall"]'), "brick");
  assert.deepEqual(card._doc.floors[0].walls, [{ at: [5, 2], material: "brick", height: "half" }]);
  const balcony = planOf();
  balcony.wifi = { outdoor: ["kitchen"] };
  const open = await make({ plan: balcony }, hassOf());
  click($(open, "[data-action=edit]"));
  click($(open, '[data-action=tool][data-tool="walls"]'));
  tap(open, 7.98, 2, $(open, 'polygon.room[data-area="kitchen"]'));
  assert.equal($(open, '.wall-panel [data-field="wall"]').value, "");
  assert.equal($(open, '.wall-panel input[data-field="half"]'), null, "the balcony's open edge: no wall to lower");
  assert.ok(all(open, "line.wall-line.none").length >= 3, "its open edges dotted");
});

test("ranges: the band maps outline each access point at -67 and -75 dBm in its colour, ringed and named", async () => {
  window.localStorage.clear();
  const aps = [{ device_id: "d_mesh", bands: ["2.4", "5"], tx: { 5: -10 } }, { device_id: "d_mesh2", bands: ["5"], tx: { 5: -10 } }];
  const card = await make({ plan: wifiPlan(aps), layers: ["radio"] }, wifiHass());
  await settle();
  let runs = 0;
  const levels = card._levels.bind(card);
  card._levels = (...args) => (runs++, levels(...args));
  click($(card, '.bar [data-map="wifi_5"]'));
  const chip = () => $(card, ".bar [data-action=ranges]");
  assert.equal(chip().getAttribute("aria-pressed"), "false");
  assert.equal(chip().textContent, EN("card.floorplan.wifi.ranges"));
  assert.equal($(card, ".ranges"), null, "off by default");
  click(chip());
  assert.equal(chip().getAttribute("aria-pressed"), "true");
  const paths = (ap, cls) => all(card, `.ranges path.range.${cls}[data-ap="${ap}"]`);
  for (const ap of ["d_mesh", "d_mesh2"]) {
    assert.ok(paths(ap, "call").length >= 1 && paths(ap, "weak").length >= 1, ap);
    // 3 m round each access point runs out of the 8 x 4 m home: open lines, ending where the rooms do
    assert.ok(paths(ap, "call").every((p) => p.getAttribute("data-dbm") === "-67" && p.getAttribute("d").startsWith("M ")));
  }
  assert.notEqual(paths("d_mesh", "call")[0].getAttribute("stroke"), paths("d_mesh2", "call")[0].getAttribute("stroke"));
  const rings = all(card, ".ranges circle.range-ring");
  assert.deepEqual(rings.map((r) => r.getAttribute("data-ap")), ["d_mesh", "d_mesh2"]);
  assert.equal(rings[0].getAttribute("stroke"), paths("d_mesh", "call")[0].getAttribute("stroke"), "the ring in the outline's colour");
  assert.deepEqual(all(card, ".ranges text.range-name").map((n) => n.textContent), ["Mesh node", "Mesh satellite"]);
  const legend = $(card, ".bar .ranges-legend");
  assert.ok(legend.textContent.includes("Mesh node") && legend.textContent.includes(EN("card.floorplan.wifi.ranges_legend")
    .replace("{call}", "-67").replace("{weak}", "-75")), legend.textContent);
  assert.equal(runs, 1);
  card._render();
  assert.equal(runs, 1, "a redraw: the same outlines");
  click($(card, '.bar [data-map="wifi_24"]'));
  assert.deepEqual(all(card, ".ranges circle.range-ring").map((r) => r.getAttribute("data-ap")), ["d_mesh"], "2.4 GHz: one access point");
  click($(card, '.bar [data-map="serving"]'));
  assert.equal(chip(), null, "not on Serving");
  assert.equal($(card, ".ranges"), null);
  const again = await make({ plan: wifiPlan(aps), layers: ["radio"] }, wifiHass());
  await settle();
  click($(again, '.bar [data-map="wifi_5"]'));
  assert.equal($(again, ".bar [data-action=ranges]").getAttribute("aria-pressed"), "true", "remembered");
  window.localStorage.clear();
});

// ---- Amendment 3 review fixes ----

// The living room and the kitchen traced with a 0.5 m wall between them.
const thickPlan = () => {
  const plan = planOf();
  plan.floors[0].rooms[1] = { area_id: "kitchen", polygon: sq(5.5, 0, 3, 4) };
  return plan;
};

test("a thick wall is picked on its drawn middle line by the Walls tool and the Openings tool", async () => {
  const card = await make({ plan: thickPlan() }, hassOf());
  click($(card, "[data-action=edit]"));
  assert.ok(12 * card._px() < 0.25, "zoomed in enough that the edges are out of reach from the middle");
  const mid = all(card, "line.wall-line").filter((l) => onLine(l, 5.25));
  assert.equal(mid.length, 1, "drawn once, on the middle line");
  click($(card, '[data-action=tool][data-tool="walls"]'));
  tap(card, 5.25, 1);
  const sel = $(card, "line.wall-selected");
  assert.ok(sel && Number(sel.getAttribute("x1")) === 5.25, "selected where it is drawn");
  click($(card, '[data-action=tool][data-tool="openings"]'));
  tap(card, 5.25, 2);
  assert.deepEqual(card._doc.floors[0].openings, [{ kind: "door", rooms: ["living_room", "kitchen"], at: [5, 2] }],
    "on the living room's edge, between the two rooms, not to the outside");
  const door = $(card, 'g.opening[data-index="0"]');
  assert.equal(door.getAttribute("transform"), "translate(0.25 0)", "drawn on the wall's middle line");
  const gap = all(card, "line.wall-line").filter((l) => onLine(l, 5.25)).map((l) => [Number(l.getAttribute("y1")), Number(l.getAttribute("y2"))]);
  assert.equal(gap.length, 2, "the wall line has the door's gap");
});

test("a card showing one room draws its walls as the whole floor has them", async () => {
  const plan = planOf();
  plan.floors[0].rooms.push({ area_id: "hall", polygon: sq(0, 4, 5, 2) });
  plan.floors[0].open_spaces = [["living_room", "kitchen"]];
  const whole = await make({ plan }, hassOf());
  const room = await make({ plan, area: "living_room" }, hassOf());
  const weights = (card) => Object.fromEntries(all(card, "line.wall-line").map((l) =>
    [[l.getAttribute("x1"), l.getAttribute("y1"), l.getAttribute("x2"), l.getAttribute("y2")].join(), l.getAttribute("data-weight")]));
  const mine = weights(room);
  const full = weights(whole);
  assert.equal(Object.keys(mine).length, 4, "the living room's four walls alone");
  for (const [k, w] of Object.entries(mine)) assert.equal(w, full[k], k);
  assert.deepEqual(Object.values(mine).sort(), ["heavy", "heavy", "none", "solid"], "the open space none, the hall's wall interior");
});

test("the wall key shows wherever the walls are weighted: the plain plan and every map", async () => {
  window.localStorage.clear();
  const plain = await make({ plan: planOf() }, hassOf());
  assert.ok($(plain, ".bar .wall-key"), "no map");
  const climate = await make({ plan: planOf([pt("d_climate", 1, 1)]), layers: ["climate"] }, mapsHass());
  await settle();
  assert.ok($(climate, ".bar .legend:not(.wall-key)") && $(climate, ".bar .wall-key"), "beside a climate map's scale");
  assert.equal(all(climate, ".bar .wall-key").length, 1);
  const off = await make({ plan: planOf(), wifi: false }, hassOf());
  assert.equal($(off, ".wall-key"), null, "wifi false: outlines, no key");
  window.localStorage.clear();
});

test("ranges: the name's halo is 3 px at any zoom, a stroke in plan metres", async () => {
  window.localStorage.clear();
  const aps = [{ device_id: "d_mesh", bands: ["2.4", "5"], tx: { 5: -10 } }];
  const card = await make({ plan: wifiPlan(aps), layers: ["radio"] }, wifiHass());
  await settle();
  click($(card, '.bar [data-map="wifi_5"]'));
  click($(card, ".bar [data-action=ranges]"));
  const halo = () => Number($(card, ".ranges text.range-name").getAttribute("stroke-width"));
  assert.ok(Math.abs(halo() - 3 * card._px()) < 1e-6, String(halo()));
  assert.ok(halo() < 0.1, "metres, not 3 m");
  const before = halo();
  click($(card, "[data-action=zoom_in]"));
  assert.ok(halo() < before, "scales with the zoom");
  window.localStorage.clear();
});

// ---- the survey API for a phone survey in a host (SPEC-045: Pocket) ----------------------------

test("phone survey: spots drawn, a tap is the spot and a floorplan-tap in metres; no Survey panel and no polling", async () => {
  window.localStorage.clear();
  const f = surveyFetch({});
  try {
    const card = await make({ plan: wifiPlan(), survey: "phone" }, wifiHass());
    await settle();
    assert.equal($(card, ".survey").innerHTML, "", "the host draws its own panel");
    assert.equal(f.calls.length, 0, "no laptop link is read");
    const spots = card.surveySpots();
    assert.ok(spots.length > 0 && spots.length <= 3, `up to 3 spots, got ${spots.length}`);
    assert.ok(spots.every((s) => s.floor_id === "ground" && ["handover", "room"].includes(s.why)), "no far spots on a phone");
    assert.equal(card.shadowRoot.querySelectorAll("circle.next-spot").length, spots.length);
    const taps = [];
    let rooms = 0;
    card.addEventListener("floorplan-tap", (e) => taps.push(e.detail));
    card.addEventListener("room-tap", () => rooms++);
    tap(card, 2, 1);
    assert.equal(rooms, 0);
    assert.equal(taps.length, 1);
    assert.equal(taps[0].floor_id, "ground");
    assert.ok(Math.abs(taps[0].x - 2) < 0.1 && Math.abs(taps[0].y - 1) < 0.1, JSON.stringify(taps[0]));
    assert.ok($(card, "circle.survey-spot"));
    card.setSurveySpot(null);
    assert.equal($(card, "circle.survey-spot"), null);
    card.setSurveySpot({ floor_id: "ground", x: 6, y: 3 });
    assert.equal($(card, "circle.survey-spot").getAttribute("cx"), "6");
  } finally {
    f.restore();
  }
});

test("phone survey: addSamples reads the dashboard again and appends to that plan, then shows it", async () => {
  window.localStorage.clear();
  const fresh = wifiPlan();
  fresh.floors[0].points.push(pt("d_office", 1, 3));                       // edited on a laptop meanwhile
  const hass = hassOf({ dashboard: dashboardOf(fresh) });
  Object.assign(hass.devices, wifiHass().devices);
  const card = await make({ plan: wifiPlan(), survey: "phone" }, hass);
  const sample = { floor_id: "ground", x: 2, y: 1, t: "2026-11-11T18:05:31Z", band: "5", dbm: -61, source: "phone", phone: "ios",
    method: "shortcut", spread: 1, scans: [{ t: "2026-11-11T18:05:27+01:00", dbm: -61 }] };
  await card.addSamples([sample]);
  const save = hass.calls.find((c) => c.type === "lovelace/config/save");
  const saved = save.config.views[0].cards[0].plan;
  assert.ok(saved.floors[0].points.some((p) => p.device_id === "d_office"), "the fresh plan, not the card's");
  assert.deepEqual(saved.wifi.samples, [sample]);
  assert.deepEqual(card._doc.wifi.samples, [sample], "the card shows the saved plan");
  assert.deepEqual(card.surveySamples(), [sample], "the plan's phone readings, newest first");
  await card.removeSample(sample.t, "ios");
  const again = hass.calls.filter((c) => c.type === "lovelace/config/save").at(-1).config.views[0].cards[0].plan;
  assert.deepEqual(again.wifi?.samples ?? [], []);
});

test("phone survey: a non-administrator cannot save samples", async () => {
  const hass = hassOf({ admin: false, dashboard: dashboardOf(wifiPlan()) });
  const card = await make({ plan: wifiPlan(), survey: "phone" }, hass);
  await assert.rejects(card.addSamples([{ floor_id: "ground", x: 1, y: 1, band: "5", dbm: -60 }]), /not admin/);
  assert.ok(!hass.calls.some((c) => c.type === "lovelace/config/save"));
});

test("phone survey: resolveReading and predictionAt answer from the card's plan and hass", async () => {
  const card = await make({ plan: wifiPlan(), survey: "phone" }, wifiHass());
  assert.deepEqual(card.resolveReading({ bssid: "02:00:00:00:00:77", channel: 44 }), { ap: null, band: "5", via: "channel" });
  const near = card.predictionAt({ floor_id: "ground", x: 6.5, y: 2.5 }, "d_mesh", "5");
  const far = card.predictionAt({ floor_id: "ground", x: 0.5, y: 0.5 }, "d_mesh", "5");
  assert.ok(Number.isFinite(near) && near > far && near > -50, `${near} vs ${far}`);
  assert.equal(card.predictionAt({ floor_id: "ground", x: 1, y: 1 }, "d_mesh2", "2.4"), null, "a band it does not serve");
});

test("phone survey: focusRoom shows one room as the area view does, neighbours faded; spots, map and taps in it alone", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), survey: "phone" }, wifiHass());
  await settle();
  const box = () => $(card, "svg").getAttribute("viewBox").split(" ").map(Number);
  const whole = box();
  card.focusRoom("kitchen");                                   // the kitchen: x 5..8, y 0..4
  await settle();
  assert.ok($(card, "g.context"), "the other rooms, faded");
  const [x, y] = box();
  assert.ok(x < 5 && x > 2 && y < 0, `fitted to the kitchen with its context: ${box()}`);
  const inKitchen = (px, py) => px >= 5 - 1e-6 && px <= 8 + 1e-6 && py >= -1e-6 && py <= 4 + 1e-6;
  const spots = card.surveySpots();
  assert.ok(spots.length > 0 && spots.every((p) => inKitchen(p.x, p.y)), JSON.stringify(spots));
  const cells = [...card.shadowRoot.querySelectorAll(".heat rect[data-dbm]")];
  assert.ok(cells.length > 0 && cells.every((c) => inKitchen(Number(c.getAttribute("x")), Number(c.getAttribute("y")))),
    "the map in the kitchen only");
  const taps = [];
  card.addEventListener("floorplan-tap", (e) => taps.push(e.detail));
  tap(card, 2, 1);                                             // the living room, faded
  assert.equal(taps.length, 0);
  tap(card, 6, 1);
  assert.equal(taps.length, 1);
  card.focusRoom(null);
  await settle();
  assert.equal($(card, "g.context"), null);
  assert.deepEqual(box(), whole);
  assert.ok(card.surveySpots().some((p) => !inKitchen(p.x, p.y)), "the whole floor's spots again");
});

test("phone survey: the readings follow the Readings switch too (opt-in), the map's band only", async () => {
  window.localStorage.clear();
  const plan = wifiPlan();
  const phone = (x, band, dbm) => ({ floor_id: "ground", x, y: 1, t: `2026-11-11T18:2${x}:00Z`, band, dbm, source: "phone", phone: "ios",
    method: "shortcut", spread: 1, scans: [{ t: "2026-11-11T18:26:24Z", dbm }] });
  plan.wifi = { samples: [phone(2, "5", -48), phone(6, "2.4", -73)] };
  const card = await make({ plan, survey: "phone" }, wifiHass());
  await settle();
  assert.equal(sampleDots(card).length, 0, "off until chosen, on the phone too");
  click($(card, ".bar [data-action=readings]"));
  click($(card, '.bar [data-map="wifi_5"]'));
  assert.deepEqual(sampleDots(card).map((d) => d.querySelector(".sample-label").textContent), ["−48", "≤−75"],
    "the 5 GHz map: its readings, and the 2.4 GHz one as the ceiling it is (Amendment 4)");
  click($(card, '.bar [data-map="wifi_24"]'));
  assert.deepEqual(sampleDots(card).map((d) => d.querySelector(".sample-label").textContent), ["−73"]);
  window.localStorage.clear();
});

test("phone survey: focusRoom from one room straight to another shows the other (the scoped floor is per room)", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), survey: "phone" }, wifiHass());
  await settle();
  card.focusRoom("kitchen");
  await settle();
  card.focusRoom("living_room");                               // x 0..5, y 0..4
  await settle();
  const inLiving = (px, py) => px >= -1e-6 && px <= 5 + 1e-6 && py >= -1e-6 && py <= 4 + 1e-6;
  const cells = [...card.shadowRoot.querySelectorAll(".heat rect[data-dbm]")];
  assert.ok(cells.length > 0 && cells.every((c) => inLiving(Number(c.getAttribute("x")), Number(c.getAttribute("y")))),
    "the living room's map, not the kitchen's");
  assert.ok(card.surveySpots().every((p) => inLiving(p.x, p.y)), JSON.stringify(card.surveySpots()));
  const [x] = $(card, "svg").getAttribute("viewBox").split(" ").map(Number);
  assert.ok(x < 0, `fitted to the living room: ${x}`);
});

test("wifi maps: Readings (opt-in, remembered) shows the survey readings as dots on any Wi-Fi map", async () => {
  window.localStorage.clear();
  const plan = wifiPlan();
  plan.wifi = { samples: [
    { floor_id: "ground", x: 2, y: 1, t: "2026-11-11T18:26:28Z", band: "5", dbm: -48, source: "phone", phone: "ios", method: "shortcut",
      spread: 1, scans: [{ t: "2026-11-11T18:26:24Z", dbm: -48 }] },
    { floor_id: "ground", x: 6, y: 3, t: "2026-11-11T19:31:00Z", band: "2.4", dbm: -63, source: "manual" }] };
  const card = await make({ plan, layers: ["radio"] }, wifiHass());
  await settle();
  const chip = () => $(card, ".bar [data-action=readings]");
  assert.equal(chip().getAttribute("aria-pressed"), "false", "off until chosen");
  assert.equal(sampleDots(card).length, 0);
  click(chip());
  assert.equal(sampleDots(card).length, 1, "the 2.4 GHz map: its reading");
  click($(card, '.bar [data-map="wifi_5"]'));
  assert.equal(sampleDots(card).length, 1, "the 5 GHz map: its reading");
  click($(card, '.bar [data-map="serving"]'));
  assert.equal(sampleDots(card).length, 1, "Serving: the band beside it");
  const again = await make({ plan, layers: ["radio"] }, wifiHass());
  await settle();
  assert.equal($(again, ".bar [data-action=readings]").getAttribute("aria-pressed"), "true", "remembered");
  click($(again, ".bar [data-action=readings]"));
  assert.equal(sampleDots(again).length, 0);
  const none = await make({ plan: wifiPlan(), layers: ["radio"] }, wifiHass());
  await settle();
  assert.equal($(none, ".bar [data-action=readings]"), null, "no readings in the plan: no switch");
  window.localStorage.clear();
});

test("wifi maps: a reading's dot tells its data on hover (its title)", async () => {
  window.localStorage.clear();
  window.localStorage.setItem("domosenso.floorplan.readings", "true");
  const plan = wifiPlan();
  plan.wifi = { samples: [{ floor_id: "ground", x: 2, y: 1, t: "2026-11-11T18:26:28Z", band: "2.4", channel: 6, dbm: -48, noise: -96,
    ap: "d_mesh", source: "phone", phone: "ios", method: "shortcut", spread: 2, scans: [{ t: "2026-11-11T18:26:24Z", dbm: -48 }, { t: "2026-11-11T18:26:25Z", dbm: -49 }] }] };
  const card = await make({ plan, layers: ["radio"] }, wifiHass());
  await settle();
  const title = sampleDots(card)[0].querySelector("title").textContent;
  for (const part of ["−48 dBm", "2.4 GHz", "channel 6", "Mesh", "noise −96 dBm", "spread 2 dB", "2 scans"]) {
    assert.ok(title.includes(part), `${part} in ${title}`);
  }
  window.localStorage.clear();
});

test("steering (Amendment 4): the Walls panel sets Band steering below; on the 5 GHz map a 2.4 GHz reading is a hollow ≤ dot and the map is held under it", async () => {
  window.localStorage.clear();
  const plan = wifiPlan();
  plan.wifi = { samples: [{ floor_id: "ground", x: 1, y: 3, t: "2026-11-11T18:56:28Z", band: "2.4", dbm: -79, source: "phone", phone: "ios",
    method: "shortcut", spread: 1, scans: [{ t: "2026-11-11T18:56:24Z", dbm: -79 }] }] };
  const card = await make({ plan, layers: ["radio"] }, wifiHass());
  await settle();
  assert.ok(card._calibration().residuals.some((e) => e.kind === "ceiling" && e.obs.dbm === -75), "the default threshold reaches the fit");
  click($(card, ".bar [data-action=readings]"));
  click($(card, '.bar [data-map="wifi_5"]'));
  const dot = $(card, "g.sample.ceiling");
  assert.ok(dot, "a hollow dot on the 5 GHz map");
  assert.equal(dot.querySelector(".sample-label").textContent, "≤−75");
  assert.ok(dot.querySelector("title").textContent.includes("2.4 GHz"), dot.querySelector("title").textContent);
  click($(card, '.bar [data-map="wifi_24"]'));
  assert.equal($(card, "g.sample.ceiling"), null, "on 2.4 GHz it is the reading itself");
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="walls"]'));
  const field = $(card, '.wall-panel [data-field="steering"]');
  assert.equal(field.value, "-75");
  change(field, "-70");
  assert.equal(card._doc.wifi.steering_dbm, -70);
  window.localStorage.clear();
});
// ---- Network client in edit mode, and the same-device suggestion (SPEC-047 T6) -------------------

const ENv = (key, vars) => Object.entries(vars).reduce((text, [k, v]) => text.replace(`{${k}}`, v), EN(key));
const ALEX_PHONE = "02:00:00:00:cc:01";
const SAM_TABLET = "02:00:00:00:cc:02";
const editTap = (card, key, x, y) => {
  click($(card, "[data-action=edit]"));
  const [cx, cy] = clientAt(card, x, y);
  pointer(markerOf(card, key), "pointerdown", cx, cy);
  pointer(markerOf(card, key), "pointerup", cx, cy);
};
const clientField = (card) => $(card, '.point-panel [data-field="mac"]');
function awayTracker(hass, id, mac, { reported = null } = {}) {
  hass.entities[`device_tracker.${id}`] = { entity_id: `device_tracker.${id}`, device_id: null, platform: "tplink_deco" };
  hass.states[`device_tracker.${id}`] = { state: "not_home", last_updated: "2026-11-10T08:00:00Z", ...(reported ? { last_reported: reported } : {}),
    attributes: { device_type: "client", friendly_name: id, mac, deco_mac: NODE1, connection_type: "band5" } };
}

test("edit panel: Network client lists online clients by router name; choosing one sets mac", async () => {
  window.localStorage.clear();
  const hass = phoneHass();
  hass.states["device_tracker.laptop"].attributes.friendly_name = "Sam's laptop";
  hass.states["device_tracker.nas"].attributes.friendly_name = "Alex's NAS";
  const card = await make({ plan: planOf([pt("d_phone", 3, 3)]), layers: ["radio"] }, hass);
  await settle();
  editTap(card, "d_phone", 3, 3);
  assert.equal($(card, ".point-panel").textContent.includes(EN("card.floorplan.traffic.edit.title")), true);
  assert.deepEqual([...clientField(card).options].map((o) => o.textContent.replace(/ \(.*/, "")), [EN("card.floorplan.traffic.edit.choose"), "Alex's NAS", "Sam's laptop"]);
  assert.deepEqual(optionValues(clientField(card)), ["", NAS, LAPTOP]);
  change(clientField(card), LAPTOP);
  assert.equal(card._doc.floors[0].points[0].mac, LAPTOP);
  assert.equal([...clientField(card).options].find((o) => o.hasAttribute("selected")).value, LAPTOP, "the panel shows the link");
  window.localStorage.clear();
});

test("edit panel: a client linked to another point is marked, and choosing it moves the link", async () => {
  const hass = phoneHass();
  const plan = planOf([pt("d_phone", 3, 3), { ...pt("d_mesh2", 1, 2), mac: NAS }]);
  const card = await make({ plan, layers: ["radio"] }, hass);
  await settle();
  editTap(card, "d_phone", 3, 3);
  const nas = [...clientField(card).options].find((o) => o.value === NAS);
  assert.equal(nas.textContent, ENv("card.floorplan.traffic.edit.elsewhere", { name: "nas" }));
  change(clientField(card), NAS);
  const points = card._doc.floors[0].points;
  assert.equal(points.find((p) => p.device_id === "d_phone").mac, NAS);
  assert.ok(!("mac" in points.find((p) => p.device_id === "d_mesh2")), "one point per MAC");
});

test("edit panel: a link to an offline client shows not seen since <time>; Remove clears it", async () => {
  const hass = phoneHass();
  awayTracker(hass, "alex_phone", ALEX_PHONE, { reported: "2026-11-10T21:30:00Z" });
  const plan = planOf([{ ...pt("d_phone", 3, 3), mac: ALEX_PHONE }, { ...pt("d_mesh2", 1, 2), mac: SAM_TABLET }]);
  const card = await make({ plan, layers: ["radio"] }, hass);
  await settle();
  editTap(card, "d_phone", 3, 3);
  const text = $(card, ".point-panel .not-seen").textContent;
  const [before, after] = EN("card.floorplan.traffic.edit.not_seen").split("{time}");
  assert.ok(text.startsWith(before) && text.endsWith(after) && text.length > before.length + after.length, text);
  assert.ok(!text.includes("{time}") && !text.includes("\u2014"), text);
  click($(card, '.point-panel [data-action="unlink_mac"]'));
  assert.ok(!("mac" in card._doc.floors[0].points.find((p) => p.device_id === "d_phone")));
  assert.ok(!$(card, ".point-panel .not-seen"));
  // A MAC no tracker has: plain "not seen".
  const other = await make({ plan: planOf([{ ...pt("d_phone", 3, 3), mac: SAM_TABLET }]), layers: ["radio"] }, phoneHass());
  await settle();
  editTap(other, "d_phone", 3, 3);
  assert.equal($(other, ".point-panel .not-seen").textContent, EN("card.floorplan.traffic.edit.not_seen_ever"));
});

test("edit panel: no Network client section with traffic: false", async () => {
  const card = await make({ plan: planOf([pt("d_phone", 3, 3)]), layers: ["radio"], traffic: false }, phoneHass());
  await settle();
  editTap(card, "d_phone", 3, 3);
  assert.equal(clientField(card), null);
});

// A streamer seen by UPnP with the MAC (an undragged point) and by Cast without one (placed).
function streamerHass() {
  const hass = phoneHass();
  hass.devices.d_up = { id: "d_up", name: "Streamer (UPnP)", manufacturer: "Acme", connections: [["mac", ALEX_PHONE]], config_entries: ["e_up"] };
  hass.devices.d_cast = { id: "d_cast", name: "Streamer (Cast)", manufacturer: "Acme", connections: [], config_entries: ["e_cast"] };
  hass.states["device_tracker.streamer"] = { state: "home", last_updated: new Date().toISOString(),
    attributes: { device_type: "client", friendly_name: "streamer", mac: ALEX_PHONE, deco_mac: NODE1, connection_type: "wired", down_kilobytes_per_s: 10, up_kilobytes_per_s: 0 } };
  hass.entities["device_tracker.streamer"] = { entity_id: "device_tracker.streamer", device_id: null, platform: "tplink_deco" };
  return hass;
}

test("edit panel: Same device as <point>? adds the device to the point's also and drops its undragged point", async () => {
  const plan = planOf([pt("d_cast", 3, 3), { ...pt("d_up", 2, 2), placed: false }]);
  const card = await make({ plan }, streamerHass());
  await settle();
  editTap(card, "d_cast", 3, 3);
  const button = $(card, '.point-panel [data-action="same_device"]');
  assert.ok(button, $(card, ".point-panel").innerHTML);
  assert.equal(button.textContent, ENv("card.floorplan.traffic.edit.same_device", { name: "Streamer (UPnP)" }));
  assert.ok(!card._doc.floors[0].points.find((p) => p.device_id === "d_cast").also, "not applied until accepted");
  click(button);
  const points = card._doc.floors[0].points.filter((p) => p.device_id);
  assert.ok(!points.some((p) => p.device_id === "d_up"), "its undragged point is gone");
  assert.deepEqual(points.find((p) => p.device_id === "d_cast").also, ["d_up"]);
});

test("edit panel: no suggestion when the MAC-bearing device's point is dragged", async () => {
  const plan = planOf([pt("d_cast", 3, 3), pt("d_up", 5, 3)]);
  const card = await make({ plan }, streamerHass());
  await settle();
  editTap(card, "d_cast", 3, 3);
  assert.equal($(card, '.point-panel [data-action="same_device"]'), null);
});

test("traffic edit strings exist in en, de and pl", () => {
  for (const lang of ["en", "de", "pl"]) {
    for (const k of ["title", "choose", "not_seen", "not_seen_ever", "remove", "same_device", "elsewhere"]) {
      assert.ok(at(LANGS[lang], `card.floorplan.traffic.edit.${k}`), `${lang} ${k}`);
    }
  }
});

// ---- Final review fixes (SPEC-047) ---------------------------------------------------------------

test("a tip pinned on a non-traffic layer is not rebuilt by an unrelated hass set", async () => {
  const hass = photoHass();
  const card = await make({ plan: planOf([{ entity_id: "plant.monstera", x: 6, y: 2, placed: true }]) }, hass);
  const [mx, my] = clientAt(card, 6, 2);
  pointer($(card, 'g.marker[data-key="plant.monstera"]'), "pointermove", mx, my);
  const img = tip(card).querySelector("img");
  assert.ok(img && tipShown(card));
  let assigned = 0;
  const desc = Object.getOwnPropertyDescriptor(window.Element.prototype, "innerHTML");
  Object.defineProperty(tip(card), "innerHTML", { configurable: true, get() { return desc.get.call(this); }, set(v) { assigned++; desc.set.call(this, v); } });
  card.hass = { ...hass, states: { ...hass.states, "sensor.unrelated": { state: "1", attributes: {} } } };
  await settle();
  card._drawSvg(false);
  assert.equal(assigned, 0, "tip.innerHTML is not reassigned");
  assert.equal(tip(card).querySelector("img"), img, "the photo node is the same");
});

test("a pinned traffic tip whose text is unchanged is not reassigned either", async () => {
  window.localStorage.clear();
  const hass = trafficHass();
  const card = await linksCard({}, hass);
  const touch = (node, type, x, y) => node.dispatchEvent(new window.PointerEvent(type, {
    bubbles: true, composed: true, cancelable: true, clientX: x, clientY: y, pointerId: 7, button: 0, isPrimary: true, pointerType: "touch" }));
  const [nx, ny] = translateOf(dotOf(card, NAS));
  const [cx, cy] = clientAt(card, nx, ny);
  touch(dotOf(card, NAS), "pointerdown", cx, cy);
  touch(dotOf(card, NAS), "pointerup", cx, cy);
  assert.ok(tipShown(card));
  let assigned = 0;
  const desc = Object.getOwnPropertyDescriptor(window.Element.prototype, "innerHTML");
  Object.defineProperty(tip(card), "innerHTML", { configurable: true, get() { return desc.get.call(this); }, set(v) { assigned++; desc.set.call(this, v); } });
  card._retip();
  assert.equal(assigned, 0);
  window.localStorage.clear();
});

test("the traffic heat group is reused while the list, the key and the plan are unchanged", async () => {
  window.localStorage.clear();
  const real = Date.now;
  let now = Math.floor(real() / 5000) * 5000 + 100;
  Date.now = () => now;
  try {
    const card = await make({ plan: wifiPlan(), layers: ["radio"] }, trafficHass());
    await settle();
    click($(card, '.bar [data-map="traffic_heat"]'));
    const g = card._trafficCache.g;
    now += 2000;
    card._drawSvg(false);
    assert.equal(card._trafficCache.g, g, "the same group node after 2 s");
    assert.ok(g.isConnected);
  } finally { Date.now = real; }
  window.localStorage.clear();
});

test("traffic heat: access points are markers without numbers", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, trafficHass());
  await settle();
  click($(card, '.bar [data-map="traffic_heat"]'));
  assert.deepEqual(lines(card, "d_mesh"), []);
  assert.deepEqual(lines(card, "d_mesh2"), []);
  window.localStorage.clear();
});

test("not live since yesterday: the banner names the day", async () => {
  window.localStorage.clear();
  const card = await make({ plan: wifiPlan(), layers: ["radio"] }, trafficHass({ updatedAgoS: 25 * 3600 }));
  await settle();
  click($(card, '.bar [data-map="traffic_heat"]'));
  const day = new Date(Date.now() - 25 * 3600 * 1000).toLocaleDateString("en", { weekday: "short" });
  const text = $(card, ".banner").textContent;
  assert.ok(text.includes(day) && /\d\d:\d\d/.test(text), text);
  window.localStorage.clear();
});

test("edit panel: a client matched to this point's own device is not marked elsewhere; one matched to another point is", async () => {
  const hass = phoneHass();
  hass.devices.d_phone.connections = [["mac", LAPTOP]];
  hass.devices.d_mesh2.connections = [["mac", NAS]];
  const card = await make({ plan: planOf([pt("d_phone", 3, 3), pt("d_mesh2", 1, 2)]), layers: ["radio"] }, hass);
  await settle();
  editTap(card, "d_phone", 3, 3);
  const text = (mac) => [...clientField(card).options].find((o) => o.value === mac).textContent;
  assert.equal(text(LAPTOP), "laptop", "its own device's client");
  assert.equal(text(NAS), ENv("card.floorplan.traffic.edit.elsewhere", { name: "nas" }), "another point's device");
});

function plantProbeHass() {
  const hass = hassOf();
  const plant = "plant.monstera", probe = "d_probe";
  const photo = "/local/plants/monstera.jpg";
  hass.devices[probe] = { id: probe, name: "Monstera", area_id: "kitchen" };
  hass.devices.d_climate.name = "Monstera";
  hass.entities["sensor.probe_moisture"] = { device_id: probe };
  hass.entities["sensor.monstera_reading"] = { device_id: null, platform: "template" };
  hass.states["sensor.probe_moisture"] = { state: "31", attributes: { device_class: "moisture", unit_of_measurement: "%" } };
  hass.states["sensor.monstera_reading"] = { state: "31", attributes: {
    device_class: "moisture", unit_of_measurement: "%", source_entity: "sensor.probe_moisture",
  } };
  hass.states[plant].attributes = { friendly_name: "Monstera", entity_picture: photo,
    sensors: { moisture: "sensor.monstera_reading" } };
  return { hass, plant, probe, photo };
}

test("the Floorplan hides duplicate automatic plant probes and keeps the photo and independent markers", async () => {
  const { hass, plant, probe, photo } = plantProbeHass();
  const placeholder = { ...pt(probe, 6.5, 2), placed: false };
  const pot = { ...plantPt(6.5, 2), placed: false };
  const sameName = { ...pt("d_climate", 1, 1), placed: false };
  const saved = planOf([placeholder, pot, sameName, pt("d_office", 2, 2)]);
  const card = await make({ plan: saved }, hass);
  assert.equal(clusterOf(card, "kitchen"), null, "the template's source probe is filtered from the cluster");
  const marker = markerOf(card, plant);
  assert.ok(marker);
  const [x, y] = clientAt(card, 6.5, 2);
  pointer(marker, "pointermove", x, y);
  assert.equal(tip(card).querySelector("img")?.getAttribute("src"), photo);
  assert.ok(markerOf(card, "d_climate"), "same name alone does not hide a point");
  assert.ok(saved.floors[0].points.includes(placeholder));

  const explicit = await make({ plan: planOf([pot, pt(probe, 7, 3)]) }, hass);
  assert.ok(markerOf(explicit, probe), "a manual placement remains available");

  const fresh = await make({ plan: planOf([]) }, hass);
  click($(fresh, "[data-action=edit]"));
  assert.ok(markerOf(fresh, plant));
  assert.ok(!fresh._doc.floors[0].points.some((p) => p.device_id === probe), "the editor cannot recreate the duplicate");
});

test("a probe with independent room readings or controls stays on the floor plan", async () => {
  const { hass, probe } = plantProbeHass();
  hass.entities["sensor.room_humidity"] = { device_id: probe };
  hass.states["sensor.room_humidity"] = { state: "51", attributes: { device_class: "humidity" } };
  hass.entities["switch.valve"] = { device_id: probe };
  hass.states["switch.valve"] = { state: "off", attributes: {} };
  const card = await make({ plan: planOf([plantPt(6, 1), { ...pt(probe, 7, 3), placed: false }]) }, hass);
  assert.ok(markerOf(card, probe));
});

test("the card refreshes plant probe links when an unavailable reading starts naming its source", async () => {
  const { hass, probe } = plantProbeHass();
  const source = "sensor.monstera_reading";
  const live = hass.states[source];
  hass.states[source] = { state: "unavailable", attributes: { device_class: "moisture" } };
  const card = await make({ plan: planOf([plantPt(6, 1), { ...pt(probe, 7, 3), placed: false }]) }, hass);
  assert.ok(markerOf(card, probe));
  card.hass = { ...hass, states: { ...hass.states, [source]: live } };
  assert.equal(markerOf(card, probe), null);
});

test("a plant attached to its own registered device hides the separate probe placeholder", async () => {
  const { hass, plant, probe } = plantProbeHass();
  hass.entities[plant].device_id = "d_pot";
  hass.devices.d_pot = { id: "d_pot", name: "Monstera", area_id: "kitchen" };
  const card = await make({ plan: planOf([pt("d_pot", 6, 1), { ...pt(probe, 7, 3), placed: false }]) }, hass);
  assert.ok(markerOf(card, "d_pot"));
  assert.equal(markerOf(card, probe), null);
});

test("separating a selected composite probe refreshes the plan when its automatic point disappears", async () => {
  const { hass, probe, plant } = plantProbeHass();
  const card = await make({ plan: planOf([plantPt(6, 1), { ...pt(probe, 7, 3), placed: false, also: ["d_office"] }]) }, hass);
  editTap(card, probe, 7, 3);
  const separate = $(card, '[data-action="separate"][data-device="d_office"]');
  assert.ok(separate);
  click(separate);
  assert.ok(markerOf(card, plant), "the SVG draws the plant even when the selected probe is no longer visible");
  assert.equal(markerOf(card, probe), null);
});

test("a late independent sensor state restores its registered device marker", async () => {
  const { hass, probe } = plantProbeHass();
  const humidity = "sensor.room_humidity";
  hass.entities[humidity] = { device_id: probe };
  const card = await make({ plan: planOf([plantPt(6, 1), { ...pt(probe, 7, 3), placed: false }]) }, hass);
  assert.equal(markerOf(card, probe), null);
  card.hass = { ...hass, states: { ...hass.states, [humidity]: { state: "51", attributes: { device_class: "humidity" } } } };
  assert.ok(markerOf(card, probe));
});

test("a pot created in HA state only can hide its automatic probe marker", async () => {
  const { hass, plant, probe } = plantProbeHass();
  const live = hass.states[plant];
  delete hass.states[plant];
  delete hass.entities[plant];
  const card = await make({ plan: planOf([plantPt(6, 1), { ...pt(probe, 7, 3), placed: false }]) }, hass);
  assert.ok(markerOf(card, probe));
  card.hass = { ...hass, states: { ...hass.states, [plant]: live } };
  assert.equal(markerOf(card, probe), null);
});

test("the household map softly fills one room for all people and switches both completed ranges", async () => {
  const hass = hassOf();
  const end = Math.floor(Date.now() / 60000) * 60000;
  const iso = (time) => new Date(time).toISOString();
  const person = (id, label, colour, tracked = true) => ({ id, label, colour, tracked, provisional: false });
  const entry = (minutes, span) => ({ minutes: { living_room: minutes }, ambiguous_minutes: 0,
    no_sample_minutes: span - minutes });
  const windowOf = (span, a, b) => ({
    start: iso(end - span * 60000), end: iso(end), coverage_incomplete: true,
    people: { alex: entry(a, span), sam: entry(b, span) },
  });
  const source = "sensor.floorplan_ble_reception";
  hass.states[source] = { state: "ready", attributes: {
    window_start: iso(end - 24 * 3600000), window_end: iso(end), receivers: ["living_room"],
    devices: [{ label: "Alex", counts: { living_room: 5 } }],
    household: {
      people: [person("alex", "Alex", "#347aca"), person("sam", "Sam", "#cb694f"),
        person("guest", "Guest " + "🎵".repeat(41), "#9460ba", false)],
      windows: { hour: windowOf(60, 20, 10), day: windowOf(1440, 80, 50) },
    },
  } };
  const plan = planOf();
  plan.floors[0].rooms.push({area_id: "constructor", polygon: sq(8, 0, 2, 4)});
  const card = await make({ plan, edit: false }, hass);
  click($(card, "[data-action=ble_reception]"));
  assert.equal($(card, "[data-metric=household]").getAttribute("aria-pressed"), "true");
  assert.ok($(card, "svg").hasAttribute("data-own-tap"), "Ramka must leave household room taps to Floorplan");
  assert.equal($(card, "[data-window=hour]").getAttribute("aria-pressed"), "true");
  const colors = () => [...card.shadowRoot.querySelectorAll(".ble-household linearGradient stop")]
    .map((item) => item.getAttribute("stop-color"));
  assert.deepEqual(colors(), ["#347aca", "#347aca", "#cb694f", "#cb694f"]);
  assert.match($(card, ".ble-household [data-household-area=living_room]").getAttribute("fill"), /^url\(#/);
  assert.ok($(card, ".ble-household .no-sensor[data-area=kitchen]"));
  assert.ok($(card, ".ble-household .no-sensor[data-area=constructor]"));
  assert.match($(card, ".household-legend").textContent, /Alex.*Sam.*Guest/s);
  const [x, y] = clientAt(card, 2, 2);
  pointer($(card, "svg"), "pointerdown", x, y);
  pointer($(card, "svg"), "pointerup", x, y);
  assert.match($(card, ".household-room").textContent, /Alex.*20.*67.*Sam.*10.*33/s);
  click($(card, "[data-window=day]"));
  assert.match($(card, ".household-room").textContent, /Alex.*80.*62.*Sam.*50.*38/s);
  click($(card, "[data-metric=counts]"));
  assert.ok(!$(card, "svg").hasAttribute("data-own-tap"), "per-watch diagnostics keep the host's page tap behaviour");
  assert.equal($(card, "[data-ble-area=living_room]").textContent, "5");
  card.remove();
});

test("maps: with several layers shown the bar says to show one alone; one alone offers its maps", async () => {
  window.localStorage.clear();
  const plan = planOf([pt("d_climate", 1, 1), pt("d_dimmer", 2, 1)]);
  const card = await make({ plan }, mapsHass());
  await settle();
  assert.equal(card.shadowRoot.querySelectorAll(".bar [data-action=map]").length, 0);
  assert.equal($(card, ".bar .map-hint").textContent, EN("card.floorplan.maps.one_layer"));
  const fixed = await make({ plan, layers: ["climate"] }, mapsHass());
  await settle();
  assert.equal($(fixed, ".bar .map-hint"), null);
  assert.ok(fixed.shadowRoot.querySelectorAll(".bar [data-action=map]").length > 0);
  window.localStorage.clear();
});

test("sound maps: a space with an audio sensor shows through to the field's canvas; other rooms are hatched", async () => {
  window.localStorage.clear();
  const hass = mapsHass();
  hass.entities["sensor.board_spectrum"] = { entity_id: "sensor.board_spectrum", device_id: "d_audio" };
  hass.states["sensor.board_spectrum"] = { state: Array(31).fill("-50").join(","), attributes: {} };
  hass.devices.d_audio = { id: "d_audio", name: "Audio sensor" };
  const point = { ...pt("d_audio", 2, 1), category: "media" };
  const plan = planOf([point]);
  plan.floors[0].speakers = [{ x: 1.5, y: 0.5 }, { x: 3.5, y: 0.5 }];
  const card = await make({ plan, layers: ["media"] }, hass);
  await settle();
  const chips = [...card.shadowRoot.querySelectorAll(".bar [data-action=map]")].map((b) => b.getAttribute("data-map"));
  assert.deepEqual(chips, ["spl", "loudness", "effect", "bass", "band", "tone", "live"]);
  assert.ok($(card, 'polygon.room.sounding[data-area="living_room"]'), "the living room lets the field through");
  assert.equal($(card, 'polygon.room.sounding[data-area="kitchen"]'), null);
  assert.equal(card.shadowRoot.querySelectorAll(".heat.sound .no-sensor").length, 1, "the kitchen is hatched");
  assert.equal(card.shadowRoot.querySelectorAll(".heat.sound .speaker").length, 2);
  assert.equal(card.shadowRoot.querySelectorAll(".heat image").length, 0, "no SVG image per frame");
  window.localStorage.clear();
});

// ---- Amendment 8: every sensor of the space, the Band map, markers and legend ---------------------

// Audio-sensor boards (fictional): a spectrum each, flat at its dBFS, reported just now.
function audioHass(boards) {
  const hass = mapsHass();
  for (const [id, dB] of boards) {
    hass.entities[`sensor.${id}_spectrum`] = { entity_id: `sensor.${id}_spectrum`, device_id: `d_${id}` };
    hass.states[`sensor.${id}_spectrum`] = { state: Array.from({ length: 31 }, (_, b) => dB - (b % 5)).join(","), attributes: {},
      last_updated: new Date().toISOString() };
    hass.devices[`d_${id}`] = { id: `d_${id}`, name: `Board ${id}` };
  }
  return hass;
}
const audioPt = (id, x, y) => ({ ...pt(`d_${id}`, x, y), category: "media" });
const TWO_SPEAKERS = [{ x: 1.5, y: 0.5 }, { x: 3.5, y: 0.5 }];
// A frame without a browser: a stub 2D context lets it through (a test DOM has none).
function frameOf(card, cls = "spl") {
  const noop = () => {};
  card._soundLayer.getContext = () => ({ setTransform: noop, clearRect: noop, save: noop, restore: noop, clip: noop, drawImage: noop });
  card._soundReadings();
  card._paintSound(SOUND[cls], cls);
}

test("sound maps: a frame paints each sensor's zone; silence leaves no colour", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3)]);
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50], ["b", -44]]));
  await settle();
  click($(card, '.bar [data-map="spl"]'));
  await settle();
  frameOf(card, "spl");
  const [room] = card._sound.rooms;
  assert.equal(room.energies.filter(Boolean).length, 2, "both sensors drawn");
  const inside = [...room.blend.value].filter((v, k) => room.grid.inside[k]);
  assert.ok(inside.every(Number.isFinite));
  assert.ok(Math.max(...inside) - Math.min(...inside) > 5, "each zone its sensor's level, 6 dB apart");
  // Silence: no level, transparent cells, never a colour from NaN.
  room.targets = room.targets.map(() => new Float64Array(31));
  card._paintSound(SOUND.spl, "spl");
  assert.ok([...room.blend.value].every(Number.isNaN));
  for (let k = 0; k < room.blend.value.length; k++) assert.equal(room.image.data[k * 4 + 3], 0);
  window.localStorage.clear();
});

test("sound maps: every placed audio sensor of an open space feeds one field", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3), audioPt("c", 7, 3)]);
  plan.floors[0].speakers = TWO_SPEAKERS;
  plan.floors[0].open_spaces = [["living_room", "kitchen"]];
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50], ["b", -44], ["c", -47]]));
  await settle();
  frameOf(card);
  assert.equal(card._sound.rooms.length, 1, "one field");
  const [room] = card._sound.rooms;
  assert.deepEqual(room.sensors.map((s) => s.spectrum), ["sensor.a_spectrum", "sensor.b_spectrum", "sensor.c_spectrum"]);
  assert.equal(room.grid.ns, 3, "the zones of 3 sensors");
  assert.equal(room.energies.filter(Boolean).length, 3);
  assert.equal(card.shadowRoot.querySelectorAll('polygon.room.sounding').length, 2);
  window.localStorage.clear();
});

test("sound maps: a sensor outside the space is not in its fit", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3), audioPt("c", 7, 3), audioPt("d", 20, 20)]);
  plan.floors[0].speakers = TWO_SPEAKERS;
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50], ["b", -44], ["c", -47], ["d", -40]]));
  await settle();
  frameOf(card);
  const living = card._sound.rooms.find((r) => r.indices.includes(0));
  assert.deepEqual(living.sensors.map((s) => s.spectrum), ["sensor.a_spectrum", "sensor.b_spectrum"]);
  assert.equal(living.grid.ns, 2);
  assert.ok(!card._sound.rooms.some((r) => r.sensors.some((s) => s.spectrum === "sensor.d_spectrum")), "off the plan's rooms: no space");
  // A board that left the plan takes its 10 s window with it.
  assert.ok(card._soundWindows.has("sensor.c_spectrum"));
  card.setConfig({ plan: planOf([audioPt("a", 1, 3), audioPt("b", 4, 3)]), layers: ["media"] });
  await settle();
  frameOf(card);
  assert.deepEqual([...card._soundWindows.keys()].sort(), ["sensor.a_spectrum", "sensor.b_spectrum"]);
  window.localStorage.clear();
});

test("sound maps: zones need no speakers: the field is drawn, the kitchen hatched", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3)]);
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50], ["b", -44]]));
  await settle();
  frameOf(card);
  const [room] = card._sound.rooms;
  assert.ok(room.grid);
  assert.equal(card._soundLayer.hidden, false, "a canvas field");
  assert.ok($(card, "polygon.room.sounding"));
  assert.equal(card.shadowRoot.querySelectorAll(".heat.sound .no-sensor").length, 1, "only the kitchen is hatched");
  assert.ok(!$(card, ".bar .legend").textContent.includes(EN("card.floorplan.maps.place_speakers")));
  assert.match(lines(card, "d_a")[0][0], /^\d+ dB$/, "the reading alone");
  window.localStorage.clear();
});
test("sound maps: Live follows the last second, on every sound map, remembered", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3)]);
  plan.floors[0].speakers = TWO_SPEAKERS;
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50]]));
  await settle();
  const live = $(card, ".bar [data-action=live]");
  assert.ok(live, "a Live chip on the sound maps");
  assert.equal(live.textContent, EN("card.floorplan.maps.live"));
  assert.equal(live.getAttribute("aria-pressed"), "false", "steady by default");
  card._soundReadings();
  assert.equal([...card._soundWindows.values()][0].windowMs, 10000);
  click(live);
  await settle();
  assert.equal($(card, ".bar [data-action=live]").getAttribute("aria-pressed"), "true");
  card._soundReadings();
  assert.equal([...card._soundWindows.values()][0].windowMs, 1000);
  click($(card, '.bar [data-map="band"]'));
  await settle();
  assert.ok($(card, ".bar [data-action=live]"), "also on the Band map");
  const again = await make({ plan, layers: ["media"] }, audioHass([["a", -50]]));
  await settle();
  assert.equal($(again, ".bar [data-action=live]").getAttribute("aria-pressed"), "true", "the browser remembers Live");
  window.localStorage.clear();
});

test("sound maps: the Band map offers ten octaves, 125 Hz by default, remembered", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3)]);
  plan.floors[0].speakers = TWO_SPEAKERS;
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50]]));
  await settle();
  assert.equal($(card, ".bar [data-action=octave]"), null, "only on the Band map");
  click($(card, '.bar [data-map="band"]'));
  await settle();
  const chips = [...card.shadowRoot.querySelectorAll(".bar [data-action=octave]")];
  assert.deepEqual(chips.map((c) => c.textContent),
    ["31.5 Hz", "63 Hz", "125 Hz", "250 Hz", "500 Hz", "1 kHz", "2 kHz", "4 kHz", "8 kHz", "16 kHz"]);
  assert.equal($(card, '.bar [data-octave="2"]').getAttribute("aria-pressed"), "true");
  assert.equal($(card, ".bar .legend").textContent.includes("+10 dB"), true);
  click($(card, '.bar [data-octave="1"]'));
  await settle();
  assert.equal($(card, '.bar [data-octave="1"]').getAttribute("aria-pressed"), "true");
  const again = await make({ plan, layers: ["media"] }, audioHass([["a", -50]]));
  await settle();
  assert.equal($(again, '.bar [data-octave="1"]').getAttribute("aria-pressed"), "true", "the browser remembers the octave");
  const de = await make({ plan, layers: ["media"] }, audioHass([["a", -50]]));
  de.hass = { ...de._hass, language: "de", locale: { language: "de" } };
  await settle();
  assert.equal($(de, '.bar [data-octave="0"]').textContent, "31,5 Hz");
  window.localStorage.clear();
});

test("sound maps: the Tone map colours the field by bass, mids and treble", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3)]);
  plan.floors[0].speakers = TWO_SPEAKERS;
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50], ["b", -44]]));
  await settle();
  const chip = $(card, '.bar [data-map="tone"]');
  assert.ok(chip, "a Tone chip among the sound maps");
  assert.equal(chip.textContent, EN("card.floorplan.maps.tone"));
  click(chip);
  await settle();
  const keys = [...card.shadowRoot.querySelectorAll(".bar .legend .tone-key")].map((n) => n.textContent);
  assert.deepEqual(keys, ["tone_bass", "tone_mids", "tone_treble"].map((k) => EN(`card.floorplan.maps.${k}`)));
  frameOf(card, "tone");
  const [room] = card._sound.rooms;
  assert.ok(room.image.data.some((v, i) => i % 4 === 3 && v > 0), "a field is painted");
  assert.match(lines(card, "d_a")[0][0], /^\d+ dB/, "the markers show the level");
  window.localStorage.clear();
});

test("a marker's value carries its halo width scaled to the zoom", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3)]);
  plan.floors[0].speakers = TWO_SPEAKERS;
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50]]));
  await settle();
  frameOf(card, "spl");
  card._render();
  await settle();
  const text = markerOf(card, "d_a").querySelector("text.value");
  const size = Number(text.getAttribute("font-size"));
  assert.ok(Math.abs(Number(text.getAttribute("stroke-width")) - (3 * size) / 13) < 1e-6);
  window.localStorage.clear();
});

test("sound maps: each audio sensor carries ten live octave bars", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3)]);
  plan.floors[0].speakers = TWO_SPEAKERS;
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50], ["b", -30]]));
  await settle();
  frameOf(card, "spl");
  const bars = (key) => [...markerOf(card, key).querySelectorAll("g.bars rect.bar")].map((r) => Number(r.getAttribute("height")));
  assert.equal(bars("d_a").length, 10);
  assert.ok(bars("d_a").every((v) => v >= 0));
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  assert.ok(sum(bars("d_b")) > sum(bars("d_a")), "the louder board has taller bars on the same scale");
  card._render();
  await settle();
  assert.equal(bars("d_b").length, 10, "kept through a re-render");
  assert.ok(sum(bars("d_b")) > sum(bars("d_a")));
  window.localStorage.clear();
});

test("sound maps: the legend says estimated while a board is uncalibrated, nothing about a model", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3), audioPt("c", 2.5, 1.5)]);
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50], ["b", -45], ["c", -47]]));
  await settle();
  click($(card, '.bar [data-map="band"]'));
  await settle();
  frameOf(card, "band");
  assert.equal($(card, ".bar .legend .live").textContent, EN("card.floorplan.maps.estimated"));
  window.localStorage.clear();
});
test("sound maps: a sensor's marker shows its reading; a stale one is greyed without", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3), audioPt("c", 2.5, 1.5)]);
  plan.floors[0].speakers = TWO_SPEAKERS;
  const hass = audioHass([["a", -50], ["b", -40], ["c", -47]]);
  const card = await make({ plan, layers: ["media"] }, hass);
  await settle();
  frameOf(card);
  const [room] = card._sound.rooms;
  const i = room.sensors.findIndex((s) => s.spectrum === "sensor.b_spectrum");
  const level = Math.round(sensorLevel(room.energies[i], SOUND.spl.weights));
  const want = `${level} dB`;
  assert.equal($(card, 'g.marker[data-key="d_b"] text.value').textContent, want);
  // The marker drawn again (another render) keeps it.
  card._render();
  assert.equal($(card, 'g.marker[data-key="d_b"] text.value').textContent, want);
  // A board gone quiet for longer than 5 s leaves the fit: greyed, no reading.
  hass.states["sensor.b_spectrum"] = { ...hass.states["sensor.b_spectrum"], last_updated: new Date(Date.now() - 60000).toISOString() };
  frameOf(card);
  const b = $(card, 'g.marker[data-key="d_b"]');
  assert.ok(b.classList.contains("off-fit"));
  assert.equal(b.querySelector("text.value")?.textContent ?? "", "");
  window.localStorage.clear();
});

test("sound maps: a media layer without an audio sensor offers no map and hatches no room", async () => {
  window.localStorage.clear();
  const hass = categoryHass();
  hass.devices.d_player = { id: "d_player", name: "Player", area_id: "living_room" };
  hass.entities["media_player.player"] = { entity_id: "media_player.player", device_id: "d_player", platform: "cast" };
  hass.states["media_player.player"] = { state: "idle", attributes: {} };
  const plan = planOf([pt("d_player", 2, 1)]);
  plan.floors[0].speakers = TWO_SPEAKERS;
  const card = await make({ plan, layers: ["media"] }, hass);
  await settle();
  assert.equal(card.shadowRoot.querySelectorAll(".bar [data-action=map]").length, 0, "no map chips");
  assert.equal(card.shadowRoot.querySelectorAll(".no-sensor").length, 0, "no room hatched");
  assert.equal(card._mapLayer(), null);
  // Several layers shown, media among them: no hint to show one alone for maps it has not.
  const all = await make({ plan }, hass);
  await settle();
  assert.equal($(all, ".bar .map-hint"), null);
  window.localStorage.clear();
});

test("sound maps: every board at its floor (−120 dBFS) is silence: no level, no colour", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3)]);
  plan.floors[0].speakers = TWO_SPEAKERS;
  const hass = audioHass([["a", -50], ["b", -44]]);
  for (const id of ["a", "b"]) hass.states[`sensor.${id}_spectrum`].state = Array(31).fill("-120.0").join(",");
  const card = await make({ plan, layers: ["media"] }, hass);
  await settle();
  for (const cls of ["spl", "effect"]) {
    click($(card, `.bar [data-map="${cls}"]`));
    await settle();
    frameOf(card, cls);
    const [room] = card._sound.rooms;
    assert.ok($(card, ".bar .legend .live").textContent.includes(EN("card.floorplan.maps.no_level")), cls);
    assert.ok([...room.blend.value].every(Number.isNaN), `${cls}: NaN cells`);
  }
  window.localStorage.clear();
});

test("sound maps: the markers' labels are laid out with their reading once it is known", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3)]);
  plan.floors[0].speakers = TWO_SPEAKERS;
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50], ["b", -44]]));
  await settle();
  const laid = [];
  const lines = card._lines.bind(card);
  card._lines = (p) => {
    const out = lines(p);
    if (p.device_id === "d_b") laid.push(out.map((l) => l.text).join("|"));
    return out;
  };
  frameOf(card);
  assert.match(laid.at(-1) ?? "", /^\d+ dB/, "a layout ran with the reading");
  const before = laid.length;
  frameOf(card);
  assert.equal(laid.length, before, "a frame with the same text lays nothing out again");
  window.localStorage.clear();
});

test("maps: the one-layer hint leaves out the radio layer with wifi false", async () => {
  window.localStorage.clear();
  const plan = planOf([pt("d_mesh", 6.5, 2), { ...pt("d_dimmer", 2, 1), category: "security" }]);
  const on = await make({ plan }, categoryHass());
  await settle();
  assert.ok($(on, ".bar .map-hint"), "radio has maps");
  const off = await make({ plan, wifi: false }, categoryHass());
  await settle();
  assert.equal($(off, ".bar .map-hint"), null);
  window.localStorage.clear();
});

test("the card's layers stay inside it: the body isolates its stacking", () => {
  assert.match(STYLE, /\.body \{[^}]*isolation: isolate/);
});

// ---- Amendment 10: a host fixes the sound map, its octave and Live ---------------------------------

async function hostCard(extra) {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3)]);
  const hass = audioHass([["a", -50]]);
  const card = await make({ plan, layers: ["media"], ...extra }, hass);
  await settle();
  return { card, plan, hass };
}
const storedKeys = () => Object.keys(window.localStorage).filter((k) => /floorplan\.(map|octave|sound_live)$/.test(k));

test("host: sound_map fixes the map and hides the map buttons, the octaves and Live", async () => {
  const { card } = await hostCard({ sound_map: "tone" });
  assert.equal(card._map().cls, "tone");
  assert.equal($(card, ".bar [data-action=map]"), null);
  assert.equal($(card, ".bar [data-action=live]"), null);
  assert.equal($(card, ".bar [data-action=octave]"), null);
  assert.ok($(card, ".bar .legend"), "the legend stays");
  window.localStorage.clear();
});

test("host: an unknown sound_map falls back to the stored choice and the buttons", async () => {
  const { card } = await hostCard({ sound_map: "wave" });
  assert.equal(card._map().cls, "spl");
  assert.ok($(card, ".bar [data-action=map]"));
  window.localStorage.clear();
});

test("host: sound_octave sets the Band map's octave; one not of the ten is ignored", async () => {
  const { card } = await hostCard({ sound_map: "band", sound_octave: 63 });
  assert.equal(card._octave, 1);
  const other = (await hostCard({ sound_map: "band", sound_octave: 70 })).card;
  assert.equal(other._octave, 2, "125 Hz, the default");
  window.localStorage.clear();
});

test("host: sound_live sets the window", async () => {
  const { card } = await hostCard({ sound_map: "spl", sound_live: true });
  card._soundReadings();
  assert.equal([...card._soundWindows.values()][0].windowMs, 1000);
  window.localStorage.clear();
});

test("host: a second setConfig with another map keeps the plan and writes nothing to the browser", async () => {
  const { card, plan, hass } = await hostCard({ sound_map: "effect" });
  const calls = hass.calls.length;
  card.setConfig({ plan, layers: ["media"], sound_map: "bass", sound_octave: 250, sound_live: true });
  await settle();
  assert.equal(card._status, "ready", "no reload");
  assert.equal(hass.calls.length, calls, "nothing fetched again");
  assert.equal(card._map().cls, "bass");
  assert.equal(card._octave, 3);
  assert.equal(card._live, true);
  assert.deepEqual(storedKeys(), [], "the host's choice is not the browser's");
  window.localStorage.clear();
});

test("host: the card class names the keys a host may set", () => {
  assert.deepEqual(customElements.get("floorplan-card").soundKeys, ["sound_map", "sound_octave", "sound_live", "theme", "sound_colors",
    "sound_modes_look", "sound_modes_height", "sound_modes_fmax", "sound_modes_beat", "display_lag_ms", "legend"]);
});

test("modes: the beat pulse reads the feed's rhythm, off by default (SPEC-085 §8)", () => {
  const card = document.createElement("floorplan-card");
  card.setConfig({ sound_map: "modes" });
  assert.equal(card._modesOptions().beat, false);
  card.setConfig({ sound_map: "modes", sound_modes_beat: true, display_lag_ms: 40 });
  assert.equal(card._modesOptions().beat, true);
  assert.equal(card._modesOptions().lagMs, 40);
  card.live_source = { status: () => "live", latest: () => null,
    rhythm: () => ({ state: "locked", bpm: 120, periodMs: 500, nextBeatAt: 1000, beatIndex: 4 }) };
  assert.ok(Math.abs(card._modesBeat(500, 0, false) - 0.08) < 1e-9);
  assert.equal(card._modesBeat(500, 0, true), 0);
  card.live_source = { status: () => "live", latest: () => null };   // a relay without the analysis
  assert.equal(card._modesBeat(500, 0, false), 0);
});

// ---- Amendment 11: the Live map -------------------------------------------------------------------

test("live: the map has no scale and no Live chip; its legend names it", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 1, 3)]);
  plan.floors[0].speakers = [{ x: 1, y: 0.5 }, { x: 3, y: 0.5 }];
  const card = await make({ plan, layers: ["media"] }, audioHass([["a", -50]]));
  await settle();
  card.shadowRoot.querySelector('.bar [data-action=map][data-map="live"]').click();
  await settle();
  assert.equal(card._map().cls, "live");
  assert.equal($(card, ".bar [data-action=live]"), null, "the 1 s window means nothing here");
  assert.equal($(card, ".bar .legend .scale"), null);
  assert.ok($(card, ".bar .legend .live"));
  window.localStorage.clear();
});

test("live: a space's dots come from its own speakers, every 12 cm, kept for the page", async () => {
  const plan = planOf([audioPt("a", 1, 3)]);
  plan.floors[0].speakers = [{ x: 1, y: 0.5 }, { x: 3, y: 0.5 }];
  const card = await make({ plan, layers: ["media"], sound_map: "live" }, audioHass([["a", -50]]));
  await settle();
  const room = card._sound.rooms[0];
  assert.equal(room.sources.length, 2);
  const live = card._liveRoom(room);
  assert.equal(live.dots.step, 0.12);
  assert.ok(live.dots.n > 100);
  const again = await make({ plan, layers: ["media"], sound_map: "live" }, audioHass([["a", -50]]));
  await settle();
  assert.equal(again._liveRoom(again._sound.rooms[0]).dots, live.dots, "one model per page");
  card._soundReadings();
  assert.ok(room.frames[0].every((v) => Number.isFinite(v)), "the newest frame in dB SPL");
});

test("live: sound_colors sets the scheme over the theme's, without a new plan", async () => {
  const { card, plan, hass } = await hostCard({ sound_map: "live" });
  const calls = hass.calls.length;
  card.setConfig({ plan, layers: ["media"], sound_map: "live", sound_colors: { high: "#ff8800", low: "#203060", fill_alpha: 0.2 } });
  await settle();
  assert.equal(card._status, "ready");
  assert.equal(hass.calls.length, calls);
  const scheme = card._liveScheme();
  assert.deepEqual(scheme.high, [255, 136, 0]);
  assert.deepEqual(scheme.low, [32, 48, 96]);
  assert.equal(scheme.fillAlpha, 0.2);
  assert.equal(card._liveNotes(scheme).length, 33);
  window.localStorage.clear();
});


test("sound maps: a sensor left out by hand gives up its zone, greyed with its reading; the legend counts it", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 0.5, 0.5), audioPt("b", 3.5, 0.5), audioPt("c", 2, 1), audioPt("d", 0.5, 1.5)]);
  const hass = audioHass([["a", -50], ["b", -49], ["c", -48], ["d", -51]]);      // c within 2 dB: only the switch leaves it out
  hass.states["sensor.c_spl_offset"] = { state: "95", attributes: { component: "audio-sensor", spectrum: "sensor.c_spectrum",
    calibrated: "False", left_out: "True" } };
  const card = await make({ plan, layers: ["media"], sound_map: "effect" }, hass);
  await settle();
  frameOf(card, "effect");
  const [room] = card._sound.rooms;
  const ci = room.keys.findIndex((k) => card._soundMarks.get(k)?.out);
  assert.ok(ci >= 0, "c is left out");
  assert.deepEqual([...room.outliers], room.keys.map((_, i) => (i === ci ? 1 : 0)));
  assert.ok(card._soundMarks.get(room.keys[ci]).text, "its reading still shown");
  assert.ok(card._soundLive.includes("left out by hand: 1"));
  window.localStorage.clear();
});

test("sound maps: no sensor is left out by itself, however far off the others", async () => {
  window.localStorage.clear();
  const plan = planOf([audioPt("a", 0.5, 0.5), audioPt("b", 3.5, 0.5), audioPt("c", 2, 1), audioPt("d", 0.5, 1.5)]);
  const card = await make({ plan, layers: ["media"], sound_map: "effect" }, audioHass([["a", -50], ["b", -49], ["c", -30], ["d", -51]]));
  await settle();
  frameOf(card, "effect");
  const [room] = card._sound.rooms;
  assert.deepEqual([...room.outliers], [0, 0, 0, 0]);
  assert.ok(!card._soundLive.includes("left out"));
  window.localStorage.clear();
});

test("sound maps: a dark theme draws the diverging maps' key in berlin", async () => {
  window.localStorage.clear();
  const { BERLIN } = await import("./lib/sound.js");
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3)]);
  const hass = audioHass([["a", -50], ["b", -44]]);
  hass.themes = { darkMode: true };
  const card = await make({ plan, layers: ["media"], sound_map: "effect" }, hass);
  await settle();
  assert.ok($(card, ".bar .legend .scale").getAttribute("style").includes(BERLIN[0]));
  window.localStorage.clear();
});

test("sound maps: a host's theme key overrides the theme's dark mode, and changes without a reload", async () => {
  window.localStorage.clear();
  const { BERLIN } = await import("./lib/sound.js");
  const plan = planOf([audioPt("a", 1, 3), audioPt("b", 4, 3)]);
  const hass = audioHass([["a", -50], ["b", -44]]);
  hass.themes = { darkMode: true };
  const cfg = { plan, layers: ["media"], sound_map: "effect" };
  const card = await make({ ...cfg, theme: "light" }, hass);
  await settle();
  const style = () => $(card, ".bar .legend .scale").getAttribute("style");
  assert.ok(!style().includes(BERLIN[0]), "light: RdBu even on a dark theme");
  assert.ok(customElements.get("floorplan-card").soundKeys.includes("theme"));
  card.setConfig({ ...cfg, theme: "dark" });
  await settle();
  assert.ok(style().includes(BERLIN[0]), "dark: berlin");
  window.localStorage.clear();
});

// ---- SPEC-087: the room's modes (a host's map) ---------------------------------------------------------

// A 2D context that takes every call (a test DOM has none); its canvas makes more like itself, as the
// looks paint through offscreen canvases. `log` collects the images drawn.
function stubCtx(log = []) {
  const noop = () => {};
  const make = () => {
    const canvas = { width: 0, height: 0, ownerDocument: { createElement: () => make().canvas } };
    const ctx = { canvas, setTransform: noop, clearRect: noop, save: noop, restore: noop, clip: noop, beginPath: noop,
      arc: noop, stroke: noop, fill: noop, fillRect: noop, rect: noop, moveTo: noop, lineTo: noop,
      drawImage: (...a) => log.push(a), putImageData: noop, texts: [], fillText(s) { this.texts.push(s); }, arcs: 0,
      createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) };
    ctx.arc = () => { ctx.arcs++; };
    canvas.getContext = () => ctx;
    return ctx;
  };
  return make();
}
const THREE_BOARDS = [["a", 1, 3], ["b", 4, 3], ["c", 2.5, 1]];
// fmax 120 keeps the solver quick in a test; the map is the same.
async function modesCard(extra = {}, { boards = THREE_BOARDS, speakers = TWO_SPEAKERS } = {}) {
  window.localStorage.clear();
  const plan = planOf(boards.map(([id, x, y]) => audioPt(id, x, y)));
  if (speakers) plan.floors[0].speakers = speakers;
  const hass = audioHass(boards.map(([id]) => [id, -40]));
  const card = await make({ plan, layers: ["media"], sound_map: "modes", sound_modes_fmax: 120, ...extra }, hass);
  await settle();
  const log = [];
  const ctx = stubCtx(log);
  card._soundLayer.getContext = () => ctx;
  const events = [];
  card.addEventListener("floorplan-modes", (e) => events.push(e));
  return { card, plan, hass, log, events };
}
// Two frames: the first starts the modes' load, the second paints them once they arrived.
async function modesFrames(card, now = 1000) {
  card._soundReadings();
  card._paintModes(now);
  await card._modesSettled();
  card._soundReadings();
  card._paintModes(now + 200);
  return now + 200;
}
// A type-2 payload (SPEC-082 Amendment 3): every bin `down` dB under -20 dBFS, phase `phase` steps.
function bassView(down = 10, phase = 0, bins = 170) {
  const v = new DataView(new ArrayBuffer(10 + 2 * bins));
  v.setBigUint64(0, 1n, true);
  v.setInt8(8, -20);
  v.setUint8(9, bins);
  for (let i = 0; i < bins; i++) { v.setUint8(10 + i, 2 * down); v.setInt8(10 + bins + i, phase); }
  return v;
}
function fakeFrames() {
  const subs = { 2: new Set(), 3: new Set() };
  let unsubscribed = 0;
  return {
    subs,
    get unsubscribed() { return unsubscribed; },
    subscribe(type, cb) { subs[type].add(cb); return () => { unsubscribed++; subs[type].delete(cb); }; },
    emit(type, frames) { for (const cb of subs[type]) cb(0n, frames); },
  };
}

test("modes: sound_map modes is accepted from a host and not offered among the card's map chips", async () => {
  assert.equal(SOUND.modes.hostOnly, true);
  assert.equal(SOUND.modes.modes, true);
  const { card } = await hostCard({ sound_map: "modes" });
  assert.equal(card._map().cls, "modes");
  assert.equal($(card, ".bar [data-action=map]"), null, "a host's map: no buttons");
  assert.match($(card, ".bar .legend").getAttribute("title"), new RegExp(EN("card.floorplan.maps.modes")));
  const own = (await hostCard({})).card;
  const chips = [...own.shadowRoot.querySelectorAll(".bar [data-action=map]")].map((b) => b.getAttribute("data-map"));
  assert.ok(chips.length > 0 && !chips.includes("modes"), chips.join());
  window.localStorage.clear();
});

test("modes: soundKeys includes the three modes keys", () => {
  const keys = customElements.get("floorplan-card").soundKeys;
  for (const k of ["sound_modes_look", "sound_modes_height", "sound_modes_fmax"]) assert.ok(keys.includes(k), k);
});

test("modes: an unknown look paints relief, water without WebGL too; fmax 400 is clamped to 300", async () => {
  const { card, log } = await modesCard({ sound_modes_look: "lava" });
  await modesFrames(card);
  const st = [...card._modes.values()][0];
  assert.equal(st.look, "relief");
  assert.ok(log.length > 0, "the field was drawn");
  card.setConfig({ ...card._given, sound_modes_look: "water" });
  card._paintModes(5000);
  assert.equal([...card._modes.values()][0].look, "relief", "a test DOM has no WebGL");
  card.setConfig({ ...card._given, sound_modes_fmax: 400 });
  assert.equal(card._modesOptions().fMax, 300);
  card.setConfig({ ...card._given, sound_modes_fmax: 50 });
  assert.equal(card._modesOptions().fMax, 100);
  card.setConfig({ ...card._given, sound_modes_fmax: undefined, sound_modes_height: undefined });
  assert.deepEqual(card._modesOptions(), { look: "water", fMax: 250, height: 1, beat: false, lagMs: 0 });
  card.remove();
});

test("modes: with a fake FrameSource the event says source fine; without, thirds and note null", async () => {
  const { card, events } = await modesCard();
  // One clock for the frames and the fits' stamps (the card's _modesNow), so the test passes alone or
  // after others and the fit's staleness is checked for real.
  let t = await modesFrames(card);
  card._modesNow = () => t;
  const last = () => events.at(-1).detail;
  assert.ok(events.length > 0);
  assert.equal(events[0].bubbles, true);
  assert.equal(events[0].composed, true);
  assert.deepEqual(Object.keys(last()).sort(), ["lead", "poorFit", "quietLines", "source", "ticks", "top"]);
  assert.equal(last().source, "thirds");
  assert.equal(last().lead.note, null, "thirds never name a note");
  assert.ok(THIRD_CENTRES.includes(last().lead.third), String(last().lead.third));
  assert.deepEqual(Object.keys(last().lead).sort(), ["decay", "decaySource", "f", "index", "left", "note", "since", "third"]);
  assert.equal(last().lead.decaySource, "estimated");
  assert.equal(last().ticks.length, [...card._modes.values()][0].room.modes.length);
  // Each tick carries its tone's index (from 1, as lead.index): a host finds the lead by it, since two
  // tones of a symmetric room can share one f.
  assert.deepEqual(last().ticks.map((x) => x.index), last().ticks.map((_, j) => j + 1));
  assert.equal(last().ticks[last().lead.index - 1].f, last().lead.f);
  assert.equal(last().poorFit, false);
  assert.match($(card, ".bar .legend .live").textContent, /bass around \d+ Hz/);

  const frames = fakeFrames();
  card.frame_source = frames;
  assert.equal(frames.subs[2].size, 1);
  const three = () => new Map(THREE_BOARDS.map(([id]) => [`d_${id}`, bassView()]));
  frames.emit(2, three());
  t += 200;
  card._paintModes(t);
  assert.equal(last().source, "fine");
  assert.match(last().lead.note, /^[A-H]/);
  assert.ok(Number.isInteger(last().lead.index) && last().lead.index >= 1);
  assert.equal(typeof last().poorFit, "boolean");
  // A fit older than a second is gone: thirds until the next window.
  t += 1200;
  card._paintModes(t);
  assert.equal(last().source, "thirds", "a stale fit falls back to thirds");
  frames.emit(2, three());
  t += 200;
  card._paintModes(t);
  assert.equal(last().source, "fine", "a fresh window fits again");
  // Two boards in a window: thirds again for that window.
  frames.emit(2, new Map([["d_a", bassView()], ["d_b", bassView()]]));
  t += 200;
  card._paintModes(t);
  assert.equal(last().source, "thirds");
  card.frame_source = null;
  assert.equal(frames.unsubscribed, 2, "types 2 and 3 let go");
  card.remove();
});

test("modes: a plan without speakers paints and emits without NaN", async () => {
  const { card, events, log } = await modesCard({}, { speakers: null });
  await modesFrames(card);
  const st = [...card._modes.values()][0];
  assert.equal(st.room.modes.length > 0, true);
  assert.ok(st.room.modes.every((m) => m.couple === 1));
  assert.ok(log.length > 0);
  const d = events.at(-1).detail;
  const nums = [d.lead.f, d.lead.third, d.lead.index, d.lead.decay, d.lead.left, ...d.ticks.flatMap((x) => [x.f, x.amp])];
  assert.ok(nums.every(Number.isFinite), "no NaN in the event");
  assert.ok(d.lead.left >= 0);
  assert.ok([...st.raster.P].every(Number.isFinite), "no NaN in the field");
  card.remove();
});

test("modes: at most 10 events a second; reduced motion paints relief at most once a second", async () => {
  const { card, events, log } = await modesCard({ sound_modes_look: "wind" });
  let t = await modesFrames(card);
  const before = events.length;
  for (let i = 0; i < 30; i++) card._paintModes((t += 1000 / 30));
  assert.ok(events.length - before <= 10, `${events.length - before} events in a second`);
  assert.equal([...card._modes.values()][0].look, "wind");
  globalThis.matchMedia = () => ({ matches: true });
  try {
    card._paintModes((t += 1000));
    assert.equal([...card._modes.values()][0].look, "relief");
    const drawn = log.length;
    card._paintModes(t + 500);
    assert.equal(log.length, drawn, "not again within a second");
    card._paintModes(t + 1001);
    assert.ok(log.length > drawn);
  } finally {
    delete globalThis.matchMedia;
  }
  card.remove();
});

test("modes: a new space aborts the old load; leaving the page aborts the rest", async () => {
  const { card } = await modesCard();
  card._soundReadings();
  card._paintModes(1000);
  const [first] = card._modes.values();
  card.setConfig({ ...card._given, sound_modes_fmax: 110 });
  card._paintModes(2000);
  assert.equal(first.ctl.signal.aborted, true, "the old key's load is dropped");
  assert.equal(card._modes.size, 1);
  const [second] = card._modes.values();
  assert.notEqual(second, first);
  card.remove();
  assert.equal(second.ctl.signal.aborted, true);
  assert.equal(card._modes.size, 0);
  await first.promise.catch(() => {});
});

test("modes: decays from each board's reverberation bands sensor, then the type-3 events, are measured", async () => {
  const { card, hass, events } = await modesCard();
  // SPEC-082: the eleven octaves 16 Hz–16 kHz as compact JSON in the state; 63 Hz is index 2.
  hass.entities["sensor.a_reverberation_bands"] = { entity_id: "sensor.a_reverberation_bands", device_id: "d_a" };
  hass.states["sensor.a_reverberation_bands"] = { state: JSON.stringify({
    t20: [null, null, 0.9, null, null, null, null, null, null, null, null],
    edt: [null, null, 0.8, null, null, null, null, null, null, null, null],
    n: [0, 0, 12, 0, 0, 0, 0, 0, 0, 0, 0] }), attributes: {} };
  let t = await modesFrames(card);
  const st = [...card._modes.values()][0];
  const in63 = st.room.modes.filter((m) => m.f >= 63 / Math.SQRT2 && m.f < 63 * Math.SQRT2);
  assert.ok(in63.length > 0);
  assert.ok(in63.every((m) => m.decay === 0.9 && m.decaySource === "measured"));
  assert.ok(st.room.modes.filter((m) => m.f >= 63 * Math.SQRT2).every((m) => m.decaySource === "estimated"));
  const frames = fakeFrames();
  card.frame_source = frames;
  const v = new DataView(new ArrayBuffer(16));
  v.setUint8(0, 0); v.setUint8(1, 2); v.setUint16(10, 700, true); v.setUint16(12, 600, true); v.setUint8(14, 250); v.setUint8(15, 30);
  frames.emit(3, new Map([["d_b", v]]));
  card._paintModes((t += 200));
  assert.ok(in63.every((m) => m.decay === 0.6), "the boards' own events over the sensor's median");
  assert.ok(["estimated", "measured"].includes(events.at(-1).detail.lead.decaySource));
  card.remove();
});

test("legend: false: a host's fixed map shows no legend (the media screen's panel says it in large type)", async () => {
  // wifi: false as the media screen sets it: the walls' key is another legend, not the map's.
  const { card } = await hostCard({ sound_map: "modes", legend: false, wifi: false });
  assert.equal($(card, ".bar .legend"), null);
  const own = (await hostCard({ sound_map: "modes", wifi: false })).card;
  assert.ok($(own, ".bar .legend .live"), "by default a host's fixed map keeps its legend");
  window.localStorage.clear();
});

test("modes: the legend names the lead's note with the fine fit, in the home's decimals", async () => {
  const { card, hass } = await modesCard();
  hass.language = "pl";
  hass.locale = { language: "pl" };
  const t = await modesFrames(card);
  assert.match($(card, ".bar .legend .live").textContent, /^bas około \d+ Hz$/);
  const frames = fakeFrames();
  card.frame_source = frames;
  frames.emit(2, new Map(THREE_BOARDS.map(([id]) => [`d_${id}`, bassView()])));
  card._paintModes(t + 200);
  assert.match($(card, ".bar .legend .live").textContent, /^(C|Cis|D|Dis|E|F|Fis|G|Gis|A|B|H)\d · \d+,\d Hz$/);
  card.remove();
});

test("modes: type-3 events before the room has loaded are ignored, not seeded into its medians", async () => {
  const { card } = await modesCard();
  const frames = fakeFrames();
  card.frame_source = frames;
  card._soundReadings();
  card._paintModes(1000);
  const v = new DataView(new ArrayBuffer(16));
  v.setUint8(0, 0); v.setUint8(1, 1); v.setUint16(10, 700, true); v.setUint16(12, 600, true);
  frames.emit(3, new Map([["d_a", v]]));
  const [st] = card._modes.values();
  assert.equal(st.room, null, "still loading");
  assert.equal(st.decays.octaves.size, 0);
  await card._modesSettled();
  card._paintModes(1200);
  assert.ok(st.room.modes.every((m) => m.decaySource === "estimated"));
  card.remove();
});

test("modes: the decays are worked out again only on a new hass or a type-3 event", async () => {
  const { card, hass } = await modesCard();
  let t = await modesFrames(card);
  const [st] = card._modes.values();
  let runs = 0;
  const apply = card._modesMeasured.bind(card);
  card._modesMeasured = (...a) => { runs++; return apply(...a); };
  card._paintModes((t += 100));
  card._paintModes((t += 100));
  assert.equal(runs, 0, "same hass, no event: the last result stands");
  card.hass = { ...hass, states: { ...hass.states } };
  card._paintModes((t += 100));
  assert.equal(runs, 1);
  const frames = fakeFrames();
  card.frame_source = frames;
  const v = new DataView(new ArrayBuffer(16));
  v.setUint8(0, 0); v.setUint8(1, 1); v.setUint16(12, 600, true);
  frames.emit(3, new Map([["d_a", v]]));
  card._paintModes((t += 100));
  assert.equal(runs, 2);
  assert.ok(st.room.modes.some((m) => m.decay === 0.6));
  card.remove();
});

test("modes: water on a lost WebGL context falls back to relief, never touching the context", async () => {
  const { card, log } = await modesCard({ sound_modes_look: "water" });
  const touched = [];
  // A lost context: only isContextLost and its canvas may be asked; any GL call is recorded.
  card._modesGlNow = new Proxy({ isContextLost: () => true, canvas: { width: 0, height: 0 } }, {
    get(target, name) { if (!(name in target)) touched.push(String(name)); return target[name] ?? (() => null); },
  });
  await modesFrames(card);
  assert.deepEqual(touched, [], "paintWater was not reached");
  assert.ok(log.length > 0, "relief drew instead");
  card.remove();
});

// ---- SPEC-087: a host turns the plan (sound_turn: auto), the longer side across ------------------

// A tall space (fictional): two rooms one above the other, 3 m by 7 m, a board in each, the
// speakers at the top wall. Turned a quarter anticlockwise: x' = y, y' = 3 − x.
const tallPlan = (speakers = [{ x: 1.2, y: 0.3 }, { x: 1.8, y: 0.3 }]) => ({ schema: 1, floors: [{ floor_id: "ground",
  rooms: [{ area_id: "living_room", polygon: sq(0, 0, 3, 4) }, { area_id: "kitchen", polygon: sq(0, 4, 3, 3) }],
  points: [audioPt("a", 1, 2), audioPt("b", 2, 5.5)], open_spaces: [["living_room", "kitchen"]], speakers }] });
const viewBoxOf = (card) => $(card, "svg").getAttribute("viewBox").split(" ").map(Number);
const near = (a, b, tol = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

test("turn: sound_turn auto turns a tall space so it runs across, the speakers' wall on the left", async () => {
  window.localStorage.clear();
  const hass = audioHass([["a", -40], ["b", -40]]);
  const plain = await make({ plan: tallPlan(), layers: ["media"], sound_map: "spl" }, hass);
  await settle();
  const [, , w0, h0] = viewBoxOf(plain);
  assert.ok(h0 > w0, "unturned: the plan's own axes, tall");
  const rect0 = $(plain, "rect.speaker");
  assert.deepEqual([+rect0.getAttribute("x"), +rect0.getAttribute("y")], [1.07, 0.17]);
  plain.remove();

  const card = await make({ plan: tallPlan(), layers: ["media"], sound_map: "spl", sound_turn: "auto" }, hass);
  await settle();
  const [, , w, h] = viewBoxOf(card);
  assert.ok(w > h, `turned: the longer side across (${w} × ${h})`);
  // Speaker (1.2, 0.3) → (0.3, 1.8): its 0.26 m cabinet's corner at (0.17, 1.67).
  const speakers = [...card.shadowRoot.querySelectorAll("rect.speaker")].map((r) => [+r.getAttribute("x"), +r.getAttribute("y")]);
  assert.ok(near(speakers[0], [0.17, 1.67], 1e-3), JSON.stringify(speakers));
  assert.ok(speakers.every(([x]) => x < 1), "both speakers at the left edge");
  // The boards' markers where the turn puts them: (1, 2) → (2, 2), (2, 5.5) → (5.5, 1).
  assert.match(markerOf(card, "d_a").getAttribute("transform"), /^translate\(2 2\)$/);
  assert.match(markerOf(card, "d_b").getAttribute("transform"), /^translate\(5\.5 1\)$/);
  assert.deepEqual(card._floor.rooms[1].polygon, [[4, 3], [4, 0], [7, 0], [7, 3]]);
  card.remove();
});

test("turn: text stays upright; names, readings and labels are placed in the turned frame, never rotated", async () => {
  window.localStorage.clear();
  const card = await make({ plan: tallPlan(), layers: ["media"], sound_map: "spl", sound_turn: "auto" }, audioHass([["a", -40], ["b", -40]]));
  await settle();
  const texts = [...card.shadowRoot.querySelectorAll("svg text")];
  assert.ok(texts.length >= 2, "the room names at least");
  for (const node of texts) {
    for (let n = node; n && n.tagName?.toLowerCase() !== "svg"; n = n.parentNode) {
      assert.doesNotMatch(n.getAttribute?.("transform") ?? "", /rotate|matrix/, "no rotated text or group");
    }
  }
  const kitchen = texts.find((x) => x.textContent === "Kitchen");
  assert.ok(+kitchen.getAttribute("x") > 4, "the kitchen's name in the kitchen's turned place, right of the living room");
  card.remove();
});

test("turn: a tap finds the room under it in the turned frame; zoom and fit stay in it", async () => {
  window.localStorage.clear();
  const card = await make({ plan: tallPlan(), layers: ["media"], sound_turn: "auto" }, audioHass([["a", -40], ["b", -40]]));
  await settle();
  const rooms = [];
  card.addEventListener("room-tap", (e) => rooms.push(e.detail.area_id));
  tap(card, 5.5, 1.5);           // turned: the kitchen; the plan's own (5.5, 1.5) is outside both rooms
  tap(card, 1, 1.5);
  assert.deepEqual(rooms, ["kitchen", "living_room"]);
  assert.deepEqual(card._fit(), card._view, "the fitted view is the turned one");
  card.remove();
});

test("turn: the modes raster lines up with the walls; a point inside maps to one pixel in both", async () => {
  window.localStorage.clear();
  const plan = tallPlan();
  const hass = audioHass([["a", -40], ["b", -40], ["c", -40]]);
  plan.floors[0].points.push(audioPt("c", 2, 3));
  const card = await make({ plan, layers: ["media"], sound_map: "modes", sound_modes_fmax: 120, sound_turn: "auto" }, hass);
  await settle();
  const log = [];
  const ctx = stubCtx(log);
  card._soundLayer.getContext = () => ctx;
  await modesFrames(card);
  const st = [...card._modes.values()][0];
  const { grid } = st.room;
  assert.ok(grid.W > grid.H, "the modes were solved on the turned space: wider than tall");
  const raster = st.raster;
  const drawn = log.at(-1);         // relief: the raster's image into the space's rect (device pixels, dpr 1)
  const [, rx, ry, rw, rh] = drawn;
  // The plan point (1, 6) in the kitchen turns to (6, 2).
  const p = [6, 2];
  const svgPx = clientAt(card, ...p);
  const u = Math.floor(((p[0] - grid.x0) / (grid.W * grid.h)) * raster.width);
  const v = Math.floor(((p[1] - grid.y0) / (grid.H * grid.h)) * raster.height);
  assert.equal(raster.inside[v * raster.width + u], 1, "inside the field");
  const rasterPx = [rx + ((u + 0.5) / raster.width) * rw, ry + ((v + 0.5) / raster.height) * rh];
  const pxPerCell = rw / raster.width;
  assert.ok(Math.abs(rasterPx[0] - svgPx[0]) <= pxPerCell && Math.abs(rasterPx[1] - svgPx[1]) <= pxPerCell,
    `svg ${svgPx} raster ${rasterPx}`);
  // Outside the walls nothing: where the plan's own (1, 6) would be unturned is beyond the turned
  // space, outside the raster's image and its grid.
  const [ox, oy] = clientAt(card, 1, 6);
  assert.ok(ox < rx || ox > rx + rw || oy < ry || oy > ry + rh, `(1, 6) unturned at ${ox},${oy} is off the field's image`);
  assert.ok((6 - grid.y0) / (grid.H * grid.h) > 1, "and beyond the grid");
  card.remove();
});

test("turn: without sound_turn, or in a plan with nothing to turn, the card draws the plan's own axes", async () => {
  window.localStorage.clear();
  const card = await make({ plan: planOf([audioPt("a", 1, 3)]), layers: ["media"], sound_turn: "auto" }, audioHass([["a", -40]]));
  await settle();
  assert.equal(card._floor, card._doc.floors[0], "a wide floor without speakers needs no turn: the plan itself");
  card.remove();
});

test("turn: edit mode draws and edits the plan's own axes, and the view is fitted again each way", async () => {
  window.localStorage.clear();
  const hass = audioHass([["a", -40], ["b", -40]]);
  hass.user = { is_admin: true };
  const card = await make({ plan: tallPlan(), layers: ["media"], sound_turn: "auto" }, hass);
  await settle();
  assert.ok(viewBoxOf(card)[2] > viewBoxOf(card)[3]);
  click($(card, "[data-action=edit]"));
  await settle();
  assert.deepEqual(card._floor.rooms[0].polygon, sq(0, 0, 3, 4), "editing: the plan's coordinates");
  assert.ok(viewBoxOf(card)[3] > viewBoxOf(card)[2], "fitted to the unturned plan");
  card.remove();
});

// ---- SPEC-084: the Live map on the relay's live feed ----------------------------------------------

// A fake feed (the relay's client): newest frame per MAC, a global status, a counter of closes.
function fakeFeed(frames = {}, status = "live") {
  const feed = { frames, status: () => feed.state, state: status, closed: 0, close() { feed.closed++; },
    latest: (mac) => feed.frames[mac] ?? null, subscribe: () => () => {} };
  return feed;
}
const frameAt = (dbfs, rxMs, flags = 0) => ({ bands: Float32Array.from({ length: 31 }, () => dbfs), onsets: new Uint8Array(16), flags, ageMs: 20, rxMs });
function liveHass(boards) {
  const hass = audioHass(boards);
  boards.forEach(([id], i) => { hass.devices[`d_${id}`].connections = [["mac", `AA:BB:CC:DD:EE:0${i + 1}`]]; });
  return hass;
}
const liveCard = (extra = {}, boards = [["a", -50]]) => make({ plan: planOf(boards.map(([id], i) => audioPt(id, 1 + 3 * i, 3))), layers: ["media"],
  sound_map: "live", ...extra }, liveHass(boards));

test("live feed: a new frame for a sensor's MAC marks the room fresh without any hass change", async () => {
  const feed = fakeFeed({ "aa:bb:cc:dd:ee:01": frameAt(-30, 1000) });
  const card = await liveCard();
  card.live_source = feed;
  const room = card._sound.rooms[0];
  card._soundReadings();
  room.fresh = false;
  card._soundReadings();
  assert.equal(room.fresh, false, "the same frame twice is not new");
  feed.frames["aa:bb:cc:dd:ee:01"] = frameAt(-25, 1033);
  card._soundReadings();
  assert.equal(room.fresh, true, "a newer frame, no state change");
  const ha = [...card._soundWindows.keys()].length;
  assert.equal(ha, 1);
  // Parity with the HA path: the same offset, so the feed's dBFS lands where HA's would.
  const viaHa = readSensor(card._hass, room.sensors[0]).bands[0] - (-50);
  assert.ok(Math.abs(room.frames[0][0] - (-25 + viaHa)) < 1e-6, "the sensor's offset applies as for the HA state");
  card.remove();
});

test("live feed: flags bit 1 (offsets applied) skips the calibration", async () => {
  const feed = fakeFeed({ "aa:bb:cc:dd:ee:01": frameAt(-25, 1033, 2) });
  const card = await liveCard();
  card.live_source = feed;
  card._soundReadings();
  assert.equal(card._sound.rooms[0].frames[0][0], -25);
  card.remove();
});

test("live feed: a board missing from the feed, or a feed that is down, uses its HA state", async () => {
  const feed = fakeFeed({ "aa:bb:cc:dd:ee:01": frameAt(-20, 1000) }, "live");
  const card = await liveCard({}, [["a", -50], ["b", -44]]);
  card.live_source = feed;
  card._soundReadings();
  const [room] = card._sound.rooms;
  const ha = (i) => readSensor(card._hass, room.sensors[i]).bands[0];
  const fed = room.frames[0][0], missing = room.frames[1][0];
  assert.notEqual(fed, ha(0), "board a follows the feed");
  assert.equal(missing, ha(1), "board b is not in the feed: its HA state");
  feed.state = "down";
  card._soundReadings();
  assert.equal(room.frames[0][0], ha(0), "a down feed: HA for every board");
  card.remove();
});

test("live feed: only the Live map reads it; another sound map stays on HA", async () => {
  const feed = fakeFeed({ "aa:bb:cc:dd:ee:01": frameAt(-20, 1000) });
  const card = await liveCard({ sound_map: "effect" });
  card.live_source = feed;
  card._soundReadings();
  const [room] = card._sound.rooms;
  assert.equal(room.frames[0][0], readSensor(card._hass, room.sensors[0]).bands[0]);
  card.remove();
});

test("live feed: live_source wins and the card opens nothing; live_feed opens one socket and closes it", async () => {
  const feed = fakeFeed();
  const urls = [];
  const importer = async (url) => { urls.push(url); return { openLiveFeed: async (base) => { urls.push(base); return feed; } }; };
  const host = fakeFeed();
  const hosted = document.createElement("floorplan-card");
  hosted._importer = importer;
  document.body.appendChild(hosted);
  hosted.live_source = host;
  hosted.setConfig({ plan: planOf([]), layers: ["media"], sound_map: "live", live_feed: "http://relay.test:8124/" });
  await settle();
  assert.deepEqual(urls, [], "a host's feed: nothing opened");
  hosted.remove();

  const own = document.createElement("floorplan-card");
  own._importer = importer;
  document.body.appendChild(own);
  own.setConfig({ plan: planOf([]), layers: ["media"], sound_map: "live", live_feed: "http://relay.test:8124/" });
  await settle();
  assert.deepEqual(urls, ["http://relay.test:8124/client.js", "http://relay.test:8124"]);
  assert.equal(own._liveFeed(), feed);
  own.live_source = host;
  assert.equal(own._liveFeed(), host, "the host's wins over the card's own");
  own.remove();
  assert.equal(feed.closed, 1, "closed on disconnect");
  own.live_source = null;
  document.body.appendChild(own);
  await settle();
  assert.equal(urls.length, 4, "reopened on re-attach");
  own.remove();
});

test("live feed: a feed that arrives after a disconnect is closed; a failed import leaves HA", async () => {
  const feed = fakeFeed();
  let release;
  const own = document.createElement("floorplan-card");
  own._importer = async () => ({ openLiveFeed: () => new Promise((r) => { release = () => r(feed); }) });
  document.body.appendChild(own);
  own.setConfig({ plan: planOf([]), layers: ["media"], sound_map: "live", live_feed: "http://relay.test:8124" });
  await settle();
  own.remove();
  release();
  await settle();
  assert.equal(feed.closed, 1);
  assert.equal(own._liveFeed(), null);
  const warn = console.warn; const warned = [];
  console.warn = (...a) => warned.push(a);
  const bad = document.createElement("floorplan-card");
  bad._importer = async () => { throw new Error("no relay"); };
  document.body.appendChild(bad);
  bad.setConfig({ plan: planOf([]), layers: ["media"], sound_map: "live", live_feed: "http://relay.test:8124" });
  await settle();
  console.warn = warn;
  assert.equal(warned.length, 1);
  assert.equal(bad._liveFeed(), null);
  bad.remove();
});

test("live feed: the Live map paints at the 30 fps gate alone, other sound maps at 25 fps", async () => {
  const raf = globalThis.requestAnimationFrame, caf = globalThis.cancelAnimationFrame;
  let step = null;
  globalThis.requestAnimationFrame = (fn) => { step = fn; return 1; };
  globalThis.cancelAnimationFrame = () => {};
  try {
    for (const [map, painted] of [["live", 4], ["effect", 2]]) {
      const card = await liveCard({ sound_map: map });
      card._soundFrame = null;
      let n = 0;
      card._paintSound = () => { n++; };
      card._startSound();
      for (const t of [100, 134, 168, 202]) step(t);       // 34 ms apart
      assert.equal(n, painted, map);
      card.remove();
    }
  } finally { globalThis.requestAnimationFrame = raf; globalThis.cancelAnimationFrame = caf; }
});

// ---- SPEC-084 fix wave: per-board rise, import retry, the Live gate --------------------------------

test("live feed: the room knows which boards' frames came from the feed (the fast rise is theirs alone)", async () => {
  const feed = fakeFeed({ "aa:bb:cc:dd:ee:01": frameAt(-20, 1000) });
  const card = await liveCard({}, [["a", -50], ["b", -44]]);
  card.live_source = feed;
  card._soundReadings();
  const [room] = card._sound.rooms;
  assert.deepEqual(room.feed, [true, false], "board a from the feed, board b from Home Assistant");
  card.live_source = null;
  card._soundReadings();
  assert.deepEqual(room.feed, [false, false], "no feed: every board eases as before");
  card.remove();
});

test("live feed: a failed import of client.js is retried with back-off 0.5 s ... 8 s, ?r=<n> from the second try", async () => {
  const feed = fakeFeed();
  const urls = [];
  let fails = 1;
  const own = document.createElement("floorplan-card");
  own._importer = async (url) => {
    urls.push(url);
    if (fails-- > 0) throw new Error("relay not up yet");
    return { openLiveFeed: async () => feed };
  };
  const warn = console.warn; console.warn = () => {};
  try {
    document.body.appendChild(own);
    own.setConfig({ plan: planOf([]), layers: ["media"], sound_map: "live", live_feed: "http://relay.test:8124" });
    await settle();
    assert.deepEqual(urls, ["http://relay.test:8124/client.js"]);
    assert.equal(own._liveFeed(), null);
    await new Promise((r) => setTimeout(r, 560));
    assert.deepEqual(urls, ["http://relay.test:8124/client.js", "http://relay.test:8124/client.js?r=1"]);
    assert.equal(own._liveFeed(), feed, "the second try opened the feed");
    own.remove();
    assert.equal(feed.closed, 1);
  } finally { console.warn = warn; }
});

test("live feed: the retry stops on disconnect and when a host hands over its feed", async () => {
  const urls = [];
  const warn = console.warn; console.warn = () => {};
  try {
    const own = document.createElement("floorplan-card");
    own._importer = async (url) => { urls.push(url); throw new Error("down"); };
    document.body.appendChild(own);
    own.setConfig({ plan: planOf([]), layers: ["media"], sound_map: "live", live_feed: "http://relay.test:8124" });
    await settle();
    own.remove();
    await new Promise((r) => setTimeout(r, 560));
    assert.equal(urls.length, 1, "no retry after the disconnect");

    const handed = document.createElement("floorplan-card");
    handed._importer = async (url) => { urls.push(url); throw new Error("down"); };
    document.body.appendChild(handed);
    handed.setConfig({ plan: planOf([]), layers: ["media"], sound_map: "live", live_feed: "http://relay.test:8124" });
    await settle();
    const host = fakeFeed();
    handed.live_source = host;
    await new Promise((r) => setTimeout(r, 560));
    assert.equal(urls.length, 2, "no retry once a host's feed is set");
    assert.equal(handed._liveFeed(), host);
    handed.remove();
  } finally { console.warn = warn; }
});

test("live feed: hass and config set before the card is attached, an import that resolves at once: opened on attach", async () => {
  const feed = fakeFeed();
  let n = 0;
  const card = document.createElement("floorplan-card");
  card._importer = async () => { n++; return { openLiveFeed: async () => feed }; };
  card.setConfig({ plan: planOf([]), layers: ["media"], sound_map: "live", live_feed: "http://relay.test:8124" });
  card.hass = liveHass([["a", -50]]);
  await settle();
  document.body.appendChild(card);
  await settle();
  assert.equal(n, 1);
  assert.equal(card._liveFeed(), feed);
  card.remove();
});

test("live feed: the Live map reads the boards only when its paint gate lets a paint through", async () => {
  const raf = globalThis.requestAnimationFrame, caf = globalThis.cancelAnimationFrame;
  let step = null;
  globalThis.requestAnimationFrame = (fn) => { step = fn; return 1; };
  globalThis.cancelAnimationFrame = () => {};
  try {
    const card = await liveCard({ sound_map: "live" });
    card._soundFrame = null;
    let reads = 0;
    card._soundReadings = () => { reads++; };
    card._paintSound = () => {};
    card._startSound();
    card._liveLast = performance.now();   // just painted
    step(performance.now());
    assert.equal(reads, 0, "gate closed: no reading");
    card._liveLast = performance.now() - 40;
    step(performance.now());
    assert.equal(reads, 1, "gate open: one reading");
    card.remove();
  } finally { globalThis.requestAnimationFrame = raf; globalThis.cancelAnimationFrame = caf; }
});

test("modes: the measured wave: a board's bass onset from the live feed starts fronts from the speakers, lights the board and says the slowing", async () => {
  const { card, hass } = await modesCard();
  THREE_BOARDS.forEach(([id], i) => { hass.devices[`d_${id}`].connections = [["mac", `AA:BB:CC:DD:EE:0${i + 1}`]]; });
  const onsets = new Uint8Array(16);
  onsets[12] = 96;                                   // block 3, band 0: 12 dB of rise
  const feed = fakeFeed({});
  card.live_source = feed;
  const ctx = card._soundLayer.getContext();
  let now = await modesFrames(card);
  const st = [...card._modes.values()][0];
  assert.equal(st.wave?.fronts.length ?? 0, 0, "no hit, no front");
  feed.frames["aa:bb:cc:dd:ee:01"] = { onsets, seq: 7, grid: 500, ageMs: 0, rxMs: now, bands: new Float32Array(31).fill(-40) };
  card._paintModes((now += 40));
  card._paintModes((now += 200));
  assert.ok(st.wave.fronts.length >= 1 && st.wave.fronts[0].r > 1, `fronts ${JSON.stringify(st.wave.fronts)}`);
  assert.ok(ctx.texts.some((s) => /25/.test(s)), `label ${ctx.texts}`);
  // Without the feed there is no wave.
  feed.state = "down";
  card._paintModes((now += 200));
  assert.equal(st.wave, null);
});

// ---- SPEC-090: the model's room curve for a host (modelTransfer, boardPositions) ------------------------

test("modelTransfer: null until the space is solved, then dB per note between two placed boards; boardPositions by MAC", async () => {
  const { card, hass } = await modesCard({ sound_map: "effect" });
  hass.devices.d_a.connections = [["mac", "AA:BB:CC:DD:EE:10"]];
  hass.devices.d_b.connections = [["mac", "aa:bb:cc:dd:ee:11"]];
  card.hass = { ...hass };
  const notes = [27.5, 41.2, 55, 82.4, 110];
  assert.equal(card.modelTransfer("aa:bb:cc:dd:ee:10", "aa:bb:cc:dd:ee:11", notes), null, "the first call starts the solve");
  await Promise.all([...card._transferRooms.values()].map((st) => st.promise));
  const curve = card.modelTransfer("aa:bb:cc:dd:ee:10", "AA:BB:CC:DD:EE:11", notes);
  assert.equal(curve.length, 5);
  assert.ok(curve.every((v) => Number.isFinite(v)), JSON.stringify(curve));
  assert.equal(card.modelTransfer("aa:bb:cc:dd:ee:10", "aa:bb:cc:dd:ee:99", notes), null, "a board Home Assistant does not know");
  assert.equal(card.modelTransfer("aa:bb:cc:dd:ee:10", "aa:bb:cc:dd:ee:10", notes), null, "a board against itself");
  assert.equal(card._modes?.size ?? 0, 0, "the painted map's modes are not started");
  const at = card.boardPositions();
  assert.deepEqual(at.get("aa:bb:cc:dd:ee:10"), { x: 1, y: 3 });
  assert.deepEqual(at.get("aa:bb:cc:dd:ee:11"), { x: 4, y: 3 });
  assert.equal(at.size, 2, "a board without a MAC is not listed");
});

// ---- SPEC-094: the listening seat and the placement check -------------------------------------------

// A fictional audio board in the living room's corner, by its speakers.
function seatCard() {
  window.localStorage.clear();
  const hass = mapsHass();
  hass.entities["sensor.board_spectrum"] = { entity_id: "sensor.board_spectrum", device_id: "d_audio" };
  hass.states["sensor.board_spectrum"] = { state: Array(31).fill("-50").join(","), attributes: {} };
  hass.devices.d_audio = { id: "d_audio", name: "Audio sensor" };
  const plan = planOf([{ ...pt("d_audio", 0.4, 0.3), category: "media" }]);
  plan.floors[0].speakers = [{ x: 1.5, y: 0.5 }];
  return make({ plan, layers: ["media"] }, hass);
}

test("Listening seat: a tap in a room puts its seat, another moves it, a tap on it takes it away", async () => {
  const card = await seatCard();
  click($(card, "[data-action=edit]"));
  click($(card, '[data-action=tool][data-tool="seat"]'));
  assert.equal($(card, ".hint").textContent, EN("card.floorplan.hint.seat"));
  tap(card, 2.5, 2.5, $(card, 'polygon.room[data-area="living_room"]'));
  assert.deepEqual(card._doc.floors[0].listening_seats, [{ x: 2.5, y: 2.5 }]);
  tap(card, 3, 3, $(card, 'polygon.room[data-area="living_room"]'));
  assert.deepEqual(card._doc.floors[0].listening_seats, [{ x: 3, y: 3 }]);
  assert.equal(card.shadowRoot.querySelectorAll("g.seat").length, 1, "drawn as a seat mark");
  tap(card, 3, 3);
  assert.equal("listening_seats" in card._doc.floors[0], false);
  window.localStorage.clear();
});

test("the seat shows on the Audio and media layer in view mode, not on another", async () => {
  const card = await seatCard();
  card._doc = { ...card._doc, floors: [{ ...card._doc.floors[0], listening_seats: [{ x: 2.5, y: 2.5 }] }] };
  card._render();
  assert.equal(card.shadowRoot.querySelectorAll("g.seat").length, 1);
  const other = await make({ plan: card._doc, layers: ["climate"] }, mapsHass());
  assert.equal(other.shadowRoot.querySelectorAll("g.seat").length, 0);
  window.localStorage.clear();
});

test("an audio board in a corner says so in edit mode: tooltip and point panel", async () => {
  const card = await seatCard();
  click($(card, "[data-action=edit]"));
  const [mx, my] = clientAt(card, 0.4, 0.3);
  pointer($(card, 'g.marker[data-key="d_audio"]'), "pointermove", mx, my);
  const line = `${EN("card.floorplan.placement.corner").replace("{m}", "0.5")} · ${EN("card.floorplan.placement.speakers")}`;
  assert.ok(tip(card).textContent.includes(line), tip(card).textContent);
  card._picked = "d_audio";
  card._render();
  assert.equal($(card, ".point-panel .placement")?.textContent, line);
  window.localStorage.clear();
});
