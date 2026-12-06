// Settings → Media (SPEC-068, DESIGN.md 10.1): the home's lyrics translator, a setting of the home.
// One drop-down row (4.7): None, then every ai_task entity Home Assistant has; under its name where
// the value comes from (chosen in Pocket, the home's default from Pocket's input `translation`, or
// none). Saved in the home store (lib/home-store.js media.translation, "none" for a person who
// switched the home's default off) by an administrator; for anyone else the row is read-only.
//
//   hasMediaSettings(ctx) -> boolean        the panel is offered (an ai_task entity or the input)
//   mediaSummary(ctx) -> string             the menu row's line
//   renderMediaSettings(ctx) -> element      updateMediaSettings(el, ctx)

import { pickRow } from "./area-settings.js";
import { reportError } from "./report.js";
import { el, setText } from "./page-kit.js";

const tasks = (hass) => Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("ai_task.")).sort();
const nameOf = (hass, id) => hass?.states?.[id]?.attributes?.friendly_name || id;

export const hasMediaSettings = (ctx) => tasks(ctx.hass).length > 0 || !!ctx.config?.translation;

// The value and its source: the store's choice, else the input's default, else none.
function current(ctx) {
  const stored = ctx.home?.media?.translation;
  if (stored) return { value: stored, source: "store" };
  if (ctx.config?.translation) return { value: ctx.config.translation, source: "inputs" };
  return { value: "none", source: "off" };
}

export function mediaSummary(ctx) {
  const { value } = current(ctx);
  return value === "none" ? ctx.t("card.pocket.settings.media.summary_none")
    : ctx.t("card.pocket.settings.media.summary", { name: nameOf(ctx.hass, value) });
}

export function renderMediaSettings(ctx) {
  const root = el("div", "group media-settings", `<p class="hint"></p>`);
  const pick = pickRow("translation-row");
  root.append(pick.row);
  root._mset = { ctx, pick, key: null };
  pick.select.addEventListener("change", () => {
    const parts = root._mset;
    const run = parts.ctx.home?.setMedia?.({ translation: pick.select.value });
    run?.catch?.(() => reportError(root, "card.pocket.settings.error")).finally?.(() => {
      if (root.isConnected) updateMediaSettings(root, parts.ctx);
    });
  });
  updateMediaSettings(root, ctx);
  return root;
}

export function updateMediaSettings(root, ctx) {
  const parts = root._mset;
  parts.ctx = ctx;
  const { pick } = parts;
  const admin = ctx.home?.admin !== false;
  setText(root.querySelector(".hint"), ctx.t(admin ? "card.pocket.settings.media.hint" : "card.pocket.areas.admin_only"));
  setText(pick.name, ctx.t("card.pocket.settings.media.translation"));
  const { value, source } = current(ctx);
  setText(pick.small, ctx.t(value === "none" ? "card.pocket.settings.media.off" : { store: "card.pocket.settings.media.from_store", inputs: "card.pocket.settings.media.from_inputs",
    off: "card.pocket.settings.media.off" }[source]));
  const ids = tasks(ctx.hass);
  if (value !== "none" && !ids.includes(value)) ids.push(value);
  const options = [["none", ctx.t("card.pocket.settings.media.none")], ...ids.map((id) => [id, nameOf(ctx.hass, id)])];
  const key = options.map((o) => o.join("=")).join("|");
  if (key !== parts.key) {
    parts.key = key;
    pick.select.replaceChildren(...options.map(([v, text]) => {
      const option = el("option");
      option.value = v;
      option.textContent = text;
      return option;
    }));
  }
  if (pick.select.value !== value) pick.select.value = value;
  pick.select.disabled = !admin || ctx.offline === true || typeof ctx.home?.setMedia !== "function";
}
