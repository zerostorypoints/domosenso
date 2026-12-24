// Actions (the inputs' `actions`: a gate, a garage, a scene): one button each, a tap calls its one
// service. An action marked `confirm` asks first, in the card: the question with Yes and Cancel; only
// Yes calls the service.
//
//   opts: { actions: [{entity, label, icon?, service, confirm?: question}] }
import { attach, esc, header, callService, CONTROL_CSS } from "./base.js";

const CSS = `${CONTROL_CSS}
:host { flex:none; padding:10px 14px; }
.acts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 0; }
.acts .btn:only-child { grid-column:1 / -1; }
.acts .btn { padding: 12px 10px; min-width: 0; }
.acts .btn span { white-space: normal; overflow-wrap:anywhere; }
.acts ha-icon { --mdc-icon-size: 20px; color: var(--tungsten); flex: none; }
.ask { margin-top: 0; display: flex; flex-direction: column; gap: 5px; }
.ask p { margin: 0; font-size: var(--t-body); }
.ask div { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ask .yes { background: var(--text); color: var(--bg); }
@media (max-height: 660px) and (orientation: landscape) {
  :host { padding: 6px 12px; }
  .ask .btn { padding: 9px 0; }
}
`;

export function mount(host, ctx, opts = {}) {
  const body = attach(host, CSS);
  const actions = (opts.actions ?? []).filter((a) => a?.entity && a?.service);
  // An unused HA scene or button has state "unknown" until first pressed.
  const enabled = a => {
    const value = ctx.hass?.states?.[a.entity]?.state;
    return !!value && value !== "unavailable" && (value !== "unknown" || /^((input_)?button|scene)\./.test(a.entity));
  };
  let asking = null;    // the index of the action that asks

  function update(c) {
    ctx = c;
    if (asking != null && !enabled(actions[asking])) asking = null;
    const a = asking == null ? null : actions[asking];
    const content = a
      ? `<div class="ask"><p>${esc(a.confirm === true || !a.confirm ? ctx.t("ng.controls.confirm", { label: a.label ?? a.entity }) : a.confirm)}</p>`
        + `<div><button class="btn yes" data-yes>${esc(ctx.t("ng.controls.confirm_yes"))}</button><button class="btn" data-no>${esc(ctx.t("ng.controls.confirm_no"))}</button></div></div>`
      : `<div class="acts">${actions.map((x, i) =>
        `<button class="btn" data-a="${i}"${enabled(x) ? "" : " disabled"}>${x.icon ? `<ha-icon icon="${esc(x.icon)}"></ha-icon>` : ""}<span>${esc(x.label ?? x.entity)}</span></button>`).join("")}</div>`;
    body.innerHTML = (actions.length > 1 ? header(ctx.t("ng.controls.actions"), "", false) : "") + content;
  }

  body.addEventListener("click", (e) => {
    const el = e.target.closest?.("[data-a], [data-yes], [data-no]");
    if (!el) return;
    e.stopPropagation();
    if (el.matches("[data-no]")) { asking = null; update(ctx); return; }
    const i = el.matches("[data-yes]") ? asking : Number(el.dataset.a);
    const a = actions[i];
    if (!a || !enabled(a)) return;
    if (el.matches("[data-a]") && a.confirm) { asking = i; update(ctx); return; }
    asking = null;
    callService(ctx, a.service, { entity_id: a.entity });
    update(ctx);
  });

  update(ctx);
  return { update, destroy() { body.remove(); }, entities: actions.map((a) => a.entity) };
}
