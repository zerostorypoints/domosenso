// The Sound map view's room-modes panel (SPEC-083): modesPanel turns the floor plan card's
// `floorplan-modes` detail into the panel's lines, in the screen's language and decimal separator.
import "./testing/dom-env.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { modesPanel } from "./media-screen-views.js";

const TICKS = [{ f: 20, amp: 0 }, { f: 34.3, amp: 0.2 }, { f: 97, amp: 0.4 }, { f: 120, amp: 0.001 }, { f: 250, amp: 0 }];
const FINE = { lead: { f: 97, note: "G2", third: 100, index: 14, decay: 0.8, decaySource: "estimated", left: 0.62 },
  ticks: TICKS, source: "fine", poorFit: false, quietLines: true };
const THIRDS = { lead: { f: 97, note: null, third: 100, index: 14, decay: 0.8, decaySource: "measured", left: 0.62 },
  ticks: TICKS, source: "thirds", poorFit: false, quietLines: true };

function panel(detail, lang, decimal, fmax) {
  const el = document.createElement("div");
  el.innerHTML = modesPanel(detail, lang, decimal, fmax);
  return el;
}
const text = (el) => el.textContent.replace(/\s+/g, " ").trim();

test("panel with fine source (pl): note, frequency, the room's nth tone, ringing, quiet lines; estimated decay", () => {
  const el = panel(FINE, "pl", ",");
  assert.equal(el.querySelector(".note").textContent, "G2");
  assert.equal(el.querySelector(".freq").textContent, "97,0 Hz");
  // The area's name would need Polish declension: the neutral "pomieszczenia" needs none.
  assert.equal(el.querySelector(".index").textContent, "14. ton własny pomieszczenia");
  assert.match(el.querySelector(".ring").textContent, /wybrzmiewa jeszcze 0,6 s/);
  assert.match(el.querySelector(".ring").textContent, /\(szacowany\)/);
  assert.equal(el.querySelector(".lines").textContent, "na pomarańczowych liniach G2 prawie nie słychać");
  assert.equal(el.querySelector(".poor"), null);
});

test("panel with fine source (en and de), a measured decay", () => {
  const measured = { ...FINE, lead: { ...FINE.lead, decaySource: "measured" } };
  const en = panel(measured, "en", ".");
  assert.equal(en.querySelector(".freq").textContent, "97.0 Hz");
  assert.equal(en.querySelector(".index").textContent, "the room's 14th tone");
  assert.match(en.querySelector(".ring").textContent, /keeps ringing 0.6 s/);
  assert.match(en.querySelector(".ring").textContent, /\(measured\)/);
  assert.equal(en.querySelector(".lines").textContent, "on the orange lines G2 is nearly silent");
  const de = panel(measured, "de", ",");
  assert.equal(de.querySelector(".freq").textContent, "97,0 Hz");
  assert.equal(de.querySelector(".index").textContent, "14. Eigenton des Raums");
  assert.match(de.querySelector(".ring").textContent, /klingt noch 0,6 s nach/);
  assert.match(de.querySelector(".ring").textContent, /\(gemessen\)/);
  assert.equal(de.querySelector(".lines").textContent, "auf den orangen Linien ist G2 kaum zu hören");
});

test("en ordinals: 1st, 2nd, 3rd, 11th, 22nd", () => {
  const nth = (index) => panel({ ...FINE, lead: { ...FINE.lead, index } }, "en", ".").querySelector(".index").textContent;
  assert.deepEqual([1, 2, 3, 11, 22].map(nth),
    ["the room's 1st tone", "the room's 2nd tone", "the room's 3rd tone", "the room's 11th tone", "the room's 22nd tone"]);
});

test("panel with thirds: 'bas około 100 Hz', no note anywhere", () => {
  const el = panel({ ...THIRDS, lead: { ...THIRDS.lead, note: "G2" } }, "pl", ",");
  assert.equal(el.querySelector(".note").textContent, "bas około 100 Hz");
  assert.ok(el.querySelector(".note").classList.contains("third"));
  assert.doesNotMatch(text(el), /G2|ton własny|97/, "no note, no mode, no fine frequency");
  assert.equal(panel(THIRDS, "en", ".").querySelector(".note").textContent, "bass around 100 Hz");
});

test("poorFit adds 'model słabo tu pasuje' (en 'the model fits poorly here')", () => {
  assert.equal(panel({ ...FINE, poorFit: true }, "pl", ",").querySelector(".poor").textContent, "model słabo tu pasuje");
  assert.equal(panel({ ...FINE, poorFit: true }, "en", ".").querySelector(".poor").textContent, "the model fits poorly here");
  assert.equal(panel({ ...FINE, poorFit: true }, "de", ",").querySelector(".poor").textContent, "das Modell passt hier schlecht");
});

test("the panel ticks span 20 Hz to fmax on a log axis; the lead in the accent", () => {
  const el = panel(FINE, "en", ".", 250);
  const ticks = [...el.querySelectorAll(".ticks .tick")];
  assert.equal(ticks.length, TICKS.length);
  const x = (t) => Number(t.getAttribute("x"));
  assert.equal(x(ticks[0]), 0, "20 Hz at the left edge");
  assert.equal(x(ticks[4]), 1000, "fmax at the right edge");
  const mid = 1000 * Math.log(97 / 20) / Math.log(250 / 20);
  assert.ok(Math.abs(x(ticks[2]) - mid) < 1, `97 Hz on the log axis: ${x(ticks[2])} vs ${mid}`);
  assert.ok(ticks[2].classList.contains("lead"), "the lead tick");
  assert.equal(el.querySelectorAll(".ticks .tick.lead").length, 1);
  assert.ok(ticks[1].classList.contains("on"), "a tone that plays is lit");
  assert.ok(!ticks[3].classList.contains("on") && !ticks[0].classList.contains("on"), "silent tones are not");
  assert.equal(x(panel(FINE, "en", ".", 125).querySelectorAll(".ticks .tick")[4]), 1000, "beyond fmax: clamped to the edge");
});

test("the ringing line shortens with the time left", () => {
  const w = (left) => panel({ ...FINE, lead: { ...FINE.lead, left } }, "en", ".").querySelector(".ring .bar b").style.width;
  assert.equal(w(0.8), "100%");
  assert.equal(w(0.4), "50%");
  assert.equal(w(0), "0%");
});

test("a quiet room (lead null): a calm line, the ticks unlit, never NaN", () => {
  const el = panel({ lead: null, ticks: TICKS.map((t) => ({ ...t, amp: 0 })), source: "thirds", poorFit: false, quietLines: false }, "pl", ",");
  assert.equal(el.querySelector(".note").textContent, "w basie cisza");
  assert.equal(el.querySelector(".freq"), null);
  assert.equal(el.querySelectorAll(".ticks .tick.on").length, 0);
  assert.doesNotMatch(text(el), /NaN|undefined|Infinity/);
  assert.doesNotMatch(panel(null, "en", ".").textContent, /NaN|undefined/);
});

test("water draws no quiet lines: the panel does not mention them", () => {
  assert.equal(panel({ ...FINE, quietLines: false }, "en", ".").querySelector(".lines"), null);
});
