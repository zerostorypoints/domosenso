// What uses electricity: by device, the largest first (SPEC-104), or by room (SPEC-117); now by power, over the day, the week and the month by energy.
//
//   type: custom:energy-devices-card
//   period: now | today | week | month      # the period it opens on; default now
//   view: devices | rooms                   # what it opens on; default devices. The rooms are there once energy-meter gives a room's sum
//
// With costs (SPEC-115) each row says what it costs, in place of its part of the home's use. Where the sun's part is counted, its bar has two colours.
// The devices are those of Home Assistant's Energy settings (Individual devices), so a new meter needs no
// render, and the machines of the component appliances; each is there once, and only while its use is known (SPEC-112, SPEC-117).
// A tap on a room or on a meter that several devices share folds what is in it; what is folded is kept on this device. A tap on a device sends `domosenso-device` {machine, stat, rate, name}; who does not prevent it gets Home Assistant's details. Nothing is calculated from a state or a nominal power.
import { attach, esc, numberOf, onResize } from "./lib/base.js";
import { costOf, hasCosts, money } from "./lib/cost.js";
import { define } from "./lib/context.js";
import { joined, machineName, machinesOf, plugs, readDevices, virtualOf } from "./lib/device-list.js";
import { periodStart, readSums } from "./lib/device-sums.js";
import { barHtml, greenOf, hasGreen, MIX_CSS, partsOf, seen } from "./lib/green.js";
import { formatDate } from "./lib/i18n.js";
import { amount } from "./lib/level.js";
import { countedIn, EXCESS_MS, holdOrder, homeSince, rankNow, rankPeriod } from "./lib/ranking.js";
import { rankRooms, readRooms } from "./lib/rooms.js";

const HOME = "sensor.energy_home_power";
const PERIODS = ["now", "today", "week", "month"], VIEWS = ["devices", "rooms"];
const TICK = 10_000;
// The rooms and meters folded on this device: [key]. Without storage they are kept while the card is there.
const FOLDED = "domosenso-energy-rooms-folded";
function readFolded() {
  try { const keys = JSON.parse(window.localStorage.getItem(FOLDED)); return new Set(Array.isArray(keys) ? keys : []); } catch { return new Set(); }
}
function keepFolded(folded) {
  try { window.localStorage.setItem(FOLDED, JSON.stringify([...folded])); } catch { /* kept in memory */ }
}
const CHEVRON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
const WATTS = { W: 1, kW: 1000, MW: 1e6 };

const CSS = `${MIX_CSS}
:host { container-type: inline-size; }
.top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; flex: none; margin-bottom: 10px; }
.top b { font-size: var(--t-title); font-weight: 600; }
.seg { display: flex; padding: 3px; border: 1px solid var(--line); border-radius: 999px; }
.seg button { min-height: var(--energy-button, 38px); padding: 0 16px; border: 0; border-radius: 999px; background: none; color: var(--muted); font: inherit; font-size: var(--t-sub); cursor: pointer; }
.seg button[aria-pressed="true"] { background: var(--chip); color: var(--text); font-weight: 600; }
.list { flex: 0 1 auto; min-height: 0; overflow-y: auto; scrollbar-width: none; }
.list[data-more] { -webkit-mask-image: linear-gradient(#000 calc(100% - 32px), transparent); mask-image: linear-gradient(#000 calc(100% - 32px), transparent); }
.r { display: grid; width: 100%; grid-template: "p n b v s" auto / 22px minmax(0, 5fr) minmax(0, 6fr) 104px var(--s, 52px); column-gap: 14px; align-items: center; min-height: 56px; padding: 8px 0;
  border: 0; border-top: 1px solid var(--line); background: none; color: inherit; font: inherit; text-align: left; }
.list .r:first-child { border-top: 0; }
button.r { cursor: pointer; }
.r > * { pointer-events: none; }
.p { grid-area: p; font-size: var(--t-sub); color: var(--faint); font-variant-numeric: tabular-nums; }
.n { grid-area: n; min-width: 0; font-size: var(--t-lead); overflow-wrap: anywhere; }
.n small { display: block; margin-top: 2px; font-size: var(--t-sub); color: var(--muted); }
.b { grid-area: b; min-width: 0; font-size: var(--t-sub); color: var(--muted); }
.b i { display: block; height: 10px; min-width: 2px; border-radius: 5px; }
.b > i { background: var(--s1); }
.v, .s { font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.v { grid-area: v; font-size: var(--t-lead); }
.v small { font-size: var(--t-sub); color: var(--muted); }
.s { grid-area: s; font-size: var(--t-sub); color: var(--muted); }
.v .least { display: block; }
/* What it costs takes the place of its part: the bar still shows that. */
.list[data-costs] { --s: 104px; }
.list[data-costs] .s { font-size: var(--t-body); }
.s small { font-size: var(--t-sub); }
.legend { display: flex; flex: none; flex-wrap: wrap; gap: 4px 16px; margin-bottom: 6px; color: var(--muted); font-size: var(--t-sub); }
.legend i { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 3px; }
.since { flex: none; color: var(--muted); font-size: var(--t-sub); text-align: right; }
.r:is([data-kind="off"], [data-kind="zero"]) :is(.n, .v) { color: var(--muted); }
/* A room and what is in it: the number of a place is of no use there, so its column goes. */
.r[data-key] { grid-template: "n b v s" auto / minmax(0, 5fr) minmax(0, 6fr) 104px var(--s, 52px); min-height: 46px; padding: 6px 0; }
.r[data-key] .p { display: none; }
.r[data-depth="0"] { min-height: 56px; }
.r[data-depth="0"] .n { font-weight: 600; }
/* Every name leaves room for the chevron, so that those with and without one stand in line. */
.r[data-key] { --in: 0px; }
.r[data-depth="1"] { --in: 22px; }
.r[data-depth="2"] { --in: 44px; }
.r[data-depth="3"] { --in: 66px; }
.r[data-key] .n { position: relative; padding-left: calc(24px + var(--in)); }
.r .n svg { position: absolute; left: calc(var(--in) - 3px); top: calc(.65em - 9px); color: var(--muted); transition: transform .15s; }
.r[aria-expanded="true"] .n svg { transform: rotate(90deg); }
button.r:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; border-radius: 6px; }
@media (prefers-reduced-motion: reduce) { .r .n svg { transition: none; } }
.r:not([data-depth="0"])[data-key] .b i { height: 6px; }
.r[data-left] .b > i { background: var(--faint); opacity: .55; }
.foot { flex: none; color: var(--muted); font-size: var(--t-sub); }
.foot:not(:empty) { padding-top: 10px; }
.empty { color: var(--muted); font-size: var(--t-body); margin: 10px 0; }
@container (max-width: 480px) {
  .r { grid-template: "p n v s" auto "p b b b" auto / 18px minmax(0, 1fr) auto var(--s, 44px); column-gap: 10px; row-gap: 6px; }
  .r[data-key] { grid-template: "n v s" auto "b b b" auto / minmax(0, 1fr) auto var(--s, 44px); }
  .r .b:empty { display: none; }
  .list[data-costs] { --s: 84px; }
  .seg { flex: 1; }
  .seg button { flex: 1; padding: 0 6px; }
}`;

const content = {
  mount(host, ctx) {
    const body = attach(host, CSS);
    const seg = (what, all) => `<div class="seg" role="group">${all.map((p) => `<button type="button" data-${what}="${p}"></button>`).join("")}</div>`;
    body.innerHTML = `<div class="top"><b></b>${seg("view", VIEWS)}${seg("period", PERIODS)}</div><div class="empty" hidden></div><div class="legend" hidden></div><div class="since" hidden></div><div class="list"></div><div class="foot"></div>`;
    const part = (s) => body.querySelector(s), list = part(".list"), empty = part(".empty"), foot = part(".foot"), sinceLine = part(".since"), legend = part(".legend"), views = part("[data-view]").parentNode;
    const elements = new Map();          // a row's key -> its element, kept, so that a tap or the focus survives a redraw
    let { period, view } = ctx.config, dead = false;
    const folded = readFolded();
    let settings = null, sums = null, failed = false;       // the last good answers; sums also carries its period
    let costly = false, costSince = null;                    // whether the home counts costs, and since when in this period
    let sunny = false, colours = new Set();                  // whether the home counts the sun's part, and which parts are drawn
    let held = null, excessSince = null, taps = new Map();  // taps: a row's key -> what a tap on it tells

    const w = (id) => { const s = ctx.state(id), n = numberOf(s); return n == null ? null : n * (WATTS[s.attrs.unit_of_measurement] ?? 1); };
    const zone = () => ctx.hass.config?.time_zone;
    const t = (key, vars) => ctx.t(`card.devices.${key}`, vars);
    const moment = (ms, how) => formatDate(ctx.hass, new Date(ms), { ...how, timeZone: zone() }), CLOCK = { hour: "2-digit", minute: "2-digit" }, DAY = { day: "numeric", month: "short" };
    // Everything that has a meter: `rows` as Home Assistant's settings and the machines name it, but no meter that several devices share, whichever of its names
    // the settings use. `stat` is a row's key, so one that has only a power goes by that; `meter` is its counter, or null.
    function known() {
      const machines = machinesOf(ctx.hass), rooms = readRooms(ctx.hass), several = new Set(rooms.meters.flatMap((m) => [m.power, m.energy, ...m.sources]).filter(Boolean));
      const as = virtualOf(ctx.hass), named = new Map();
      // By its virtual meter where it has one; the settings may name that and the plug, and it is still one device.
      for (const d of settings?.devices ?? []) if (!several.has(d.stat) && !several.has(d.rate) && !named.has(as(d.stat))) named.set(as(d.stat), { ...d, stat: as(d.stat), rate: as(d.rate), within: as(d.within) });
      const { rows } = joined([...named.values()], machines, (m) => machineName(ctx, m), plugs(ctx.hass));
      return { machines, rooms, rows: rows.map((r) => ({ ...r, meter: r.stat, stat: r.stat ?? r.rate })) };
    }
    // What a reading costs: {value, unit, complete}; an empty value where nobody knows. A cost that began after its kWh is told once, above the list.
    function costIn(id, from, to) {
      const cost = costOf(ctx.hass, id);
      if (!cost) return { value: null };
      const { attrs } = ctx.state(cost), told = { unit: attrs.unit_of_measurement, complete: attrs.complete !== false };
      if (period === "now") return { ...told, value: numberOf(ctx.state(cost)) };
      const span = { ...sums, start: from ?? sums.start, end: to ?? sums.end }, { value, since } = countedIn(span, cost), began = countedIn(span, id).since ?? span.start;
      if (value != null && since != null && since > began) costSince = Math.min(costSince ?? since, since);
      return { ...told, value };
    }
    // Of a reading: how much of it was used while the sun's part was counted (`since`), and that part (`green`); null where none is counted.
    function greenIn(id, from, to) {
      const green = greenOf(ctx.hass, id);
      if (!green) return { green: null, since: null };
      if (period === "now") { const value = w(green), all = w(id); return value == null || all == null ? { green: null, since: null } : { green: value, since: Math.max(0, all) }; }
      const span = { ...sums, start: from ?? sums.start, end: to ?? sums.end }, { value, since, until } = countedIn(span, green);
      return value == null ? { green: null, since: null } : { green: value, since: countedIn({ ...span, start: since ?? span.start, end: until ?? span.end }, id).value };
    }
    const byRoom = (rooms) => view === "rooms" && rooms.sums.size > 0;
    // Since when and until when, where a meter did not count the whole period.
    const times = ({ since, until }) => [since == null ? "" : t("since", { time: moment(since, period === "today" ? CLOCK : DAY) }),
      until == null ? "" : t("until", { time: moment(until, period === "today" ? CLOCK : { ...DAY, ...CLOCK }) })];

    // What is older than five minutes is asked for again (the readers keep the rest). An answer for a view
    // no longer shown is dropped; after a failure what is shown stays, unless it is of another day.
    async function load() {
      const asked = period, now = Date.now(), got = await readDevices(ctx.hass, now);
      if (dead) return;
      settings = got ?? settings;
      let answer = null;
      const { rows, rooms } = known();
      // Both views at once, so that the switch between them waits for nothing.
      const counters = [...rows.map((d) => d.meter), ...rooms.meters.map((m) => m.energy), ...[...rooms.sums.values()].map((one) => one.energy)].filter(Boolean);
      counters.push(...counters.flatMap((id) => [costOf(ctx.hass, id), greenOf(ctx.hass, id)]).filter(Boolean));
      const stats = settings ? [...new Set([...counters, ...settings.home.plus, ...settings.home.minus])] : [];
      // Without any counter there is nothing to ask for, and that is an answer too.
      if (asked !== "now" && settings) answer = stats.length ? await readSums(ctx.hass, stats, asked, now) : { start: periodStart(asked, now, zone()), end: now, rows: new Map() };
      if (dead || asked !== period) return;
      if (answer) sums = { ...answer, period: asked };
      else if (sums && (sums.period !== asked || sums.start !== periodStart(asked, now, zone()))) sums = null;
      failed = !settings || (asked !== "now" && !sums);
      draw();
    }

    // How long the parts have been above the whole: for a minute that is only the order in which they are read.
    const patient = () => excessSince == null || Date.now() - excessSince < EXCESS_MS;
    const believe = (excess) => { excessSince = excess ? excessSince ?? Date.now() : null; };
    function inOrder(rows) {
      if (period !== "now") return rows;
      const order = holdOrder(held, rows, Date.now());
      held = order.held;
      return order.rows;
    }

    // `most`: the value of the longest bar.
    // The end of a row: what it costs where costs are counted, else its part. One dash is enough where the reading itself is not known.
    function last({ value, share, cost }) {
      if (!costly) return `<span class="s">${share == null ? "" : `${share} %`}</span>`;
      if (value == null) return '<span class="s"></span>';
      const m = money(ctx, cost?.value ?? null, cost?.unit);
      return `<span class="s">${m.unit && cost.complete === false ? "~" : ""}${esc(m.value)}${m.unit && ` <small>${esc(m.unit)}</small>`}</span>`;
    }
    // Its length is the reading; where the sun's part is counted it has a colour for each source.
    function bar({ value, green }, most) {
      if (!(value > 0)) return "";
      if (!sunny) return `<i style="width:${((100 * value) / most).toFixed(1).replace(/\.0$/, "")}%"></i>`;
      const parts = partsOf({ value, ...(green ?? { green: null, since: null }) });
      seen(parts).forEach((k) => colours.add(k));
      return barHtml(ctx, parts, most);
    }
    const cells = ({ place, name, notes, value, share, cost, green, least, folds }, most) => `<span class="p">${place ?? ""}</span><span class="n">${folds ? CHEVRON : ""}${esc(name)}${notes.length ? `<small>${esc(notes.join(", "))}</small>` : ""}</span>
      <span class="b">${bar({ value, green }, most)}</span>
      <span class="v">${least ? `<small class="least">${esc(t("at_least"))}</small>` : ""}${esc(amount(ctx, value, period === "now" ? 0 : 1))}${value == null ? "" : ` <small>${period === "now" ? "W" : "kWh"}</small>`}</span>${last({ value, share, cost })}`;

    // One row; `tap`: what a tap tells, null for a row that is no button. `data`: its attributes.
    function drawRow(key, data, r, most, tap) {
      const tag = tap ? "button" : "div";
      let el = elements.get(key);
      if (el?.localName !== tag) {
        el = document.createElement(tag);
        el.className = "r";
        if (tap) el.type = "button";
        elements.set(key, el);
      }
      Object.assign(el.dataset, data);
      if (r.folds) el.setAttribute("aria-expanded", String(!folded.has(key))); else el.removeAttribute("aria-expanded");
      if (tap) taps.set(key, tap);
      el.innerHTML = cells({ ...r, notes: r.notes.filter(Boolean) }, most);
      return el;
    }
    const longest = (rows) => Math.max(0, ...rows.map((r) => r.value ?? 0));

    function deviceRows({ rows }) {
      const devices = rows.filter((d) => period === "now" || d.meter), by = new Map(devices.map((d) => [d.stat, d]));
      const got = period === "now" ? rankNow({ devices, watts: w, homeWatts: w(HOME), excessMs: excessSince == null ? 0 : Date.now() - excessSince }) : rankPeriod({ devices, home: settings.home, sums });
      believe(period === "now" && got.excess);
      const shown = inOrder(got.rows.filter((r) => r.value != null)), most = longest(shown);
      foot.textContent = shown.length && got.rest.incomplete && settings.home.plus.length + (period === "now") ? t("incomplete") : "";
      return shown.map((r) => {
        const d = by.get(r.stat);
        return drawRow(r.stat, { stat: r.stat, kind: r.kind }, { ...r, cost: costly ? costIn(period === "now" ? d.rate : d.meter) : null, green: sunny ? greenIn(period === "now" ? d.rate : d.meter) : null, notes: [r.within ? t("within", { name: r.within }) : "", d.also.length ? t("includes", { names: d.also.join(", ") }) : "", d.meters ? t("two_meters") : "", ...times(r)] },
          most, { machine: d.machine, stat: d.meter, rate: d.rate, name: d.name });
      });
    }

    function roomRows({ rows, machines, rooms }) {
      const now = period === "now", own = new Map(rows.filter((r) => r.machine).map((r) => [r.machine, r]));
      const sumOf = (area, from) => {
        const id = rooms.sums.get(area)[now ? "power" : "energy"], { value, since } = !id ? { value: null } : now ? { value: w(id) } : countedIn(from == null ? sums : { ...sums, start: from }, id);
        return { value, since: since ?? null, complete: !id || ctx.state(id).attrs.complete !== false };
      };
      const meterOf = (one) => (now ? one.rate ?? one.power : one.stat ?? one.energy) ?? null;
      const asked = {
        meters: rooms.meters, sums: [...rooms.sums.keys()], sumOf, patient: patient(),
        // What a battery takes is in no room: it is counted where it is used.
        machines: machines.filter((m) => m.kind !== "battery").map((m) => ({ ...m, rate: own.get(m.id)?.rate ?? m.rate, stat: own.get(m.id)?.meter ?? m.stat })),
        read(one, from, to) {
          const id = meterOf(one);
          if (!id) return null;
          if (now) { const value = w(id); return { value: value == null ? null : Math.max(0, value), since: null, until: null }; }
          return countedIn({ ...sums, start: from ?? sums.start, end: to ?? sums.end }, id);
        },
        home: (from) => { const watts = now ? w(HOME) : null; return now ? (watts == null ? null : Math.max(0, watts)) : homeSince(settings.home, sums, from ?? sums.start); },
        areaName: (area) => ctx.hass.areas?.[area]?.name ?? machines.find((m) => m.area === area && m.areaName)?.areaName ?? area, nameOf: (m) => machineName(ctx, m),
      };
      const { rooms: known, unassigned, excess } = rankRooms(asked);
      believe(now && excess);
      // The costs go the same way through the same tree, so that what is left of a meter costs what is left of its cost.
      const costs = new Map();
      if (costly) {
        const cost = rankRooms({ ...asked, home: () => null, read: (one, from, to) => { const id = meterOf(one); return id ? costIn(id, from, to) : null; },
          sumOf: (area, from) => { const id = rooms.sums.get(area)[now ? "power" : "energy"]; return id ? costIn(id, from) : { value: null }; } });
        const unit = `${ctx.hass.states[Object.keys(ctx.hass.states).find((id) => hasCosts({ states: { [id]: 1 } }, now))].attributes.unit_of_measurement ?? ""}`;
        const whole = (id) => { const own = costOf(ctx.hass, id); return !own || ctx.state(own).attrs.complete !== false; };
        for (const room of cost.rooms) {
          costs.set(room.area, { value: room.value, unit, complete: whole(rooms.sums.get(room.area)?.[now ? "power" : "energy"]) });
          for (const r of room.rows) costs.set(`${r.key}@${room.area}`, { value: r.value, unit, complete: r.kind === "rest" || whole(meterOf(r.machine ?? r.meter)) });
        }
      }
      // So does the sun's part, and with it what was used while it was counted: what is left of a meter is left of both.
      const greens = new Map();
      if (sunny) {
        const through = (what) => rankRooms({ ...asked, home: () => null, sumOf: () => ({ value: null }),
          read: (one, from, to) => { const id = meterOf(one); return id ? { ...(now ? {} : countedIn({ ...sums, start: from ?? sums.start, end: to ?? sums.end }, id)), value: greenIn(id, from, to)[what] } : null; } });
        const green = through("green").rooms, since = new Map(through("since").rooms.map((r) => [r.area, r.rows]));
        for (const room of green) {
          const counted = new Map(since.get(room.area).map((r) => [r.key, r.value]));
          for (const r of room.rows) greens.set(`${r.key}@${room.area}`, { green: r.value, since: counted.get(r.key) ?? null });
          const id = rooms.sums.get(room.area)?.[now ? "power" : "energy"], own = greenOf(ctx.hass, id);
          if (!own) continue;
          const whole = greenIn(id);
          greens.set(room.area, whole.green == null || ctx.state(own).attrs.complete !== false ? whole : { ...whole, since: Math.min(whole.since ?? 0, usedIn(since.get(room.area))) });
        }
      }
      const kind = (value) => (value == null ? "off" : "on"), all = [];
      const put = (key, depth, r, tap = null, more = {}) => all.push({ stat: key, value: r.value, kind: kind(r.value), data: { key, depth, kind: kind(r.value), ...more }, r: { place: null, ...r }, tap });
      for (const room of known) {
        const entities = rooms.sums.get(room.area);
        put(`room:${room.area}`, 0, { ...room, cost: costs.get(room.area), green: greens.get(room.area), least: !room.complete && room.value != null, notes: times(room) }, entities ? { machine: null, stat: entities.energy, rate: entities.power, name: room.name } : null);
        for (const r of room.rows) {
          const { meter: m, machine } = r, key = r.elsewhere ? `${r.key}@${room.area}` : r.key;
          const tap = machine ? { machine: machine.id, stat: machine.stat, rate: machine.rate, name: r.name } : m ? { machine: null, stat: m.energy, rate: m.power, name: r.name } : null;
          put(key, Math.min(r.depth, 3), { ...r, cost: costs.get(`${r.key}@${room.area}`), green: greens.get(`${r.key}@${room.area}`), name: r.name ?? t("left"), notes: [r.elsewhere ? t("elsewhere", { name: r.elsewhere }) : "", r.mismatch ? t("mismatch") : "", ...times(r)] }, tap, r.kind === "rest" ? { left: "" } : {});
        }
      }
      put("unassigned", 0, { ...unassigned, name: t("unassigned"), notes: unassigned.incomplete ? [t("incomplete")] : times({ since: unassigned.since }) }, null, { left: "" });
      foot.textContent = "";
      const most = longest(all);
      // What has something in it folds; under a folded row nothing is drawn. The bars keep their scale.
      const shown = [], ordered = inOrder(all);
      let under = Infinity;
      ordered.forEach(({ stat, data, r, tap }, i) => {
        if (data.depth > under) return;
        const folds = (ordered[i + 1]?.data.depth ?? 0) > data.depth;
        under = folds && folded.has(stat) ? data.depth : Infinity;
        shown.push(drawRow(stat, data, { ...r, folds }, most, folds ? { folds: stat } : tap));
      });
      return shown;
    }

    // What the meters of a room come to, those of another room behind them taken off: where the room's own counter leaves one out, that one is not in here either.
    function usedIn(rows) {
      const around = [];
      let sum = 0;
      for (const r of rows) {
        while (around.length && around.at(-1).depth >= r.depth) around.pop();
        if (r.kind === "rest" || r.value == null) continue;
        const up = around.at(-1);
        sum += (r.elsewhere ? 0 : r.value) - (up && !up.elsewhere ? r.value : 0);
        around.push(r);
      }
      return Math.max(0, sum);
    }

    function draw() {
      const all = known(), rooms = byRoom(all.rooms), chosen = { view: rooms ? "rooms" : "devices", period };
      part(".top b").textContent = t("title");
      part(".top b").hidden = !(views.hidden = !all.rooms.sums.size);
      for (const what of ["view", "period"]) for (const b of body.querySelectorAll(`[data-${what}]`)) {
        b.textContent = t(`${what}.${b.dataset[what]}`);
        b.setAttribute("aria-pressed", String(b.dataset[what] === chosen[what]));
      }
      const none = settings && !rooms && !all.rows.length, ready = settings && !none && (period === "now" || sums?.period === period);
      taps = new Map();
      foot.textContent = "";
      costly = hasCosts(ctx.hass, period === "now");
      costSince = null;
      sunny = hasGreen(ctx.hass, period === "now");
      colours = new Set();
      list.toggleAttribute("data-costs", costly);
      const next = ready ? (rooms ? roomRows(all) : deviceRows(all)) : [];
      legend.hidden = !colours.size;
      legend.innerHTML = ["sun", "grid", "unknown"].filter((k) => colours.has(k)).map((k) => `<span><i data-part="${k}"></i>${esc(t(`source.${k}`))}</span>`).join(" ");
      sinceLine.hidden = costSince == null;
      sinceLine.textContent = costSince == null ? "" : t("cost_since", { time: moment(costSince, period === "today" ? CLOCK : DAY) });
      const said = none ? t("none") : ready ? (next.length ? "" : t("unknown")) : failed ? t("unreadable") : "";
      empty.hidden = !said;
      empty.textContent = said;
      list.hidden = !next.length;
      if (next.length !== list.children.length || next.some((el, i) => el !== list.children[i])) list.replaceChildren(...next);
      more();
    }

    body.addEventListener("click", (e) => {
      const period_ = e.target.closest("[data-period]")?.dataset.period, view_ = e.target.closest("[data-view]")?.dataset.view, row = e.target.closest(".r");
      const detail = row && taps.get(row.dataset.key ?? row.dataset.stat), entityId = detail && (period === "now" ? detail.rate : detail.stat);
      if (detail?.folds) {
        if (!folded.delete(detail.folds)) folded.add(detail.folds);
        keepFolded(folded);
        draw();
        return;
      }
      const told = detail && host.dispatchEvent(Object.assign(new Event("domosenso-device", { bubbles: true, composed: true, cancelable: true }), { detail }));
      // As Home Assistant's own cards ask for an entity's details; an external statistic has none.
      if (told && entityId && ctx.state(entityId).there) host.dispatchEvent(Object.assign(new Event("hass-more-info", { bubbles: true, composed: true }), { detail: { entityId } }));
      if ((period_ ?? period) === period && (view_ ?? view) === view) return;
      const again = (period_ ?? period) !== period;
      period = period_ ?? period;
      view = view_ ?? view;
      held = excessSince = null;
      if (again) failed = false;
      draw();
      if (again) load();
    });
    // The last rows may lie below the edge; the list then fades there.
    const more = () => list.toggleAttribute("data-more", list.scrollHeight - list.clientHeight - list.scrollTop > 4);
    list.addEventListener("scroll", more, { passive: true });
    const stop = onResize(list, more);
    const timer = setInterval(() => { draw(); load(); }, TICK);
    draw();
    load();
    return {
      reads() {
        const { rows, machines, rooms } = known();
        const read = [...rows.map((d) => d.rate), ...[...rooms.sums.values()].flatMap((one) => [one.power, one.energy]), ...rooms.meters.map((m) => m.power)];
        return [...read, ...read.flatMap((id) => [costOf(ctx.hass, id), greenOf(ctx.hass, id)]), ...machines.map((m) => m.entity), ...rooms.meters.flatMap((m) => [ `binary_sensor.energy_meter_${m.id}_online`, `binary_sensor.energy_meter_${m.id}_mismatch`])].filter(Boolean);
      },
      update(c) { ctx = c; draw(); },
      keep(c) { ctx = c; },
      destroy() { dead = true; clearInterval(timer); stop(); body.remove(); },
    };
  },
};

define("energy-devices-card", {
  reads: [HOME],
  config(c) {
    if (c.period != null && !PERIODS.includes(c.period)) throw new Error(`energy-devices-card: period must be one of ${PERIODS.join(", ")}`);
    if (c.view != null && !VIEWS.includes(c.view)) throw new Error(`energy-devices-card: view must be one of ${VIEWS.join(", ")}`);
    return { ...c, period: c.period ?? "now", view: c.view ?? "devices" };
  },
  content, size: 6, description: "What uses electricity, by device or by room, now and over the day, the week and the month",
});
