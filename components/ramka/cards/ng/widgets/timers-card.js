// Timers (the inputs' `timers`): the running one with a ring of the time left and its label, and
// quick starts of 5, 10 and 20 minutes. A quick start calls timer.start once, with `duration`, on the
// timer shown (the running one, else the first). Paused, the ring stands at the time left.
//
//   opts: { timers: [{entity, label}], now?: () => Date }
import { attach, esc, header, callService, CONTROL_CSS } from "./base.js";

const CSS = `${CONTROL_CSS}
:host { flex:1; container-type:size; padding:9px 14px; justify-content:space-between; }
.tm > div { min-width:0; }
@container (max-height:138px) { .ct { display:none; } }
.tm svg.ring { max-height:38px; max-width:38px; }
.tm { display: flex; align-items: center; gap: 14px; margin-top:2px; min-width: 0; }
.tm svg.ring { width: 44px; height: 44px; flex: none; }
.tm b { display: block; font-size:var(--t-amb-now); font-weight: 300; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
.tm span { display: block; font-size: var(--t-sub); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tchips { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: auto; padding-top:4px; }
.tchips .btn { padding: 8px 0; font-size: var(--t-ctl); }
@media (max-height: 660px) and (orientation: landscape) {
  :host { padding: 6px 12px; }
  .tm { margin-top:0; }
  .tm > div { display: flex; align-items: center; gap: 8px; }
  .tm > div span { margin: 0; }
  .tm { gap: 8px; }
}
`;

export const QUICK = [5, 10, 20];
const R = 27, C = 2 * Math.PI * R;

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
const hhmmss = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}:00`;

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const timers = (opts.timers ?? []).filter((t) => t?.entity);
  const now = () => opts.now?.() ?? new Date();
  let tick = null;

  const running = () => timers.map((t) => ({ t, s: ctx.state(t.entity) })).filter(({ s }) => s.available && (s.value === "active" || s.value === "paused"));

  // The time left of a running timer, in seconds.
  function left({ s }) {
    if (s.value === "active") {
      const end = Date.parse(s.attrs.finishes_at);
      if (Number.isFinite(end)) return (end - now().getTime()) / 1000;
    }
    return seconds(s.attrs.remaining) ?? 0;
  }

  function draw() {
    const run = running();
    const first = run[0] ?? null;
    let row = `<div class="tm"><div><span>${esc(ctx.t("ng.controls.timer_none"))}</span></div></div>`;
    if (first) {
      const total = seconds(first.s.attrs.duration) ?? 0;
      const rest = left(first);
      const frac = total > 0 ? Math.min(1, Math.max(0, rest / total)) : 0;
      const label = first.t.label ?? first.t.entity;
      const sub = first.s.value === "paused" ? ctx.t("ng.controls.timer_paused", { label })
        : ctx.t("ng.controls.timer_of", { label, duration: ctx.t("ng.controls.minutes", { count: Math.round(total / 60) }) });
      row = `<div class="tm"><svg class="ring" viewBox="0 0 64 64" aria-hidden="true">`
        + `<circle cx="32" cy="32" r="${R}" fill="none" stroke="var(--chip)" stroke-width="6"/>`
        + `<circle cx="32" cy="32" r="${R}" fill="none" stroke="var(--tungsten)" stroke-width="6" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - frac)).toFixed(1)}" transform="rotate(-90 32 32)"/></svg>`
        + `<div><b class="tab">${esc(clock(rest))}</b><span>${esc(sub)}</span></div></div>`;
    }
    const target = first?.t ?? timers.find(t => ctx.state(t.entity).available);
    const chips = target ? `<div class="tchips">${QUICK.map((m) =>
      `<button class="btn" data-min="${m}" data-e="${esc(target.entity)}" aria-label="${esc(ctx.t("ng.controls.timer_start", { label: target.label ?? target.entity, count: m }))}">${esc(ctx.t("ng.controls.minutes", { count: m }))}</button>`).join("")}</div>` : "";
    const note = run.length ? ctx.t("ng.controls.timers_running", { count: run.length }) : "";
    body.innerHTML = header(ctx.t("ng.controls.timers"), note, false) + row + chips;
    return run.some(({ s }) => s.value === "active");
  }

  // Every second only the time and the ring move, so a tap on a quick start never meets a new button.
  function patch() {
    const first = running()[0];
    const b = body.querySelector(".tm b"), ring = body.querySelectorAll(".tm circle")[1];
    if (!first || !b || !ring) return;
    const total = seconds(first.s.attrs.duration) ?? 0;
    const rest = left(first);
    b.textContent = clock(rest);
    ring.setAttribute("stroke-dashoffset", (C * (1 - (total > 0 ? Math.min(1, Math.max(0, rest / total)) : 0))).toFixed(1));
  }

  function update(c) {
    ctx = c;
    clearInterval(tick);
    tick = null;
    if (draw()) tick = setInterval(patch, 1000);
  }

  body.addEventListener("click", (e) => {
    const el = e.target.closest?.("[data-min]");
    if (!el) return;
    e.stopPropagation();
    if (!ctx.state(el.dataset.e).available) return;
    callService(ctx, "timer.start", { entity_id: el.dataset.e, duration: hhmmss(Number(el.dataset.min)) });
  });

  update(ctx);
  return { update, destroy() { clearInterval(tick); body.remove(); }, entities: timers.map((t) => t.entity) };
}
