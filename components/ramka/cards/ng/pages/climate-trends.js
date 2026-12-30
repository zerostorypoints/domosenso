// Optional paired indoor readings for Ambient and the Dashboard. Weather stays on its own page.
import { esc, numberOf, roomName } from "../widgets/base.js";
import { climateRooms, DAY } from "../widgets/climate-data.js";
import { cachedRead, HOUR, hourly, sessionOf } from "../widgets/history.js";

import { drawBands } from "../widgets/contact-bands.js";
import { eventsOf } from "../../lib/air-trend-data.js";

const periods = { day: 1, week: 7, month: 30 };
const ranges = { 1: "ng.status.ranges.24h", 7: "ng.status.ranges.7d", 30: "ng.status.ranges.30d" };
const roomsOf = ctx => climateRooms(ctx.config.climate ?? {}, ctx.hass.states);
const sessions = new WeakMap();
const finite = n => typeof n === "number" && Number.isFinite(n);

export function samples(rows, from, to) {
  return (Array.isArray(rows) ? rows : []).map(r => ({
    t: typeof r.start === "number" ? r.start : Date.parse(r.start),
    v: r.mean, lo: finite(r.min) ? r.min : r.mean, hi: finite(r.max) ? r.max : r.mean,
  })).filter(p => p.t >= from && p.t <= to && finite(p.v)).sort((a, b) => a.t - b.t);
}

function history(hass, ids, days, now) {
  if (days > 1) return hourly(hass, ids, now, { climate: true, days }, sessions);
  const key = [days, ...ids].join(",");
  const from = now - days * DAY;
  return cachedRead(sessions, hass, now, key, {}, async () => {
    const data = await hass.callWS({
      type: "recorder/statistics_during_period", statistic_ids: ids,
      start_time: new Date(from).toISOString(), end_time: new Date(now).toISOString(),
      period: "5minute", types: ["mean", "min", "max"],
    });
    return Object.fromEntries(ids.map(id => [id, samples(data?.[id], from, now)]));
  });
}

const CSS = `
.tr-wrap{height:100%;container-type:size;color:var(--text);font-variant-numeric:tabular-nums}
.tr-layout{display:flex;flex-direction:column;gap:2.6cqh;height:100%}
.tr-layout [hidden]{display:none}
.tr-room,.tr-axis,.tr-pressure,.tr-name,.tr-range{display:flex;align-items:center;justify-content:space-between}
.tr-room{font-size:min(3.1cqw,6cqh);font-weight:550;gap:1em}
.tr-room b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tr-room span,.tr-axis{font-size:min(2.1cqw,4.1cqh);color:var(--muted);white-space:nowrap}
.tr-event{color:var(--s1);font-size:var(--t-sub);margin-left:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tr-event:empty{display:none}
.tr-event:not(:empty)::before{content:"";display:inline-block;width:.7em;height:.7em;background:var(--s1);opacity:.65;border-radius:2px;margin-right:.4em}
.tr-room button{background:var(--chip);color:var(--text);border:0;border-radius:50%;font:inherit;width:1.55em;height:1.55em}
.tr-pair{display:flex;gap:1.8cqw;min-height:0;flex:1}
.tr-tile,.tr-pressure{border-radius:var(--r-grid);background:var(--card-bg);box-shadow:var(--shadow-card)}
.tr-tile{--ink:var(--s3);min-width:0;flex:1;padding:3.7cqh 2.5cqw;display:flex;flex-direction:column;
 background:linear-gradient(150deg,color-mix(in srgb,var(--ink) 13%,transparent),transparent 58%),var(--card-bg)}
.tr-humidity{--ink:var(--out)}
.tr-name{font-size:min(2.7cqw,5.6cqh);font-weight:500;justify-content:flex-start;gap:.45em}
.tr-name svg{width:1em;height:1em;stroke:var(--ink);stroke-width:1.9;fill:none;stroke-linecap:round}
@container (max-width: 1100px){
 .tr-name:has(.tr-event:not(:empty)){gap:.3em}
 .tr-name .tr-event{font-size:var(--t-cap);white-space:normal;text-align:right;line-height:1.15;overflow-wrap:anywhere}
}
.tr-reading{font-size:min(12cqw,22cqh);font-weight:260;line-height:1.15;letter-spacing:-.055em}
.tr-reading small{font-size:.46em;letter-spacing:-.025em;vertical-align:top;display:inline-block;margin:.22em 0 0 .11em;color:var(--muted)}
.tr-plot{min-height:0;flex:1;display:grid;place-items:center;position:relative;color:var(--muted);font-size:min(2cqw,4cqh)}
.tr-plot svg{width:100%;height:100%;position:absolute;inset:0;overflow:visible}
.tr-axis{margin-top:1.6cqh}
.tr-range{margin-top:2.2cqh;padding-top:1.9cqh;border-top:1px solid var(--line);font-size:min(2.6cqw,5.5cqh);font-weight:500}
.tr-range i{color:var(--ink);font-style:normal}
.tr-pressure{--ink:var(--s1);gap:3cqw;padding:2.5cqh 2.6cqw;font-size:min(2.5cqw,5.1cqh)}
.tr-pressure .tr-plot{height:6cqh}
.tr-pressure strong{font-weight:500;white-space:nowrap}
@container (aspect-ratio < 1/1){
 .tr-pair{flex-direction:column;gap:1.5cqh}
 .tr-tile{padding:1.7cqh 4cqw}
 .tr-reading{font-size:min(15cqw,10cqh)}
 .tr-room,.tr-name,.tr-range,.tr-pressure{font-size:min(4.5cqw,3.8cqh)}
 .tr-room span,.tr-axis,.tr-plot{font-size:3.3cqw}
 .tr-axis,.tr-range{margin-top:1cqh}
 .tr-range{padding-top:.6cqh}
 .tr-pressure{padding:1.2cqh 4cqw}
 .tr-pressure .tr-plot{height:3cqh}
}
`;

const icons = {
  temperature: "M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0ZM12 10v8M18 5h3M18 9h2",
  humidity: "M12 2C9 7 4 11 4 15a8 8 0 0 0 16 0c0-4-5-8-8-13ZM8 15a4 4 0 0 0 4 4",
};

function tile(ctx, type) {
  return `<div class="tr-tile tr-${type}"><div class="tr-name"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[type]}"/></svg>${esc(ctx.t(type === "temperature" ? "ng.climate.temperature" : "ng.climate.humidity"))}<span class="tr-event"></span></div>
    <div class="tr-reading"></div><div class="tr-plot"></div><div class="tr-axis"></div><div class="tr-range"></div></div>`;
}

// One horizontal scale for every sensor. Never join two sides of a recording gap.
function plot(el, points, start, end, interval, missing) {
  if (points.length < 2) { el.textContent = missing; return; }
  const low = Math.min(...points.map(p => p.v)), high = Math.max(...points.map(p => p.v));
  const span = Math.max(high - low, 1);
  const segments = [];
  for (const [i, p] of points.entries()) {
    const prev = points[i-1];
    if (!prev || prev.breakAfter || p.t - prev.t >= interval * 2) segments.push([]);
    segments.at(-1).push({ x: (1000 * ((p.plotAt ?? p.t) - start) / (end - start)).toFixed(2),
      y: (50 - (p.v - (high + low) / 2) * 82 / span).toFixed(2) });
  }
  el.innerHTML = `<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 10H1000M0 50H1000M0 90H1000" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"/>
    ${segments.map(run => {
      const d = "M" + run.map(p => p.x + " " + p.y).join("L") + (run.length === 1 ? "h0" : "");
      return `<path d="${d}V100H${run[0].x}Z" fill="var(--ink)" opacity=".10"/>
        <path d="${d}" stroke="var(--ink)" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" fill="none"/>`;
    }).join("")}</svg>`;
}

export function climateTrends(ambient) {
  return {
    available: ctx => roomsOf(ctx).length > 0,
    title: ctx => ctx.t("ng.rail.climate"),
    views: ctx => ambient ? roomsOf(ctx).length : 1,
    switch: ctx => ambient ? [] : Object.entries(periods).map(([sub, days]) => ({
      sub, label: ctx.t(ranges[days]),
    })),
    mount(host, ctx) {
      const root = document.createElement("div");
      root.className = "tr-wrap";
      if (ambient) root.dataset.go = "climate";
      root.innerHTML = `<style>${CSS}</style><div class="tr-layout">
        <div class="tr-room"><button type="button">‹</button><b></b><span></span><button type="button">›</button></div>
        <div class="tr-pair">${tile(ctx,"temperature")}${tile(ctx,"humidity")}</div>
        <div class="tr-pressure">${esc(ctx.t("ng.climate.pressure"))}<div class="tr-plot"></div><strong></strong></div></div>`;
      host.append(root);
      const q = key => root.querySelector(key);
      const buttons = root.querySelectorAll("button");
      let index = 0, pending, data = {}, alive = true, signature, session;
      function draw() {
        const rooms = roomsOf(ctx);
        if (!rooms.length) return;
        index %= rooms.length;
        const room = rooms[index], pressure = ctx.config.climate?.pressure;
        const ids = [room.temperature, room.humidity, pressure].filter(Boolean);
        const days = ambient || !Object.hasOwn(periods, ctx.route?.sub) ? 1 : periods[ctx.route.sub];
        const now = Date.now(), interval = days === 1 ? 300000 : HOUR;
        const ask = history(ctx.hass, ids, days, now);
        if (ask !== pending) {
          const next = JSON.stringify([ctx.hass.user?.id, days, ids]);
          if (session !== sessionOf(ctx.hass) || signature !== next) data = {};
          session = sessionOf(ctx.hass);
          signature = next;
          pending = ask;
          ask.then(rows => { if (alive && pending === ask) { data = rows; draw(); } });
        }
        const start = Math.min(now - interval, ...ids.map(id => data[id]?.[0]?.t ?? now));
        const date = new Intl.DateTimeFormat(ctx.lang, { timeZone: ctx.hass.config?.time_zone,
          day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
        const number = new Intl.NumberFormat(ctx.lang, { maximumFractionDigits: 1, useGrouping: false });
        const missing = ctx.t("ng.status.unknown");
        q(".tr-room b").textContent = roomName(room);
        q(".tr-room span").textContent = ambient ? ctx.t(ranges[days]) : "";
        for (const button of buttons) button.hidden = ambient || rooms.length < 2;
        for (const type of ["temperature","humidity","pressure"]) {
          const el = q(".tr-" + type), id = type === "pressure" ? pressure : room[type];
          const legend = el.querySelector(".tr-event");
          el.hidden = !id;
          if (!id) {
            el.querySelector(".tr-plot").replaceChildren();
            if (legend) drawBands(null, legend, ctx);
            continue;
          }
          const state = ctx.state(id), v = numberOf(state);
          const unit = esc(state.attrs.unit_of_measurement ?? (type === "humidity" ? "%" : type === "temperature" ? "°" : ""));
          const rows = data[id] ?? [];
          const points = days === 1 ? [...rows] : rows.map(r => ({
            t: r.t, plotAt: r.plotAt, breakAfter: r.breakAfter, v: r.mean, lo: r.min ?? r.mean, hi: r.max ?? r.mean,
          }));
          if (v != null) points.push({ t: now, v, lo: v, hi: v });
          plot(el.querySelector(".tr-plot"), points, start, now, interval, missing);
          const reading = v == null ? "—" : number.format(v);
          if (type === "pressure") {
            el.querySelector("strong").innerHTML = reading + " " + unit;
            continue;
          }
          drawBands(el.querySelector(".tr-plot svg"), legend, ctx, ctx.config.climate.trend_events, id, start, now, days);
          el.querySelector(".tr-reading").innerHTML = reading + "<small>" + unit + "</small>";
          el.querySelector(".tr-axis").innerHTML = points.length > 1 ?
            `<span>${esc(date.format(start))}</span><span>${esc(ctx.t("ng.climate.now"))}</span>` : "";
          const lo = Math.min(...points.map(p => p.lo)), hi = Math.max(...points.map(p => p.hi));
          el.querySelector(".tr-range").innerHTML = points.length > 1 ?
            `<span><i>↓</i> ${number.format(lo)}${unit}</span><span><i>↑</i> ${number.format(hi)}${unit}</span>` : "";
        }
      }
      function step(direction) {
        const n = roomsOf(ctx).length;
        if (!n) return;
        index = (index + direction + n) % n;
        draw();
        root.dispatchEvent(new Event("ramka-view", { bubbles: true, composed: true }));
      }
      buttons.forEach((button, i) => { button.onclick = () => step(i ? 1 : -1); });
      draw();
      return { step, view: () => index, update(c) { ctx = c; draw(); },
        get entities() {
          const ids = roomsOf(ctx).flatMap(r => [r.temperature, r.humidity]).filter(Boolean);
          return [...ids, ...ids.flatMap(id => eventsOf(ctx.config.climate.trend_events, id)?.sources ?? []),
            ctx.config.climate?.pressure, ctx.config.climate?.widgets?.entity].filter(Boolean);
        },
        destroy() { alive = false; root.remove(); } };
    },
  };
}
