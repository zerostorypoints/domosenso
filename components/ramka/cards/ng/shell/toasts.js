// Running things (a timer, an automation that just acted) as toasts, always bottom right, stacked.
// One toast per key: showing a key again replaces it; `hide: true` removes it; `ms` hides it after.
import { esc } from "../widgets/base.js";
import { icon } from "./icons.js";

export function createToasts(el) {
  const timers = new Map();
  const find = (key) => [...el.children].find((t) => t.dataset.key === key);
  function hide(key) {
    clearTimeout(timers.get(key));
    timers.delete(key);
    find(key)?.remove();
  }
  function show({ key = "toast", icon: name, text = "", sub = "", ms = 0, hide: off = false } = {}) {
    if (off) return hide(key);
    let t = find(key);
    if (!t) {
      t = document.createElement("div");
      t.className = "toast";
      t.setAttribute("role", "status");
      t.dataset.key = key;
      el.append(t);
    }
    t.innerHTML = `${name ? `<div class="chip">${icon(name)}</div>` : ""}<b>${esc(text)}</b>${sub ? `<span>${esc(sub)}</span>` : ""}`;
    clearTimeout(timers.get(key));
    if (ms > 0) timers.set(key, setTimeout(() => hide(key), ms));
  }
  return { show, hide, clear() { for (const k of [...timers.keys()]) hide(k); el.replaceChildren(); } };
}

// Toasts sit above an open sheet (z-index 20), so one said while the notice centre is open is seen.
export const TOAST_CSS = `
.toasts { position: absolute; z-index: 25; right: 16px; bottom: 16px; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; pointer-events: none; }
.toast { display: flex; align-items: center; gap: 12px; padding: 10px 18px 10px 10px; border-radius: 999px; background: var(--surface);
  box-shadow: var(--shadow-card); font-size: var(--t-body); white-space: nowrap; pointer-events: auto; }
.stage[data-form="phone"] .toasts { left: 12px; right: 12px; bottom: 12px; }
.stage[data-form="phone"] .toast { max-width: 100%; min-width: 0; white-space: normal; border-radius: 28px; }
.stage[data-form="phone"] .toast .chip { flex: none; }
.toast .chip { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--chip); color: var(--tungsten); }
.toast b { font-weight: 500; }
.toast span { font-size: var(--t-ctl); color: var(--muted); }
`;
