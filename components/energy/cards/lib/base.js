// What the energy cards share: the card anatomy (title, grey note), escaping and the display of numbers.
// Taken from Ramka's cards/ng/widgets/base.js, cut to what is used here: a component installs on its
// own, so each ships its copy.
//
// Colours and sizes are Ramka's custom properties, inherited where a Ramka hosts the card. On another
// dashboard each falls back to Home Assistant's theme or to a plain value (FALLBACK).

const FALLBACK = {
  "--card-bg": "var(--ha-card-background, var(--card-background-color, #fff))",
  "--text": "var(--primary-text-color, #141414)", "--muted": "var(--secondary-text-color, #5e5e63)",
  "--faint": "var(--secondary-text-color, #77777c)", "--line": "var(--divider-color, rgba(127,127,127,.25))",
  "--chip": "var(--secondary-background-color, rgba(127,127,127,.15))",
  "--good": "var(--success-color, #1a8a4e)", "--alert": "var(--error-color, #c62828)", "--raised": "var(--warning-color, #946800)",
  "--s1": "#5b86e5", "--s2": "#d9a514", "--s3": "#2fb39a", "--out": "#4aa3e0",
  "--font": "var(--ha-font-family-body, inherit)", "--r-grid": "var(--ha-card-border-radius, 12px)",
  "--shadow-card": "var(--ha-card-box-shadow, none)", "--gap": "14px",
  "--chart-line": "1.6px", "--chart-fill-opacity": ".1",
  "--exceed-fill-opacity": ".38", "--card-tone": "var(--ha-card-background, var(--card-background-color, #fff))",
  "--t-lead": "17px", "--t-scr-name": "22px", "--v-l": "64px", "--v-m": "48px", "--v-s": "40px", "--v-xs": "24px",
  "--t-title": "18px", "--t-body": "16px", "--t-sub": "14px", "--t-cap": "13px",
};
export const themed = (css) => css.replace(/var\((--[\w-]+)\)/g, (all, name) => (FALLBACK[name] ? `var(${name}, ${FALLBACK[name]})` : all));

const sheets = new Map();

const adoptable = (root) =>
  typeof CSSStyleSheet === "function" && "replaceSync" in CSSStyleSheet.prototype && "adoptedStyleSheets" in root;

function sheetOf(css) {
  if (!sheets.has(css)) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(themed(css));
    sheets.set(css, sheet);
  }
  return sheets.get(css);
}

export const CARD_CSS = `
:host { display: flex; flex-direction: column; position: relative; box-sizing: border-box; min-width: 0; min-height: 0;
  overflow: hidden; padding: 18px 20px; border-radius: var(--r-grid); background: var(--card-bg); color: var(--text);
  font-family: var(--font); box-shadow: var(--shadow-card);
  -webkit-tap-highlight-color: transparent; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.w { display: contents; }
.ct { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
.ct b { font-size: var(--t-title); font-weight: 600; white-space: nowrap; }
.ct span { font-size: var(--t-sub); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
svg.i { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; flex: none; }
svg text { fill: var(--faint); font: var(--t-cap) var(--font); }
svg .grid { stroke: var(--line); stroke-width: 1; }
.ln { fill: none; stroke-width: var(--chart-line); stroke-linejoin: round; stroke-linecap: round; }
`;

// A list as Climate's Rooms: rows a hairline apart, a thin bar in the state's colour, the name with a
// grey line under it, and the value light on the right. The state colours the bar and the value, no surface.
export const ROWS_CSS = `
.rows { display: grid; grid-auto-rows: minmax(0, 1fr); min-width: 0; min-height: 0; }
.r { display: grid; grid-template-columns: 4px minmax(0, 1fr) auto; column-gap: 14px; align-items: center; border-top: 1px solid var(--line); padding: 10px 0; }
.r:first-child { border-top: 0; }
.r .bar { align-self: stretch; border-radius: 2px; background: var(--tone); }
.r .n { min-width: 0; font-size: var(--t-lead); overflow-wrap: anywhere; }
.r .n small { display: block; font-size: var(--t-sub); color: var(--muted); margin-top: 3px; }
.r .v { font-size: var(--v-xs); font-weight: 300; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--tone); }
`;
// One row: `tone` a colour, `more` further attributes.
export const rowHtml = ({ name, note = "", value: v, tone, more = "", mark = '<span class="bar"></span>' }) =>
  `<div class="r" ${more} style="--tone:${tone}">${mark}<span class="n">${esc(name)}${note ? `<small>${esc(note)}</small>` : ""}</span><span class="v">${esc(v)}</span></div>`;

// The widget's shadow root, emptied, with the anatomy and its own styles; returns the element the
// widget draws into (display: contents, so the card's own layout applies to what is in it).
export function attach(host, css) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  if (adoptable(root)) {
    root.adoptedStyleSheets = [sheetOf(CARD_CSS), sheetOf(css)];
    root.replaceChildren();
  } else {
    const style = document.createElement("style");
    style.textContent = themed(`${CARD_CSS}\n${css}`);
    root.replaceChildren(style);
  }
  const body = document.createElement("div");
  body.className = "w";
  root.append(body);
  return body;
}

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

// The card header: title and the grey note.
export const header = (title, note) => `<div class="ct"><b>${esc(title)}</b><span data-note>${esc(note)}</span></div>`;

// A number the way a value is printed: a true minus sign, "—" without a number.
export const minus = (s) => String(s).replace(/^-/, "−");
export function value(v, digits = 0) {
  const n = typeof v === "number" ? v : v == null || v === "" ? NaN : Number(v);
  if (!Number.isFinite(n)) return "—";
  const r = Number(n.toFixed(digits));
  return minus((Object.is(r, -0) ? 0 : r).toFixed(digits));
}
export const numberOf = (s) => (s.available && Number.isFinite(Number(s.value)) ? Number(s.value) : null);

// Observes an element's size and calls draw; a no-op where the DOM has no ResizeObserver.
export function onResize(el, draw) {
  if (typeof ResizeObserver !== "function") return () => {};
  const ro = new ResizeObserver(() => draw());
  ro.observe(el);
  return () => ro.disconnect();
}
