// Controls only owns the launcher. The shell follows the run across pages and Ambient.
import { attach, esc, CONTROL_CSS } from "./base.js";
import { icon } from "../shell/icons.js";

const CSS = `${CONTROL_CSS}
:host { flex:none; padding:0; }
:host([hidden]) { display:none; }
.btn { min-height:52px; width:100%; padding:0 16px; text-align:left; }
.btn span { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.btn svg:first-child { color:var(--tungsten); }
`;
export const QUICK = [5, 10, 20];

// "H:MM:SS" (Home Assistant's timer durations) in seconds; null when it is not one.
export function seconds(text) {
  const m = /^(-)?(\d+):(\d{1,2}):(\d{1,2})(?:\.\d+)?$/.exec(String(text ?? "").trim());
  if (!m) return null;
  return (Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4])) * (m[1] ? -1 : 1);
}
export const clock = (s) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const timers = opts.timers ?? [];
  const update = (c) => {
    ctx = c;
    const states = timers.map(t => c.state(t.entity).value);
    // Legacy Frame may own a badge without having a mapping for this helper.
    const native = window.__domosensoFrameTimerHost;
    const legacy = native?.managed === true && native.badgeHandoff !== true;
    host.hidden = !legacy && states.some(value => value === "active" || value === "paused");
    const name = timers.length === 1 ? timers[0].label : null;
    const disabled = !states.some(state => ["idle","active","paused"].includes(state));
    const label = disabled ? ctx.t("card.timers.unavailable") : name || ctx.t("ng.controls.timers");
    body.innerHTML = `<button class="btn" data-timers${disabled ? " disabled" : ""}>${icon("timer")}<span>${esc(label)}</span>${icon("plus")}</button>`;
  };
  body.addEventListener("click", e => {
    if (e.target.closest?.("[data-timers]")?.disabled === false) {
      e.stopPropagation();
      ctx.openSheet("timers");
    }
  });
  update(ctx);
  return { update, destroy() { body.remove(); }, entities: timers.map(t => t.entity) };
}
