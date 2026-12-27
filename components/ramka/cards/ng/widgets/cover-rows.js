// Blinds and awnings in rows (v13 `.aw`): the name and where it stands, then three buttons, open,
// stop and close, each calling one service (cover.open_cover, stop_cover, close_cover). An awning
// rolls out when it opens, so its open button points down. Only the covers the screen shows; a cover
// that is not reachable has its buttons disabled.
//
//   opts: { covers: [{entity, label, status_label?}] }
import { attach, esc, header, shownDevices, hiddenHelper, callService, CONTROL_CSS } from "./base.js";
import { morph } from "./morph.js";
import { icon } from "../shell/icons.js";
import { tileState } from "./light-tiles.js";

const CSS = `${CONTROL_CSS}
:host { flex: none; padding:10px 14px; }
.ct { flex-wrap:wrap; gap:2px 8px; }
.ct span { overflow:visible; white-space:normal; }
.aw { padding: 4px 0; border-top: 1px solid var(--line); }
.aw:first-of-type { border-top: 0; }
.ah { display: flex; align-items: baseline; gap: 10px; font-size: var(--t-body); min-width: 0; }
.ah b { font-weight: 400; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.ah span { margin-left: auto; color: var(--muted); font-size: var(--t-sub); white-space: nowrap; }
.ah span.on { color: var(--tungsten); }
.ab { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-top: 3px; }
.ab button { height: 40px; border: 0; border-radius: 13px; background: var(--chip); cursor: pointer; display: grid; place-items: center; color: var(--text); }
.ab svg.i { width: 20px; height: 20px; }
@media (max-height: 660px) and (orientation: landscape) {
  :host { padding: 8px 12px; }
  .aw { display: grid; grid-template-columns: minmax(0, 1fr) 152px; align-items: center; gap: 6px; padding: 2px 0; }
  .ah { display: grid; gap: 1px; line-height:1.2; }
  .ah span { margin-left: 0; }
  .ab { margin: 0; gap: 4px; }
  .ab button { height: 44px; }
}
:host([data-form="phone"]) .ab button { height: 44px; }
`;

const SERVICES = { open: "cover.open_cover", stop: "cover.stop_cover", close: "cover.close_cover" };

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const covers = opts.covers ?? [];

  function update(c) {
    ctx = c;
    const shown = shownDevices(ctx, covers);
    const rows = shown.map((d) => {
      const s = tileState(ctx, { ...d, kind: "cover" });
      const awning = ctx.state(d.entity).attrs.device_class === "awning";
      const btn = (what, ic) => `<button data-e="${esc(d.entity)}" data-do="${what}" aria-label="${esc(ctx.t(`ng.controls.${what}`))}"${s.na ? " disabled" : ""}>${icon(ic)}</button>`;
      return `<div class="aw"><div class="ah"><b>${esc(d.label ?? d.entity)}</b><span${s.on ? ' class="on"' : ""}>${esc(s.word)}</span></div>`
        + `<div class="ab">${btn("open", awning ? "down" : "up")}${btn("stop", "stop")}${btn("close", awning ? "up" : "down")}</div></div>`;
    }).join("");
    const wind = opts.wind && ctx.state(opts.wind);
    const note = !wind || wind.value === "off" ? "" : wind.value === "on"
      ? ctx.t("ng.attention.wind")
      : ctx.t("ng.climate.wind") + " · " + ctx.t("ng.controls.not_reachable");
    morph(body, header(ctx.t("ng.controls.covers"), note, false) + rows);
  }

  body.addEventListener("click", (e) => {
    const el = e.target.closest?.("[data-do]");
    if (!el) return;
    e.stopPropagation();
    if (el.disabled) return;
    callService(ctx, SERVICES[el.dataset.do], { entity_id: el.dataset.e });
  });

  update(ctx);
  return { update, destroy() { body.remove(); }, get entities() { return [...covers.map((d) => d.entity), opts.wind, hiddenHelper(ctx)].filter(Boolean); } };
}
