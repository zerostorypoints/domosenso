// The whole home on one screen (SPEC-101): a card per room, in it the room's devices, each a picture with its words beside
// it. All machines are of one scale, an open door or not, and all words of one size. A tap on a device is as on its room's
// own screen, one on the card's head leads there, as does the row of rooms above (widgets/appliance-rooms.js).
import { displayWord, meterIds, spaces } from "../widgets/appliance-data.js";
import { CURVE_CSS } from "../widgets/appliance-curve.js";
import { fitBeside, fitTiles } from "../widgets/appliance-fit.js";
import { meteredTile } from "../widgets/appliance-metered.js";
import { openMachine } from "../widgets/appliance-sheet.js";
import { slotOf } from "../widgets/appliance-still.js";
import { TILE_CSS, arrange, fitter, text, tile } from "../widgets/appliance-tile.js";
import { CHEVRON } from "../widgets/base.js";
import { icon } from "../shell/icons.js";
import { isResting, modeOf } from "./appliances.js";

export const HOME = "whole-home";
// So many devices move here as they do in their room; more would be too much for a wall tablet, and for the eye.
const MOVING = 4;
const TICK_MS = 15000, HEAD = 44, FOOT = 6, GAP = 14, LEAST_W = 150;
// Where the machines would get smaller than SMALL the cards' heads give way: the row of rooms above has the large buttons.
const LOW_HEAD = 30, SMALL = 120;
// Across the room: a room's name is read from there too, and stays.
const FAR_HEAD = 58;
// On a phone the rooms are scrolled: a device is so high there at least.
const PHONE = 560, PHONE_H = 150;

// Rooms of so many devices as cards in bands of so many columns, in their order: [{rooms: [index], span, rows}]. A card
// is as wide as its devices in one row, or the whole band with rows of its own.
export function bandsOf(sizes, cols) {
  const out = [];
  let band = null;
  sizes.forEach((n, i) => {
    const span = Math.min(n, cols);
    if (!band || band.span + span > cols) out.push(band = { rooms: [], span: 0, rows: 1 });
    band.rooms.push(i); band.span += span; band.rows = Math.max(band.rows, Math.ceil(n / cols));
  });
  return out;
}
// The size of a device where the cards of a band fill its width: {w: of the narrowest, h: of all}.
export function cellOf(bands, { w, h }, head = HEAD) {
  const rows = bands.reduce((n, b) => n + b.rows, 0);
  return { w: Math.floor(Math.min(...bands.map((b) => (w - (b.rooms.length - 1) * GAP) / b.span))), h: Math.floor((h - bands.length * (head + FOOT) - (bands.length - 1) * GAP) / rows) };
}
// The columns that give the machines the most, and how the devices look in them: {bands, cols, cell, fit, head}.
export function planOf(sizes, tiles, box, px, o = {}) {
  const plan = columns(sizes, tiles, box, px, o, o.head ?? HEAD), tall = plan?.fit.tall ?? 0;
  if (!plan || o.head || tall >= SMALL || box.w < PHONE) return plan;
  const low = columns(sizes, tiles, box, px, o, LOW_HEAD);
  return !tall || (low.fit.tall ?? 0) > tall * 1.08 ? low : plan;
}
function columns(sizes, tiles, box, px, { slot, width }, head) {
  const all = sizes.reduce((a, b) => a + b, 0), phone = box.w < PHONE;
  let best = null, dense = null;
  for (let cols = 1; cols <= all; cols++) {
    const bands = bandsOf(sizes, cols), cell = cellOf(bands, box, head);
    if (cols > 1 && cell.w < LEAST_W) break;
    if (phone) cell.h = Math.max(cell.h, PHONE_H);
    const fit = fitBeside(tiles, cell, px, { slot, width });
    if (fit && fit.tall > (best?.fit.tall ?? 0) + 1) best = { bands, cols, cell, fit, head };
    const size = Math.min(cell.w, cell.h * 1.25);
    if (!dense || size > dense.size + 1) dense = { bands, cols, cell, size, head };
  }
  // Too many for whole machines with their words: each shows its telling part.
  return best ?? (dense && { ...dense, fit: fitTiles(tiles, dense.cell, px, { width, even: true }) });
}

const CSS = `
.aph { height: 100%; display: flex; flex-wrap: wrap; align-content: flex-start; gap: ${GAP}px; overflow-y: auto; scrollbar-width: none; }
.aph .rmc { box-sizing: border-box; flex: none; min-width: 0; display: flex; flex-direction: column; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); overflow: hidden; }
.aph .rm { flex: none; display: flex; align-items: center; gap: 10px; height: var(--head); min-width: 0; margin: 0; padding: 0 16px; border: 0; background: none; color: var(--text); font: inherit; font-size: var(--t-lead); text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.aph .rm svg { flex: none; width: 20px; height: 20px; color: var(--muted); }
.aph .rm svg:last-child { margin-left: auto; width: 18px; height: 18px; }
.aph .rm b { min-width: 0; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aph[data-far] :is(.rm, .apt) { cursor: inherit; }
.aph[data-far] .rm { padding: 0 22px; font-size: var(--t-scr-line); }
.aph[data-far] .rm svg { width: 26px; height: 26px; }
.aph[data-far] .rm svg:last-child { margin-left: 0; }
/* A narrow card keeps its name whole and does without the arrow. */
.aph .rmc { container-type: inline-size; }
@container (max-width: 210px) { .aph .rm svg:last-child { display: none; } }
.aph .ms { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(var(--in), minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); }
.aph .apt { border-radius: 0; background: none; box-shadow: none; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.aph .apt:not([data-first]) { border-left: 1px solid var(--divider); }
.aph :is(.rm, .apt):focus-visible { outline: 2px solid var(--tungsten); outline-offset: -2px; border-radius: var(--r-ctl); }
/* The words begin at the machine's upper edge, so that they are level from card to card. */
.aph .apt[data-form="beside"] .in { grid-template-rows: var(--tall); align-content: center; align-items: start; }
.aph .apt[data-form="beside"] .say { padding-top: calc(var(--tall) * .035); }
.aph .apt[data-form="beside"] .big { margin-top: .12em; line-height: 1.12; text-wrap: balance; }
.aph .apt[data-form="beside"] .ln { margin-top: .4em; }
/* The power since the start, under the words, with its clock. */
.aph .apt .curve { --axis: 58px; position: absolute; left: calc(30px + var(--pw)); right: 20px; bottom: calc((100% - var(--tall)) / 2 + var(--tall) * .04); height: var(--cv); }
.aph .apt .curve > .hd, .aph .apt:not([data-line]) .curve { display: none; }
.aph .apt .curve .marks em { font-size: var(--t-cap); margin-right: 10px; }
.aph .apt .curve .when { flex: none; display: flex; justify-content: space-between; margin: 7px 0 0 var(--axis); font-size: var(--t-cap); line-height: 1.2; color: var(--muted); font-variant-numeric: tabular-nums; }
.aph .apt .curve .when .at { display: none; }
${CURVE_CSS}${TILE_CSS}`;

// far: Ambient's screen (pages/ambient-appliances.js): larger words, no curves and nothing to press, so that a swipe begins anywhere.
export function mountHome(host, ctx, { far = false } = {}) {
  const style = document.createElement("style"), root = document.createElement("div");
  style.textContent = CSS; root.className = "aph"; root.toggleAttribute("data-far", far); host.append(style, root);
  const cards = new Map(), rooms = new Map();
  let all = [], few = false, drawing = false;
  const box = () => { const { w = 1280, h = 800 } = ctx.size ?? {}; return { w: root.clientWidth || w - 100, h: root.clientHeight || h - 90 }; };
  const live = (m) => few && { machine: m, word: displayWord(ctx, m), motion: ctx.settings?.appliances_motion ?? "full", size: "page", asleep: isResting(ctx) };
  // Where the cards stand follows from how the devices' words and pictures fit.
  function place(tiles, px, width) {
    const size = box();
    // A list that can scroll takes the finger from the swipe, also with nothing to scroll: the stage's own touch-action does
    // not reach into it. Only on a phone are the rooms higher than the screen.
    if (far) root.style.touchAction = size.w < PHONE ? "pan-y" : "none";
    const plan = planOf(all.map((s) => s.machines.length), tiles, size, px, { slot: Math.max(...all.flatMap((s) => s.machines.map(slotOf))), width, ...(far && { head: FAR_HEAD }) });
    for (const { rooms: at, span, rows } of plan.bands) for (const i of at) {
      const { el, list } = rooms.get(all[i].id), n = all[i].machines.length, own = Math.min(n, plan.cols);
      // A hair less than its share: a sum that is rounded up would break the band.
      el.style.width = `${((size.w - (at.length - 1) * GAP) * own / span - .05).toFixed(2)}px`;
      el.style.setProperty("--head", `${plan.head}px`);
      el.style.height = `${plan.head + FOOT + rows * plan.cell.h}px`;
      el.style.setProperty("--in", own);
      [...list.children].forEach((c, k) => c.toggleAttribute("data-first", k % own === 0));
    }
    return plan.fit;
  }
  const fitted = fitter(root, { box, far, plan: place });
  // A line that comes or goes while the rooms are written waits: not all of them have their card yet.
  const refit = () => { if (!drawing) fitted.fit(); };
  function draw() {
    drawing = true;
    try { write(); } finally { drawing = false; }
  }
  function write() {
    const now = new Date();
    all = spaces(ctx, { all: !far });      // across the room only what tells what it does
    few = all.reduce((n, s) => n + s.machines.length, 0) <= MOVING;
    const shown = new Set();
    for (const s of all) {
      let r = rooms.get(s.id);
      if (!r) {
        const el = document.createElement("div");
        el.className = "rmc";
        el.innerHTML = far ? '<div class="rm"><i></i><b></b></div><div class="ms"></div>' : `<button type="button" class="rm"><i></i><b></b>${CHEVRON}</button><div class="ms"></div>`;
        if (!far) el.firstChild.dataset.room = s.id;
        rooms.set(s.id, r = { el, list: el.lastChild, icon: null });
      }
      if (r.icon !== s.icon) { r.icon = s.icon; r.el.firstChild.firstElementChild.outerHTML = icon(s.icon); }
      text(r.el.querySelector("b"), s.title);
      const els = s.machines.map((m) => {
        let card = cards.get(m.id);
        if (!card) cards.set(m.id, card = far ? tile("div", m, { live, long: true }) : meteredTile(() => ctx, m, refit, { live, long: true }));
        if (far) card.write(ctx, m, now, { far }); else card.write(m, now);
        shown.add(m.id);
        return card.el;
      });
      arrange(r.list, els);
    }
    for (const [id, c] of cards) if (!shown.has(id)) { c.destroy(); cards.delete(id); }
    for (const [id, r] of rooms) if (!all.some((s) => s.id === id)) { r.el.remove(); rooms.delete(id); }
    arrange(root, all.map((s) => rooms.get(s.id).el));
    fitted.set([...shown].map((id) => cards.get(id)), { shape: all.map((s) => [s.id, s.machines.map(slotOf)]) });
  }
  if (!far) root.addEventListener("click", (e) => {
    const m = e.target.closest?.("[data-machine]"), r = e.target.closest?.("[data-room]");
    if (m) openMachine(ctx, m.dataset.machine); else if (r) ctx.go({ page: "appliances", sub: r.dataset.room });
  });
  const timer = setInterval(draw, TICK_MS);
  draw();
  return { update(c) { ctx = c; draw(); }, onCover(c) { ctx = c; draw(); }, destroy() { clearInterval(timer); fitted.destroy(); for (const c of cards.values()) c.destroy(); host.replaceChildren(); },
    get entities() { return [...all.flatMap((s) => s.machines.flatMap((m) => [m.entity, ...meterIds(m)])), modeOf(ctx.config), ctx.config.helpers?.appliances_motion].filter(Boolean); } };
}
