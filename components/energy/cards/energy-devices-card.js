// Which devices use the most electricity: now by power, over the day, the week and the month by energy,
// largest first, and under them what has no meter of its own (SPEC-104).
//
//   type: custom:energy-devices-card
//   period: now | today | week | month      # the view it opens on; default now
//
// The devices are those of Home Assistant's Energy settings (Individual devices), so a new meter needs no
// render, and the machines of the component appliances; each is there once, and those without a meter are named below (SPEC-112).
// A tap sends `domosenso-device` {machine, stat, rate, name}; who does not prevent it gets Home Assistant's details. Nothing is calculated from a state or a nominal power; a meter that says nothing says so.
import { attach, esc, numberOf, onResize } from "./lib/base.js";
import { define } from "./lib/context.js";
import { joined, machineName, machinesOf, plugs, readDevices } from "./lib/device-list.js";
import { periodStart, readSums } from "./lib/device-sums.js";
import { formatDate } from "./lib/i18n.js";
import { amount } from "./lib/level.js";
import { holdOrder, rankNow, rankPeriod } from "./lib/ranking.js";

const HOME = "sensor.energy_home_power";
const PERIODS = ["now", "today", "week", "month"];
const TICK = 10_000;
const WATTS = { W: 1, kW: 1000, MW: 1e6 };

const CSS = `
:host { container-type: inline-size; }
.top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; flex: none; margin-bottom: 10px; }
.top b { font-size: var(--t-title); font-weight: 600; }
.seg { display: flex; padding: 3px; border: 1px solid var(--line); border-radius: 999px; }
.seg button { min-height: var(--energy-button, 38px); padding: 0 16px; border: 0; border-radius: 999px; background: none; color: var(--muted); font: inherit; font-size: var(--t-sub); cursor: pointer; }
.seg button[aria-pressed="true"] { background: var(--chip); color: var(--text); font-weight: 600; }
.list { flex: 0 1 auto; min-height: 0; overflow-y: auto; scrollbar-width: none; }
.list[data-more] { -webkit-mask-image: linear-gradient(#000 calc(100% - 32px), transparent); mask-image: linear-gradient(#000 calc(100% - 32px), transparent); }
.r { display: grid; width: 100%; grid-template: "p n b v s" auto / 22px minmax(0, 5fr) minmax(0, 6fr) 104px 52px; column-gap: 14px; align-items: center; min-height: 56px; padding: 8px 0;
  border: 0; border-top: 1px solid var(--line); background: none; color: inherit; font: inherit; text-align: left; }
.list .r:first-child { border-top: 0; }
button.r { cursor: pointer; }
.r > * { pointer-events: none; }
.p { grid-area: p; font-size: var(--t-sub); color: var(--faint); font-variant-numeric: tabular-nums; }
.n { grid-area: n; min-width: 0; font-size: var(--t-lead); overflow-wrap: anywhere; }
.n small { display: block; margin-top: 2px; font-size: var(--t-sub); color: var(--muted); }
.b { grid-area: b; min-width: 0; font-size: var(--t-sub); color: var(--muted); }
.b i { display: block; height: 10px; min-width: 2px; border-radius: 5px; background: var(--s1); }
.v, .s { font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.v { grid-area: v; font-size: var(--t-lead); }
.v small { font-size: var(--t-sub); color: var(--muted); }
.s { grid-area: s; font-size: var(--t-sub); color: var(--muted); }
.r:not([data-kind="on"]) :is(.n, .v) { color: var(--muted); }
.rest { flex: none; }
.rest .r .n { color: var(--text); }
.rest .r .b i { background: var(--faint); opacity: .55; }
.empty { color: var(--muted); font-size: var(--t-body); margin: 10px 0; }
@container (max-width: 480px) {
  .r { grid-template: "p n v s" auto "p b b b" auto / 18px minmax(0, 1fr) auto 44px; column-gap: 10px; row-gap: 6px; }
  .b:empty { display: none; }
  .seg { flex: 1; }
  .seg button { flex: 1; padding: 0 6px; }
}`;

const content = {
  mount(host, ctx) {
    const body = attach(host, CSS);
    body.innerHTML = `<div class="top"><b></b><div class="seg" role="group">${PERIODS.map((p) => `<button type="button" data-period="${p}"></button>`).join("")}</div></div>
      <div class="empty" hidden></div><div class="list"></div><div class="rest"></div>`;
    const part = (s) => body.querySelector(s), list = part(".list"), empty = part(".empty");
    const elements = new Map();          // stat -> its row, kept, so that a tap or the focus survives a redraw
    let period = ctx.config.period, dead = false;
    let settings = null, sums = null, failed = false;       // the last good answers; sums also carries its period
    let held = null, excessSince = null;

    const w = (id) => { const s = ctx.state(id), n = numberOf(s); return n == null ? null : n * (WATTS[s.attrs.unit_of_measurement] ?? 1); };
    const zone = () => ctx.hass.config?.time_zone;
    const t = (key, vars) => ctx.t(`card.devices.${key}`, vars);
    const moment = (ms, how) => formatDate(ctx.hass, new Date(ms), { ...how, timeZone: zone() }), CLOCK = { hour: "2-digit", minute: "2-digit" }, DAY = { day: "numeric", month: "short" };
    // The rows of the view: over a period only what has a counter. `stat` is the row's key, so one that has only a power goes by that; `meter` is its counter, or null.
    // unmetered: the names of the machines that no row stands for.
    function devicesNow() {
      const { rows, unmetered } = joined(settings?.devices ?? [], machinesOf(ctx.hass), (m) => machineName(ctx, m), plugs(ctx.hass)), now = period === "now";
      return { devices: rows.filter((r) => now || r.stat).map((r) => ({ ...r, meter: r.stat, stat: r.stat ?? r.rate })), unmetered: [...(now ? [] : rows.filter((r) => !r.stat).map((r) => r.name)), ...unmetered] };
    }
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
      const { devices } = devicesNow();
      if (asked !== "now" && settings && devices.length) {
        const { home } = settings;
        answer = await readSums(ctx.hass, [...new Set([...devices.map((d) => d.stat), ...home.plus, ...home.minus])], asked, now);
      }
      if (dead || asked !== period) return;
      if (answer) sums = { ...answer, period: asked };
      else if (sums && (sums.period !== asked || sums.start !== periodStart(asked, now, zone()))) sums = null;
      failed = !settings || (asked !== "now" && devices.length > 0 && !sums);
      draw();
    }

    function ranked(devices) {
      const now = Date.now(), { home } = settings;
      if (period !== "now") return rankPeriod({ devices, home, sums });
      const got = rankNow({ devices, watts: w, homeWatts: w(HOME), excessMs: excessSince == null ? 0 : now - excessSince });
      excessSince = got.excess ? excessSince ?? now : null;
      const order = holdOrder(held, got.rows, now);
      held = order.held;
      return { rows: order.rows, rest: got.rest };
    }

    const cells = ({ place, name, notes, word, value, share }, most) => {
      const known = value != null, text = amount(ctx, value, period === "now" ? 0 : 1);
      return `<span class="p">${place ?? ""}</span><span class="n">${esc(name)}${notes.length ? `<small>${esc(notes.join(", "))}</small>` : ""}</span>
        <span class="b">${word ? esc(word) : value > 0 ? `<i style="width:${((100 * value) / most).toFixed(1).replace(/\.0$/, "")}%"></i>` : ""}</span>
        <span class="v">${esc(text)}${known ? ` <small>${period === "now" ? "W" : "kWh"}</small>` : ""}</span><span class="s">${share == null ? "" : `${share} %`}</span>`;
    };

    // The entity whose details a tap opens: the power now, else the meter. An external statistic has none.
    const target = (d) => { const id = period === "now" ? d?.rate : d?.meter; return id && ctx.state(id).there ? id : null; };

    function drawRow(r, most, d) {
      let el = elements.get(r.stat);
      if (!el) {
        el = document.createElement("button");
        el.className = "r";
        el.dataset.stat = r.stat;
        el.type = "button";
        elements.set(r.stat, el);
      }
      el.dataset.kind = r.kind;
      const notes = [r.within ? t("within", { name: r.within }) : "", d.also.length ? t("includes", { names: d.also.join(", ") }) : "", d.meters ? t("two_meters") : "", d.apart && r.value > 0 ? t("apart") : "", ...times(r)].filter(Boolean);
      el.innerHTML = cells({ ...r, notes, word: ["on", "zero"].includes(r.kind) ? "" : t(r.kind) }, most);
      return el;
    }

    function draw() {
      part(".top b").textContent = t("title");
      for (const b of body.querySelectorAll("[data-period]")) {
        b.textContent = t(`period.${b.dataset.period}`);
        b.setAttribute("aria-pressed", String(b.dataset.period === period));
      }
      const { devices, unmetered } = devicesNow(), none = settings && !devices.length, without = settings && unmetered.length ? t("unmetered", { names: unmetered.join(", ") }) : "";
      const ready = settings && !none && (period === "now" || sums?.period === period);
      empty.hidden = ready || !(none || failed);
      empty.textContent = none ? [without && without[0].toUpperCase() + without.slice(1), t("none")].filter(Boolean).join(". ") : failed ? t("unreadable") : "";
      list.hidden = part(".rest").hidden = !ready;
      if (!ready) { list.replaceChildren(); part(".rest").replaceChildren(); return; }
      const { rows, rest } = ranked(devices), most = Math.max(rest.value ?? 0, ...rows.map((r) => r.value ?? 0));
      const by = new Map(devices.map((d) => [d.stat, d])), next = rows.map((r) => drawRow(r, most, by.get(r.stat)));
      if (next.length !== list.children.length || next.some((el, i) => el !== list.children[i])) list.replaceChildren(...next);
      const notes = [...(rest.incomplete ? [t("incomplete")] : rest.value == null ? [] : [...times(rest), rest.includes.length ? t("includes", { names: rest.includes.join(", ") }) : ""])].filter(Boolean);
      if (without) notes.push([notes.pop(), without].filter(Boolean).join(" · "));
      part(".rest").innerHTML = `<div class="r" data-rest data-kind="${rest.value == null ? "no_data" : "on"}">${cells({ place: null, name: t("rest"), notes, ...rest }, most)}</div>`;
      more();
    }

    body.addEventListener("click", (e) => {
      const chosen = e.target.closest("[data-period]")?.dataset.period, stat = e.target.closest("[data-stat]")?.dataset.stat;
      const d = stat && devicesNow().devices.find((one) => one.stat === stat), entityId = d && target(d);
      const told = d && host.dispatchEvent(Object.assign(new Event("domosenso-device", { bubbles: true, composed: true, cancelable: true }), { detail: { machine: d.machine, stat: d.meter, rate: d.rate, name: d.name } }));
      // As Home Assistant's own cards ask for an entity's details.
      if (told && entityId) host.dispatchEvent(Object.assign(new Event("hass-more-info", { bubbles: true, composed: true }), { detail: { entityId } }));
      if (!chosen || chosen === period) return;
      period = chosen;
      held = excessSince = null;
      failed = false;
      draw();
      load();
    });
    // The last rows may lie below the edge; the list then fades there.
    const more = () => list.toggleAttribute("data-more", list.scrollHeight - list.clientHeight - list.scrollTop > 4);
    list.addEventListener("scroll", more, { passive: true });
    const stop = onResize(list, more);
    const timer = setInterval(() => { draw(); load(); }, TICK);
    draw();
    load();
    return {
      reads: () => [...devicesNow().devices.map((d) => d.rate).filter(Boolean), ...machinesOf(ctx.hass).map((m) => m.entity)],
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
    return { ...c, period: c.period ?? "now" };
  },
  content, size: 6, description: "The devices that use the most electricity, now and over the day, the week and the month",
});
