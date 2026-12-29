// The pictures of the tariff card (SPEC-116), as strings: a day as a clock, a week as days by hours, a month as bars, and the share of dear hours.
// Cheap and dear are two blues, and red is only what is over the limit: some use in dear hours is no fault.
// Beside a day of the week: by how much the present tariff was better (+) or worse (−) than the one of one price.
// `say`: {t, kwh, money, date, weekday} of the card. A colour never tells it alone: each picture says itself in words.
import { esc } from "./base.js";

// A day and a week fit a tablet's height without scrolling: what stands above them is taken off.
export const PICTURE_CSS = `
[data-part="cheap"] { fill: var(--pale); background: var(--pale); } [data-part="dear"] { fill: var(--s1); background: var(--s1); } [data-part="over"] { fill: var(--alert); background: var(--alert); }
[data-part="battery"] { fill: var(--s3); background: var(--s3); } [data-part="sun"] { fill: var(--s2); background: var(--s2); }
.clock { display: block; width: 100%; max-height: clamp(320px, 100vh - 405px, 520px); margin: auto; } svg.clock text { font: inherit; font-size: 18px; fill: var(--muted); text-anchor: middle; } svg.clock text[data-small] { fill: var(--faint); }
svg.clock .sum { font-size: 50px; font-weight: 300; letter-spacing: -1.5px; fill: var(--text); } .clock [data-limit] { fill: none; stroke: var(--text); stroke-width: 1.6; stroke-dasharray: 3 5; } .clock [data-ahead] { opacity: 0.45; }
.clock [data-unknown] path { fill: var(--faint); }
.week { display: grid; gap: 4px; } .wd, .wh { display: grid; grid-template-columns: 2.6em repeat(24, minmax(0, 1fr)) 3.6em; gap: 2px; align-items: stretch; width: 100%; }
.wh { font-size: var(--f-cap); color: var(--muted); } .wh span { white-space: nowrap; } .wh span:last-child { justify-self: end; } .wd b { text-align: right; }
.wd { min-height: clamp(44px, (100vh - 470px) / 7, 58px); padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted); font: inherit; font-size: var(--f-sub); text-align: left; cursor: pointer; } .wd > span:first-child, .wd b { align-self: center; } .wd b { font-weight: 500; color: var(--text); } .wd b[data-worse] { color: var(--alert); }
.h { display: flex; flex-direction: column-reverse; overflow: hidden; border-radius: 4px; background: var(--chip); } .h i { display: block; flex: 0 0 auto; } .h[data-unknown] i { background: var(--faint); }
.days { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 64px); flex: 1 1 260px; min-height: 260px; margin-top: 12px; border-radius: 4px; cursor: pointer; }
.day { position: relative; display: flex; flex-direction: column; justify-content: flex-end; min-width: 0; padding-inline: 2px; border-radius: 4px; }
.day i { display: block; flex: none; } .day i:first-child { border-radius: 3px 3px 0 0; } .day u { position: absolute; inset-inline: 0; height: 2px; background: var(--text); } .day[data-ahead] :is(i, u) { opacity: 0.45; } .day[data-on] { background: var(--chip); }
.axis { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 64px); margin-top: 4px; font-size: var(--f-cap); color: var(--muted); text-align: center; } .axis span { min-width: 0; margin-inline: -8px; }
.share { position: relative; height: 16px; margin-top: calc(var(--f-cap) * 1.4 + 16px); border-radius: 5px; background: var(--chip); } .share[data-plain] { margin-top: 14px; } .share i { position: absolute; inset-block: 0; left: 0; border-radius: 5px; background: var(--s1); } .share i[data-over] { border-radius: 0 5px 5px 0; background: var(--alert); }
.share u { position: absolute; inset-block: -7px; width: 2px; background: var(--text); } .share span { position: absolute; bottom: 26px; transform: translateX(-50%); font-size: var(--f-cap); color: var(--muted); white-space: nowrap; }
@container (max-width: 700px) { svg.clock text { font-size: 23px; } svg.clock .sum { font-size: 58px; } .wd { min-height: 46px; } .wd, .wh { grid-template-columns: 2.2em repeat(24, minmax(0, 1fr)) 3em; gap: 1px; } .h { border-radius: 2px; } .day { padding-inline: 1px; } .days { flex-basis: 200px; min-height: 200px; } }
`;

// What an hour is made of, from the grid outwards: [[part, kWh]].
const partsOf = (h) => [[h.dear ? "dear" : "cheap", h.bought - h.over], ["over", h.over], ["battery", h.battery], ["sun", h.solar]].filter(([, v]) => v > 0.0005);
const used = (h) => h.bought + h.battery + h.solar;
const boughtOf = (d) => (d.dear ?? 0) + d.rest;
const inWords = (d, say) => `${say.date(d.date)}: ${say.kwh(boughtOf(d))} kWh${d.dear == null ? "" : `, ${say.t("dear")} ${say.kwh(d.dear)}`}${d.over > 0 ? `, ${say.t("over")} ${say.kwh(d.over)}` : ""}`;

const MID = 300, INNER = 128, OUTER = 248, TURN = Math.PI / 12, GAP = 0.02;
const point = (r, a) => `${(MID + r * Math.sin(a)).toFixed(1)} ${(MID - r * Math.cos(a)).toFixed(1)}`;
const wide = (a, b) => (b - a > Math.PI ? 1 : 0);
const ring = (r0, r1, a, b) => `M${point(r1, a)}A${r1.toFixed(1)} ${r1.toFixed(1)} 0 ${wide(a, b)} 1 ${point(r1, b)}L${point(r0, b)}A${r0.toFixed(1)} ${r0.toFixed(1)} 0 ${wide(a, b)} 0 ${point(r0, a)}Z`;
// The hours in a row that `test` holds for: [[first, after the last]].
function runs(hours, test) {
  const out = [];
  for (const { hour } of hours.filter(test)) if (out.at(-1)?.[1] === hour) out.at(-1)[1] = hour + 1; else if (out.at(-1)?.[1] !== hour + 1) out.push([hour, hour + 1]);
  return out;
}

export function clockSvg(day, say) {
  const { hours } = day, each = day.limit == null ? 0 : day.limit / hours.filter((h) => h.dear).length, most = Math.max(0.1, each, ...hours.map(used)), scale = (OUTER - INNER) / most;
  const spokes = hours.map((h) => {
    // The hour the clock is put back in is there twice.
    const same = hours.filter((x) => x.hour === h.hour), n = same.indexOf(h), a = (h.hour + n / same.length) * TURN + GAP, b = (h.hour + (n + 1) / same.length) * TURN - GAP;
    let r = INNER;
    return `<g data-hour="${h.hour}" ${h.ahead ? "data-ahead" : ""} ${h.known ? "" : "data-unknown"}>${partsOf(h).map(([part, v]) => { const from = r; r += v * scale; return `<path data-part="${part}" d="${ring(from, r, a, b)}"/>`; }).join("")}</g>`;
  }).join("");
  const zone = (dear) => runs(hours, (h) => h.dear === dear).map(([a, b]) => `<path data-part="${dear ? "dear" : "cheap"}" d="${ring(116, 121, a * TURN + GAP / 2, Math.min(b * TURN - GAP / 2, a * TURN + 2 * Math.PI - 0.001))}"/>`).join("");
  const at = INNER + each * scale, line = day.limit == null ? "" : runs(hours, (h) => h.dear).map(([a, b]) => `<path data-limit d="M${point(at, a * TURN)}A${at.toFixed(1)} ${at.toFixed(1)} 0 ${wide(a * TURN, b * TURN)} 1 ${point(at, Math.min(b * TURN, a * TURN + 2 * Math.PI - 0.001))}"/>`).join("");
  const numbers = [0, 3, 6, 9, 12, 15, 18, 21].map((h) => `<text x="${(MID + 266 * Math.sin(h * TURN)).toFixed(0)}" y="${(MID + 6 - 266 * Math.cos(h * TURN)).toFixed(0)}" ${h % 6 ? "data-small" : ""}>${h}</text>`).join("");
  return `<svg class="clock" viewBox="14 10 572 576" role="img" aria-label="${esc(inWords(day, say))}">${zone(true)}${zone(false)}${spokes}${line}${numbers}
    <text x="300" y="258">${esc(say.t("from_grid"))}</text><text class="sum" x="300" y="322">${esc(say.kwh(boughtOf(day)))}</text><text x="300" y="358">kWh</text></svg>`;
}

const DARK = 0.5, AHEAD = 0.6, BRIGHT = 1.5;          // from this many kWh an hour is as bright as it gets
export function weekHtml(days, say) {
  const sign = (v) => `${Math.abs(v) < 0.05 ? "" : v > 0 ? "+" : "−"}${say.money(Math.abs(v))}`;
  // A day has 24 columns: of a double hour both are in one, a missing one stays empty.
  const cell = (d, at) => {
    const same = d.hours.filter((h) => h.hour === at);
    if (!same.length) return `<span class="h" data-hour="${at}" style="opacity:1"></span>`;
    const h = same.length === 1 ? same[0] : { ...same[0], ...Object.fromEntries(["bought", "over", "solar", "battery"].map((k) => [k, same.reduce((s, x) => s + x[k], 0)])), known: same.every((x) => x.known) };
    const all = used(h), full = h.over > 0.05 ? 1 : Math.min(1, all / BRIGHT), light = h.ahead ? AHEAD - (1 - full) * 0.1 : DARK + (1 - DARK) * full;
    return `<span class="h" data-hour="${at}" ${h.known ? "" : "data-unknown"} ${h.ahead ? "data-ahead" : ""} style="opacity:${light.toFixed(2)}">${partsOf(h).map(([part, v]) => `<i data-part="${part}" style="height:${((100 * v) / all).toFixed(1)}%"></i>`).join("")}</span>`;
  };
  const head = `<div class="wh" aria-hidden="true"><span></span>${Array.from({ length: 24 }, (_, h) => `<span>${h % 6 ? "" : h}</span>`).join("")}<span>${esc(say.t("to_one"))}</span></div>`;
  return `<div class="week">${head}${days.map((d) => `<button type="button" class="wd" data-day="${d.date}" data-key="day ${d.date}" aria-label="${esc(inWords(d, say))}"><span>${esc(say.weekday(d.date))}</span>${Array.from({ length: 24 }, (_, h) => cell(d, h)).join("")}<b ${d.gap >= 0.05 ? "data-worse" : ""}>${d.gap == null ? "—" : esc(sign(-d.gap))}</b></button>`).join("")}</div>`;
}

// One control for the whole month: 31 buttons would each be too narrow for a finger. `on`: the day it stands on.
export function barsHtml(days, say, on) {
  const most = Math.max(0, ...days.map((d) => Math.max(boughtOf(d), d.limit == null ? 0 : d.rest + d.limit)));
  if (!(days.some((d) => boughtOf(d) > 0))) return "";
  const size = (v) => ((v / most) * 100).toFixed(1), at = days.find((d) => d.date === on), last = at ?? days.findLast((d) => !d.ahead) ?? days[0], count = days.length;
  const label = (i) => i === 0 || i === count - 1 || (Number(days[i].date.slice(8)) % 10 === 0 && count - 1 - i > 2);
  const bar = (d) => `<div class="day" data-day="${d.date}" ${d === at ? "data-on" : ""} ${d.ahead ? "data-ahead" : ""}>${d.over > 0 ? `<i data-part="over" data-over style="height:${size(d.over)}%"></i>` : ""}${d.dear - d.over > 0 ? `<i data-part="dear" style="height:${size(d.dear - d.over)}%"></i>` : ""}<i data-part="cheap" style="height:${size(d.rest)}%"></i>${d.limit == null ? "" : `<u data-limit style="bottom:${size(d.rest + d.limit)}%"></u>`}</div>`;
  return `<div class="days" role="slider" tabindex="0" data-key="days" aria-label="${esc(say.t("bought"))}" aria-valuemin="1" aria-valuemax="${count}" aria-valuenow="${days.indexOf(last) + 1}" aria-valuetext="${esc(inWords(last, say))}">${days.map(bar).join("")}</div>
    <div class="axis" aria-hidden="true">${days.map((d, i) => `<span>${label(i) ? Number(d.date.slice(8)) : ""}</span>`).join("")}</div>`;
}

export function shareHtml(share, threshold, say) {
  const pct = (v) => (v * 100).toFixed(1), over = threshold != null && share > threshold;
  return `<div class="share" ${threshold == null ? "data-plain" : ""}><i style="width:${pct(over ? threshold : share)}%"></i>${over ? `<i data-over style="left:${pct(threshold)}%;width:${pct(share - threshold)}%"></i>` : ""}${threshold == null ? "" : `<u style="left:${pct(threshold)}%"></u><span style="left:${pct(threshold)}%">${esc(say.t("threshold", { share: Math.round(threshold * 100) }))}</span>`}</div>`;
}
