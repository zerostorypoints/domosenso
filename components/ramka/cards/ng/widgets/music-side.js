// The column beside Now playing (v13 `.next`): Up next where the player gives a queue (absent
// otherwise), what the hi-fi draws (the power meters, else the mains meter: "Hi-fi draws 86 W"), and
// the volume with its slider. The slider follows the finger and calls media_player.volume_set once,
// when the finger lifts; it is a `role="slider"`, so a swipe that starts on it steps no view.
//
//   mount(host, ctx, { media }) -> {update, destroy, entities}
import { attach, esc, header, callService, noCover } from "./base.js";
import { queueOf, drawsOf, metersOf } from "./music-data.js";

const CSS = `
.qlist { margin-top: 10px; }
.qi { display: flex; align-items: center; gap: 12px; padding: 12px 0; border-top: 1px solid var(--line); min-width: 0; }
.qi img, .qi .nocover { width: 54px; height: 54px; border-radius: 10px; object-fit: cover; flex: none; }
.qi .nocover span { display: none; }
.qi .nocover svg.i { width: 22px; height: 22px; }
.qi div { min-width: 0; }
.qi b { display: block; font-size: var(--t-body); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.qi span { display: block; font-size: var(--t-cap); color: var(--muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.qi em { margin-left: auto; font-style: normal; font-size: var(--t-cap); color: var(--faint); font-variant-numeric: tabular-nums; }
.draw { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); display: flex; justify-content: space-between; align-items: baseline; gap: 10px; font-size: var(--t-sub); color: var(--muted); }
.draw b { font-size: var(--v-xs); font-weight: 400; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.draw:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
.vol { margin-top: auto; padding-top: 14px; border-top: 1px solid var(--line); }
.vol .ct span.r { margin-left: auto; font-variant-numeric: tabular-nums; }
.slider { position: relative; height: 40px; border-radius: 14px; background: var(--chip); margin-top: 10px; overflow: hidden; cursor: pointer; touch-action: none; }
.slider i { position: absolute; inset: 0 auto 0 0; background: color-mix(in oklab, var(--tungsten) 55%, transparent); pointer-events: none; }
.slider[aria-disabled="true"] { opacity: .45; cursor: default; }
`;

const UP_NEXT = 2;

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const media = opts.media ?? {};
  let drag = null;

  function update(c) {
    ctx = c;
    if (drag != null) return;
    const s = ctx.state(media.player);
    const live = s.available && s.value !== "off";
    const queue = queueOf(ctx, media.player);
    let html = "";
    if (queue?.length) {
      const more = queue.length > UP_NEXT ? ctx.t("ng.music.more", { count: queue.length - UP_NEXT }) : "";
      html += header(ctx.t("ng.music.up_next"), more, false) + `<div class="qlist">`
        + queue.slice(0, UP_NEXT).map((i) => `<div class="qi">${i.image ? `<img alt="" src="${esc(i.image)}">` : noCover(null)}`
          + `<div><b>${esc(i.title)}</b><span>${esc(i.artist)}</span></div><em>${esc(i.duration)}</em></div>`).join("") + `</div>`;
    }
    html += drawsOf(ctx).map((d) => `<div class="draw"><span>${esc(d.name ? ctx.t("ng.music.draws", { name: d.name }) : ctx.t("ng.music.draws_hifi"))}</span><b>${esc(d.text)}</b></div>`).join("");
    const vol = live && s.attrs?.volume_level != null ? Math.round(Number(s.attrs.volume_level) * 100) : null;
    html += `<div class="vol"><div class="ct"><b>${esc(ctx.t("ng.music.volume"))}</b><span class="r">${vol == null ? "—" : `${vol} %`}</span></div>`
      + `<div class="slider" role="slider" aria-label="${esc(ctx.t("ng.controls.volume_label"))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${vol ?? 0}"${vol == null ? ' aria-disabled="true"' : ""}><i style="width:${vol ?? 0}%"></i></div></div>`;
    body.innerHTML = html;
  }

  const level = (e, el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : null;
  };
  const show = (el, v) => {
    el.querySelector("i").style.width = `${Math.round(v * 100)}%`;
    el.setAttribute("aria-valuenow", String(Math.round(v * 100)));
    const r = body.querySelector(".vol .r");
    if (r) r.textContent = `${Math.round(v * 100)} %`;
  };
  body.addEventListener("pointerdown", (e) => {
    const el = e.target.closest?.(".slider");
    if (!el || el.getAttribute("aria-disabled") === "true") return;
    const v = level(e, el);
    if (v == null) return;
    drag = v;
    el.setPointerCapture?.(e.pointerId);
    show(el, v);
  });
  body.addEventListener("pointermove", (e) => {
    const el = body.querySelector(".slider");
    if (drag == null || !el) return;
    const v = level(e, el);
    if (v != null) { drag = v; show(el, v); }
  });
  const end = (cancel) => {
    if (drag == null) return;
    const v = drag;
    drag = null;
    if (!cancel) callService(ctx, "media_player.volume_set", { entity_id: media.player, volume_level: Math.round(v * 100) / 100 });
    update(ctx);
  };
  body.addEventListener("pointerup", () => end(false));
  body.addEventListener("pointercancel", () => end(true));
  // A click that ends a slider press is the slider's, not the page's.
  body.addEventListener("click", (e) => { if (e.target.closest?.(".slider")) e.stopPropagation(); });

  update(ctx);
  return {
    update,
    destroy() { body.remove(); },
    entities: [media.player, ...metersOf(ctx.config).map((m) => m.entity)],
  };
}
