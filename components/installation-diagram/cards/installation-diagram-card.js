// The home's electrical installation as it is wired: its blocks, what flows between them now and from which
// source. The description comes with sensor.installation_diagram, the values with the block's own sensors.
//
//   type: custom:installation-diagram-card
//
// The symbols are those of electrical diagrams (lib/symbols.js); a colour always means a source.
// A tap on a block opens its readings. Nothing here switches anything.
import en from "../translations/en.json" with { type: "json" };
import de from "../translations/de.json" with { type: "json" };
import pl from "../translations/pl.json" with { type: "json" };
import { attach, esc, minus, themed } from "./lib/base.js";
import { IDLE, picture, readerOf, sensorOf, SOURCES } from "./lib/flow.js";
import { createT, language } from "./lib/i18n.js";
import { layout } from "./lib/layout.js";
import { CONTACT, SYMBOL } from "./lib/symbols.js";

const DIAGRAM = "sensor.installation_diagram";
const translate = createT({ en, de, pl });
const LOCALE = { en: "en-GB", de: "de-CH", pl: "pl-PL" };
const COLOR = { grid: themed("var(--s1)"), solar: themed("var(--s2)"), battery: themed("var(--s3)") };
const KINDS = Object.keys(SYMBOL);
const NS = "http://www.w3.org/2000/svg";
const CSS = `
:host { height: 100%; padding: 14px 16px; }
.alarm { padding: 8px 12px; margin-bottom: 8px; border-radius: 8px; font-size: var(--t-body); font-weight: 600; color: var(--alert); background: var(--chip); }
.view { flex: 1; min-width: 0; min-height: 0; overflow: auto; scrollbar-width: none; }
.view svg { display: block; width: 100%; height: 100%; }
.stage { position: relative; display: flex; flex: 1; min-height: 0; }
.key { position: absolute; bottom: 0; right: 0; min-height: 40px; padding: 0 14px; border: 0; border-radius: 20px; background: var(--chip); color: var(--text); font: inherit; font-size: var(--t-sub); cursor: pointer; }
/* On a phone the diagram scrolls: the button then has its own row, as a block could stand under it in any corner. */
@media (max-width: 600px) { .stage { flex-direction: column; } .key { position: static; flex: none; align-self: flex-end; margin-top: 8px; } }
.key:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.legend { display: flex; align-items: center; gap: 12px; padding: 5px 0; color: var(--muted); }
.legend i { flex: none; width: 24px; height: 24px; font-style: normal; font-size: var(--t-title); line-height: 24px; text-align: center; color: var(--text); }
.legend svg { display: block; width: 24px; height: 24px; }
.b { cursor: pointer; outline: none; --tone: var(--text); }
.b[data-kind="grid"] { --tone: var(--s1); }
.b[data-kind="solar"] { --tone: var(--s2); }
.b[data-kind="battery"] { --tone: var(--s3); }
.b[data-kind="loads"] { --tone: var(--fed, var(--muted)); }
.b .ground { fill: var(--card-tone); }
.b .shape { fill: var(--tone); fill-opacity: .09; stroke: var(--tone); stroke-width: 1.5; stroke-opacity: .75; }
/* What is charged, or given of the highest power, has the tint of every source's block, what is empty none; a thin line stands at the level. */
.b .full { stop-color: var(--tone); stop-opacity: .09; }
.b .edge { stop-color: var(--tone); stop-opacity: .35; }
.b .bare { stop-color: var(--tone); stop-opacity: 0; }
.b[data-level] .shape { fill-opacity: 0; }
.b[data-kind="meter"] .shape, .b[data-kind="inverter"] .shape { stroke-opacity: .28; fill-opacity: .04; }
.b:focus-visible .shape { stroke-width: 4; stroke-opacity: 1; }
.sy { fill: none; stroke: var(--tone, currentColor); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.sy .thick { stroke-width: 4.5; stroke-linecap: butt; }
.sy .full { fill: var(--tone, currentColor); stroke: none; }
svg .sy text { font-size: 15px; font-weight: 600; fill: var(--tone, currentColor); stroke: none; }
svg .b text.n { font-size: 13.5px; fill: var(--muted); }
svg .b text.v { font-size: 22px; letter-spacing: -.02em; fill: var(--text); font-variant-numeric: tabular-nums; }
svg .b text.only { font-size: 14px; fill: var(--muted); }
svg .b text.s { font-size: 12.5px; fill: var(--muted); }
.b[data-off] { opacity: .5; --tone: var(--muted); --fed: var(--muted); }
.a { stroke: var(--card-tone); stroke-width: 1.5; stroke-linejoin: round; paint-order: stroke; pointer-events: none; }
circle.ct { fill: none; stroke: var(--text); stroke-width: 2; }
:host([data-far]) .key { display: none; }
:host([data-far]) svg .b text.n { font-size: 15px; }
:host([data-far]) svg .b text.v { font-size: 25px; }
:host([data-far]) svg .b text.s { font-size: 13px; }
svg text.ct { font-size: 12px; font-weight: 600; fill: var(--muted); }
.link { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 3 3; }
.c .hole { fill: var(--card-tone); }
.c circle { fill: var(--card-tone); stroke: var(--on, var(--muted)); stroke-width: 2; }
.c path { fill: none; stroke: var(--on, var(--muted)); stroke-width: 3; stroke-linecap: round; }
svg .c text { font-size: 14px; font-weight: 600; fill: var(--muted); }
.j { fill: var(--muted); }
svg .today text.n { font-size: 13.5px; fill: var(--muted); }
svg .today text.v { font-size: 22px; letter-spacing: -.02em; fill: var(--text); font-variant-numeric: tabular-nums; }
svg .today text.z { font-size: 13.5px; fill: var(--text); font-variant-numeric: tabular-nums; }
/* All of it is the grid's: one blue, the paler the cheaper. */
.today .track { fill: var(--chip); }
.today .part { fill: var(--s1); }
:host([data-far]) svg .today text.n { font-size: 15px; }
:host([data-far]) svg .today text.v { font-size: 25px; }
:host([data-far]) svg .today text.z { font-size: 15px; }
.l { fill: none; stroke: var(--muted); stroke-linejoin: round; }
.l[data-main] { opacity: .35; }
.l[data-rest], .l[data-dashed] { opacity: .5; }
.l[data-dashed] { stroke-dasharray: 5 6; }
.run { fill: none; stroke-linecap: round; stroke-dasharray: 0.1 13.9; animation: run 1.400s linear infinite; }
.run[data-back] { animation-direction: reverse; }
@keyframes run { from { stroke-dashoffset: 14; } to { stroke-dashoffset: 0; } }
@media (prefers-reduced-motion: reduce) { .run { animation: none; } }
.panel { position: absolute; right: 16px; bottom: 16px; width: min(340px, calc(100% - 32px)); max-height: calc(100% - 32px); overflow: auto; padding: 14px 16px; border-radius: var(--r-grid);
  background: var(--card-tone); border: 1px solid var(--line); box-shadow: 0 8px 30px rgba(0, 0, 0, .3); font-size: var(--t-sub); }
.panel .h { display: flex; align-items: center; gap: 8px; font-size: var(--t-title); font-weight: 600; margin-bottom: 6px; }
.panel button { margin-left: auto; min-width: 40px; height: 40px; margin-block: -8px; border: 0; border-radius: 20px; background: var(--chip); color: var(--text); font: inherit; cursor: pointer; }
.k { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-top: 1px solid var(--line); }
.k span { color: var(--muted); min-width: 0; }
.k b { font-weight: 500; text-align: right; font-variant-numeric: tabular-nums; }
.empty { font-size: var(--t-body); color: var(--muted); }`;

const svg = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
};
const flag = (e, name, on) => (on ? e.setAttribute(name, on === true ? "" : on) : e.removeAttribute(name));
const HALF = 42;
// What the panel shows instead of a block; no block can have this id.
const LEGEND = "?";
const MARK = { calculated: "≈ ", estimated: "~ ", measured: "" };

class InstallationDiagramCard extends HTMLElement {
  // far: read across a room and not touched: larger words, no button.
  setConfig(config) { this._config = { ...(config ?? {}) }; this.toggleAttribute("data-far", this._config.far === true); }
  getCardSize() { return 8; }
  static getStubConfig() { return {}; }

  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    if (old && this._body && language(old) === language(hass) && this._reads.every((id) => old.states?.[id] === hass.states?.[id])) return;
    this._draw();
  }
  connectedCallback() { this._draw(); }
  disconnectedCallback() { this._body = null; }

  _t(key, vars) { return translate(this._hass, `card.${key}`, vars); }
  _state(id) { const s = this._hass.states?.[id]; return s && !["unavailable", "unknown"].includes(s.state) ? s : null; }
  _number(v, digits) { return minus(new Intl.NumberFormat(LOCALE[language(this._hass)], { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v)); }
  _watts(v) {
    if (v == null) return "—";
    const r = Math.round(v) + 0;
    return Math.abs(r) >= 1000 ? `${this._number(r / 1000, 1)} kW` : `${this._number(r, 0)} W`;
  }
  _name(b) { return b.label ?? this._t(`kind.${b.kind}`); }

  _draw() {
    if (!this._hass || !this.isConnected) return;
    const diagram = this._hass.states?.[DIAGRAM]?.attributes?.diagram, text = diagram?.blocks?.length ? JSON.stringify(diagram) : "";
    if (!this._body || text !== this._text || language(this._hass) !== this._language) this._build(diagram, text);
    if (text) this._fill();
  }

  // The picture stands; only its values change, so the dots run on and the focus stays.
  _build(diagram, text) {
    this._body = attach(this, CSS);
    this._text = text;
    this._language = language(this._hass);
    this._open = null;
    this._reads = [DIAGRAM];
    if (!text) { this._body.innerHTML = `<div class="empty">${esc(this._t("missing"))}</div>`; return; }
    this._diagram = diagram;
    const terms = diagram.lines.flatMap((l) => (l.phases ? Object.values(l.phases) : [l.power]).flatMap((p) => p.sum).concat(l.on_when ?? []));
    this._reads.push(...new Set([...diagram.blocks.flatMap((b) => [sensorOf(b.id), b.level, ...(b.readings ?? [])]), ...terms.map((x) => x.entity)].filter(Boolean)));

    const day = diagram.today;
    if (day) this._reads.push(...[day.used, day.bought, day.solar, day.zones?.entity].filter(Boolean));
    const { boxes, wires, dots, changeovers, today, width, height } = layout(diagram);
    this._body.innerHTML = `<div class="alarm" role="status" hidden>${esc(this._t("outage"))}</div><div class="stage"><div class="view" data-scrolls></div><button type="button" class="key" aria-haspopup="dialog">${esc(this._t("legend.name"))}</button></div>
      <div class="panel" role="dialog" hidden></div>`;
    // Below this size the words are too small to read; the view then scrolls.
    const least = `min-width: ${Math.round(width * 0.85)}px; min-height: ${Math.round(height * 0.74)}px`;
    const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, style: least, role: "group", "aria-label": this._t("name") });
    const rings = [];
    this._lines = wires.map((all, i) => {
      const line = diagram.lines[i], id = `${line.from} ${line.to}`;
      const drawn = all.map(({ phase, points, contact: m, arrow: a, ct }, n) => {
        const d = points.map(([x, y], k) => `${k ? "L" : "M"}${x} ${y}`).join(""), of = { "data-line": id, ...(phase ? { "data-phase": phase } : {}) };
        const base = svg("path", { class: "l", d, ...of }), run = svg("path", { class: "run", d }), arrow = a && svg("path", { class: "a", "data-arrow": id });
        root.append(base, run);
        if (ct) rings.push(svg("circle", { class: "ct", "data-ct": id, cx: ct.x, cy: ct.y, r: 7.5 }), svg("text", { class: "ct", x: ct.label.x, y: ct.label.y, "text-anchor": "middle" }, "CT"));
        if (!line.on_when || changeovers.some((c) => c.id === line.switch)) return { phase, base, run, arrow, a };
        // A switch or a contactor, drawn over its line.
        const contact = svg("g", { class: "c", ...of, "data-contact": id, transform: `translate(${m.x} ${m.y})${m.vertical ? " rotate(90)" : ""}` });
        contact.removeAttribute("data-line");
        const blade = svg("path"), ask = svg("text", { "text-anchor": "middle", transform: m.vertical ? "rotate(-90) translate(16 5)" : "translate(0 20)" });
        contact.append(svg("rect", { class: "hole", x: -15, y: -6, width: 30, height: 12 }), blade, svg("circle", { cx: -14, cy: 0, r: 3 }), svg("circle", { cx: 14, cy: 0, r: 3 }), ask);
        return { phase, base, run, arrow, a, contact, blade, ask: n === all.length - 1 ? ask : null };
      });
      // The poles of one contactor move together.
      const poles = all.map((w) => w.contact);
      return { drawn, link: line.on_when && drawn[0].contact && poles.length > 1 ? svg("path", { class: "link", d: `M${poles[0].x} ${poles[0].y}L${poles.at(-1).x} ${poles.at(-1).y}` }) : null };
    });
    // A changeover contact: the wire to it, its blade on one of the outputs, or between them where nobody knows.
    this._changeovers = changeovers.map(({ id, common, outputs, trunk }) => {
      const d = trunk.points.map(([x, y], k) => `${k ? "L" : "M"}${x} ${y}`).join(""), wire = { phase: null, base: svg("path", { class: "l", d, "data-trunk": id }), run: svg("path", { class: "run", d }), arrow: trunk.arrow && svg("path", { class: "a" }), a: trunk.arrow };
      root.append(wire.base, wire.run);
      const contact = svg("g", { class: "c", "data-changeover": id }), blade = svg("path"), ask = svg("text", { x: Math.max(common.x, ...outputs.map((o) => o.x)) + 14, y: (common.y + outputs[0].y) / 2 + 5 });
      contact.append(blade, ...[common, ...outputs].map(({ x, y }) => svg("circle", { cx: x, cy: y, r: 3 })), ask);
      return { common, outputs, wire, contact, blade, ask };
    });
    const parts = [...this._lines.flatMap((l) => l.drawn), ...this._changeovers.map((c) => c.wire)];
    root.append(...this._changeovers.map((c) => c.contact), ...parts.map((w) => w.contact).filter(Boolean), ...this._lines.map((l) => l.link).filter(Boolean), ...parts.map((w) => w.arrow).filter(Boolean),
      ...rings, ...dots.map(({ x, y }) => svg("circle", { class: "j", cx: x, cy: y, r: 4.5 })));
    this._blocks = diagram.blocks.map((b, i) => {
      const x = boxes[b.id];
      if (b.kind === "junction") return null;
      const g = svg("g", { class: "b", role: "button", tabindex: 0, "data-block": b.id, "data-kind": b.kind });
      // What gives has round ends, what is in between straight ones, what uses is soft.
      const place = { x: x.x, y: x.y, width: x.w, height: x.h, rx: COLOR[b.kind] ? HALF : b.kind === "loads" ? 20 : 10 }, left = x.x + 70, name = this._name(b);
      const symbol = svg("g", { class: "sy", transform: `translate(${x.x + 15} ${x.y + 20})` });
      symbol.innerHTML = SYMBOL[b.kind];
      const value = svg("text", { class: "v", x: left, y: x.y + 49 });
      const notes = [...(x.items.length ? x.items : [""])].map((line, n) => svg("text", { class: "s", x: left, y: x.y + 68 + n * 16 }, line));
      // A block with a level is filled that far from the left, as a phone's battery is: two stops at one place are a hard edge, and the round ends stay.
      const stops = b.level || b.peak ? ["full", "edge", "edge", "bare"].map((c) => svg("stop", { class: c })) : null, filled = stops && svg("rect", { class: "level", ...place, fill: `url(#level-${i})` });
      if (stops) {
        const gradient = svg("linearGradient", { id: `level-${i}` });
        gradient.append(...stops);
        g.append(gradient);
      }
      g.append(svg("rect", { class: "ground", ...place }), ...(filled ? [filled] : []), svg("rect", { class: "shape", ...place }), symbol, svg("text", { class: "n", x: left, y: x.y + 24, ...(name.length > 19 ? { style: `font-size: ${(13.5 * Math.max(0.8, 19 / name.length)).toFixed(1)}px` } : {}) }, name), value, ...notes);
      if (b.backed_up && b.kind === "loads") {
        const badge = svg("g", { class: "sy", "data-backed": "", transform: `translate(${x.x + x.w - 28} ${x.y + 33}) scale(.42)`, style: `--tone:${COLOR.battery}` });
        badge.innerHTML = SYMBOL.battery;
        g.append(badge);
      }
      g.addEventListener("click", () => this._show(b.id));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this._show(b.id); } });
      root.append(g);
      return { g, value, note: x.items.length ? null : notes[0], stops, filled };
    });
    this._today = today && this._buildToday(day, today, root);
    this._body.querySelector(".view").append(root);
    const panel = this._body.querySelector(".panel");
    this._body.querySelector(".key").addEventListener("click", () => this._show(LEGEND));
    panel.addEventListener("click", (e) => { if (e.target.closest("button")) this._show(null); });
    panel.addEventListener("keydown", (e) => { if (e.key === "Escape") this._show(null); });
  }

  // The day since midnight: up to three numbers in a row, under them what was bought in each zone of the tariff.
  _buildToday(day, { x, y, w }, root) {
    const g = svg("g", { class: "today", role: "group", "aria-label": this._t("today.name") }), keys = ["used", "bought", "solar"].filter((k) => day[k]);
    const numbers = keys.map((k, n) => {
      const left = x + 8 + n * (w / 3), value = svg("text", { class: "v", x: left, y: y + 42, "data-today": k });
      g.append(svg("text", { class: "n", x: left, y: y + 16 }, this._t(`today.${k}`)), value);
      return { id: day[k], value };
    });
    const names = day.zones?.names ?? [], from = x + 8, wide = w - 8;
    if (names.length) g.append(svg("rect", { class: "track", x: from, y: y + 58, width: wide, height: 9, rx: 3 }));
    const zones = names.map(({ zone: id, name }, n) => {
      const last = n === names.length - 1, part = svg("rect", { class: "part", "data-zone": id, y: y + 58, height: 9, "fill-opacity": (1 - 0.62 * n / Math.max(1, names.length - 1)).toFixed(2) });
      const text = svg("text", { class: "z", x: last && n ? from + wide : from + n * wide / names.length, y: y + 88, ...(last && n ? { "text-anchor": "end" } : {}) });
      g.append(part, text);
      return { id, name, part, text };
    });
    root.append(g);
    return { day, numbers, zones, from, wide };
  }

  _kwh(v) { return v == null ? "—" : `${this._number(v, 1)} kWh`; }

  _fillToday() {
    const { day, numbers, zones, from, wide } = this._today, UNIT = { Wh: 0.001, MWh: 1000 };
    for (const { id, value } of numbers) {
      const s = this._state(id), v = s ? parseFloat(s.state) * (UNIT[s.attributes.unit_of_measurement] ?? 1) : NaN;
      value.textContent = this._kwh(Number.isFinite(v) ? v : null);
    }
    const kwh = day.zones && this._state(day.zones.entity)?.attributes.zones, of = zones.map((z) => (Number.isFinite(kwh?.[z.id]) ? kwh[z.id] : null)), all = of.reduce((a, v) => a + (v ?? 0), 0);
    let at = 0, rest = 100;
    zones.forEach(({ name, part, text }, n) => {
      const share = all > 0 && of[n] != null ? of[n] / all : null, percent = share == null ? null : n === zones.length - 1 ? rest : Math.round(share * 100);
      part.setAttribute("x", (from + at * wide).toFixed(1));
      part.setAttribute("width", ((share ?? 0) * wide).toFixed(1));
      at += share ?? 0;
      rest -= percent ?? 0;
      text.textContent = `${name} ${percent == null ? "—" : `${percent} % · ${this._kwh(of[n])}`}`;
    });
  }

  // The symbols and marks this picture uses.
  _legend() {
    const { blocks, lines } = this._diagram, row = (mark, words) => `<div class="legend"><i aria-hidden="true">${mark}</i><span>${esc(words)}</span></div>`;
    const symbol = (inner, box = "-22 -22 44 44", tone = "currentColor") => `<svg viewBox="${box}" class="sy" style="--tone:${tone}">${inner}</svg>`;
    return [
      ...KINDS.filter((k) => blocks.some((b) => b.kind === k)).map((k) => row(symbol(SYMBOL[k], "0 0 44 44", COLOR[k]), this._t(COLOR[k] ? `source.${k}` : `kind.${k}`))),
      lines.some((l) => l.on_when) ? row(symbol(`<path d="${CONTACT.off}"/><circle cx="-14" r="3.5"/><circle cx="14" r="3.5"/>`), this._t("legend.contact")) : "",
      lines.some((l) => l.ct) ? row(symbol('<path d="M-20 0H20"/><circle r="11"/>'), this._t("legend.ct")) : "",
      row(symbol('<path d="M-20 0H20" stroke-dasharray="6 7"/>'), this._t("legend.dashed")),
      row("≈", this._t("calculated")), row("~", this._t("estimated")),
    ].join("");
  }

  _show(id) {
    const before = this._open;
    this._open = id === before ? null : id;
    this._fill();
    if (this._open) this._body.querySelector(".panel button").focus();
    else this._body.querySelector(before === LEGEND ? ".key" : `[data-block="${before}"]`)?.focus();
  }

  // How much of its highest power a block gives, in percent; the sun can be stronger than the panels' rated power.
  _ofPeak(b) {
    const s = b.peak && this._state(sensorOf(b.id)), v = s ? parseFloat(s.state) : NaN;
    return Number.isFinite(v) ? Math.max(0, v) / b.peak * 100 : null;
  }
  // How far a block is filled, 0 to 100, or null where nobody knows.
  _level(b) {
    if (b.peak) { const p = this._ofPeak(b); return p === null ? null : Math.min(100, p); }
    const s = b.level && this._state(b.level), v = s ? parseFloat(s.state) : NaN;
    return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : null;
  }

  // What a block says under its name: [value, words].
  _says(b, now) {
    if (now.off.has(b.id)) return ["", this._t("no_power")];
    const s = this._state(sensorOf(b.id)), v = s ? Number(s.state) : null, idle = v != null && Math.abs(v) < IDLE;
    const mark = v == null ? "" : MARK[s.attributes.certainty] ?? "";
    let words = b.powered && v == null ? this._t("no_reading") : "", shown = v;
    if (v != null && (b.kind === "grid" || b.kind === "battery")) {
      shown = Math.abs(v);
      words = this._t(idle ? "rest" : b.kind === "grid" ? (v > 0 ? "buys" : "sells") : v > 0 ? "gives" : "charges");
    }
    if (b.kind === "inverter" && idle) words = this._t("no_flow");
    if (now.unknown.has(b.id)) words = this._t("position");
    const level = b.level && this._state(b.level);
    if (level) words = [`${this._number(Number(level.state), 0)} %`, words].filter(Boolean).join(", ");
    // Only the share: a switch whose position nobody knows has its own "?" on the line.
    if (b.peak && v != null) words = this._t("of_peak", { n: this._number(this._ofPeak(b), 0) });
    return [b.powered ? `${mark}${this._watts(shown)}` : "", words];
  }

  _fill() {
    const outage = this._hass.states[DIAGRAM].state === "outage", now = picture(this._diagram, readerOf(this._hass.states), outage);
    this._body.querySelector(".alarm").hidden = !outage;
    // While the picture is wider than its place, a sideways stroke scrolls it and is not the page's.
    const view = this._body.querySelector(".view");
    flag(view, "data-own-gesture", view.scrollWidth > view.clientWidth + 1);
    const show = (l, drawn) => {
      for (const { phase, base, run, arrow, a, contact, blade, ask } of drawn) {
        const w = phase ? l.wires.find((x) => x.phase === phase) : l, moves = !!w.power && !w.rest && !l.dashed;
        const wide = moves ? Math.min(9, 2.5 + Math.abs(w.power) / 450) : 1.5, color = w.main ? COLOR[w.main] : "", seen = color || themed("var(--muted)");
        flag(base, "data-main", moves && w.main);
        flag(base, "data-rest", w.rest);
        flag(base, "data-dashed", l.dashed);
        base.setAttribute("stroke-width", wide.toFixed(1));
        base.style.stroke = moves ? color : "";
        run.style.display = moves ? "" : "none";
        run.style.stroke = seen;
        run.setAttribute("stroke-width", wide.toFixed(1));
        flag(run, "data-back", w.power < 0);
        if (arrow) {
          const half = 3.5 + wide / 2;
          arrow.style.display = moves ? "" : "none";
          arrow.style.fill = seen;
          arrow.setAttribute("d", `M-6 ${-half}L7 0L-6 ${half}Z`);
          arrow.setAttribute("transform", `translate(${a.x} ${a.y}) rotate(${a.angle + (w.power < 0 ? 180 : 0)})`);
        }
        if (contact) {
          contact.setAttribute("data-position", l.position);
          contact.style.setProperty("--on", moves && color ? color : themed("var(--muted)"));
          blade.setAttribute("d", CONTACT[l.position]);
          if (ask) ask.textContent = l.position === "unknown" ? "?" : "";
        }
      }
    };
    now.lines.forEach((l, i) => show(l, this._lines[i].drawn));
    for (const { common, outputs, wire, contact, blade, ask } of this._changeovers) {
      const on = outputs.find((o) => now.lines[o.line].position === "on"), known = outputs.every((o) => now.lines[o.line].position !== "unknown");
      // The wire to it carries what the line in use does; without one it is dashed as they are.
      show(on ? now.lines[on.line] : { ...now.lines[outputs[0].line], power: null, main: null, dashed: true }, [wire]);
      const middle = outputs.reduce((a, o) => a + o.x, 0) / outputs.length, to = on ?? { x: middle, y: outputs[0].y - 4 };
      blade.setAttribute("d", `M${common.x} ${common.y}L${to.x} ${to.y}`);
      contact.setAttribute("data-position", on ? this._diagram.lines[on.line].to : "unknown");
      const main = on && now.lines[on.line].main;
      contact.style.setProperty("--on", main ? COLOR[main] : themed("var(--muted)"));
      ask.textContent = on || known ? "" : "?";
    }
    if (this._today) this._fillToday();
    this._diagram.blocks.forEach((b, i) => {
      const e = this._blocks[i];
      if (!e) return;
      const [value, words] = this._says(b, now);
      e.value.textContent = value || words;
      e.value.setAttribute("class", value ? "v" : "v only");
      if (e.note) e.note.textContent = value ? words : "";
      flag(e.g, "data-off", now.off.has(b.id));
      if (e.filled) {
        const level = this._level(b);
        // Where nobody knows it, the block looks as one without a level.
        flag(e.g, "data-level", level !== null);
        e.filled.style.display = level === null ? "none" : "";
        e.stops.forEach((stop, n) => stop.setAttribute("offset", `${Math.max(0, (level ?? 0) - (n < 2 ? 0.7 : 0))}%`));
      }
      // Circuits take the colour of what feeds them now.
      const fed = b.kind === "loads" && now.lines.filter((l) => l.main && (l.power > 0 ? l.to : l.from) === b.id).sort((x, y) => Math.abs(y.power) - Math.abs(x.power))[0];
      e.g.style.setProperty("--fed", fed ? COLOR[fed.main] : themed("var(--muted)"));
      e.g.setAttribute("aria-label", `${this._name(b)}: ${[value, words].filter(Boolean).join(", ")}. ${this._t("open", { name: this._name(b) })}`);
    });
    this._panel(now);
  }

  // The rows follow from the description alone, so their number never changes; what has no value now shows a dash.
  _panel(now) {
    const panel = this._body.querySelector(".panel"), b = this._diagram.blocks.find((x) => x.id === this._open), legend = this._open === LEGEND;
    panel.hidden = !b && !legend;
    if (panel.hidden) return;
    const name = legend ? this._t("legend.name") : this._name(b), of = `${this._open} ${this._language}`;
    // The button stays, and with it the focus.
    if (panel.dataset.of !== of) {
      panel.dataset.of = of;
      panel.setAttribute("aria-label", name);
      panel.innerHTML = `<div class="h">${esc(name)}<button type="button" aria-label="${esc(this._t("close"))}">✕</button></div><div class="rows">${legend ? this._legend() : ""}</div>`;
    }
    if (!legend) panel.querySelector(".rows").innerHTML = this._rows(b, now);
  }

  _rows(b, now) {
    const row = (name, value) => `<div class="k"><span>${esc(name)}</span> <b>${esc(value)}</b></div>`;
    const s = this._state(sensorOf(b.id)), [value, words] = this._says(b, now), rows = [];
    rows.push(row([words, value && s ? this._t(s.attributes.certainty ?? "measured") : ""].filter(Boolean).join(", ") || this._t("no_reading"), value || "—"));
    if (b.peak) rows.push(row(this._t("peak"), this._watts(b.peak)));
    for (const id of b.readings ?? []) {
      const r = this._hass.states[id], there = this._state(id), v = Number(there?.state);
      const text = !there ? "—" : Number.isFinite(v) && there.state !== "" ? `${this._number(v, Number.isInteger(v) || Math.abs(v) >= 100 ? 0 : 1)} ${there.attributes.unit_of_measurement ?? ""}` : there.state;
      rows.push(row(r?.attributes?.friendly_name ?? id, text));
    }
    // The largest part takes what rounding leaves, so that the parts add up.
    const mixOf = (shares) => {
      const part = Object.fromEntries(SOURCES.map((k) => [k, Math.round(shares[k] * 100)])), main = SOURCES.reduce((a, k) => (shares[k] > shares[a] ? k : a));
      part[main] += 100 - SOURCES.reduce((a, k) => a + part[k], 0);
      return SOURCES.filter((k) => part[k] > 0).map((k) => `${this._t(`source.${k}`)} ${part[k]} %`).join(", ");
    };
    const fed = [];
    let joined = false;
    for (const l of now.lines) {
      if (l.from !== b.id && l.to !== b.id) continue;
      const other = this._diagram.blocks.find((x) => x.id === (l.from === b.id ? l.to : l.from)), into = (l.to === b.id) === ((l.power ?? 0) >= 0), mark = l.estimated ? "~ " : "";
      const parts = l.shares && !l.dashed ? mixOf(l.shares) : "";
      if (other.kind === "junction" && !other.label) { joined = true; if (into && parts) fed.push(l); continue; }
      rows.push(row(this._t(into ? "from" : "to", { name: this._name(other) }), `${mark}${this._watts(l.power == null ? null : Math.abs(l.power))}${parts ? ` · ${mark}${parts}` : ""}`));
    }
    // Several lines from junctions feed a block as one.
    const all = fed.reduce((a, l) => a + Math.abs(l.power), 0);
    if (joined) rows.push(row(this._t("mix"), !all ? "—" : (fed.some((l) => l.estimated) ? "~ " : "") + mixOf(Object.fromEntries(SOURCES.map((k) => [k, fed.reduce((a, l) => a + Math.abs(l.power) * l.shares[k], 0) / all])))));
    return rows.join("");
  }
}

if (!customElements.get("installation-diagram-card")) customElements.define("installation-diagram-card", InstallationDiagramCard);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "installation-diagram-card")) window.customCards.push({ type: "installation-diagram-card", name: "installation-diagram-card", description: "The home's electrical installation: what flows where now, and from which source" });
