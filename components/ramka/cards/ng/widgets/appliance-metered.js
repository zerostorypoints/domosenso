// A tile (widgets/appliance-tile.js) that is a button and has the line of its machine's meter at its foot, where the tiles
// are high enough for it (`fitter`). refit: called when the line has come or gone. The rest is tile()'s.
import { CURVE_HTML, writeCurve } from "./appliance-curve.js";
import { readRun } from "./appliance-run.js";
import { tile } from "./appliance-tile.js";

export const METERED_CSS = `
.apt .curve { --axis: 52px; position: absolute; left: 16px; right: 20px; bottom: 16px; height: 30px; display: flex; }
.apt .curve[hidden], .apt .curve > :is(.hd, .when) { display: none; }
.apt .curve .marks em { font-size: var(--t-cap); margin-right: 8px; }
:not([data-curves]) > .apt .curve { display: none; }
[data-curves] > .apt .in { bottom: 50px; }
`;

export function meteredTile(ctxOf, machine, refit, options) {
  const it = tile("button", machine, options);
  it.el.dataset.machine = machine.id;
  it.el.setAttribute("aria-haspopup", "dialog");
  it.el.insertAdjacentHTML("beforeend", CURVE_HTML);
  const curve = it.el.lastElementChild;
  let m = machine, run = null, of, gone = false;
  function draw() {
    const was = curve.hidden;
    curve.hidden = !m.readings.power || !writeCurve(ctxOf(), curve, run, m, new Date());
    if (was !== curve.hidden) refit();
  }
  return { ...it, curve: () => !curve.hidden,
    // cv: the height the whole home has for the line under this tile's words.
    fit(all, own) { it.fit(all, own); it.el.toggleAttribute("data-line", own.cv > 0); it.el.style.setProperty("--cv", `${(own.cv ?? 0).toFixed(1)}px`); },
    write(one, now) {
      m = one;
      const key = m.since?.getTime();
      if (of !== key) { of = key; run = null; }
      it.write(ctxOf(), m, now);
      draw();
      if (m.readings.power && !(run?.whole && m.state === "done")) readRun(ctxOf().hass, m, now).then((read) => { if (gone || of !== key || !read || read === run) return; run = read; draw(); });
    },
    destroy() { gone = true; it.destroy(); } };
}
