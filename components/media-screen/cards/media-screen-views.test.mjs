// The Sound map view's room-modes panel (SPEC-087): modesPanel turns the floor plan card's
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
const skeleton = (el) => [...el.querySelectorAll("*")].map((n) => `${n.tagName}.${[...n.classList].filter((c) => !["none", "searching", "locked", "held", "on"].includes(c)).join(".")}`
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

test("rhythm A2: the bar's grid on the wheel, the beat counted under the tempo, the track on top and its progress at the foot", () => {
  const box = { value: RHYTHMS.locked }, view = new RhythmView(rhythmDeck(box));
  assert.ok(view.el.classList.contains("seq"));
  const pips = [...view.el.querySelectorAll(".tempo .pips i")];
  assert.deepEqual(pips.map((p) => p.textContent), ["1", "2", "3", "4"]);
  view.onsets.items = [{ at: 500, ring: 0, db: 12 }, { at: 900, ring: 1, db: 4 }];
  view.frame(0, 1000);
  assert.equal(view.drawn.cells, 2, "the cells as before, drawn on the wheel");
  assert.equal(view.drawn.beat, Math.floor(view.drawn.step / 4));
  assert.deepEqual(pips.map((p) => p.classList.contains("on")), [0, 1, 2, 3].map((i) => i === view.drawn.beat), "the beat now lit");
  view.frame(0, 1000 + RHYTHMS.locked.periodMs);
  assert.equal(view.drawn.beat, (Math.floor(view.drawn.step / 4)), "it moves with the beat");
  box.value = RHYTHMS.searching; view.frame(0, 3000);
  assert.equal(view.drawn.beat, -1); assert.ok(pips.every((p) => !p.classList.contains("on")), "searching: none lit");
  const prev = globalThis.matchMedia;
  try {
    globalThis.matchMedia = (q) => ({ matches: q.includes("reduce") });
    box.value = RHYTHMS.locked; view.frame(0, 4000);
    assert.equal(view.drawn.beat, -1, "reduced motion: none lit");
  } finally { globalThis.matchMedia = prev; }
  view.footer(lsPlayer(151), LS_NOW);
  const q = (sel) => view.el.querySelector(sel);
  assert.deepEqual([q(".tline .tt").textContent, q(".tline .ta").textContent, q(".tprog .t0").textContent, q(".tprog .t1").textContent], ["Night Drive", "Harbour Lights", "2:31", "4:05"]);
  assert.match(q(".tprog .tbar b").style.width, /^61\.\d+%$/);
  for (const other of [new SpectrumView(spectrumDeck(box, new Map())), new KeySpectrumView(spectrumDeck(box, new Map()))]) {
    assert.ok(!other.el.classList.contains("seq") && !other.el.querySelector(".pips"), `${other.name} keeps its wheel and grid`);
  }
});

test("rhythm A2: the layout at 720 px: the wheel at x 1200, a 220 px tempo, no confidence bar or grid strip, the counter hidden in the empty state", () => {
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  assert.match(css, /\.rhythm\.seq \.wheel \{ left: 1200px; \}/);
  assert.match(css, /\.rhythm\.seq \.bpm \.v \{[^}]*font-size: 220px/);
  assert.match(css, /\.rhythm\.seq \.conf, \.rhythm\.seq \.grid \{ display: none; \}/);
  assert.match(css, /\.rhythm\.seq\.empty \.pips \{ display: none; \}/);
  assert.match(css, /\.rhythm\.seq \.tprog \{[^}]*top: 600px; width: 880px/);
  assert.match(css, /\.rhythm\.seq \.pips i\.on \{ background: var\(--rhythm/);
});

test("rhythm: the number is 200 px at 720 px high, the wheel 560 px, the bar's grid under the tempo; the number and the bar in full colour in every state", () => {
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  assert.match(css, /\.rhythm \.bpm \.v \{[^}]*font-size: 200px/);
  assert.match(css, /\.rhythm \.wheel \{[^}]*width: 560px; height: 560px/);
  assert.match(css, /\.rhythm \.grid \{[^}]*left: 96px; top: 532px; width: 640px; height: 108px/);
  assert.match(css, /\.rhythm \.bpm \.v \{ color: var\(--ink\); \}/);
  assert.doesNotMatch(css, /\.rhythm \.tempo\.searching \.v/);
  assert.match(css, /\.rhythm \.conf b \{[^}]*background: var\(--rhythm, var\(--tint\)\); \}/);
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

// ---- SPEC-086 §4: the Mood view ---------------------------------------------------------------------

import { MoodView } from "./media-screen-views.js";
import { moodColour } from "./lib/mood.js";
import { traceLayout, tracePath, auraCentre } from "./lib/trace.js";
import { createT } from "./lib/i18n.js";
import enT from "../translations/en.json" with { type: "json" };
import plT from "../translations/pl.json" with { type: "json" };
import deT from "../translations/de.json" with { type: "json" };

const trT = createT({ en: enT, de: deT, pl: plT });
function moodDeck(rhythm, over = {}, lang = "en") {
  const feed = { rhythm: () => rhythm.value, latest: () => null, status: () => "live" };
  return { _geo: { height: 720, width: 1920 }, _cfg: { prefix: "ms", ...over }, _feed: feed, _hass: { language: lang }, _t: (k, v) => trT({ language: lang }, k, v) };
}
const scaleOf = (view) => view.drawn.scale;

test("mood: the family large on the left, the genres under it without the family's own name, the track, the colour", () => {
  const view = new MoodView(moodDeck({ value: null }));
  view.update({ mood: { genres: ["electronic", "deep house", "house", "techno"], energy: 0.8, brightness: 0.3,
    track: { title: "No One Gets Left Behind", artist: "DJ Yellow" } } });
  assert.equal(view.el.querySelector(".family").textContent, "electronic");
  assert.ok(!view.el.querySelector(".family").classList.contains("quiet"));
  assert.equal(view.el.querySelector(".genres").textContent, "deep house · house", "the first 3, the family's name left out");
  assert.equal(view.el.querySelector(".track").textContent, "No One Gets Left Behind · DJ Yellow");
  const c = moodColour({ genres: ["electronic", "deep house", "house"], energy: 0.8, brightness: 0.3 });
  assert.equal(view.el.style.getPropertyValue("--mood"), c.css);
  assert.equal(view.el.style.getPropertyValue("--blur"), `${c.blurPx}px`);
  assert.equal(view.el.querySelector(".energy"), null, "the energy bar is gone");
  view.update({ mood: { genres: ["Hip Hop", "trap"], energy: 0.5, track: { title: "Alone", artist: "" } } });
  assert.equal(view.el.querySelector(".genres").textContent, "trap", "case ignored");
  assert.equal(view.el.querySelector(".track").textContent, "Alone");
  const pl = new MoodView(moodDeck({ value: null }, {}, "pl"));
  pl.update({ mood: { genres: ["house", "Elektronika"], energy: 0.8, brightness: null } });
  assert.equal(pl.el.querySelector(".family").textContent, plT.card.views.mood.family.electronic);
  assert.equal(pl.el.querySelector(".genres").textContent, "house", "the translated name is left out too");
});

test("mood: every family has its name in en, de and pl", () => {
  const ids = ["electronic", "dance_soul", "hip_hop", "rock_metal", "jazz_blues", "classical", "ambient", "folk_world", "reggae", "pop"];
  for (const d of [enT, deT, plT]) for (const id of ids) assert.equal(typeof d.card.views.mood.family[id], "string", id);
  assert.deepEqual(ids.map((id) => enT.card.views.mood.family[id]),
    ["electronic", "dance & soul", "hip hop", "rock & metal", "jazz & blues", "classical", "ambient", "folk & world", "reggae", "pop"]);
  assert.equal(enT.card.views.mood.name, "Mood"); assert.equal(plT.card.views.mood.name, "Nastrój"); assert.equal(deT.card.views.mood.name, "Stimmung");
  assert.equal(enT.card.views.empty.no_mood_data, "No genre and no measurement for this album");
  for (const d of [deT, plT]) assert.equal(typeof d.card.views.empty.no_mood_data, "string");
  assert.deepEqual([enT, plT, deT].map((d) => d.card.views.mood.unknown_genre), ["unknown genre", "gatunek nieznany", "Genre unbekannt"]);
  for (const d of [enT, deT, plT]) for (const k of ["energy", "bpm", "of", "position"]) assert.equal(typeof d.card.views.mood[k], "string", k);
});

test("mood: an unknown genre says so in the third ink, never a dash; the colour neutral; the slots never change", () => {
  const view = new MoodView(moodDeck({ value: null }));
  const skel = () => [...view.el.querySelectorAll("*")].map((n) => `${n.tagName}.${n.getAttribute("class") ?? ""}`.replace(/ ?quiet/, "")).join(" ");
  view.update({ mood: { genres: ["house"], energy: 0.8, brightness: 0.3, track: { title: "A", artist: "B" } } });
  const filled = skel();
  view.update({ mood: { genres: [], energy: null, brightness: null } });
  assert.equal(view.el.querySelector(".family").textContent, "unknown genre");
  assert.ok(view.el.querySelector(".family").classList.contains("quiet"), "the third ink");
  assert.equal(view.el.querySelector(".genres").textContent, "", "an empty line keeps its slot");
  assert.equal(view.el.querySelector(".track").textContent, "");
  assert.equal(view.el.querySelector(".fig.e b").textContent, "–");
  assert.equal(view.el.style.getPropertyValue("--mood"), moodColour({}).css);
  assert.equal(skel(), filled);
  const pl = new MoodView(moodDeck({ value: null }, {}, "pl"));
  pl.update({ mood: { genres: [] } });
  assert.equal(pl.el.querySelector(".family").textContent, "gatunek nieznany");
});

test("mood: three figures: the energy in %, the measured BPM while locked or held, the position of the duration", () => {
  const box = { value: { bpm: 121.6, confidence: 0.9, state: "locked", periodMs: 493, nextBeatAt: 1000, beatIndex: 0 } };
  const view = new MoodView(moodDeck(box));
  const now = Date.now();
  view.update({ mood: { genres: ["house"], energy: 0.62, position: { pos: 200, at: now - 20000, playing: true, duration: 372 } } });
  view.frame(0, 1000);
  const fig = (k) => [view.el.querySelector(`.fig.${k} b`).textContent, view.el.querySelector(`.fig.${k} span`).textContent];
  assert.deepEqual(fig("e"), ["62 %", "energy"]);
  assert.deepEqual(fig("bpm"), ["122", "BPM"]);
  assert.deepEqual(fig("pos"), ["3:40", "of 6:12"]);
  box.value = { ...box.value, state: "held" }; view.frame(0, 1000);
  assert.equal(fig("bpm")[0], "122", "held: still the last lock");
  box.value = { ...box.value, state: "searching" }; view.frame(0, 1000);
  assert.equal(fig("bpm")[0], "–", "not trusted: a dash");
  box.value = null; view.frame(0, 1000);
  assert.equal(fig("bpm")[0], "–", "no feed: a dash");
  view.update({ mood: { genres: ["house"], energy: 0.62, position: { pos: 200, at: now - 20000, playing: false, duration: 372 } } });
  view.frame(0, 1000);
  assert.deepEqual(fig("pos"), ["3:20", "of 6:12"], "paused: the position does not run");
  view.update({ mood: { genres: ["house"], energy: 0.62, position: { pos: 30, at: now, playing: true, duration: null } } });
  view.frame(0, 1000);
  assert.deepEqual(fig("pos"), ["0:30", "position"], "no duration");
  view.update({ mood: { genres: ["house"], energy: 0.62, position: null } });
  view.frame(0, 1000);
  assert.equal(fig("pos")[0], "–", "no position: a dash");
  const de = new MoodView(moodDeck({ value: null }, {}, "de"));
  de.update({ mood: { genres: [], energy: 0.5, position: { pos: 10, at: Date.now(), playing: true, duration: 372 } } }); de.frame(0, 0);
  assert.equal(de.el.querySelector(".fig.pos span").textContent, "von 6:12");
});

test("mood: the trace is one smoothed line through the track's points, its end carrying the aura", () => {
  const view = new MoodView(moodDeck({ value: null }, { track_footer: false }));
  const points = [{ t: 0, e: 0.2 }, { t: 20, e: 0.7 }, { t: 40, e: 0.5 }];
  const trace = { points, durationS: 120 };
  view.update({ mood: { genres: ["house"], energy: 0.5, trace } });
  const xy = traceLayout(points, trace);
  const path = view.el.querySelector(".trace .line");
  assert.equal(path.getAttribute("d"), tracePath(xy));
  const grad = view.el.querySelector(".trace linearGradient");
  assert.equal(grad.getAttribute("x1"), "0"); assert.equal(grad.getAttribute("x2"), String(xy[2].x));
  assert.deepEqual([...grad.querySelectorAll("stop")].map((s) => s.getAttribute("stop-opacity")), ["0.25", "1"], "faint at its start, full at its end");
  const c = auraCentre(xy, 0.5), aura = view.el.querySelector(".aura");
  assert.equal(aura.style.left, `${Math.round(c.x - 180)}px`); assert.equal(aura.style.top, `${Math.round(c.y - 180)}px`);
  assert.equal(view.drawn.traces, 1);
  view.update({ mood: { genres: ["jazz"], energy: 0.9, trace } });
  assert.equal(view.drawn.traces, 1, "no new point: not drawn again");
  view.update({ mood: { genres: ["jazz"], energy: 0.9, trace: { ...trace, points: [...points, { t: 50, e: 0.9 }] } } });
  assert.equal(view.drawn.traces, 2, "a point added: drawn again");
  view.update({ mood: { genres: ["jazz"], energy: 0.3, trace: { points: [], durationS: null } } });
  assert.equal(path.getAttribute("d"), "", "a new track: no line yet");
  const none = auraCentre([], 0.3);
  assert.deepEqual([aura.style.left, aura.style.top], [`${Math.round(none.x - 180)}px`, `${Math.round(none.y - 180)}px`], "at the slot's left, at the energy's height");
});

test("mood: the aura sits on the line's end even at the slot's corner (the screen's edge clips it)", () => {
  const view = new MoodView(moodDeck({ value: null }, { track_footer: false }));
  view.update({ mood: { genres: ["house"], energy: 1, trace: { points: [{ t: 0, e: 0.5 }, { t: 10, e: 1 }], durationS: 10 } } });
  const aura = view.el.querySelector(".aura");
  assert.deepEqual([aura.style.left, aura.style.top], [`${1840 - 180}px`, `${120 - 180}px`]);
  // SPEC-092 §6: with the track footer the trace's slot is y 64-544 (fitted to the one-row footer); the aura rides the line there
  const tf = new MoodView(moodDeck({ value: null }));
  tf.update({ mood: { genres: ["house"], energy: 1, trace: { points: [{ t: 0, e: 0.5 }, { t: 10, e: 0 }], durationS: 10 } } });
  assert.deepEqual([tf.el.querySelector(".aura").style.left, tf.el.querySelector(".aura").style.top], [`${1840 - 180}px`, `${544 - 180}px`]);
});

test("mood: frame() writes the position only when its second changes; the label is update()'s", () => {
  const view = new MoodView(moodDeck({ value: null }));
  view.update({ mood: { genres: [], energy: 0.5, position: { pos: 100, at: Date.now(), playing: false, duration: 300 } } });
  view.frame(0, 0);
  const pos = view.el.querySelector(".fig.pos b"), label = view.el.querySelector(".fig.pos span");
  assert.equal(pos.textContent, "1:40");
  pos.textContent = "x"; label.textContent = "y";
  view.frame(0, 16);
  assert.equal(pos.textContent, "x", "the same second: not written again");
  assert.equal(label.textContent, "y", "frame() leaves the label");
  view.update({ mood: { genres: [], energy: 0.5, position: { pos: 101, at: Date.now(), playing: false, duration: 300 } } });
  assert.equal(label.textContent, "of 5:00");
  view.frame(0, 32);
  assert.equal(pos.textContent, "1:41");
});

test("mood: locked, the aura grows on the beat by 2 % + 4 %·e and settles in 300 ms; held at half", () => {
  const box = { value: { bpm: 120, confidence: 0.9, state: "locked", periodMs: 500, nextBeatAt: 1000, beatIndex: 0, ageMs: 10 } };
  const view = new MoodView(moodDeck(box));
  view.update({ mood: { genres: ["house"], energy: 0.8, brightness: 0.5 } });
  view.frame(0, 1000);
  assert.ok(Math.abs(scaleOf(view) - (1 + 0.02 + 0.04 * 0.8)) < 1e-9, String(scaleOf(view)));
  view.frame(0, 1150);
  assert.ok(scaleOf(view) > 1 && scaleOf(view) < 1.052, "settling");
  view.frame(0, 1300);
  assert.equal(scaleOf(view), 1);
  view.frame(0, 1499);
  assert.equal(scaleOf(view), 1, "still until the next beat");
  view.frame(0, 1500);
  assert.ok(Math.abs(scaleOf(view) - 1.052) < 1e-9, "the next beat");
  assert.match(view.el.querySelector(".field").style.transform, /scale\(1\.052/);
  box.value = { ...box.value, state: "held" };
  view.frame(0, 1000);
  assert.ok(Math.abs(scaleOf(view) - 1.026) < 1e-9, "held: at half");
  view.update({ mood: { genres: [], energy: null, brightness: null } });
  box.value = { ...box.value, state: "locked" };
  view.frame(0, 1000);
  assert.ok(Math.abs(scaleOf(view) - 1.04) < 1e-9, "unknown energy counts as 0.5");
});

test("mood: above 180 BPM every second beat pulses, never more than three a second", () => {
  const box = { value: { bpm: 200, confidence: 0.9, state: "locked", periodMs: 300, nextBeatAt: 1000, beatIndex: 0, ageMs: 10 } };
  const view = new MoodView(moodDeck(box));
  view.update({ mood: { genres: ["techno"], energy: 1, brightness: 0.5 } });
  view.frame(0, 1000); assert.ok(scaleOf(view) > 1.05, "beat 0");
  view.frame(0, 1300); assert.ok(scaleOf(view) < 1.001, "beat 1 is skipped");
  view.frame(0, 1600); assert.ok(scaleOf(view) > 1.05, "beat 2");
  const starts = []; let was = 1;
  for (let t = 1000; t < 4000; t += 1000 / 60) { view.frame(1 / 60, t); if (scaleOf(view) > was + 0.01) starts.push(t); was = scaleOf(view); }
  const most = Math.max(...starts.map((t0) => starts.filter((t) => t >= t0 && t < t0 + 1000).length));
  assert.ok(most <= 3, `${most} pulses within one second`);
});

test("mood: without a trusted beat a slow breath, 6 s, ±2 %", () => {
  const view = new MoodView(moodDeck({ value: { state: "searching", periodMs: 500, nextBeatAt: 1000, beatIndex: 0 } }));
  view.update({ mood: { genres: ["jazz"], energy: 0.5, brightness: 0.5 } });
  const seen = [];
  for (let t = 0; t < 6000; t += 100) { view.frame(0.1, t); seen.push(scaleOf(view)); }
  assert.ok(Math.abs(Math.max(...seen) - 1.02) < 0.001 && Math.abs(Math.min(...seen) - 0.98) < 0.001, `${Math.min(...seen)}..${Math.max(...seen)}`);
  view.frame(0, 6000); const a = scaleOf(view); view.frame(0, 12000);
  assert.ok(Math.abs(scaleOf(view) - a) < 1e-9, "a 6 s period");
});

test("mood: reduced motion keeps the aura still, the colour still drifts", () => {
  const box = { value: { bpm: 120, confidence: 0.9, state: "locked", periodMs: 500, nextBeatAt: 1000, beatIndex: 0, ageMs: 10 } };
  const view = new MoodView(moodDeck(box));
  view.update({ mood: { genres: ["house"], energy: 0.8, brightness: 0.5 } });
  const prev = globalThis.matchMedia;
  try {
    globalThis.matchMedia = (q) => ({ matches: q.includes("reduce") });
    for (const t of [1000, 1100, 2500, 4000]) { view.frame(0, t); assert.equal(scaleOf(view), 1); }
    box.value = null;
    for (const t of [1500, 3000]) { view.frame(0, t); assert.equal(scaleOf(view), 1, "no breath either"); }
  } finally { globalThis.matchMedia = prev; }
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  assert.doesNotMatch(css.match(/@media \(prefers-reduced-motion: reduce\) \{[^\n]*/)[0], /mood/, "the colour's crossfade is kept");
});

test("mood: the trace's slot x 1040-1840, y 120-600, the line 8 px in the mood colour, a faint baseline; the aura 360 px", () => {
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  assert.match(css, /\.mood \.trace \{[^}]*left: 1040px; top: 120px; width: 800px; height: 480px/);
  assert.match(css, /\.mood \.trace \.line \{[^}]*stroke-width: 8;/);
  assert.match(css, /\.mood \.trace stop \{[^}]*stop-color: var\(--mood\)[^}]*transition: stop-color 4s/);
  assert.match(css, /\.mood \.trace \.base \{[^}]*stroke: var\(--ink3\)[^}]*stroke-opacity: 0\.3/);
  assert.match(css, /\.mood \.aura \{[^}]*width: 360px; height: 360px/);
  assert.match(css, /\.mood \.field \{[^}]*background-color: var\(--mood\)[^}]*transition: background-color 4s[^}]*filter 4s/);
  assert.match(css, /\.mood \.feel \{[^}]*left: 96px; top: 120px; width: 880px/);
  assert.doesNotMatch(css.match(/\.mood \.field \{[^}]*\}/)[0], /transform [0-9]/, "the pulse itself is not smoothed by a transition");
  assert.match(css, /\.mood \.family \{[^}]*font-size: 88px/);
  assert.match(css, /\.mood \.genres \{[^}]*font-size: 48px[^}]*color: var\(--ink2\)/);
  assert.match(css, /\.mood \.track \{[^}]*font-size: 36px[^}]*color: var\(--ink3\)[^}]*text-overflow: ellipsis/);
  assert.match(css, /\.mood \.fig b \{[^}]*font-size: 60px/);
  assert.match(css, /\.mood \.fig span \{[^}]*font-size: 26px[^}]*color: var\(--ink3\)/);
});

test("mood: the field is black on the dark screen, white on the light one, not the cover's colour", () => {
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  assert.match(css, /\.view\.mood \{ --field: #000; \}/);
  assert.match(css, /\.light \.view\.mood \{ --field: #fff; \}/);
});

test("mood: every translated family name fits the left column, which ends before the trace", () => {
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  const [, left, width] = css.match(/\.mood \.feel \{[^}]*left: (\d+)px; top: \d+px; width: (\d+)px/).map(Number);
  const trace = Number(css.match(/\.mood \.trace \{[^}]*left: (\d+)px/)[1]);
  assert.ok(trace - (left + width) >= 40, `gap ${trace - (left + width)} px`);
  const font = Number(css.match(/\.mood \.family \{[^}]*font-size: (\d+)px/)[1]);
  // a conservative estimate for the serif: 0.6 em a glyph on average
  for (const d of [enT, deT, plT]) for (const name of [...Object.values(d.card.views.mood.family), d.card.views.mood.unknown_genre]) {
    assert.ok(name.length * 0.6 * font <= width, `"${name}" ≈ ${Math.round(name.length * 0.6 * font)} px > ${width} px`);
  }
});

test("mood: under reduced motion the aura moves without gliding; the colour's crossfade stays", () => {
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{[^\n]*/g).join("\n");
  assert.match(reduced, /\.mood \.aura \{ transition: none; \}/);
  assert.doesNotMatch(reduced, /stop-color|background-color: none/);
});

test("mood: empty, the reason sits in the left column, the trace and the aura dimmed", () => {
  const view = new MoodView(moodDeck({ value: null }));
  view.empty("Nothing is playing");
  assert.ok(view.el.classList.contains("empty"));
  assert.equal(view.el.querySelector(".feel .why").textContent, "Nothing is playing");
  assert.ok(!view.el.querySelector(".aura").classList.contains("live"), "the aura dims");
  assert.ok(!view.el.querySelector(".trace").classList.contains("live"), "the trace dims");
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  assert.match(css, /\.mood\.empty \.trace, \.mood\.empty \.aura \{ opacity: 0\.15; \}/);
  view.empty("");
  assert.ok(!view.el.classList.contains("empty"));
});


// ---- SPEC-086 §5: the Evening view ------------------------------------------------------------------

import { EveningView, drawBands } from "./media-screen-views.js";
import { bandWidths } from "./lib/evening.js";

const EVE = {
  count: 14, minutes: 118,
  bands: [
    ...Array.from({ length: 13 }, (_, i) => ({ minutes: 8, genres: i % 2 ? ["house"] : ["jazz"], energy: 40 + i, current: false })),
    { minutes: 14, genres: [], energy: null, current: true },
  ],
};

test("evening: the evening's time large on the left, the track count under it", () => {
  const view = new EveningView(moodDeck({ value: null }));
  view.update({ evening: EVE });
  assert.equal(view.el.querySelector(".time").textContent, "1 h 58 min");
  assert.equal(view.el.querySelector(".count").textContent, "14 tracks");
  view.update({ evening: { count: 3, minutes: 42, bands: EVE.bands.slice(0, 3) } });
  assert.equal(view.el.querySelector(".time").textContent, "42 min", "under an hour, minutes alone");
  const pl = new EveningView(moodDeck({ value: null }, {}, "pl"));
  pl.update({ evening: EVE });
  assert.equal(pl.el.querySelector(".count").textContent, "14 utworów");
});

test("evening: the track count in the language's plural forms", () => {
  const count = (lang, n) => {
    const v = new EveningView(moodDeck({ value: null }, {}, lang));
    v.update({ evening: { count: n, minutes: 10 * n, bands: EVE.bands.slice(0, Math.min(n, 14)) } });
    return v.el.querySelector(".count").textContent;
  };
  assert.deepEqual([1, 3, 5, 22].map((n) => count("pl", n)), ["1 utwór", "3 utwory", "5 utworów", "22 utwory"]);
  assert.deepEqual([1, 2].map((n) => count("en", n)), ["1 track", "2 tracks"]);
  assert.deepEqual([1, 2].map((n) => count("de", n)), ["1 Titel", "2 Titel"]);
});

test("evening: bands left to right oldest first, widths from bandWidths, the playing one outlined in the ink", () => {
  const view = new EveningView(moodDeck({ value: null }));
  view.update({ evening: EVE });
  const bands = [...view.el.querySelectorAll(".bands b")];
  assert.equal(bands.length, 14);
  const want = bandWidths(EVE.bands.map((b) => b.minutes), 560);
  assert.deepEqual(bands.map((b) => b.style.width), want.map((w) => `${w}px`));
  assert.equal(bands[0].style.getPropertyValue("--c"), moodColour({ genres: ["jazz"], energy: 0.4 }).css, "oldest first");
  assert.equal(bands[1].style.getPropertyValue("--c"), moodColour({ genres: ["house"], energy: 0.41 }).css);
  assert.deepEqual(bands.map((b) => b.classList.contains("cur")), [...Array(13).fill(false), true], "the playing track last, flagged");
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  assert.match(css, /\.bands \.cur \{[^}]*outline: [^;]*var\(--ink\)/);
  assert.match(css, /\.evening \.bands \{[^}]*left: 1032px; top: 80px; width: 560px; height: 560px/);
});

test("evening: a band without genres or energy is the neutral colour at e = 0.5", () => {
  const view = new EveningView(moodDeck({ value: null }));
  view.update({ evening: EVE });
  const last = [...view.el.querySelectorAll(".bands b")].at(-1);
  assert.equal(last.style.getPropertyValue("--c"), moodColour({ genres: [], energy: 0.5, brightness: 0.5 }).css);
  assert.equal(moodColour({ genres: [], energy: 0.5 }).family, null);
});

test("evening: drawBands redraws only when the bands change", () => {
  const el = document.createElement("div");
  assert.equal(drawBands(el, EVE.bands, 560), true);
  const first = el.firstElementChild;
  assert.equal(drawBands(el, EVE.bands.map((b) => ({ ...b })), 560), false, "same bands: nothing drawn");
  assert.equal(el.firstElementChild, first);
  assert.equal(drawBands(el, [...EVE.bands.slice(0, 13), { ...EVE.bands[13], minutes: 15 }], 560), true, "the current band grew");
});

test("evening: empty, the reason in the left column, the frame kept; names and reason in en, de and pl", () => {
  const view = new EveningView(moodDeck({ value: null }));
  const skel = () => [...view.el.querySelectorAll("*")].filter((n) => !n.parentElement?.matches(".bands, .time")).map((n) => `${n.tagName}.${n.className}`).join(" ");
  view.update({ evening: { count: 0, minutes: 0, bands: [] } });
  view.empty("Nothing played this evening yet");
  const before = skel();
  assert.equal(view.el.querySelector(".tally .why").textContent, "Nothing played this evening yet");
  view.empty(""); view.update({ evening: EVE });
  assert.equal(skel(), before, "slots unchanged");
  assert.equal(enT.card.views.empty.no_evening, "Nothing played this evening yet");
  for (const d of [deT, plT]) assert.equal(typeof d.card.views.empty.no_evening, "string");
  assert.equal(enT.card.views.evening.name, "Evening"); assert.equal(plT.card.views.evening.name, "Wieczór"); assert.equal(deT.card.views.evening.name, "Abend");
  assert.deepEqual(enT.card.views.evening.tracks, { one: "{count} track", few: "{count} tracks", many: "{count} tracks", other: "{count} tracks" });
  assert.deepEqual(plT.card.views.evening.tracks, { one: "{count} utwór", few: "{count} utwory", many: "{count} utworów", other: "{count} utworu" });
  assert.deepEqual(deT.card.views.evening.tracks, { one: "{count} Titel", few: "{count} Titel", many: "{count} Titel", other: "{count} Titel" });
  assert.equal(plT.card.views.empty.no_evening, "Dziś wieczorem jeszcze nic nie grało");
});

// ---- SPEC-089: the Spectrum view --------------------------------------------------------------------

import { SpectrumView, KeySpectrumView } from "./media-screen-views.js";

function spectrumDeck(rhythm, frames, cfg = {}) {
  const feed = { rhythm: () => rhythm.value, latest: (mac, type) => frames.get(`${mac}|${type}`) ?? null, status: () => "live" };
  return { _geo: { height: 720, width: 1920 }, _cfg: { prefix: "ms", ...cfg }, _feed: feed, _t: (k) => k, _rhythmBoards: () => [R_MAC] };
}
const bandsAt = (db) => ({ grid: 1, ageMs: 0, bands: new Float32Array(31).fill(db), onsets: new Uint8Array(16) });

test("spectrum: Rhythm's left column and slots, its own name; the wheel follows the board", () => {
  const box = { value: RHYTHMS.locked }, frames = new Map([[`${R_MAC}|1`, bandsAt(-40)]]);
  const view = new SpectrumView(spectrumDeck(box, frames)), rhythm = new RhythmView(rhythmDeck(box));
  view.frame(0, 1000); rhythm.frame(0, 1000);
  assert.ok(view.el.classList.contains("spectrum") && view.el.classList.contains("rhythm"), "Rhythm's slots by its class");
  assert.equal(skeleton(view.el).replace(/DIV\.view\.spectrum\.rhythm/, ""),
    "DIV.tempo.live[] DIV.spl[] SPAN.v[] SMALL.[] DIV.conf[] B. DIV.scale[] SPAN.[] SPAN.[] SPAN.[] CANVAS.wheel.live[] CANVAS.grid.live[] DIV.bpm[] SPAN.v[] SMALL.[]",
    "Amendment 6: the level on top, its bar and scale; the tempo in its own slot right of the grid");
  assert.equal(view.el.querySelector(".conf b").style.width, "0%", "the bar is the level, none yet (not the confidence)");
  assert.equal(view.el.querySelector(".scale").textContent, "4070100", "small numbers under the bar: 40, 70, 100 dB");
  assert.equal(view.el.querySelector(".spl small").textContent, "dB");
  assert.equal(view.el.querySelector(".spl .v").textContent, "—", "no level frame yet");
  assert.equal(view.el.querySelector(".bpm .v").textContent, "118");
  view.update();
  assert.equal(view.el.getAttribute("aria-label"), "card.views.spectrum.name");
  assert.equal(view.drawn.board, R_MAC);
  assert.equal(view.drawn.locked, true);
});

test("spectrum: without a lock the wheel turns free and is still drawn; reduced motion has no hand", () => {
  const box = { value: RHYTHMS.searching }, frames = new Map([[`${R_MAC}|1`, bandsAt(-40)]]);
  const view = new SpectrumView(spectrumDeck(box, frames, { spectrum_wheel: "paint" }));
  view.frame(0, 1000);
  assert.equal(view.drawn.wheel, "paint");
  assert.equal(view.drawn.locked, false);
  assert.ok(view.drawn.hand !== null, "the free turn has a hand");
  assert.ok(view.ring.cells.some((v) => v > 0), "it paints while searching");
});

test("spectrum: too quiet after 3 s of LAeq under 35 dB from the board's levels", () => {
  const levels = (db, grid) => { const b = new Uint8Array(22); new DataView(b.buffer).setInt16(0, db * 10, true); return { grid, ageMs: 0, body: b }; };
  const box = { value: RHYTHMS.locked }, frames = new Map([[`${R_MAC}|1`, bandsAt(-90)]]);
  const view = new SpectrumView(spectrumDeck(box, frames));
  for (let i = 0; i <= 4; i++) { frames.set(`${R_MAC}|4`, levels(30, i)); view.frame(0, 1000 + i * 1000); }
  assert.equal(view.quiet(5000), true);
  assert.equal(view.el.querySelector(".spl .v").textContent, "30", "the newest LAeq on top");
  frames.set(`${R_MAC}|4`, levels(70, 9)); view.frame(0, 6000);
  assert.equal(view.el.querySelector(".conf b").style.width, "50%", "70 dB: half of 40-100 dB");
});
// ---- SPEC-088 §3 and Amendment 1: the Boomy notes view, live, the track as its history --------------

import { BoomyView } from "./media-screen-views.js";

const T_PL = { "card.views.boomy.notes": "C Cis D Dis E F Fis G Gis A B H", "card.views.boomy.track": "W tym utworze: {notes}",
  "card.views.boomy.track_none": "W tym utworze nic nie dudni" };
const liveLevels = (i, db) => Array.from({ length: 39 }, (_, k) => (k === i ? db : 0));
const TRACK = { levels: liveLevels(10, 5), booms: [10, 18], rows: [{ index: 10, cells: Array.from({ length: 16 }, (_, k) => (k < 6 ? 0.5 : null)) }, { index: 18, cells: new Array(16).fill(null) }] };
const NO_TRACK = { levels: null, booms: [], rows: [] };
function boomyDeck(live, track = { value: TRACK }) {
  return { _geo: { height: 720, width: 1920 }, _cfg: { prefix: "ms" },
    _boomyLive: { read: () => live.value, trackRead: () => track.value, slot: () => 5 },
    _t: (k, v = {}) => (T_PL[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => v[n]) };
}
const LIVE = {
  none: null,
  quiet: { levels: liveLevels(11, 5), booms: [], leader: null, music: false },
  gis1: { levels: liveLevels(11, 7.6), booms: [11], leader: { index: 11, db: 7.6 }, music: true },
};

test("boomy: the slots stay through no feed, quiet and a live note; the note now, its dB and the bar change; the line names the track's notes", () => {
  const live = { value: null }, view = new BoomyView(boomyDeck(live));
  const seen = {};
  for (const [state, r] of Object.entries(LIVE)) {
    live.value = r; view.update({ track: { title: "x" } });
    seen[state] = { skeleton: skeleton(view.el).replace(/\[--rhythm: [^\]]*\]/g, "[]"), v: view.el.querySelector(".note .v").textContent,
      db: view.el.querySelector(".note small").textContent, bar: view.el.querySelector(".conf b").style.width,
      count: view.el.querySelector(".count").textContent };
  }
  assert.equal(new Set(Object.values(seen).map((x) => x.skeleton)).size, 1, "no slot moves");
  assert.deepEqual([seen.none.v, seen.quiet.v, seen.gis1.v], ["—", "—", "Gis1"], "the note now, in the language's spelling");
  assert.deepEqual([seen.gis1.db, seen.gis1.bar, seen.quiet.bar], ["+8 dB", "32%", "0%"], "the bar: how far it stands out, of 24 dB");
  assert.equal(seen.gis1.count, "W tym utworze: G1, Dis2");
  const quietTrack = new BoomyView(boomyDeck({ value: LIVE.gis1 }, { value: { levels: liveLevels(0, 1), booms: [], rows: [] } }));
  quietTrack.update({ track: { title: "x" } });
  assert.equal(quietTrack.el.querySelector(".count").textContent, "W tym utworze nic nie dudni");
  view.update({ track: null });
  assert.deepEqual([view.el.querySelector(".note .v").textContent, view.el.querySelector(".count").textContent], ["—", ""], "nothing playing: no note, no line");
});

test("boomy: the wheel draws the live spokes and marks the booming ones; the grid a row per track note", () => {
  const live = { value: LIVE.gis1 }, track = { value: TRACK }, view = new BoomyView(boomyDeck(live, track));
  view.update({ track: { title: "x" } });
  assert.deepEqual([view.drawn.spokes, view.drawn.booms, view.drawn.rows], [39, 1, 2]);
  live.value = { ...LIVE.gis1, booms: [11, 4, 20, 30, 2] }; view.update({ track: { title: "x" } });
  assert.equal(view.drawn.booms, 3, "only the three strongest in orange");
  live.value = null; track.value = NO_TRACK; view.update({ track: { title: "x" } });
  assert.deepEqual([view.drawn.spokes, view.drawn.booms, view.drawn.rows], [0, 0, 0]);
});

test("boomy A4: the track on top and its progress at the foot; the note wheel keeps a cell per note A0-B3", () => {
  const live = { value: LIVE.gis1 }, view = new BoomyView(boomyDeck(live));
  view.update({ track: { title: "x" } });
  assert.equal(view.drawn.spokes, 39, "every note A0-B3 drawn");
  view.footer(lsPlayer(151), LS_NOW);
  const q = (sel) => view.el.querySelector(sel);
  assert.deepEqual([q(".tline .tt").textContent, q(".tline .ta").textContent, q(".tprog .t0").textContent, q(".tprog .t1").textContent], ["Night Drive", "Harbour Lights", "2:31", "4:05"]);
  assert.match(q(".tprog .tbar b").style.width, /^61\.\d+%$/);
  view.footer(null, LS_NOW);
  assert.equal(q(".tline .tt").textContent, "", "nothing playing: the slot stays, empty");
});

test("boomy: the note 200 px, the wheel 560 px on the right, the grid under the bar; the reason under the bar", () => {
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  assert.match(css, /\.boomy \.note \.v \{[^}]*font-size: 200px/);
  assert.match(css, /\.boomy \.wheel \{[^}]*left: 1032px; top: 80px; width: 560px; height: 560px/);
  assert.match(css, /\.boomy \.wheel \{ left: 1200px; \}/, "A4: at x 1200");
  assert.match(css, /\.boomy \.grid \{ top: 430px; width: 880px; height: 140px; \}/, "A4: the grid wider");
  assert.match(css, /\.boomy \.conf, \.boomy \.count \{ display: none; \}/, "A4: no bar, no line");
  assert.match(css, /\.boomy \.tprog \{[^}]*top: 600px; width: 880px/);
  assert.match(css, /\.boomy\.empty \.count \{ display: none; \}/);
  assert.ok(css.indexOf(".boomy.empty .why") > css.indexOf(".view.empty .why"), "the view's own rule wins");
  const view = new BoomyView(boomyDeck({ value: null }, { value: NO_TRACK }));
  view.update({});
  view.empty("Słucham basu");
  assert.equal(view.el.querySelector(".head .why").textContent, "Słucham basu");
});

test("spectrum Amendment 2: the wheel is the radial spectrum by default, bars rise toward the frame's levels", () => {
  const box = { value: RHYTHMS.locked }, db = new Float32Array(31).fill(-70); db[3] = -30;
  const frames = new Map([[`${R_MAC}|1`, { grid: 7, ageMs: 0, bands: db, onsets: new Uint8Array(16) }]]);
  const view = new SpectrumView(spectrumDeck(box, frames));
  view.frame(0, 1000); view.frame(0, 1200);
  assert.equal(view.drawn.wheel, "bars");
  assert.ok(view.bars.shown[3] > 0.5, "the loudest band: the full shape part (Amendment 4: the rest is the pulse)");
  assert.ok(view.bars.shown[5] < 0.05, "40 dB under its group's top: nothing (SPEC-093 B1)");
  assert.ok(view.bars.peak[3] >= view.bars.shown[3]);
  assert.equal(view.drawn.source, "board");
});

test("spectrum SPEC-093: the deck's room frame feeds the bars (floor bands empty); without it the board's again, scales started over", () => {
  const box = { value: RHYTHMS.locked }, db = new Float32Array(31).fill(-70); db[3] = -30;
  const frames = new Map([[`${R_MAC}|1`, { grid: 7, ageMs: 0, bands: db, onsets: new Uint8Array(16) }]]);
  const deck = spectrumDeck(box, frames);
  const bands = new Float32Array(31).fill(60); bands[27] = 25; bands[30] = NaN;
  const floor = Array.from({ length: 31 }, (_, i) => i === 28);
  let room = { grid: 9, ageMs: 20, bands, floor, boards: 3 };
  deck._liveChoice = () => ({ source: room ? "room" : "board", room });
  const view = new SpectrumView(deck);
  view.frame(0, 1000); view.frame(0, 1200);
  assert.equal(view.drawn.source, "room");
  assert.equal(view.drawn.board, R_MAC, "the board still gives the level");
  assert.ok(view.bars.shown[3] > 0.5 && view.bars.shown[25] > 0.5, "the room's levels, not the board's");
  assert.equal(view.bars.shown[28], 0, "a floor band draws nothing");
  assert.equal(view.bars.peak[28], 0, "and no peak mark");
  assert.equal(view.bars.shown[30], 0, "no value: nothing");
  room = null;
  view.frame(0, 1300);
  assert.equal(view.drawn.source, "board");
  assert.equal(view.bars.scale.rows.length, 1, "the board's frame on fresh scales");
});

test("spectrum SPEC-093 Amendment 1: the number is the room's LAeq while the room is the source; the board's otherwise", () => {
  const levels = (db, grid) => { const b = new Uint8Array(22); new DataView(b.buffer).setInt16(0, db * 10, true); return { grid, ageMs: 0, body: b }; };
  const box = { value: RHYTHMS.locked }, frames = new Map([[`${R_MAC}|1`, bandsAt(-40)], [`${R_MAC}|4`, levels(59.6, 1)]]);
  const deck = spectrumDeck(box, frames);
  let room = { grid: 9, ageMs: 20, bands: new Float32Array(31).fill(60), floor: new Array(31).fill(false), boards: 5, laeq: 61.8 };
  deck._liveChoice = () => ({ source: room ? "room" : "board", room });
  const view = new SpectrumView(deck), shown = () => view.el.querySelector(".spl .v").textContent;
  view.frame(0, 1000);
  assert.equal(shown(), "62", "the room's energy mean, not the board's 59.6");
  assert.equal(view.drawn.db, 61.8);
  assert.equal(view.el.querySelector(".conf b").style.width, "36%", "the bar follows the number");
  room = { ...room, grid: 10, laeq: null };
  view.frame(0, 1100);
  assert.equal(shown(), "60", "the room sends none: the board's");
  room = null;
  view.frame(0, 1200);
  assert.equal(shown(), "60", "the board is the source: the board's");
});

test("spectrum: the room's number changes at most 4 times a second over a burst of frames", () => {
  const box = { value: RHYTHMS.locked }, frames = new Map([[`${R_MAC}|1`, bandsAt(-40)]]);
  const deck = spectrumDeck(box, frames);
  let room = { grid: 9, ageMs: 20, bands: new Float32Array(31).fill(60), floor: new Array(31).fill(false), boards: 3, laeq: 60 };
  deck._liveChoice = () => ({ source: "room", room });
  const view = new SpectrumView(deck), shown = () => view.el.querySelector(".spl .v").textContent;
  let changes = 0, last = null;
  for (let i = 0; i < 23; i++) {                       // ~23 room frames in a second, each a new value
    room = { ...room, grid: 10 + i, laeq: 60 + i };
    view.frame(0, 1000 + i * 43);
    if (shown() !== last) { changes++; last = shown(); }
  }
  assert.ok(changes <= 4, `${changes} changes in a second`);
  assert.ok(changes >= 3, "but it moves: about 4 a second");
});

// ---- SPEC-090: the Room curve view ------------------------------------------------------------------------

import { RoomCurveView } from "./media-screen-views.js";
import { roomCurveData, notesHz } from "./lib/room-curve.js";

const RC_EN = { "card.views.boomy.notes": "C C♯ D D♯ E F F♯ G G♯ A A♯ B", "card.views.room_curve.vs": "{board} vs the speakers · {minutes} min", "card.views.room_curve.vs_board": "{board} vs {reference} · {minutes} min",
  "card.views.room_curve.model.fits": "model: fits ±3 dB", "card.views.room_curve.model.roughly": "model: roughly",
  "card.views.room_curve.model.no_fit": "model: does not fit", "card.views.room_curve.name": "Room curve" };
const rcDeck = () => ({ _geo: { height: 720, width: 1920 }, _cfg: { prefix: "ms" }, _t: (k, v = {}) => (RC_EN[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => v[n]) });
const RC = ["aa:bb:cc:dd:ee:10", "aa:bb:cc:dd:ee:11", "aa:bb:cc:dd:ee:12", "aa:bb:cc:dd:ee:13"];
const bump = (at, db) => Array.from({ length: 39 }, (_, i) => +(db * Math.exp(-(((i - at) / 2) ** 2))).toFixed(2));
const rcBoard = (mac, db, extra = {}) => ({ mac, db, coherence: db.map((_, i) => (i < 4 ? 0.2 : i < 8 ? 0.6 : 0.9)), delay_ms: 2, ready: true, minutes: 42.4,
  peak: { note: "E1", hz: 41.2, db: 9.1 }, ...extra });
const rcSensor = (state, boards = []) => ({ state: "42", attributes: { state, reference: RC[0], horizon: "long", notes: notesHz(), needed_minutes: 10, minutes: 4, boards } });
const RC_BOARDS = [rcBoard(RC[1], bump(7, 9)), rcBoard(RC[2], bump(20, -8), { peak: { note: "F2", hz: 87.3, db: -11.4 } }), rcBoard(RC[3], bump(30, 5))];
const rcData = (state, boards = RC_BOARDS, model = null, mac = RC[1]) => ({ roomCurve: {
  data: roomCurveData(rcSensor(state, boards)), mac: boards.length ? mac : null, model,
  names: new Map([[RC[1], "Sofa"], [RC[2], "Desk"], [RC[3], "Door"]]) } });
const rcSkeleton = (el) => skeleton(el).replace(/\[--rhythm: [^\]]*\]/g, "[]");

test("room curve: the slots stay through none, one board, listening and ready; the peak, its note and Hz, the line, the model", () => {
  const view = new RoomCurveView(rcDeck());
  const seen = {};
  const model = bump(7, 9).map((v) => v + 1);
  for (const [name, d] of Object.entries({ none: rcData("none", []), one: rcData("one_board", []), listening: rcData("listening"), ready: rcData("ready", RC_BOARDS, model) })) {
    view.update(d);
    const q = (s) => view.el.querySelector(s);
    seen[name] = { skeleton: rcSkeleton(view.el), v: q(".peak .v").textContent, note: q(".peak .note").textContent, hz: q(".peak .hz").textContent,
      curves: [view.drawn.full, view.drawn.faint, view.drawn.others, view.drawn.model],
      line: q(".line").textContent, model: q(".model").textContent, noval: view.el.classList.contains("noval") };
  }
  assert.equal(new Set(Object.values(seen).map((x) => x.skeleton)).size, 1, "no slot moves");
  assert.deepEqual([seen.none.v, seen.one.v, seen.listening.v, seen.ready.v], ["", "", "", "+9 dB"], "the peak only once ready, and no dash before (it read as a stray bar)");
  assert.deepEqual([seen.ready.note, seen.ready.hz], ["E1", "41 Hz"]);
  assert.deepEqual(seen.listening.curves, [0, 0, 0, false], "while listening the plot holds only its axes");
  assert.deepEqual([seen.listening.noval, seen.ready.noval], [true, false], "Amendment 3: noval while the number's slot is empty");
  assert.equal(seen.ready.line, "Sofa vs ee:10 · 42 min", "the reference without a name: its MAC's tail");
  assert.equal(seen.ready.model, "model: fits ±3 dB");
  assert.equal(seen.listening.model, "", "no verdict while listening");
  assert.equal(view.el.querySelector(".chips, .conf"), null, "Amendment 3: no chips, no trust bar");
  view.update(rcData("ready", RC_BOARDS, null, RC[2]));
  assert.equal(view.el.querySelector(".peak .v").textContent, "−11 dB", "a dip with a true minus sign");
  assert.equal(view.el.querySelector(".model").textContent, "", "no plan: no model line, its slot kept");
});

test("room curve: the model classes on the screen; the orange runs full and faint, the gap, the others grey, the model dashed", () => {
  const view = new RoomCurveView(rcDeck());
  const mine = bump(7, 9);
  view.update(rcData("ready", RC_BOARDS, mine.map((v) => v + 4.5)));
  assert.equal(view.el.querySelector(".model").textContent, "model: roughly");
  view.update(rcData("ready", RC_BOARDS, mine.map((v) => v - 8)));
  assert.equal(view.el.querySelector(".model").textContent, "model: does not fit");
  assert.equal(view.drawn.fit, "no_fit");
  // Amendment 3: a bar per note: 0-3 under γ² 0.3 none, 4-7 faint (outlines), 8-38 full (filled); the others as lines
  assert.deepEqual([view.drawn.full, view.drawn.faint, view.drawn.others, view.drawn.model], [31, 4, 2, true]);
  view.update(rcData("ready", RC_BOARDS, null));
  assert.equal(view.drawn.model, false, "no plan: no dashed curve");
});

test("room curve: a new reading eases in over about 0.6 s on screen, then nothing is drawn; off screen it is drawn at once", () => {
  const view = new RoomCurveView(rcDeck());
  view.update(rcData("ready"));
  view.el.classList.add("on");
  const moved = RC_BOARDS.map((b, k) => (k ? b : { ...b, db: b.db.map((v) => v + 6) }));
  view.update(rcData("ready", moved));
  const first = view.shown.mine[20];
  view.frame(0.1);
  const step = view.shown.mine[20];
  assert.ok(step > first && step < first + 6, `part of the way: ${first} → ${step}`);
  for (let i = 0; i < 12; i++) view.frame(0.05);
  assert.ok(Math.abs(view.shown.mine[20] - moved[0].db[20]) < 0.05, "there after 0.7 s");
  let draws = 0; const was = view._draw.bind(view); view._draw = (...a) => { draws++; was(...a); };
  view.frame(0.05); view.frame(0.05);
  assert.equal(draws, 0, "settled: no drawing per frame");
  view.el.classList.remove("on");
  view.update(rcData("ready", RC_BOARDS));
  assert.equal(view.shown.mine[20], RC_BOARDS[0].db[20], "off screen: at once");
});

test("room curve: the 176 px number left-aligned, the note and Hz beside it, the words large without it, the 760 px plot; the reason under the number", () => {
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  assert.match(css, /\.room_curve \.head \{[^}]*left: 96px; top: 196px; width: 880px/);
  assert.match(css, /\.room_curve \.peak \.v \{[^}]*font-size: 176px/);
  assert.match(css, /\.room_curve \.peak \.at \{[^}]*flex: none/);
  assert.match(css, /\.room_curve\.noval \.peak \.at \{[^}]*margin-left: 0;[^}]*font-size: 84px/);
  assert.match(css, /\.room_curve \.curve \{[^}]*left: 1100px; top: 48px; width: 760px; height: 624px/);
  assert.match(css, /\.room_curve \.tline \{[^}]*left: 96px; top: 36px/);
  assert.match(css, /\.room_curve \.tprog \{[^}]*left: 96px; top: 600px; width: 880px/);
  assert.doesNotMatch(css, /\.room_curve \.(chips|conf)/);
  assert.match(css, /\.room_curve\.empty \.line, \.room_curve\.empty \.model \{ display: none; \}/);
  assert.ok(css.indexOf(".room_curve.empty .why") > css.indexOf(".view.empty .why"), "the view's own rule wins");
  const view = new RoomCurveView(rcDeck());
  view.update(rcData("listening"));
  view.empty("Listening: 4 of 10 minutes");
  assert.equal(view.el.querySelector(".head .why").textContent, "Listening: 4 of 10 minutes");
});

// ---- SPEC-091: the Room curve's before and after -----------------------------------------------------------

import { twoLines } from "./media-screen-views.js";

const CMP_EN = { ...RC_EN, "card.views.room_curve.compare.more_even": "more even", "card.views.room_curve.compare.less_even": "less even",
  "card.views.room_curve.compare.no_change": "no clear change", "card.views.room_curve.compare.no_notes": "not enough notes to compare",
  "card.views.room_curve.compare.vs": "{board}: after vs before · {minutes} min", "card.views.room_curve.compare.none_changed": "no note changed clearly",
  "card.views.room_curve.compare.after": "after", "card.views.room_curve.compare.before": "before" };
const cmpDeck = () => ({ ...rcDeck(), _t: (k, v = {}) => (CMP_EN[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => v[n]) });
// after: 0-3 no reading, 4-7 faint, 8-38 trusted (31 of 39: 79 %)
const afterCoh = Array.from({ length: 39 }, (_, i) => (i < 4 ? 0.2 : i < 8 ? 0.6 : 0.9));
const cmpBoard = (mac, extra = {}) => ({ mac, before: { db: bump(7, 9), coherence: new Array(39).fill(0.9) },
  after: { db: bump(7, 5), coherence: afterCoh }, changed: [{ note: "E1", hz: 41.2, db: -4.1 }, { note: "A#1", hz: 58.3, db: 2.2 }], ...extra });
const cmp = (over = {}) => ({ since: "2026-12-14T21:30:00Z", state: "ready", before_minutes: 42, after_minutes: 14.4, needed_minutes: 10,
  spread_before: 4.1, spread_after: 2.3, boards: [cmpBoard(RC[1]), cmpBoard(RC[2], { changed: [] }), cmpBoard(RC[3])], ...over });
const cmpData = (compare, mac = RC[1]) => {
  const d = rcData("ready", RC_BOARDS, bump(7, 9).map((v) => v + 1), mac);
  d.roomCurve.data = roomCurveData({ ...rcSensor("ready", RC_BOARDS), attributes: { ...rcSensor("ready", RC_BOARDS).attributes, compare } });
  return d;
};
const slots = (view) => {
  const q = (s) => view.el.querySelector(s).textContent;
  return { v: q(".peak .v"), note: q(".peak .note"), hz: q(".peak .hz"), line: q(".line"), model: q(".model"), noval: view.el.classList.contains("noval"),
    curves: { full: view.drawn.full, faint: view.drawn.faint, before: view.drawn.before, others: view.drawn.others, model: view.drawn.model } };
};

test("room curve compare: twoLines splits a phrase where the longer line is shortest", () => {
  assert.deepEqual(twoLines("more even"), ["more", "even"]);
  assert.deepEqual(twoLines("no clear change"), ["no clear", "change"]);
  assert.deepEqual(twoLines("not enough notes to compare"), ["not enough", "notes to compare"]);
  assert.deepEqual(twoLines("równiej"), ["równiej", ""]);
  assert.deepEqual(twoLines(""), ["", ""]);
});

test("room curve compare: the slots stay where plain Room curve has them, through every state", () => {
  const view = new RoomCurveView(cmpDeck());
  const shapes = new Set();
  for (const d of [rcData("ready"), cmpData(cmp()), cmpData(cmp({ state: "listening", after_minutes: 3 })),
    cmpData(cmp({ spread_after: 4.3 })), cmpData(cmp({ spread_after: null })), rcData("listening")]) {
    view.update(d);
    shapes.add(rcSkeleton(view.el).replace(/\.comparing/g, ""));
  }
  assert.equal(shapes.size, 1, "no slot moves");
});

test("room curve compare, ready and more even: the spread change, its words on two lines, the line, the changed notes", () => {
  const view = new RoomCurveView(cmpDeck());
  view.update(cmpData(cmp()));
  const s = slots(view);
  assert.ok(view.el.classList.contains("comparing"));
  assert.equal(view.drawn.headline, "more_even");
  assert.deepEqual([s.v, s.note, s.hz], ["−1.8 dB", "more", "even"], "after − before with a true minus sign, one decimal");
  assert.equal(s.noval, false);
  assert.equal(s.line, "Sofa: after vs before · 14 min");
  assert.equal(s.model, "E1 −4 dB · A♯1 +2 dB", "the clear changes, note names spelled as Boomy notes spells them");
});

test("room curve compare: the headline classes", () => {
  const view = new RoomCurveView(cmpDeck());
  const at = (over) => { view.update(cmpData(cmp(over))); const s = slots(view); return [view.drawn.headline, s.v, s.note, s.hz]; };
  assert.deepEqual(at({ spread_after: 6.2 }), ["less_even", "+2.1 dB", "less", "even"]);
  assert.deepEqual(at({ spread_before: 14.6, spread_after: 2.3 }), ["more_even", "−12 dB", "more", "even"], "from 10 dB whole decibels");
  assert.deepEqual(at({ spread_after: 4.5 }), ["no_change", "", "no clear", "change"], "under 0.5 dB: no number, the words in the small slot");
  assert.deepEqual(at({ spread_after: 3.7 }), ["no_change", "", "no clear", "change"], "−0.4 dB is no clear change too");
  assert.deepEqual(at({ spread_after: 3.6 }), ["more_even", "−0.5 dB", "more", "even"]);
  assert.deepEqual(at({ spread_before: null }), ["no_notes", "", "not enough", "notes to compare"]);
  assert.ok(view.el.classList.contains("noval"), "Amendment 3: the words take the number's slot, large");
  assert.deepEqual(at({ spread_after: null }), ["no_notes", "", "not enough", "notes to compare"]);
});

test("room curve compare: the shown board's changes, or that none changed clearly", () => {
  const view = new RoomCurveView(cmpDeck());
  view.update(cmpData(cmp(), RC[2]));
  assert.equal(slots(view).model, "no note changed clearly");
  assert.equal(slots(view).line, "Desk: after vs before · 14 min");
  const many = [-6.2, 4.4, -3.1, 2.6, 1.9, 1.6].map((db, i) => ({ note: ["E1", "F1", "G1", "A1", "B1", "C2"][i], hz: 40 + i, db }));
  view.update(cmpData(cmp({ boards: [cmpBoard(RC[1], { changed: many })] })));
  assert.equal(slots(view).model, "E1 −6 dB · F1 +4 dB · G1 −3 dB · A1 +3 dB · B1 +2 dB", "at most five, in the sensor's order");
});

test("room curve compare: the plot holds before (grey) and after (orange) only: no model, no other boards", () => {
  const view = new RoomCurveView(cmpDeck());
  view.update(rcData("ready", RC_BOARDS, bump(7, 9).map((v) => v + 1)));
  assert.deepEqual(slots(view).curves, { full: 31, faint: 4, before: 0, others: 2, model: true }, "plain: the others and the model");
  view.update(cmpData(cmp()));
  assert.deepEqual(slots(view).curves, { full: 31, faint: 4, before: 39, others: 0, model: false },
    "comparing: after's bars full and faint (none under γ² 0.3), a before tick per note");
  assert.deepEqual(view.legend, ["after", "before"]);
  assert.equal(view.drawn.fit, null, "no model verdict while comparing");
  view.update(cmpData(cmp({ boards: [cmpBoard(RC[1], { ready: false })] })));
  assert.deepEqual(slots(view).curves, { full: 0, faint: 0, before: 39, others: 0, model: false }, "this board's after not ready: before alone");
});

test("room curve compare: after eases in as plain mode does", () => {
  const view = new RoomCurveView(cmpDeck());
  view.update(cmpData(cmp()));
  view.el.classList.add("on");
  const moved = cmp({ boards: [cmpBoard(RC[1], { after: { db: bump(7, 5).map((v) => v + 6), coherence: afterCoh } })] });
  view.update(cmpData(moved));
  const first = view.shown.mine[20];
  view.frame(0.1);
  assert.ok(view.shown.mine[20] > first && view.shown.mine[20] < first + 6, "part of the way");
  for (let i = 0; i < 12; i++) view.frame(0.05);
  assert.ok(Math.abs(view.shown.mine[20] - (bump(7, 5)[20] + 6)) < 0.05);
});

test("room curve compare, listening: no number, no after; the before curve in grey", () => {
  const view = new RoomCurveView(cmpDeck());
  view.update(cmpData(cmp({ state: "listening", after_minutes: 3.2, spread_after: null })));
  const s = slots(view);
  assert.deepEqual([s.v, s.note, s.hz, s.model], ["", "", "", ""]);
  assert.equal(view.drawn.headline, null);
  assert.deepEqual(s.curves, { full: 0, faint: 0, before: 39, others: 0, model: false }, "the after part shows no measurement (SPEC-090's rule)");
  assert.deepEqual(view.legend, ["", "before"], "only the curve drawn is named");
  view.empty("Comparing: 3 of 10 minutes after the mark");
  assert.equal(view.el.querySelector(".head .why").textContent, "Comparing: 3 of 10 minutes after the mark");
  const css = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
  assert.match(css, /\.room_curve\.empty\.comparing \.curve \{ opacity: 1; \}/, "the before curve not dimmed");
  assert.ok(css.indexOf(".room_curve.empty.comparing .curve") > css.indexOf(".view.empty > :not(.why)"), "after the dimming rule");
});

test("room curve compare: without compare the view is plain Room curve again", () => {
  const view = new RoomCurveView(cmpDeck());
  view.update(rcData("ready", RC_BOARDS, bump(7, 9).map((v) => v + 1)));
  const plain = slots(view);
  view.update(cmpData(cmp()));
  view.update(cmpData(null));
  assert.ok(!view.el.classList.contains("comparing"));
  assert.deepEqual(slots(view), plain);
  assert.equal(view.legend, null);
  assert.equal(view.drawn.headline, null);
});

test("room curve, Amendment 3: the track on top and its progress at the foot, no SPEC-092 footer; the range fits the curves", () => {
  const view = new RoomCurveView(rcDeck());
  assert.equal(view.el.querySelector(".tfoot"), null);
  assert.ok(view.el.querySelector(".tline.live .tt") && view.el.querySelector(".tprog.live .tbar"));
  const now = Date.parse("2026-12-16T20:00:00Z");
  view.footer({ state: "playing", attributes: { media_title: "Low Tide Signals", media_artist: "Harbour Lights", media_duration: 245,
    media_position: 171, media_position_updated_at: new Date(now).toISOString() } }, now);
  assert.equal(view.el.querySelector(".tline .tt").textContent, "Low Tide Signals");
  view.update(rcData("ready", RC_BOARDS));
  assert.deepEqual(view.drawn.range, [-12, 12], "the fixture's curves fit in ±12");
  const deep = RC_BOARDS.map((b, k) => (k ? b : { ...b, db: b.db.map((v, i) => (i === 30 ? -19.4 : v)) }));
  view.update(rcData("ready", deep));
  assert.deepEqual(view.drawn.range, [-24, 12], "a note at −19 dB widens the floor to −24, so it is not cut");
});

// ---- SPEC-092: the track footer, the Track landscape and the Evening's fingerprints ------------------

import { TrackLandscapeView, SoundView, LyricsView, fingerprintColours } from "./media-screen-views.js";
import { parseLandscape, landscapeState } from "./lib/landscape.js";
import { landscapeSensor, playerAt, scaleChroma } from "./testing/landscape-fixture.mjs";
import { ramp, rampAt, cellColour, keyColour } from "./lib/key-colour.js";

const LS_NOW = Date.now();
const lsPlayer = (startedS, over) => playerAt(LS_NOW, startedS, over);
const css720 = viewStyle({ height: 720, width: 1920, cover: 720, side: 96, inset: 36 });
const px = (re) => Number(css720.match(re)?.[1]);

test("footer: on Mood, Sound and Lyrics, not on Spectrum, Rhythm or Boomy notes; track_footer false gives the old layout", () => {
  const box = { value: null };
  const views = { mood: new MoodView(moodDeck(box)),
    sound: new SoundView(moodDeck(box)), lyrics: new LyricsView(moodDeck(box)) };
  for (const [id, v] of Object.entries(views)) {
    assert.ok(v.el.querySelector(".tfoot .tline .tt") && v.el.querySelector(".tfoot .tprog .tbar"), `${id}: the footer with its bar`);
    assert.ok(v.el.classList.contains("tf"), id);
  }
  const spectrum = new SpectrumView(spectrumDeck(box, new Map()));
  assert.equal(spectrum.el.querySelector(".tfoot"), null, "Spectrum lays out its own (SPEC-092 §6 amended)");
  assert.ok(!spectrum.el.classList.contains("tf"));
  const rhythm = new RhythmView(rhythmDeck(box));
  assert.equal(rhythm.el.querySelector(".tfoot"), null, "Rhythm lays out its own (SPEC-085 Amendment 2)");
  assert.ok(rhythm.el.querySelector(".tline.live .tt") && rhythm.el.querySelector(".tprog.live .tbar"));
  const boomy = new BoomyView(moodDeck(box));
  assert.equal(boomy.el.querySelector(".tfoot"), null, "Boomy notes lays out its own (SPEC-088 Amendment 4)");
  assert.ok(boomy.el.querySelector(".tline.live .tt") && boomy.el.querySelector(".tprog.live .tbar"));
  const off = new MoodView(moodDeck(box, { track_footer: false }));
  assert.equal(off.el.querySelector(".tfoot"), null);
  assert.ok(!off.el.classList.contains("tf"));
  const ls = new TrackLandscapeView(moodDeck(box, { track_footer: false }, "pl"));
  assert.ok(ls.el.querySelector(".tfoot .tline"), "the landscape keeps its line: it has no older layout");
  assert.equal(ls.el.querySelector(".tfoot .tprog"), null, "and no bar: the present line is the progress");
});

test("footer: title, artist, the time and the bar; nothing playing leaves the slot empty; no picture moves when a track starts", () => {
  const box = { value: null };
  for (const v of [new MoodView(moodDeck(box)), new SoundView(moodDeck(box))]) {
    // every element's tag, classes and inline style, outside the footer: the picture's slots
    const slots = () => [...v.el.querySelectorAll("*")].filter((n) => !n.closest(".tfoot")).map((n) => `${n.tagName}.${n.className}[${n.matches(".conf b, .field, .aura") ? "" : n.getAttribute("style") ?? ""}]`).join(" ");
    // the footer drawn at LS_NOW, not the wall clock: under load the position moved on (62.03 %)
    v.footer(null, LS_NOW);
    const before = slots();
    assert.equal(v.el.querySelector(".tfoot .tt").textContent, "");
    v.footer(lsPlayer(151), LS_NOW);
    assert.equal(slots(), before, `${v.name}: nothing outside the footer changed`);
    const q = (s) => v.el.querySelector(s);
    assert.deepEqual([q(".tt").textContent, q(".ta").textContent, q(".t0").textContent, q(".t1").textContent], ["Night Drive", "Harbour Lights", "2:31", "4:05"]);
    assert.match(q(".tbar b").style.width, /^61\.\d+%$/);
    assert.ok(!q(".tprog").classList.contains("nodur"));
    v.footer(lsPlayer(151, { media_duration: null }), LS_NOW);
    assert.ok(q(".tprog").classList.contains("nodur"), "no duration: no bar");
    assert.equal(q(".t1").textContent, "");
  }
});

test("footer: one row, a 44 px title in the primary ink, artist in the secondary, cut with an ellipsis; each picture above its slot", () => {
  assert.match(css720, /\.tfoot \.tline \{[^}]*font-size: 44px;[^}]*color: var\(--ink\);[^}]*text-overflow: ellipsis/);
  assert.match(css720, /\.tfoot \.ta \{ color: var\(--ink2\)/);
  assert.match(css720, /\.tfoot \{[^}]*bottom: 26px; height: 70px/);
  // the times sit at the row's right end, not in a row of their own
  assert.match(css720, /\.tfoot \.ttimes \{ position: absolute; right: 0; top: 0;/);
  const top = 720 - 26 - 70;
  // the lowest picture slot of each view with the footer, at 720
  const grid = px(/\.rhythm\.tf \.grid, \.boomy\.tf \.grid \{ top: (\d+)px/) + 108;
  const wheel = px(/\.rhythm\.tf \.wheel, \.boomy\.tf \.wheel \{[^}]*top: (\d+)px/) + px(/\.rhythm\.tf \.wheel, \.boomy\.tf \.wheel \{[^}]*height: (\d+)px/);
  const trace = px(/\.mood\.tf \.trace \{ top: (\d+)px/) + px(/\.mood\.tf \.trace \{[^}]*height: (\d+)px/);
  const sound = 720 - px(/\.sound\.tf \.row \{[^}]*bottom: (\d+)px/);
  const lyrics = 720 - px(/\.lyrics\.tf \.lines \{ bottom: (\d+)px/);
  for (const [name, bottom] of Object.entries({ grid, wheel, trace, sound, lyrics })) assert.ok(bottom <= top - 8, `${name} ends at ${bottom}, the footer starts at ${top}`);
  const landscape = 20 + px(/\.track_landscape \.pic \{[^}]*height: (\d+)px/);
  assert.ok(landscape <= 720 - 26 - 52, `the landscape's picture ends at ${landscape}, above its 52 px line`);
});

// a track in D minor turning to G major at column 40 of 60, with a pause at 20-22 and a volume step at 45
const lsSensor = (over = {}) => landscapeSensor({ n: 60, until: LS_NOW,
  cell: (i, b) => -70 + (i / 60) * 30 + (b < 5 ? 8 : b > 17 ? -10 : 0), music: (i) => (i >= 20 && i <= 22 ? 0 : 1),
  loudness: (i) => 60 + (i % 9), key: (i) => (i < 40 ? 14 : 7), chord: (i) => (i < 40 ? 19 : 7),
  chroma: (i) => (i < 52 ? scaleChroma(2, true) : scaleChroma(7, false)), steps: [{ at: LS_NOW - 14 * 4000 - 1000, db: 4 }], ...over });
function lsData(sensor, player) {
  const L = parseLandscape(sensor);
  return { landscape: { L, state: landscapeState(L, player, LS_NOW), player, followed: L ? L.volumeLevel !== null : true } };
}

test("landscape: the range, the balance in the key's three colours, key · chord · tempo in Polish", () => {
  const view = new TrackLandscapeView(moodDeck({ value: null }, {}, "pl"));
  view.update(lsData(lsSensor(), lsPlayer(240)));
  const q = (s) => view.el.querySelector(s).textContent;
  assert.match(q(".rng .v"), /^\d+$/);
  assert.equal(q(".rng .lab"), "zakres");
  assert.match(q(".baltext"), /^bas \d+ % · środek \d+ % · góra \d+ %$/);
  assert.equal(q(".key"), "d-moll, teraz G-dur\nG · 118 BPM", "the track's key (most of the strip D minor), the strip's end; the chord now");
  const bars = [...view.el.querySelectorAll(".bal b")].map((b) => b.style.getPropertyValue("--c"));
  assert.deepEqual(bars, ["bass", "middle", "treble"].map((g) => cellColour({ tonic: 2, mode: "minor" }, g, 0.8)));
  assert.equal(view.drawn.keyColour, keyColour({ tonic: 2, mode: "minor" }));
  const en = new TrackLandscapeView(moodDeck({ value: null }, {}, "en"));
  en.update(lsData(lsSensor({ chord: () => 19 }), lsPlayer(240)));
  assert.equal(en.el.querySelector(".key").textContent, "D minor, now G major\nGm · 118 BPM");
  const de = new TrackLandscapeView(moodDeck({ value: null }, {}, "de"));
  de.update(lsData(lsSensor({ chord: () => 19 }), lsPlayer(240)));
  assert.equal(de.el.querySelector(".key").textContent, "d-Moll, jetzt G-Dur\ng · 118 BPM");
});

test("landscape: the picture's runs name the local keys, the present line, the gaps, the volume step's tick, the times at its ends", () => {
  const view = new TrackLandscapeView(moodDeck({ value: null }, {}, "pl"));
  view.update(lsData(lsSensor(), lsPlayer(240)));
  const d = view.drawn;
  assert.deepEqual(d.runs.map((r) => r.name), ["d-moll", "G-dur"], "the key strip names each key where it begins");
  assert.equal(d.columns, 57); assert.equal(d.gaps, 3, "a pause is a gap, not black");
  assert.equal(d.ticks, 1);
  assert.ok(d.present > 64 && d.present <= 64 + 824);
  assert.deepEqual(d.times, ["4:00", "4:05"]);
  assert.equal(d.minutes, 4);
});

test("landscape: the line names the track's key and, where the strip ends in another, that one", () => {
  const view = new TrackLandscapeView(moodDeck({ value: null }, {}, "pl"));
  view.update(lsData(lsSensor(), lsPlayer(240)));
  // lsSensor: d-moll over columns 0-39, G-dur over 40-59: the track's key is d-moll, the strip ends in G-dur
  assert.match(view.el.querySelector(".key").textContent, /^d-moll, teraz G-dur\n/);
  const one = new TrackLandscapeView(moodDeck({ value: null }, {}, "pl"));
  one.update(lsData(lsSensor({ key: () => 14, chord: () => null, bpm: () => null }), lsPlayer(240)));
  assert.equal(one.el.querySelector(".key").textContent, "d-moll");
});

test("landscape: an unclear key says so, a grey picture; no chroma asks for the firmware; volume not followed", () => {
  const unclear = new TrackLandscapeView(moodDeck({ value: null }, {}, "pl"));
  unclear.update(lsData(lsSensor({ key: () => null, chroma: () => null, chord: () => null, bpm: () => null }), lsPlayer(240)));
  assert.equal(unclear.el.querySelector(".key").textContent, "tonacja niejasna", "nothing unknown shown as —");
  assert.deepEqual(unclear.drawn.runs.map((r) => r.key), [null]);
  assert.equal(unclear.el.querySelector(".bal b").style.getPropertyValue("--c"), cellColour(null, "bass", 0.8));
  const old = new TrackLandscapeView(moodDeck({ value: null }, {}, "pl"));
  old.update(lsData(lsSensor({ harmony: "no_chroma", key: () => null, chroma: () => null, volumeLevel: null }), lsPlayer(240)));
  assert.equal(old.el.querySelector(".key").textContent, "harmonia wymaga aktualizacji firmware płytki · 118 BPM");
  assert.ok(old.el.querySelector(".key").classList.contains("long"));
  assert.equal(old.el.querySelector(".rng .lab").textContent, "głośność nieśledzona");
});

test("landscape: the slots stay through every empty state and a full picture; the reasons in Polish", () => {
  const view = new TrackLandscapeView(moodDeck({ value: null }, {}, "pl"));
  const skel = () => [...view.el.querySelectorAll("*")].filter((n) => !n.closest(".why")).map((n) => `${n.tagName}.${[...n.classList].filter((c) => c !== "none" && c !== "long").join(".")}`).join(" ");
  view.update(lsData(lsSensor(), lsPlayer(240)));
  const full = skel();
  const cases = [
    [lsData(null, lsPlayer(40)), "landscape_no_board", "Brak płytki live-sound"],
    [lsData(lsSensor(), { state: "idle", attributes: {} }), "nothing_playing", "Nic nie gra"],
    [lsData(lsSensor({ music: () => 0.1 }), lsPlayer(40)), "landscape_quiet", "Za cicho, by rysować"],
    [lsData(landscapeSensor({ n: 0, until: LS_NOW }), lsPlayer(40)), "landscape_late", "Utwór zaczął się przed analizą"],
  ];
  for (const [data, reason, text] of cases) {
    assert.equal(data.landscape.state.reason, reason);
    view.update(data);
    view.empty(trT({ language: "pl" }, `card.views.empty.${reason}`));
    assert.equal(view.el.querySelector(".facts .why").textContent, text);
    assert.equal(skel(), full, `${reason}: slots unchanged`);
    view.empty("");
  }
  assert.equal(plT.card.views.track_landscape.name, "Pejzaż utworu");
  for (const d of [enT, deT, plT]) for (const k of ["landscape_quiet", "landscape_no_board", "landscape_late"]) assert.equal(typeof d.card.views.empty[k], "string");
  assert.doesNotMatch(JSON.stringify(deT), /ß/, "Swiss German");
});

// ---- SPEC-092 §7: fingerprints in the Evening view ----

const fp = (f) => Buffer.from(Uint8Array.from({ length: 128 }, (_, k) => f(Math.floor(k / 8), k % 8))).toString("base64");

test("evening fingerprints: in the track's key colours by group when the key is clear, else its mood colour; plain without one", () => {
  const print = fp((col, row) => (col === 3 && row === 0 ? 0 : 60 + col * 4));
  assert.equal(print.length, 172);
  const keyed = fingerprintColours({ minutes: 4, genres: ["jazz"], energy: 50, fingerprint: print, key: { tonic: 2, mode: "minor", confidence: 0.4 } });
  assert.equal(keyed.length, 128);
  assert.equal(keyed[3 * 8], null, "nothing: unpainted");
  const [r, g, b] = rampAt(ramp({ tonic: 2, mode: "minor" }, "bass"), 1);
  assert.equal(keyed[15 * 8], `rgb(${r},${g},${b})`, "the loudest column's bass at the top of the bass ramp");
  const [r2, g2, b2] = rampAt(ramp({ tonic: 2, mode: "minor" }, "treble"), 1);
  assert.equal(keyed[15 * 8 + 7], `rgb(${r2},${g2},${b2})`, "the top rows treble");
  const local = fingerprintColours({ minutes: 4, genres: ["jazz"], energy: 50, fingerprint: print, key: { tonic: 2, mode: "minor", columns: 35 } });
  assert.deepEqual(local, keyed, "a key from the strip's local keys (columns, no confidence) colours the same");
  const moody = fingerprintColours({ minutes: 4, genres: ["jazz"], energy: 50, fingerprint: print, key: null });
  assert.match(moody[15 * 8], /^rgba\(\d+,\d+,\d+,1\.00\)$/, "no key: the mood colour, full where loudest");
  assert.equal(fingerprintColours({ minutes: 4, genres: [], energy: null }), null);
  assert.equal(fingerprintColours({ minutes: 4, fingerprint: "short" }), null);
});

test("evening mosaic (SPEC-092 Amendment, option B): with a fingerprint the view is a mosaic of tiles as long as they played; without, the bands; the strip stays plain", () => {
  const print = fp((col) => 50 + col);
  const view = new EveningView(moodDeck({ value: null }));
  const bands = [{ minutes: 4, genres: ["jazz"], energy: 50, current: false, fingerprint: print, key: { tonic: 7, mode: "major", columns: 30 } },
    { minutes: 8, genres: ["house"], energy: 60, current: false }, { minutes: 3, genres: [], energy: null, current: true }];
  view.update({ evening: { count: 3, minutes: 15, bands } });
  assert.ok(view.el.classList.contains("mosaic"));
  assert.equal(view.drawn.mode, "mosaic");
  assert.deepEqual(view.drawn.tiles.map((t) => t.i), [0, 1, 2], "every track a tile, oldest first");
  assert.ok(view.drawn.tiles[1].w > view.drawn.tiles[0].w * 1.8, "8 min about twice as wide as 4");
  assert.equal(view.el.querySelector(".bands").children.length, 0, "the bands are not drawn");
  // nothing new, nothing drawn again
  const drawn = view.drawn;
  view.update({ evening: { count: 3, minutes: 15, bands } });
  assert.equal(view.drawn, drawn);
  // an evening without fingerprints (no landscape): the bands, as before
  const plain = new EveningView(moodDeck({ value: null }));
  plain.update({ evening: { count: 2, minutes: 9, bands: bands.slice(1) } });
  assert.ok(!plain.el.classList.contains("mosaic"));
  assert.equal(plain.el.querySelectorAll(".bands b").length, 2);
  const strip = document.createElement("div");
  drawBands(strip, bands, 1920);
  assert.equal(strip.querySelector("canvas"), null, "the evening strip keeps plain bands");
});

// ---- SPEC-089 Amendment 8: the track's loudness curve in Spectrum --------------------------------------


function curveView(cfg = {}, { started = 40, n = 20, sensor = {}, View = SpectrumView } = {}) {
  const now = Date.now();
  const L = parseLandscape(landscapeSensor({ n, until: now, loudness: (i) => -40 - (i % 3), ...sensor }));
  const player = playerAt(now, started);
  const box = { value: RHYTHMS.locked }, frames = new Map([[`${R_MAC}|1`, bandsAt(-40)]]);
  const view = new View(spectrumDeck(box, frames, { landscape_sensor: "sensor.live_sound_landscape", ...cfg }));
  view.update({ landscape: { L, state: landscapeState(L, player, now), player }, track: { art: "/cover.jpg" } });
  view.footer(player);
  return { view, now };
}

test("spectrum A8: the curve replaces the grid, the track line on top; no footer bar", () => {
  const { view } = curveView();
  view.frame(0, 1000);
  assert.ok(view.el.classList.contains("curve-bands"), "A9: the lanes are the default");
  assert.equal(view.el.querySelector(".tfoot"), null);
  assert.equal(view.el.querySelector(".tline .tt").textContent, "Night Drive");
  assert.equal(view.el.querySelector(".tline .ta").textContent, "Harbour Lights");
  assert.ok(view.el.querySelector("canvas.tcurve"));
  assert.equal(view.drawn.cells, view.drawn.cells, "the grid's model still runs");
  assert.deepEqual(view.drawn.curve, { bars: 10, reason: null }, "the track's last 40 s: 10 columns");
});

test("spectrum A8: the model's present and times run on from the player", () => {
  const { view, now } = curveView();
  const m = view.curveModel(now + 5000);
  assert.equal(m.elapsed, "0:45");
  assert.equal(m.total, "4:05");
  assert.equal(m.durationS, 245);
  assert.ok(Math.abs(m.nowMs - (now + 5000)) < 1000, "within the position's second");
});

test("spectrum A8: B is an option (a cover, no tempo); none and no landscape keep the grid", () => {
  const b = curveView({ spectrum_curve: "line" }).view;
  assert.ok(b.el.classList.contains("curve-line"));
  assert.equal(b.el.querySelector("img.cover").getAttribute("src"), "/cover.jpg");
  for (const cfg of [{ spectrum_curve: "none" }, { landscape_sensor: null }]) {
    const v = curveView(cfg).view;
    assert.equal(v.curve, null);
    assert.equal(v.el.querySelector(".tcurve"), null);
    assert.equal(v.el.querySelector(".tline"), null);
  }
});

test("spectrum A8: a track that began before the analysis says so; nothing playing draws nothing", () => {
  const { view } = curveView({}, { started: 200, n: 0 });
  view.frame(0, 1000);
  assert.equal(view.drawn.curve.reason, "late");
  view.footer({ state: "idle", attributes: {} });
  view.frame(0, 1100);
  assert.equal(view.drawn.curve, null);
});

test("spectrum A8: an untitled source (an analogue input) still draws the last minutes, no elapsed time", () => {
  const { view, now } = curveView();
  view.footer({ state: "playing", attributes: { media_title: "", media_position: 5848, media_duration: 0, media_position_updated_at: new Date(now).toISOString() } });
  const m = view.curveModel(now);
  assert.ok(m, "drawn");
  assert.equal(m.durationS, null);
  assert.equal(m.elapsed, "");
  assert.equal(view.el.querySelector(".tline .tt").textContent, "");
});

test("spectrum A9: three lanes by default; bars (A8) and line (B) stay options", () => {
  const { view, now } = curveView();
  const m = view.curveModel(now);
  assert.equal(m.lanes.cols.length, 10, "the track's columns");
  assert.equal(m.lanes.cols[0].lv.length, 3);
  assert.ok(m.lanes.range.every((r) => r && r.hi > r.lo));
  const bars = curveView({ spectrum_curve: "bars" }).view;
  assert.ok(bars.el.classList.contains("curve-bars") && bars.el.classList.contains("curve-top"));
  assert.equal(bars.curveModel(now).lanes, null);
  assert.ok(!curveView({ spectrum_curve: "line" }).view.el.classList.contains("curve-top"));
});

test("spectrum A13: the lanes carry each column's raw level and its own scale for the bass bars", () => {
  const { view, now } = curveView();
  const m = view.curveModel(now);
  assert.equal(m.lanes.cols[0].raw.length, 3);
  assert.ok(m.lanes.rawRange[0] && m.lanes.rawRange[0].hi > m.lanes.rawRange[0].lo);
  view.frame(0, 1000);
  assert.deepEqual(view.drawn.curve, { bars: 10, reason: null }, "the slots and the model are unchanged");
});

test("key spectrum A14: its own view on Spectrum's slots with the key curve; the wheel and the accent take the key now's family", () => {
  // D minor, then G major at the strip's right end
  const { view } = curveView({}, { sensor: { key: (i) => (i < 15 ? 14 : 7) }, View: KeySpectrumView });
  assert.equal(view.name, "key_spectrum");
  assert.ok(["key_spectrum", "spectrum", "rhythm", "curve-key", "curve-top"].every((c) => view.el.classList.contains(c)));
  assert.equal(view.el.querySelector(".tfoot"), null, "no footer, its own progress bar");
  assert.equal(view.curveModel().lanes, null, "no lanes");
  view.frame(0, 1000);
  assert.deepEqual(view.drawn.key, { tonic: 7, mode: "major" }, "the key now, not the track's");
  const g = { tonic: 7, mode: "major" };
  assert.deepEqual(view.bands, [cellColour(g, "bass", 1), cellColour(g, "middle", 0.85), cellColour(g, "treble", 0.7)]);
  assert.equal(view.orange, keyColour(g));
  assert.ok(view.el.querySelector(".tprog"), "the progress bar stays");
  view.update();
  assert.equal(view.el.getAttribute("aria-label"), "card.views.key_spectrum.name");
});

test("key spectrum A15: the level in the wheel's hole, the key now in the level's slot, a wider time axis", () => {
  const { view } = curveView({}, { sensor: { key: (i) => (i < 15 ? 14 : 7) }, View: KeySpectrumView });
  view.deck._liveChoice = () => ({ source: "room", room: { grid: 3, ageMs: 0, bands: new Float32Array(31).fill(60), floor: Array(31).fill(false), laeq: 63.6 } });
  view.frame(0, 1000);
  assert.equal(view.el.querySelector(".ringdb .v").textContent, "64");
  assert.equal(view.el.querySelector(".ringdb small").textContent, "dB");
  const kn = view.el.querySelector(".tempo .kname");
  assert.equal(kn.textContent, "card.views.track_landscape.major", "the key's name (the test's translator gives the key)");
  assert.ok(kn.style.color, "in the key's colour");
  assert.equal(view.axisW, 880);
  assert.equal(new SpectrumView(spectrumDeck({ value: RHYTHMS.locked }, new Map())).el.querySelector(".ringdb, .kname"), null, "Spectrum keeps its layout");
  const unclear = curveView({}, { View: KeySpectrumView }).view;
  unclear.frame(0, 1000);
  assert.equal(unclear.el.querySelector(".kname").textContent, "—", "an unclear key: a dash");
});

test("key spectrum A14: an unclear key keeps Rhythm's band colours on the wheel", () => {
  const { view } = curveView({}, { View: KeySpectrumView });
  view.frame(0, 1000);
  assert.equal(view.drawn.key, null);
  const rhythm = new RhythmView(rhythmDeck({ value: RHYTHMS.locked }));
  rhythm.frame(0, 1000);
  assert.deepEqual(view.bands, rhythm.bands);
});

test("key spectrum A14: the live edge takes the room's frames (and a board's without the room); Spectrum does not", () => {
  const { view } = curveView({}, { View: KeySpectrumView });
  view.deck._liveChoice = () => ({ source: "room", room: { grid: 7, ageMs: 0, bands: new Float32Array(31).fill(80), floor: Array(31).fill(false) } });
  view.frame(0, 1000);
  assert.equal(view.edge.room, true);
  const cells = view.edge.cells(view.ls.L, performance.now(), Date.now());
  assert.ok(cells && cells.every((u) => u === (80 - 120 + 90) * 2), "the room's level 120 dB under, on the cells' scale");
  const board = curveView({}, { View: KeySpectrumView }).view;
  board.frame(0, 1000);
  assert.equal(board.edge.room, false, "the board's dBFS frame without the room");
  const spectrum = curveView().view;
  spectrum.frame(0, 1000);
  assert.equal(spectrum.edge.p, null);
  assert.equal(spectrum.drawn.key, null, "Spectrum keeps its colours");
});

test("spectrum A14: Spectrum is unchanged; spectrum_curve cannot pick the key curve", () => {
  assert.equal(curveView({ spectrum_curve: "key" }).view.curve, "bands");
});

test("spectrum A10: its own progress bar under the curve, times there, not on the curve", () => {
  const { view, now } = curveView();
  view.frame(0, 1000);
  const pb = view.el.querySelector(".tprog");
  assert.ok(pb, "the bar");
  assert.equal(pb.querySelector(".t1").textContent, "4:05");
  assert.ok(!pb.classList.contains("nodur"));
  assert.equal(view.el.querySelector(".tfoot"), null, "still no footer");
  assert.equal(curveView({ spectrum_curve: "line" }).view.el.querySelector(".tprog"), null, "B keeps its own times");
});

test("landscape (SPEC-095): the key line names the key's source when the player's key is in the ring", () => {
  const en = new TrackLandscapeView(moodDeck({ value: null }, {}, "en"));
  en.update(lsData(lsSensor({ key: () => 14, keyRef: () => 9, chord: () => 19 }), lsPlayer(240)));
  assert.equal(en.el.querySelector(".key").textContent, "A major · player\nGm · 118 BPM");
  const runs = en.drawn.runs;
  assert.ok(runs.every((r) => r.source === "player"));
  // the player for the first 40 columns, then the room: two sources, the room's run drawn lighter
  const mixed = new TrackLandscapeView(moodDeck({ value: null }, {}, "pl"));
  mixed.update(lsData(lsSensor({ keyRef: (i) => (i < 40 ? 14 : null) }), lsPlayer(240)));
  assert.equal(mixed.el.querySelector(".key").textContent.split("\n")[0], "d-moll · odtwarzacz, teraz G-dur · pokój");
  assert.deepEqual([...new Set(mixed.drawn.runs.map((r) => r.source))].filter(Boolean), ["player", "room"]);
  const de = new TrackLandscapeView(moodDeck({ value: null }, {}, "de"));
  de.update(lsData(lsSensor({ keyRef: () => 14, chord: () => 19 }), lsPlayer(240)));
  assert.equal(de.el.querySelector(".key").textContent.split("\n")[0], "d-Moll · Player");
});

test("landscape (SPEC-095): a sensor without key_ref, or with only empty ones, renders as before", () => {
  for (const over of [{}, { keyRef: () => null }]) {
    const en = new TrackLandscapeView(moodDeck({ value: null }, {}, "en"));
    en.update(lsData(lsSensor({ chord: () => 19, ...over }), lsPlayer(240)));
    assert.equal(en.el.querySelector(".key").textContent, "D minor, now G major\nGm · 118 BPM");
  }
});

test("key spectrum (SPEC-095): the key now names its source once the player's key is in the ring", () => {
  const { view } = curveView({}, { sensor: { key: () => 14, keyRef: (i) => (i < 15 ? 14 : null) }, View: KeySpectrumView });
  view.frame(0, 1000);
  assert.equal(view.el.querySelector(".ksrc").textContent, "card.views.key_source.room", "the newest column is the room's");
  assert.equal(view._keySourceNow(), "room", "the source the strip's rightmost name gets (the canvas is not drawn here)");
  const plain = curveView({}, { sensor: { key: () => 14 }, View: KeySpectrumView }).view;
  plain.frame(0, 1000);
  assert.equal(plain.el.querySelector(".ksrc").textContent, "", "without the player's key: nothing");
});
