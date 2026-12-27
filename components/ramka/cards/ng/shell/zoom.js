// A drawing over the whole screen of a phone: moved with a finger, made larger with two, by a double tap or the buttons.
// For what is drawn wider than a phone and loses its sense in pieces (the home's wiring, a floor plan).
//
//   fullScreen(slot, ctx, {title, mount(host) -> {update(hass), destroy()}, frame?: [w, h], own?, detail?}) -> {update(ctx), destroy()}
//
// It puts a button on `slot`, on a phone only. Opened, the drawing is mounted a second time in a frame of the size it has on a
// tablet, so that it needs no form of its own, and the frame is scaled. A drawing much wider than the screen lies on its side at first;
// when the phone is turned it is fitted anew. `own`: the drawing has gestures of its own and gets the plain screen.
// `detail(host)`: what the drawing opens over itself on a tap; the screen goes to it, and back when it is closed.
// It stands in a <dialog>: above Home Assistant's bar, closed by Escape, and the focus goes back to the button.
import { esc } from "../widgets/base.js";
import { icon } from "./icons.js";

const MOVED = 8, TWICE_MS = 320, MOST = 5;

// Where a frame of w x h lies on a screen of vw x vh: turned when that shows it a third larger, whole and in the middle.
export function fitted([w, h], [vw, vh], turned) {
  const k = (t) => Math.min(vw / (t ? h : w), vh / (t ? w : h));
  const t = turned ?? k(true) > k(false) * 1.3;
  return held({ turned: t, k: k(t), x: 0, y: 0 }, [w, h], [vw, vh]);
}

// No edge comes inside the screen while the drawing is larger than it; a smaller one stays in the middle.
export function held(at, [w, h], [vw, vh]) {
  const bw = (at.turned ? h : w) * at.k, bh = (at.turned ? w : h) * at.k;
  const hold = (v, size, view) => (size <= view ? (view - size) / 2 : Math.min(0, Math.max(view - size, v)));
  return { ...at, x: hold(at.x, bw, vw), y: hold(at.y, bh, vh) };
}

// Larger or smaller by `by`; what lies under the point stays there.
export function scaled(at, by, [px, py], frame, view) {
  const least = fitted(frame, view, at.turned).k, k = Math.min(Math.max(at.k * by, least), least * MOST), r = k / at.k;
  return held({ ...at, k, x: px - (px - at.x) * r, y: py - (py - at.y) * r }, frame, view);
}

// The screen filled with a part of the drawing, a rectangle [x, y, w, h] on the screen as it is now; not larger than it is easy to read.
export function filled(at, [x, y, w, h], frame, [vw, vh]) {
  const [u, v, pw, ph] = [x - at.x, y - at.y, w, h].map((n) => n / at.k);
  const k = Math.max(fitted(frame, [vw, vh], at.turned).k, Math.min((vw - 24) / pw, (vh - 24) / ph, 1.2));
  return held({ ...at, k, x: vw / 2 - (u + pw / 2) * k, y: vh / 2 - (v + ph / 2) * k }, frame, [vw, vh]);
}

export function fullScreen(slot, ctx, { title, mount, frame = [1180, 720], own = false, detail = () => null }) {
  let dialog = null, card = null, at = null, back = null, watch = null, taken = null;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "zm-open";
  button.dataset.zoom = "";
  button.toggleAttribute("data-low", own);
  button.setAttribute("aria-haspopup", "dialog");
  button.addEventListener("click", (e) => { e.stopPropagation(); open(); });
  slot.append(button);

  function label() {
    button.hidden = ctx.form !== "phone";
    const name = ctx.t("ng.zoom.open");
    if (button.title !== name) { button.title = name; button.setAttribute("aria-label", name); button.innerHTML = icon("expand"); }
  }

  function open() {
    if (dialog) return;
    const DO = { close: shut };
    const t = (k) => esc(ctx.t(`ng.zoom.${k}`)), key = (id, picture) => `<button type="button" data-do="${id}" aria-label="${t(id)}">${icon(picture)}</button>`;
    dialog = document.createElement("dialog");
    dialog.className = "zoom";
    dialog.setAttribute("aria-label", title);
    dialog.toggleAttribute("data-own", own);
    dialog.innerHTML = `<div class="zm-view"><div class="zm-frame"></div></div><div class="zm-bar">${own ? "" : key("smaller", "minus") + key("larger", "plus") + key("whole", "whole") + key("turn", "turn")}${key("close", "x")}</div>`;
    (slot.closest(".stage") ?? slot).append(dialog);
    const host = dialog.querySelector(".zm-frame"), view = dialog.querySelector(".zm-view");
    // The page under it must not take a stroke for its own.
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "click", "touchstart", "touchmove", "touchend"]) dialog.addEventListener(type, (e) => e.stopPropagation());
    // It is a touch of the screen all the same: the time until Ambient starts anew.
    dialog.addEventListener("pointerdown", () => slot.dispatchEvent(new Event("ramka-touch", { bubbles: true })));
    dialog.addEventListener("close", shut);
    dialog.addEventListener("click", (e) => { const what = e.target.closest?.("[data-do]")?.dataset.do; if (what) DO[what](); });
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute("open", "");
    card = mount(host);
    if (own) return;
    host.style.width = `${frame[0]}px`; host.style.height = `${frame[1]}px`;
    const size = () => [view.clientWidth, view.clientHeight];
    const put = (next) => { at = next; host.style.transform = `translate(${at.x + (at.turned ? frame[1] * at.k : 0)}px, ${at.y}px)${at.turned ? " rotate(90deg)" : ""} scale(${at.k})`; };
    const middle = () => size().map((v) => v / 2);
    Object.assign(DO, { larger: () => put(scaled(at, 1.5, middle(), frame, size())), smaller: () => put(scaled(at, 1 / 1.5, middle(), frame, size())),
      whole: () => put(fitted(frame, size(), at.turned)), turn: () => put(fitted(frame, size(), !at.turned)) });
    // Focus may scroll what is not to be scrolled.
    const level = () => { view.scrollLeft = view.scrollTop = 0; };
    view.addEventListener("scroll", level);
    const look = () => {
      const part = detail(host), open = !!part && !part.hidden;
      if (open === !!back) return;
      level();
      if (!open) { put(held(back, frame, size())); back = null; return; }
      const r = part.getBoundingClientRect(), v = view.getBoundingClientRect();
      back = at;
      put(filled(at, [r.left - v.left, r.top - v.top, r.width, r.height], frame, size()));
    };
    for (const type of ["click", "keyup"]) view.addEventListener(type, look);
    dialog.addEventListener("cancel", (e) => { if (back) e.preventDefault(); });      // Escape closes the detail first
    put(fitted(frame, size()));
    if (typeof ResizeObserver === "function") { let was = String(size()); watch = new ResizeObserver(() => { const now = String(size()); if (now !== was) { was = now; back = null; put(fitted(frame, size())); look(); } }); watch.observe(view); }
    taken = strokes(view, { get: () => at, put, size, frame });
  }

  function shut() {
    if (!dialog) return;
    const d = dialog;
    dialog = null;
    watch?.disconnect(); watch = null;
    taken?.(); taken = null;
    card?.destroy(); card = back = null;
    if (d.open) d.close?.();
    d.remove();
    if (button.isConnected && !button.hidden) button.focus({ preventScroll: true });
  }

  label();
  return {
    update(c) { ctx = c; label(); card?.update(c.hass); },
    destroy() { shut(); button.remove(); },
  };
}

// One finger moves, two make larger, two quick taps change between whole and large. A tap is left to the drawing.
function strokes(view, { get, put, size, frame }) {
  const down = new Map(), off = new AbortController(), on = (type, f, more) => view.addEventListener(type, f, { signal: off.signal, ...more });
  let moved = false, last = null, start = null;
  const point = (e) => { const r = view.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const middle = (ps) => [0, 1].map((i) => ps.reduce((s, p) => s + p[i], 0) / ps.length);
  const apart = (ps) => (ps.length > 1 ? Math.hypot(ps[0][0] - ps[1][0], ps[0][1] - ps[1][1]) : 0);
  // What scrolls in the drawing itself (a long detail) keeps the finger.
  const scrolls = (e) => e.composedPath().slice(0, e.composedPath().indexOf(view)).some((n) => n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(n.nodeType === 1 ? getComputedStyle(n).overflowY : ""));
  // touch-action does not reach a scroller inside: without this the browser takes the stroke for it, also when it has nothing to scroll.
  on("touchmove", (e) => { if (e.cancelable && !scrolls(e)) e.preventDefault(); }, { passive: false });
  on("pointerdown", (e) => { if (scrolls(e)) return; if (!down.size) { moved = false; start = point(e); } else moved = true; down.set(e.pointerId, point(e)); });
  on("pointermove", (e) => {
    if (!down.has(e.pointerId)) return;
    const before = [...down.values()].slice(0, 2), p = point(e);
    if (!moved && Math.hypot(p[0] - start[0], p[1] - start[1]) < MOVED) return;
    if (!moved) { moved = true; down.set(e.pointerId, p); view.setPointerCapture?.(e.pointerId); return; }
    down.set(e.pointerId, p);
    const now = [...down.values()].slice(0, 2), a = middle(before), b = middle(now), at = get();
    const shifted = { ...at, x: at.x + b[0] - a[0], y: at.y + b[1] - a[1] };
    put(apart(before) > 0 ? scaled(shifted, apart(now) / apart(before), b, frame, size()) : held(shifted, frame, size()));
  });
  const up = (e) => {
    if (!down.delete(e.pointerId) || down.size || e.type === "pointercancel") return;
    if (moved) { last = null; setTimeout(() => { moved = false; }, 100); return; }
    const p = point(e), t = e.timeStamp;
    if (last && t - last.t < TWICE_MS && Math.hypot(p[0] - last.p[0], p[1] - last.p[1]) < 30) {
      const at = get(), whole = fitted(frame, size(), at.turned);
      put(at.k > whole.k * 1.1 ? whole : scaled(at, 2.5, p, frame, size()));
      last = null;
    } else last = { p, t };
  };
  on("pointerup", up);
  on("pointercancel", up);
  // The click that ends a stroke is not one on what lies under it.
  on("click", (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, { capture: true });
  on("wheel", (e) => { e.preventDefault(); put(scaled(get(), Math.exp(-e.deltaY / 300), point(e), frame, size())); }, { passive: false });
  return () => off.abort();
}

export const ZOOM_CSS = `
button.zm-open.zm-open { position: absolute; z-index: 2; left: 12px; top: 12px; width: var(--h-ctl); height: var(--h-ctl); display: grid; place-items: center; padding: 0; border: 0; border-radius: 999px;
  background: var(--chip); color: var(--text); cursor: pointer; -webkit-tap-highlight-color: transparent; }
/* A drawing with a head of its own has its words at the top. */
button.zm-open.zm-open[data-low] { top: auto; bottom: 12px; }
button.zm-open.zm-open[hidden] { display: none; }
.zoom svg.i, .zm-open svg.i { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.zoom { --sat: var(--safe-area-inset-top, env(safe-area-inset-top, 0px)); --sab: var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px));
  position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; box-sizing: border-box; margin: 0; border: 0; padding: var(--sat) env(safe-area-inset-right, 0px) var(--sab) env(safe-area-inset-left, 0px);
  background: var(--bg); color: var(--text); font: var(--t-body) var(--font); overflow: hidden; }
.zoom[open] { display: flex; flex-direction: column; }
.zm-view { position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; }
.zm-frame { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.zoom[data-own] .zm-frame { inset: 0; display: grid; }
.zm-frame > * { width: 100%; height: 100%; }
/* The buttons have a place of their own, so that they cover nothing: under the drawing, or beside it when the phone lies on its side. */
.zm-bar [data-do="close"]:only-child { margin-left: auto; }
.zm-bar { flex: none; display: flex; justify-content: space-between; gap: 4px; padding: 6px 12px; }
@media (orientation: landscape) { .zoom[open] { flex-direction: row; } .zm-bar { flex-direction: column; padding: 12px 6px; } }
.zoom [data-do] { width: 48px; height: 48px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 999px; background: var(--chip); color: var(--text); cursor: pointer; -webkit-tap-highlight-color: transparent; }
`;
