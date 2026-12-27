// Weather: the screen's full-screen views (SPEC-106: forecast, rain radar, clouds) as a page of the dashboard, one per
// sub. They are the ones Ambient shows, from the same `weather_widget`; a screen without it has no such page. Only the
// view on screen is mounted, so a map asks its service for nothing before it is opened.
import { registerPage } from "../shell/pages.js";
import { weatherLabel, weatherPage, weatherViews } from "../widgets/weather.js";

const viewOf = (ctx) => { const views = weatherViews(ctx.config); return views.includes(ctx.route?.sub) ? ctx.route.sub : views[0]; };

export const WEATHER = {
  available: (ctx) => weatherViews(ctx?.config).length > 0,
  title: (ctx) => ctx.t("ng.rail.weather"),
  sentence: (ctx) => ctx.config.weather_widget.city ?? "",
  // The first view is the weather itself, which the page's title says already: here it is the forecast.
  switch: (ctx) => { const views = weatherViews(ctx.config); return views.length > 1 ? views.map((sub) => ({ sub, label: ctx.t(sub === "weather" ? "ng.energy.forecast" : weatherLabel(sub)), on: sub === viewOf(ctx) })) : []; },

  mount(host, ctx) {
    let shown = null, view = null, slot = null;
    function update(c) {
      ctx = c;
      const next = viewOf(ctx);
      if (view && next === shown) { view.update?.(ctx); return; }
      view?.destroy();
      slot?.remove();
      slot = Object.assign(document.createElement("div"), { className: "wx-host" });
      slot.style.cssText = "height: 100%; min-height: 0;";
      host.append(slot);
      shown = next;
      view = weatherPage(ctx, next).mount(slot, ctx);
    }
    update(ctx);
    return { update, destroy() { view.destroy(); host.replaceChildren(); }, get entities() { return view.entities ?? []; } };
  },
};

registerPage("weather", WEATHER);
