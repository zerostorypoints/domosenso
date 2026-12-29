// The aspect "print" of a 3D printer's window (SPEC-121): the job's name, the stage in the printer's own words, and the way to the print
// history (cards/lib/printer.js). How far it is stands above, among the device's numbers.
import { openPrinter } from "../../lib/printer.js";
import { printerItem } from "./appliance-data.js";
import { esc } from "./base.js";
import { morph } from "./morph.js";

const CSS = `
.dvp .rw { min-height: 52px; padding: 8px 0; border-top: 1px solid var(--line); font-size: var(--t-lead); display: flex; align-items: center; gap: 14px; }
.dvp .rw:first-child { border-top: 0; }
.dvp .k { flex: none; color: var(--muted); }
.dvp .v { flex: 1; min-width: 0; text-align: right; overflow-wrap: anywhere; }
.dvp button { min-height: var(--h-ctl); margin-top: 16px; padding: 8px 20px; border: 0; border-radius: var(--r-ctl); background: var(--chip); color: var(--text); font: inherit; font-size: var(--t-body); cursor: pointer; }
.dvp button:focus-visible { outline: 2px solid var(--tungsten); outline-offset: 2px; }
`;

// What the inputs name has its row, with a dash while nobody says it.
function rowsOf(ctx, m) {
  const phase = m.state === "running" && m.phase ? ctx.t(`ng.appliances.phase.${m.phase}`) : null;
  return [["job", m.print.task, m.printer.task], ["stage", m.print.stage ?? phase, m.printer.stage]].filter(([, value, id]) => id || value).map(([key, value]) => [key, value ?? "—"]);
}
const entitiesOf = (m) => [...new Set(Object.values(m.printer))];

export const print = {
  id: "print",
  there: (ctx, d) => !!d.machine?.printer,
  // Home Assistant's charts: what has a course, not the job's name.
  entities: (ctx, d) => ["entity", "progress", "layer"].map((role) => d.machine.printer[role]).filter(Boolean),
  mount(host, ctx, getDevice) {
    host.innerHTML = `<style>${CSS}</style><div class="dvp"><div></div><button type="button" data-history></button></div>`;
    const rows = host.querySelector(".dvp > div"), button = host.querySelector("button");
    let dialog = null;
    const draw = () => {
      button.textContent = ctx.t("card.printer.history");
      morph(rows, rowsOf(ctx, getDevice().machine).map(([key, value]) => `<div class="rw"><span class="k">${esc(ctx.t(`ng.appliances.print.${key}`))}</span><span class="v">${esc(value)}</span></div>`).join(""));
    };
    button.addEventListener("click", () => {
      if (dialog) return;
      dialog = openPrinter({ getHass: () => ctx.latest?.() ?? ctx.hass, item: printerItem(getDevice().machine), lang: ctx.config?.status?.lang, t: (_hass, key, vars) => ctx.t(key, vars), trigger: button,
        energy: ctx.config?.status?.energy, onClose: () => { dialog = null; } });
    });
    draw();
    return {
      update(c) { ctx = c; draw(); },
      destroy() { dialog?.close(false); dialog = null; host.replaceChildren(); },
      get entities() { return getDevice().machine?.printer ? entitiesOf(getDevice().machine) : []; },
    };
  },
};
