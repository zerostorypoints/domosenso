import { test } from "node:test";
import assert from "node:assert/strict";
import { all, advice, hassOf, load, mountCard, state, words } from "./testing/home.mjs";
import "./energy-advice-card.js";

const at = (days, h, m = 0) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h, m).toISOString(); };
const show = (loads, language, more = {}) => mountCard("energy-advice-card", {
  "sensor.energy_advice": advice(...loads), "sensor.energy_price_now": state(1.1, { unit_of_measurement: "PLN/kWh" }), ...more }, { language });
const verdictOf = (card) => all(card, ".head")[0].dataset.verdict;

const WORDS = {
  en: { now: "Good moment now", any: "Any time is fine", unknown: "Not known right now" },
  de: { now: "Jetzt ist ein guter Moment", any: "Der Zeitpunkt ist egal", unknown: "Gerade nicht bekannt" },
  pl: { now: "Teraz jest dobry moment", any: "Pora bez znaczenia", unknown: "Teraz nie wiadomo" },
};
test("each verdict has its own symbol, words and data-verdict", () => {
  for (const [language, by] of Object.entries(WORDS)) {
    const symbols = new Set();
    for (const [verdict, text] of Object.entries(by)) {
      const card = show([load("dishwasher", verdict)], language);
      assert.match(words(card), new RegExp(text), `${language} ${verdict}`);
      assert.equal(verdictOf(card), verdict);
      symbols.add(all(card, ".head svg")[0].innerHTML);
    }
    symbols.add(all(show([load("dishwasher", "wait", { start: at(0, 23, 59) })], language), ".head svg")[0].innerHTML);
    assert.equal(symbols.size, 4);
  }
});

test("wait names the time, tomorrow by name", () => {
  assert.match(words(show([load("dishwasher", "wait", { start: at(0, 23, 45) })])), /Better wait until 23:45/);
  assert.match(words(show([load("dishwasher", "wait", { start: at(1, 8) })])), /Better wait until tomorrow, 08:00/);
  assert.match(words(show([load("dishwasher", "wait", { start: at(1, 8) })], "pl")), /Lepiej poczekać do jutra, 08:00/);
  assert.match(words(show([load("dishwasher", "wait")])), /Better wait/, "a wait without a time still says what to do");
});

test("the headline is the first load that can start now, else the earliest wait", () => {
  assert.equal(verdictOf(show([load("washer", "wait", { start: at(1, 7) }), load("dishwasher", "now")])), "now");
  assert.match(all(show([load("washer", "wait", { start: at(1, 9) }), load("dishwasher", "wait", { start: at(1, 6) })]), ".head")[0].textContent, /06:00/);
});

test("every load is named in the card's language, a home's own label stays", () => {
  const text = words(show([load("dishwasher", "now"), load("washer", "any"), load("kiln", "now", { label: "Kiln in the shed" }), load("sauna", "now")], "pl"));
  for (const name of ["Zmywarka", "Pralka", "Kiln in the shed", "sauna"]) assert.match(text, new RegExp(name));
});

test("a saving is shown from 0.05 and in the price's currency", () => {
  assert.match(words(show([load("dishwasher", "wait", { start: at(1, 8), saving: 0.34, reason: "dear_zone" })])), /saves 0\.34 zł/);
  assert.doesNotMatch(words(show([load("dishwasher", "wait", { start: at(1, 8), saving: null, reason: "dear_zone" })])), /saves/);
});

test("a tap opens reasons and the day's prices as bars, another closes them", () => {
  const hour = (h) => new Date(Date.now() + h * 3600e3).toISOString();
  const prices = [0, 1, 2].map((h) => ({ start: hour(h), end: hour(h + 1), price: 0.5 + h / 2 }));
  const card = show([load("dishwasher", "now", { reason: "cheap_zone" })], "en", { "sensor.energy_price_ahead": state(3, { prices }) });
  const button = all(card, "[role=button]")[0];
  assert.equal(button.getAttribute("aria-expanded"), "false");
  button.click();
  const opened = all(card, "[role=button]")[0];
  assert.equal(opened.getAttribute("aria-expanded"), "true");
  assert.match(words(card), /electricity is cheap now/);
  assert.equal(all(card, "[data-price]").length, 3);
  assert.match(words(card), /0\.50.*1\.50 zł\/kWh/);
  opened.click();
  assert.equal(all(card, "[data-price]").length, 0);
});

test("one price: no bars, and the reasons still open", () => {
  const card = show([load("dishwasher", "any")]);
  all(card, "[role=button]")[0].click();
  assert.match(words(card), /waiting saves next to nothing/);
});

test("missing entities give the empty line, never an exception", () => {
  for (const states of [{}, { "sensor.energy_advice": state("unavailable") }, { "sensor.energy_advice": state("now", { loads: "x" }) }, { "sensor.energy_advice": state("unknown", { loads: [] }) }]) {
    assert.match(words(mountCard("energy-advice-card", states)), /No advice yet/);
  }
});

test("a new state redraws, an unrelated one does not", () => {
  const card = show([load("dishwasher", "any")]);
  const before = all(card, ".head")[0];
  card.hass = hassOf({ ...card._hass.states, "light.x": state("on") });
  assert.equal(all(card, ".head")[0], before);
  card.hass = hassOf({ ...card._hass.states, "sensor.energy_advice": advice(load("dishwasher", "now")) });
  assert.equal(verdictOf(card), "now");
});

test("a long label wraps and a label is text, not markup", () => {
  const card = show([load("a", "now", { label: "<b>Waschmaschine mit Trocknungsprogramm im Untergeschoss</b>" })], "de");
  assert.equal(all(card, ".rows b").length, 0);
  const css = card.shadowRoot.querySelector("style").textContent;
  const rule = css.match(/\.r \.n \{([^}]*)\}/)[1];
  assert.match(rule, /overflow-wrap/);
  assert.doesNotMatch(rule, /nowrap/);
});

test("a time that makes no difference still says whether electricity is cheap or dear now, in its colour", () => {
  const at_ = (price, reason = "flat") => show([load("washer", "any", { reason })], "pl", { "sensor.energy_price_now": state(price, { unit_of_measurement: "PLN/kWh", cheap_below: 0.7 }) });
  assert.match(words(at_(0.50)), /Tani prąd, można włączać/);
  assert.equal(all(at_(0.50), "[data-load]")[0].dataset.tone, "good");
  assert.match(words(at_(1.10)), /Drogi prąd, ale czekanie nic nie da/);
  assert.equal(all(at_(1.10), "[data-load]")[0].dataset.tone, "none");
  assert.match(words(at_(1.10, "battery")), /Teraz pomoże akumulator/);
});

test("a load that runs says so, and the headline is about the other one", () => {
  const card = show([load("washer", "now"), load("dishwasher", "wait")], "pl", { "sensor.energy_appliances": state(1, { appliances: [{ id: "washer", label: null, running: true }] }) });
  assert.equal(all(card, "[data-verdict]")[0].dataset.verdict, "wait");
  assert.match(all(card, "[data-load=washer]")[0].textContent, /działa/);
});
