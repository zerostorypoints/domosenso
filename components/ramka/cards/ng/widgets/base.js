// What every Ambient widget shares: its shadow root with the card anatomy (title, grey note,
// chevron when the card leads somewhere), escaping, the air limits and the display of numbers.
//
// Styles: each widget's shadow root adopts two stylesheets, the card anatomy below and the
// widget's own, built once per module and shared by every copy; without constructable sheets
// (the test DOM) the same text goes into one <style>. Colours and sizes are the tokens' custom
// properties, inherited from the app's :host (--shadow-card, --on-photo and --scrim included).

const sheets = new Map();

const adoptable = (root) =>
  typeof CSSStyleSheet === "function" && "replaceSync" in CSSStyleSheet.prototype && "adoptedStyleSheets" in root;

function sheetOf(css) {
  if (!sheets.has(css)) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    sheets.set(css, sheet);
  }
  return sheets.get(css);
}

export const CARD_CSS = `
:host { display: flex; flex-direction: column; position: relative; box-sizing: border-box; min-width: 0; min-height: 0;
  overflow: hidden; padding: 18px 20px; border-radius: var(--r-grid); background: var(--card-bg); color: var(--text);
  font-family: var(--font); box-shadow: var(--shadow-card);
  -webkit-tap-highlight-color: transparent; }
:host([data-go]) { cursor: pointer; }
* { box-sizing: border-box; }
/* A [hidden] element stays hidden even where the widget's own rule gives it a display (the music chip's inline-flex). */
[hidden] { display: none !important; }
.w { display: contents; }
.ct { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
.ct b { font-size: var(--t-title); font-weight: 600; white-space: nowrap; }
.ct span { font-size: var(--t-sub); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.ct .go { margin-left: auto; color: var(--faint); display: grid; align-self: center; flex: none; overflow: visible; }
svg.i { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; flex: none; }
svg text { fill: var(--faint); font: var(--t-cap) var(--font); }
svg .grid { stroke: var(--line); stroke-width: 1; }
.ln { fill: none; stroke-width: var(--chart-line); stroke-linejoin: round; stroke-linecap: round; }
.nocover { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 8px; overflow: hidden;
  background: var(--art-empty); color: var(--muted); text-align: center; }
.nocover svg.i { width: 30px; height: 30px; stroke-width: 1.5; }
.logo { object-fit: contain !important; background: var(--art-empty); padding: 14%; box-sizing: border-box; }
.nocover span { display: block; max-width: 100%; font-size: var(--t-cap); color: var(--muted); margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tab { font-variant-numeric: tabular-nums; }
`;

// The widget's shadow root, emptied, with the anatomy and its own styles; returns the element the
// widget draws into (display: contents, so the card's own layout applies to what is in it).
export function attach(host, css) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  if (adoptable(root)) {
    root.adoptedStyleSheets = [sheetOf(CARD_CSS), sheetOf(css)];
    root.replaceChildren();
  } else {
    const style = document.createElement("style");
    style.textContent = `${CARD_CSS}\n${css}`;
    root.replaceChildren(style);
  }
  const body = document.createElement("div");
  body.className = "w";
  root.append(body);
  return body;
}

// The text of a widget's styles, either way they were attached (tests read it).
export function cssOf(root) {
  const style = root.querySelector("style");
  if (style) return style.textContent;
  return [...(root.adoptedStyleSheets ?? [])].map((s) => [...s.cssRules].map((r) => r.cssText).join("\n")).join("\n");
}

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

// What stands where a player has no artwork (Netflix, a TV input): a soft tile with the music
// note and the app's or the source's name, never an empty box.
const NOTE = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>';
export function noCover(s) {
  const a = s?.attrs ?? {};
  const name = sourceName(a.app_name || a.source || "");
  return `<div class="nocover" data-nocover${name ? ` title="${esc(name)}"` : ""}>${NOTE}${name ? `<span>${esc(name)}</span>` : ""}</div>`;
}

export const CHEVRON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';

// The card header: title, the grey note, the chevron when the card leads somewhere.
export const header = (title, note, go = true) =>
  `<div class="ct"><b>${esc(title)}</b><span data-note>${esc(note)}</span>${go ? `<span class="go">${CHEVRON}</span>` : ""}</div>`;

// A number the way a value is printed on the Ramka: a true minus sign, "—" without a number.
export const minus = (s) => String(s).replace(/^-/, "−");
export function value(v, digits = 0) {
  const n = typeof v === "number" ? v : v == null || v === "" ? NaN : Number(v);
  if (!Number.isFinite(n)) return "—";
  const r = Number(n.toFixed(digits));
  return minus((Object.is(r, -0) ? 0 : r).toFixed(digits));
}
export const numberOf = (s) => (s.available && Number.isFinite(Number(s.value)) ? Number(s.value) : null);

// The CO₂ limits from the air policy's helpers; the policy's defaults while a helper is missing.
export const CO2_SCALE = { lo: 400, hi: 1600, raised: 800, high: 1200 };
export function limitsOf(ctx, limits = {}) {
  const raised = limits.raised ? numberOf(ctx.state(limits.raised)) : null;
  const high = limits.high ? numberOf(ctx.state(limits.high)) : null;
  return { raised: raised ?? CO2_SCALE.raised, high: high ?? CO2_SCALE.high };
}
// Colour is state: only a value above the high limit is "high" (coral); above raised it is named, not coloured.
export const co2Level = (v, { raised, high }) => (v == null ? null : v > high ? "high" : v > raised ? "raised" : "good");

// "Naim Uniti Star · TV (Apple TV)" -> "Apple TV": the part a person names the source by
// (as media-screen's lib/source.js).
export function sourceName(full) {
  const part = String(full ?? "").split("·").pop().trim();
  return (part.match(/\(([^)]+)\)/) || [])[1] || part;
}

// The home's picture for an app or source without a cover (logos: name -> URL), for the first of
// `names` it has one for; names compare without case. The logos are the home's own files.
export function logoFor(logos, ...names) {
  if (!logos || typeof logos !== "object") return "";
  const byName = new Map(Object.entries(logos).map(([k, v]) => [String(k).trim().toLowerCase(), v]));
  for (const name of names) {
    const url = byName.get(String(name ?? "").trim().toLowerCase());
    if (url) return String(url);
  }
  return "";
}

// media-screen's logos (its source_logos, on sensor.<prefix>_listening, SPEC-068): the same pictures
// the media screen and Pocket show, kept in one place. The media screen of this player first, else
// any; {} without media-screen. Looked up once per states object.
const logoCache = new WeakMap();
export function mediaScreenLogos(hass, player) {
  const states = hass?.states;
  if (!states) return {};
  const key = logoCache.get(states);
  if (key && key.player === player) return key.logos;
  let any = null, mine = null;
  for (const [id, st] of Object.entries(states)) {
    const a = st?.attributes;
    if (!id.startsWith("sensor.") || a?.component !== "media-screen" || !a.logos || typeof a.logos !== "object") continue;
    if (player && a.media_player === player) { mine = a.logos; break; }
    any ??= a.logos;
  }
  const logos = mine ?? any ?? {};
  logoCache.set(states, { player, logos });
  return logos;
}

// What stands for the player's track: its cover, else media-screen's logo for the app or the source
// (Netflix on the TV input has no cover), else null. `logo` tells the card to fit it, not crop it.
export function coverOf(ctx, s) {
  const cover = pictureOf(ctx, s);
  if (cover) return { url: cover, logo: false };
  const media = ctx.config?.media ?? {};
  const a = s?.attrs ?? {};
  const src = sourceName((media.source_sensor && ctx.state(media.source_sensor).value) || a.source || "");
  const logo = logoFor(mediaScreenLogos(ctx.hass, media.player), a.app_name, a.media_title, src, a.source);
  return logo ? { url: typeof ctx.hass?.hassUrl === "function" ? ctx.hass.hassUrl(logo) : logo, logo: true } : null;
}

// An entity's picture as a URL the browser can load (hassUrl adds the base and token where needed).
export function pictureOf(ctx, s) {
  const pic = s?.available ? s.attrs?.entity_picture : null;
  if (!pic) return null;
  // An image entity's picture URL carries a fixed token, so two photos in a row have the same URL
  // and the browser keeps the first; the entity's state is its last-updated time, which changes
  // (as the classic photo-frame-card does).
  const url = typeof ctx.hass?.hassUrl === "function" ? ctx.hass.hassUrl(pic) : pic;
  // Only image entities (their state is that time); a player's cover URL changes by itself.
  return s.value && pic.startsWith("/api/image_proxy/") ? `${url}${url.includes("?") ? "&" : "?"}v=${encodeURIComponent(s.value)}` : url;
}

// A room's label: its name, or its id when the config gives none (never an empty label).
export const roomName = (r) => (r?.name == null || String(r.name).trim() === "" ? String(r?.id ?? "") : String(r.name));

// Observes an element's size and calls draw; a no-op where the DOM has no ResizeObserver.
export function onResize(el, draw) {
  if (typeof ResizeObserver !== "function") return () => {};
  const ro = new ResizeObserver(() => draw());
  ro.observe(el);
  return () => ro.disconnect();
}

// ---- Controls (light tiles, cover rows, player panel, timers, actions) ----------------------------

// The devices of a list the screen shows: the `hidden` helper (Settings, "Controls on this screen")
// lists the ones left out.
export function shownDevices(ctx, items) {
  const hidden = new Set(ctx.settings?.hidden ?? []);
  return (items ?? []).filter((d) => d?.entity && !hidden.has(d.entity));
}
// What a controls widget reads beside its devices: the hidden helper, so a change there redraws it.
export const hiddenHelper = (ctx) => ctx.config?.helpers?.hidden ?? null;

// One service call for one deliberate tap.
export const callService = (ctx, service, data) => {
  const [domain, name] = String(service).split(".");
  ctx.hass?.callService?.(domain, name, data);
};

// The shared button of the controls: a chip-coloured rounded button with an icon and a word.
export const CONTROL_CSS = `
button { font: inherit; color: inherit; -webkit-tap-highlight-color: transparent; }
.btn { border: 0; border-radius: var(--r-ctl); background: var(--chip); padding: 12px 0; font-size: var(--t-body); cursor: pointer;
  display: flex; align-items: center; justify-content: center; gap: 8px; color: var(--text); }
button[disabled] { cursor: default; opacity: .45; }
.empty { margin: auto 0; font-size: var(--t-sub); color: var(--muted); }
`;
