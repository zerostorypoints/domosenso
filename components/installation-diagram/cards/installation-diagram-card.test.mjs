import "./testing/dom-env.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import "./installation-diagram-card.js";
import { CHANGEOVER, DAY, DIAGRAM, SCENES, statesOf, WIRED } from "./testing/home.mjs";

function mount(states, lang = "en") {
  const card = document.createElement("installation-diagram-card");
  card.setConfig({ type: "custom:installation-diagram-card" });
  card.hass = { states, locale: { language: lang } };
  document.body.append(card);
  return card;
}
const block = (card, id) => card.shadowRoot.querySelector(`[data-block="${id}"]`);
const said = (card, id) => [...block(card, id).querySelectorAll("text")].filter((e) => !e.closest(".sy")).map((e) => e.textContent).filter(Boolean).join(" | ");
const line = (card, id) => card.shadowRoot.querySelector(`[data-line="${id}"]`);
const panel = (card) => card.shadowRoot.querySelector(".panel");
const text = (e) => e.textContent.replace(/\s+/g, " ").trim();

test("a block says its name, its value with its certainty, and what it does", () => {
  const card = mount(statesOf(SCENES.night));
  assert.equal(said(card, "grid"), "Grid | 2.3 kW | buying");
  assert.equal(said(card, "workshop"), "Workshop | ≈ 2.0 kW | saw, compressor, | heater");
  assert.equal(said(card, "battery"), "Battery | 0 W | 64 %, at rest");
  assert.equal(said(card, "solar"), "Solar panels | 0 W | position not known");
  assert.equal(said(card, "string"), "String inverter | ~ 0 W | no flow");
  assert.equal(said(mount(statesOf(SCENES.string)), "solar"), "Solar panels | ~ 2.4 kW");
  assert.equal(said(mount(statesOf(SCENES.sun)), "battery"), "Battery | 1.2 kW | 64 %, charging");
});

test("a block with a level is filled that far; one whose level nobody knows, or without one, is not", () => {
  const states = (level) => ({ ...statesOf({ ...SCENES.night, level }) }), card = mount(states(19)), fill = () => block(card, "battery").querySelector(".level");
  const at = () => [...block(card, "battery").querySelectorAll("stop")].slice(2).map((s) => s.getAttribute("offset"));
  assert.deepEqual([at(), fill().style.display], [["19%", "19%"], ""]);
  assert.equal(fill().getAttribute("fill"), `url(#${block(card, "battery").querySelector("linearGradient").id})`);
  const drawn = fill();
  for (const [level, offset] of [[64, "64%"], [104, "100%"]]) { card.hass = { states: states(level), locale: { language: "en" } }; assert.deepEqual(at(), [offset, offset]); }
  assert.equal(fill(), drawn, "only its value changes");
  for (const [level, known] of [["unavailable", false], ["x", false], [0, true]]) {
    card.hass = { states: states(level), locale: { language: "en" } };
    assert.deepEqual([fill().style.display, block(card, "battery").hasAttribute("data-level")], [known ? "" : "none", known]);
  }
  assert.deepEqual(at(), ["0%", "0%"]);
  assert.equal(block(card, "grid").querySelector(".level"), null);
});

test("a block with a peak says how much of it that is, and is filled that far", () => {
  const diagram = { ...DIAGRAM, blocks: DIAGRAM.blocks.map((b) => (b.id === "solar" ? { ...b, peak: 5200 } : b)) };
  const card = mount(statesOf(SCENES.sun, diagram)), show = (scene) => { card.hass = { states: statesOf(scene, diagram), locale: { language: "en" } }; };
  const solar = () => block(card, "solar"), at = () => solar().querySelectorAll("stop")[2].getAttribute("offset");
  assert.deepEqual([said(card, "solar"), at()], ["Solar panels | 2.6 kW | 50 % of peak", "50%"]);
  solar().dispatchEvent(new Event("click"));
  assert.match(text(panel(card)), /Highest power 5\.2 kW/);
  show({ ...SCENES.sun, pv: 5720 });
  assert.deepEqual([said(card, "solar"), at()], ["Solar panels | 5.7 kW | 110 % of peak", "100%"]);
  show(SCENES.night);
  assert.deepEqual([said(card, "solar"), at(), solar().hasAttribute("data-level")], ["Solar panels | 0 W | 0 % of peak", "0%", true]);
  show({ ...SCENES.sun, green: null });
  assert.equal(solar().hasAttribute("data-level"), false);
});

test("lines carry the source's colour; what is off or not known is dashed and does not run", () => {
  const card = mount(statesOf(SCENES.battery));
  assert.equal(line(card, "house workshop").getAttribute("data-main"), "battery");
  assert.equal(line(card, "house rest").getAttribute("data-main"), "grid");
  assert.ok(line(card, "solar string").hasAttribute("data-dashed"));
  assert.equal(line(card, "solar string").nextSibling.style.display, "none");
});

test("each kind has its symbol and shape; circuits take the colour of what feeds them", () => {
  const card = mount(statesOf(SCENES.battery)), shape = (id) => block(card, id).querySelector(".shape").getAttribute("rx");
  assert.match(block(card, "main").querySelector(".sy").innerHTML, /Wh/);
  assert.equal(new Set(["grid", "main", "hybrid", "solar", "battery", "workshop"].map((id) => block(card, id).querySelector(".sy").innerHTML)).size, 6);
  assert.deepEqual([shape("grid"), shape("hybrid"), shape("workshop")], ["42", "10", "20"]);
  assert.match(block(card, "workshop").style.getPropertyValue("--fed"), /--s3/);
  assert.match(block(card, "rest").style.getPropertyValue("--fed"), /--s1/);
  assert.ok(block(card, "backed").querySelector("[data-backed]") && !block(card, "workshop").querySelector("[data-backed]"));
});

test("a switch and a contactor stand on their lines, open, closed or not known", () => {
  const at = (scene, id) => card(scene).shadowRoot.querySelector(`[data-contact="${id}"]`), card = (scene) => mount(statesOf(SCENES[scene]));
  const said = (scene, id) => [at(scene, id).getAttribute("data-position"), at(scene, id).textContent];
  assert.deepEqual([said("sun", "solar hybrid"), said("sun", "solar string")], [["on", ""], ["off", ""]]);
  assert.deepEqual([said("night", "solar hybrid"), said("night", "string green")], [["unknown", "?"], ["off", ""]]);
  assert.deepEqual(said("string", "string green"), ["on", ""]);
  assert.equal(card("sun").shadowRoot.querySelectorAll("[data-contact]").length, 3);
});

test("a missing reading is a dash with words, never a zero", () => {
  const card = mount(statesOf({ ...SCENES.night, main: null }));
  assert.equal(said(card, "grid"), "Grid | — | no reading");
  assert.equal(line(card, "grid main").hasAttribute("data-main"), false);
  assert.doesNotMatch(text(card.shadowRoot), /NaN|undefined|null/);
});

test("an outage says so, and which circuits go on", () => {
  const card = mount(statesOf(SCENES.outage));
  assert.equal(card.shadowRoot.querySelector(".alarm").hidden, false);
  assert.equal(said(card, "grid"), "Grid | no power");
  assert.equal(said(card, "workshop"), "Workshop | no power | saw, compressor, | heater");
  assert.ok(block(card, "workshop").hasAttribute("data-off") && !block(card, "backed").hasAttribute("data-off"));
  assert.equal(line(card, "hybrid backed").getAttribute("data-main"), "battery");
  assert.equal(mount(statesOf(SCENES.night)).shadowRoot.querySelector(".alarm").hidden, true);
});

test("a tap or Enter opens a block's readings; the button, Escape or a second tap close them", () => {
  const card = mount(statesOf(SCENES.battery));
  block(card, "hybrid").dispatchEvent(new window.Event("click"));
  assert.match(text(panel(card)), /Hybrid inverter.*Inverter losses 58 W.*to Green meter 700 W · Battery 100 %.*from Battery 880 W/);
  panel(card).querySelector("button").click();
  assert.equal(panel(card).hidden, true);
  block(card, "workshop").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter" }));
  assert.match(text(panel(card)), /Workshop.*calculated ≈ 800 W.*Grid 13 %, Battery 87 %/);
  const button = panel(card).querySelector("button");
  card.hass = { states: statesOf({ ...SCENES.battery, main: [300, 200, 200] }), locale: { language: "en" } };
  assert.equal(panel(card).querySelector("button"), button, "a new reading keeps the panel and its focus");
  assert.match(text(panel(card)), /≈ 900 W/);
  panel(card).dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
  assert.equal(panel(card).hidden, true);
});

test("new readings keep the drawing, a new description draws it again", () => {
  const states = statesOf(SCENES.night), card = mount(states), drawn = block(card, "grid");
  card.hass = { states: statesOf(SCENES.sun), locale: { language: "en" } };
  assert.equal(block(card, "grid"), drawn);
  assert.match(said(card, "grid"), /selling/);
  const other = structuredClone(states["sensor.installation_diagram"]);
  other.attributes.diagram.blocks[0].label = "Town";
  card.hass = { states: { ...states, "sensor.installation_diagram": other }, locale: { language: "en" } };
  assert.match(said(card, "grid"), /^Town/);
});

test("without a description one line says so; it comes with the entity", () => {
  const card = mount({});
  assert.equal(text(card.shadowRoot.querySelector(".empty")), "No installation is described yet");
  card.hass = { states: statesOf(SCENES.night), locale: { language: "en" } };
  assert.ok(block(card, "grid"));
});

test("three languages", () => {
  for (const [lang, word] of [["pl", "pobór"], ["de", "Bezug"]]) assert.match(said(mount(statesOf(SCENES.night), lang), "grid"), new RegExp(word));
});

test("each phase has its own wire, contact, colour and arrow", () => {
  const card = mount(statesOf(SCENES.string, WIRED)), all = (sel) => [...card.shadowRoot.querySelectorAll(sel)];
  assert.deepEqual(all('[data-contact="string behind"]').map((e) => [e.getAttribute("data-phase"), e.getAttribute("data-position")]), [["l1", "on"], ["l2", "on"], ["l3", "on"]]);
  assert.equal(all(".link").length, 1);
  const main = all('[data-line="bus_main tap_workshop"]').map((e) => e.getAttribute("data-main"));
  assert.deepEqual(main, ["solar", "solar", "solar"]);
  const arrows = all('[data-arrow="bus_main tap_workshop"]');
  assert.deepEqual(arrows.map((e) => /rotate\(180\)/.test(e.getAttribute("transform"))), [true, true, true], "the sun feeds the grid");
  const night = mount(statesOf(SCENES.night, WIRED)), at = night.shadowRoot.querySelectorAll('[data-arrow="grid main"]');
  assert.deepEqual([...at].map((e) => e.style.display), ["", "", "none"], "L3 rests");
});

test("lines that feed one block from two junctions are one mix, and the larger gives the colour", () => {
  const small = { from: "behind", to: "workshop", phases: { l2: { sum: [{ entity: "sensor.port" }] } } };
  const card = mount(statesOf({ main: [0, 1600, 0], green: [0, -200, 0], port: 200 }, { ...WIRED, lines: [small, ...WIRED.lines] }));
  block(card, "workshop").dispatchEvent(new window.Event("click"));
  const rows = [...card.shadowRoot.querySelectorAll(".panel .k")].map((e) => e.textContent);
  assert.equal(rows.filter((r) => /100 %/.test(r)).length, 1, rows.join("|"));
  assert.match(block(card, "workshop").style.getPropertyValue("--fed"), /--s1/);
});

test("a current transformer is drawn and explained", () => {
  const root = mount(statesOf(SCENES.night, WIRED)).shadowRoot;
  assert.equal(root.querySelectorAll("circle.ct").length, 1);
  root.querySelector(".key").click();
  assert.match(root.querySelector(".rows").textContent, /CT/);
  assert.equal(mount(statesOf(SCENES.night)).shadowRoot.querySelectorAll(".ct").length, 0);
});

test("the legend is behind its button, in the panel of the readings", () => {
  const card = mount(statesOf(SCENES.battery)), key = card.shadowRoot.querySelector(".key");
  assert.equal(card.shadowRoot.querySelectorAll(".legend").length, 0);
  key.click();
  assert.equal(panel(card).hidden, false);
  assert.match(text(panel(card)), /Legend.*Grid.*Meter.*Circuits.*calculated.*estimate/);
  block(card, "workshop").dispatchEvent(new window.Event("click"));
  assert.match(text(panel(card)), /^Workshop/);
  key.click();
  key.click();
  assert.equal(panel(card).hidden, true);
  assert.equal(card.shadowRoot.activeElement, key);
});

test("a block's panel has the same rows whatever flows", () => {
  for (const diagram of [undefined, WIRED]) {
    const scenes = [...Object.values(SCENES), {}].map((x) => statesOf(x, diagram));
    const silent = Object.fromEntries(Object.entries(scenes[0]).map(([id, x]) => [id, id === "sensor.installation_diagram" ? x : { ...x, state: "unavailable" }]));
    const counts = [...scenes, silent].map((states) => {
      const card = mount(states);
      return [...card.shadowRoot.querySelectorAll("[data-block]")].map((g) => {
        g.dispatchEvent(new window.Event("click"));
        return `${g.dataset.block} ${panel(card).querySelectorAll(".k").length}`;
      }).join(", ");
    });
    assert.equal(new Set(counts).size, 1, [...new Set(counts)].join("\n"));
  }
});

test("far: larger words by an attribute, and it comes off again", () => {
  const card = document.createElement("installation-diagram-card");
  card.setConfig({ far: true });
  assert.equal(card.hasAttribute("data-far"), true);
  card.setConfig({});
  assert.equal(card.hasAttribute("data-far"), false);
});

test("a changeover contact stands on the inverter in use, or between them", () => {
  for (const [scene, to, ask] of [["night", "unknown", "?"], ["sun", "hybrid", ""], ["string", "string", ""]]) {
    const card = mount(statesOf(SCENES[scene], CHANGEOVER)), all = card.shadowRoot.querySelectorAll("[data-changeover]"), trunk = card.shadowRoot.querySelector('[data-trunk="pv"]');
    assert.deepEqual([all.length, all[0].dataset.position, all[0].querySelector("text").textContent], [1, to, ask], scene);
    assert.equal(card.shadowRoot.querySelectorAll('[data-contact^="solar"]').length, 0);
    assert.equal(trunk.hasAttribute("data-dashed"), to === "unknown", scene);
    assert.equal(trunk.hasAttribute("data-main"), to !== "unknown", scene);
  }
});

test("the day: its numbers, and the zones that add up to 100 %", () => {
  const states = statesOf(SCENES.night, CHANGEOVER), card = mount({ ...states, ...DAY }), today = () => [...card.shadowRoot.querySelectorAll(".today text")].map((e) => e.textContent);
  assert.deepEqual(today(), ["Used today", "12.4 kWh", "Energy from the grid", "10.0 kWh", "Energy from the sun", "3.2 kWh", "Day 60 % · 6.0 kWh", "Night 40 % · 4.0 kWh"]);
  const [a, b] = [...card.shadowRoot.querySelectorAll(".part")].map((e) => [Number(e.getAttribute("x")), Number(e.getAttribute("width"))]);
  assert.ok(Math.abs(a[0] + a[1] - b[0]) < 0.2 && a[1] > b[1]);
  card.hass = { states: { ...states, ...DAY, "sensor.used": { state: "unavailable", attributes: {} }, "sensor.zones": { state: "0", attributes: { zones: { dear: 0, cheap: 0 } } } }, locale: { language: "en" } };
  assert.deepEqual([today()[1], today()[6], today()[7]], ["—", "Day —", "Night —"]);
  assert.equal(mount(statesOf(SCENES.night, WIRED)).shadowRoot.querySelector(".today"), null);
});
