// SVG helpers, from Ramka's cards/ng/widgets/chart.js.
const NS = "http://www.w3.org/2000/svg";

export function el(tag, attrs = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}

// The SVG's pixel size, set as its viewBox; [0, 0] before layout (nothing is drawn then).
export function size(svg) {
  const W = Math.round(svg.clientWidth || 0);
  const H = Math.round(svg.clientHeight || 0);
  if (W && H) svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  return W && H ? [W, H] : [0, 0];
}
