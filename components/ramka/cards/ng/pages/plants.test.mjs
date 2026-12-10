import { test, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { hostOf, NOW } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { pageOf } from "../shell/pages.js";
import { sheetOf } from "../shell/sheets.js";
import { clearPlantStats, tone } from "./plants.js";

const page = pageOf("plants");
const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: "2026-12-06T20:00:00Z" });
const plant = (name, moisture, extra = {}) => st("ok", { friendly_name: name, moisture, conductivity: 800, brightness: 2000,
  sensors: { moisture: `sensor.${name.toLowerCase()}_moisture` }, ...extra });

// Eight plants: the monstera dry, the calathea in the dark, the fern without a reading, the pothos in
// hydroculture; the rest fine.
function states(over = {}) {
  return {
    "input_number.r_plants_per_page": st(6), "input_number.r_plants_page_s": st(10),
    "plant.monstera": plant("Monstera", 9), "plant.calathea": plant("Calathea", 40, { brightness: 300 }),
    "plant.pilea": plant("Pilea", 30), "plant.fern": plant("Fern", null), "plant.olive": plant("Olive", 25),
    "plant.ficus": plant("Ficus", 35), "plant.basil": plant("Basil", 45), "plant.pothos": plant("Pothos", null, { brightness: 900 }),
    "sensor.monstera_last_watered": st(new Date(2026, 10, 27, 9).toISOString()),
    "sensor.pilea_water_in_days": st(4.2),
    ...over,
  };
}
const ITEMS = [
  { entity: "plant.monstera", room: "Living room" }, { entity: "plant.calathea", room: "Bedroom" }, { entity: "plant.pilea", room: "Office" },
  { entity: "plant.fern", room: "Hallway" }, { entity: "plant.olive", room: "Living room" }, { entity: "plant.ficus", room: "Office" },
  { entity: "plant.basil", room: "Kitchen" }, { entity: "plant.pothos", room: "Office", medium: "hydroculture" },
];
const BASE = { screen: { id: "wall" }, plants: { per_page: "input_number.r_plants_per_page", page_s: "input_number.r_plants_page_s",
  page: "input_number.r_plants_page", defaults: { min_moisture: 15, max_moisture: 60 }, plants: ITEMS } };

// Moisture statistics: a week falling to the reading now.
function hassOf(over = {}, calls = []) {
  return {
    language: "en", states: states(over), calls,
    callWS: (req) => {
      calls.push(req);
      return Promise.resolve(Object.fromEntries(req.statistic_ids.map((id) => [id,
        Array.from({ length: 7 * 24 }, (_, i) => ({ start: NOW.getTime() - (7 * 24 - i) * 3600e3, mean: 40 - i / 6 }))])));
    },
    callService: (...a) => calls.push(a),
  };
}
function ctxOf(hass, { config = CONFIG, ui = "dashboard", openSheet = () => {} } = {}) {
  return Object.assign(makeContext({ hass, config, navigate() {}, openSheet, size: { w: 1180, h: 820 } }), { route: { page: "plants" }, ui, now: () => NOW });
}
function mountPage(ctx) {
  const host = hostOf(300, 120);
  const handle = page.mount(host, ctx, { widget() { throw new Error("no widgets"); } });
  return { host, handle };
}
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };
const txt = (n) => n.textContent.replace(/\s+/g, " ").trim();

let CONFIG = BASE;
beforeEach(() => { clearPlantStats(); CONFIG = { ...BASE }; });

test("page not registered without its source: no plants, an empty list, discover that finds none", () => {
  const hass = hassOf();
  assert.equal(page.available(ctxOf(hass)), true);
  assert.equal(page.available(ctxOf(hass, { config: {} })), false);
  assert.equal(page.available(ctxOf(hass, { config: { plants: { plants: [] } } })), false);
  assert.equal(page.available(ctxOf(hass, { config: { plants: { discover: true } } })), false);
  const found = hassOf({ "plant.found": st("ok", { domosenso_plant: true, moisture: 30 }) });
  assert.equal(page.available(ctxOf(found, { config: { plants: { discover: true } } })), true);
});

test("the sentence names the plant that needs something first", () => {
  assert.equal(page.title(ctxOf(hassOf())), "Plants");
  assert.equal(page.sentence(ctxOf(hassOf())), "2 plants need something, Monstera first");
  assert.equal(page.sentence(ctxOf(hassOf({ "plant.calathea": plant("Calathea", 40) }))), "Monstera needs water");
  assert.equal(page.sentence(ctxOf(hassOf({ "plant.calathea": plant("Calathea", 40), "plant.monstera": plant("Monstera", 30) }))), "Every plant is fine");
  assert.equal(page.sentence(ctxOf(hassOf({ "plant.monstera": plant("Monstera", 30) }))), "Calathea: More light");
});

test("a page of six cards, those that need something first; amber, green, grey, never coral", () => {
  const { host } = mountPage(ctxOf(hassOf()));
  const tiles = [...host.querySelectorAll(".pt")];
  assert.equal(tiles.length, 6);
  assert.deepEqual(tiles.slice(0, 2).map((t) => t.dataset.plant), ["plant.monstera", "plant.calathea"]);
  assert.ok(tiles[0].classList.contains("need") && tiles[1].classList.contains("need"));
  assert.equal(txt(tiles[0].querySelector(".act")), "Water");
  assert.equal(txt(tiles[0].querySelector(".rmn")), "Living room");
  assert.deepEqual([...tiles[0].querySelectorAll(".ft span")].map(txt), ["7 days of soil moisture", "watered 9 days ago"]);
  assert.equal(txt(tiles[1].querySelector(".act")), "More light");
  const pilea = host.querySelector('[data-plant="plant.pilea"]');
  assert.ok(pilea.classList.contains("good"));
  assert.equal(txt(pilea.querySelector(".act")), "All good");
  assert.match(txt(pilea.querySelector(".ft")), /water in ~4 days/);
  assert.equal(host.querySelector(".pl-grid").style.gridTemplateColumns, "repeat(3, minmax(0, 1fr))");
  assert.ok(!host.querySelector("style").textContent.includes("--alert"));
});

test("no reading is grey; hydroculture has no moisture line", () => {
  const { host, handle } = mountPage(ctxOf(hassOf()));
  // The fern (no reading) comes after those that need something; the pothos (no moisture) last, on page two.
  const fern = host.querySelector('[data-plant="plant.fern"]');
  assert.ok(fern.classList.contains("idle"));
  assert.equal(txt(fern.querySelector(".act")), "No reading");
  page.step(1);
  const pothos = host.querySelector('[data-plant="plant.pothos"]');
  assert.equal(pothos.querySelector("svg.ml"), null);
  assert.equal(txt(pothos.querySelector(".hydro")), "Hydroculture · water by the gauge");
  assert.equal(tone({ state: "neutral", rank: 3 }), "good");
  handle.destroy();
});

test("the moisture chart: the water-under band with its label, the line and the value now in the plant's colour", async () => {
  const { host } = mountPage(ctxOf(hassOf()));
  await flush();
  const svg = host.querySelector('[data-plant="plant.monstera"] svg.ml');
  assert.ok(svg.querySelector("rect.under"));
  assert.equal([...svg.querySelectorAll("text")].map((t) => t.textContent).join("|"), "water under 15 %|9 %");
  assert.equal(svg.querySelector("path.ln").getAttribute("stroke"), "var(--tungsten)");
  const good = host.querySelector('[data-plant="plant.pilea"] svg.ml path.ln');
  assert.equal(good.getAttribute("stroke"), "var(--good)");
});

test("views and step: two pages of cards, then the list pages; dots mark the page on screen", () => {
  const ctx = ctxOf(hassOf());
  const { host, handle } = mountPage(ctx);
  assert.equal(page.views(ctx), 4);
  const dots = () => [...host.querySelectorAll(".pl-dots i")];
  assert.equal(dots().length, 8);
  assert.equal(dots().filter((d) => d.classList.contains("cur")).length, 6);
  assert.equal(dots().filter((d) => d.classList.contains("need")).length, 2);
  assert.equal(host.querySelector(".pl-dots").getAttribute("aria-label"), "8 plants, page 1 of 4");
  page.step(1);
  assert.equal(host.querySelectorAll(".pt").length, 2);
  page.step(1);
  assert.equal(host.querySelector(".pl-grid").hidden, true);
  assert.equal(host.querySelectorAll(".pr").length, 4);
  assert.deepEqual([...host.querySelectorAll(".pr-top span")].map(txt), ["Plant", "Sun", "Fertiliser", "Water", "Last 7 days"]);
  page.step(-1);
  page.step(-1);
  page.step(-1);
  assert.equal(host.querySelector(".pl-dots").getAttribute("aria-label"), "8 plants, page 4 of 4");
  handle.destroy();
});

test("statistics are read once per set of plants, never on every update", async () => {
  const calls = [];
  const hass = hassOf({}, calls);
  const { handle } = mountPage(ctxOf(hass));
  await flush();
  for (let i = 0; i < 10; i++) handle.update(ctxOf(hassOf({ "plant.basil": plant("Basil", 45 + i) }, calls)));
  await flush();
  assert.equal(calls.filter((c) => c.type === "recorder/statistics_during_period").length, 1);
  handle.destroy();
});

test("a tap on a plant opens its sheet in the Dashboard only; nothing is switched", () => {
  const opened = [];
  const calls = [];
  const hass = hassOf({}, calls);
  const { host, handle } = mountPage(ctxOf(hass, { openSheet: (id) => opened.push(id) }));
  host.querySelector('[data-plant="plant.calathea"]').click();
  assert.deepEqual(opened, ["plants.plant"]);
  handle.update(ctxOf(hass, { ui: "ambient", openSheet: (id) => opened.push(id) }));
  host.querySelector('[data-plant="plant.calathea"]').click();
  assert.deepEqual(opened, ["plants.plant"]);
  assert.deepEqual(calls.filter(Array.isArray), []);
  const sheet = sheetOf("plants.plant");
  const ctx = ctxOf(hass);
  assert.equal(sheet.title(ctx), "Calathea");
  const box = document.createElement("div");
  sheet.mount(box, ctx);
  assert.deepEqual([...box.querySelectorAll(".gl[data-k]")].map((g) => g.dataset.k), ["brightness", "conductivity", "moisture"]);
  assert.ok(box.querySelector('[data-k="brightness"] .dot.off'));
  handle.destroy();
});

test("in Ambient the pages turn every page_s seconds; in the Dashboard they wait for a swipe", () => {
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    const { host, handle } = mountPage(ctxOf(hassOf(), { ui: "ambient" }));
    assert.equal(host.querySelectorAll(".pt").length, 6);
    mock.timers.tick(10000);
    assert.equal(host.querySelectorAll(".pt").length, 2);
    handle.update(ctxOf(hassOf(), { ui: "dashboard" }));
    mock.timers.tick(30000);
    assert.equal(host.querySelectorAll(".pt").length, 2);
    handle.destroy();
  } finally {
    mock.timers.reset();
  }
});

test("the page lists what it reads: the plants, their watering sensors and the page helpers", () => {
  const { handle } = mountPage(ctxOf(hassOf()));
  for (const id of ["plant.monstera", "sensor.monstera_last_watered", "sensor.pilea_water_in_days", "input_number.r_plants_per_page"]) {
    assert.ok(handle.entities.includes(id), id);
  }
  handle.destroy();
});
