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
// numbers lead and the chart stays calm; `opacity` another top (an Ambient screen tile's soft area).
export function fade(svg, color, opacity = "var(--chart-fill-opacity)") {
  const id = `ng-fade-${++gradients}`;
  const g = el("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 });
  g.append(el("stop", { offset: 0, "stop-color": color, style: `stop-opacity: ${opacity}` }), el("stop", { offset: 1, "stop-color": color, "stop-opacity": 0 }));
  const defs = el("defs");
  defs.append(g);
  svg.append(defs);
  return `url(#${id})`;
}

// The colour stops of a line coloured by value, top (the scale's `hi`) to bottom (`lo`), as offsets
// 0..1 down the y axis: above the high limit coral, above the raised limit amber, else `base`. The
// stops are hard (each boundary appears twice), so the colour follows the value, not the time. A band
// outside the scale has no stops (the gradient's pad would paint a line's stroke above `hi` in it);
// without a usable limit, or with one band in the scale, there is one colour. `low`: lower is worse
// (the air-quality score), so amber below the raised limit and coral below the high one.
export function levelStops({ lo, hi, raised, high, base, low = false }) {
  const ok = (v) => Number.isFinite(v);
  const at = (v) => Math.min(1, Math.max(0, (hi - v) / (hi - lo || 1)));
  if (!ok(raised) && !ok(high)) return [{ offset: 0, color: base }, { offset: 1, color: base }];
  const r = ok(raised) ? raised : high;
  let bands;
  if (low) {
    const [or, oh] = [at(r), at(ok(high) ? Math.min(high, r) : r)];
    bands = [[0, or, base], [or, oh, "var(--raised)"], [oh, 1, "var(--alert)"]];
  } else {
    const [oh, or] = [at(ok(high) ? Math.max(high, r) : r), at(r)];
    bands = [[0, oh, "var(--alert)"], [oh, or, "var(--raised)"], [or, 1, base]];
  }
  const kept = bands.filter(([a, b]) => b > a);
  if (kept.length <= 1) { const c = kept[0]?.[2] ?? base; return [{ offset: 0, color: c }, { offset: 1, color: c }]; }
  return kept.flatMap(([a, b, color]) => [{ offset: a, color }, { offset: b, color }]);
}

// The paint of such a line: a gradient along the y axis in the SVG's own pixels (`Y` maps a value to
// its y), or the base colour without limits. The same paint serves the line and, through a fade mask,
// its soft fill (`fadedFill`).
export function levelPaint(svg, Y, { lo, hi, raised, high, base, low }) {
  const stops = levelStops({ lo, hi, raised, high, base, low });
  if (stops.length === 2) return stops[0].color;
  const id = `ng-lvl-${++gradients}`;
  const g = el("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: 0, x2: 0, y1: Y(hi), y2: Y(lo) });
  for (const st of stops) g.append(el("stop", { offset: st.offset, "stop-color": st.color }));
  const defs = el("defs");
  defs.append(g);
  svg.append(defs);
  return `url(#${id})`;
}

// A path's soft fill in `paint`: the fade of fade() as a mask over the paint, so a gradient paint
// fades out downwards like a single colour does.
export function fadedFill(svg, paint, [W, H], opacity) {
  if (!paint.startsWith("url(")) return { fill: fade(svg, paint, opacity) };
  const id = `ng-lvm-${++gradients}`;
  const m = el("mask", { id, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: W, height: H });
  const fadeUrl = fade(m, "var(--on-photo)", opacity);
  m.append(el("rect", { x: 0, y: 0, width: W, height: H, fill: fadeUrl }));
  const defs = el("defs");
  defs.append(m);
  svg.append(defs);
  return { fill: paint, mask: `url(#${id})` };
}

// Where an air line passes its limits, the area between the limit and the line's extremes (`vals`,
// each hour's max, or min when lower is worse, at the x of `xs`): amber beyond the raised limit,
// coral beyond the high one on top of it, at --exceed-fill-opacity; nothing for a limit never
// passed. Returns the paths for the caller to place (over the soft area, under the line); the clips
// go into the SVG's defs. `Y` maps a value to its y in the SVG's W × H pixels.
export function exceedFill(svg, xs, vals, Y, { raised, high, low = false }, [W, H]) {
  const ok = xs.length > 1 && vals.length === xs.length;
  if (!ok) return [];
  const pts = xs.map((x, i) => [x, Y(vals[i])]);
  const d = pathOf(pts);
  const edge = low ? 0 : H;
  const area = `${d} L${pts.at(-1)[0].toFixed(1)} ${edge} L${pts[0][0].toFixed(1)} ${edge}Z`;
  const out = [];
  for (const [lim, color, cls] of [[raised, "var(--raised)", "raised"], [high, "var(--alert)", "high"]]) {
    if (!Number.isFinite(lim) || !vals.some((v) => (low ? v < lim : v > lim))) continue;
    const y = Y(lim);
    const id = `ng-ex-${++gradients}`;
    const clip = el("clipPath", { id, clipPathUnits: "userSpaceOnUse" });
    clip.append(el("rect", low ? { x: 0, y: y.toFixed(1), width: W, height: Math.max(0, H - y).toFixed(1) } : { x: 0, y: 0, width: W, height: Math.max(0, y).toFixed(1) }));
    const defs = el("defs");
    defs.append(clip);
    svg.append(defs);
    out.push(el("path", { class: `ex ${cls}`, d: area, fill: color, style: "fill-opacity: var(--exceed-fill-opacity)", "clip-path": `url(#${id})` }));
  }
  return out;
}

// The value range of a line with some air above and below; a flat line gets a range of its own.
export function range(vals, pad = 0.15, min = 0.5) {
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < min) { const mid = (hi + lo) / 2; lo = mid - min / 2; hi = mid + min / 2; }
  const p = (hi - lo) * pad;
  return [lo - p, hi + p];
}

// A spark with a soft fill and a dot at the latest value; an optional dashed limit with its label.
// `levels` {raised, high, base}: the line changes colour by value at those limits, its soft fill
// stays the base colour, and where the line's extremes (`peaks`, each point's max; the values
// themselves without them) pass a limit the area beyond it is filled (exceedFill).
export function spark(svg, vals, color, { lo, hi, limit, label, levels, peaks } = {}) {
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
  const paint = levels ? levelPaint(svg, Y, { lo, hi, ...levels }) : color;
  const n = vals.length;
  const xs = vals.map((_, i) => (n > 1 ? (W * i) / (n - 1) : W));
  // The extremes held inside the scale, so a fill never leaves the spark.
  const ext = (peaks?.length === n ? peaks : vals).map((v) => Math.min(hi, Math.max(lo, v)));
  const fills = levels ? exceedFill(svg, xs, ext, Y, levels, [W, H]) : [];
  svg.append(el("path", { d: `${d} L${W} ${H} L0 ${H}Z`, ...fadedFill(svg, levels ? levels.base ?? color : paint, [W, H]) }),
    ...fills,
    el("path", { d, class: "ln", fill: "none", stroke: paint }),
    el("circle", { cx: W - 4, cy: Y(vals[vals.length - 1]), r: 4, fill: color }));
  return true;
}
