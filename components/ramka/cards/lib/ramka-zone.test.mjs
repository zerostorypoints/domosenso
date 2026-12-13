import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import {
  ZONE_H, ZONE_PROP, ZONE_EVENT, zoneOn, setZone, publishZoneTitle, zoneTitle, holdZoneLeft, zoneLeftHeld, watchZoneTitle,
} from "./ramka-zone.js";

beforeEach(() => {
  setZone(false);
  delete window.__ramkaZone;
  document.body.replaceChildren();
});

test("the zone is one constant, on the page as --ramka-zone-h while it exists, absent otherwise", () => {
  assert.equal(ZONE_H, 48);
  assert.equal(ZONE_PROP, "--ramka-zone-h");
  const seen = [];
  const on = () => seen.push(document.documentElement.style.getPropertyValue(ZONE_PROP));
  window.addEventListener(ZONE_EVENT, on);
  assert.equal(zoneOn(), false);
  assert.equal(setZone(true), true);
  assert.equal(document.documentElement.style.getPropertyValue(ZONE_PROP), "48px");
  assert.equal(zoneOn(), true);
  assert.equal(setZone(true), false, "no change, no event");
  assert.equal(setZone(false), true);
  assert.equal(document.documentElement.style.getPropertyValue(ZONE_PROP), "");
  window.removeEventListener(ZONE_EVENT, on);
  assert.deepEqual(seen, ["48px", ""]);
});

test("the title: the last one published by a card still holding one; a card clears only its own", () => {
  const a = {}, b = {};
  let events = 0;
  const on = () => { events += 1; };
  window.addEventListener(ZONE_EVENT, on);
  assert.equal(zoneTitle(), null);
  publishZoneTitle("Sunday 13 December", a);
  assert.equal(zoneTitle(), "Sunday 13 December");
  publishZoneTitle("Plants · 1 / 2", b);
  assert.equal(zoneTitle(), "Plants · 1 / 2");
  // A screen switch can run the new card's publish before the old card's clear: the new title stays.
  publishZoneTitle(null, a);
  assert.equal(zoneTitle(), "Plants · 1 / 2");
  publishZoneTitle("Plants · 1 / 2", b);
  publishZoneTitle(null, b);
  assert.equal(zoneTitle(), null);
  publishZoneTitle("", a);
  assert.equal(zoneTitle(), null, "an empty text is no title");
  publishZoneTitle("Kitchen");
  assert.equal(zoneTitle(), "Kitchen", "one owner by default");
  publishZoneTitle(null);
  window.removeEventListener(ZONE_EVENT, on);
  assert.equal(events, 5, "an event per change only");
});

test("the left half held by another element (the weather banner): the title gives way", () => {
  const banner = {};
  assert.equal(zoneLeftHeld(), false);
  holdZoneLeft(banner, true);
  assert.equal(zoneLeftHeld(), true);
  holdZoneLeft(banner, false);
  assert.equal(zoneLeftHeld(), false);
});

// A card owning an ambient screen publishes its title while the zone exists and the card shows; its
// section hidden (display: none, no client rects) or the card gone clears it. Observed, never polled.
class FakeRO {
  static all = [];
  constructor(cb) { this.cb = cb; this.targets = []; FakeRO.all.push(this); }
  observe(el) { this.targets.push(el); }
  disconnect() { this.targets = []; }
  fire() { this.cb([]); }
}

test("watchZoneTitle: published while the zone exists and the card shows, cleared otherwise", () => {
  const real = globalThis.ResizeObserver;
  globalThis.ResizeObserver = FakeRO;
  try {
    const host = document.createElement("div");
    const box = document.createElement("div");
    host.append(box);
    document.body.append(host);
    let shown = true;
    host.getClientRects = () => (shown ? [{ width: 10, height: 10 }] : []);
    let text = "Sunday 13 December";
    const watch = watchZoneTitle(host, () => text, () => box);
    watch.start();
    assert.equal(zoneTitle(), null, "no zone: nothing");
    assert.equal(host.hasAttribute("data-zone"), false);
    setZone(true);
    assert.equal(zoneTitle(), "Sunday 13 December");
    assert.equal(host.hasAttribute("data-zone"), true);
    text = "Monday 14 December";
    watch.update();
    assert.equal(zoneTitle(), "Monday 14 December");
    // The section's visibility went false: the observer on the card's box fires.
    shown = false;
    FakeRO.all.at(-1).fire();
    assert.equal(zoneTitle(), null);
    shown = true;
    FakeRO.all.at(-1).fire();
    assert.equal(zoneTitle(), "Monday 14 December");
    setZone(false);
    assert.equal(zoneTitle(), null);
    assert.equal(host.hasAttribute("data-zone"), false, "without the zone the card is as before");
    setZone(true);
    watch.stop();
    assert.equal(zoneTitle(), null, "a stopped (disconnected) card leaves no title");
    assert.equal(host.hasAttribute("data-zone"), false);
  } finally {
    globalThis.ResizeObserver = real;
  }
});

test("placeZone: the view's box on the root, announced once per change, cleared with the zone", async () => {
  const { setZone, placeZone, ZONE_EVENT } = await import("./ramka-zone.js");
  setZone(true);
  let events = 0;
  const count = () => events++;
  window.addEventListener(ZONE_EVENT, count);
  const root = document.documentElement.style;
  try {
    assert.equal(placeZone({ x: 256, y: 56, w: 844, r: 0 }), true);
    assert.deepEqual(["x", "y", "w", "r"].map((k) => root.getPropertyValue(`--ramka-zone-${k}`)), ["256px", "56px", "844px", "0px"]);
    assert.equal(placeZone({ x: 256, y: 56, w: 844, r: 0 }), false, "the same box: nothing");
    assert.equal(events, 1);
    root.setProperty("--ramka-zone-title-end", "300px");
    setZone(false);
    assert.deepEqual(["x", "y", "w", "r", "title-end"].map((k) => root.getPropertyValue(`--ramka-zone-${k}`)), ["", "", "", "", ""]);
  } finally { window.removeEventListener(ZONE_EVENT, count); setZone(false); }
});

test("reportLeftEnd: the furthest occupant of the left half, only while the zone exists; coverZone", async () => {
  const { setZone, reportLeftEnd, coverZone, zoneCovered, ZONE_EVENT } = await import("./ramka-zone.js");
  const root = document.documentElement.style;
  const title = {}, hifi = {};
  setZone(false);
  reportLeftEnd(title, 300);
  assert.equal(root.getPropertyValue("--ramka-zone-title-end"), "", "no zone: nothing");
  setZone(true);
  try {
    reportLeftEnd(title, 299.2);
    reportLeftEnd(hifi, 250);
    assert.equal(root.getPropertyValue("--ramka-zone-title-end"), "300px");
    reportLeftEnd(title, null);
    assert.equal(root.getPropertyValue("--ramka-zone-title-end"), "250px");
    let events = 0;
    const count = () => events++;
    window.addEventListener(ZONE_EVENT, count);
    coverZone(title, true);
    coverZone(title, true);
    assert.deepEqual([zoneCovered(), events], [true, 1]);
    coverZone(title, false);
    assert.deepEqual([zoneCovered(), events], [false, 2]);
    window.removeEventListener(ZONE_EVENT, count);
    setZone(false);
    assert.equal(root.getPropertyValue("--ramka-zone-title-end"), "");
    setZone(true);
    assert.equal(root.getPropertyValue("--ramka-zone-title-end"), "", "the reports went with the zone");
  } finally { setZone(false); }
});
