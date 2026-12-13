// Climate (`climate`): the Temperature chart on the left (the rooms as series, the outside in its
// band below, 24 h or 7 days by the header's switch), under it Outside (feels like, humidity, wind,
// pressure, the frost sentence) and Humidity (the comfortable 30–50 % band); on the right the Rooms
// with each room now and its week's range. Portrait stacks the Rooms under the rest. One view.
//
// The rooms are the settings page's widgets (climate-data.js, through cards/lib/climate-widgets.js)
// while they hold a temperature, else the card config's climate rooms. The page exists only with a
// room with a temperature in the config; the widgets follow the helper, rebuilt when the set changes.
import { registerPage } from "../shell/pages.js";
import { value, numberOf } from "../widgets/base.js";
import { climateRooms } from "../widgets/climate-data.js";
import * as chart from "../widgets/climate-chart.js";
import * as list from "../widgets/rooms-list.js";
import * as outsideDetail from "../widgets/outside-detail.js";
import * as humidity from "../widgets/humidity-band.js";

const CSS = `
.clim { height: 100%; display: grid; grid-template-columns: minmax(0, 1fr) 296px; gap: var(--gap); min-height: 0; }
.clim .ccol { display: flex; flex-direction: column; gap: var(--gap); min-height: 0; min-width: 0; }
.clim .cchart { flex: 1 1 auto; min-height: 0; }
/* At least 196 px, taller when a card needs it (Outside's facts on two lines and its frost sentence): the chart gives way. */
.clim .cpair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--gap); min-height: 196px; flex: none; }
.clim .cpair.one { grid-template-columns: minmax(0, 1fr); }
.clim .cpair:empty { display: none; }
.clim .crooms { min-height: 0; }
.clim[data-orient="portrait"] { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
`;

// The page exists with at least one room with a temperature in the card config.
export const available = (ctx) => (ctx?.config?.climate?.rooms ?? []).some((r) => r?.temperature);

const climateOf = (ctx) => ctx.config?.climate ?? {};
const roomsOf = (ctx) => climateRooms(climateOf(ctx), ctx.hass?.states);
// What decides the widgets: the rooms and their sensors (the helper's entries change them).
const signature = (rooms) => JSON.stringify(rooms.map((r) => [r.name, r.temperature, r.humidity]));

function outsideNow(ctx) {
  const o = climateOf(ctx).outside;
  if (o?.temperature) return numberOf(ctx.state(o.temperature));
  const w = ctx.config?.weather ? ctx.state(ctx.config.weather) : null;
  return w?.available && Number.isFinite(Number(w.attrs.temperature)) ? Number(w.attrs.temperature) : null;
}

// "Inside 21.7° on average, outside −0.3°": the mean of the rooms now.
function sentence(ctx) {
  const rooms = roomsOf(ctx);
  const vs = rooms.map((r) => numberOf(ctx.state(r.temperature))).filter((v) => v != null);
  if (!vs.length) return "";
  const inside = `${value(vs.reduce((s, v) => s + v, 0) / vs.length, 1)}°`;
  const out = outsideNow(ctx);
  return out == null ? ctx.t("ng.climate.sentence_inside", { inside }) : ctx.t("ng.climate.sentence", { inside, outside: `${value(out, 1)}°` });
}

export const CLIMATE = {
  available,
  title: (ctx) => ctx.t("ng.rail.climate"),
  sentence,
  switch: (ctx) => [{ sub: "day", label: ctx.t("ng.climate.day") }, { sub: "week", label: ctx.t("ng.climate.week") }],

  mount(host, ctx, { widget }) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "clim";
    host.append(style, root);
    let mounted = [];
    let shown = null;

    function build() {
      for (const w of mounted) w.destroy?.();
      mounted = [];
      root.replaceChildren();
      const climate = climateOf(ctx);
      const rooms = roomsOf(ctx);
      shown = signature(rooms);
      const weather = ctx.config?.weather ?? null;
      const outside = climate.outside ?? null;
      const div = (cls, parent = root) => { const d = document.createElement("div"); d.className = cls; parent.append(d); return d; };
      const col = div("ccol");
      const chartHost = div("cchart", col);
      const pair = div("cpair", col);
      const roomsHost = div("crooms");
      mounted.push(widget(chart, chartHost, { rooms, outside }));
      const withOutside = !!(weather || outside?.temperature);
      const withHumidity = rooms.some((r) => r.humidity);
      if (withOutside) mounted.push(widget(outsideDetail, div("cout", pair), { weather, outside, pressure: climate.pressure }));
      if (withHumidity) mounted.push(widget(humidity, div("chum", pair), { rooms }));
      pair.classList.toggle("one", withOutside !== withHumidity);
      // The rooms only: the outside is the Outside card's (outside passes for the shared week's series).
      mounted.push(widget(list, roomsHost, { rooms, outside }));
    }

    function update(c) {
      ctx = c;
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      if (signature(roomsOf(ctx)) !== shown) build();
    }

    root.dataset.orient = ctx.size?.orientation ?? "landscape";
    build();
    const climate = climateOf(ctx);
    // The helpers that choose the rooms, and what the header's sentence reads.
    const entities = [climate.widgets?.entity, climate.widgets?.slots, ctx.config?.weather, climate.outside?.temperature,
      ...(climate.rooms ?? []).map((r) => r?.temperature)].filter(Boolean);
    return {
      update,
      destroy() { for (const w of mounted) w.destroy?.(); mounted = []; host.replaceChildren(); },
      get entities() { return [...new Set([...entities, ...roomsOf(ctx).map((r) => r.temperature)])]; },
    };
  },
};

registerPage("climate", CLIMATE);
