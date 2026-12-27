// SPEC-106. The registry is shared by all cards. The selected location, images and
// forecast belong to one card, even when two screens share a browser session.
import { forecastPage } from "../pages/ambient-weather.js";
import { radarPage } from "../pages/ambient-radar.js";
import { registerPage } from "../shell/pages.js";

const titles = {
  weather: "ng.ambient.forecast.title",
  radar: "ng.ambient.forecast.radar",
  clouds: "ng.ambient.forecast.clouds",
};
const instances = new WeakMap();
export const weatherViews = config => config?.weather_widget ? config.weather_widget.views ?? ["weather"] : [];
export const weatherLabel = id => Object.hasOwn(titles, id) ? titles[id] : null;

// The view `id` of this screen's weather_widget: {title, views, mount}.
export function weatherPage(ctx, id) {
  const config = ctx.config, spec = config.weather_widget;
  if (!instances.has(config)) instances.set(config, new Map());
  const pages = instances.get(config);
  if (!pages.has(id)) {
    if (id === "weather") pages.set(id, forecastPage(spec));
    else {
      const { lat, lon, city, places, zoom, background, history, cloud_history } = spec;
      // Only load the layer actually on screen. Settings can remove either
      // stop from rotation without changing the configured views.
      const maps = radarPage({ lat, lon, city, places, zoom, history, cloudHistory: cloud_history,
        detail: background && { ...background, zoom, places }, layer: id });
      pages.set(id, id === "radar" ? maps.rain : maps.clouds);
    }
  }
  return pages.get(id);
}

for (const id of Object.keys(titles)) {
  registerPage("ambient-" + id, {
    available: ctx => weatherViews(ctx.config).includes(id),
    title: ctx => weatherPage(ctx, id).title(ctx),
    views: ctx => weatherPage(ctx, id).views?.() ?? 1,
    mount: (host, ctx) => weatherPage(ctx, id).mount(host, ctx),
  });
}
