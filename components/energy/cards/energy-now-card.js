// The home's electricity at a glance, a question to each part: `flow` where it comes from, now and today,
// in the colours of the sources; `today` what it costs, now and today, green or coral, over the last day's
// use; `loads` one sentence about the appliances: wait,
// what runs, what is done (for an hour), or that all is well; the others stand small below it.
//
//   type: custom:energy-now-card
//   parts: [flow, today, loads]   # default all; a part the home has nothing for is left out
//
// In the picture a line's width is its power and its dots run the way the electricity goes; the ring
// round the home is the share of each source. The colours are the sources' own, as in every card here.
import { attach, esc, header, numberOf } from "./lib/base.js";
import { define } from "./lib/context.js";
import { plural } from "./lib/i18n.js";
import { batteryNow, buckets, COLOR, flowHistory, flowOf, SOURCES, sourcesOf, todayBySource } from "./lib/data.js";
import { daysOf, today } from "./lib/days.js";
import { shares } from "./lib/shares.js";
import { dearHours, pastPrices } from "./lib/past.js";
import { flowsOf, IDLE } from "./lib/flows.js";
import { machineName, machinesOf } from "./lib/device-list.js";
import { doingWords, doneSince, runningIds, runningOf } from "./lib/running.js";
import { AHEAD, amount, LEVEL_TONE, levelNow, moneyUnit, PRICE, TONE, when } from "./lib/level.js";

const ADVICE = "sensor.energy_advice", APPLIANCES = "sensor.energy_appliances";
const BUSY = ["paused", "delayed", "error"];
const PARTS = ["flow", "today", "loads"];
const NAMED = ["dishwasher", "washer", "dryer", "oven", "coffee", "climate"];
// The phases an appliance may name, with a word of their own; any other just runs.
const PHASES = ["prewash", "wash", "rinse", "spin", "drain", "steam", "dry", "cool", "cooling", "heat", "heating", "fan"];
// Why it is better to wait, where the advice knows.
const WHY = ["sun", "dear_zone"];
// So many appliances at rest are named; more of them are pictures alone.
const NAMES = 3;
const COST = "sensor.energy_cost_today", USED = "sensor.energy_used_today", RATE = "sensor.energy_cost_rate";
const HOUR = 3600e3, QUARTER = HOUR / 4;

const PATHS = {
  solar_home: "M200 88V126", grid_home: "M98 165H157", battery_home: "M200 238V204",
  solar_battery: "M225 66C400 90 400 240 228 264", solar_grid: "M175 66C110 76 70 100 64 129",
  grid_battery: "M64 201C70 240 110 262 172 266", battery_grid: "M172 266C110 262 70 240 64 201",
};
const SOURCE = (flow) => flow.split("_")[0];
const ICON = {
  solar: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  grid: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
};
// The appliances, drawn to be told apart across a room, in a neutral line. Inside, in colour, only what
// happens: an arc that turns while one runs, a tick when it is done.
const BODY = '<rect x="7" y="4" width="34" height="40" rx="6"/><path d="M7 13.5h34M28 8.8h7"/>';
const DOOR = '<circle class="door" cx="24" cy="28.8" r="10.5"/>';
const INSIDE = {
  washer: '<path d="M17 30c2.3-2.4 4.7 1.6 7 0s4.7-2.4 7 0"/>',
  dryer: '<path d="M21 33c-1.8-3 1.8-5.5 0-8.5M27 33c-1.8-3 1.8-5.5 0-8.5"/>',
  dishwasher: '<path d="M13 38h22M19 38a5 8 0 0 1 0-16M30 38a5 8 0 0 1 0-16"/>',
};
const WHOLE = {
  oven: '<rect x="6" y="5" width="36" height="38" rx="6"/><path d="M6 15h36M13 10h.1M19 10h.1M29 10h6"/><rect x="12" y="21" width="24" height="15" rx="3"/><path d="M17 31h14"/>',
  coffee: '<path d="M9 19h25v11a10 10 0 0 1-10 10h-5a10 10 0 0 1-10-10ZM34 22h2a5 5 0 0 1 0 10h-2M17 13c-1.5-2.5 1.5-4 0-6.5M26 13c-1.5-2.5 1.5-4 0-6.5"/>',
  climate: '<rect x="4" y="9" width="40" height="16" rx="5"/><path d="M11 19h26M14 31c0 4-1 6-4 8M24 31v9M34 31c0 4 1 6 4 8"/>',
};
const SMILE = '<svg class="app smile" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="18"/><path d="M15.5 27.5c2 4 5 6 8.5 6s6.5-2 8.5-6M18 18.5v1.5M30 18.5v1.5"/></svg>';
const CLOCK = '<svg class="app" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="18"/><path d="M24 13v11l7.5 4.5"/></svg>';
// The state of an appliance, a small mark on its picture: told by its shape, the colour only helps.
const MARK = {
  go: '<path d="M35 39.5l3 3 5.5-6"/>',
  any: '<path d="M35 37.5h8M35 41.5h8"/>',
  wait: '<path d="M39 34.5v5l3.2 2"/>',
  runs: '<path d="M37 35.5v8l6-4Z" fill="currentColor"/>',
  done: '<path d="M35 39.5l3 3 5.5-6"/>',
  unknown: '<path d="M36.8 37.6a2.3 2.3 0 1 1 3.3 2.1c-.8.4-1.1.8-1.1 1.4M39 43.6v.1"/>',
};
const OTHER = '<path d="M17 5v10M31 5v10M11 15h26v7a13 13 0 0 1-26 0ZM24 35v9"/>';
function pictureOf(id, running, done, state) {
  const mark = state ? `<g class="mark" data-mark="${state}"><circle cx="39" cy="39.5" r="8.5"/>${MARK[state]}</g>` : "";
  if (!INSIDE[id]) return `<svg class="app" viewBox="0 0 48 48" aria-hidden="true">${WHOLE[id] ?? OTHER}${mark}</svg>`;
  const drum = id !== "dishwasher" || running;
  return `<svg class="app" viewBox="0 0 48 48" aria-hidden="true">${BODY}${drum ? DOOR : ""}${done ? '<path class="check" d="M18.5 29l4 4 7.5-8"/>' : INSIDE[id]}${running ? '<circle class="turn" cx="24" cy="28.8" r="10.5"/>' : ""}${mark}</svg>`;
}

// The parts are cards of Ramka's anatomy: title and grey note, the value light and large, then the chart or
// the list. --energy-glow (0 to 1) is the soft corner light of Ambient's tiles, set by the page;
// the picture's own light is a signal (glowOf) and is always on.
const CSS = `
:host { padding: 0; background: none; box-shadow: none; border-radius: 0; overflow: visible; container-type: size; min-height: 320px; }
:host([data-fill]) { min-height: 0; }
.now { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); gap: var(--gap); height: 100%; min-height: 0; }
.now[data-alone] { grid-template-columns: minmax(0, 1fr); }
.side { display: flex; flex-direction: column; gap: var(--gap); min-width: 0; min-height: 0; }
.p { position: relative; overflow: hidden; display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: 18px 20px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); }
.p::before { content: ""; position: absolute; inset: 0; pointer-events: none; opacity: var(--energy-glow, 0);
  background: radial-gradient(var(--glow-reach, 85% 75%) at 0% 0%, color-mix(in oklab, var(--glow, var(--text)) var(--glow-k, 12%), transparent), transparent 70%); }
.p[data-glow]::before { opacity: 1; }
.p > * { position: relative; }
/* The price needs a look, the appliances are read: what is free goes to them, twice as much as to the chart. */
.p[data-part="today"] { flex: 1 0 auto; }
.p[data-part="loads"] { flex: 2 1 auto; }
.p[data-part="loads"]:only-child { flex: 1; }
.ct { flex-wrap: wrap; row-gap: 2px; flex: none; }
svg.pic { flex: 1; min-height: 0; width: 100%; margin-top: 6px; overflow: visible; }
svg.pic text { fill: var(--text); font-family: var(--font); font-size: 25px; font-weight: 300; letter-spacing: -.03em; font-variant-numeric: tabular-nums; }
svg.pic text .u { fill: var(--muted); font-size: 13px; letter-spacing: 0; }
svg.pic text.m { fill: var(--muted); font-size: 12.5px; font-weight: 400; letter-spacing: 0; }
svg.pic text.b { font-size: 42px; font-weight: 250; letter-spacing: -.05em; }
svg.pic text.b .u { font-size: 18px; }
svg.pic .node { fill: var(--card-tone); stroke-width: 2; }
svg.pic .ic { fill: none; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
svg.pic .track { fill: none; opacity: .3; stroke-linecap: round; }
/* Few steps a second: a wall tablet draws this all day. */
svg.pic .run { fill: none; stroke-linecap: round; stroke-dasharray: 1 15; animation: run 2.4s steps(16) infinite; }
@keyframes run { to { stroke-dashoffset: -32; } }
@media (prefers-reduced-motion: reduce) { svg.pic .run { animation: none; } }
/* What the home used today and from where, in the light's corner, where the picture leaves room. */
.say { position: absolute; left: 20px; top: 52px; max-width: 32%; }
.lv { font-size: clamp(var(--v-s), 3.6cqw, var(--v-l)); font-weight: 300; letter-spacing: -0.04em; line-height: 1.02; }
.say .lv small { font-size: .5em; color: var(--muted); letter-spacing: 0; margin-left: .2em; }
.say .from { display: flex; gap: 3px; margin-top: 12px; width: clamp(130px, 17cqw, 220px); }
.say .from span { min-width: 2.3em; font-size: var(--t-cap); color: var(--muted); font-variant-numeric: tabular-nums; }
.say .from i { display: block; height: 6px; margin-bottom: 5px; border-radius: 3px; }
.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex: none; }
.state { font-size: clamp(var(--v-xs), 2.7cqw, var(--v-s)); font-weight: 300; letter-spacing: -0.03em; line-height: .8; white-space: nowrap; text-align: right; }
.state small { display: block; margin-top: 10px; font-size: var(--t-body); font-weight: 400; letter-spacing: 0; line-height: 1.2; color: var(--muted); font-variant-numeric: tabular-nums; }
.duo { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 16px; margin-top: 4px; flex: none; }
.duo b { display: block; font-size: clamp(var(--v-s), 4.2cqw, var(--v-l)); font-weight: 300; letter-spacing: -0.045em; line-height: 1.15; font-variant-numeric: tabular-nums; white-space: nowrap; }
.duo b small { font-size: .4em; color: var(--muted); letter-spacing: 0; margin-left: .25em; }
/* The last day's use by source, as in the tiles of Status. */
.cap { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 14px; flex: none; margin-top: 10px; font-size: var(--t-body); color: var(--muted); }
.key { display: flex; flex-wrap: wrap; gap: 2px 12px; }
.key span { display: flex; align-items: center; gap: 5px; }
.key i { width: 9px; height: 9px; border-radius: 2px; }
.plot { position: relative; display: flex; flex-direction: column; flex: 1 0 74px; min-height: 0; margin: 12px 0 0 38px; font-size: var(--t-cap); color: var(--muted); font-variant-numeric: tabular-nums; }
.area { position: relative; flex: 1; min-height: 0; }
.area span { position: absolute; right: 100%; margin-right: 6px; transform: translateY(-50%); white-space: nowrap; }
.area hr { position: absolute; left: 0; right: 0; margin: 0; border: 0; border-top: 1px solid var(--divider); }
.day { position: absolute; inset: 0; width: 100%; height: 100%; }
.hours { position: relative; flex: none; height: 1.4em; margin-top: 4px; }
.hours span { position: absolute; transform: translateX(-50%); }
/* When electricity was dear, under the use of the same hours. */
.dear { position: relative; flex: none; height: 4px; margin-top: 4px; }
.dear i { position: absolute; top: 0; height: 4px; border-radius: 2px; background: var(--alert); }
.day .ln { stroke-width: 1.5px; vector-effect: non-scaling-stroke; }
/* The appliances: a sentence, and small below it the others. A colour only warns; the smile is the one that does not. */
.lead { display: flex; align-items: center; gap: clamp(12px, 1.6cqw, 20px); margin-top: 14px; min-width: 0; }
.lead b { display: block; font-size: clamp(var(--v-xs), 2.7cqw, var(--v-s)); font-weight: 300; letter-spacing: -0.03em; line-height: 1.15; color: var(--tone); }
.lead b::first-letter { text-transform: uppercase; }
.lead small { display: block; margin-top: 2px; font-size: var(--t-body); color: var(--muted); }
.app { flex: none; overflow: visible; width: 2.1em; aspect-ratio: 1; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.lead .app { width: clamp(44px, min(5cqw, 9cqh), 66px); color: var(--tone); }
.app.smile, .lead .smile { color: var(--good); stroke-width: 2.4; }
.mood { height: 0; }
.mood .app { width: clamp(28px, 3cqw, 38px); }
[data-running] .app .door { opacity: .25; }
.app .mark { stroke-width: 2.6; color: var(--muted); stroke: currentColor; }
.app .mark circle { fill: var(--card-tone); stroke-width: 1.6; }
.app .mark[data-mark="go"], .app .mark[data-mark="done"] { color: var(--good); }
.app .mark[data-mark="wait"] { color: ${TONE.dear}; }
.app .mark[data-mark="runs"] { color: var(--text); }
.app .check { stroke-width: 3; }
.app .turn { stroke-width: 3.5; stroke-dasharray: 20 46; transform-origin: 24px 28.8px; animation: turn 6s steps(30) infinite; }
@keyframes turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .app .turn { animation: none; } }
.chips { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 20px; margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--divider); }
.chips[data-alone] { border-top: 0; padding-top: 0; }
.chip { display: flex; align-items: center; gap: 8px; font-size: var(--t-body); color: var(--muted); white-space: nowrap; }
.chip[data-running], .chip[data-done] { color: var(--text); }
.chip:not([data-tone="none"]) { color: var(--tone); }
.empty { color: var(--muted); font-size: var(--t-body); margin-top: 10px; }
@container (orientation: portrait) {
  /* The picture takes what the parts below leave; on a phone, where that is little, the card scrolls. */
  .now { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(min(80cqw + 70px, 370px), 1fr) auto; overflow-y: auto; scrollbar-width: none; }
  .side .p { flex: none; }
  .plot { flex: none; height: 104px; }
  .now[data-alone] { grid-template-rows: minmax(0, 1fr); }
}
/* Room to spare: the appliances grow into it, to be told apart from a few steps away. */
@container (orientation: landscape) and (min-width: 960px) and (min-height: 600px) {
  .lead { flex: 1 1 auto; margin-top: 8px; }
  .lead .app { width: clamp(66px, 13cqh, 120px); }
  .lead b { font-size: clamp(var(--v-s), 3.4cqw, var(--v-m)); font-weight: 300; } .lead small { font-size: max(var(--t-title), 1.6cqw); }
  .chips { flex: 1 1 auto; align-content: space-evenly; gap: 10px 26px; margin-top: 10px; }
  .chip { gap: 12px; font-size: max(var(--t-title), 1.6cqw); }
  .chips:not(:has(.chip:nth-child(5))) .app { width: clamp(44px, 8cqh, 72px); }
}
/* A narrow side column (Home Assistant's own sidebar is open): the legend alone, and closer lines. */
@container (orientation: landscape) and (max-width: 959px) {
  .cap > span:first-child { display: none; }
  .lead { margin-top: 8px; }
  .chips { margin-top: 10px; padding-top: 10px; gap: 6px 16px; }
}
/* A short screen: the legend alone, and closer lines, so that every appliance is in sight. */
@container (orientation: landscape) and (max-height: 540px) {
  .cap > span:first-child { display: none; }
  .lead { margin-top: 8px; }
  .chips { margin-top: 10px; padding-top: 10px; gap: 6px 16px; }
}
/* A phone: the words stand over the picture. */
@container (max-width: 480px) {
  .say { position: relative; left: 0; top: 0; max-width: none; margin-top: 10px; }
  .now { grid-template-rows: max-content max-content; }
  svg.pic { flex: none; height: 72cqw; }
  svg.pic text.m { font-size: 15.5px; transform: translateY(4px); } svg.pic text .u { font-size: 16px; } svg.pic text.b .u { font-size: 18px; }
}`;

const watts = (ctx, w) => (w == null ? ["—", ""] : Math.abs(w) >= 1000 ? [amount(ctx, Math.abs(w) / 1000, 1), "kW"] : [amount(ctx, Math.abs(w), 0), "W"]);
const powerWords = (ctx, w) => watts(ctx, w).join(" ").trim();
const text = (x, y, cls, words) => `<text x="${x}" y="${y}"${cls ? ` class="${cls}"` : ""}>${esc(words)}</text>`;
// A value with its unit small and grey, as on every screen.
const figure = (x, y, cls, [v, unit]) => `<text x="${x}" y="${y}"${cls ? ` class="${cls}"` : ""}>${esc(v)}${unit ? `<tspan class="u" dx="4">${esc(unit)}</tspan>` : ""}</text>`;
const glyph = (name, x, y, size, color) => `<svg class="ic" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" viewBox="0 0 24 24" stroke="${color}">${ICON[name]}</svg>`;
const REST = "var(--muted)";

function readings(ctx) {
  const flow = flowOf(ctx.hass);
  const read = (id) => (id ? numberOf(ctx.state(id)) : null);
  if (!flow) return null;
  const r = { flow, home: read(flow.home), solar: read(flow.solar), grid: read(flow.grid), level: read(flow.battery_level), battery: batteryNow({ ...ctx, flow }) };
  // A source the home has but that does not report could be the one that feeds it: no split, never a guess.
  const silent = (flow.solar && r.solar == null) || (flow.battery && r.battery == null);
  return { ...r, flows: silent ? null : flowsOf(r) };
}

// What the home's use costs an hour, "" while it costs nothing.
function rateOf(ctx) {
  const s = ctx.state(RATE), v = numberOf(s);
  return v >= 0.005 ? `${amount(ctx, v, 2)} ${moneyUnit(ctx, s.attrs.unit_of_measurement)}` : "";
}

// The corner lights. The picture's says where the electricity comes from, in the source's own colour, the
// stronger the larger its share; the price's says what a kWh costs the home: green, or coral, stronger and wider.
const lit = (kind, color, k, wide) => ` data-glow="${kind}" style="--glow:${color};--glow-k:${k.toFixed(0)}%${wide ? ";--glow-reach:115% 100%" : ""}"`;
function sourceLight(r) {
  const flows = r?.flows;
  if (!flows || !(r.home > 0)) return "";
  const share = (s) => flows[`${s}_home`] / r.home;
  const s = SOURCES.reduce((a, b) => (share(b) > share(a) ? b : a));
  return lit(s, COLOR[s], 10 + 14 * share(s));
}
const priceLight = (words) => (words?.tone === "stop" ? lit("dear", TONE.stop, 42, true) : words?.on === "own" ? lit("own", TONE.good, 38)
  : words?.on === "mixed" ? lit("mixed", TONE.good, 6 + 18 * words.own) : words?.tone === "good" ? lit("cheap", TONE.good, 26) : "");

function picture(ctx, r) {
  const flows = r.flows ?? {};
  let out = "";
  for (const [key, w] of Object.entries(flows)) {
    if (!(w > IDLE)) continue;
    const at = `d="${PATHS[key]}" stroke="${COLOR[SOURCE(key)]}" stroke-width="${(3 + Math.min(w, 5000) / 900).toFixed(1)}"`;
    out += `<path class="track" ${at}/><path class="run" data-flow="${key}" ${at}/>`;
  }
  const node = (name, x, y, on, big, small, tx, ty) => `<g data-node="${name}"><circle class="node" cx="${x}" cy="${y}" r="34" stroke="${on ? COLOR[name] : "var(--line)"}"/>
    ${glyph(name, x, y, 28, on ? COLOR[name] : REST)}${figure(tx, ty, "", big)}${text(tx, ty + 19, "m", small)}</g>`;
  if (r.flow.solar) out += node("solar", 200, 50, r.solar > IDLE, watts(ctx, r.solar), ctx.t("card.flow.source.solar"), 246, 38);
  const grid = r.grid ?? (r.flow.grid ? null : flows.grid_home);
  out += node("grid", 62, 165, Math.abs(grid ?? 0) > IDLE, watts(ctx, grid), ctx.t(grid < -IDLE ? "card.now.sells" : "card.now.buys"), 24, 228);
  // The home: its ring is the share of each source.
  out += `<g data-node="home"><circle class="node" cx="200" cy="165" r="38" stroke="var(--line)"/>`;
  let turn = -90;
  for (const s of ["solar", "battery", "grid"]) {
    const share = r.home > 0 ? (100 * (flows[`${s}_home`] ?? 0)) / r.home : 0;
    if (share < 1) continue;
    out += `<circle cx="200" cy="165" r="38" fill="none" stroke="${COLOR[s]}" stroke-width="4" pathLength="100" stroke-dasharray="${share.toFixed(1)} 100" transform="rotate(${turn.toFixed(1)} 200 165)" data-share="${s}"/>`;
    turn += share * 3.6;
  }
  out += `${glyph("home", 200, 164, 30, "var(--text)")}${figure(250, 172, "b", watts(ctx, r.home))}${text(252, 192, "m", [ctx.t("card.now.home"), rateOf(ctx)].filter(Boolean).join(" · "))}</g>`;
  if (r.flow.battery) {
    const busy = Math.abs(r.battery ?? 0) > IDLE, high = 52 * Math.min(100, Math.max(0, r.level ?? 0)) / 100;
    const does = r.battery == null ? "—" : !busy ? ctx.t("card.flow.waits") : ctx.t(r.battery > 0 ? "card.now.gives" : "card.now.charges", { power: powerWords(ctx, r.battery) });
    out += `<g data-node="battery"><rect class="node" x="176" y="246" width="48" height="62" rx="8" stroke="${busy ? COLOR.battery : "var(--line)"}"/><rect x="190" y="238" width="20" height="6" rx="2" fill="${busy ? COLOR.battery : "var(--line)"}"/>
      <rect x="181" y="${(303 - high).toFixed(1)}" width="38" height="${high.toFixed(1)}" rx="4" fill="${COLOR.battery}" opacity="${busy ? 0.75 : 0.4}"/>
      ${r.flow.battery_level ? figure(240, 290, "", [amount(ctx, r.level, 0), "%"]) : ""}${text(240, 310, "m", does)}</g>`;
  }
  return `<svg class="pic" viewBox="10 8 380 308" role="img" aria-label="${esc(ctx.t("card.now.picture"))}">${out}</svg>`;
}

// Whether electricity is cheap for the home now, its own counted as free: {now, on, tone, color, title, note,
// own: the share of the home's own}; null without a price. The share colours the price and never changes its number.
function priceWords(ctx, r) {
  const now = levelNow(ctx);
  if (!now) return null;
  const flows = r?.flows;
  const share = flows && r.home > IDLE ? flows.grid_home / r.home : 1;
  const own = share < 1 && flows.grid_home <= Math.max(IDLE, r.home * 0.1) ? (flows.solar_home >= flows.battery_home ? "sun" : "battery") : null;
  const paid = now.price * share, level = own ? "cheap" : share < 1 ? now.levelOf(paid) : now.level;
  // The grid is dear, yet enough of the use is the home's own.
  const mixed = !own && now.level === "dear" && level !== "dear";
  // Until when matters while it is dear: then waiting pays.
  const note = level === "dear" && now.until ? ctx.t(`card.now.until.${now.next}`, { time: when(ctx, now.until) }) : "";
  const on = own ? "own" : mixed ? "mixed" : level, tone = own || mixed ? "good" : level === "dear" && flows ? "stop" : LEVEL_TONE[level];
  // Mixed is a paler green, the greener the more of the use is the home's own.
  const color = mixed ? `color-mix(in oklab, ${TONE.good} ${Math.round(20 + 60 * (1 - share))}%, var(--text))` : TONE[tone];
  return { now, on, own: 1 - share, note, title: ctx.t(`card.now.level.${own ?? on}`), tone, color };
}

const cell = (key, v, unit) => `<div data-item="${key}"><b>${esc(v)}<small>${esc(unit)}</small></b></div>`;

// What the home used today, and as a bar the share of each source, in the picture's corner.
function usedHtml(ctx, known) {
  if (!ctx.state(USED).there) return "";
  const by = todayBySource(known.rows, Date.now()), sum = SOURCES.reduce((n, s) => n + by[s], 0);
  const from = SOURCES.filter((s) => sum > 0 && by[s] / sum >= 0.01), pct = shares(from.map((s) => by[s]));
  const bar = from.map((s, i) => `<span data-from="${s}" style="flex: ${(by[s] / sum).toFixed(3)} 1 0"><i style="background: ${COLOR[s]}"></i>${pct[i]}%</span>`).join("");
  return `<div class="say"><div class="lv">${esc(amount(ctx, today(ctx, USED, known.days[USED] ?? []), 1))}<small>${esc(`${ctx.state(USED).attrs.unit_of_measurement ?? "kWh"} ${ctx.t("card.now.today")}`)}</small></div>${bar && `<div class="from">${bar}</div>`}</div>`;
}

// What electricity costs: cheap or dear with the tariff's price, today, and the last day's use with its dear hours in the
// colour of "dear". The state stands in the corner, the numbers lead, for a look from across the room; the details have the rest. "" without a price.
function pricePart(ctx, flow, known, words) {
  const cost = ctx.state(COST);
  if (!words && !cost.there) return "";
  // The tariff's own price, small under its word: it stands still while the sources change. Where the home feeds itself
  // it is named as the grid's.
  const rate = words && `${words.on === "own" || words.on === "mixed" ? `${ctx.t("card.flow.source.grid")} ` : ""}${amount(ctx, words.now.price, 2)} ${moneyUnit(ctx, ctx.state(PRICE).attrs.unit_of_measurement)}`;
  const cells = (cost.there ? cell("cost", amount(ctx, today(ctx, COST, known.days[COST] ?? []), 2), `${moneyUnit(ctx, cost.attrs.unit_of_measurement)} ${ctx.t("card.now.today")}`) : "");
  return `<div class="head">${header(ctx.t("card.now.price"), "")}${words ? `<div class="state" style="color:${words.color}">${esc(words.title)}<small data-item="price">${esc([rate, words.note].filter(Boolean).join(" · "))}</small></div>` : ""}</div>${cells && `<div class="duo">${cells}</div>`}${dayChart(ctx, flow, known.rows, known.prices)}`;
}
// Round steps for the scale: two or three of them reach the highest value.
const STEPS = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
function dayChart(ctx, flow, rows, prices) {
  const end = Date.now(), start = end - 24 * HOUR;
  const data = buckets(rows, QUARTER).filter((b) => b.t + QUARTER > start);
  if (data.length < 2) return "";
  const most = Math.max(...data.map((b) => b.home), 1), sources = sourcesOf(flow);
  const step = STEPS.find((s) => most <= 3 * s) ?? Math.ceil(most / 3), count = Math.ceil(most / step), top = step * count;
  const X = (t) => ((1000 * (Math.min(end, Math.max(start, t)) - start)) / (end - start)).toFixed(1), Y = (v) => (100 - (100 * v) / top).toFixed(1);
  const base = data.map(() => 0);
  const drawn = SOURCES.filter((s) => sources.includes(s) && data.some((b) => b[s] > 30));
  const areas = drawn.map((s) => {
    let d = "", line = "";
    data.forEach((b, i) => {
      const x0 = X(b.t), x1 = X(b.t + QUARTER), y = Y(base[i] + b[s]);
      if (b[s] > 0) { d += `M${x0} ${Y(base[i])}V${y}H${x1}V${Y(base[i])}Z`; if (b[s] > top / 100) line += `M${x0} ${y}H${x1}`; }
      base[i] += b[s];
    });
    return `<path data-source="${s}" d="${d}" fill="${COLOR[s]}" style="fill-opacity: .5"/><path class="ln" d="${line}" stroke="${COLOR[s]}"/>`;
  }).join("");
  const share = (ms) => ((100 * ms) / (end - start)).toFixed(2);
  const dear = dearHours(ctx, prices, start, end).map((d) => `<i data-dear style="left: ${share(d.from - start)}%; width: ${share(d.to - d.from)}%"></i>`).join("");
  const lines = Array.from({ length: count + 1 }, (_, i) => count - i).map((i) => { const y = 100 - (100 * i) / count; return `<hr style="top: ${y.toFixed(2)}%"><span data-y style="top: ${y.toFixed(2)}%">${esc(amount(ctx, (i * step) / 1000, step < 1000 && i ? 1 : 0))}${i === count ? " kW" : ""}</span>`; }).join("");
  // Every six hours by the clock, away from the edges, where a label would be cut.
  const hours = [];
  for (const d = new Date(start); d < end; d.setHours(d.getHours() + 1, 0, 0, 0)) if (d.getHours() % 6 === 0 && d.getMinutes() === 0 && d - start > HOUR && end - d > HOUR) hours.push(new Date(d));
  const legend = [...drawn.map((s) => [s, COLOR[s], ctx.t(`card.flow.source.${s}`)]), ...(dear ? [["dear", "var(--alert)", ctx.t("card.now.level.dear")]] : [])];
  return `<div class="cap"><span>${esc(ctx.t("card.now.day"))}</span><span class="key">${legend.map(([k, c, name]) => `<span data-key="${k}"><i style="background: ${c}"></i>${esc(name)}</span>`).join("")}</span></div>
    <div class="plot"><div class="area">${lines}<svg class="day" viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label="${esc(ctx.t("card.flow.chart_day"))}">${areas}</svg></div>${dear && `<div class="dear">${dear}</div>`}
    <div class="hours">${hours.map((d) => `<span data-x style="left: ${share(d - start)}%">${esc(when(ctx, d.getTime(), d.getTime()))}</span>`).join("")}</div></div>`;
}

// The advice's loads and the appliances that run, or were done within the hour, without being one of them.
function rowsOf(ctx) {
  const all = runningOf(ctx).map((a) => ({ ...a, done: doneSince(a) }));
  const loads = loadsOf(ctx).map((l) => { const a = all.find((x) => x.id === l.id); return { ...l, kind: a?.kind ?? null, state: a?.state ?? null, starts: a?.starts ?? null, label: l.label ?? a?.label ?? null, phase: a?.phase ?? null, ends: a?.ends ?? null, running: !!a?.running, done: a?.done ?? null, since: a?.since ?? null }; });
  return [...loads, ...all.filter((a) => (a.running || a.done != null || a.state === "delayed") && !loads.some((l) => l.id === a.id))];
}
const loadsOf = (ctx) => (Array.isArray(ctx.state(ADVICE).attrs.loads) ? ctx.state(ADVICE).attrs.loads.filter((l) => l?.verdict) : []);
const nameOf = (ctx, a) => a.label ?? (NAMED.includes(a.id) ? ctx.t(`card.advice.load.${a.id}`) : a.kind ? machineName(ctx, { id: a.id, kind: a.kind }) : a.id);
const doing = (ctx, a) => (BUSY.includes(a.state) ? doingWords(ctx, a) : ctx.t(PHASES.includes(a.phase) ? `card.now.phase.${a.phase}` : "card.now.load.runs"));
const turns = (a) => a.running && a.state !== "paused";
const marks = (a, tone) => `data-load="${esc(a.id)}"${a.running ? " data-running" : ""}${a.done != null ? " data-done" : ""} data-tone="${tone}" style="--tone: ${tone === "none" ? "var(--text)" : TONE[tone]}"`;
const sentence = (kind, tone, mark, title, note, more = "") => `<div class="lead" data-lead="${kind}" ${more || `style="--tone: ${tone === "none" ? "var(--text)" : TONE[tone]}"`}>${mark}<div><b>${esc(title)}</b>${note && `<small>${esc(note)}</small>`}</div></div>`;

// One sentence, the first that applies: better wait (amber) and why, what runs, counted when several do (coral on dear electricity), what is
// done, or a smile while electricity is cheap or the home's own. The other appliances stand below it, those
// at rest without a word; from four on only names, and pictures alone for those at rest, so that many fit.
function appliancesPart(ctx, list, words) {
  const start = (a) => Date.parse(a.start ?? ""), on = words?.tone === "stop" ? "stop" : "none";
  const running = list.filter((a) => a.running).sort((a, b) => turns(b) - turns(a) || Date.parse(b.since ?? "") - Date.parse(a.since ?? "") || 0), work = running.filter(turns);
  const done = list.filter((a) => !a.running && a.done != null).sort((a, b) => a.done - b.done);
  const held = list.filter((a) => !a.running && BUSY.includes(a.state));
  const waits = list.filter((a) => !a.running && a.done == null && !held.includes(a) && a.verdict === "wait").sort((a, b) => (start(a) || Infinity) - (start(b) || Infinity) || 0);
  const first = waits.filter((a) => a.start === waits[0].start), rest = list.filter((a) => ![...running, ...done, ...held, ...waits].includes(a));
  const own = words?.on === "own", cheap = own || words?.now.level === "cheap";
  const ago = (a) => (a.done < 1 ? ctx.t("card.now.just") : ctx.t("card.now.ago", { minutes: a.done }));
  let lead = "", told = [];
  if (first.length) {
    lead = sentence("wait", "dear", CLOCK, Number.isNaN(start(first[0])) ? ctx.t("card.now.load.wait") : ctx.t("card.now.load.until", { time: when(ctx, start(first[0])) }), WHY.includes(first[0].reason) ? ctx.t(`card.now.why.${first[0].reason}`) : "");
  } else if (work.length > 1) {
    lead = sentence("several", on, `<svg class="app" viewBox="0 0 48 48" aria-hidden="true">${OTHER}</svg>`, plural(ctx.hass, work.length, { few: ctx.t("card.now.several.few", { count: work.length }), other: ctx.t("card.now.several.many", { count: work.length }) }), "");
  } else if (running.length) {
    const a = running[0], since = Date.parse(a.since ?? ""), ends = Date.parse(a.ends ?? "");
    const span = ends > Date.now() ? ctx.t("card.now.until.dear", { time: when(ctx, ends) }) : Number.isNaN(since) ? "" : ctx.t("card.now.load.from", { time: when(ctx, since) });
    lead = sentence("runs", on, pictureOf(a.id, turns(a), false, "runs"), doing(ctx, a), [nameOf(ctx, a), span].filter(Boolean).join(" · "), marks(a, on));
    told = [a];
  } else if (done.length) {
    lead = sentence("done", "none", pictureOf(done[0].id, false, true, "done"), ctx.t("card.now.load.done"), `${nameOf(ctx, done[0])} · ${ago(done[0])}`, marks(done[0], "none"));
    told = [done[0]];
  } else if (cheap && (rest.length || !held.length)) lead = sentence("cheap", "none", SMILE, ctx.t(`card.now.go.${own ? "own" : "cheap"}`), "");
  const others = list.filter((a) => !told.includes(a)).length, few = others <= NAMES;
  const chip = (a, tone, text, state, says = "") => `<span class="chip" ${marks(a, tone)} role="img" aria-label="${esc([nameOf(ctx, a), says].filter(Boolean).join(" "))}">${pictureOf(a.id, turns(a), false, state)}${text && `<span>${esc(text)}</span>`}</span>`;
  const left = (group) => group.filter((a) => !told.includes(a));
  const chips = [
    ...left(running).map((a) => chip(a, on, few ? `${nameOf(ctx, a)} ${doing(ctx, a)}` : nameOf(ctx, a), "runs", doing(ctx, a))),
    ...held.map((a) => chip(a, "none", `${nameOf(ctx, a)} ${doing(ctx, a)}`, "runs", doing(ctx, a))),
    ...left(waits).map((a) => { const says = Number.isNaN(start(a)) ? ctx.t("card.now.load.wait") : ctx.t("card.now.until.dear", { time: when(ctx, start(a)) }); return chip(a, "dear", few && !first.includes(a) ? `${nameOf(ctx, a)} ${says}` : nameOf(ctx, a), "wait", says); }),
    ...left(done).map((a) => chip(a, "none", `${nameOf(ctx, a)} ${ctx.t("card.now.load.done")}`, "done", ctx.t("card.now.load.done"))),
  ];
  const idle = (a) => (!a.verdict || a.verdict === "unknown" ? "unknown" : cheap || a.verdict === "now" ? "go" : "any");
  chips.push(...rest.map((a) => chip(a, "none", few ? nameOf(ctx, a) : "", idle(a), ctx.t(`card.now.load.${{ go: "now", any: "same", unknown: "unknown" }[idle(a)]}`))));
  // While the sentence is about one appliance, the corner says that the others may start too.
  const go = own ? "own" : "cheap", state = cheap && !first.length && (running.length || done.length) ? `<span class="mood" data-state="${go}" role="img" aria-label="${esc(ctx.t(`card.now.go.${go}`))}">${SMILE}</span>` : "";
  return `<div class="head">${header(ctx.t("card.now.appliances"), "")}${state}</div>${lead}${chips.length ? `<div class="chips"${lead ? "" : " data-alone"}>${chips.join("")}</div>` : ""}`;
}

const content = {
  mount(host, ctx) {
    const body = attach(host, CSS);
    // On a phone this part scrolls: it stays while its content is drawn anew, or each reading would throw the reader back to the top.
    const now = body.appendChild(document.createElement("div"));
    now.className = "now";
    let drawn = null, dead = false;
    const known = { rows: [], prices: [], days: {} }, asked = {};
    // What the Recorder knows comes later and is asked again as its cache ages.
    function ask(key, promise, keep) {
      if (asked[key] === promise) return;
      asked[key] = promise;
      promise.then((r) => { if (!dead && asked[key] === promise && r.length) { keep(r); draw(); } });
    }
    function update(c) {
      ctx = c;
      const flow = flowOf(ctx.hass);
      if (flow) {
        ask("rows", flowHistory(ctx.hass, flow, 24), (r) => { known.rows = r; });
        ask("prices", pastPrices(ctx.hass), (r) => { known.prices = r; });
        for (const id of [COST, USED]) ask(id, daysOf(ctx.hass, id), (r) => { known.days[id] = r; });
      }
      draw();
    }
    function draw() {
      const r = readings(ctx), words = priceWords(ctx, r), loads = rowsOf(ctx), wants = ctx.config.parts;
      const counted = wants.includes("today") && r ? pricePart(ctx, r.flow, known, words) : "";
      const parts = {
        flow: !wants.includes("flow") ? "" : `<div class="p" data-part="flow"${sourceLight(r)}>${header(ctx.t("card.now.title"), "")}${r ? usedHtml(ctx, known) : ""}${
          r ? picture(ctx, r) : `<div class="empty">${esc(ctx.t("card.flow.missing"))}</div>`}</div>`,
        today: counted ? `<div class="p" data-part="today"${priceLight(words)}>${counted}</div>` : "",
        loads: wants.includes("loads") && loads.length ? `<div class="p" data-part="loads">${appliancesPart(ctx, loads, words)}</div>` : "",
      };
      const side = parts.today + parts.loads;
      const html = `${parts.flow}${side ? `<div class="side">${side}</div>` : ""}`;
      now.toggleAttribute("data-alone", !(parts.flow && side));
      if (html !== drawn) now.innerHTML = drawn = html;
    }
    // A machine named here is a device: who shows one keeps the tap, else it is a tap on the card.
    body.addEventListener("click", (e) => {
      const id = e.target.closest?.("[data-load]")?.dataset.load, m = id && machinesOf(ctx.hass).find((one) => one.id === id);
      if (!m) return;
      const detail = { machine: m.id, stat: m.stat, rate: m.rate, name: m.name ?? nameOf(ctx, { id: m.id, kind: m.kind }) };
      if (!host.dispatchEvent(Object.assign(new Event("domosenso-device", { bubbles: true, composed: true, cancelable: true }), { detail }))) e.stopPropagation();
    });
    update(ctx);
    // "until", the chart and "5 min ago" move with the clock.
    const tick = setInterval(() => update(ctx), 60e3);
    tick.unref?.();
    return { reads: () => runningIds(ctx), update, destroy() { dead = true; clearInterval(tick); body.remove(); } };
  },
};

function config(c) {
  const { parts = PARTS } = c;
  if (!Array.isArray(parts) || !parts.length || parts.some((p) => !PARTS.includes(p))) throw new Error(`energy-now-card: parts must be a list of ${PARTS.join(", ")}`);
  return { ...c, parts };
}

define("energy-now-card", { reads: [...["home", "solar", "battery", "grid"].map((k) => `sensor.energy_${k}_power`), "sensor.energy_battery_level", ADVICE, APPLIANCES, PRICE, AHEAD, COST, USED, RATE],
  content, config, size: 7, description: "What flows where now, whether electricity is cheap, and when to run the washing" });
