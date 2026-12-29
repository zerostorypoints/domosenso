// The list behind the number (`appliances.more`, SPEC-101): the machines at rest that a room's screen has no place for,
// each a row with its state that opens its sheet. It keeps the machines it was opened with, so that no row changes its
// place under a finger; one that starts meanwhile says so.
import { registerSheet } from "../shell/sheets.js";
import { CHEVRON, esc } from "./base.js";
import { morph } from "./morph.js";
import { lines, machines } from "./appliance-data.js";
import { keepKeyboard, openMachine } from "./appliance-sheet.js";
import { restingCount, weightOf } from "./appliance-tile.js";

const SHEET = "appliances.more", TICK_MS = 15000;
// What has just appeared under a finger is not meant by the second tap of a double one.
const QUIET_MS = 400;

const CSS = `
.apm { width: 100%; min-height: 56px; padding: 8px 0; border: 0; border-top: 1px solid var(--line); background: none; color: var(--text); font: inherit; font-size: var(--t-title); text-align: left; cursor: pointer; display: flex; align-items: center; gap: 14px; }
.apm:first-of-type { border-top: 0; }
.apm b { flex: 1; min-width: 0; font-weight: 500; overflow-wrap: anywhere; }
.apm span { flex: none; font-size: var(--t-lead); color: var(--muted); font-variant-numeric: tabular-nums; }
.apm[data-weight="work"] span { color: var(--tungsten); }
.apm[data-weight="alert"] span { color: var(--alert); }
.apm svg { flex: none; width: 20px; height: 20px; color: var(--faint); }
.apm:focus-visible { outline: 2px solid var(--tungsten); outline-offset: 2px; border-radius: var(--r-ctl); }
`;

const among = (c, ids) => machines(c).filter((m) => ids.includes(m.id));
export function openResting(ctx, ids) {
  registerSheet(SHEET, {
    title: (c) => restingCount(c, among(c, ids)),
    mount(host, c) {
      const began = performance.now(), root = host.getRootNode();
      const list = () => among(c, ids).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
      host.innerHTML = `<style>${CSS}</style><div></div>`;
      function draw() {
        const now = new Date();
        morph(host.lastElementChild, list().map((m) => `<button type="button" class="apm" data-row="${esc(m.id)}" data-weight="${weightOf(m)}"><b>${esc(m.name)}</b><span>${esc(lines(c, m, now, { paid: false }).big)}</span>${CHEVRON}</button>`).join(""));
      }
      const onClick = (e) => { const b = e.target.closest?.("[data-row]"); if (b && performance.now() - began >= QUIET_MS) openMachine(c, b.dataset.row); };
      host.addEventListener("click", onClick);
      const release = keepKeyboard(host.closest(".card"), root, restingCount(c, among(c, ids))), timer = setInterval(draw, TICK_MS);
      draw();
      return {
        update(next) { c = next; draw(); },
        destroy() {
          clearInterval(timer); release();
          host.removeEventListener("click", onClick);
          root.querySelector?.(".apl [data-more]")?.focus({ preventScroll: true });
          host.replaceChildren();
        },
        get entities() { return list().map((m) => m.entity); },
      };
    },
  });
  ctx.openSheet(SHEET);
}
