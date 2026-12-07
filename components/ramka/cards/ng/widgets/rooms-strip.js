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
.rm { flex: none; min-width: calc(var(--t-sub) * 5); }
.rm[hidden], .more[hidden] { display: none; }
.rm span { display: block; font-size: var(--t-sub); color: var(--muted); }
.rm b { display: block; font-size: var(--t-amb-pill); font-weight: 500; font-variant-numeric: tabular-nums; }
.rm b em { font-style: normal; font-weight: 400; font-size: var(--t-sub); color: var(--muted); margin-left: 8px; }
.rm.high b em { color: var(--alert); }
.more { flex: none; font-size: var(--t-amb-pill); font-weight: 500; color: var(--muted); font-variant-numeric: tabular-nums; }
.go { margin-left: auto; color: var(--faint); display: grid; flex: none; }
`;

// How many of the items fit in `room` px: all when they do, else as many as leave place for "+N".
export function fitCount(widths, room, moreWidth, gap = GAP) {
  const sum = (n) => widths.slice(0, n).reduce((s, w) => s + w, 0) + gap * n;
  if (sum(widths.length) <= room) return widths.length;
  let k = widths.length - 1;
  while (k > 0 && sum(k) + moreWidth + gap > room) k--;
  return k;
}

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  host.dataset.go = "climate";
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
    const inner = host.clientWidth - 40;   // the :host's padding, 20 px each side
    if (!(inner > 0)) return;
    const fixed = body.querySelector(".ol").offsetWidth + body.querySelector(".go").offsetWidth + GAP;
    more.textContent = ctx.t("ng.ambient.more_rooms", { count: items.length });
    more.hidden = false;
    const moreWidth = more.offsetWidth;
    more.hidden = true;
    const k = fitCount(items.map((el) => el.offsetWidth), inner - fixed, moreWidth);
    items.forEach((el, i) => { el.hidden = i >= k; });
    if (k < items.length) {
      more.textContent = ctx.t("ng.ambient.more_rooms", { count: items.length - k });
      more.hidden = false;
    }
  }
  const stopResize = onResize(host, fit);

  function update(c) {
    ctx = c;
    const limits = limitsOf(ctx, opts.limits);
    rooms.forEach((r, i) => {
      const t = r.temperature ? numberOf(ctx.state(r.temperature)) : null;
      const co2 = r.co2 ? numberOf(ctx.state(r.co2)) : null;
      const temp = !r.temperature ? "" : t == null ? "—" : `${value(t, 1)}°`;
      items[i].classList.toggle("high", co2Level(co2, limits) === "high");
      items[i].querySelector("b").innerHTML = `${temp}${r.co2 ? `<em>${value(co2, 0)} ppm</em>` : ""}`;
    });
    fit();
  }

  update(ctx);
  return {
    update,
    destroy() { stopResize(); body.remove(); },
    entities: [...rooms.flatMap((r) => [r.temperature, r.co2].filter(Boolean)), ...limitIds],
  };
}
