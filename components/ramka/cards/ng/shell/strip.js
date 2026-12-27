// A row of choices on a phone: one row that scrolls sideways, the chosen one in sight, and an edge that fades while there is more
// behind it. The same buttons as everywhere, only never in two rows (the design system's "Phone sizes").
//
//   strip(el, key)   el: the row, its chosen button has aria-pressed="true". key: what is chosen. A row drawn anew keeps its
//                    place while the key stays; a new key brings its button into sight.
const PLACES = new WeakMap();     // the row's parent -> {key, left}: a header is written anew, the row in it is another element

function edges(el) {
  const rest = el.scrollWidth - el.clientWidth - el.scrollLeft;
  el.toggleAttribute("data-before", el.scrollLeft > 1);
  el.toggleAttribute("data-after", rest > 1);
}

export function strip(el, key) {
  const parent = el?.parentElement;
  if (!parent) return;
  // The names get their final width with the font: look for the chosen one again then.
  if (document.fonts?.status === "loading") document.fonts.ready.then(() => { if (el.isConnected && el.hasAttribute("data-strip")) { PLACES.delete(parent); strip(el, key); } });
  if (!el.hasAttribute("data-strip")) {
    el.setAttribute("data-strip", "");
    el.addEventListener("scroll", () => { edges(el); const p = PLACES.get(parent); if (p) p.left = el.scrollLeft; }, { passive: true });
  }
  const at = `${key} ${el.clientWidth}`;      // a phone that was turned looks for it anew
  const place = PLACES.get(parent), on = el.querySelector('[aria-pressed="true"]');
  if (place) el.scrollLeft = place.left;
  if (on && place?.key !== at) {
    const row = el.getBoundingClientRect(), b = on.getBoundingClientRect();
    // In the middle, so that the neighbours on both sides show.
    el.scrollLeft += b.left - row.left - (row.width - b.width) / 2;
  }
  PLACES.set(parent, { key: at, left: el.scrollLeft });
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
