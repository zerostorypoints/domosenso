// A row of choices on a phone: one row that scrolls sideways, the chosen one in sight, and an edge that fades while there is more
// behind it. The same buttons as everywhere, only never in two rows (the design system's "Phone sizes").
//
//   strip(el, key, owner)   el: the row, its chosen button has aria-pressed="true". key: what is chosen. A row drawn anew keeps
//                           its place while the key stays; a new key brings its button into sight. owner: what stays when the
//                           row is written anew (the header), by default the row itself.
const PLACES = new WeakMap();     // owner -> {key, left, put}: where it stands, and where it was put when nobody had moved it

function edges(el) {
  const rest = el.scrollWidth - el.clientWidth - el.scrollLeft;
  el.toggleAttribute("data-before", el.scrollLeft > 1);
  el.toggleAttribute("data-after", rest > 1);
}

// The chosen one in the middle, so that the neighbours on both sides show.
function reveal(el) {
  const on = el.querySelector('[aria-pressed="true"]');
  if (!on) return;
  const row = el.getBoundingClientRect(), b = on.getBoundingClientRect();
  el.scrollLeft += b.left - row.left - (row.width - b.width) / 2;
}

export function strip(el, key, owner = el) {
  if (!el) return;
  // The names get their final width with the font: look for the chosen one again then.
  if (document.fonts?.status === "loading") document.fonts.ready.then(() => { if (el.isConnected && el.hasAttribute("data-strip")) { PLACES.delete(owner); strip(el, key, owner); } });
  if (!el.hasAttribute("data-strip")) {
    el.setAttribute("data-strip", "");
    el.addEventListener("scroll", () => { edges(el); const p = PLACES.get(owner); if (p) p.left = el.scrollLeft; }, { passive: true });
    if (typeof ResizeObserver === "function") new ResizeObserver(() => {
      if (!el.hasAttribute("data-strip")) return;
      // What stands beside the row came or went: a row nobody has moved looks for its choice again.
      const p = PLACES.get(owner);
      if (p && p.left === p.put) { reveal(el); p.left = p.put = el.scrollLeft; }
      edges(el);
    }).observe(el);
  }
  const at = `${key} ${window.innerWidth}`;      // a phone that was turned looks for it anew
  const place = PLACES.get(owner);
  if (place) el.scrollLeft = place.left;
  const anew = place?.key !== at;
  if (anew) reveal(el);
  PLACES.set(owner, { key: at, left: el.scrollLeft, put: anew || place.left === place.put ? el.scrollLeft : null });
  edges(el);
}

export function unstrip(el) {
  if (!el?.hasAttribute("data-strip")) return;
  for (const a of ["data-strip", "data-before", "data-after"]) el.removeAttribute(a);
  el.scrollLeft = 0;
}

export const STRIP_CSS = `
[data-strip] { --fade-l: 0px; --fade-r: 0px; overflow: auto hidden; scrollbar-width: none; overscroll-behavior-x: contain; touch-action: pan-x pan-y;
  mask-image: linear-gradient(to right, transparent, currentColor var(--fade-l), currentColor calc(100% - var(--fade-r)), transparent); }
[data-strip]::-webkit-scrollbar { display: none; }
[data-strip][data-before] { --fade-l: 32px; }
[data-strip][data-after] { --fade-r: 32px; }
`;
