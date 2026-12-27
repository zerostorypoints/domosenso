// Swipes and taps for the whole app, touch events for a finger and pointer events for a mouse, as the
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
const OWN = 'input, button, select, textarea, label, a[href], [role="slider"], [role="button"], [data-own-gesture], [data-own-swipe], [data-strip]';

export function attachGestures(el, { onSwipe, onTap } = {}) {
  let start = null;
  let swipedAt = -Infinity;

  // The input paths: touch events (as the classic corner-taps-card; in the Companion WebView a vertical
  // pointer drag ends in pointercancel, touchend still arrives) and, for a mouse, pointer events. A
  // pointer of type touch is ignored: its touch events count.
  const begin = (e, x, y, id) => {
    const path = e.composedPath?.() ?? [e.target];
    if (path.some((n) => n?.nodeType === 1 && n.matches?.(OWN) && !n.matches("[data-quick], .apc, .as-machine, .as-group, .as-all"))) return;
    start = { id, x, y, t: Date.now() };
  };
  const finish = (e, x, y, id) => {
    const s = start;
    if (!s || id !== s.id) return;
    start = null;
    const dx = x - s.x, dy = y - s.y;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (Date.now() - s.t <= SWIPE_MS) {
      let dir = null;
      if (ay >= SWIPE_PX && ay >= RATIO * ax) dir = dy < 0 ? "up" : "down";
      else if (ax >= SWIPE_PX && ax >= RATIO * ay) dir = dx < 0 ? "left" : "right";
      if (dir) { swipedAt = Date.now(); onSwipe?.(dir); return; }
    }
    if (ax < TAP_PX && ay < TAP_PX) onTap?.(e);
  };
  const onDown = (e) => {
    if (e.pointerType === "touch") return;
    if (start) { start = null; return; }                                  // a second pointer: no gesture
    begin(e, e.clientX, e.clientY, e.pointerId);
  };
  const onUp = (e) => { if (e.pointerType !== "touch") finish(e, e.clientX, e.clientY, e.pointerId); };
  const onCancel = () => { start = null; };
  const onTouchStart = (e) => {
    if (e.touches?.length > 1) { start = null; return; }                  // a second finger: no gesture
    const t = e.changedTouches?.[0];
    if (t) begin(e, t.clientX, t.clientY, "touch");
  };
  const onTouchEnd = (e) => {
    const t = e.changedTouches?.[0];
    if (t) finish(e, t.clientX, t.clientY, "touch");
  };
  const onClick = (e) => {
    if (Date.now() - swipedAt > CLICK_GUARD_MS) return;
    swipedAt = -Infinity;
    e.stopPropagation();
    e.preventDefault();
  };

  const passive = { passive: true };
  el.addEventListener("touchstart", onTouchStart, passive);
  el.addEventListener("touchend", onTouchEnd, passive);
  el.addEventListener("touchcancel", onCancel, passive);
  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onCancel);
  el.addEventListener("click", onClick, true);
  return () => {
    el.removeEventListener("touchstart", onTouchStart, passive);
    el.removeEventListener("touchend", onTouchEnd, passive);
    el.removeEventListener("touchcancel", onCancel, passive);
    el.removeEventListener("pointerdown", onDown);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onCancel);
    el.removeEventListener("click", onClick, true);
    start = null;
  };
}
