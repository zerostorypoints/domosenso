// Ambient's Climate screen (`ambient-climate`, the rotation's `climate`): built to be read from across
// the room. The rooms' temperatures as large tiles in the config's order (the value, the room's name,
// its humidity as one line), at most four and "+N" for the rest; the outside its own tile (the value
// and the condition). No charts: the Dashboard's Climate page has them, and a tap opens it.
// Landscape: the rooms two by two, the outside beside them; portrait: the outside on top.
import { registerPage } from "../shell/pages.js";
import { esc, value, numberOf, roomName } from "../widgets/base.js";
import { isOutside } from "../widgets/climate-data.js";
import { sensorRooms } from "./ambient-cards.js";
import { CLIMATE } from "./climate.js";

export const MAX_ROOMS = 4;

const CSS = `
.asc { height: 100%; min-height: 0; display: grid; gap: var(--gap); grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); cursor: pointer; }
.asc[data-orient="portrait"] { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 0.7fr) minmax(0, 2fr); }
.asc[data-orient="portrait"] .asc-out { order: -1; }
.asc-rooms { display: grid; gap: var(--gap); grid-template-columns: repeat(var(--cols, 2), minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); min-width: 0; min-height: 0; }
.asc-tile { position: relative; display: flex; flex-direction: column; justify-content: space-between; gap: 8px; min-width: 0; min-height: 0; overflow: hidden;
  padding: 22px 26px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); color: var(--text); font-family: var(--font); }
.asc-tile .n { font-size: var(--t-scr-name); line-height: 1.2; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-right: 48px; }
.asc-tile .v { font-size: var(--v-scr-temp); font-weight: 250; letter-spacing: -0.045em; line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.asc-tile .h { font-size: var(--t-scr-line); line-height: 1.25; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-height: 1.25em; }
.asc-out { justify-content: center; gap: 18px; }
.asc-out .n { color: var(--out); }
.asc-more { position: absolute; top: 22px; right: 24px; font-size: var(--t-scr-line); line-height: 1.2; color: var(--faint); }
`;

const climateOf = (ctx) => ctx.config?.climate ?? {};
// The rooms with a temperature, in the config's order, never the outside.
export const screenRooms = (ctx) =>
  sensorRooms(ctx.config).filter((r) => r.temperature && !isOutside(r, climateOf(ctx).outside));

// The outside now: its sensor, else the weather service's temperature; the weather's condition.
function outsideOf(ctx) {
  const o = climateOf(ctx).outside;
  const w = ctx.config?.weather ? ctx.state(ctx.config.weather) : null;
  const t = o?.temperature ? numberOf(ctx.state(o.temperature))
    : w?.available && Number.isFinite(Number(w.attrs.temperature)) ? Number(w.attrs.temperature) : null;
  let condition = "";
  if (w?.available) {
    const key = `ng.ambient.condition.${w.value}`;
    condition = ctx.t(key) === key ? w.value : ctx.t(key);
  }
  return { t, condition, has: !!(o?.temperature || ctx.config?.weather) };
}

const tile = (cls, name) => `<div class="asc-tile ${cls}"><span class="n">${esc(name)}</span><span class="v"></span><span class="h"></span></div>`;

export const AMBIENT_CLIMATE = {
  available: (ctx) => screenRooms(ctx).length > 0,
  title: (ctx) => ctx.t("ng.rail.climate"),
  sentence: (ctx) => CLIMATE.sentence(ctx),
  mount(host, ctx) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "asc";
    root.dataset.go = "climate";
    host.append(style, root);
    const all = screenRooms(ctx);
    const rooms = all.slice(0, MAX_ROOMS);
    const more = all.length - rooms.length;
    const out = outsideOf(ctx);
    root.innerHTML = `<div class="asc-rooms" style="--cols: ${rooms.length > 2 ? 2 : rooms.length}">${rooms.map((r) => tile("asc-room", roomName(r))).join("")}</div>`
      + (out.has ? tile("asc-out", ctx.t("ng.ambient.outside")) : "");
    if (more > 0) root.querySelectorAll(".asc-room")[rooms.length - 1].insertAdjacentHTML("beforeend", `<span class="asc-more">+${more}</span>`);
    const tiles = [...root.querySelectorAll(".asc-room")];

    function update(c) {
      ctx = c;
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      rooms.forEach((r, i) => {
        const t = numberOf(ctx.state(r.temperature));
        const h = r.humidity ? numberOf(ctx.state(r.humidity)) : null;
        tiles[i].querySelector(".v").textContent = t == null ? "—" : `${value(t, 1)}°`;
        tiles[i].querySelector(".h").textContent = h == null ? "" : ctx.t("ng.ambient.humidity_line", { value: `${value(h, 0)} %` });
      });
      const o = root.querySelector(".asc-out");
      if (o) {
        const now = outsideOf(ctx);
        o.querySelector(".v").textContent = now.t == null ? "—" : `${value(now.t, 1)}°`;
        o.querySelector(".h").textContent = now.condition;
      }
    }

    update(ctx);
    const o = climateOf(ctx).outside;
    return {
      update,
      destroy() { host.replaceChildren(); },
      entities: [...rooms.flatMap((r) => [r.temperature, r.humidity]), o?.temperature, ctx.config?.weather].filter(Boolean),
    };
  },
};

registerPage("ambient-climate", AMBIENT_CLIMATE);
