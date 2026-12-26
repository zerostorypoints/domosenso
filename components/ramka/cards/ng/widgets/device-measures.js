// The aspect "measures" of a device's window: what it measures that is not electricity. In a home without the card of the
// component energy its electrical readings are listed here too, else they would be nowhere.
import { esc } from "./base.js";
import { morph } from "./morph.js";

const ELECTRIC = [["power", "rate"], ["voltage", "voltage"], ["current", "current"], ["energy", "stat"]];
export const energyCard = () => !!globalThis.customElements?.get("energy-device-card");

const CSS = `
.dvm button { width: 100%; min-height: 52px; padding: 8px 0; border: 0; border-top: 1px solid var(--line); background: none; color: var(--text); font: inherit; font-size: var(--t-lead); text-align: left; display: flex; align-items: center; gap: 14px; cursor: pointer; }
.dvm button:first-child { border-top: 0; }
.dvm button:focus-visible { outline: 2px solid var(--tungsten); outline-offset: -2px; border-radius: var(--r-ctl); }
.dvm .k { min-width: 0; color: var(--muted); overflow-wrap: anywhere; }
.dvm .v { flex: 1; min-width: 0; text-align: right; font-variant-numeric: tabular-nums; }
`;

const rowsOf = (ctx, d) => [...(energyCard() ? [] : ELECTRIC.filter(([, key]) => d[key] && ctx.state(d[key]).available).map(([role, key]) => ({ role, entity: d[key], name: null }))), ...d.others];
const word = (ctx, id) => { const s = ctx.hass.states[id]; if (!s) return "—"; return typeof ctx.hass.formatEntityState === "function" ? ctx.hass.formatEntityState(s) : [s.state, s.attributes?.unit_of_measurement].filter(Boolean).join(" "); };

export const measures = {
  id: "measures",
  there: (ctx, d) => rowsOf(ctx, d).length > 0,
  entities: (ctx, d) => rowsOf(ctx, d).map((r) => r.entity),
  mount(host, ctx, getDevice) {
    host.innerHTML = `<style>${CSS}</style><div class="dvm"></div>`;
    const draw = () => morph(host.lastElementChild, rowsOf(ctx, getDevice()).map((r) => `<button type="button" data-entity="${esc(r.entity)}"><span class="k">${esc(r.name ?? ctx.t(`ng.appliances.sheet.reading.${r.role}`))}</span><span class="v">${esc(word(ctx, r.entity))}</span></button>`).join(""));
    draw();
    return { update(c) { ctx = c; draw(); }, destroy() { host.replaceChildren(); }, get entities() { return rowsOf(ctx, getDevice()).map((r) => r.entity); } };
  },
};
