// The classic Ramka's ambient top zone (SPEC-083, "The ambient top zone"): every ambient screen keeps its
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
//   the zone's box        corner-taps-card measures the view's box when the zone turns on and when the view
//                         resizes (never on a hass update) and puts it on the document root: --ramka-zone-x,
//                         --ramka-zone-y (its left and top edge), --ramka-zone-w (its width), --ramka-zone-r
//                         (from its right edge to the page's). Outside kiosk mode Home Assistant's header and a
//                         docked sidebar move the view, so the body-level title, pill and weather banner place
//                         themselves with these (ZONE_TOP, ZONE_LEFT, ZONE_RIGHT, ZONE_HALF); absent, they
//                         fall back to the page's corners, as before the zone.
//   the left half         one row: the title first, then the weather banner in what is left of the half.
//                         The banner holds the left half (holdZoneLeft) while it shows; the title is then
//                         capped at TITLE_SHARE (40 %) of the half and the banner gets the rest; its right edge is put on the document root
//                         as --ramka-zone-title-end, where the banner starts. Neither is ever dropped.
//                         Whatever else lies in the left half (the HiFiSync view's "HiFiSync · page" group)
//                         reports its right edge the same way (reportLeftEnd); the banner starts after the
//                         furthest one.
//
// Every change is announced on window as ZONE_EVENT. The state is the window's, so every copy of this
// module on the page shares it.
//
//   setZone(on) -> changed            corner-taps-card
//   zoneOn() -> boolean
//   publishZoneTitle(text | null, owner?)  the owner defaults to one shared key
//   zoneTitle() -> string | null
//   holdZoneLeft(owner, on), zoneLeftHeld() -> boolean
//   placeZone(rect | null)            the view's box (x, y, w, r), or null to clear it
//   coverZone(owner, on), zoneCovered() -> boolean
//                                     the notice banner covers the zone while it shows (notices-card): the
//                                     title and the weather banner hide under it, in and out of kiosk mode
//   reportLeftEnd(owner, px | null)   a left-half occupant's right edge; --ramka-zone-title-end is the
//                                     furthest reported while the zone exists
//   watchZoneTitle(host, text, box) -> {start(), stop(), update()}
//                                     for a card: while the zone exists `host` carries data-zone (its CSS
//                                     hides the row the title replaces) and, while the card also shows (it
//                                     has client rects), publishes text(); `box()` is a block element of the
//                                     card whose size a ResizeObserver watches (a hidden section's display:
//                                     none sets it to zero), so nothing polls.

export const ZONE_H = 48;
export const ZONE_PROP = "--ramka-zone-h";
export const ZONE_EVENT = "domosenso-ramka-zone";
// The weather banner's least width in the left half: its icon and padding.
export const BANNER_MIN = 64;
export const ZONE_GAP = 16;
export const ZONE_TOP = "var(--ramka-zone-y, 0px)";
export const ZONE_LEFT = `calc(var(--ramka-zone-x, 0px) + ${ZONE_GAP}px)`;
export const ZONE_RIGHT = `calc(var(--ramka-zone-r, 0px) + ${ZONE_GAP}px)`;
export const ZONE_HALF = `calc(var(--ramka-zone-w, 100vw) / 2 - ${2 * ZONE_GAP}px)`;
// The title while the weather banner shares the half: 40 % of the half; the warning, which outranks the
// decorative title, gets the rest.
export const TITLE_SHARE = 0.4;
export const ZONE_HALF_SHARED = `calc((var(--ramka-zone-w, 100vw) / 2 - ${2 * ZONE_GAP}px) * ${TITLE_SHARE})`;
export const TITLE_END = "--ramka-zone-title-end";
const BOX = ["--ramka-zone-x", "--ramka-zone-y", "--ramka-zone-w", "--ramka-zone-r"];
const SHARED = Symbol.for("domosenso-ramka-zone-title");

const state = () => (window.__ramkaZone ??= { titles: new Map(), seq: 0, left: new Set(), ends: new Map(), covers: new Set() });
const announce = () => window.dispatchEvent(new Event(ZONE_EVENT));

export function zoneOn() {
  return document.documentElement.style.getPropertyValue(ZONE_PROP) !== "";
}

export function setZone(on) {
  if (on === zoneOn()) return false;
  const style = document.documentElement.style;
  if (on) style.setProperty(ZONE_PROP, `${ZONE_H}px`);
  else {
    style.removeProperty(ZONE_PROP);
    for (const p of [...BOX, TITLE_END]) style.removeProperty(p);
    (state().ends ??= new Map()).clear();
  }
  announce();
  return true;
}

export function placeZone(rect) {
  const style = document.documentElement.style;
  const values = rect ? [rect.x, rect.y, rect.w, rect.r].map((v) => `${Math.round(v)}px`) : [];
  let changed = false;
  BOX.forEach((p, i) => {
    const v = values[i] ?? "";
    if (style.getPropertyValue(p) === v) return;
    changed = true;
    if (v) style.setProperty(p, v);
    else style.removeProperty(p);
  });
  if (changed) announce();
  return changed;
}

export function reportLeftEnd(owner, px) {
  const ends = (state().ends ??= new Map());
  if (px == null || !zoneOn()) ends.delete(owner);
  else ends.set(owner, Math.ceil(px));
  const style = document.documentElement.style;
  const v = ends.size ? `${Math.max(...ends.values())}px` : "";
  if (style.getPropertyValue(TITLE_END) === v) return;
  if (v) style.setProperty(TITLE_END, v);
  else style.removeProperty(TITLE_END);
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

export function coverZone(owner, on) {
  const covers = (state().covers ??= new Set());
  if (on === covers.has(owner)) return;
  if (on) covers.add(owner);
  else covers.delete(owner);
  announce();
}

export function zoneCovered() {
  return (state().covers ??= new Set()).size > 0;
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
