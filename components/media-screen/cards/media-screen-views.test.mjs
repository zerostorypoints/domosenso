// The Sound map view's room-modes panel (SPEC-083): modesPanel turns the floor plan card's
// `floorplan-modes` detail into the panel's lines, in the screen's language and decimal separator.
import "./testing/dom-env.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { modesPanel, modesLead, viewStyle } from "./media-screen-views.js";

const TICKS = [{ f: 20, amp: 0, index: 1 }, { f: 34.3, amp: 0.2, index: 5 }, { f: 97, amp: 0.4, index: 14 },
  { f: 120, amp: 0.001, index: 18 }, { f: 250, amp: 0, index: 40 }];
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

test("panel with fine source (pl): note, frequency, the room's nth tone, ringing, loudest places; estimated decay", () => {
  const el = panel(FINE, "pl", ",");
  assert.equal(el.querySelector(".note").textContent, "G2");
  assert.equal(el.querySelector(".freq").textContent, "97,0 Hz");
  // The area's name would need Polish declension: the neutral "pomieszczenia" needs none.
  // Which tone it is shares the sentence's one line: it shows once the sentence is over.
  const over = (lang, dec) => panel({ ...FINE, lead: { ...FINE.lead, since: 9 } }, lang, dec);
  assert.equal(el.querySelector(".index"), null);
  assert.equal(over("pl", ",").querySelector(".index").textContent, "14. ton własny pomieszczenia");
  assert.match(el.querySelector(".ring").textContent, /wybrzmiewa jeszcze 0,6 s/);
  assert.match(el.querySelector(".ring").textContent, /\(szacowany\)/);
  assert.equal(el.querySelector(".lines").textContent, "pomarańczowe: tu G2 dudni najmocniej");
  assert.equal(el.querySelector(".poor"), null);
});

test("panel with fine source (en and de), a measured decay", () => {
  const measured = { ...FINE, lead: { ...FINE.lead, decaySource: "measured" } };
  const en = panel(measured, "en", ".");
  assert.equal(en.querySelector(".freq").textContent, "97.0 Hz");
  const over = (lang, dec) => panel({ ...measured, lead: { ...measured.lead, since: 9 } }, lang, dec);
  assert.equal(over("en", ".").querySelector(".index").textContent, "the room's 14th tone");
  assert.match(en.querySelector(".ring").textContent, /keeps ringing 0.6 s/);
  assert.match(en.querySelector(".ring").textContent, /\(measured\)/);
  assert.equal(en.querySelector(".lines").textContent, "orange: where G2 booms loudest");
  const de = panel(measured, "de", ",");
  assert.equal(de.querySelector(".freq").textContent, "97,0 Hz");
  assert.equal(over("de", ",").querySelector(".index").textContent, "14. Eigenton des Raums");
  assert.match(de.querySelector(".ring").textContent, /klingt noch 0,6 s nach/);
  assert.match(de.querySelector(".ring").textContent, /\(gemessen\)/);
  assert.equal(de.querySelector(".lines").textContent, "orange: hier dröhnt G2 am stärksten");
});

test("en ordinals: 1st, 2nd, 3rd, 11th, 22nd", () => {
  const nth = (index) => panel({ ...FINE, lead: { ...FINE.lead, index, since: 9 } }, "en", ".").querySelector(".index").textContent;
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
  assert.equal(w(0.06), "8%");
});

test("a quiet room (lead null): a calm line, the ticks unlit, never NaN", () => {
  const el = panel({ lead: null, ticks: TICKS.map((t) => ({ ...t, amp: 0 })), source: "thirds", poorFit: false, quietLines: false }, "pl", ",");
  assert.equal(el.querySelector(".note").textContent, "w basie cisza");
  assert.equal(el.querySelector(".freq"), null);
  assert.equal(el.querySelectorAll(".ticks .tick.on").length, 0);
  assert.doesNotMatch(text(el), /NaN|undefined|Infinity/);
  assert.doesNotMatch(panel(null, "en", ".").textContent, /NaN|undefined/);
});

test("water draws no lead places: the panel does not mention them", () => {
  assert.equal(panel({ ...FINE, quietLines: false }, "en", ".").querySelector(".lines"), null);
});

// ---- Task 7 review ------------------------------------------------------------------------------

test("thirds' loudest places in Polish: 'ten bas dudni najmocniej'", () => {
  assert.equal(panel(THIRDS, "pl", ",").querySelector(".lines").textContent,
    "pomarańczowe: tu ten bas dudni najmocniej");
  assert.equal(panel(THIRDS, "de", ",").querySelector(".lines").textContent, "orange: hier dröhnt dieser Bass am stärksten");
  assert.equal(panel(THIRDS, "en", ".").querySelector(".lines").textContent, "orange: where this bass booms loudest");
});

test("the lead tick is found by the mode's index: a degenerate room with two tones at one f lights one", () => {
  const ticks = [{ f: 40, amp: 0.3, index: 2 }, { f: 50, amp: 0.5, index: 3 }, { f: 50, amp: 0.5, index: 4 }];
  const el = panel({ ...FINE, lead: { ...FINE.lead, f: 50, index: 4 }, ticks }, "en", ".");
  const all = [...el.querySelectorAll(".ticks .tick")];
  assert.equal(el.querySelectorAll(".ticks .tick.lead").length, 1);
  assert.ok(all[2].classList.contains("lead"), "the fourth tone, not the third at the same f");
  assert.ok(all[1].classList.contains("on") && !all[1].classList.contains("lead"));
});

test("the third under 40 Hz keeps its decimal when it is not whole: 31,5, not 32", () => {
  const at = (third, lang = "pl", dec = ",") => panel({ ...THIRDS, lead: { ...THIRDS.lead, f: third, third } }, lang, dec)
    .querySelector(".note").textContent;
  assert.equal(at(31.5), "bas około 31,5 Hz");
  assert.equal(at(31.5, "en", "."), "bass around 31.5 Hz");
  assert.equal(at(25), "bas około 25 Hz");
  assert.equal(at(63), "bas około 63 Hz");
  assert.equal(at(100), "bas około 100 Hz");
});

test("no ringing line once 0.05 s or less is left", () => {
  const ring = (left) => panel({ ...FINE, lead: { ...FINE.lead, left } }, "en", ".").querySelector(".ring");
  assert.equal(ring(0.05), null);
  assert.equal(ring(0), null);
  assert.ok(ring(0.06));
});

test("the panel's frequency marks have their own class, not the strip's .marks", () => {
  const el = panel(FINE, "en", ".", 250);
  assert.equal(el.querySelector(".marks"), null);
  assert.deepEqual([...el.querySelectorAll(".hz span")].map((x) => x.textContent), ["20 Hz", "50 Hz", "100 Hz", "250 Hz"]);
  const css = viewStyle({ width: 1920, height: 720 });
  assert.doesNotMatch(css, /\.modes-panel \.marks/);
  assert.match(css, /\.modes-panel \.hz/);
});

test("the lead tick's colour: the cover's tint when it has one, else the lead places' orange", () => {
  assert.equal(modesLead({ tint: "#ff8800" }), "#ff8800");
  assert.equal(modesLead({ tint: "#2a7fd4" }), "#2a7fd4");
  for (const grey of ["#d0d0d0", "#bdbdbd", "#3a3a3a", undefined]) assert.equal(modesLead({ tint: grey }), "#E07A3F", String(grey));
  assert.equal(modesLead(null), "#E07A3F");
  assert.match(viewStyle({ width: 1920, height: 720 }), /\.tick\.lead \{ fill: var\(--modes-lead, var\(--tint, var\(--ink\)\)\)/);
});

test("the quiet-lines sentence shows for 6 s after the lead moves, then the plan speaks for itself", () => {
  const at = (since) => panel({ ...FINE, lead: { ...FINE.lead, since } }, "en", ".").querySelector(".lines");
  assert.ok(at(0));
  assert.ok(at(5.9));
  assert.equal(at(6.1), null);
});

// The owner, 2026-12-13: the room's most active tones as a list, not only the one playing now; and
// the ticks taller where a tone has been more active.
test("the most active tones: thirds by band, fine by note and frequency; the lead's row marked; bars by share", () => {
  const top = [{ f: 100, third: 100, note: null, index: null, share: 1, lead: true },
    { f: 63, third: 63, note: null, index: null, share: 0.5, lead: false },
    { f: 31.5, third: 31.5, note: null, index: null, share: 0.12, lead: false }];
  const el = panel({ ...THIRDS, top }, "pl", ",");
  const rows = [...el.querySelectorAll(".active .row")];
  assert.deepEqual(rows.map((r) => r.querySelector(".lab").textContent), ["31,5 Hz", "63 Hz", "100 Hz"]);
  assert.ok(rows[2].classList.contains("lead") && !rows[1].classList.contains("lead"));
  assert.deepEqual(rows.map((r) => r.querySelector(".bar b").style.width), ["12%", "50%", "100%"]);
  assert.equal(el.querySelector(".active .cap").textContent, "", "no caption over the list: the bars say it");
  const fine = panel({ ...FINE, top: [{ f: 97, third: 100, note: "G2", index: 14, share: 1, lead: true },
    { f: 57.25, third: 63, note: "A♯1", index: 6, share: 0.4, lead: false }] }, "en", ".");
  assert.deepEqual([...fine.querySelectorAll(".active .lab")].map((l) => text(l)), ["A♯1 57.3 Hz", "G2 97.0 Hz"]);
  assert.equal(panel({ ...THIRDS, top: [] }, "en", ".").querySelector(".active"), null, "nothing played: no list");
});

test("ticks are taller where their tone has been more active; a silent one keeps a stub", () => {
  const ticks = [{ f: 30, amp: 0, active: 0, index: 1 }, { f: 60, amp: 0.3, active: 0.09, index: 2 },
    { f: 90, amp: 0.1, active: 0.0225, index: 3 }];
  const el = panel({ ...THIRDS, ticks, top: [] }, "en", ".");
  const h = [...el.querySelectorAll(".ticks rect")].map((r) => Number(r.getAttribute("height")));
  assert.equal(h[1], 100, "the most active is full height");
  assert.ok(h[2] < h[1] && h[2] > h[0], JSON.stringify(h));
  assert.ok(h[0] >= 10 && h[0] <= 20, `stub ${h[0]}`);
  for (const r of el.querySelectorAll(".ticks rect")) assert.equal(Number(r.getAttribute("y")) + Number(r.getAttribute("height")), 100);
});

// The owner, 2026-12-13: the list always low to high; activity by the bar's length and colour; text
// coming and going above it must not move it.
test("the most active tones are listed low to high; each bar's colour deepens with its share", () => {
  const top = [{ f: 100, third: 100, note: null, index: null, share: 1, lead: true },
    { f: 31.5, third: 31.5, note: null, index: null, share: 0.12, lead: false },
    { f: 63, third: 63, note: null, index: null, share: 0.5, lead: false }];
  const el = panel({ ...THIRDS, top }, "en", ".");
  const rows = [...el.querySelectorAll(".active .row")];
  assert.deepEqual(rows.map((r) => r.querySelector(".lab").textContent), ["31.5 Hz", "63 Hz", "100 Hz"]);
  const mix = rows.map((r) => Number(r.querySelector(".bar b").style.getPropertyValue("--share")));
  assert.ok(mix[0] < mix[1] && mix[1] < mix[2], JSON.stringify(mix));
});

test("nothing moves when a line comes or goes: the list's top line (with the dB) at a fixed place, empty slots kept", () => {
  // The owner, 2026-12-13: the sentence pushed the ringing bar down and the dB moved with the list's length.
  assert.match(viewStyle({ width: 1920, height: 720 }), /\.modes-panel \.active \{[^}]*position: absolute;[^}]*top: calc\(100% - 396px\)/);
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ f: 40 + 20 * i, third: 40 + 20 * i, note: null, index: null, share: 1 - i / 5, lead: !i }));
  for (const n of [1, 4]) assert.ok(panel({ ...THIRDS, top: rows(n) }, "en", ".").querySelector(".active .cap"), String(n));
  // Ringing gone, sentence over: their slots stay, so the lines below them never move up.
  const bare = panel({ ...THIRDS, lead: { ...THIRDS.lead, left: 0, since: 9 } }, "en", ".");
  assert.equal(bare.querySelector(".ring"), null);
  assert.equal(bare.querySelector(".lines"), null);
  assert.equal(bare.querySelectorAll(".slot").length, 2);
  const css = viewStyle({ width: 1920, height: 720 });
  assert.match(css, /\.modes-panel \.head \{[^}]*height: 100px;[^}]*white-space: nowrap/);
  assert.match(css, /\.modes-panel \.ring, \.modes-panel \.slot\.s-ring \{[^}]*height: 56px/);
  assert.match(css, /\.modes-panel \.lines, \.modes-panel \.poor, \.modes-panel \.say-index, \.modes-panel \.slot\.s-say \{[^}]*height: 43px;[^}]*white-space: nowrap/);
});

test("ticks span 12 dB: 6 dB under the most active is about half-way, 12 dB or more a stub", () => {
  const ticks = [{ f: 30, amp: 0, active: 1, index: 1 }, { f: 60, amp: 0, active: 0.25, index: 2 }, { f: 90, amp: 0, active: 0.06, index: 3 }];
  const h = [...panel({ ...THIRDS, ticks, top: [] }, "en", ".").querySelectorAll(".ticks rect")].map((r) => Number(r.getAttribute("height")));
  assert.equal(h[0], 100);
  assert.ok(Math.abs(h[1] - 57) <= 1, `6 dB: ${h[1]}`);
  assert.equal(h[2], 14);
});

test("the room's level in dB on the list's top line, with or without a list; none without a reading", () => {
  const top = [{ f: 80, third: 80, note: null, index: null, share: 1, lead: true }];
  const withList = document.createElement("div");
  withList.innerHTML = modesPanel({ ...THIRDS, top }, "pl", ",", 250, 72.4);
  assert.equal(text(withList.querySelector(".active .lvl")), "72 dB");
  const none = document.createElement("div");
  none.innerHTML = modesPanel({ ...THIRDS, top: [] }, "en", ".", 250, 61);
  assert.equal(text(none.querySelector(".active .lvl")), "61 dB");
  assert.equal(none.querySelectorAll(".active .row").length, 0);
  const off = document.createElement("div");
  off.innerHTML = modesPanel({ ...THIRDS, top: [] }, "en", ".", 250, NaN);
  assert.equal(off.querySelector(".active"), null);
});
