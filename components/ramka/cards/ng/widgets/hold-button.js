// A button that acts only when it is held: a finger, the mouse, Enter or Space, for one second. What starts or
// stops a real machine goes through here, so every doubt ends the hold: the finger moves or slides off, a second one
// touches the screen, the page is hidden, the button is switched off or taken away.
//
//   holdButton(el, {onHold, onShort}) -> {active, destroy()}
//
// While it is held `--hold` on el goes from 0 to 1 (the ring). onHold comes once per press, at the second and not at
// the lift; onShort when it was let go before, and for a click without a press (a screen reader's double tap).
// `aria-disabled` keeps the button from acting; it stays in the tab order, so that the focus is not lost.
export const HOLD_MS = 1000;
const MOVE_PX = 10;
// A page that was busy runs its timer late, and a lift of the finger may wait behind it: that goes first.
const LATE_MS = 100, GRACE_MS = 50;
// The click that ends a press comes right after it.
const CLICK_MS = 500;

export function holdButton(el, { onHold, onShort } = {}) {
  let press = null;                 // {id: pointer id or key, x, y, from, late, done}
  let timer = null, frame = null, ended = -Infinity, refused = null;
  const off = () => el.disabled || el.getAttribute("aria-disabled") === "true";

  function stop() {
    clearTimeout(timer);
    globalThis.cancelAnimationFrame?.(frame);
    timer = frame = null;
    el.style.removeProperty("--hold");
    delete el.dataset.held;
  }
  function cancel() {
    if (!press) return;
    press = null;
    ended = performance.now();
    stop();
  }
  function ring() {
    if (!press || press.done) return;
    el.style.setProperty("--hold", String(+Math.min(1, (performance.now() - press.from) / HOLD_MS).toFixed(3)));
    frame = globalThis.requestAnimationFrame?.(ring);
  }
  function due() {
    if (!press || press.done) return;
    if (off() || !el.isConnected) { cancel(); return; }
    if (!press.late && performance.now() - press.from > HOLD_MS + LATE_MS) {
      press.late = true;
      timer = setTimeout(due, GRACE_MS);
      return;
    }
    press.done = true;
    stop();
    onHold?.();
  }
  function begin(id, x = 0, y = 0) {
    press = { id, x, y, from: performance.now(), late: false, done: false };
    el.style.setProperty("--hold", "0");
    el.dataset.held = "";
    timer = setTimeout(due, HOLD_MS);
    frame = globalThis.requestAnimationFrame?.(ring);
  }
  // Let go: before the second it was a short press. After a late timer nobody knows how long it was.
  function end(id) {
    if (!press || press.id !== id) return;
    const short = !press.done && !press.late;
    cancel();
    if (short) onShort?.();
  }

  const onDown = (e) => {
    if (e === refused || press || e.isPrimary === false || e.button || off()) return;
    // A finger keeps its events to the button it began on; without that its leaving is seen.
    try { el.releasePointerCapture?.(e.pointerId); } catch { /* not captured */ }
    begin(e.pointerId, e.clientX, e.clientY);
  };
  // Any other pointer, anywhere on the page.
  const onOther = (e) => { if (press) { refused = e; cancel(); } };
  const onMove = (e) => { if (press && !press.done && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_PX) cancel(); };
  const onUp = (e) => end(e.pointerId);
  const onGone = (e) => { if (press && e.pointerId === press.id) cancel(); };
  const onKeyDown = (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();             // the browser's own click
    if (e.repeat || press || off()) return;
    begin(e.key);
  };
  const onKeyUp = (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    end(e.key);
  };
  const onClick = () => { if (!press && !off() && performance.now() - ended > CLICK_MS) onShort?.(); };
  const onMenu = (e) => e.preventDefault();
  const onHidden = () => { if (document.visibilityState === "hidden") cancel(); };

  const all = [[el, "pointerdown", onDown], [el, "pointermove", onMove], [el, "pointerup", onUp], [el, "pointercancel", onGone], [el, "pointerleave", onGone],
    [el, "keydown", onKeyDown], [el, "keyup", onKeyUp], [el, "blur", cancel], [el, "click", onClick], [el, "contextmenu", onMenu],
    [window, "pointerdown", onOther, true], [window, "blur", cancel], [document, "visibilitychange", onHidden]];
  for (const [on, type, f, capture] of all) on.addEventListener(type, f, !!capture);
  return {
    get active() { return !!press && !press.done; },
    destroy() {
      cancel();
      for (const [on, type, f, capture] of all) on.removeEventListener(type, f, !!capture);
    },
  };
}
