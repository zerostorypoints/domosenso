// The Climate page's Humidity: the rooms' humidity now as one range, and a band from 20 to 60 %
// with the comfortable 30–50 % marked and a mark per room in its series colour (a value beyond
// the band sits at its end).
//
//   opts: { rooms: [{name, humidity, color}] }
import { attach, esc, header, value, numberOf } from "./base.js";

export const SCALE = [20, 60];
export const COMFORTABLE = [30, 50];

const CSS = `
.big { font-size: var(--v-m); font-weight: 300; letter-spacing: -0.035em; line-height: 1; margin-top: 14px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.big small { font-size: var(--v-xs); color: var(--muted); letter-spacing: 0; margin-left: 4px; }
.hband { position: relative; height: 10px; border-radius: 5px; background: var(--chip); margin: 30px 0 8px; }
.hband .ok { position: absolute; top: 0; bottom: 0; border-radius: 5px; background: color-mix(in oklab, var(--s3) 35%, transparent); }
.hband .mk { position: absolute; top: -6px; width: 4px; height: 22px; border-radius: 2px; }
.hband .mk[hidden] { display: none; }
.hband-l { display: flex; justify-content: space-between; gap: 8px; font-size: var(--t-cap); color: var(--faint); white-space: nowrap; }
`;

// Where a value sits on the band, 0 to 100 (%).
export const at = (v) => Math.max(0, Math.min(100, ((v - SCALE[0]) * 100) / (SCALE[1] - SCALE[0])));

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const rooms = (opts.rooms ?? []).filter((r) => r.humidity);
  const [lo, hi] = COMFORTABLE;
  body.innerHTML = `${header(ctx.t("ng.climate.humidity"), ctx.t("ng.climate.inside"), false)}<div class="big"></div>
    <div class="hband" aria-hidden="true"><div class="ok" style="left:${at(lo)}%;right:${100 - at(hi)}%"></div>${
      rooms.map((r) => `<div class="mk" style="background:${esc(r.color)}"></div>`).join("")}</div>
    <div class="hband-l"><span>${SCALE[0]} %</span><span>${esc(ctx.t("ng.climate.comfortable", { lo, hi }))}</span><span>${SCALE[1]} %</span></div>`;
  const marks = [...body.querySelectorAll(".mk")];

  function update(c) {
    ctx = c;
    const vs = rooms.map((r) => numberOf(ctx.state(r.humidity)));
    rooms.forEach((r, i) => {
      marks[i].hidden = vs[i] == null;
      if (vs[i] != null) marks[i].style.left = `calc(${at(vs[i]).toFixed(1)}% - 2px)`;
    });
    const known = vs.filter((v) => v != null).map((v) => Math.round(v));
    const min = Math.min(...known), max = Math.max(...known);
    body.querySelector(".big").innerHTML = !known.length ? "—"
      : `${min === max ? value(min, 0) : `${value(min, 0)}–${value(max, 0)}`}<small>%</small>`;
  }

  update(ctx);
  return {
    update,
    destroy() { body.remove(); },
    entities: rooms.map((r) => r.humidity),
  };
}
