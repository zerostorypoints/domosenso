// Swipes and taps for the whole app, one set of Pointer Event listeners (touch and mouse), as the
// classic Ramka's corner-taps-card reads them: a swipe is 40 px or more along one axis and 1.5 times
// more along it than across, within 1.5 s. A swipe never counts as a tap: it swallows the click that
// follows it. A gesture that starts on a control (input, button, slider...) belongs to the control.
//
//   attachGestures(el, {onSwipe(dir: "up"|"down"|"left"|"right"), onTap?(event)}) -> detach()
//
// `onTap` fires on pointerup of a press that did not move; the app itself keeps listening to click
// for taps (a click knows its target), so it passes none.
export const SWIPE_PX = 40;
export const SWIPE_MS = 1500;
const RATIO = 1.5;
const TAP_PX = 10;
const CLICK_GUARD_MS = 500;
const OWN = 'input, button, select, textarea, label, a[href], [role="slider"], [role="button"], [data-own-gesture], [data-own-swipe]';

export function attachGestures(el, { onSwipe, onTap } = {}) {
  let start = null;
  let swipedAt = -Infinity;

  const onDown = (e) => {
    if (start) { start = null; return; }                                  // a second pointer: no gesture
    const path = e.composedPath?.() ?? [e.target];
    if (path.some((n) => n?.nodeType === 1 && n.matches?.(OWN))) return;
    start = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() };
  };
  const onUp = (e) => {
    const s = start;
    if (!s || e.pointerId !== s.id) return;
    start = null;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (Date.now() - s.t <= SWIPE_MS) {
      let dir = null;
      if (ay >= SWIPE_PX && ay >= RATIO * ax) dir = dy < 0 ? "up" : "down";
      else if (ax >= SWIPE_PX && ax >= RATIO * ay) dir = dx < 0 ? "left" : "right";
      if (dir) { swipedAt = Date.now(); onSwipe?.(dir); return; }
    }
    if (ax < TAP_PX && ay < TAP_PX) onTap?.(e);
  };
  const onCancel = () => { start = null; };
  const onClick = (e) => {
    if (Date.now() - swipedAt > CLICK_GUARD_MS) return;
    swipedAt = -Infinity;
    e.stopPropagation();
    e.preventDefault();
  };

  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onCancel);
  el.addEventListener("click", onClick, true);
  return () => {
    el.removeEventListener("pointerdown", onDown);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onCancel);
    el.removeEventListener("click", onClick, true);
    start = null;
  };
}
