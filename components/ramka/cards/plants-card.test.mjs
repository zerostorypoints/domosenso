import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import "./testing/dom-env.mjs";
import { shadowText } from "./testing/dom-env.mjs";
import "./plants-card.js";

const POLISH = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;

afterEach(() => mock.timers.reset());

// Default bands: moisture 15-60 %, conductivity 350-2000 µS/cm, brightness from 500 lx.
const HEALTHY = { friendly_name: "Fern", moisture: 40, conductivity: 800, max_brightness: 2000 };

function makeCard({ lang = "pl", plants, config = {} }) {
  const card = document.createElement("plants-card");
  card.setConfig({ plants: plants.map((_, i) => ({ entity: `plant.p${i}` })), ...config });
  const states = Object.fromEntries(plants.map((attrs, i) => [`plant.p${i}`, { state: "ok", attributes: attrs }]));
  card.hass = { locale: { language: lang }, states, callWS: async () => ({}) };
  return card;
}

const action = (card, i = 0) => card.shadowRoot.querySelectorAll(".action")[i].textContent;
const gaugeLabels = (card) => [...card.shadowRoot.querySelectorAll(".plant:first-of-type .gl")].map((e) => e.textContent);

test("a plant that needs nothing shows no text", () => {
  for (const lang of ["en", "de", "pl"]) assert.equal(action(makeCard({ lang, plants: [HEALTHY] })), "", lang);
});

test("a dry plant shows the water action per language", () => {
  const dry = { ...HEALTHY, moisture: 5 };
  for (const [lang, text] of [["en", "Water"], ["de", "Giessen"], ["pl", "Podlej"]]) {
    assert.equal(action(makeCard({ lang, plants: [dry] })), text, lang);
  }
});

test("the other actions per language, today's Polish verbatim", () => {
  const cases = [
    [{ moisture: 80 }, "Nie podlewaj"],
    [{ max_brightness: 100 }, "Więcej światła"],
    [{ conductivity: 100 }, "Nawieź"],
    [{ conductivity: 3000 }, "Przepłucz ziemię"],
    [{ problem: "temperature low" }, "Za zimno"],
    [{ problem: "temperature high" }, "Za ciepło"],
    [{ moisture: undefined }, "brak odczytu"],
  ];
  for (const [change, text] of cases) assert.equal(action(makeCard({ lang: "pl", plants: [{ ...HEALTHY, ...change }] })), text);
  const en = ["Don't water", "More light", "Fertilise", "Flush the soil", "Too cold", "Too warm", "no reading"];
  const de = ["Nicht giessen", "Mehr Licht", "Düngen", "Erde durchspülen", "Zu kalt", "Zu warm", "kein Messwert"];
  cases.forEach(([change], i) => {
    assert.equal(action(makeCard({ lang: "en", plants: [{ ...HEALTHY, ...change }] })), en[i]);
    assert.equal(action(makeCard({ lang: "de", plants: [{ ...HEALTHY, ...change }] })), de[i]);
  });
});

test("several actions are joined with a middle dot", () => {
  const card = makeCard({ lang: "en", plants: [{ ...HEALTHY, moisture: 5, conductivity: 100 }] });
  assert.equal(action(card), "Water · Fertilise");
});

test("gauge labels per language", () => {
  for (const [lang, labels] of [["en", ["Sun", "Fertiliser", "Water"]], ["de", ["Sonne", "Dünger", "Wasser"]], ["pl", ["Słońce", "Nawóz", "Woda"]]]) {
    assert.deepEqual(gaugeLabels(makeCard({ lang, plants: [HEALTHY] })), labels, lang);
  }
});

test("the title counts the plants to water", () => {
  const plants = [{ ...HEALTHY, moisture: 5 }, { ...HEALTHY, moisture: 3 }, HEALTHY];
  for (const [lang, text] of [["en", "Plants · to water: 2"], ["de", "Plants · zu giessen: 2"], ["pl", "Plants · do podlania: 2"]]) {
    assert.equal(makeCard({ lang, plants, config: { title: "Plants" } }).shadowRoot.querySelector(".title").textContent, text, lang);
  }
  assert.equal(makeCard({ plants: [HEALTHY], config: { title: "Plants" } }).shadowRoot.querySelector(".title").textContent, "Plants");
});

test("plants that need water come first", () => {
  const card = makeCard({ lang: "en", plants: [HEALTHY, { ...HEALTHY, friendly_name: "Cactus", moisture: 5 }] });
  assert.equal(card.shadowRoot.querySelector(".name").textContent, "Cactus");
});

test("in English no Polish letter reaches the page", () => {
  const plants = [{ ...HEALTHY, moisture: 5, conductivity: 100, max_brightness: 100, problem: "temperature low" }, { ...HEALTHY, moisture: undefined }];
  assert.doesNotMatch(shadowText(makeCard({ lang: "en", plants, config: { title: "Plants" } })), POLISH);
});

// ---- SPEC-022: discover mode, photos, soft states, pages, derived lines --------------------------

const BANDS = { min_moisture: 15, max_moisture: 60, min_conductivity: 350, max_conductivity: 2000, min_brightness: 500 };
const plant = (name, extra = {}) => ({ friendly_name: name, moisture: 40, conductivity: 800, max_brightness: 2000,
  domosenso_plant: true, domosenso_room: "Living room", domosenso_bands: BANDS, ...extra });

function discoverCard({ lang = "pl", plants, states = {}, config = {}, attach = false }) {
  const card = document.createElement("plants-card");
  card.setConfig({ discover: true, ...config });
  const all = { ...states };
  plants.forEach((attrs, i) => { all[`plant.d${i}`] = { state: "ok", attributes: attrs }; });
  if (attach) document.body.appendChild(card);
  card.hass = { locale: { language: lang }, states: all, callWS: async () => ({}) };
  return card;
}

const names = (card) => [...card.shadowRoot.querySelectorAll(".name")].map((e) => e.textContent);
const meta = (card, i = 0) => card.shadowRoot.querySelectorAll(".meta")[i].textContent;
const stripText = (card) => {
  const strip = card.shadowRoot.querySelector(".strip");
  return strip && `${strip.querySelector(".pg").textContent} ${strip.querySelector(".cnt").textContent}`;
};

test("setConfig needs plants or discover", () => {
  const card = document.createElement("plants-card");
  assert.throws(() => card.setConfig({}), /plants/);
  card.setConfig({ discover: true });
});

test("discover finds plants by domosenso_plant and ignores other plant entities", () => {
  const card = discoverCard({ lang: "en", plants: [plant("Fern")],
    states: { "plant.other": { state: "ok", attributes: { friendly_name: "Not ours", moisture: 40 } } } });
  assert.deepEqual(names(card), ["Fern"]);
  assert.equal(card.shadowRoot.querySelector(".room").textContent, "Living room");
});

test("photo: entity_picture becomes the tile image; without it a leaf in the state's colour, no letter", () => {
  const card = discoverCard({ plants: [plant("Fern", { entity_picture: "/local/plants/fern.jpg" }), plant("Basil")] });
  const photos = [...card.shadowRoot.querySelectorAll(".photo")];
  assert.equal(photos[0].querySelector("img").getAttribute("src"), "/local/plants/fern.jpg");
  assert.ok(!photos[1].querySelector("img"));
  assert.equal(photos[1].textContent.trim(), "");
  assert.ok(photos[1].querySelector(".leaf"));
  assert.match(card.shadowRoot.innerHTML, /\.photo\s*\{[^}]*color:\s*var\(--c\)/);
});

test("states: good, neutral and needs something; no red anywhere", () => {
  const card = discoverCard({ lang: "en", plants: [plant("Good"), plant("Dry", { moisture: 5 })],
    states: { "sensor.d0_water_in_days": { state: "2", attributes: {} } } });
  const tiles = [...card.shadowRoot.querySelectorAll(".plant")];
  assert.deepEqual(tiles.map((t) => t.dataset.state), ["need", "neutral"]);
  const card2 = discoverCard({ plants: [plant("Good")] });
  assert.equal(card2.shadowRoot.querySelector(".plant").dataset.state, "good");
  for (const c of [card, card2]) assert.doesNotMatch(c.shadowRoot.innerHTML.toLowerCase(), /#ff6b5c/);
  assert.match(card.shadowRoot.innerHTML.toLowerCase(), /#f5b942/);
});

test("up to per_page plants: one tile page; 1 fills the card; up to 4 show the bars, 5-6 do not", () => {
  const one = discoverCard({ plants: [plant("A")] });
  assert.equal(one.shadowRoot.querySelector(".page").style.gridTemplateColumns, "repeat(1, 1fr)");
  assert.ok(!one.shadowRoot.querySelector(".strip"));
  const four = discoverCard({ plants: ["A", "B", "C", "D"].map((n) => plant(n)) });
  assert.equal(four.shadowRoot.querySelectorAll(".plant .g").length, 12);
  const six = discoverCard({ plants: ["A", "B", "C", "D", "E", "F"].map((n) => plant(n)) });
  assert.equal(six.shadowRoot.querySelectorAll(".plant").length, 6);
  assert.equal(six.shadowRoot.querySelectorAll(".plant .g").length, 0);
  assert.match(stripText(six), /^1 \/ 2/);  // the list page follows (amendment 2)
});

test("15 plants, per_page 6: three tile pages (and three list pages), needy first, strip with 15 dots and the count", () => {
  const plants = Array.from({ length: 15 }, (_, i) => plant(`P${i}`, i >= 12 ? { moisture: 5 } : {}));
  const card = discoverCard({ plants });
  assert.equal(card.shadowRoot.querySelectorAll(".plant").length, 6);
  assert.deepEqual(names(card).slice(0, 3).sort(), ["P12", "P13", "P14"]);
  assert.equal(card.shadowRoot.querySelectorAll(".dots i").length, 15);
  assert.equal(card.shadowRoot.querySelectorAll(".dots i.here").length, 6);
  assert.match(stripText(card), /^1 \/ 6 .*3 do uwagi · 12 w porządku$/);
});

test("50 plants: the strip's dots are grouped by room", () => {
  const rooms = ["Office", "Kitchen"];
  const plants = Array.from({ length: 50 }, (_, i) => plant(`P${i}`, { domosenso_room: rooms[i % 2] }));
  const card = discoverCard({ plants });
  const dots = [...card.shadowRoot.querySelectorAll(".dots i")].map((d) => d.dataset.room);
  const firstKitchen = dots.indexOf("Kitchen");
  assert.ok(dots.slice(0, firstKitchen).every((r) => r === dots[0]) && dots.slice(firstKitchen).every((r) => r === "Kitchen"));
  assert.match(stripText(card), /^1 \/ 17/);
});

test("pages advance every page_s and the index survives a new card element", () => {
  globalThis.localStorage = window.localStorage;
  window.localStorage.clear();
  mock.timers.enable({ apis: ["setTimeout"] });
  const plants = Array.from({ length: 15 }, (_, i) => plant(`P${String(i).padStart(2, "0")}`));
  const card = discoverCard({ plants, config: { page_s: 10 }, attach: true });
  assert.match(stripText(card), /^1 \/ 6/);
  mock.timers.tick(10000);
  assert.match(stripText(card), /^2 \/ 6/);
  card.remove();
  const again = discoverCard({ plants, config: { page_s: 10 }, attach: true });
  assert.match(stripText(again), /^2 \/ 6/);
  again.remove();
  delete globalThis.localStorage;
});

test("with `page` the card shows that entity's page, modulo the page count, and turns none itself", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const plants = Array.from({ length: 15 }, (_, i) => plant(`P${String(i).padStart(2, "0")}`));
  const PAGE = "input_number.r_plants_page";
  const card = discoverCard({ plants, config: { page_s: 10, page: PAGE }, attach: true,
    states: { [PAGE]: { state: "2.0", attributes: {} } } });
  assert.match(stripText(card), /^3 \/ 6/);
  mock.timers.tick(60000);
  assert.match(stripText(card), /^3 \/ 6/);
  card.hass = { ...card._hass, states: { ...card._hass.states, [PAGE]: { state: "7.0", attributes: {} } } };
  assert.match(stripText(card), /^2 \/ 6/);
  card.hass = { ...card._hass, states: { ...card._hass.states, [PAGE]: { state: "unknown", attributes: {} } } };
  assert.match(stripText(card), /^1 \/ 6/);
  card.remove();
  mock.timers.reset();
});

test("per_page and page_s may be helper entities", () => {
  const plants = Array.from({ length: 8 }, (_, i) => plant(`P${i}`));
  const card = discoverCard({ plants, config: { per_page: "input_number.r_plants_per_page" },
    states: { "input_number.r_plants_per_page": { state: "4.0", attributes: {} } } });
  assert.equal(card.shadowRoot.querySelectorAll(".plant").length, 4);
  assert.match(stripText(card), /^1 \/ 4/);
});

test("a page fewer: a stored index past the last page clamps to the first", () => {
  globalThis.localStorage = window.localStorage;
  window.localStorage.setItem("domosenso.ramka.plants.page", "4");
  const card = discoverCard({ plants: Array.from({ length: 8 }, (_, i) => plant(`P${i}`)) });
  assert.match(stripText(card), /^1 \/ 4/);
  delete globalThis.localStorage;
});

test("derived lines: last watered and water in", () => {
  // Noon n calendar days ago: "now minus n days" crosses into the day before during the first
  // hour after midnight, and the card counts calendar days.
  const days = (n) => {
    const at = new Date();
    at.setDate(at.getDate() - n);
    at.setHours(12, 0, 0, 0);
    return at.toISOString();
  };
  const cases = [
    [{ "sensor.d0_last_watered": days(5) }, "podlana 5 dni temu", "watered 5 days ago"],
    [{ "sensor.d0_last_watered": days(0) }, "podlana dziś", "watered today"],
    [{ "sensor.d0_last_watered": days(1) }, "podlana wczoraj", "watered yesterday"],
    [{ "sensor.d0_water_in_days": "0" }, "podlej dziś", "water today"],
    [{ "sensor.d0_water_in_days": "1" }, "podlej jutro", "water tomorrow"],
    [{ "sensor.d0_water_in_days": "4", "sensor.d0_last_watered": days(5) }, "podlej za ~4 dni", "water in ~4 days"],
    [{ "sensor.d0_water_in_days": "unknown", "sensor.d0_last_watered": "unknown" }, "", ""],
  ];
  for (const [s, pl, en] of cases) {
    const states = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, { state: v, attributes: {} }]));
    assert.equal(meta(discoverCard({ plants: [plant("Fern")], states })), pl);
    assert.equal(meta(discoverCard({ lang: "en", plants: [plant("Fern")], states })), en);
  }
});

test("discover with no plants says so", () => {
  for (const [lang, text] of [["pl", "brak roślin"], ["en", "no plants"], ["de", "keine Pflanzen"]]) {
    assert.equal(discoverCard({ lang, plants: [] }).shadowRoot.querySelector(".none").textContent, text);
  }
});

test("an unavailable moisture sensor: no reading, neutral, after the needy ones", () => {
  const card = discoverCard({ plants: [plant("Silent", { moisture: undefined }), plant("Dry", { moisture: 5 }), plant("Fine")] });
  assert.deepEqual(names(card), ["Dry", "Silent", "Fine"]);
  const silent = card.shadowRoot.querySelectorAll(".plant")[1];
  assert.equal(silent.dataset.state, "neutral");
  assert.equal(silent.querySelector(".action").textContent, "brak odczytu");
});

test("names and rooms per language from domosenso_names and domosenso_rooms", () => {
  const basil = plant("Basil", { domosenso_names: { en: "Basil", de: "Basilikum", pl: "Bazylia" },
    domosenso_rooms: { en: "Kitchen", de: "Küche", pl: "Kuchnia" } });
  for (const [lang, name, room] of [["pl", "Bazylia", "Kuchnia"], ["de", "Basilikum", "Küche"], ["en", "Basil", "Kitchen"], ["fr", "Basil", "Kitchen"]]) {
    const card = discoverCard({ lang, plants: [basil] });
    assert.deepEqual(names(card), [name], lang);
    assert.equal(card.shadowRoot.querySelector(".room").textContent, room, lang);
  }
  const card = discoverCard({ lang: "pl", plants: [plant("Fern", { domosenso_names: { en: "Fern" } })] });
  assert.deepEqual(names(card), ["Fern"]);
});

test("watered today and yesterday follow the calendar, not 24 hours", () => {
  const lastNight = new Date(); lastNight.setHours(0, 0, 0, 0); lastNight.setMinutes(-60);  // 23:00 yesterday
  const states = { "sensor.d0_last_watered": { state: lastNight.toISOString(), attributes: {} } };
  assert.equal(meta(discoverCard({ plants: [plant("Fern")], states })), "podlana wczoraj");
});

test("an update that changes none of the card's entities does no work", () => {
  const card = discoverCard({ plants: [plant("Fern")] });
  const states = card._hass.states;
  let updates = 0;
  const original = card._update.bind(card);
  card._update = () => { updates += 1; original(); };
  card.hass = { locale: { language: "pl" }, states: { ...states, "sensor.radar": { state: "1", attributes: {} } }, callWS: async () => ({}) };
  assert.equal(updates, 0);
  card.hass = { locale: { language: "pl" }, states: { ...states, "plant.d0": { state: "ok", attributes: plant("Fern", { moisture: 5 }) } }, callWS: async () => ({}) };
  assert.equal(updates, 1);
});

// ---- Amendment 2: the list page ----------------------------------------------------------------

const listRows = (card) => [...card.shadowRoot.querySelectorAll(".list .row:not(.top)")];
const turn = (card, n = 1) => { for (let i = 0; i < n; i++) mock.timers.tick(10000); };

test("five plants: the tiles, then a list page with every plant, its bars and line", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const plants = ["A", "B", "C", "D", "E"].map((n) => plant(n));
  const card = discoverCard({ lang: "en", plants, config: { page_s: 10 }, attach: true });
  assert.equal(card.shadowRoot.querySelectorAll(".plant").length, 5);
  assert.match(stripText(card), /^1 \/ 2/);
  turn(card);
  assert.equal(card.shadowRoot.querySelectorAll(".plant").length, 0);
  const rows = listRows(card);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((r) => r.querySelector(".name").textContent), ["A", "B", "C", "D", "E"]);
  for (const r of rows) {
    assert.equal(r.querySelectorAll(".g").length, 3);
    assert.ok(r.querySelector("svg.chart"));
    assert.ok(r.querySelector(".photo svg.leaf"));
  }
  assert.match(stripText(card), /^2 \/ 2/);
  card.remove();
});

test("the list's header per language", () => {
  const plants = ["A", "B", "C", "D", "E"].map((n) => plant(n));
  for (const [lang, head] of [["en", ["Plant", "Sun", "Fertiliser", "Water", "Last 7 days"]],
    ["de", ["Pflanze", "Sonne", "Dünger", "Wasser", "Letzte 7 Tage"]],
    ["pl", ["Roślina", "Słońce", "Nawóz", "Woda", "Ostatnie 7 dni"]]]) {
    globalThis.localStorage = window.localStorage;
    window.localStorage.setItem("domosenso.ramka.plants.page", "1");
    const card = discoverCard({ lang, plants });
    const cells = [...card.shadowRoot.querySelectorAll(".list .row.top > span")].map((e) => e.textContent).filter(Boolean);
    assert.deepEqual(cells, head, lang);
    delete globalThis.localStorage;
  }
});

test("a row's lines: the room always, under it the action, else watered / water in", () => {
  globalThis.localStorage = window.localStorage;
  window.localStorage.setItem("domosenso.ramka.plants.page", "1");
  const plants = [plant("Dry", { moisture: 5 }), plant("Watered"), plant("C"), plant("D"), plant("E")];
  // Noon five calendar days ago: the card counts calendar days, and "5 days and an hour ago" is
  // six of them between midnight and one in the morning.
  const at = new Date();
  at.setDate(at.getDate() - 5);
  at.setHours(12, 0, 0, 0);
  const days = at.toISOString();
  const card = discoverCard({ lang: "en", plants, states: { "sensor.d1_last_watered": { state: days, attributes: {} } } });
  const row = (name) => listRows(card).find((r) => r.querySelector(".name").textContent === name);
  const lines = (name) => [row(name).querySelector(".rm").textContent, row(name).querySelector(".what").textContent];
  assert.deepEqual(lines("Dry"), ["Living room", "Water"]);
  assert.deepEqual(lines("Watered"), ["Living room", "watered 5 days ago"]);
  assert.deepEqual(lines("C"), ["Living room", ""]);
  assert.ok(row("Dry").querySelector(".what").classList.contains("act"));
  assert.ok(!row("Watered").querySelector(".what").classList.contains("act"));
  delete globalThis.localStorage;
});

test("four plants or fewer: no list page", () => {
  const card = discoverCard({ plants: ["A", "B", "C", "D"].map((n) => plant(n)) });
  assert.ok(!card.shadowRoot.querySelector(".strip"));
  assert.ok(!card.shadowRoot.querySelector(".list"));
});

test("list: false drops the list pages", () => {
  const card = discoverCard({ plants: ["A", "B", "C", "D", "E"].map((n) => plant(n)), config: { list: false } });
  assert.ok(!card.shadowRoot.querySelector(".strip"));
});

test("15 plants: three tile pages, then three list pages of five rows", () => {
  globalThis.localStorage = window.localStorage;
  const plants = Array.from({ length: 15 }, (_, i) => plant(`P${String(i).padStart(2, "0")}`));
  const counts = [];
  for (const page of [3, 4, 5]) {
    window.localStorage.setItem("domosenso.ramka.plants.page", String(page));
    const card = discoverCard({ plants });
    assert.match(stripText(card), new RegExp(`^${page + 1} / 6`));
    counts.push(listRows(card).length);
    assert.equal(card.shadowRoot.querySelectorAll(".dots i.here").length, 5);
  }
  assert.deepEqual(counts, [5, 5, 5]);
  window.localStorage.setItem("domosenso.ramka.plants.page", "3");
  const rows = discoverCard({ plants, config: { list_rows: 8 } });
  assert.match(stripText(rows), /^4 \/ 5/);
  assert.equal(listRows(rows).length, 8);
  delete globalThis.localStorage;
});

test("a row without a photo keeps its leaf; the moisture line goes to the line column", async () => {
  globalThis.localStorage = window.localStorage;
  window.localStorage.setItem("domosenso.ramka.plants.page", "1");
  const now = Date.now();
  const stats = { "sensor.m0": Array.from({ length: 24 }, (_, i) => ({ start: now - (24 - i) * 3600000, mean: 30 + i })) };
  const card = document.createElement("plants-card");
  card.setConfig({ discover: true });
  const states = {};
  ["A", "B", "C", "D", "E"].forEach((n, i) => { states[`plant.d${i}`] = { state: "ok", attributes: plant(n, { sensors: { moisture: `sensor.m${i}` } }) }; });
  card.hass = { locale: { language: "en" }, states, callWS: async () => stats };
  await new Promise((r) => setTimeout(r, 0));
  const row = listRows(card).find((r) => r.querySelector(".name").textContent === "A");
  assert.ok(row.querySelector(".photo .leaf"));
  assert.match(row.querySelector("svg.chart").innerHTML, /<path/);
  assert.ok(!card.shadowRoot.querySelector(".list .head"));  // .head is the tiles' name block
  delete globalThis.localStorage;
});

test("reading age is visible on tiles and stale moisture never asks for water", () => {
  const old = new Date(Date.now() - 7 * 3600000).toISOString();
  const card = discoverCard({ lang: "en", plants: [plant("Fern", { moisture: 5 })], states: {
    "sensor.d0_reading_status": { state: "ready", attributes: {
      stale_hours: 6, readings: { moisture: { value: 5, at: old, available: false } } } },
  } });
  assert.match(shadowText(card), /7 h/);
  assert.match(shadowText(card), /stale/i);
  assert.equal(card.shadowRoot.querySelector(".plant").dataset.state, "neutral");
  assert.doesNotMatch(action(card), /^Water$/);
});

test("the moisture chart uses legacy hours before adoption and stable hours afterwards", () => {
  const before = "2026-11-07T12:20:00Z";
  const card = discoverCard({ lang: "en", plants: [plant("Fern", {
    sensors: { moisture: "sensor.fern_reading_moisture" },
    domosenso_legacy_moisture_history: { statistic_id: "sensor.fern_old", before },
  })] });
  const at = (h) => Date.parse(`2026-11-07T${h}:00:00Z`);
  card._stats = {
    "sensor.fern_old": [{ start: at(11), mean: 38 }, { start: at(12), mean: 39 }, { start: at(13), mean: 100 }],
    "sensor.fern_reading_moisture": [{ start: at(12), mean: 42 }, { start: at(13), mean: 43 }],
  };
  assert.deepEqual(card._moistureRows({ entity: "plant.d0" }).map((x) => x.mean), [38, 42, 43]);
});

test("the list shows moisture age and exposes the other reading ages with values", () => {
  const at = new Date(Date.now() - 5 * 60000).toISOString();
  const card = discoverCard({ lang: "en", plants: ["Fern", "Ivy", "Basil", "Mint", "Aloe"].map((name) => plant(name)),
    config: { page: "input_number.page", per_page: 6 }, states: {
      "input_number.page": { state: "1", attributes: {} },
      "sensor.d0_reading_status": { state: "ready", attributes: { readings: {
        moisture: { value: 42, at, available: true }, temperature: { value: 24, at, available: true },
      } } },
    },
  });
  const age = card.shadowRoot.querySelector(".list .reading-age");
  assert.match(age.textContent, /42 % · 5 min/);
  assert.equal(age.hasAttribute("data-own-tap"), true);
  age.click();
  const dialog = card.shadowRoot.querySelector("dialog");
  assert.equal(dialog.hasAttribute("data-own-tap"), true);
  assert.match(dialog.textContent, /Temperature · 24 °C · 5 min/);
  dialog.querySelector("button").click();
  assert.equal(card.shadowRoot.querySelector("dialog"), null);
});

test("light advice and gauge follow the recorded daily peak across HA restarts", () => {
  const card = makeCard({ plants: [{ ...HEALTHY, brightness: 100, max_brightness: 100 }] });
  assert.equal(action(card), "Więcej światła");
  const hass = card._hass;
  card.hass = { ...hass, states: { ...hass.states, "sensor.p0_illuminance_max_24h": { state: "650.0", attributes: {} } } };
  assert.equal(action(card), "");
});

// SPEC-048: a hydroculture plant's sensor reads only the pebbles; it is judged on light and
// temperature and never asked to be watered or fertilised.
const HYDRO = { domosenso_medium: "hydroculture", moisture: 0, conductivity: 0,
  domosenso_bands: { min_brightness: 500, min_temperature: 15 } };

test("hydroculture: no water or fertiliser action, the gauge line instead, judged on light", () => {
  for (const [lang, text] of [["en", "Hydroculture · water by the gauge"], ["de", "Hydrokultur · giessen nach Anzeiger"],
    ["pl", "Hydrokultura · podlewaj według wskaźnika"]]) {
    const card = discoverCard({ lang, plants: [plant("Dragon tree", HYDRO)] });
    const tile = card.shadowRoot.querySelector(".plant");
    assert.equal(action(card), "", lang);
    assert.equal(tile.dataset.state, "good", lang);
    assert.equal(tile.querySelector(".meta").textContent, text, lang);
    assert.equal(tile.querySelector("svg.chart").innerHTML, "", lang);
    const hidden = [...tile.querySelectorAll(".g")].filter((g) => g.style.visibility === "hidden").map((g) => g.dataset.k);
    assert.deepEqual(hidden, ["conductivity", "moisture"], lang);
  }
  const dark = discoverCard({ lang: "en", plants: [plant("Dragon tree", { ...HYDRO, max_brightness: 100 })] });
  assert.equal(action(dark), "More light");
  assert.equal(dark.shadowRoot.querySelector(".plant").dataset.state, "need");
});

test("hydroculture plants never count as thirsty and sort after a dry soil plant", () => {
  const card = discoverCard({ lang: "en", plants: [plant("Dragon tree", HYDRO), plant("Fern", { moisture: 5 })],
    config: { title: "Plants" } });
  assert.deepEqual(names(card), ["Fern", "Dragon tree"]);
  assert.equal(card.shadowRoot.querySelector(".title").textContent, "Plants · to water: 1");
});

test("a list item may say medium: hydroculture", () => {
  const card = document.createElement("plants-card");
  card.setConfig({ plants: [{ entity: "plant.p0", medium: "hydroculture" }] });
  card.hass = { locale: { language: "en" }, states: { "plant.p0": { state: "ok", attributes: { ...HEALTHY, moisture: 0 } } },
    callWS: async () => ({}) };
  assert.equal(action(card), "");
  assert.equal(card.shadowRoot.querySelector(".meta").textContent, "Hydroculture · water by the gauge");
});

// The classic Ramka's notice pill (notices-card, SPEC-080) at the top right covers the list's header
// when the list is the top of the Plants page. While the pill's published box reaches into the header,
// the header alone starts below it (the photo column's width follows the rows' new height); lower on
// its page and without a pill nothing changes.
test("no notice pill: the list's header and rows as before, the card unmarked", async () => {
  const { publishPill } = await import("./lib/notice-pill.js");
  publishPill(null);
  globalThis.localStorage = window.localStorage;
  window.localStorage.setItem("domosenso.ramka.plants.page", "1");
  const card = discoverCard({ lang: "en", plants: ["A", "B", "C", "D", "E"].map((n) => plant(n)), attach: true });
  try {
    const css = card.shadowRoot.querySelector("style").textContent.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
    assert.ok(css.includes(".row.top { background: none; border: none; color: var(--secondary-text-color); font-size: calc(3 * var(--u)); }"));
    const added = css.split("}").filter((r) => r.includes("pill-"));
    assert.ok(added.length > 0);
    for (const r of added) assert.match(r.trim(), /^:host\(\[data-pill-clear\]\)/, r);
    assert.equal(card.hasAttribute("data-pill-clear"), false);
    assert.equal(card.shadowRoot.querySelector(".list").style.getPropertyValue("--rh"), "calc((100cqh - 18cqh - var(--pill-excess, 0px)) / 5)");
    assert.equal(card.shadowRoot.querySelector(".list").style.getPropertyValue("--pill-shift"), "0px");
  } finally { card.remove(); delete globalThis.localStorage; }
});

test("the notice pill over the list marks the card; lower on its page it does not", async () => {
  const { publishPill } = await import("./lib/notice-pill.js");
  globalThis.localStorage = window.localStorage;
  window.localStorage.setItem("domosenso.ramka.plants.page", "1");
  const card = discoverCard({ lang: "en", plants: ["A", "B", "C", "D", "E"].map((n) => plant(n)), attach: true });
  try {
    let top = 22;
    card.shadowRoot.querySelector(".list").getBoundingClientRect = () => ({ left: 30, right: window.innerWidth - 30, top, bottom: top + 600, width: window.innerWidth - 60, height: 600 });
    publishPill({ width: 300, bottom: 60 });
    assert.equal(card.hasAttribute("data-pill-clear"), true);
    assert.equal(card.style.getPropertyValue("--pill-clear-y"), "50px");
    const css = card.shadowRoot.querySelector("style").textContent.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
    assert.ok(css.includes(":host([data-pill-clear]) .list { --pill-excess: calc(var(--pill-clear-y) - var(--pill-shift, 0px)); }"));
    assert.ok(css.includes(":host([data-pill-clear]) .list > .row { position: relative; top: var(--pill-shift, 0px); }"));
    assert.ok(css.includes(":host([data-pill-clear]) .row.top { padding-top: var(--pill-excess); }"));
    publishPill(null);
    assert.equal(card.hasAttribute("data-pill-clear"), false);
    top = 300;
    publishPill({ width: 300, bottom: 60 });
    assert.equal(card.hasAttribute("data-pill-clear"), false);
  } finally { card.remove(); publishPill(null); delete globalThis.localStorage; }
});

// Tile pages, the Plants page's default view: the grid of tiles starts below the pill, so every tile
// keeps the same size and the top-right tile's name stays clear. Removed from the page, the card stops
// listening.
test("the notice pill over a tile page: the grid starts below it; a removed card stops listening", async () => {
  const { publishPill } = await import("./lib/notice-pill.js");
  delete globalThis.localStorage;
  const card = discoverCard({ lang: "en", plants: ["A", "B", "C", "D"].map((n) => plant(n)), attach: true });
  try {
    const page = card.shadowRoot.querySelector(".page");
    assert.ok(page.isConnected && card.shadowRoot.querySelectorAll(".plant").length === 4);
    page.getBoundingClientRect = () => ({ left: 24, right: window.innerWidth - 24, top: 22, bottom: 700, width: window.innerWidth - 48, height: 678 });
    publishPill({ width: 300, bottom: 60 });
    assert.equal(card.hasAttribute("data-pill-clear"), true);
    assert.equal(card.style.getPropertyValue("--pill-clear-y"), "50px");
    const css = card.shadowRoot.querySelector("style").textContent;
    assert.match(css, /:host\(\[data-pill-clear\]\) \.page \{ padding-top: var\(--pill-clear-y\); \}/);
    publishPill(null);
    assert.equal(card.hasAttribute("data-pill-clear"), false);
    card.remove();
    publishPill({ width: 300, bottom: 60 });
    assert.equal(card.hasAttribute("data-pill-clear"), false, "removed: not listening");
  } finally { card.remove(); publishPill(null); }
});

// Under the pill a list page keeps its rows' height while its empty row tracks can take the header's
// drop (a last page with fewer plants than rows); a full page shares the drop among its rows. The tracks
// come from the card's height and the rows per page (cqh), never from a row's measured height: the same
// on the first layout with the pill already up, after a tile page turns into a list and after a resize.
test("the list's rows under the pill: from the card's height and row count, whatever came first", async () => {
  const { publishPill } = await import("./lib/notice-pill.js");
  delete globalThis.localStorage;
  const nine = ["A", "B", "C", "D", "E", "F", "G", "H", "I"].map((n) => plant(n));   // tiles 0-1, lists 2-3 of 5 rows
  const pageState = (v) => ({ "input_number.pg": { state: String(v), attributes: {} } });
  const config = { per_page: 6, page: "input_number.pg" };
  // Every list and tile grid on the screen's top, under a 300 px pill; a list row measured would be seen.
  const proto = HTMLElement.prototype, real = proto.getBoundingClientRect;
  let rowReads = 0, top = 22;
  proto.getBoundingClientRect = function () {
    if (this.classList?.contains("row")) rowReads++;
    if (this.classList?.contains("list") || this.classList?.contains("page"))
      return { left: 30, right: window.innerWidth - 30, top, bottom: top + 600, width: window.innerWidth - 60, height: 600 };
    return real.call(this);
  };
  const SHIFT = "clamp(0px, calc(1 * (88cqh - var(--pill-clear-y, 0px)) / 4), var(--pill-clear-y, 0px))";
  const RH = "calc((100cqh - 18cqh - var(--pill-excess, 0px)) / 5)";
  const cards = [];
  try {
    publishPill({ width: 300, bottom: 60 });
    // A list page connected with the pill already up.
    const last = discoverCard({ lang: "en", plants: nine, config, states: pageState(3), attach: true });
    cards.push(last);
    const lastList = last.shadowRoot.querySelector(".list");
    assert.equal(lastList.querySelectorAll(".row:not(.top)").length, 4);
    assert.equal(last.hasAttribute("data-pill-clear"), true);
    assert.equal(lastList.style.gridTemplateRows, "auto repeat(5, 1fr)");
    assert.equal(lastList.style.getPropertyValue("--rh"), RH);
    assert.equal(lastList.style.getPropertyValue("--pill-shift"), SHIFT, "the empty track takes the drop");
    // A tile page turning into that list with the pill up: the same tracks.
    const turned = discoverCard({ lang: "en", plants: nine, config, states: pageState(0), attach: true });
    cards.push(turned);
    assert.ok(turned.shadowRoot.querySelector(".page").isConnected);
    assert.equal(turned.hasAttribute("data-pill-clear"), true, "the tile grid under the pill");
    turned.hass = { ...turned._hass, states: { ...turned._hass.states, ...pageState(3) } };
    const turnedList = turned.shadowRoot.querySelector(".list");
    assert.ok(turnedList.isConnected);
    assert.equal(turned.hasAttribute("data-pill-clear"), true);
    assert.equal(turnedList.style.gridTemplateRows, "auto repeat(5, 1fr)");
    assert.equal(turnedList.style.getPropertyValue("--rh"), RH);
    assert.equal(turnedList.style.getPropertyValue("--pill-shift"), SHIFT);
    // A full page: no empty track, the rows share the drop.
    turned.hass = { ...turned._hass, states: { ...turned._hass.states, ...pageState(2) } };
    assert.equal(turnedList.querySelectorAll(".row:not(.top)").length, 5);
    assert.equal(turnedList.style.getPropertyValue("--pill-shift"), "0px");
    assert.equal(turnedList.style.getPropertyValue("--rh"), RH);
    // A resize while marked (the pill's overlap changes): only --pill-clear-y follows; the tracks are
    // expressions of the card's height, never a stale size.
    window.innerWidth = 800;
    top = 10;
    window.dispatchEvent(new Event("resize"));
    assert.equal(last.style.getPropertyValue("--pill-clear-y"), "62px");
    assert.equal(lastList.style.getPropertyValue("--pill-shift"), SHIFT);
    assert.equal(lastList.style.gridTemplateRows, "auto repeat(5, 1fr)");
    assert.equal(rowReads, 0, "no list row is measured");
    publishPill(null);
    assert.equal(last.hasAttribute("data-pill-clear"), false);
  } finally {
    proto.getBoundingClientRect = real;
    window.innerWidth = 1024;
    for (const c of cards) c.remove();
    publishPill(null);
  }
});
