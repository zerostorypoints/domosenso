// The classic Ramka's notice pill (notices-card, SPEC-083) sits in the right half of the ambient pages' top
// zone. While it shows, its box is published on the page; its one reader is the HiFiSync full-screen view,
// which covers the zone with its own header and keeps that header's right label clear of the pill:
//
//   --ramka-notice-pill-w   on document.documentElement: the pill's width, its 16 px right margin and a
//                           12 px gap, in px: how far from the screen's right edge the pill reaches
//   --ramka-notice-pill-h   the pill's bottom edge and the 12 px gap, in px
//
// Both are absent while no pill shows (no hub, a notice banner instead, another mode), so a reader with a
// fallback (`var(--ramka-notice-pill-w, 0px)`) renders exactly as before. Custom properties inherit
// through shadow roots. A change is announced on window as PILL_EVENT.
//
//   publishPill({width, bottom} | null)      the notices card, when the pill's text, visibility or box changes
//   pillBox() -> {w, h} | null               the published box, in px

export const PILL_W = "--ramka-notice-pill-w";
export const PILL_H = "--ramka-notice-pill-h";
export const PILL_EVENT = "domosenso-notice-pill";
// The pill's right margin (notices-card: right:16px) and the gap a label keeps from it.
export const PILL_MARGIN = 16;
export const PILL_GAP = 12;

const px = (value) => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : null;
};

export function pillBox() {
  const style = document.documentElement.style;
  const w = px(style.getPropertyValue(PILL_W)), h = px(style.getPropertyValue(PILL_H));
  return w == null || h == null ? null : {w, h};
}

export function publishPill(box) {
  const style = document.documentElement.style;
  const before = [style.getPropertyValue(PILL_W), style.getPropertyValue(PILL_H)].join();
  if (box) {
    style.setProperty(PILL_W, `${Math.ceil(box.width + PILL_MARGIN + PILL_GAP)}px`);
    style.setProperty(PILL_H, `${Math.ceil(box.bottom + PILL_GAP)}px`);
  } else {
    style.removeProperty(PILL_W);
    style.removeProperty(PILL_H);
  }
  if ([style.getPropertyValue(PILL_W), style.getPropertyValue(PILL_H)].join() === before) return false;
  window.dispatchEvent(new Event(PILL_EVENT));
  return true;
}
