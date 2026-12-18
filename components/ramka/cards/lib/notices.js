// Shared by the NG and the classic cards since SPEC-083 (moved from ng/core/notices.js, which re-exports it).
// The home's notices from the hub (SPEC-077, SPEC-078): what the pill, the rail dots and the notice
// centre draw in hub mode. Config keys `notices` (sensor.domosenso_notices), `notices_respond`
// (script.domosenso_notice_respond) and `notices_strings` (/local/domosenso/notices/<lang>.json,
// `<lang>` replaced by the card's language). The strings file is
// {<component id>: {"notice.<name>.<title|body|short>": text}}, written by the CLI's notices index.
//
//   loadStrings(url, version) -> Promise<object|null>   once per (url, version); null on any failure
//   stringsNow(url, version) -> object|null             what loadStrings has, without fetching; while that
//                                                       version loads or after it failed, the last loaded strings
//   whenStrings(url, version, done)                     loads (url, version) unless loaded, or failed under
//                                                       a minute ago; done() once when that load ends, however
//                                                       often the same done was passed meanwhile
//   stringsUrl(ctx) -> string|null                      notices_strings with the card's language
//   hubStrings(ctx) -> {url, version}                   what the app loads when kinds_index changes
//   hubMode(ctx) -> boolean                             the hub's state, a numeric kinds_index, the strings
//   hubOutage(ctx) -> boolean                           the hub's entity is there with state unavailable or unknown
//   textOf(strings, notice, which) -> string            which: "short" | "title" | "body"
//   centreParts(ctx) -> {active, quiet, hidden}         Item[] each, in the hub's order, but lines of one
//                                                       kind at one level and severity in natural order of
//                                                       their title (naturalOrder); active ends with the
//                                                       kept legacy items (below)
//   hubItems(ctx) -> Item[]                             the pill's: the active part in the hub's order (the
//                                                       first notice of a level is the hub's first)
//   attentionSensorItems(ctx) -> object[]               the attention sensor's items, in the order they started
//   legacyFamily(key) -> string|null                    the component whose producer stands for a legacy item
//   coveredFamilies(strings) -> Set<string>             the families whose owner has an entry in the strings
//   respond(ctx, item, response) -> Promise             through the script of notices_respond
//   attentionOf(item) -> "silent"|"glance"|"interrupt"|"alarm"   the hub's level; a notice without it, or an
//                                                       unknown value, counts as glance (SPEC-083)
//   ladder(ctx) -> {alarm, banner, pill}                the active hub items by level, in the hub's order
//                                                       (hubItems; not the centre's natural order)
//   canRestore(ctx) -> boolean                          the hub offers `restore` (hub 0.1.0 does not)
//   weatherPlace(ctx) -> "legacy"|"beside"|"replaced"   where the weather cards stand next to the notices
//   KIND_ICONS                                          {kind: mdi icon}, one for every kind of the catalog
//
//   Item = {key, icon, label, title, body, reasons, page, sheet, since, stale, until, cls, notice}
//          label: the short text (the pill's); title: the full one (the centre's line); reasons: the
//          notice's `because` translated, those the strings have
//
// Outside hub mode (no hub, its index missing or the strings not loaded) every list is empty and the
// card draws from the attention sensor as before. In hub mode a legacy attention item stays while the
// hub's strings hold no entry for the component that owns its family (that owner's producer is not in
// this home): it follows the hub's active notices, drawn as a legacy item (no Later or Dismiss).

const ATTENTION = { silent: 0, glance: 1, interrupt: 2, alarm: 3 };
const GONE = new Set(["unknown", "unavailable"]);
// A failed load is tried again after this long, so a file missing for a moment does not keep the
// card in legacy mode until the index changes.
const RETRY_MS = 60000;

// The kinds of SPEC-078 keep the icons of the attention items they stand for: the index has no icon
// per kind. The watchdog's kinds (SPEC-079) have none to keep and get one each. Any other notice: its
// own `icon`, else one by severity. Every kind a catalog component declares is listed here
// (notices.test.mjs checks it against the components' notices.yaml).
export const KIND_ICONS = Object.freeze({
  "climate-air.co2_high": "mdi:molecule-co2",
  "plants.dry": "mdi:watering-can",
  "weather.warning": "mdi:weather-windy",
  "weather.wind": "mdi:weather-windy",
  "awnings.wind": "mdi:weather-windy",
  "ramka.charger": "mdi:battery-alert",
  "ramka.contact_open": "mdi:door-open",
  "ramka.dishwasher_rinse_aid": "mdi:dishwasher-alert",
  "watchdog.silent": "mdi:timer-sand",
  "watchdog.unavailable": "mdi:lan-disconnect",
  "watchdog.battery_low": "mdi:battery-alert-variant-outline",
  "watchdog.watched": "mdi:shield-alert-outline",
});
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
  // waiting: the callbacks of whenStrings, each run once when the load ends.
  const entry = { value: null, failedAt: null, promise: null, waiting: new Set() };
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
  })().then((value) => {
    const waiting = [...entry.waiting];
    entry.waiting.clear();
    // One callback that throws neither skips the others nor rejects the shared promise.
    for (const fn of waiting) {
      try { fn(); } catch (err) { console.error("notices: a strings callback failed", err); }
    }
    return value;
  });
  STRINGS.set(key, entry);
  return entry.promise;
}

// For a card that draws once its strings are there: pass one stable `done` per card, so a card asking
// on every hass update while the file loads is told once. The retry gate is loadStrings' own, and
// clearStrings() resets it. Without a version (no kinds_index yet) there is nothing to load.
export function whenStrings(url, version, done) {
  if (!url || version == null) return;
  const key = keyOf(url, version);
  const hit = STRINGS.get(key);
  if (hit?.value) return;
  if (hit && hit.failedAt == null) { hit.waiting.add(done); return; }
  if (hit && Date.now() - hit.failedAt < RETRY_MS) return;
  loadStrings(url, version);
  STRINGS.get(key).waiting.add(done);
}

// The strings of (url, version); while that version is still loading, or when its load failed, the
// URL's last strings that did load, so a new kinds_index does not flip the pill to legacy items and
// back. A version not asked for, or a URL never loaded: null.
export function stringsNow(url, version) {
  if (!url) return null;
  const entry = STRINGS.get(keyOf(url, version));
  if (!entry) return null;
  if (entry.value) return entry.value;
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

export function hubOutage(ctx) {
  const id = ctx?.config?.notices;
  const s = id ? ctx.hass?.states?.[id] : null;
  return !!s && GONE.has(s.state);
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

// New dashboards can also run against older installations. A config id alone
// does not establish that this HA has a send history.
export function hasCentre(ctx) {
  return hubMode(ctx) || Boolean(ctx.hass?.states?.[ctx.config?.notice_send]?.attributes?.coverage_start);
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

// The translated reasons of `because`: "notice.<name>.because.<reason>" in the kind's component, <name>
// that of the notice's title key (the kinds' reasons_prefix by the catalog's convention; the card has
// the strings, not the kinds). A reason without a string is left out.
function reasonsOf(strings, n) {
  const because = Array.isArray(n.because) ? n.because : [];
  const own = strings && typeof strings === "object" ? strings[String(n.kind ?? "").split(".")[0]] : null;
  const name = /^(notice\.[^.]+)\./.exec(String(n.text?.title_key ?? ""))?.[1];
  if (!own || !name) return [];
  return because.map((r) => own[`${name}.because.${r}`]).filter((t) => typeof t === "string" && t);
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
    key: n.id, icon: iconOf(n), label: labelText(strings, n), title: textOf(strings, n, "title") || labelText(strings, n), body: textOf(strings, n, "body"), reasons: reasonsOf(strings, n),
    page: open?.page, sheet: open?.sheet, since: n.since, stale: n.hub?.stale === true, until: n.hub?.hidden_until ?? null,
    cls: n.class, notice: n,
  };
}

// The hub orders by level, severity and start, so "Sensor 10" can stand before "Sensor 2". Within one
// part, the places held by lines of one kind at one level and severity keep holding such lines, now in
// natural order of their title ("2" before "10"; Intl.Collator, numeric, in the card's language); every
// other line keeps its place. A sort that keeps equal titles in the hub's order.
// One collator per language tag ("" for the runtime's own), built on first use.
const COLLATORS = new Map();
function collatorOf(lang) {
  const tag = typeof lang === "string" ? lang : "";
  let collator = COLLATORS.get(tag);
  if (!collator) {
    try { collator = new Intl.Collator(tag || undefined, { numeric: true, sensitivity: "base" }); }
    catch { collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }); }
    COLLATORS.set(tag, collator);
  }
  return collator;
}

function naturalOrder(items, lang) {
  const collator = collatorOf(lang);
  const groups = new Map();
  items.forEach((item, at) => {
    const n = item.notice;
    if (!n) return;
    const key = JSON.stringify([n.kind ?? null, attentionOf(item), n.severity ?? null]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(at);
  });
  const out = [...items];
  for (const places of groups.values()) {
    if (places.length < 2) continue;
    const sorted = places.map((at) => items[at]).sort((a, b) => collator.compare(a.title ?? "", b.title ?? ""));
    places.forEach((at, k) => { out[at] = sorted[k]; });
  }
  return out;
}

// The three parts in the hub's order, the kept legacy items at the end of the active one.
function hubParts(ctx) {
  const parts = { active: [], quiet: [], hidden: [] };
  if (!hubMode(ctx)) return parts;
  const s = hubState(ctx);
  const { url, version } = hubStrings(ctx);
  const strings = stringsNow(url, version);
  const notices = Array.isArray(s.attributes.notices) ? s.attributes.notices : [];
  for (const n of notices) {
    if (!n || typeof n !== "object" || typeof n.id !== "string") continue;
    if (ctx.allowNotice?.(n) === false) continue;
    const item = itemOf(strings, n);
    if (n.kind === "plants.dry" && n.text?.vars?.recovering === true) {
      item.body = ctx.t("card.notices.recovering");
    }
    const attention = ATTENTION[n.hub?.attention ?? n.attention] ?? ATTENTION.glance;
    if (n.hub?.hidden === true) parts.hidden.push(item);
    else if (attention >= ATTENTION.glance) parts.active.push(item);
    else parts.quiet.push(item);
  }
  parts.active.push(...keptLegacy(ctx, strings));
  return parts;
}

// The centre's lines: the hub's parts, lines of one kind in natural order (the legacy items, which
// have no kind, keep their places at the end).
export function centreParts(ctx) {
  const parts = hubParts(ctx);
  for (const p of ["active", "quiet", "hidden"]) parts[p] = naturalOrder(parts[p], ctx?.lang);
  return parts;
}

export const hubItems = (ctx) => hubParts(ctx).active.filter(i => !routine(i) || !i.notice?.hub?.seen_at);

// The level of an item: the hub's attention, else the notice's own; absent or unknown is glance.
export function attentionOf(item) {
  const n = item?.notice;
  const level = n?.hub?.attention ?? n?.attention;
  return Object.prototype.hasOwnProperty.call(ATTENTION, level) ? level : "glance";
}

// The active hub notices (not the kept legacy items) split by level; silent ones are in no list.
export function ladder(ctx) {
  const out = { alarm: [], banner: [], pill: [] };
  for (const item of hubItems(ctx)) {
    if (!item.notice) continue;
    const level = attentionOf(item);
    if (level === "alarm") out.alarm.push(item);
    else if (level === "interrupt") out.banner.push(item);
    else if (level === "glance") out.pill.push(item);
  }
  return out;
}

// Hub 0.1.0 has no `responses` attribute: no Show again there.
export function supportsHide(ctx) {
  const responses = hubState(ctx)?.attributes?.responses;
  return Array.isArray(responses) && responses.includes("hide");
}

// Unknown legacy warnings retain their contrast. Only a known plant reminder
// has enough information to opt into the quiet style without a Hub.
export function routine(item) {
  const n = item?.notice;
  if (!n) return legacyFamily(item?.key) === "plants";
  return ["info", "warning"].includes(n.severity) && ["glance", "silent"].includes(n.attention)
    && ["glance", "silent"].includes(n.hub?.attention ?? n.attention);
}

export function conditionActions(ctx, item) {
  if (item?.cls !== "condition" || item.notice?.attention === "alarm" || item.notice?.hub?.attention === "alarm") return [];
  // An older hub still has its original, explicitly labelled Dismiss.
  if (!supportsHide(ctx)) return ["snooze", "dismiss"];
  if (!routine(item) || !item.notice?.since) return [];
  const responses = hubState(ctx)?.attributes?.responses;
  const seen = Array.isArray(responses) && responses.includes("seen") && !item.notice.hub?.seen_at;
  return seen ? ["hide", "snooze", "seen"] : ["hide", "snooze"];
}

export function canRestore(ctx) {
  const r = hubState(ctx)?.attributes?.responses;
  return Array.isArray(r) && r.includes("restore");
}

// "legacy" outside hub mode; in it "replaced" when the strings hold an entry for the weather component
// (its producer is the hub's), else "beside".
export function weatherPlace(ctx) {
  if (!hubMode(ctx)) return "legacy";
  const { url, version } = hubStrings(ctx);
  return coveredFamilies(stringsNow(url, version)).has("weather") ? "replaced" : "beside";
}

// The attention sensor's items ({key, icon, label_key, vars, page, sheet, since}) with a label key, in
// the order they started.
export function attentionSensorItems(ctx) {
  const s = ctx?.config?.attention ? ctx.state(ctx.config.attention) : null;
  const items = Array.isArray(s?.attrs?.items) ? s.attrs.items.filter((i) => i && i.label_key && ctx.allowAttention?.(i) !== false) : [];
  const at = (i) => { const d = Date.parse(i.since); return Number.isFinite(d) ? d : Infinity; };
  return items.map((item, n) => ({ item, n })).sort((a, b) => at(a.item) - at(b.item) || a.n - b.n).map((x) => x.item);
}

// A legacy item's family, by its key: the CO2 items climate-air's, the plant items plants', the
// weather item weather's, the charger, contact and dishwasher items the Ramka's own producer's.
export function legacyFamily(key) {
  const k = typeof key === "string" ? key : "";
  if (k.startsWith("air_")) return "climate-air";
  if (k.startsWith("plant_")) return "plants";
  if (k === "weather") return "weather";
  if (k === "charger" || k === "dishwasher" || k.startsWith("contact_")) return "ramka";
  return null;
}

const FAMILIES = ["climate-air", "plants", "weather", "ramka"];
export function coveredFamilies(strings) {
  const own = strings && typeof strings === "object" ? strings : {};
  return new Set(FAMILIES.filter((c) => own[c] && typeof own[c] === "object"));
}

// The legacy items no producer of this home stands for, as Items. An item of no known family stays.
function keptLegacy(ctx, strings) {
  const covered = coveredFamilies(strings);
  return attentionSensorItems(ctx).filter((i) => !covered.has(legacyFamily(i.key))).map((i) => {
    const label = ctx.t(i.label_key, i.vars ?? {});
    return { key: i.key, icon: i.icon, label, title: label, body: "", reasons: [], page: i.page ?? undefined, sheet: i.sheet ?? undefined,
      since: i.since, stale: false, until: null, cls: undefined, notice: null };
  });
}

export function respond(ctx, item, response) {
  const script = ctx?.config?.notices_respond;
  const n = item?.notice;
  if (typeof script !== "string" || !script.startsWith("script.") || !n?.id || !ctx.hass?.callService) return Promise.resolve();
  const data = { id: n.id, response };
  if (n.occurrence != null && n.occurrence !== "") data.occurrence = n.occurrence;
  if (n.revision != null) data.revision = n.revision;
  if (supportsHide(ctx) && ["hide", "snooze", "restore", "seen"].includes(response)) {
    data.expected_since = n.since;
    if (response === "restore" && n.hub?.hidden_at) data.expected_hidden_at = n.hub.hidden_at;
  }
  const surface = ctx.config?.screen?.id;
  if (surface) data.surface = surface;
  return Promise.resolve(ctx.hass.callService("script", script.slice("script.".length), data));
}

// Only an unambiguous left swipe on a non-interactive part of a live row.
// Use the existing button so the same permission, busy and episode checks run.
export function swipeToHide(root) {
  let start;
  const episode = row => [row.dataset.key, row.dataset.since, row.dataset.revision, row.dataset.occurrence].join("|");
  function down(e) {
    start = null;
    if (!e.isPrimary || e.button !== 0 || e.target.closest("button,a,input")) return;
    const row = e.target.closest("[data-key]");
    const hide = row?.querySelector('[data-respond="hide"]:not(:disabled)');
    if (hide) start = {id:e.pointerId, x:e.clientX, y:e.clientY, hide, episode:episode(row), row};
  }
  function cancel() { start = null; }
  function up(e) {
    const s = start;
    cancel();
    if (!s || s.id !== e.pointerId || !root.contains(s.hide) || s.hide.disabled ||
        s.episode !== episode(s.row)) return;
    const dx = s.x - e.clientX;
    if (dx >= 64 && dx > 2 * Math.abs(e.clientY - s.y)) {
      e.preventDefault();
      s.hide.click();
    }
  }
  const events = {pointerdown:down, pointerup:up, pointercancel:cancel};
  for (const [type, fn] of Object.entries(events)) root.addEventListener(type, fn);
  return () => { for (const [type, fn] of Object.entries(events)) root.removeEventListener(type, fn); };
}
