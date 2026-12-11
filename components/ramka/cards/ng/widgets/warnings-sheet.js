// The weather warnings sheet (`warnings`), which the weather notices and the legacy weather
// attention item open (SPEC-078): the wind level's line first while it is strong or gale, then every
// official warning, most severe first, each in its level's colour with its end. It reads the weather
// component's entities only (cards/lib/weather-warnings.js), so it works in hub and legacy mode alike,
// also in a home without the `warnings` input. The feed's texts are escaped.
import { esc } from "./base.js";
import { registerSheet } from "../shell/sheets.js";
import { mdiIcon } from "../shell/icons.js";
import { WARNINGS, WIND_LEVEL, WIND_COLOURS, WIND_ICON, warningsOf, warningSubject, untilText, colourOf, iconOf, windText, windLevel }
  from "../../lib/weather-warnings.js";

const line = (kind, colour, mdi, text, end) =>
  `<div class="wl" data-kind="${kind}"><div class="chip lv" style="--c: ${esc(colour)}">${mdiIcon(mdi)}</div>`
  + `<div class="tx"><b>${esc(text)}</b>${end ? `<span class="tm">${esc(end)}</span>` : ""}</div></div>`;

export function warningsHtml(ctx, now = new Date()) {
  const hass = ctx.hass;
  const level = windLevel(hass);
  const wind = WIND_COLOURS[level] ? line("wind", WIND_COLOURS[level], WIND_ICON, windText(hass, "strong"), null) : "";
  return wind + warningsOf(hass).map((w) => line("warning", colourOf(w), iconOf(w), warningSubject(hass, w), untilText(hass, w.expires, now))).join("");
}

export const WARNINGS_SHEET = {
  title: (ctx) => ctx.t("ng.attention.warnings_title"),
  sub: (ctx) => {
    const count = warningsOf(ctx.hass).length;
    return count ? ctx.t("ng.attention.warnings_sub", { count }) : "";
  },
  mount(host, ctx) {
    const draw = (c) => { ctx = c; host.innerHTML = warningsHtml(ctx); };
    draw(ctx);
    return { update: draw, destroy() { host.replaceChildren(); }, entities: [WARNINGS, WIND_LEVEL] };
  },
};

registerSheet("warnings", WARNINGS_SHEET);
