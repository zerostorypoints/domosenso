import { overviewAir } from "./air-data.js";
// The other rooms, in one strip near the sofa: each room's temperature, and its CO₂ where it has a
// sensor, in the order of the config; the room the Ramka hangs in is left out (it has its own
// card). A CO₂ above the high limit is coral, as everywhere. Names and values are never cut: the
// strip shows as many rooms as fit, in order, and ends with "+N" for the rest; the whole strip
// leads to Climate.
//
//   opts: { rooms: [{id, name, temperature?, co2?}], room?: id left out, limits?: {raised, high} }
import { attach, esc, value, numberOf, limitsOf, co2Level, roomName, onResize, CHEVRON } from "./base.js";

const GAP = 26;   // px between the strip's items, as the CSS below
const CSS = `
:host { flex-direction: row; align-items: center; gap: ${GAP}px; padding: 12px 20px; white-space: nowrap; }
.ol { font-size: var(--t-title); font-weight: 600; flex: none; }
.rm { flex: none; }   /* never shrinks: a name and its value are shown whole or not at all */
.rm[hidden], .more[hidden] { display: none; }
.rm span { display: block; font-size: var(--t-sub); color: var(--muted); }
.rm b { display: block; font-size: var(--t-amb-pill); font-weight: 500; font-variant-numeric: tabular-nums; }
.rm b:empty { display: none; }
.rm b em:first-child { margin-left: 0; }
.rm b em { font-style: normal; font-weight: 400; font-size: var(--t-sub); color: var(--muted); margin-left: 8px; }
.rm.high b em { color: var(--alert); }
.more { flex: none; font-size: var(--t-amb-pill); font-weight: 500; color: var(--muted); font-variant-numeric: tabular-nums; }
.go { margin-left: auto; color: var(--faint); display: grid; flex: none; }
/* A phone has the height for all of them: a line each. */
:host([data-form="phone"]) { flex-direction: column; align-items: stretch; gap: 0; white-space: normal; padding: 14px 18px; }
:host([data-form="phone"]) .rm { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 10px 0; border-top: 1px solid var(--line); }
:host([data-form="phone"]) .rm span { font-size: var(--t-body); color: var(--text); }
:host([data-form="phone"]) .ol { padding-bottom: 8px; }
:host([data-form="phone"]) .go { position: absolute; right: 18px; top: 16px; }
`;

// How many of the items fit in `room` px (each item's width plus one gap): all when they do, else
// the most that leave place for the "+N" item; `moreWidth(n)` is that item's width reading "+n".
export function fitCount(widths, room, moreWidth, gap = GAP) {
  const sum = (n) => widths.slice(0, n).reduce((s, w) => s + w + gap, 0);
  if (sum(widths.length) <= room) return widths.length;
  let k = widths.length - 1;
  while (k > 0 && sum(k) + moreWidth(widths.length - k) + gap > room) k--;
  return k;
}

// An element's laid-out width, with its fraction (offsetWidth rounds; a sum of rounded widths drifts).
const widthOf = (el) => el.getBoundingClientRect?.().width || el.offsetWidth || 0;

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  host.dataset.go = "climate";
  const air = overviewAir(ctx, opts.rooms);
  const rooms = (opts.rooms ?? []).filter((r) => r.id !== opts.room && (r.temperature || r.co2));
  const limitIds = [opts.limits?.raised, opts.limits?.high].filter(Boolean);

  body.innerHTML = `<span class="ol">${esc(ctx.t("ng.ambient.rooms"))}</span>`
    + rooms.map((r) => `<div class="rm"><span>${esc(roomName(r))}</span><b></b></div>`).join("")
    + `<span class="more" hidden></span><span class="go">${CHEVRON}</span>`;
  const items = [...body.querySelectorAll(".rm")];
  const more = body.querySelector(".more");

  // Measured with every room shown (hidden ones have no width), then the rest hidden. Before
  // layout (no width yet) every room stays shown.
  function fit() {
    items.forEach((el) => { el.hidden = false; });
    more.hidden = true;
    if (host.dataset.form === "phone") return;
    const inner = host.clientWidth - 40;   // the :host's padding, 20 px each side
    if (!(inner > 0)) return;
    // The title, then each shown item and "+N" after a gap, then the chevron after one more.
    const fixed = widthOf(body.querySelector(".ol")) + widthOf(body.querySelector(".go")) + GAP;
    const moreWidth = (n) => {
      more.textContent = ctx.t("ng.ambient.more_rooms", { count: n });
      more.hidden = false;
      const w = widthOf(more);
      more.hidden = true;
      return w;
    };
    const k = fitCount(items.map(widthOf), inner - fixed, moreWidth);
    items.forEach((el, i) => { el.hidden = i >= k; });
    if (k < items.length) {
      more.textContent = ctx.t("ng.ambient.more_rooms", { count: items.length - k });
      more.hidden = false;
    }
  }
  const stopResize = onResize(host, fit);
  // Widths change when the typeface arrives without the strip changing size: fit again then.
  const fonts = typeof document !== "undefined" ? document.fonts : null;
  fonts?.ready?.then(() => fit());
  fonts?.addEventListener?.("loadingdone", fit);

  function update(c) {
    ctx = c;
    const limits = limitsOf(ctx, opts.limits);
    rooms.forEach((r, i) => {
      const t = r.temperature ? numberOf(ctx.state(r.temperature)) : null;
      const visible = r.co2 && air.visible(ctx, r);
      const co2 = visible ? numberOf(ctx.state(r.co2)) : null;
      const temp = !r.temperature ? "" : t == null ? "—" : `${value(t, 1)}°`;
      items[i].classList.toggle("high", co2Level(co2, limits) === "high");
      items[i].querySelector("b").innerHTML = `${temp}${visible ? `<em>${value(co2, 0)} ppm</em>` : ""}`;
    });
    fit();
  }

  update(ctx);
  return {
    update,
    destroy() { stopResize(); fonts?.removeEventListener?.("loadingdone", fit); body.remove(); },
    entities: [...rooms.flatMap((r) => [r.temperature, r.co2].filter(Boolean)), ...limitIds, ...air.switches],
  };
}
