// Energy (`energy`, SPEC-100): from the whole to the detail. It opens on the picture of what flows where
// now, whether electricity is cheap and when to run the washing (energy-now-card); a tap on it, or the
// header's switch, leads to the details: the advice with its reasons, the cost by day, what the home used
// over 24 h or 7 days by source, the day's counters and the battery. What feeds the home now is the
// picture's. On a screen too short for all of it the details scroll.
//
// A home with a second meter, between it and its own sources, has one more: both meters side by side
// (`sources`, energy-meters-card), there while the component's sensor.energy_meters is. A home that asks for
// it (input installation_diagram, SPEC-102) has its wiring as a diagram (`installation`),
// and with energy_devices (SPEC-104) the devices that use the most (`devices`, energy-devices-card), which `rooms` opens on the rooms (SPEC-117). A home whose
// energy inputs name a solar forecast has what the sun should give (`forecast`, SPEC-107, energy-forecast-card),
// and one whose inputs name its tariffs whether the present one pays (`tariff`, SPEC-116, energy-tariff-card).
//
// `energy_details` is the same details as a page of their own in the rail, for a home whose screen asks for
// it (Settings, helper energy_details; off at first). Ambient shows the page's first screen as it is.
//
// A device tapped in a card (its event domosenso-device) opens its window on the tab Energy (widgets/device-sheet.js).
//
// The page hosts the cards as it hosts the floor plan (shell/hosted.js) and works nothing out: the
// readings are the component's entities. Without the component it shows one empty line. The advice and
// the cost are there where the home has a price, the battery where it has one.
import { registerPage } from "../shell/pages.js";
import { mountHosted } from "../shell/hosted.js";
import { fullScreen } from "../shell/zoom.js";
import { formatDate } from "../../lib/i18n.js";
import { openDevice } from "../widgets/device-sheet.js";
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
.enp .einst, .enp .edev { flex: 1 1 0; min-height: 0; }
.enp .einst { position: relative; }
.enp .efor { flex: 1 0 auto; min-width: 0; display: grid; }
.enp .emeters { flex: 1 0 auto; min-width: 0; display: grid; }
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

const hasForecast = (ctx) => !!ctx.hass?.states?.["sensor.energy_solar_forecast"];
const hasTariff = (ctx) => !!ctx.hass?.states?.["sensor.energy_tariffs"];
const hasInstallation = (ctx) => !!ctx.config?.installation_page && !!ctx.hass?.states?.["sensor.installation_diagram"];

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
  switch: (ctx) => [{ sub: "now", label: ctx.t("ng.energy.now") }, ...(hasMeters(ctx) ? [{ sub: "sources", label: ctx.t("ng.energy.sources") }] : []),
    ...(hasForecast(ctx) ? [{ sub: "forecast", label: ctx.t("ng.energy.forecast") }] : []),
    ...(hasTariff(ctx) ? [{ sub: "tariff", label: ctx.t("ng.energy.tariff") }] : []),
    ...(hasInstallation(ctx) ? [{ sub: "installation", label: ctx.t("ng.energy.installation") }] : []),
    ...(hasDevices(ctx) ? [{ sub: "devices", label: ctx.t("ng.energy.devices"), ...(ctx.route?.sub === "rooms" && { on: true }) }] : []), ...SPANS(ctx)],

  mount(host, ctx) {
    let shown = null, view = null;
    const onDevice = (e) => { if (openDevice(ctx, e.detail, "energy")) e.preventDefault(); };
    host.addEventListener("domosenso-device", onDevice);
    function update(c) {
      ctx = c;
      const sub = ctx.route?.sub;
      const next = ["day", "week"].includes(sub) ? details : sub === "sources" && hasMeters(ctx) ? meters : sub === "forecast" && hasForecast(ctx) ? forecast : sub === "tariff" && hasTariff(ctx) ? tariff : sub === "installation" && hasInstallation(ctx) ? installation
        : sub === "devices" && hasDevices(ctx) ? devices : sub === "rooms" && hasDevices(ctx) ? rooms : picture;
      if (view && next === shown) { view.update(ctx); return; }
      view?.destroy();
      shown = next;
      view = next(host, ctx);
    }
    update(ctx);
    return { update, onHass(h) { view.update({ ...ctx, hass: h }); }, destroy() { host.removeEventListener("domosenso-device", onDevice); view.destroy(); }, entities: [MAIN] };
  },
};

const hasMeters = (ctx) => !!ctx.hass?.states?.["sensor.energy_meters"];
const hasDevices = (ctx) => !!ctx.config?.devices_page;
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

// The two meters. They keep their own height where the screen is too short, and the page scrolls.
function meters(host, ctx) {
  host.innerHTML = `<style>${CSS}</style><div class="enp"><div class="emeters" data-card="meters"></div></div>`;
  const card = mountHosted(host.querySelector(".emeters"), "custom:energy-meters-card", {}, ctx.hass, { empty: ctx.t("ng.energy.missing"), ...waiting() });
  return { update(c) { ctx = c; card.update(c.hass); }, destroy() { card.destroy(); host.replaceChildren(); } };
}

// What the sun should give. As the meters, it keeps its own height where the screen is too short.
function forecast(host, ctx) {
  host.innerHTML = `<style>${CSS}</style><div class="enp"><div class="efor" data-card="forecast"></div></div>`;
  const card = mountHosted(host.querySelector(".efor"), "custom:energy-forecast-card", {}, ctx.hass, { empty: ctx.t("ng.energy.missing"), ...waiting() });
  return { update(c) { ctx = c; card.update(c.hass); }, destroy() { card.destroy(); host.replaceChildren(); } };
}

// Does the home's tariff pay (SPEC-116). It is taller than a short screen, so the page scrolls.
function tariff(host, ctx) {
  host.innerHTML = `<style>${CSS}</style><div class="enp"><div class="efor" data-card="tariff"></div></div>`;
  const card = mountHosted(host.querySelector(".efor"), "custom:energy-tariff-card", {}, ctx.hass, { empty: ctx.t("ng.energy.missing"), ...waiting() });
  return { update(c) { ctx = c; card.update(c.hass); }, destroy() { card.destroy(); host.replaceChildren(); } };
}

// The home's wiring; it fills the page and scrolls sideways in itself where the screen is narrow. A phone has it over the whole screen too.
function installation(host, ctx) {
  host.innerHTML = `<style>${CSS}</style><div class="enp"><div class="einst" data-card="installation"></div></div>`;
  const slot = host.querySelector(".einst");
  const make = (el) => mountHosted(el, "custom:installation-diagram-card", {}, ctx.hass, { empty: ctx.t("ng.energy.missing"), ...waiting() });
  const card = make(slot), whole = fullScreen(slot, ctx, { title: ctx.t("ng.energy.installation"), mount: make,
    detail: (el) => el.querySelector("installation-diagram-card")?.shadowRoot?.querySelector(".panel") });
  return { update(c) { ctx = c; card.update(c.hass); whole.update(c); }, destroy() { whole.destroy(); card.destroy(); host.replaceChildren(); } };
}

// The devices that use the most, or by room (the card's own switch leads from one to the other); the list scrolls in the card.
const devices = (host, ctx) => usage(host, ctx, {}), rooms = (host, ctx) => usage(host, ctx, { view: "rooms" });
function usage(host, ctx, config) {
  host.innerHTML = `<style>${CSS}</style><div class="enp"><div class="edev" data-card="devices"></div></div>`;
  const card = mountHosted(host.querySelector(".edev"), "custom:energy-devices-card", config, ctx.hass, { empty: ctx.t("ng.energy.missing"), ...waiting() });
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

// The wiring and the forecast across the room (SPEC-111): the page's cards, which take no touch here, so that a swipe turns
// the screens and a tap opens that view of the page.
const ambientView = (sub, card, there, config = {}) => ({
  available: (ctx) => ENERGY.available(ctx) && there(ctx),
  title: (ctx) => ctx.t(`ng.energy.${sub}`),
  mount(host, ctx) {
    host.innerHTML = `<style>.aev { height: 100%; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); overflow: hidden; cursor: pointer; } .aev > * { min-width: 0; min-height: 0; height: 100%; pointer-events: none; }</style><div class="aev" data-go="energy" data-sub="${sub}"></div>`;
    const it = mountHosted(host.querySelector(".aev"), `custom:${card}`, config, ctx.hass, { empty: ctx.t("ng.energy.missing"), ...waiting() });
    return { update(c) { it.update(c.hass); }, onHass(h) { it.update(h); }, destroy() { it.destroy(); host.replaceChildren(); }, entities: [MAIN] };
  },
});
export const AMBIENT_INSTALLATION = ambientView("installation", "installation-diagram-card", hasInstallation, { far: true });
export const AMBIENT_FORECAST = ambientView("forecast", "energy-forecast-card", hasForecast, { far: true });

registerPage("energy", ENERGY);
registerPage("energy_details", ENERGY_DETAILS);
registerPage("ambient-energy", AMBIENT_ENERGY);
registerPage("ambient-energy_installation", AMBIENT_INSTALLATION);
registerPage("ambient-energy_forecast", AMBIENT_FORECAST);
