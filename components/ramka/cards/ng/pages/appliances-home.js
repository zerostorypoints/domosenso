// The whole home on one screen (SPEC-101): every device as a tile under the name of its room. A tap on a device is as on
// its room's own screen, one on the name leads there. All tiles are of one size, so the rooms stand in rows as they fit.
import { displayWord, meterIds, spaces } from "../widgets/appliance-data.js";
import { CURVE_CSS } from "../widgets/appliance-curve.js";
import { METERED_CSS, meteredTile } from "../widgets/appliance-metered.js";
import { openMachine } from "../widgets/appliance-sheet.js";
import { TILE_CSS, arrange, fitter, text } from "../widgets/appliance-tile.js";
import { icon } from "../shell/icons.js";
import { isResting } from "./appliances.js";

export const HOME = "whole-home";
// So many devices move here as they do in their room; more would be too much for a wall tablet, and for the eye.
const MOVING = 4;
const TICK_MS = 15000, HEAD = 44, GAP = 14, LEAST_W = 170, LEAST_H = 118;

// Rooms of so many tiles in rows of so many columns, in their order: [{at: column, span, row, rows}], and how many rows.
export function pack(sizes, cols) {
  const out = [];
  let row = 0, x = 0, high = 1;
  for (const n of sizes) {
    const span = Math.min(n, cols), rows = Math.ceil(n / cols);
    if (x && x + span > cols) { row += high; x = 0; high = 1; }
    out.push({ at: x, span, row, rows });
    x += span; high = Math.max(high, rows);
  }
  return { rooms: out, rows: row + high, heads: new Set(out.map((r) => r.row)).size };
}
// The columns that give the tiles the most of a room of w by h.
export function columnsOf(sizes, w, h) {
  let best = null;
  for (let c = 1; c <= sizes.reduce((a, b) => a + b, 0); c++) {
    const p = pack(sizes, c), tw = (w - (c - 1) * GAP) / c, th = (h - p.heads * HEAD - (p.rows - 1) * GAP) / p.rows;
    if (c > 1 && tw < LEAST_W) break;
    const size = Math.min(tw, th * .8);
    if (!best || size > best.size + 1) best = { ...p, cols: c, size, high: Math.max(LEAST_H, th) };
  }
  return best;
}

const CSS = `
.aph { height: 100%; display: grid; gap: ${GAP}px; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); overflow-y: auto; scrollbar-width: none; }
.aph .rm { display: flex; align-items: center; gap: 10px; height: ${HEAD - GAP}px; min-width: 0; margin: 0; padding: 0 4px; border: 0; background: none; color: var(--text); font: inherit; font-size: var(--t-lead); text-align: left; cursor: pointer; }
.aph .rm svg { flex: none; width: 20px; height: 20px; color: var(--muted); }
.aph .rm b { min-width: 0; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aph .rm span { margin-left: auto; color: var(--faint); white-space: nowrap; }
.aph .apt { cursor: pointer; -webkit-tap-highlight-color: transparent; }
.aph :is(.rm, .apt):focus-visible { outline: 2px solid var(--tungsten); outline-offset: -2px; }
${METERED_CSS}${CURVE_CSS}${TILE_CSS}`;

export function mountHome(host, ctx) {
  const style = document.createElement("style"), root = document.createElement("div");
  style.textContent = CSS; root.className = "aph"; host.append(style, root);
  const cards = new Map(), heads = new Map(), fitted = fitter(root);
  let all = [], few = false;
  const live = (m) => few && { machine: m, word: displayWord(ctx, m), motion: ctx.settings?.appliances_motion ?? "full", size: "page", asleep: isResting(ctx) };
  function draw() {
    const now = new Date(), { w = 1280, h = 800 } = ctx.size ?? {}, box = { w: root.clientWidth || w - 100, h: root.clientHeight || h - 90 };
    all = spaces(ctx);
    const plan = columnsOf(all.map((s) => s.machines.length), box.w, box.h);
    if (!plan) return;
    few = all.reduce((n, s) => n + s.machines.length, 0) <= MOVING;
    root.style.setProperty("--cols", plan.cols);
    // A row of names where a room begins, and rows of tiles.
    const lines = [], starts = new Set(plan.rooms.map((r) => r.row)), line = [];
    for (let r = 0; r < plan.rows; r++) { if (starts.has(r)) lines.push(`${HEAD - GAP}px`); lines.push(`${plan.high.toFixed(1)}px`); line[r] = lines.length; }
    root.style.gridTemplateRows = lines.join(" ");
    const els = [], shown = new Set();
    all.forEach((s, i) => {
      const p = plan.rooms[i];
      let head = heads.get(s.id);
      if (!head) { heads.set(s.id, head = document.createElement("button")); head.type = "button"; head.className = "rm"; head.dataset.room = s.id; head.innerHTML = `${icon(s.icon)}<b></b>`; }
      text(head.querySelector("b"), s.title);
      head.style.gridArea = `${line[p.row] - 1} / ${p.at + 1} / auto / span ${p.span}`;
      els.push(head);
      s.machines.forEach((m, n) => {
        let card = cards.get(m.id);
        if (!card) cards.set(m.id, card = meteredTile(() => ctx, m, () => fitted.fit(), { live }));
        card.write(m, now);
        card.el.style.gridArea = `${line[p.row + Math.floor(n / p.span)]} / ${p.at + 1 + (n % p.span)}`;
        shown.add(m.id); els.push(card.el);
      });
    });
    for (const [id, c] of cards) if (!shown.has(id)) { c.destroy(); cards.delete(id); }
    for (const [id, el] of heads) if (!all.some((s) => s.id === id)) { el.remove(); heads.delete(id); }
    arrange(root, els);
    fitted.set([...shown].map((id) => cards.get(id)));
  }
  root.addEventListener("click", (e) => {
    const m = e.target.closest?.("[data-machine]"), r = e.target.closest?.("[data-room]");
    if (m) openMachine(ctx, m.dataset.machine); else if (r) ctx.go({ page: "appliances", sub: r.dataset.room });
  });
  const timer = setInterval(draw, TICK_MS), seen = typeof ResizeObserver === "function" ? new ResizeObserver(draw) : null;
  draw(); seen?.observe(root);
  return { update(c) { ctx = c; draw(); }, onCover(c) { ctx = c; draw(); }, destroy() { clearInterval(timer); seen?.disconnect(); fitted.destroy(); for (const c of cards.values()) c.destroy(); host.replaceChildren(); },
    get entities() { return all.flatMap((s) => s.machines.flatMap((m) => [m.entity, ...meterIds(m)])); } };
}
