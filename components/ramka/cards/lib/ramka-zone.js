// The classic Ramka's ambient top zone (SPEC-080, "The ambient top zone"): every ambient screen keeps its
// top ZONE_H px free of the page's own controls, readings and labels. Not a bar: no background, no line.
// The left half carries a quiet page title, the right half the system's (the notice pill).
//
//   --ramka-zone-h        on document.documentElement while the zone exists (`48px`), absent otherwise.
//                         corner-taps-card sets it while the mode is ambient; its style in the sections view
//                         adds it to the view's top padding, and the dashboard template subtracts it from
//                         each ambient screen's one flexible card (`var(--ramka-zone-h, 0px)`), so a page
//                         without it (the preview's frames, another dashboard, the controls) is as before.
//   the title             a card owning an ambient screen publishes its title (publishZoneTitle); one
//                         page-level element (corner-taps-card) draws the last one published by a card
//                         still holding one. A card clears its own when its section hides or it leaves.
//   the left half held    another element in the zone's left half (the weather banner) holds it; the
//                         title gives way while it does.
//
// Every change is announced on window as ZONE_EVENT. The state is the window's, so every copy of this
// module on the page shares it.
//
//   setZone(on) -> changed            corner-taps-card
//   zoneOn() -> boolean
//   publishZoneTitle(text | null, owner?)  the owner defaults to one shared key
//   zoneTitle() -> string | null
//   holdZoneLeft(owner, on), zoneLeftHeld() -> boolean
//   watchZoneTitle(host, text, box) -> {start(), stop(), update()}
//                                     for a card: while the zone exists `host` carries data-zone (its CSS
//                                     hides the row the title replaces) and, while the card also shows (it
//                                     has client rects), publishes text(); `box()` is a block element of the
//                                     card whose size a ResizeObserver watches (a hidden section's display:
//                                     none sets it to zero), so nothing polls.

export const ZONE_H = 48;
export const ZONE_PROP = "--ramka-zone-h";
export const ZONE_EVENT = "domosenso-ramka-zone";
const SHARED = Symbol.for("domosenso-ramka-zone-title");

const state = () => (window.__ramkaZone ??= { titles: new Map(), seq: 0, left: new Set() });
const announce = () => window.dispatchEvent(new Event(ZONE_EVENT));

export function zoneOn() {
  return document.documentElement.style.getPropertyValue(ZONE_PROP) !== "";
}

export function setZone(on) {
  if (on === zoneOn()) return false;
  const style = document.documentElement.style;
  if (on) style.setProperty(ZONE_PROP, `${ZONE_H}px`);
  else style.removeProperty(ZONE_PROP);
  announce();
  return true;
}

function current() {
  let best = null;
  for (const entry of state().titles.values()) if (!best || entry.seq > best.seq) best = entry;
  return best ? best.text : null;
}

export function zoneTitle() {
  return current();
}

export function publishZoneTitle(text, owner = SHARED) {
  const s = state();
  const before = current();
  const was = s.titles.get(owner);
  if (text) {
    if (!was || was.text !== text) s.titles.set(owner, { text: String(text), seq: ++s.seq });
  } else s.titles.delete(owner);
  if (current() !== before) announce();
}

export function holdZoneLeft(owner, on) {
  const left = state().left;
  if (on === left.has(owner)) return;
  if (on) left.add(owner);
  else left.delete(owner);
  announce();
}

export function zoneLeftHeld() {
  return state().left.size > 0;
}

export function watchZoneTitle(host, text, box) {
  let ro = null, running = false;
  const update = () => {
    const on = running && zoneOn();
    host.toggleAttribute("data-zone", on);
    const shown = on && host.isConnected && host.getClientRects().length > 0;
    publishZoneTitle(shown ? text() : null, host);
  };
  // A zone event is also raised by a title change: only the zone's own state matters here.
  const onZone = () => { if (host.hasAttribute("data-zone") !== zoneOn()) update(); };
  return {
    update,
    start() {
      if (running) return;
      running = true;
      window.addEventListener(ZONE_EVENT, onZone);
      const el = box();
      if (el && typeof ResizeObserver === "function") { ro = new ResizeObserver(() => update()); ro.observe(el); }
      update();
    },
    stop() {
      running = false;
      window.removeEventListener(ZONE_EVENT, onZone);
      ro?.disconnect();
      ro = null;
      update();
    },
  };
}
