// A contact's current state comes from HA. The optional comparison is computed
// by the same HA, even when no dashboard was open during the observations.
import { airEventState, eventsOf } from "../../lib/air-trend-data.js";
import { numberOf, value } from "./base.js";
import { MAX_AGE, sessionOf } from "./history.js";

export function contact(ctx, events, channel) {
  if (!channel || channel.misplaced || channel.conflict || !ctx.hass?.states?.[channel.entity]) return null;
  const pair = eventsOf(events, channel.entity);
  if (pair?.display !== "bands" || pair.sources.length !== 1) return null;
  const [id] = pair.sources;
  if (!ctx.hass.states[id]) return null;
  const state = airEventState(pair, key => ctx.state(key).value ?? "unknown");
  return { id, label: pair.label, state, co2: channel.entity, binding: channel.binding, room: channel.room };
}

const ppm = n => (n > 0 ? "+" : "") + value(n) + " ppm";

function live(ctx, item, data) {
  const rooms = (ctx.config.rooms ?? []).filter(r => r.co2 === item.co2 && (!item.room || r.id === item.room));
  const facts = [];
  if (rooms.length === 1) {
    const temp = ctx.state(rooms[0].temperature);
    const humidity = numberOf(ctx.state(rooms[0].humidity));
    if (numberOf(temp) != null) facts.push(numberOf(temp).toLocaleString(ctx.lang, {minimumFractionDigits:1,maximumFractionDigits:1}) + " " + (temp.attrs.unit_of_measurement ?? "°C"));
    if (humidity != null) facts.push(value(humidity) + "%");
  }
  let change = "";
  if (item.state === "open" && data?.reading === item.co2) {
    const start = ctx.state(item.id).changed?.getTime();
    const current = numberOf(ctx.state(item.co2));
    const band = data.intervals.at(-1);
    const before = data.points.findLast(p => p.t <= band?.from);
    // Reconnection while open and a clipped band do not prove an opening.
    const previous = data.intervals.at(-2);
    if (band?.state === "open" && previous?.state === "closed" && previous.to === band.from &&
        Math.abs(band.from - start) < 2 && current != null && before?.v != null && start > data.start && start - before.t <= 120000 &&
        !data.points.some(p => p.t >= start && p.v == null)) {
      change = ctx.t("ng.air.vent_change", { delta: ppm(Math.round(current - before.v)) });
    }
  }
  return [facts.join(" · "), change];
}

export function ventilation(host) {
  const title = document.createElement("strong");
  const facts = document.createElement("div");
  const history = document.createElement("div");
  const change = document.createElement("div");
  change.className = "change";
  host.append(title, facts, change, history);
  let key, session, requested = 0, serial = 0;
  function clear() {
    serial++;
    key = null;
    title.textContent = facts.textContent = change.textContent = history.textContent = "";
    host.hidden = true;
  }
  function bind(next) {
    if (next === session) return;
    session?.removeEventListener?.("disconnected", clear);
    clear();
    session = next;
    session?.addEventListener?.("disconnected", clear);
  }
  function update(ctx, item, data) {
    const hass = ctx.hass;
    bind(sessionOf(hass));
    if (!item || session?.connected === false) return clear();
    host.hidden = false;
    title.textContent = item.label + " · " + ctx.t({ open:"ng.air.vent_open", closed:"ng.air.vent_closed", gap:"ng.air.vent_gap" }[item.state]);
    host.dataset.state = item.state;
    [facts.textContent, change.textContent] = live(ctx, item, data);
    const now = Date.now();
    const next = JSON.stringify([hass.user?.id, item.binding, item.co2, item.id, item.state, ctx.lang]);
    if (key === next && now - requested < MAX_AGE) return;
    key = next;
    requested = now;
    history.textContent = "";
    const token = ++serial;
    if (!hass.user?.id || item.state === "gap") return;
    async function load() {
      try {
        const result = await hass.callWS({type:"domosenso_frame/home_memory_window", version:1, co2:item.co2, window:item.id});
        if (token !== serial || !Number.isSafeInteger(result?.count) || result.count < 0) return;
        if (result.count < 3) history.textContent = ctx.t("ng.air.vent_learning", { count:result.count });
        else if (Number.isFinite(result.mean)) history.textContent = ctx.t("ng.air.vent_mean", { count:result.count, delta:ppm(result.mean) });
      } catch { /* Older HA or no permission. Keep the live card usable. */ }
    }
    load();
  }
  return {update, destroy() { bind(null); clear(); }};
}
