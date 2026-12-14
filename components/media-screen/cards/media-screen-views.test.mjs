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

test("panel with fine source: note and frequency on the head line, the ringing a bar without words", () => {
  // The owner, 2026-12-13: small words cannot be read from the sofa; the ringing is the bar alone.
  for (const [lang, dec, f] of [["pl", ",", "97,0 Hz"], ["en", ".", "97.0 Hz"], ["de", ",", "97,0 Hz"]]) {
    const el = panel(FINE, lang, dec);
    assert.equal(el.querySelector(".note").textContent, "G2");
    assert.equal(el.querySelector(".freq").textContent, f);
    assert.equal(text(el.querySelector(".ring")), "", lang);
    assert.ok(el.querySelector(".ring .bar b"));
    for (const gone of [".index", ".lines"]) assert.equal(el.querySelector(gone), null, gone);
    assert.equal(el.querySelector(".poor"), null);
  }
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
  // In the tones' order, by f (the lead is drawn last, over the others: put it back in its place).
  const ticks = [...el.querySelectorAll(".ticks .tick")].sort((a, b) => Number(a.getAttribute("x")) - Number(b.getAttribute("x")));
  assert.equal(ticks.length, TICKS.length);
  const x = (t) => Number(t.getAttribute("x"));
  assert.equal(x(ticks[0]), 0, "20 Hz at the left edge");
  assert.equal(x(ticks[4]), 1000, "fmax at the right edge");
  const mid = 1000 * Math.log(97 / 20) / Math.log(250 / 20);
  // The lead is 12 wide, centred where a 4-wide tick would stand: its left edge 4 earlier.
  assert.ok(Math.abs(x(ticks[2]) + 4 - mid) < 1, `97 Hz on the log axis: ${x(ticks[2]) + 4} vs ${mid}`);
  assert.ok(ticks[2].classList.contains("lead"), "the lead tick");
  assert.equal(el.querySelectorAll(".ticks .tick.lead").length, 1);
  assert.ok(ticks[1].classList.contains("on"), "a tone that plays is lit");
  assert.ok(!ticks[3].classList.contains("on") && !ticks[0].classList.contains("on"), "silent tones are not");
  assert.equal(Math.max(...[...panel(FINE, "en", ".", 125).querySelectorAll(".ticks .tick")].map(x)), 1000, "beyond fmax: clamped to the edge");
});

test("the ringing bar shortens with the time left", () => {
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


// ---- Task 7 review ------------------------------------------------------------------------------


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

test("no ringing bar once 0.05 s or less is left", () => {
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

test("the lead is the plan's orange everywhere: the title's value, its bar and its tick, whatever the cover", () => {
  for (const c of [{ tint: "#ff8800" }, { tint: "#2a7fd4" }, { tint: "#d0d0d0" }, null]) assert.equal(modesLead(c), "#E07A3F");
  const css = viewStyle({ width: 1920, height: 720 });
  assert.match(css, /\.tick\.lead \{ fill: var\(--modes-lead/);
  assert.match(css, /\.modes-panel \.note \.v \{ color: var\(--modes-lead/);
  assert.match(css, /\.modes-panel \.freq \{[^}]*color: var\(--modes-lead/);
  const el = panel(THIRDS, "pl", ",");
  assert.equal(el.querySelector(".note .v").textContent, "100 Hz");
  assert.equal(el.querySelector(".note").textContent, "bas około 100 Hz");
  assert.equal(panel(THIRDS, "de", ",").querySelector(".note .v").textContent, "100 Hz");
});

test("the lead tick: wide, full height, drawn over the others", () => {
  const rects = [...panel(FINE, "en", ".").querySelectorAll(".ticks rect")];
  const last = rects.at(-1);
  assert.ok(last.classList.contains("lead"));
  assert.equal(last.getAttribute("width"), "12");
  assert.equal(last.getAttribute("height"), "100");
  assert.equal(rects.filter((r) => r.classList.contains("lead")).length, 1);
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
  assert.match(viewStyle({ width: 1920, height: 720 }), /\.modes-panel \.active \{[^}]*position: absolute;[^}]*top: calc\(100% - 474px\)/);
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ f: 40 + 20 * i, third: 40 + 20 * i, note: null, index: null, share: 1 - i / 5, lead: !i }));
  for (const n of [1, 4]) assert.ok(panel({ ...THIRDS, top: rows(n) }, "en", ".").querySelector(".active .cap"), String(n));
  // Ringing gone: its slot stays, so nothing below it moves up.
  const bare = panel({ ...THIRDS, lead: { ...THIRDS.lead, left: 0 } }, "en", ".");
  assert.equal(bare.querySelector(".ring"), null);
  assert.equal(bare.querySelectorAll(".slot").length, 1);
  // A poor fit is said on the list's top line, left of the dB: it never pushes anything.
  const poor = panel({ ...THIRDS, poorFit: true }, "en", ".");
  assert.ok(poor.querySelector(".active .cap .poor"));
  const css = viewStyle({ width: 1920, height: 720 });
  assert.match(css, /\.modes-panel \.head \{[^}]*height: 100px;[^}]*white-space: nowrap/);
  assert.match(css, /\.modes-panel \.ring, \.modes-panel \.slot\.s-ring \{[^}]*height: 28px/);
  // The one line left (a poor fit) in readable type: 40 px, not the 34 px the sofa could not read.
  assert.match(css, /\.modes-panel \.active \.cap \.poor \{[^}]*font-size: 40px/);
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

// ---- SPEC-085 §7: the Rhythm view ------------------------------------------------------------------

import { RhythmView } from "./media-screen-views.js";

const R_MAC = "aa:bb:cc:dd:ee:01";
function rhythmDeck(rhythm, over = {}) {
  const feed = { rhythm: () => rhythm.value, latest: () => null, status: () => "live" };
  return { _geo: { height: 720, width: 1920 }, _cfg: { prefix: "ms", ...over }, _feed: feed, _t: (k) => k, _rhythmBoards: () => [R_MAC] };
}
const RHYTHMS = {
  none: null,
  searching: { bpm: 117.6, confidence: 0.3, state: "searching", periodMs: 510, nextBeatAt: 1000, beatIndex: 0, ageMs: 20 },
  locked: { bpm: 118.4, confidence: 0.9, state: "locked", periodMs: 60000 / 118.4, nextBeatAt: 1000, beatIndex: 4, ageMs: 20 },
};
// Every element's tag, classes (minus the state's) and inline style but the bar's width: the slots.
const skeleton = (el) => [...el.querySelectorAll("*")].map((n) => `${n.tagName}.${[...n.classList].filter((c) => !["none", "searching", "locked", "held"].includes(c)).join(".")}`
  + (n.matches(".conf b") ? "" : `[${n.getAttribute("style") ?? ""}]`)).join(" ");

test("rhythm: the slots stay the same through no music, searching and locked; the number, its dimming and the bar change", () => {
  const box = { value: null }, view = new RhythmView(rhythmDeck(box));
  const seen = {};
  for (const [state, r] of Object.entries(RHYTHMS)) {
    box.value = r; view.frame(0, 1000);
    seen[state] = { skeleton: skeleton(view.el), v: view.el.querySelector(".bpm .v").textContent,
      cls: view.el.querySelector(".tempo").className, bar: view.el.querySelector(".conf b").style.width };
  }
  assert.equal(seen.none.skeleton, seen.searching.skeleton);
  assert.equal(seen.searching.skeleton, seen.locked.skeleton);
  assert.deepEqual([seen.none.v, seen.searching.v, seen.locked.v], ["—", "118", "118"], "the number alone, rounded; no music a dash");
  assert.deepEqual([seen.none.cls, seen.searching.cls, seen.locked.cls], ["tempo none live", "tempo live searching", "tempo live locked"]);
  assert.deepEqual([seen.none.bar, seen.searching.bar, seen.locked.bar], ["0%", "30%", "90%"]);
  assert.equal(view.el.querySelector(".bpm small").textContent, "BPM");
});

test("rhythm: the number is 200 px at 720 px high, the wheel 560 px, the bar's grid under the tempo; searching dims the number, locked fills the bar in the accent", () => {
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  assert.match(css, /\.rhythm \.bpm \.v \{[^}]*font-size: 200px/);
  assert.match(css, /\.rhythm \.wheel \{[^}]*width: 560px; height: 560px/);
  assert.match(css, /\.rhythm \.grid \{[^}]*left: 96px; top: 532px; width: 640px; height: 108px/);
  assert.match(css, /\.rhythm \.tempo\.searching \.v \{ color: var\(--ink3\); \}/);
  assert.match(css, /\.rhythm \.tempo\.locked \.conf b, \.rhythm \.tempo\.held \.conf b \{ background: var\(--rhythm, var\(--tint\)\); \}/);
});

test("rhythm: the grid fills from the onsets on their steps; the step now is outlined only while the beat is trusted", () => {
  const box = { value: RHYTHMS.locked }, view = new RhythmView(rhythmDeck(box));
  view.onsets.items = [{ at: 500, ring: 0, db: 12 }, { at: 900, ring: 1, db: 4 }];
  view.frame(0, 1000);
  assert.equal(view.drawn.cells, 2);
  assert.ok(view.drawn.step >= 0);
  box.value = RHYTHMS.searching; view.frame(0, 1000);
  assert.equal(view.drawn.step, -1);
  box.value = null; view.frame(0, 1000);
  assert.equal(view.drawn.cells, 0, "no beat: an empty grid");
});

test("rhythm: empty, the reason sits under the tempo and the wheel and the strip stay live", () => {
  const view = new RhythmView(rhythmDeck({ value: null }));
  view.empty("Too quiet to hear the beat");
  assert.ok(view.el.classList.contains("empty"));
  assert.equal(view.el.querySelector(".tempo .why").textContent, "Too quiet to hear the beat");
  assert.ok(view.el.querySelector(".wheel").classList.contains("live") && view.el.querySelector(".grid").classList.contains("live"));
  view.empty("");
  assert.ok(!view.el.classList.contains("empty"));
});

test("rhythm: the hand turns with the beats and the passed tick lights; display_lag_ms draws it early", () => {
  const box = { value: RHYTHMS.locked }, view = new RhythmView(rhythmDeck(box));
  view.frame(0, 1000);
  assert.equal(view.drawn.lit, 0, "beat 4 starts a bar: tick 0");
  assert.equal(view.drawn.hand, 0);
  view.frame(0, 1000 + 200);
  assert.equal(view.drawn.lit, -1, "120 ms later it is out");
  const early = new RhythmView(rhythmDeck(box, { display_lag_ms: 50 }));
  early.frame(0, 1000 - 40);
  assert.equal(early.drawn.lit, 0, "a 50 ms lag: the beat shows 50 ms before its time");
});

test("rhythm: at most three flashes a second at 200 BPM", () => {
  const box = { value: { bpm: 200, confidence: 0.9, state: "locked", periodMs: 300, nextBeatAt: 1000, beatIndex: 0, ageMs: 10 } };
  const view = new RhythmView(rhythmDeck(box));
  const at = []; let was = -1;
  for (let t = 1000; t < 4000; t += 1000 / 60) {
    view.frame(1 / 60, t);
    if (view.drawn.lit !== -1 && view.drawn.lit !== was) at.push(t);
    was = view.drawn.lit;
  }
  const most = Math.max(...at.map((t0) => at.filter((t) => t >= t0 && t < t0 + 1000).length));
  assert.ok(most <= 3, `${most} flashes within one second`);
  assert.ok(at.length >= 4, "still pulsing");
});

test("rhythm: reduced motion stops the hand and the flashes, the dots stay", () => {
  const onsets = new Uint8Array(16); onsets[0] = 80; onsets[7] = 120;
  const box = { value: RHYTHMS.locked }, deck = rhythmDeck(box);
  let grid = 0;
  deck._feed.latest = (mac) => (mac === R_MAC ? { grid: grid, ageMs: 10, onsets, bands: Float32Array.from({ length: 31 }, () => -30) } : null);
  const view = new RhythmView(deck);
  const prev = globalThis.matchMedia;
  try {
    globalThis.matchMedia = (q) => ({ matches: q.includes("reduce") });
    for (let t = 1000; t < 1100; t += 21) { grid += 2; view.frame(0, t); }
    assert.equal(view.drawn.hand, null);
    assert.equal(view.drawn.lit, -1);
    assert.ok(view.drawn.dots > 0, "the onsets still drawn");
  } finally { globalThis.matchMedia = prev; }
  view.frame(0, 1100);
  assert.notEqual(view.drawn.hand, null, "without it the hand turns");
});
