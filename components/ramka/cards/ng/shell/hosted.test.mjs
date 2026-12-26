import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { mountHosted } from "./hosted.js";

const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));

class FakePlan extends HTMLElement {
  setConfig(c) { this.config = c; }
  set hass(h) { this._hass = h; this.hassSets = (this.hassSets ?? 0) + 1; }
  get hass() { return this._hass; }
}
customElements.define("fake-plan-card", FakePlan);

test("a defined card is created with its config and gets every hass", async () => {
  const host = document.createElement("div");
  const hass = { states: {} };
  const h = mountHosted(host, "custom:fake-plan-card", { layers: ["climate"] }, hass, { empty: "No plan" });
  await settle();
  const el = host.querySelector("fake-plan-card");
  assert.ok(el);
  assert.deepEqual(el.config, { type: "custom:fake-plan-card", layers: ["climate"] });
  assert.equal(el.hass, hass);
  const next = { states: { a: 1 } };
  h.update(next);
  assert.equal(el.hass, next);
  h.destroy();
  assert.equal(host.querySelector("fake-plan-card"), null);
});

test("Home Assistant's card helpers create the card when they exist", async () => {
  const host = document.createElement("div");
  const made = [];
  window.loadCardHelpers = async () => ({ createCardElement: (c) => { made.push(c); const e = document.createElement("fake-plan-card"); e.setConfig(c); return e; } });
  try {
    mountHosted(host, "custom:fake-plan-card", { edit: false }, {}, { empty: "No plan" });
    await settle();
    assert.deepEqual(made, [{ type: "custom:fake-plan-card", edit: false }]);
    assert.ok(host.querySelector("fake-plan-card"));
  } finally { delete window.loadCardHelpers; }
});

test("a card that is not installed leaves an empty-state line, never an error", async () => {
  const host = document.createElement("div");
  const h = mountHosted(host, "custom:missing-card-x", {}, {}, { empty: "The floor plan is not installed", wait: 10 });
  await settle(40);
  assert.equal(host.querySelector(".hosted-empty")?.textContent, "The floor plan is not installed");
  h.update({});
  h.destroy();
});

test("a card defined after the wait replaces the empty line", async () => {
  const host = document.createElement("div");
  mountHosted(host, "custom:late-plan-card", {}, { states: {} }, { empty: "none", wait: 5 });
  await settle(20);
  assert.ok(host.querySelector(".hosted-empty"));
  customElements.define("late-plan-card", class extends FakePlan {});
  await settle();
  assert.equal(host.querySelector(".hosted-empty"), null);
  assert.ok(host.querySelector("late-plan-card"));
});

test("a card whose setConfig throws shows the empty line", async () => {
  customElements.define("bad-plan-card", class extends HTMLElement { setConfig() { throw new Error("bad"); } });
  const host = document.createElement("div");
  mountHosted(host, "custom:bad-plan-card", {}, {}, { empty: "none" });
  await settle();
  assert.ok(host.querySelector(".hosted-empty"));
});

test("destroyed before the card is ready, nothing is added", async () => {
  const host = document.createElement("div");
  const h = mountHosted(host, "custom:fake-plan-card", {}, {}, { empty: "none" });
  h.destroy();
  await settle();
  assert.equal(host.children.length, 0);
});

test("a card whose hass setter throws leaves the empty line, not an error", async () => {
  customElements.define("angry-hass-card", class extends HTMLElement { setConfig() {} set hass(_) { throw new Error("no"); } });
  const host = document.createElement("div");
  mountHosted(host, "custom:angry-hass-card", {}, {}, { empty: "none" });
  await settle(20);
  assert.equal(host.querySelector("angry-hass-card"), null);
  assert.equal(host.querySelector(".hosted-empty")?.textContent, "none");
});

// Home Assistant's createCardElement does not throw on a bad config: it returns its error card
// (hui-error-card, a dark-red bar with an icon). That is a failure too: the empty line and onFail.
test("Home Assistant's error card for a rejected config is never shown: the empty line and onFail", async () => {
  customElements.define("picky-plan-card", class extends HTMLElement { setConfig(c) { if (c.bad) throw new Error("bad"); } set hass(_) {} });
  const host = document.createElement("div");
  let failed = 0;
  window.loadCardHelpers = async () => ({ createCardElement: (c) => {
    const tag = c.type.replace(/^custom:/, "");
    try { const e = document.createElement(tag); e.setConfig(c); return e; } catch { return document.createElement("hui-error-card"); }
  } });
  try {
    mountHosted(host, "custom:picky-plan-card", { bad: true }, {}, { empty: "none", onFail: () => { failed += 1; } });
    await settle();
    assert.equal(host.querySelector("hui-error-card"), null);
    assert.equal(host.querySelector(".hosted-empty")?.textContent, "none");
    assert.equal(failed, 1);
  } finally { delete window.loadCardHelpers; }
});

test("a setConfig that throws calls onFail too", async () => {
  customElements.define("bad-plan-card-2", class extends HTMLElement { setConfig() { throw new Error("bad"); } });
  const host = document.createElement("div");
  let failed = 0;
  mountHosted(host, "custom:bad-plan-card-2", {}, {}, { empty: "", onFail: () => { failed += 1; } });
  await settle();
  assert.equal(failed, 1);
});

test("what the host gives with an update is set on the card, also before it exists; a card that throws on it leaves the empty line", async () => {
  class Given extends HTMLElement { setConfig() {} set hass(h) { this.got = [...(this.got ?? []), h]; if (h.bad) throw new Error("no"); } }
  customElements.define("given-card", Given);
  const host = document.createElement("div"); document.body.append(host);
  const h = mountHosted(host, "custom:given-card", {}, { n: 1 }, { empty: "nothing" });
  h.update({ n: 2 }, { run: "a" });
  await new Promise((r) => setTimeout(r, 0));
  const card = host.querySelector("given-card");
  assert.deepEqual([card.run, card.got.at(-1).n], ["a", 2]);
  h.update({ n: 3 }, { run: null });
  assert.equal(card.run, null);
  h.update({ bad: true });
  assert.deepEqual([host.querySelector("given-card"), host.textContent], [null, "nothing"]);
  h.update({ n: 4 });
  h.destroy(); host.remove();
});
