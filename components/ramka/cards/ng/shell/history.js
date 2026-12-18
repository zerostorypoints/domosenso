// One read per period selection. Keep an expanded record open across unrelated HA updates.
import { DAY, readSends } from "../../lib/send-history.js";
import { formatDate } from "../../lib/i18n.js";
import { esc } from "../widgets/base.js";

export function sendHistory(ctx, days, result) {
  const t = (key, args) => esc(ctx.t(`ng.attention.${key}`, args));
  const date = (at) => esc(formatDate(ctx.hass, new Date(at), {day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"}));
  const entity = ctx.hass.states[ctx.config.notice_send];
  const start = Date.parse(entity?.attributes?.coverage_start);
  const message = (key) => `<p role="status">${t(key)}</p>`;
  if (!Number.isFinite(start) || ["unavailable", "unknown"].includes(entity.state)) return message("no_sensor");
  const buttons = [[1,"day"], [7,"week"]].map(([n,key]) =>
    `<button class="btn" data-days="${n}" aria-pressed="${days === n}">${t(key)}</button>`).join("");
  const head = `<div class="period">${buttons}</div><p class="pt">${t("scope",{date: date(start)})}</p>`;
  if (!result) return head + message("loading");
  if (result.error) return head + message("no_access");
  const last = entity.attributes.record;
  const gap = Date.parse(last?.at) >= result.from && !result.rows.some(r => r.attempt === last.attempt && r.stage === last.stage);
  const lines = result.rows.map(r => {
    const stage = (at, key) => at ? `<p>${date(at)} · ${t(key)}</p>` : "";
    return `<details class="send"><summary><b>${t(r.topic, {count:r.count})}</b> · ${t(r.channel)}`
      + `<span>${date(r.at)} · ${t(r.returned ? "returned" : "unknown_result")}</span></summary>`
      + stage(r.started, "attempt") + stage(r.returned, "returned") + "</details>";
  }).join("");
  return head + (gap ? message("gap") : "") + (lines || (gap ? "" : message("empty"))) + (result.truncated ? message("limited") : "");
}

export async function loadHistory(ctx, days) {
  const to = Date.now(), from = to - days * DAY;
  const id = ctx.config.notice_send;
  if (!ctx.hass.states[id]?.attributes?.coverage_start) return {error: true};
  try { return {from, ...await readSends(ctx.hass, id, from, to)}; }
  catch { return {error: true}; }
}
