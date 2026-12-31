// Two electricity meters side by side: the grid's and the green one, between the home and its own sun and
// battery. Which of them feeds the home now, what each has counted, and what fed the home today and over
// the last 24 hours. For a home whose energy inputs name `meters`.
//
//   type: custom:energy-meters-card
//
// Which entities belong to which meter stands in the attributes of sensor.energy_meters.
import { attach, esc, minus, numberOf, onResize, themed } from "./lib/base.js";
import { el, size } from "./lib/chart.js";
import { define } from "./lib/context.js";
import { COLOR, powerText } from "./lib/data.js";
import { IDLE } from "./lib/flows.js";
import { HOUR } from "./lib/history.js";
import { formatDate } from "./lib/i18n.js";
import { amount, moneyUnit } from "./lib/level.js";
import { byHour, feed, feedHistory, GREEN, GRID, METERS, sinceMidnight } from "./lib/meters.js";
import { shares } from "./lib/shares.js";

const E = (k) => `sensor.energy_${k}`;
const SOURCES = ["grid", "solar", "battery"];
const ICON = {
  grid: '<path d="M9 3h6l3 18M9 3L6 21M7.5 12h9M8.3 7.5h7.4M6 21l10.5-9M18 21L7.5 12"/>',
  green: '<path d="M5 19c0-9 5-14 15-14 0 10-5 15-12 14M5 21c1-5 4-9 9-11"/>',
};

const CSS = `
:host { display: grid; grid-template-rows: auto minmax(220px, 1fr); gap: var(--gap); padding: 0; overflow: visible; border-radius: 0; background: none; box-shadow: none; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: var(--gap); min-width: 0; }
.p { min-width: 0; padding: 16px 20px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); }
.m[data-active] { outline: 2px solid var(--tone); outline-offset: -2px; }
.top { display: flex; align-items: center; gap: 10px; font-size: var(--t-title); font-weight: 600; }
.top svg.i { width: 22px; height: 22px; color: var(--tone); }
.top em { margin-left: auto; font-style: normal; font-weight: 500; font-size: var(--t-sub); color: var(--tone); white-space: nowrap; }
.now { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 12px; margin: 6px 0 10px; }
.now b { font-size: var(--v-m); font-weight: 300; letter-spacing: -0.04em; line-height: 1.1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.now b small { font-size: var(--v-xs); letter-spacing: 0; }
.now span { font-size: var(--t-body); color: var(--muted); }
.k { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-top: 1px solid var(--line); font-size: var(--t-sub); }
.k span { color: var(--muted); min-width: 0; }
.k b { font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; }
.parts { display: flex; flex-wrap: wrap; gap: 0 28px; }
.parts > div { flex: 1 1 236px; min-width: 0; }
table { width: 100%; border-collapse: collapse; font-size: var(--t-cap); font-variant-numeric: tabular-nums; }
th, td { padding: 3px 0 3px 6px; border-top: 1px solid var(--line); text-align: right; font-weight: 500; white-space: nowrap; }
th { color: var(--muted); font-weight: 400; }
th:first-child { padding-left: 0; text-align: left; }
.k[data-part] { border-top: 0; padding-top: 0; }
i.d { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 8px; vertical-align: -1px; }
.day { display: flex; flex-direction: column; min-height: 0; }
.day .ct b:last-child { margin-left: auto; color: var(--good); }
.bar { display: flex; gap: 2px; height: 14px; margin: 10px 0 12px; }
.bar i { border-radius: 3px; min-width: 3px; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: var(--t-sub); color: var(--muted); }
.legend .h { margin-right: auto; }
/* A height of its own: left to its content, it would follow the ratio of its viewBox (lib/chart.js) and could only grow. */
svg.hours { display: block; width: 100%; flex: 1 1 150px; min-height: 110px; margin-top: 8px; overflow: visible; }
.empty { font-size: var(--t-body); color: var(--muted); }`;

const kwh = (ctx, v, digits = 1) => `${amount(ctx, v, digits)} kWh`;
// A reading of the home's own in the base unit, null without one.
function reading(ctx, id, factors) {
  const s = ctx.state(id), v = numberOf(s);
  return v == null ? null : v * (factors[s.attrs.unit_of_measurement] ?? 1);
}
const W = { kW: 1000, MW: 1e6 }, KWH = { Wh: 0.001, MWh: 1000 }, V = { kV: 1000, mV: 0.001 }, A = { mA: 0.001 }, VA = { kVA: 1000 }, VAR = { kvar: 1000 }, VARH = { varh: 0.001 };
const together = (ctx, ids, factors, unit) => `${ids.map((id) => { const v = reading(ctx, id, factors); return v == null ? "—" : minus(amount(ctx, v, 0)); }).join(" / ")} ${unit}`;

function rowsOf(ctx, kind, today) {
  const refs = ctx.state(METERS).attrs[kind] ?? {}, rows = [];
  const add = (key, text, color) => rows.push([key, text, color]);
  const counter = (key, id) => { if (ctx.state(id).there) add(key, kwh(ctx, numberOf(ctx.state(id)))); };
  if (kind === "grid") {
    counter("bought", E("bought_today"));
    counter("sold", E("sold_today"));
    const cost = ctx.state(E("cost_today"));
    if (cost.there) add("cost", `${amount(ctx, numberOf(cost), 2)} ${moneyUnit(ctx, cost.attrs.unit_of_measurement)}`);
  } else {
    // All the panels made: more than the green meter gives of it, as the battery and what hangs behind the inverter take theirs before it.
    counter("produced", E("solar_today"));
    counter("given", E("green_given_today"));
    // The meter counts the energy, the inverter says what share was the battery's.
    const given = numberOf(ctx.state(E("green_given_today"))), all = today ? today.gave.solar + today.gave.battery : 0;
    if (given > 0 && all > 0 && ctx.state(E("battery_power")).there) {
      const battery = (given * today.gave.battery) / all;
      add("from_solar", kwh(ctx, given - battery), COLOR.solar);
      add("from_battery", kwh(ctx, battery), COLOR.battery);
    }
    counter("taken", E("green_taken_today"));
  }
  const totals = (kind === "grid" ? ["bought_total", "sold_total"] : ["given_total", "taken_total"]).map((k) => refs[k]);
  if (totals.some(Boolean)) add(`total_${kind}`, together(ctx, totals.map((id) => id ?? ""), KWH, "kWh"));
  if (refs.demand_max) {
    const v = reading(ctx, refs.demand_max, W), sign = ctx.state(kind === "grid" ? GRID : GREEN).attrs.sign === -1 ? -1 : 1;
    add("demand_max", `${v == null ? "—" : minus(amount(ctx, v * sign + 0, 0))} W`);
  }
  const reactive = [refs.reactive_in_total, refs.reactive_out_total];
  if (reactive.some(Boolean)) add("reactive_total", together(ctx, reactive.map((id) => id ?? ""), VARH, "kvarh"));
  return rows;
}

// What the meter reads by phase, as on its own display: [key, unit, the phases' texts, the text for all].
// The signs are the tile's: a meter wired the other way round is turned.
function tableOf(ctx, kind) {
  const refs = ctx.state(METERS).attrs[kind] ?? {}, own = kind === "grid" ? GRID : GREEN;
  const sign = ctx.state(own).attrs.sign === -1 ? -1 : 1;
  const text = (id, factors, digits, s = 1) => { const v = id ? reading(ctx, id, factors) : null; return v == null ? "—" : minus(amount(ctx, v * s + 0, digits)); };
  const rows = [["power_by", "W", "phases", own, W, 0], ["voltage_by", "V", "voltages", null, V, 0], ["current_by", "A", "currents", null, A, 1],
    ["apparent_by", "VA", "apparent", refs.apparent_total, VA, 0], ["reactive_by", "var", "reactive", refs.reactive_total, VAR, 0], ["factor_by", "", "factors", refs.factor_total, {}, 2]]
    .filter(([, , key]) => refs[key]?.length)
    .map(([k, unit, key, all, factors, digits]) => {
      const turned = ["phases", "reactive", "factors"].includes(key) ? sign : 1;
      return [k, unit, [0, 1, 2].slice(0, refs[key].length).map((i) => text(refs[key][i], factors, digits, turned)), all ? text(all, factors, digits, all === own ? 1 : turned) : ""];
    });
  const single = [["frequency", "Hz", {}, 2], ["neutral_max", "A", A, 1]]
    .filter(([k]) => refs[k]).map(([k, unit, factors, digits]) => [k, `${text(refs[k], factors, digits)} ${unit}`]);
  return { rows, single };
}

// What a meter does now: [its value in W, the words].
function doing(ctx, kind, power, now) {
  const t = (k, vars) => ctx.t(`card.meters.${k}`, vars);
  if (power == null) return [null, t("no_reading")];
  if (Math.abs(power) < IDLE) return [Math.abs(power), t("rest")];
  if (kind === "grid") return [Math.abs(power), power < 0 ? t("grid_is.sells") : !now || now.grid >= IDLE ? t("grid_is.home") : t("grid_is.inverter")];
  if (power < 0) { const p = powerText(-power, ctx); return [0, t("green_is.takes", { power: `${p.v} ${p.unit}` })]; }
  if (!now || !ctx.state(E("battery_power")).available) return [power, t("green_is.gives")];
  if (now.solar + now.battery < IDLE && now.sold) return [power, t("green_is.sold")];
  const part = now.gave.battery / power;
  return [power, t(`green_is.${part > 0.9 ? "battery" : part < 0.1 ? "solar" : "both"}`)];
}

const content = {
  mount(host, ctx) {
    const body = attach(host, CSS);
    let rows = [], asked = null, dead = false;
    body.innerHTML = `<div class="tiles"></div><div class="p day"><div class="ct"></div><div class="bar" role="img"></div><div class="legend"></div><svg class="hours" role="img"></svg></div>`;
    const part = (s) => body.querySelector(s), svg = part("svg.hours");
    const stop = onResize(svg, () => chart());
    const read = (id) => numberOf(ctx.state(id));

    function tile(kind, power, now, today, active) {
      const [w, words] = doing(ctx, kind, power, now), p = powerText(w, ctx);
      return `<div class="p m" data-meter="${kind}" ${active ? "data-active" : ""} style="--tone:${themed(kind === "grid" ? "var(--s1)" : "var(--good)")}">
        <div class="top"><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[kind]}</svg>${esc(ctx.t(`card.meters.${kind}`))}${active ? `<em>${esc(ctx.t("card.meters.active"))}</em>` : ""}</div>
        <div class="now"><b>${esc(p.v)} <small>${esc(p.unit)}</small></b><span>${esc(words)}</span></div>
        <div class="parts"><div>${rowsOf(ctx, kind, today).map((r) => line(...r)).join("")}</div>${measured(kind)}</div></div>`;
    }
    const line = (k, text, color) => `<div class="k" data-row="${k}" ${color ? "data-part" : ""}><span>${color ? `<i class="d" style="background:${color}"></i>` : ""}${esc(ctx.t(`card.meters.${k}`))}</span><b>${esc(text)}</b></div>`;
    function measured(kind) {
      const { rows: table, single } = tableOf(ctx, kind);
      if (!table.length && !single.length) return "";
      const phases = Math.max(0, ...table.map(([, , of]) => of.length)), all = table.some((r) => r[3]);
      const cells = (of) => Array.from({ length: phases }, (_, i) => `<td>${esc(of[i] ?? "")}</td>`).join("");
      return `<div>${table.length ? `<table><tr><th></th>${Array.from({ length: phases }, (_, i) => `<th>L${i + 1}</th>`).join("")}${all ? `<th>${esc(ctx.t("card.meters.all_phases"))}</th>` : ""}</tr>
        ${table.map(([k, unit, of, sum]) => `<tr data-row="${k}"><th>${esc(ctx.t(`card.meters.${k}`))}${unit ? ` ${unit}` : ""}</th>${cells(of)}${all ? `<td>${esc(sum)}</td>` : ""}</tr>`).join("")}</table>` : ""}${single.map((r) => line(...r)).join("")}</div>`;
    }

    function draw() {
      const there = ctx.state(METERS).there;
      part(".day").hidden = !there;
      if (!there) { part(".tiles").innerHTML = `<div class="p empty">${esc(ctx.t("card.meters.missing"))}</div>`; return; }
      const grid = read(GRID), green = read(GREEN), main = ctx.state(METERS).value;
      const now = feed({ grid, green, solar: read(E("solar_power")), battery: read(E("battery_power")) });
      const today = sinceMidnight(rows, Date.now());
      part(".tiles").innerHTML = tile("grid", grid, now, today, main === "grid") + tile("green", green, now, today, main === "green");
      const used = SOURCES.map((s) => today?.[s] ?? 0), share = shares(used), t = (k, v) => esc(ctx.t(`card.meters.${k}`, v));
      const any = used.some((v) => v > 0);
      part(".day .ct").innerHTML = `<b>${t("title_day")}</b><span>${t("today")}</span>${any ? `<b data-share>${t("green_share", { share: share[1] + share[2] })}</b>` : ""}`;
      part(".bar").hidden = !any;
      const named = (s, i) => `${ctx.t(`card.flow.source.${s}`)} ${share[i]} %`;
      part(".bar").setAttribute("aria-label", SOURCES.map(named).join(", "));
      part(".bar").innerHTML = SOURCES.map((s, i) => (used[i] > 0 ? `<i data-source="${s}" style="flex:${used[i].toFixed(4)};background:${COLOR[s]}"></i>` : "")).join("");
      part(".legend").innerHTML = `<span class="h">${t(rows.length ? "hours" : "no_history")}</span>`
        + SOURCES.filter((s) => s === "grid" || ctx.state(E(`${s}_power`)).there).map((s) => `<span><i class="d" style="background:${COLOR[s]}"></i>${esc(ctx.t(`card.flow.source.${s}`))}</span>`).join("")
        + (rows.some((r) => r.sold >= IDLE) ? `<span>${t("below")}</span>` : "");
      svg.setAttribute("aria-label", ctx.t("card.meters.hours"));
      chart();
    }

    function chart() {
      svg.replaceChildren();
      const [width, height] = size(svg), hours = byHour(rows);
      if (!width || !hours.length) return;
      const last = new Date().setMinutes(0, 0, 0), first = last - 23 * HOUR;
      const top = Math.max(0.2, ...hours.map((h) => h.grid + h.solar + h.battery)), low = Math.max(0, ...hours.map((h) => h.sold));
      const X0 = 60, Y0 = 8, Y1 = height - 22, slot = (width - X0) / 24, k = (Y1 - Y0) / (top + low), zero = Y0 + top * k;
      const f = (v) => v.toFixed(1);
      svg.append(el("text", { x: 0, y: Y0 + 8 }, kwh(ctx, top)), el("line", { x1: X0, x2: width, y1: f(zero), y2: f(zero), class: "grid" }));
      for (const h of hours) {
        const i = Math.round((h.t - first) / HOUR), x = X0 + i * slot;
        if (i < 0) continue;
        const bar = (source, y, tall, more = {}) => { if (tall >= 0.5) svg.append(el("rect", { x: f(x + slot * 0.12), y: f(y), width: f(slot * 0.76), height: f(Math.max(1, tall - 1)), rx: 2, fill: COLOR[source], "data-source": source, ...more })); };
        let y = zero;
        for (const s of SOURCES) { y -= h[s] * k; bar(s, y, h[s] * k); }
        bar("grid", zero + 1, h.sold * k, { opacity: 0.55, "data-sold": "" });
      }
      for (let i = 0; i < 24; i++) {
        const d = new Date(first + i * HOUR);
        if (d.getHours() % 6 === 0) svg.append(el("text", { x: f(X0 + i * slot), y: height - 4 }, formatDate(ctx.hass, d, { hour: "2-digit", minute: "2-digit" })));
      }
    }

    function update(c) {
      ctx = c;
      const ask = c.state(METERS).there ? feedHistory(c.hass) : null;
      if (ask && ask !== asked) { asked = ask; ask.then((r) => { if (!dead && asked === ask && (r.length || !rows.length)) { rows = r; draw(); } }); }
      draw();
    }
    update(ctx);
    return { update, destroy() { dead = true; stop(); body.remove(); } };
  },
};

define("energy-meters-card", {
  reads: [METERS, GRID, GREEN, ...["solar_power", "battery_power", "bought_today", "sold_today", "cost_today", "green_given_today", "green_taken_today", "solar_today"].map(E)],
  content, size: 8, description: "The grid's meter and the green one: which feeds the home, now and today",
});
