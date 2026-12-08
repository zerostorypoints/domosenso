// Air: CO₂ in every room with a sensor, always in the order of the config, each a value, a word and
// a bar on 400–1600 ppm with marks at the raised and high limits. A place means one thing: rows
// never move when values change; only a value above the high limit turns coral. Near the sofa
// (`room` given) it is that room's CO₂ with its last 24 hours and the raised limit.
//
//   opts: { rooms: [{id, name, co2?, pm25?, voc?}], limits?: {raised, high} (input_number ids),
//           room?: id, far?: bool, screen?: bool, max?: number, now?: () => Date,
//           lines?: (ctx, room) => {text, high} }
//
// `far` (Ambient's overview across the room): the first FAR_ROOMS rooms of the config, larger, the
// unit once beside the title ("ppm CO₂", the values without it) and "+N" for the rest (the card
// leads to Air); not the note with the limits; the level one word; the values sized to the card.
// `screen` (with far, Ambient's Air screen, pages/ambient-air.js): the same block filling the
// screen, `max` rooms (4), the screen sizes (--v-scr-co2, --t-scr-*), two by two in portrait;
// `lines` gives each room one more line under its bar (the screen: its worst other reading).
import { attach, esc, header, value, numberOf, limitsOf, co2Level, onResize, roomName, CO2_SCALE } from "./base.js";
import { spark } from "./chart.js";
import { hourly } from "./history.js";

const CSS = `
.arow { flex: 1; display: grid; gap: var(--gap); align-items: end; margin-top: 8px; }
.ar { min-width: 0; }
.ar span, .ar em { display: block; font-size: var(--t-sub); color: var(--muted); font-style: normal; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ar b .v { display: inline; font-size: inherit; color: inherit; }
.ar b { display: block; font-size: var(--v-m); font-weight: 300; letter-spacing: -0.03em; margin: 4px 0 2px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ar b small { font-size: var(--t-body); color: var(--muted); margin-left: 4px; letter-spacing: 0; }
.ar.high b, .ar.high em { color: var(--alert); }
.abar2 { position: relative; height: 8px; border-radius: 4px; background: var(--chip); margin-top: 12px; }
.abar2 i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 4px; background: var(--muted); transition: width .6s ease; }
.ar.high .abar2 i { background: var(--alert); }
.abar2 u { position: absolute; top: -4px; bottom: -4px; width: 2px; margin-left: -1px; border-radius: 1px; background: var(--faint); }
/* Across the room (far). */
/* The card is the size container: the values follow its height and their column's width, so a
   short screen (a Companion WebView under its bars) shrinks them instead of cutting them off. */
:host([data-far]) { padding: 16px 22px; container-type: size; container-name: card; }
:host([data-far]) .ct b { font-size: var(--t-title-far); line-height: 1.1; }
:host([data-far]) .ct span[data-note] { font-size: var(--t-label-far); }
:host([data-far]) .arow { column-gap: 20px; margin-top: 2px; align-items: stretch; }
/* Each room a column: name and value on one line across the rooms, the bars on one line at the foot. */
:host([data-far]) .ar { display: flex; flex-direction: column; }
:host([data-far]) .ar > em { flex: 1 0 auto; }
:host([data-far]) .ar > span, :host([data-far]) .ar > em { font-size: var(--t-label-far); line-height: 1.15; }
:host([data-far]) .ar b { font-size: var(--v-co2-far); font-weight: 250; letter-spacing: -0.045em; line-height: .92; margin: 2px 0 0; }
:host([data-far]) .ar b small { display: none; }
/* Across the overview: the value at most what is left of the card's height after the title, the
   name, the one-word level and the bar, and what the column's width holds of four digits. */
:host([data-far]:not([data-screen])) .ar { container-type: inline-size; }
:host([data-far]:not([data-screen])) .ar b { font-size: min(var(--v-co2-far), 42cqw,
  calc((100cqh - max(var(--t-title-far) * 1.1, var(--t-label-far) * 1.25) - 2.3 * var(--t-label-far) - 30px) / .92)); }
:host([data-far]) .ar > em { white-space: nowrap; }
:host([data-far]) .abar2 { height: 12px; border-radius: 6px; margin: 8px 0 4px; }
:host([data-far]) .abar2 i { border-radius: 6px; }
:host([data-far]) .abar2 u { top: -5px; bottom: -5px; width: 3px; margin-left: -1.5px; }
/* Ambient's Air screen: the block full screen, read from a distance. */
:host([data-screen]) { padding: 22px 28px; }
:host([data-screen]) .ct b { font-size: var(--t-scr-name); }
:host([data-screen]) .ct span[data-note] { font-size: var(--t-scr-line); }
/* The rooms centred in the card, each bar right under its value (not at the card's foot). */
:host([data-screen]) .arow { column-gap: 28px; row-gap: 48px; margin-top: 14px; align-content: center; align-items: start; }
:host([data-screen]) .ar > em { flex: none; }
:host([data-screen]) .ar > span { font-size: var(--t-scr-name); line-height: 1.3; }
:host([data-screen]) .ar > em { font-size: var(--t-scr-line); }
:host([data-screen]) .ar b { font-size: var(--v-scr-co2); margin: 8px 0 4px; }
:host([data-screen]) .abar2 { height: 14px; border-radius: 7px; }
:host([data-screen]) .ar > strong { display: block; margin-top: 14px; min-height: 1.2em; font-size: var(--t-scr-name); font-weight: 400; line-height: 1.2; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:host([data-screen]) .ar > strong.high { color: var(--alert); }
.score { display: flex; align-items: baseline; gap: 8px; margin-top: 14px; }
.score b { font-size: var(--v-l); font-weight: 300; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.score span { font-size: var(--t-amb-pill); color: var(--muted); }
.score.high b { color: var(--alert); }
svg.spark { display: block; width: 100%; height: 46px; margin-top: 12px; overflow: visible; flex: none; }
.air-rows { margin-top: auto; display: flex; flex-direction: column; gap: 6px; }
.row { display: flex; align-items: baseline; gap: 8px; }
.row .n { font-size: var(--t-body); flex: 1; white-space: nowrap; }
.row .v { font-size: var(--t-amb-pill); font-variant-numeric: tabular-nums; }
.row .u { font-size: var(--t-cap); color: var(--muted); }
`;

const WORDS = { good: "ng.ambient.air_good", raised: "ng.ambient.air_raised", high: "ng.ambient.air_high" };
// Across the room one word each, so the level never takes a second line; the screen and near the
// sofa keep "high, open a window".
const FAR_WORDS = { ...WORDS, high: "ng.ambient.air_high_short" };
const pos = (v) => Math.min(1, Math.max(0, (v - CO2_SCALE.lo) / (CO2_SCALE.hi - CO2_SCALE.lo)));
const pct = (f) => `${(f * 100).toFixed(1)}%`;

export const FAR_ROOMS = 3;

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  host.dataset.go = "air";
  if (opts.far) host.dataset.far = "";
  if (opts.far && opts.screen) host.dataset.screen = "";
  const all = (opts.rooms ?? []).filter((r) => r.co2);
  const rooms = opts.far && !opts.room ? all.slice(0, opts.max ?? FAR_ROOMS) : all;
  const more = all.length - rooms.length;
  const near = !!opts.room;
  const room = near ? rooms.find((r) => r.id === opts.room) ?? null : null;
  const limitIds = [opts.limits?.raised, opts.limits?.high].filter(Boolean);
  const now = () => opts.now?.() ?? new Date();
  const words = opts.far && !opts.screen && !opts.room ? FAR_WORDS : WORDS;
  const word = (level) => (level ? ctx.t(words[level]) : "");
  let rows = null, asked = null, stopResize = () => {};

  if (near) {
    const extra = [["pm25", "ng.ambient.air_pm25", "µg/m³"], ["voc", "ng.ambient.air_voc", null]].filter(([k]) => room?.[k]);
    body.innerHTML = `${header(ctx.t("ng.rail.air"), "")}
      <div class="score"><b></b><span>${esc(ctx.t("ng.ambient.ppm_co2"))}</span></div>
      <svg class="spark" preserveAspectRatio="none" role="img"></svg>
      <div class="air-rows">${extra.map(([k, label, unit]) =>
        `<div class="row" data-k="${k}"><span class="n">${esc(ctx.t(label))}</span><span class="v"></span><span class="u">${unit ?? ""}</span></div>`).join("")}</div>`;
    stopResize = onResize(body.querySelector("svg.spark"), () => draw());
  } else {
    body.innerHTML = `${header(ctx.t("ng.rail.air"), "")}<div class="arow" style="grid-template-columns: repeat(${Math.max(1, rooms.length)}, minmax(0, 1fr))"></div>`;
  }
  const q = (s) => body.querySelector(s);

  function draw() {
    const svg = q("svg.spark");
    if (!svg || !room) return;
    const { raised, high } = limitsOf(ctx, opts.limits);
    const v = numberOf(ctx.state(room.co2));
    const vals = [...(rows?.[room.co2] ?? []).map((r) => r.mean), ...(v == null ? [] : [v])];
    svg.setAttribute("aria-label", ctx.t("ng.ambient.chart_co2", { limit: raised }));
    spark(svg, vals, co2Level(v, { raised, high }) === "high" ? "var(--alert)" : "var(--s3)",
      { levels: { raised, high, base: "var(--s3)" }, lo: CO2_SCALE.lo, hi: Math.max(900, ...vals.map((x) => x + 100)), limit: raised, label: ctx.t("ng.ambient.limit", { value: raised }) });
  }

  function updateNear() {
    const limits = limitsOf(ctx, opts.limits);
    const v = room ? numberOf(ctx.state(room.co2)) : null;
    const level = co2Level(v, limits);
    q("[data-note]").textContent = word(level);
    q(".score").classList.toggle("high", level === "high");
    q(".score b").textContent = value(v, 0);
    for (const row of body.querySelectorAll(".row")) {
      const n = numberOf(ctx.state(room[row.dataset.k]));
      row.querySelector(".v").textContent = value(n, 0);
    }
    draw();
    const ask = room ? hourly(ctx.hass, [room.co2], now().getTime()) : null;
    if (ask && ask !== asked) {
      asked = ask;
      ask.then((r) => { if (asked === ask) { rows = r; draw(); } });
    }
  }

  function updateFar() {
    const limits = limitsOf(ctx, opts.limits);
    q("[data-note]").textContent = opts.far
      ? [ctx.t("ng.ambient.ppm_co2"), more > 0 ? `+${more}` : ""].filter(Boolean).join(" · ")
      : ctx.t("ng.ambient.air_sub", limits);
    const row = q(".arow");
    // The screen in portrait: two by two (four values of 96 px do not fit side by side).
    const cols = opts.screen && ctx.size?.orientation === "portrait" && rooms.length > 2 ? 2 : Math.max(1, rooms.length);
    row.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    // The rows are built once, in the config's order, and only filled after: the bars glide.
    if (!row.children.length) {
      row.innerHTML = rooms.map((r) => `<div class="ar" data-room="${esc(r.id)}"><span>${esc(roomName(r))}</span>`
        + `<b><span class="v"></span><small>ppm</small></b><em></em><div class="abar2"><i></i><u></u><u></u></div>${opts.lines ? "<strong></strong>" : ""}</div>`).join("");
    }
    rooms.forEach((r, i) => {
      const el = row.children[i];
      const v = numberOf(ctx.state(r.co2));
      const level = co2Level(v, limits);
      el.classList.toggle("high", level === "high");
      el.querySelector(".v").textContent = value(v, 0);
      el.querySelector("em").textContent = word(level);
      el.querySelector(".abar2 i").style.width = v == null ? "0%" : pct(pos(v));
      const [raised, high] = el.querySelectorAll(".abar2 u");
      raised.style.left = pct(pos(limits.raised));
      high.style.left = pct(pos(limits.high));
      const line = opts.lines ? el.querySelector("strong") : null;
      if (line) {
        const { text, high: alert } = opts.lines(ctx, r) ?? {};
        line.textContent = text ?? "";
        line.classList.toggle("high", !!alert);
      }
    });
  }

  function update(c) {
    ctx = c;
    if (near) updateNear();
    else updateFar();
  }

  update(ctx);
  return {
    update,
    destroy() { stopResize(); body.remove(); },
    entities: near
      ? [room?.co2, room?.pm25, room?.voc, ...limitIds].filter(Boolean)
      : [...rooms.map((r) => r.co2), ...limitIds],
  };
}
