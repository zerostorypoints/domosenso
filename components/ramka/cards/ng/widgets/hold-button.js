// A button that acts only when it is held: a finger, the mouse, Enter or Space, for one second. What starts or
// stops a real machine goes through here, so every doubt ends the hold: the finger moves or slides off, a second one
// touches the screen, a key comes to the finger or a finger to the key, the page is hidden, the button is switched off or taken away.
//
//   holdButton(el, {onBegin, onHold, onShort}) -> {active, cancel(), destroy()}
//
// While it is held `--hold` on el goes from 0 to 1 (the ring). onHold comes once per press, just after the second: a page
// that was busy may run its timer while the finger's lift still waits, so the timer never acts itself. It gives way
// first, and how long the finger was down is told by the lift's own time, not by when the page got to it.
// onShort when it was let go before, when the page gave no frames to act in, and for a click without a press (a screen reader's double tap).
// `aria-disabled` keeps the button from acting; it stays in the tab order, so that the focus is not lost.
export const HOLD_MS = 1000;
const MOVE_PX = 10;
// How the timer gives way: rounds of a task and then a frame, with which browsers hand over the input that waits. Rounds and not
// milliseconds, because a page that is busy again fills any time without looking at its input.
// Known limit: a lift that the browser itself delivers hundreds of ms late, while the page runs freely, cannot be told
// from a finger that is still there.
const ROUNDS = 3;
// A page without frames would leave the hold for whenever they come back: it ends instead, as one let go too soon.
const FRAMELESS_MS = 1500;
// A lift the page hears of later than this no longer sends: the machine would start when nobody expects it.
const STALE_MS = 300;
// The click that ends a press comes right after it.
const CLICK_MS = 500;

export function holdButton(el, { onBegin, onHold, onShort } = {}) {
  let press = null;                 // {id: pointer id or key, x, y, stamp: the event's time, from: when the page got it, rounds: how often the timer has given way, done}
  let timer = null, limit = null, frame = null, turn = null, ended = -Infinity, refused = null;
  const off = () => el.disabled || el.getAttribute("aria-disabled") === "true";
  const able = () => !off() && el.isConnected;

  function stop() {
    clearTimeout(timer);
    clearTimeout(limit);
    globalThis.cancelAnimationFrame?.(frame);
    globalThis.cancelAnimationFrame?.(turn);
    timer = limit = frame = turn = null;
    el.style.removeProperty("--hold");
    delete el.dataset.held;
  }
  function cancel() {
    if (!press) return;
    press = null;
    ended = performance.now();
    stop();
  }
  // Ended by the page, not by the finger: whoever can see the button is told.
  function giveUp() {
    const seen = able() && document.visibilityState !== "hidden";
    cancel();
    if (seen) onShort?.();
  }
  function ring() {
    if (!press || press.done) return;
    el.style.setProperty("--hold", String(+Math.min(1, (performance.now() - press.from) / HOLD_MS).toFixed(3)));
    frame = globalThis.requestAnimationFrame?.(ring);
  }
  function due() {
    if (!press || press.done) return;
    if (!able()) { cancel(); return; }
    if (press.rounds < ROUNDS) {
      if (!press.rounds++) limit = setTimeout(giveUp, FRAMELESS_MS);
      timer = setTimeout(() => { turn = globalThis.requestAnimationFrame?.(due); }, 0);
      return;
    }
    press.done = true;
    stop();
    onHold?.();
  }
  function begin(id, e) {
    press = { id, x: e.clientX, y: e.clientY, stamp: e.timeStamp, from: performance.now(), rounds: 0, done: false };
    el.style.setProperty("--hold", "0");
    el.dataset.held = "";
    timer = setTimeout(due, HOLD_MS);
    frame = globalThis.requestAnimationFrame?.(ring);
    onBegin?.();
  }
  // Let go. A hold is one by the lift's own time and by the page's: a press the page only heard of afterwards had no ring.
  function end(id, e) {
    if (!press || press.id !== id) return;
    const { stamp, from, done } = press, may = able();
    cancel();
    if (done || !may) return;
    const held = e.timeStamp - stamp, known = performance.now() - from;
    if (held >= HOLD_MS && known >= HOLD_MS && known - held <= STALE_MS) onHold?.(); else onShort?.();
  }

  const onDown = (e) => {
    if (e === refused || press || e.isPrimary === false || e.button || off()) return;
    // A finger keeps its events to the button it began on; without that its leaving is seen.
    try { el.releasePointerCapture?.(e.pointerId); } catch { /* not captured */ }
    begin(e.pointerId, e);
  };
  // Any other pointer, anywhere on the page.
  const onOther = (e) => { if (press) { refused = e; cancel(); } };
  // Enter or Space, anywhere; the key that is held repeats itself.
  const onOtherKey = (e) => {
    if (!press || (e.key !== "Enter" && e.key !== " ") || (press.id === e.key && e.composedPath().includes(el))) return;
    refused = e;
    cancel();
  };
  const onMove = (e) => { if (press && !press.done && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_PX) cancel(); };
  const onUp = (e) => { onMove(e); end(e.pointerId, e); };
  const onGone = (e) => { if (press && e.pointerId === press.id) cancel(); };
  const onKeyDown = (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();             // the browser's own click
    if (e === refused || e.repeat || press || off()) return;
    begin(e.key, e);
  };
  const onKeyUp = (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    end(e.key, e);
  };
  const onClick = () => { if (!press && !off() && performance.now() - ended > CLICK_MS) onShort?.(); };
  const onMenu = (e) => e.preventDefault();
  const onHidden = () => { if (document.visibilityState === "hidden") cancel(); };

  const all = [[el, "pointerdown", onDown], [el, "pointermove", onMove], [el, "pointerup", onUp], [el, "pointercancel", onGone], [el, "pointerleave", onGone],
    [el, "keydown", onKeyDown], [el, "keyup", onKeyUp], [el, "blur", cancel], [el, "click", onClick], [el, "contextmenu", onMenu],
    [window, "pointerdown", onOther, true], [window, "keydown", onOtherKey, true], [window, "blur", cancel], [document, "visibilitychange", onHidden]];
  for (const [on, type, f, capture] of all) on.addEventListener(type, f, !!capture);
  return {
    get active() { return !!press && !press.done; },
    cancel,
    destroy() {
      cancel();
      for (const [on, type, f, capture] of all) on.removeEventListener(type, f, !!capture);
    },
  };
}
