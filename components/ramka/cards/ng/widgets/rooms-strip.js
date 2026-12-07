// The other rooms, in one strip near the sofa: each room's temperature, and its CO₂ where it has a
// sensor, in the order of the config; the room the Ramka hangs in is left out (it has its own
// card). A CO₂ above the high limit is coral, as everywhere.
//
//   opts: { rooms: [{id, name, temperature?, co2?}], room?: id left out, limits?: {raised, high} }
import { attach, esc, value, numberOf, limitsOf, co2Level, roomName, CHEVRON } from "./base.js";

const CSS = `
:host { flex-direction: row; align-items: center; gap: 26px; padding: 12px 20px; white-space: nowrap; }
.ol { font-size: var(--t-title); font-weight: 600; flex: none; }
.rm { min-width: 0; }
.rm span { display: block; font-size: var(--t-sub); color: var(--muted); overflow: hidden; text-overflow: ellipsis; }
.rm b { display: block; font-size: var(--t-amb-pill); font-weight: 500; font-variant-numeric: tabular-nums; }
.rm b em { font-style: normal; font-weight: 400; font-size: var(--t-sub); color: var(--muted); margin-left: 8px; }
.rm.high b em { color: var(--alert); }
.go { margin-left: auto; color: var(--faint); display: grid; flex: none; }
`;

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  host.dataset.go = "climate";
  const rooms = (opts.rooms ?? []).filter((r) => r.id !== opts.room && (r.temperature || r.co2));
  const limitIds = [opts.limits?.raised, opts.limits?.high].filter(Boolean);

  function update(c) {
    ctx = c;
    const limits = limitsOf(ctx, opts.limits);
    body.innerHTML = `<span class="ol">${esc(ctx.t("ng.ambient.rooms"))}</span>${rooms.map((r) => {
      const t = r.temperature ? numberOf(ctx.state(r.temperature)) : null;
      const co2 = r.co2 ? numberOf(ctx.state(r.co2)) : null;
      const high = co2Level(co2, limits) === "high";
      const temp = !r.temperature ? "" : t == null ? "—" : `${value(t, 1)}°`;
      return `<div class="rm${high ? " high" : ""}"><span>${esc(roomName(r))}</span><b>${temp}${r.co2 ? `<em>${value(co2, 0)} ppm</em>` : ""}</b></div>`;
    }).join("")}<span class="go">${CHEVRON}</span>`;
  }

  update(ctx);
  return {
    update,
    destroy() { body.remove(); },
    entities: [...rooms.flatMap((r) => [r.temperature, r.co2].filter(Boolean)), ...limitIds],
  };
}
