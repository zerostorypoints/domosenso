// Where the home's electricity comes from: what it used by source over a day or a week with a band of
// the main source, the day's counters, the split now, and the battery.
//
//   type: custom:energy-flow-card
//   hours: 24            # or 168
//   parts: [chart, today, now, battery]   # default all; a part the home has nothing for is left out
//
// Each part is a surface of its own, one under the other. A host that gives the card a height sets
// --energy-part-min to 0px, and the chart or the battery fills what is left.
import { esc, themed } from "./lib/base.js";
import { battery, now, today } from "./lib/cards-side.js";
import * as chart from "./lib/chart-flow.js";
import { define } from "./lib/context.js";
import { flowOf } from "./lib/data.js";

const PARTS = {
  chart: { module: chart, has: () => true },
  today: { module: today, has: (flow) => Object.keys(flow.today).length > 0 },
  now: { module: now, has: () => true },
  battery: { module: battery, has: (flow) => !!flow.battery },
};
const READS = [...["home", "solar", "battery", "grid"].map((k) => `sensor.energy_${k}_power`), "sensor.energy_battery_level",
  ...["used", "solar", "bought", "sold"].map((k) => `sensor.energy_${k}_today`)];

const CSS = themed(`
:host { display: flex; flex-direction: column; gap: var(--gap); min-width: 0; min-height: 0; box-sizing: border-box; }
.part { flex: none; min-width: 0; }
.part[data-part="chart"] { flex: 1 1 auto; min-height: var(--energy-part-min, 260px); }
.part[data-part="battery"] { flex: 1 1 0; min-height: var(--energy-part-min, 170px); }
.empty { padding: 18px 20px; border-radius: var(--r-grid); background: var(--card-bg); color: var(--muted); font: var(--t-body) var(--font); }
`);

const content = {
  mount(host, ctx) {
    const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    let shown = null, mounted = [], before = {};

    function update(c) {
      const flow = flowOf(c.hass);
      // A sensor that is unavailable for a moment names no source; what it named still holds.
      if (flow) flow.before = before = { ...before, ...flow.before };
      const next = { ...c, flow };
      const parts = flow ? c.config.parts.filter((p) => PARTS[p].has(flow)) : [];
      const key = JSON.stringify([parts, flow && { ...flow, before: null }]);
      if (key === shown) { for (const m of mounted) m.update(next); return; }
      clear();
      shown = key;
      root.innerHTML = `<style>${CSS}</style>${flow ? "" : `<div class="empty">${esc(c.t("card.flow.missing"))}</div>`}`;
      mounted = parts.map((p) => {
        const part = document.createElement("div");
        part.className = "part";
        part.dataset.part = p;
        root.append(part);
        return PARTS[p].module.mount(part, next);
      });
    }
    function clear() {
      for (const m of mounted) m.destroy();
      mounted = [];
      shown = null;
      root.replaceChildren();
    }
    update(ctx);
    return { update, destroy: clear };
  },
};

function config(c) {
  const { hours = 24, parts = Object.keys(PARTS) } = c;
  if (hours !== 24 && hours !== 168) throw new Error("energy-flow-card: hours must be 24 or 168");
  if (!Array.isArray(parts) || !parts.length || parts.some((p) => !Object.hasOwn(PARTS, p))) {
    throw new Error(`energy-flow-card: parts must be a list of ${Object.keys(PARTS).join(", ")}`);
  }
  return { ...c, hours, parts };
}

define("energy-flow-card", { reads: READS, content, config, size: 8, description: "Which source feeds the home, now and over time" });
