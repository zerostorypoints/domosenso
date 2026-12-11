// The weather warnings sheet (`warnings`), which the weather notices and the legacy weather
// attention item open (SPEC-078): the wind level's line first while it is strong or gale, then every
// official warning, most severe first, each in its level's colour with its end. It reads the weather
// component's entities only (cards/lib/weather-warnings.js), so it works in hub and legacy mode alike,
// also in a home without the `warnings` input. In hub mode, with neither a wind line nor a warning
// (the weather producer still holds its notice 15 minutes after the cause ended), the hub's weather
// notices are its lines: title and body. The feed's and the hub's texts are escaped.
import { esc } from "./base.js";
import { registerSheet } from "../shell/sheets.js";
import { mdiIcon } from "../shell/icons.js";
import { centreParts } from "../core/notices.js";
import { WARNINGS, WIND_LEVEL, WIND_COLOURS, WIND_ICON, warningsOf, warningSubject, untilText, colourOf, iconOf, windText, windLevel }
  from "../../lib/weather-warnings.js";

const line = (kind, colour, mdi, text, end) =>
  `<div class="wl" data-kind="${kind}"><div class="chip lv" style="--c: ${esc(colour)}">${mdiIcon(mdi)}</div>`
  + `<div class="tx"><b>${esc(text)}</b>${end ? `<span class="tm">${esc(end)}</span>` : ""}</div></div>`;

export function warningsHtml(ctx, now = new Date()) {
  const hass = ctx.hass;
  const level = windLevel(hass);
  const wind = WIND_COLOURS[level] ? line("wind", WIND_COLOURS[level], WIND_ICON, windText(hass, "strong"), null) : "";
  const html = wind + warningsOf(hass).map((w) => line("warning", colourOf(w), iconOf(w), warningSubject(hass, w), untilText(hass, w.expires, now))).join("");
  return html || heldHtml(ctx);
}

// The hub's weather notices (any part), each its title and body: what the sheet says during the hold.
function heldHtml(ctx) {
  const { active, quiet, hidden } = centreParts(ctx);
  return [...active, ...quiet, ...hidden].filter((i) => String(i.notice?.kind ?? "").startsWith("weather.")).map((i) =>
    `<div class="wl" data-kind="notice"><div class="chip">${mdiIcon(i.icon)}</div>`
    + `<div class="tx"><b>${esc(i.title)}</b>${i.body ? `<span class="bd">${esc(i.body)}</span>` : ""}</div></div>`).join("");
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
    return { update: draw, destroy() { host.replaceChildren(); }, entities: [WARNINGS, WIND_LEVEL, ctx.config?.notices].filter(Boolean) };
  },
};

registerSheet("warnings", WARNINGS_SHEET);
