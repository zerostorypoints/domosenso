// Energy (`energy`, SPEC-100): from the whole to the detail. It opens on the picture of what flows where
// now, whether electricity is cheap and when to run the washing (energy-now-card); a tap on it, or the
// header's switch, leads to the details: the advice with its reasons, the cost by day, what the home used
// over 24 h or 7 days by source, the day's counters and the battery. What feeds the home now is the
// picture's. On a screen too short for all of it the details scroll.
//
// `energy_details` is the same details as a page of their own in the rail, for a home whose screen asks for
// it (Settings, helper energy_details; off at first). Ambient shows the page's first screen as it is.
//
// The page hosts the cards as it hosts the floor plan (shell/hosted.js) and works nothing out: the
// readings are the component's entities. Without the component it shows one empty line. The advice and
// the cost are there where the home has a price, the battery where it has one.
import { registerPage } from "../shell/pages.js";
import { mountHosted } from "../shell/hosted.js";
import { formatDate } from "../../lib/i18n.js";
import { MAIN, mainNow } from "../widgets/energy-tile.js";

const CSS = `
.enp { height: 100%; display: flex; flex-direction: column; gap: var(--gap); min-height: 0; --energy-part-min: 0px; overflow-y: auto; scrollbar-width: none; }
.enp .etop { flex: none; display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: var(--gap); }
.enp .etop:empty { display: none; }
.enp .etop > :only-child { grid-column: 1 / -1; }
.enp .emain { flex: 1 1 210px; min-height: 210px; display: grid; }
.enp .elast { flex: none; display: flex; gap: var(--gap); }
.enp .elast:empty { display: none; }
.enp [data-card] { flex: none; min-width: 0; min-height: 0; }
.enp [data-card] > * { height: 100%; }
.enp [data-card="today"] { flex: 1 1 0; }
.enp [data-card="battery"] { flex: 0 0 32%; }
.enp .enow1 { flex: 1 1 0; min-height: 0; cursor: pointer; }
.enp .enow1 > * { height: 100%; }
.enp .hosted-empty { height: auto; padding: 18px 20px; font-size: var(--t-body); color: var(--muted); }
.enp[data-orient="portrait"] .etop { grid-template-columns: minmax(0, 1fr); }
`;

const E = (k) => `sensor.energy_${k}`;
// The cards: [key, element, the entity that brings it (null: always), its config].
const flow = (parts) => ({ parts });
const CARDS = [
  ["advice", "energy-advice-card", E("advice"), {}],
  ["cost", "energy-cost-card", E("cost_rate"), {}],
  ["chart", "energy-flow-card", null, flow(["chart"])],
  ["today", "energy-flow-card", null, flow(["today"])],
  ["battery", "energy-flow-card", E("battery_power"), flow(["battery"])],
];

export const ENERGY = {
  waitMs: undefined,     // how long a card may take to be defined; the hosted default (tests: 0)
  available: (ctx) => !!ctx?.config?.energy_page,
  title: (ctx) => ctx.t("ng.rail.energy"),

  // "Mostly from the grid since 16:30": the main source now and since when.
  sentence(ctx) {
    const main = mainNow(ctx);
    if (!main) return "";
    const what = ctx.t(`ng.energy.now_from.${main}`);
    const from = new Date(ctx.hass.states[MAIN]?.last_changed ?? NaN);
    return Number.isNaN(from.getTime()) ? what : ctx.t("ng.energy.since", { what, time: formatDate(ctx.hass, from, { hour: "2-digit", minute: "2-digit" }) });
  },
  switch: (ctx) => [{ sub: "now", label: ctx.t("ng.energy.now") }, ...SPANS(ctx)],

  mount(host, ctx) {
    let shown = null, view = null;
    function update(c) {
      ctx = c;
      const detailed = ["day", "week"].includes(ctx.route?.sub);
      if (view && detailed === shown) { view.update(ctx); return; }
      view?.destroy();
      shown = detailed;
      view = (detailed ? details : picture)(host, ctx);
    }
    update(ctx);
    return { update, onHass(h) { view.update({ ...ctx, hass: h }); }, destroy() { view.destroy(); }, entities: [MAIN] };
  },
};

const SPANS = (ctx) => [{ sub: "day", label: ctx.t("ng.climate.day") }, { sub: "week", label: ctx.t("ng.climate.week") }];
const waiting = () => (ENERGY.waitMs === undefined ? {} : { wait: ENERGY.waitMs });

// The picture; a tap opens the details.
function picture(host, ctx) {
  host.innerHTML = `<style>${CSS}</style><div class="enp"><div class="enow1" data-card="glance"></div></div>`;
  const slot = host.querySelector(".enow1");
  slot.addEventListener("click", () => ctx.go?.({ page: "energy", sub: "day" }));
  const card = mountHosted(slot, "custom:energy-now-card", {}, ctx.hass, { empty: ctx.t("ng.energy.missing"), ...waiting() });
  return { update(c) { ctx = c; card.update(c.hass); }, destroy() { card.destroy(); host.replaceChildren(); } };
}

function details(host, ctx) {
    const root = document.createElement("div");
    root.className = "enp";
    root.innerHTML = '<div class="etop"></div><div class="emain"></div><div class="elast"></div>';
    const style = document.createElement("style");
    style.textContent = CSS;
    host.append(style, root);
    const place = { chart: ".emain", advice: ".etop", cost: ".etop", today: ".elast", battery: ".elast" };
    const slots = Object.fromEntries(CARDS.map(([key]) => {
      const slot = document.createElement("div");
      slot.dataset.card = key;
      return [key, slot];
    }));
    const live = {};                 // key -> {hours, card}
    const drop = (key) => { live[key]?.card.destroy(); slots[key].remove(); delete live[key]; };

    function update(c) {
      ctx = c;
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      const hours = ctx.route?.sub === "week" ? 168 : 24;
      for (const [key, element, needs, config] of CARDS) {
        const there = !needs || !!ctx.hass?.states?.[needs];
        // The span is part of a card's config: another span is another card.
        if (live[key] && (!there || (key === "chart" && live[key].hours !== hours))) drop(key);
        if (!there) continue;
        if (live[key]) { live[key].card.update(ctx.hass); continue; }
        // In the cards' order, whichever comes later.
        const parent = root.querySelector(place[key]);
        const after = [...parent.children].find((el) => CARDS.findIndex(([k]) => k === el.dataset.card) > CARDS.findIndex(([k]) => k === key));
        parent.insertBefore(slots[key], after ?? null);
        live[key] = { hours, card: mountHosted(slots[key], `custom:${element}`, key === "chart" ? { ...config, hours } : config, ctx.hass,
          { empty: key === "chart" ? ctx.t("ng.energy.missing") : "", ...waiting() }) };
      }
    }
    update(ctx);
    return { update, destroy() { for (const key of Object.keys(live)) drop(key); host.replaceChildren(); } };
}

export const ENERGY_DETAILS = {
  available: (ctx) => ENERGY.available(ctx) && ctx?.settings?.energy_details === true,
  title: (ctx) => ctx.t("ng.rail.energy_details"),
  sentence: ENERGY.sentence,
  switch: SPANS,
  mount(host, ctx) {
    const view = details(host, ctx);
    return { update(c) { ctx = c; view.update(c); }, onHass(h) { view.update({ ...ctx, hass: h }); }, destroy: view.destroy, entities: [MAIN] };
  },
};

// Ambient's screen: the same card as the page, so that the advice is there too; a tap opens the page, as on every screen.
export const AMBIENT_ENERGY = {
  available: ENERGY.available,
  title: ENERGY.title,
  mount(host, ctx) {
    host.innerHTML = `<style>.aen { height: 100%; --energy-glow: 1; } .aen > * { height: 100%; }</style><div class="aen" data-go="energy"></div>`;
    const card = mountHosted(host.querySelector(".aen"), "custom:energy-now-card", {}, ctx.hass, { empty: ctx.t("ng.energy.missing"), ...waiting() });
    return { update(c) { ctx = c; card.update(c.hass); }, onHass(h) { card.update(h); }, destroy() { card.destroy(); host.replaceChildren(); }, entities: [MAIN] };
  },
};

registerPage("energy", ENERGY);
registerPage("energy_details", ENERGY_DETAILS);
registerPage("ambient-energy", AMBIENT_ENERGY);
