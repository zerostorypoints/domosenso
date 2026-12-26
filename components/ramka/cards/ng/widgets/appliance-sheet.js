// One machine's sheet (`appliance.<id>`, SPEC-101), opened by a tap on its card: what it does, everything it reports,
// and, where its inputs name them, its buttons and settings.
//
// Start, Pause, Resume and Stop act only when held for a second (hold-button.js); a setting takes two taps, one that
// opens it and one that chooses. Whether a command may go is judged by Home Assistant's states at that moment, not by
// what is drawn, and one that may not says why in a sentence (appliance-command.js). Start also means the settings it was
// pressed with: one that changes under the finger ends the hold. A button belongs to one state of
// the machine: a reading that arrives leaves it and the finger on it alone, another state takes it away.
// A screen with `appliance_control: false` only shows: no button, no list, and no word about remote control.
import { registerSheet, sheetOf } from "../shell/sheets.js";
import { icon } from "../shell/icons.js";
import { morph } from "./morph.js";
import { CHEVRON, esc } from "./base.js";
import { holdButton } from "./hold-button.js";
import { clock, lines, machines, span } from "./appliance-data.js";
import { KINDS } from "./appliance-kinds.js";
import { actionsOf, commandOf, mayControl, readCommand, refusal, send, startsWith, waiting, watchCommands } from "./appliance-command.js";

export { actionsOf } from "./appliance-command.js";

const TICK_MS = 15000, SAY_MS = 8000;
// What has just appeared under a finger is not meant by the second tap of a double one.
const QUIET_MS = 400;
const ICON = { start: "play", pause: "pause", resume: "play", stop: "stop" };
const CHOICES = ["program", "temperature", "spin"];
const READINGS = ["power", "voltage", "current", "energy", "temperature", "humidity", "water"];
const SECONDS = { s: 1, min: 60, h: 3600 };
// An entity that counts in seconds or minutes is stepped by a quarter of an hour, in whole steps of its own.
const FINE_S = 300, COARSE_S = 900;

const CSS = `
.sheet .card:focus { outline: none; }
.aps { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr); gap: 32px; }
.aps[data-single], .aps[data-narrow] { grid-template-columns: minmax(0, 1fr); }
.aps-now { align-self: start; min-width: 0; }
.aps:not([data-narrow]) .aps-now { position: sticky; top: 0; }
.aps-now .ph { font-size: var(--t-amb-now); color: var(--muted); }
.aps-now .big { display: block; font-size: var(--v-m); line-height: 1.08; font-weight: 300; letter-spacing: -.03em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.aps[data-state="error"] .big { color: var(--alert); }
.aps-now .sm { margin-top: 10px; font-size: var(--t-lead); line-height: 1.45; color: var(--muted); font-variant-numeric: tabular-nums; }
.aps-help { margin-top: 20px; font-size: var(--t-lead); line-height: 1.45; }
.aps-acts { display: flex; align-items: flex-start; gap: 28px; margin-top: 26px; padding: 0 8px; }
.aps-act { flex: none; min-width: var(--d-hold); padding: 8px 4px 4px; border: 0; background: none; color: var(--text); font: inherit; font-size: var(--t-title); font-weight: 500; cursor: pointer;
  display: flex; flex-direction: column; align-items: center; gap: 14px; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
.aps-act .disc { --d: var(--d-hold); --fill: var(--tungsten); position: relative; width: var(--d); height: var(--d); border-radius: 50%; display: grid; place-items: center; background: var(--chip); }
.aps-act .disc::after { content: ""; position: absolute; inset: -8px; border-radius: 50%; background: conic-gradient(var(--fill) calc(var(--hold, 0) * 1turn), var(--divider) 0);
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 6px), black calc(100% - 5px)); mask: radial-gradient(farthest-side, transparent calc(100% - 6px), black calc(100% - 5px)); }
.aps-act .disc svg.i { width: 38%; height: 38%; }
/* Stop ends a wash: small, quiet and apart from the button that goes on with it. */
.aps-act[data-act="stop"] { margin-left: auto; min-width: var(--h-ctl); font-size: var(--t-sub); font-weight: 400; color: var(--muted); }
.aps-act[data-act="stop"] .disc { --d: var(--d-hold-stop); --fill: var(--text); background: none; }
.aps-act[data-act="stop"] .disc svg.i { width: 54%; height: 54%; }
.aps-act:only-child { margin-left: 0; }
.aps-act:focus-visible, .aps-rows button:focus-visible { outline: 2px solid var(--tungsten); outline-offset: 2px; border-radius: var(--r-ctl); }
.aps button[aria-disabled="true"] { opacity: .45; cursor: default; }
.aps-note { min-height: 3em; margin: 16px 0 0; font-size: var(--t-lead); line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; }
.aps-acts[hidden] + .aps-note:empty { display: none; }
.aps-note[data-kind="wrong"] { color: var(--alert); }
.aps-rows { min-width: 0; }
.aps-row { border-top: 1px solid var(--line); }
.aps-row:first-child { border-top: 0; }
.aps-rows .rw { width: 100%; min-height: 52px; padding: 8px 0; border: 0; background: none; color: var(--text); font: inherit; font-size: var(--t-lead); text-align: left; display: flex; align-items: center; gap: 14px; }
.aps-rows button.rw { cursor: pointer; }
.aps-rows .k { flex: none; color: var(--muted); }
.aps-rows .v { flex: 1; min-width: 0; text-align: right; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.aps-rows .rw svg.i { color: var(--faint); transform: rotate(90deg); }
.aps-rows .rw[aria-expanded="true"] svg.i { transform: rotate(-90deg); }
.aps-list { display: flex; flex-wrap: wrap; gap: 8px; padding: 4px 0 16px; }
.aps-list button { min-height: var(--h-ctl); min-width: var(--h-ctl); padding: 8px 16px; border: 1px solid transparent; border-radius: var(--r-ctl); background: var(--chip); color: var(--text); font: inherit; font-size: var(--t-body); text-align: left; cursor: pointer; }
.aps-list button[aria-pressed="true"] { background: var(--chip-chosen-bg); color: var(--chip-chosen-fg); border-color: var(--chip-chosen-edge); }
.aps-delay { align-items: center; }
.aps-delay .now { flex: 1 1 130px; text-align: center; font-size: var(--t-lead); font-variant-numeric: tabular-nums; }
.aps-delay button { display: grid; place-items: center; }
.aps-delay [data-set] { flex: 1 1 100%; background: var(--seg-selected-bg); color: var(--seg-selected-fg); }
@media (prefers-reduced-motion: no-preference) {
  .aps-act .disc { transition: transform .15s ease; }
  .aps-act[data-held] .disc { transform: scale(.95); }
}
`;

const sheetId = (id) => `appliance.${id}`;

// The delay's entity: its value and limits, and how far one tap goes; null for one that is not there or counts in a unit we do not know.
function delayOf(ctx, m) {
  const id = m.controls.delay, s = id ? ctx.state(id) : null, a = s?.attrs ?? {}, unit = SECONDS[a.unit_of_measurement], value = Number(s?.value);
  if (!s?.available || !unit || !Number.isFinite(value)) return null;
  const min = Number(a.min ?? 0), own = Number(a.step) > 0 ? Number(a.step) : 1;
  const step = own * unit >= FINE_S ? own : own * Math.ceil(COARSE_S / (own * unit));
  return { value, min, max: Number(a.max ?? 100), step, unit };
}
// The next value on the entity's grid, within its limits.
function stepped(d, from, dir) {
  const n = (from - d.min) / d.step, k = dir > 0 ? Math.floor(n + 1e-6) + 1 : Math.ceil(n - 1e-6) - 1, last = Math.floor((d.max - d.min) / d.step + 1e-6);
  return +(d.min + Math.min(last, Math.max(0, k)) * d.step).toFixed(6);
}

const sheetFor = (id) => {
  const find = (ctx) => machines(ctx).find((m) => m.id === id);
  return {
    title: (ctx) => find(ctx)?.name ?? "",
    sub(ctx) { const m = find(ctx), s = m && lines(ctx, m, new Date()); return s && s.status !== s.big ? s.status : ""; },
    mount(host, ctx) { return mount(host, ctx, find); },
  };
};

export function openMachine(ctx, id) {
  // What a page of Ramka controls already is controlled there.
  const m = machines(ctx).find((one) => one.id === id), page = m && KINDS[m.kind].page;
  if (page && m.player && m.player === ctx.config.media?.player) { ctx.go({ page }); return; }
  if (!sheetOf(sheetId(id))) registerSheet(sheetId(id), sheetFor(id));
  ctx.openSheet(sheetId(id));
}

// A dialog has the keyboard to itself while it is open: Escape closes it, Tab stays in it. Returns what ends that.
export function keepKeyboard(card, root, label) {
  if (!card) return () => {};
  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); card.querySelector(".x")?.click(); return; }
    if (e.key !== "Tab") return;
    const all = [...card.querySelectorAll("button")], here = root.activeElement;
    const to = e.shiftKey ? (here === all[0] || here === card ? all.at(-1) : null) : here === all.at(-1) ? all[0] : null;
    if (to) { e.preventDefault(); to.focus(); }
  };
  card.tabIndex = -1;
  card.setAttribute("aria-label", label);
  card.addEventListener("keydown", onKey);
  card.focus({ preventScroll: true });
  return () => card.removeEventListener("keydown", onKey);
}

function mount(host, ctx, find) {
  const t = (key, vars) => ctx.t(`ng.appliances.${key}`, vars);
  host.innerHTML = `<style>${CSS}</style><div class="aps"><div class="aps-now"><div class="ph"></div><b class="big"></b><div class="sm"></div><div class="aps-help"></div><div class="aps-acts"></div>`
    + '<p class="aps-note" role="status"></p></div><div class="aps-rows"></div></div>';
  const $ = (s) => host.querySelector(s), box = $(".aps"), acts = $(".aps-acts"), rows = $(".aps-rows"), note = $(".aps-note");
  const root = host.getRootNode(), card = host.closest(".card");
  let m = find(ctx), holds = [], shown = null, open = null, said = null, quiet = 0, hush = null;
  // The delay's row, and the delay chosen in it and not yet taken over by the machine: {value, unit}. It outlives a blink of the
  // entity and other rows; without it Start would begin at once what somebody meant for later.
  let delayOpen = false, draft = null, begun = null;

  const words = (el, s) => { el.hidden = !s; if (el.textContent !== s) el.textContent = s; };
  const rest = () => { quiet = performance.now() + QUIET_MS; };
  const word = (entity, value) => { const s = ctx.hass.states[entity]; return typeof ctx.hass.formatEntityState === "function" ? ctx.hass.formatEntityState(s, value) : [value ?? s.state, s.attributes?.unit_of_measurement].filter(Boolean).join(" "); };
  const editable = () => mayControl(ctx) && m.state === "ready" && m.remote !== false && m.contact !== false;

  function say(key, wrong) {
    clearTimeout(hush);
    said = key ? { text: t(`sheet.${key}`), wrong } : null;
    if (said) hush = setTimeout(() => { said = null; draw(); }, SAY_MS);
  }
  // A command, or why there is none. While one is on its way the note says so already.
  function order(o) {
    const unset = o.role === "start" && draft && (delayOf(ctx, m) ? "draft" : "draft_away");
    const why = unset || send(ctx, { entity: m.entity, ...o });
    say(why && why !== "busy" ? `refused.${why}` : null);
    draw();
  }
  // What a hold on Start no longer means ends it.
  function drawHold(gone) {
    const held = holds.find((h) => h.active);
    if (!held || begun?.seen === undefined || (!gone && refusal(ctx, begun) !== "settings")) return;
    held.cancel();
    say("refused.settings");
  }

  function drawActs() {
    const roles = !mayControl(ctx) || m.contact === false || m.remote === false ? [] : actionsOf(m), key = `${m.state} ${roles}`;
    if (key !== shown) {
      if (holds.some((h) => h.active)) say(`refused.${refusal(ctx, { entity: m.entity, state: shown.split(" ")[0] }) ?? "changed"}`);
      holds.forEach((h) => h.destroy());
      const state = m.state;
      acts.innerHTML = roles.map((r) => `<button type="button" class="aps-act" data-act="${r}" aria-description="${esc(t("sheet.hold"))}"><span class="disc">${icon(ICON[r])}</span><span>${esc(t(`sheet.act.${r}`))}</span></button>`).join("");
      holds = [...acts.children].map((el) => holdButton(el, {
        onBegin: () => { begun = { entity: m.entity, role: el.dataset.act, state, ...(el.dataset.act === "start" && { seen: startsWith(ctx.hass, m) }) }; },
        onHold: () => order(begun), onShort: () => { say("hold"); draw(); } }));
      acts.hidden = !roles.length;
      shown = key;
    }
    let help = "";
    if (m.contact === false && m.state !== "done") help = t("sheet.help.offline");
    else if (["off", "done", "error", "offline"].includes(m.state)) help = t(`sheet.help.${m.state}`);
    else if (mayControl(ctx) && m.remote === false && Object.values(m.controls).some((id) => /^(button|select|number)\./.test(id))) help = t(`sheet.remote.${m.kind}`);
    words($(".aps-help"), help);
  }

  const inWords = (d, value) => (value > 0 ? t("sheet.delayed", { span: span(ctx, value * d.unit * 1000), time: clock(ctx, new Date(Date.now() + value * d.unit * 1000), new Date()) }) : t("sheet.no_delay"));

  function rowHtml(role, label, value, list, wide = open?.role === role) {
    if (list === undefined) return `<div class="aps-row"><div class="rw"><span class="k">${esc(label)}</span><span class="v">${esc(value)}</span></div></div>`;
    return `<div class="aps-row"><button type="button" class="rw" data-role="${role}" aria-expanded="${wide}"><span class="k">${esc(label)}</span><span class="v">${esc(value)}</span>${CHEVRON}</button>${wide ? list() : ""}</div>`;
  }
  const optionsOf = (role) => JSON.stringify([m.controls[role], ctx.hass.states[m.controls[role]]?.attributes?.options]);
  function drawRows() {
    const may = editable(), out = [], delay = m.state === "ready" ? delayOf(ctx, m) : null;
    // A list that is no longer what was opened closes: a tap must not meet another option than it aimed at.
    if (open && (!may || optionsOf(open.role) !== open.options)) { open = null; rest(); }
    if (draft && delay && Math.abs(delay.value - draft.value) < 1e-6) { draft = null; delayOpen = false; rest(); }
    const unfit = draft && delay && (draft.unit !== delay.unit || draft.value < delay.min || draft.value > delay.max);
    if (unfit || (draft && ["delayed", "running", "paused"].includes(m.state))) { draft = null; delayOpen = false; rest(); }
    drawHold(unfit);
    for (const role of CHOICES) {
      const id = m.controls[role], s = ctx.hass.states[id], pick = may && id?.startsWith("select.") && Array.isArray(s?.attributes?.options);
      // A choice nobody has made yet is worth a row only where it can be made.
      if (!s || s.state === "unavailable" || (s.state === "unknown" && !pick)) continue;
      out.push(rowHtml(role, t(`sheet.${role}`), s.state === "unknown" ? "" : word(id), pick
        ? () => `<div class="aps-list" role="group" aria-label="${esc(t(`sheet.${role}`))}">${s.attributes.options.map((o) => `<button type="button" data-option="${esc(o)}" aria-pressed="${o === s.state}">${esc(word(id, o))}</button>`).join("")}</div>` : undefined));
    }
    if (delay) out.push(rowHtml("delay", t("sheet.delay"), inWords(delay, delay.value), may
      ? () => `<div class="aps-list aps-delay" role="group" aria-label="${esc(t("sheet.delay"))}"><button type="button" data-step="-1" aria-label="${esc(t("sheet.earlier"))}">${icon("minus")}</button>`
        + `<span class="now" aria-live="polite">${esc(inWords(delay, draft?.value ?? delay.value))}</span><button type="button" data-step="1" aria-label="${esc(t("sheet.later"))}">${icon("plus")}</button><button type="button" data-set>${esc(t("sheet.set"))}</button></div>` : undefined, delayOpen));
    for (const role of READINGS) {
      const id = m.readings[role];
      if (id && ctx.state(id).available) out.push(rowHtml(role, t(`sheet.reading.${role}`), word(id)));
    }
    morph(rows, out.join(""));
    rows.hidden = !out.length;
    box.toggleAttribute("data-single", !out.length);
  }

  function draw() {
    const inside = root.activeElement && root.activeElement !== card && host.contains(root.activeElement);
    const delaying = inside && root.activeElement.closest(".aps-delay");
    // A machine that is taken out of the home while its sheet is open is out of reach.
    m = find(ctx) ?? { ...m, state: "offline", controls: {}, readings: {} };
    const s = lines(ctx, m, new Date());
    box.dataset.state = m.state;
    box.toggleAttribute("data-narrow", ctx.size?.w < 760);
    words($(".ph"), s.phase); words($(".big"), s.big);
    words($(".sm"), [...s.small, m.door && t(`door.${m.door}`)].filter(Boolean).join(" · "));
    drawActs();
    drawRows();
    const last = commandOf(ctx, m.entity), busy = last?.status === "sent";
    for (const b of box.querySelectorAll("button")) if (busy) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
    const failed = last && !busy && { text: t(`sheet.${last.status}`, { error: last.error }), wrong: true };
    const now = busy ? { text: t("sheet.sent") } : said ?? failed;
    note.dataset.kind = now?.wrong ? "wrong" : "";
    if (note.textContent !== (now?.text ?? "")) note.textContent = now?.text ?? "";
    // What had the focus is gone: it stays in the sheet, on nothing that acts. The delay's own row only opens and closes.
    if (inside && !host.contains(root.activeElement)) ((delaying && rows.querySelector('[data-role="delay"]')) || card)?.focus({ preventScroll: true });
  }

  function toggle(role) {
    if (role === "delay") { delayOpen = !delayOpen; draft = null; }
    else open = open?.role === role ? null : { role, options: optionsOf(role) };
    rest();
    draw();
  }
  function choose(option) {
    const { role } = open;
    open = null;
    rest();
    if (option !== ctx.hass.states[m.controls[role]]?.state) order({ role, state: "ready", setting: true, option }); else draw();
    rows.querySelector(`[data-role="${role}"]`)?.focus({ preventScroll: true });
  }
  function step(dir) {
    const d = delayOf(ctx, m), value = stepped(d, draft?.value ?? d.value, dir);
    draft = Math.abs(value - d.value) < 1e-6 ? null : { value, unit: d.unit };
    draw();
  }
  rows.addEventListener("click", (e) => {
    const b = e.target.closest?.("button");
    if (!b || performance.now() < quiet || waiting(ctx, m.entity)) return;
    if (b.dataset.role) toggle(b.dataset.role);
    else if (b.dataset.option !== undefined) { if (open) choose(b.dataset.option); }
    else if (b.dataset.step) step(Number(b.dataset.step));
    // The draft stays until the entity has it: a refused or lost one is still what the person wants.
    else if (b.hasAttribute("data-set")) { if (draft) order({ role: "delay", state: "ready", setting: true, value: draft.value }); else toggle("delay"); }
  });

  const release = keepKeyboard(card, root, m?.name ?? "");

  const unwatch = watchCommands(draw), timer = setInterval(draw, TICK_MS);
  rest();
  draw();
  return {
    update(c) { ctx = c; draw(); },
    destroy() {
      clearInterval(timer); clearTimeout(hush); unwatch();
      holds.forEach((h) => h.destroy());
      release();
      readCommand(m.entity);
      // Back to the machine, wherever it stands by now; one that is only counted, to the number.
      ([...(root.querySelectorAll?.("[data-machine]") ?? [])].find((el) => el.dataset.machine === m.id) ?? root.querySelector?.(".apl [data-more]"))?.focus({ preventScroll: true });
      host.replaceChildren();
    },
    get entities() { return [m.entity, ...Object.values(m.controls), ...Object.values(m.readings)]; },
  };
}
