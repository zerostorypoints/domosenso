// The Ambient charts, as the v13 prototype draws them: a smooth line through the points, drawn in
// the SVG's own pixel size so strokes and text keep their real size whatever the card's size.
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

// A Catmull-Rom curve through the values, evenly spaced from x0 to x1, lo at y1 and hi at y0.
export function path(vals, x0, x1, y0, y1, lo, hi) {
  const span = hi - lo || 1;
  const n = vals.length;
  const pts = vals.map((v, i) => [n > 1 ? x0 + ((x1 - x0) * i) / (n - 1) : x1, y1 - ((y1 - y0) * (v - lo)) / span]);
  if (n === 1) pts.unshift([x0, pts[0][1]]);
  return pathOf(pts);
}

// A Catmull-Rom curve through [x, y] points.
export function pathOf(pts) {
  if (!pts.length) return "";
  const f = (v) => v.toFixed(1);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) {
    const [p0, p1, p2, p3] = [pts[i - 2] || pts[i - 1], pts[i - 1], pts[i], pts[i + 1] || pts[i]];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

let gradients = 0;
// The fill under a line: the look's --chart-fill-opacity at the top, nothing at the bottom, so the
// numbers lead and the chart stays calm.
export function fade(svg, color) {
  const id = `ng-fade-${++gradients}`;
  const g = el("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 });
  g.append(el("stop", { offset: 0, "stop-color": color, style: "stop-opacity: var(--chart-fill-opacity)" }), el("stop", { offset: 1, "stop-color": color, "stop-opacity": 0 }));
  const defs = el("defs");
  defs.append(g);
  svg.append(defs);
  return `url(#${id})`;
}

// The value range of a line with some air above and below; a flat line gets a range of its own.
export function range(vals, pad = 0.15, min = 0.5) {
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < min) { const mid = (hi + lo) / 2; lo = mid - min / 2; hi = mid + min / 2; }
  const p = (hi - lo) * pad;
  return [lo - p, hi + p];
}

// A spark with a soft fill and a dot at the latest value; an optional dashed limit with its label.
export function spark(svg, vals, color, { lo, hi, limit, label } = {}) {
  svg.replaceChildren();
  const [W, H] = size(svg);
  if (!W || vals.length === 0) return false;
  [lo, hi] = lo != null && hi != null ? [lo, hi] : range(vals);
  const Y = (v) => H - 2 - ((H - 6) * (v - lo)) / (hi - lo);
  const d = path(vals, 0, W, 4, H - 2, lo, hi);
  if (limit != null && limit > lo && limit < hi) {
    svg.append(el("line", { x1: 0, x2: W, y1: Y(limit), y2: Y(limit), stroke: "var(--faint)", "stroke-dasharray": "3 5" }));
    if (label && H > 70) svg.append(el("text", { x: W, y: Y(limit) - 5, "text-anchor": "end" }, label));
  }
  svg.append(el("path", { d: `${d} L${W} ${H} L0 ${H}Z`, fill: fade(svg, color) }),
    el("path", { d, class: "ln", fill: "none", stroke: color }),
    el("circle", { cx: W - 4, cy: Y(vals[vals.length - 1]), r: 4, fill: color }));
  return true;
}
