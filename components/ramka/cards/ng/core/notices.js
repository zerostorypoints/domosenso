// The home's notices from the hub (SPEC-077, SPEC-078): what the pill, the rail dots and the notice
// centre draw in hub mode. Config keys `notices` (sensor.domosenso_notices), `notices_respond`
// (script.domosenso_notice_respond) and `notices_strings` (/local/domosenso/notices/<lang>.json,
// `<lang>` replaced by the card's language). The strings file is
// {<component id>: {"notice.<name>.<title|body|short>": text}}, written by the CLI's notices index.
//
//   loadStrings(url, version) -> Promise<object|null>   once per (url, version); null on any failure
//   stringsNow(url, version) -> object|null             what loadStrings has, without fetching; while that
//                                                       version loads, the last loaded strings
//   stringsUrl(ctx) -> string|null                      notices_strings with the card's language
//   hubStrings(ctx) -> {url, version}                   what the app loads when kinds_index changes
//   hubMode(ctx) -> boolean                             the hub's state, a numeric kinds_index, the strings
//   textOf(strings, notice, which) -> string            which: "short" | "title" | "body"
//   centreParts(ctx) -> {active, quiet, hidden}         Item[] each, in the hub's order
//   hubItems(ctx) -> Item[]                             the pill's: centreParts(ctx).active
//   respond(ctx, item, response) -> Promise             through the script of notices_respond
//
//   Item = {key, icon, label, title, body, page, sheet, since, stale, until, cls, notice}
//          label: the short text (the pill's); title: the full one (the centre's line)
//
// Outside hub mode (no hub, its index missing or the strings not loaded) every list is empty and the
// card draws from the attention sensor as before.

const ATTENTION = { silent: 0, glance: 1, interrupt: 2, alarm: 3 };
const GONE = new Set(["unknown", "unavailable"]);
// A failed load is tried again after this long, so a file missing for a moment does not keep the
// card in legacy mode until the index changes.
const RETRY_MS = 60000;

// The kinds of SPEC-078 keep the icons of the attention items they stand for: the index has no icon
// per kind. Any other notice: its own `icon`, else one by severity.
const KIND_ICONS = {
  "climate-air.co2_high": "mdi:molecule-co2",
  "plants.dry": "mdi:watering-can",
  "weather.warning": "mdi:weather-windy",
  "weather.wind": "mdi:weather-windy",
  "ramka.charger": "mdi:battery-alert",
  "ramka.contact_open": "mdi:door-open",
  "ramka.dishwasher_rinse_aid": "mdi:dishwasher-alert",
};
const SEVERITY_ICONS = { critical: "mdi:alert", warning: "mdi:alert", info: "mdi:information-outline" };

// (url, version) -> {promise, value, failedAt}
const STRINGS = new Map();
const keyOf = (url, version) => `${url}\n${version}`;
export const clearStrings = () => STRINGS.clear();

export function loadStrings(url, version) {
  if (!url) return Promise.resolve(null);
  const key = keyOf(url, version);
  const hit = STRINGS.get(key);
  if (hit && !(hit.failedAt != null && Date.now() - hit.failedAt >= RETRY_MS)) return hit.promise;
  const entry = { value: null, failedAt: null, promise: null };
  entry.promise = (async () => {
    try {
      if (typeof fetch !== "function") throw new Error("no fetch");
      // The version in the address: a new index is never answered from a cache.
      const r = await fetch(`${url}?v=${encodeURIComponent(String(version))}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const data = await r.json();
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("not a strings file");
      entry.value = data;
      return data;
    } catch (e) {
      entry.failedAt = Date.now();
      return null;
    }
  })();
  STRINGS.set(key, entry);
  return entry.promise;
}

// The strings of (url, version); while that version is still loading, the URL's last strings that
// did load, so a new kinds_index does not flip the pill to legacy items and back. A version not
// asked for, a failed one, or a URL never loaded: null.
export function stringsNow(url, version) {
  if (!url) return null;
  const entry = STRINGS.get(keyOf(url, version));
  if (!entry) return null;
  if (entry.value || entry.failedAt != null) return entry.value;
  let last = null;
  for (const [key, e] of STRINGS) if (e.value && key.startsWith(`${url}\n`)) last = e.value;
  return last;
}

export function stringsUrl(ctx) {
  const path = ctx?.config?.notices_strings;
  return typeof path === "string" && path ? path.replace("<lang>", ctx.lang || "en") : null;
}

// The hub's state; null when the card has no hub key or Home Assistant no usable state for it.
function hubState(ctx) {
  const id = ctx?.config?.notices;
  const s = id ? ctx.hass?.states?.[id] : null;
  return s && !GONE.has(s.state) ? s : null;
}

// kinds_index is the state of sensor.domosenso_notice_kinds: a number, or text that reads as one.
function indexOf(s) {
  const v = s?.attributes?.kinds_index;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

export function hubStrings(ctx) {
  const version = indexOf(hubState(ctx));
  return version == null ? { url: null, version: null } : { url: stringsUrl(ctx), version };
}

export function hubMode(ctx) {
  const { url, version } = hubStrings(ctx);
  return version != null && stringsNow(url, version) != null;
}

// "{name}" filled from vars; a name the vars lack (or null) is left empty, never shown raw.
const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (_, name) =>
  vars && Object.prototype.hasOwnProperty.call(vars, name) && vars[name] != null ? String(vars[name]) : "");

function oneText(strings, notice, which) {
  const text = notice?.text ?? {};
  const key = text[`${which}_key`];
  const component = String(notice?.kind ?? "").split(".")[0];
  const own = strings && typeof strings === "object" ? strings[component] : null;
  let raw = typeof key === "string" && own && typeof own[key] === "string" ? own[key] : "";
  // A notice may carry its text itself (title and body with lang) instead of keys.
  if (!raw && !key && typeof text[which] === "string") raw = text[which];
  return fill(raw, text.vars);
}

export function textOf(strings, notice, which) {
  const text = oneText(strings, notice, which);
  return !text && which === "short" ? oneText(strings, notice, "title") : text;
}

const iconOf = (n) => (typeof n.icon === "string" && n.icon) || KIND_ICONS[n.kind] || SEVERITY_ICONS[n.severity] || "mdi:alert";

// The pill never shows an empty label: a key the strings lack falls back to the notice's own title
// text, else its kind id.
function labelText(strings, n) {
  return textOf(strings, n, "short") || (typeof n.text?.title === "string" && n.text.title) || String(n.kind ?? n.id);
}

function itemOf(strings, n) {
  const open = Array.isArray(n.actions) ? n.actions.find((a) => a && a.type === "open") : undefined;
  return {
    key: n.id, icon: iconOf(n), label: labelText(strings, n), title: textOf(strings, n, "title") || labelText(strings, n), body: textOf(strings, n, "body"),
    page: open?.page, sheet: open?.sheet, since: n.since, stale: n.hub?.stale === true, until: n.hub?.hidden_until ?? null,
    cls: n.class, notice: n,
  };
}

export function centreParts(ctx) {
  const parts = { active: [], quiet: [], hidden: [] };
  if (!hubMode(ctx)) return parts;
  const s = hubState(ctx);
  const { url, version } = hubStrings(ctx);
  const strings = stringsNow(url, version);
  const notices = Array.isArray(s.attributes.notices) ? s.attributes.notices : [];
  for (const n of notices) {
    if (!n || typeof n !== "object" || typeof n.id !== "string") continue;
    const item = itemOf(strings, n);
    const attention = ATTENTION[n.hub?.attention ?? n.attention] ?? ATTENTION.glance;
    if (n.hub?.hidden === true) parts.hidden.push(item);
    else if (attention >= ATTENTION.glance) parts.active.push(item);
    else parts.quiet.push(item);
  }
  return parts;
}

export const hubItems = (ctx) => centreParts(ctx).active;

export function respond(ctx, item, response) {
  const script = ctx?.config?.notices_respond;
  const n = item?.notice;
  if (typeof script !== "string" || !script.startsWith("script.") || !n?.id || !ctx.hass?.callService) return Promise.resolve();
  const data = { id: n.id, response };
  if (n.occurrence != null && n.occurrence !== "") data.occurrence = n.occurrence;
  if (n.revision != null) data.revision = n.revision;
  const surface = ctx.config?.screen?.id;
  if (surface) data.surface = surface;
  return Promise.resolve(ctx.hass.callService("script", script.slice("script.".length), data));
}
