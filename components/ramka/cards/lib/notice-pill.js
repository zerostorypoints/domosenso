// The classic Ramka's notice pill (notices-card, SPEC-080) sits at the top right of the ambient pages,
// over whatever a card draws there. While it shows, its box is published on the page so a card can keep
// its labels clear of it:
//
//   --ramka-notice-pill-w   on document.documentElement: the pill's width, its 16 px right margin and a
//                           12 px gap, in px: how far from the screen's right edge the pill reaches
//   --ramka-notice-pill-h   the pill's bottom edge and the 12 px gap, in px
//
// Both are absent while no pill shows (no hub, a notice banner instead, another mode), so a card that
// reads them with a fallback (`var(--ramka-notice-pill-w, 0px)`) renders exactly as before. Custom
// properties inherit through shadow roots. A change is announced on window as PILL_EVENT.
//
//   publishPill({width, bottom} | null)      the notices card, when the pill's text or visibility changes
//   pillBox() -> {w, h} | null               the published box, in px
//   pillOverlap(rect, box, width) -> {x, y} | null
//                                            how far a box reaches into the pill's corner of a screen
//                                            `width` wide: x from the right, y from the top; null when it
//                                            does not (lower on its page, left of the pill, no pill)
//   clearOfPill(host, row, onChange?) -> {start(), stop(), check()}
//                                            for a card whose `row()` element may sit in that corner:
//                                            while it reaches under the pill, the host carries the
//                                            attribute data-pill-clear and the properties --pill-clear-x
//                                            and --pill-clear-y (the overlap, px), which its CSS turns into
//                                            room for the pill in that one row. Checked when the pill
//                                            changes, on a window resize and when the host's size changes,
//                                            and onChange(on) runs when the mark or the overlap changed
//                                            (a view coming into sight); the reserve must not move the
//                                            row's top or right edge, so a check never undoes itself.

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

export function pillOverlap(rect, box, width) {
  if (!box || !rect || rect.bottom <= rect.top || rect.right <= rect.left) return null;
  const left = width - box.w;
  if (rect.top >= box.h || rect.bottom <= 0 || rect.right <= left) return null;
  return {x: Math.ceil(rect.right - left), y: Math.ceil(box.h - rect.top)};
}

export function clearOfPill(host, row, onChange = () => {}) {
  let on = false, key = "", ro = null;
  const check = () => {
    const el = row();
    const o = el && host.isConnected ? pillOverlap(el.getBoundingClientRect(), pillBox(), window.innerWidth) : null;
    const was = key;
    on = !!o;
    key = o ? `${o.x},${o.y}` : "";
    if (o) {
      host.style.setProperty("--pill-clear-x", `${o.x}px`);
      host.style.setProperty("--pill-clear-y", `${o.y}px`);
    } else {
      host.style.removeProperty("--pill-clear-x");
      host.style.removeProperty("--pill-clear-y");
    }
    host.toggleAttribute("data-pill-clear", on);
    if (key !== was) onChange(on);
  };
  return {
    check,
    start() {
      window.addEventListener(PILL_EVENT, check);
      window.addEventListener("resize", check);
      if (typeof ResizeObserver === "function" && !ro) { ro = new ResizeObserver(() => check()); ro.observe(host); }
      check();
    },
    stop() {
      window.removeEventListener(PILL_EVENT, check);
      window.removeEventListener("resize", check);
      ro?.disconnect();
      ro = null;
    },
  };
}
