// The aspect "control" of the window of an air conditioner (SPEC-106) and of a floor heating with its thermostat (SPEC-112): on and off, mode, temperature and fan, each only where its
// climate entity has it.
//
// On and off act only when held for a second. On always names the mode it starts in, the last one or the one chosen here, and
// sends that: with climate.turn_on Home Assistant would choose, and it chooses heating first. A mode or a fan takes two taps.
// Taps on the temperature add up and are sent once, shortly after the last. Whether a command may go is judged by
// appliance-command.js, which also waits for the entity's answer.
import { icon } from "../shell/icons.js";
import { climateOf, degrees, targetOf } from "./appliance-data.js";
import { commandOf, mayControl, readCommand, send, waiting, watchCommands } from "./appliance-command.js";
import { CHEVRON, esc } from "./base.js";
import { CONTROL_CSS } from "./device-control.js";
import { holdButton } from "./hold-button.js";
import { morph } from "./morph.js";

const FAN = 8, TARGET = 1, TURN_OFF = 128;
export const SETTLE_MS = 700;
// What has just appeared under a finger is not meant by the second tap of a double one.
const QUIET_MS = 400, SAY_MS = 8000;
const MODES = ["cool", "heat", "heat_cool", "auto", "dry", "fan_only"];

const CSS = `${CONTROL_CSS}
.aps .set { display: flex; align-items: center; gap: 10px; min-height: 60px; font-size: var(--t-lead); }
.aps .set .k { flex: 1; }
.aps .set .n { min-width: 3.2em; text-align: center; font-size: var(--t-title); font-variant-numeric: tabular-nums; }
.aps .set button { width: var(--h-ctl); height: var(--h-ctl); padding: 0; border: 0; border-radius: var(--r-ctl); background: var(--chip); color: var(--text); display: grid; place-items: center; cursor: pointer; }
.aps .set button[disabled] { opacity: .45; cursor: default; }
.aps .set svg.i { width: 22px; height: 22px; }
`;

const entityOf = (ctx, m) => ctx.hass.states[m.climate];
const has = (s, bit) => ((Number(s?.attributes?.supported_features) || 0) & bit) === bit;
// The sensor of an air conditioner repeats its unit's mode, that of a floor heating says whether it heats.
const repeats = (m) => m.kind === "air_conditioner";
const isOn = (m) => !["off", "offline"].includes(m.state);
// The entity's own names of its fan speeds, as Home Assistant writes them.
const fanName = (ctx, s, v) => (typeof ctx.hass.formatEntityAttributeValue === "function" ? ctx.hass.formatEntityAttributeValue(s, "fan_mode", v) : String(v));

function temperatureLimits(hass, a) {
  // In °F Home Assistant tells whole degrees, whatever the unit's own step.
  const given = Number(a.target_temp_step), step = hass.config?.unit_system?.temperature === "°F" ? Math.max(1, given || 1) : given > 0 ? given : .5;
  return { min: Number(a.min_temp ?? 7), max: Number(a.max_temp ?? 35), step };
}

// Recheck what the unit accepts when the command leaves, including after a hold or debounce.
function supported(hass, unit, service, data) {
  const a = unit.attributes ?? {};
  if (service === "set_hvac_mode") return a.hvac_modes?.includes(data.hvac_mode);
  if (!MODES.includes(unit.state)) return false;
  if (service === "turn_off") return has(unit, TURN_OFF);
  if (service === "set_fan_mode") return has(unit, FAN) && a.fan_modes?.includes(data.fan_mode);
  if (service !== "set_temperature" || !has(unit, TARGET) || !Number.isFinite(a.temperature)) return false;
  const { min, max, step } = temperatureLimits(hass, a), n = (data.temperature - min) / step;
  return data.temperature >= min && data.temperature <= max && Math.abs(n - Math.round(n)) < 1e-6;
}

export const climate = {
  id: "control",
  there: (ctx, d) => !!d.machine?.climate && !!entityOf(ctx, d.machine) && (mayControl(ctx) || isOn(d.machine)),
  entities: (ctx, d) => [d.machine.climate],
  mount,
};

function mount(host, ctx, getDevice, { onOpen = () => {} } = {}) {
  const t = (key, vars) => ctx.t(`ng.device.climate.${key}`, vars), sheet = (key, vars) => ctx.t(`ng.appliances.sheet.${key}`, vars);
  host.innerHTML = `<style>${CSS}</style><div class="aps"><div class="aps-now"><div class="aps-help"></div><div class="aps-acts"></div>`
    + '<p class="aps-note" role="status"></p></div><div class="aps-side"><div class="aps-rows"></div></div></div>';
  const $ = (s) => host.querySelector(s), box = $(".aps"), acts = $(".aps-acts"), rows = $(".aps-rows"), note = $(".aps-note"), root = host.getRootNode(), card = host.closest(".card");
  let m = getDevice().machine, hold = null, shown = null, open = null, chosen = null, said = null, hush = 0, quiet = 0;
  // The temperature tapped together and not yet taken over by the unit: {value, mode, timer (null: it is sent)}.
  let draft = null;

  const words = (el, s) => { el.hidden = !s; if (el.textContent !== s) el.textContent = s; };
  const rest = () => { quiet = performance.now() + QUIET_MS; };
  const attrs = () => entityOf(ctx, m)?.attributes ?? {};
  const modeNow = () => entityOf(ctx, m)?.state;
  const maySend = () => mayControl(ctx) && m.state !== "offline" && (!repeats(m) || ctx.hass.states[m.entity]?.state === modeNow());
  const modes = () => MODES.filter((v) => attrs().hvac_modes?.includes(v));
  const startMode = () => [chosen, m.lastMode, modes().length === 1 ? modes()[0] : null].find((v) => v && modes().includes(v)) ?? null;

  function say(key) {
    clearTimeout(hush);
    said = key ? sheet(key) : null;
    if (said) hush = setTimeout(() => { said = null; draw(); }, SAY_MS);
  }
  function order(service, data, done, mode = modeNow()) {
    const id = m.climate, why = send(ctx, {
      entity: m.entity, mode, call: ["climate", service, { entity_id: id, ...data }],
      supported: (h, unit) => supported(h, unit, service, data),
      done: (h) => !!h.states[id] && done(h.states[id]),
    });
    say(why && why !== "busy" ? `refused.${why}` : null);
    draw();
    return why;
  }
  const setMode = (mode, from) => order("set_hvac_mode", { hvac_mode: mode }, (s) => s.state === mode, from);

  // ---- On and off

  function drawActs() {
    const may = maySend(), off = attrs().hvac_modes?.includes("off"), start = m.state === "off" ? startMode() : null;
    const act = !may ? null : isOn(m) ? (off || has(entityOf(ctx, m), TURN_OFF) ? "off" : null) : start && "on", key = `${act} ${start} ${modeNow()}`;
    if (key !== shown) {
      // What the finger was held for is no longer what it would do.
      if (hold?.active) say("refused.changed");
      hold?.destroy(); hold = null;
      acts.innerHTML = act ? `<button type="button" class="aps-act" data-act="${act}" aria-description="${esc(sheet("hold"))}"><span class="disc">${icon("power")}</span><span>${esc(act === "on" ? modes().length > 1 ? t("turn_on", { mode: t(`mode.${start}`) }) : t("turn_on_only") : t("turn_off"))}</span></button>` : "";
      const from = modeNow();
      if (act) hold = holdButton(acts.firstChild, {
        onHold: () => { drop(); if (act === "on") setMode(start, from); else if (off) setMode("off", from); else order("turn_off", {}, (s) => s.state === "off", from); },
        onShort: () => { say("hold"); draw(); } });
      acts.hidden = !act;
      shown = key;
    }
    words($(".aps-help"), m.state === "offline" ? sheet("help.offline") : may && m.state === "off" && !start && modes().length ? t("choose") : "");
  }

  // ---- The temperature

  const limits = () => temperatureLimits(ctx.hass, attrs());
  // The next value on the unit's own grid.
  function next(from, dir) {
    const { min, max, step } = limits(), n = (from - min) / step, k = dir > 0 ? Math.floor(n + 1e-6) + 1 : Math.ceil(n - 1e-6) - 1;
    const last = Math.floor((max - min) / step + 1e-6);
    return +(min + Math.max(0, Math.min(last, k)) * step).toFixed(3);
  }
  const drop = () => { clearTimeout(draft?.timer); draft = null; };
  function tap(dir) {
    const from = draft?.value ?? climateOf(ctx, m).target;
    if (from === null) return;
    clearTimeout(draft?.timer);
    const last = commandOf(ctx, m.entity);
    draft = { value: next(from, dir), mode: modeNow(), timer: setTimeout(flush, SETTLE_MS),
      after: last?.status === "sent" ? last : null };
    draw();
  }
  // Confirmed too by a unit that rounds: it moved, and to less than a step from what was asked for.
  function flush() {
    if (!draft) return;
    clearTimeout(draft.timer);
    // A finger is on the way to turn it on or off: a command now would take the button from under it.
    if (hold?.active) { draft.timer = setTimeout(flush, SETTLE_MS); return; }
    // Another command is on its way: this one goes when that is over (watchCommands).
    if (waiting(ctx, m.entity)) { draft.timer = null; draft.held = true; return; }
    const { value, mode } = draft, was = climateOf(ctx, m).target, { step } = limits();
    draft.timer = null; draft.held = false;
    if (Math.abs((was ?? NaN) - value) < 1e-6) { draft = null; draw(); return; }
    if (order("set_temperature", { temperature: value }, (s) => { const v = s.attributes?.temperature, off = Math.abs(v - value); return off < 1e-6 || (typeof v === "number" && v !== was && off < step); }, mode)) { draft = null; draw(); }
  }
  function settle() {
    if (!draft) return;
    // A rejection can arrive before the first debounce has expired.
    if (draft.after && draft.after.status !== "sent") { drop(); return; }
    if (draft.mode !== modeNow() || !maySend()) { drop(); say("refused.changed"); return; }
    if (draft.timer !== null || waiting(ctx, m.entity)) return;
    // Taken over, or not: from here on the unit's own value stands. What waited goes only after a command that was confirmed: another
    // one after a failure would come unexpected and hide the message.
    if (draft.held && !commandOf(ctx, m.entity)) flush(); else draft = null;
  }

  // ---- The rows

  const listOf = (role) => (role === "mode" ? modes() : attrs().fan_modes ?? []);
  const rowHtml = (role, label, value, name, now, may) => (may
    ? `<div class="aps-row"><button type="button" class="rw" data-role="${role}" aria-expanded="${open?.role === role}"><span class="k">${esc(label)}</span><span class="v">${esc(value)}</span>${CHEVRON}</button>${open?.role === role
      ? `<div class="aps-list" role="group" aria-label="${esc(label)}">${listOf(role).map((o) => `<button type="button" data-option="${esc(o)}" aria-pressed="${o === now}">${esc(name(o))}</button>`).join("")}</div>` : ""}</div>`
    : `<div class="aps-row"><div class="rw"><span class="k">${esc(label)}</span><span class="v">${esc(value)}</span></div></div>`);
  function drawRows() {
    const s = entityOf(ctx, m), on = isOn(m), may = maySend(), c = climateOf(ctx, m), out = [], modeName = (v) => t(`mode.${v}`);
    // A list that is no longer what was opened closes: a tap must not meet another option than it aimed at.
    if (open && (!may || JSON.stringify([modeNow(), listOf(open.role)]) !== open.of)) { open = null; rest(); }
    if (on) {
      const single = has(s, TARGET) && c.target !== null, value = draft?.value ?? c.target;
      if (single && may) {
        const { min, max } = limits(), b = (dir, name, ic, stop) => `<button type="button" data-step="${dir}" aria-label="${esc(t(name))}"${stop ? " disabled" : ""}>${icon(ic)}</button>`;
        out.push(`<div class="aps-row"><div class="set"><span class="k">${esc(sheet("temperature"))}</span>${b(-1, "cooler", "minus", value <= min)}<span class="n" aria-live="polite">${esc(degrees(ctx, value))}</span>${b(1, "warmer", "plus", value >= max || next(value, 1) <= value)}</div></div>`);
      } else if (targetOf(ctx, c)) out.push(rowHtml("temperature", sheet("temperature"), targetOf(ctx, c)));
    }
    const mode = on ? modeNow() : startMode();
    // One mode is no choice, and its name in Home Assistant may say what the device cannot do.
    if (modes().length > (repeats(m) ? 0 : 1) && (on || may)) out.push(rowHtml("mode", t(on ? "mode_row" : "start_mode"), MODES.includes(mode) ? modeName(mode) : "—", modeName, mode, may && modes().length > (mode ? 1 : 0)));
    if (on && has(s, FAN) && (c.fan !== null || listOf("fan").length)) out.push(rowHtml("fan", t("fan"), c.fan === null ? "—" : fanName(ctx, s, c.fan), (v) => fanName(ctx, s, v), c.fan, may && listOf("fan").length > 1));
    morph(rows, out.join(""));
    rows.hidden = !out.length;
    box.toggleAttribute("data-single", !out.length);
  }

  function draw() {
    const inside = root.activeElement && root.activeElement !== card && host.contains(root.activeElement);
    const nextMachine = getDevice().machine;
    if (m.climate !== nextMachine.climate || m.entity !== nextMachine.entity) {
      // A replacement may have the same mode and limits. Pending input belongs to the old unit.
      if (draft || hold?.active || open || chosen) say("refused.changed");
      drop();
      shown = open = chosen = null;
    }
    m = nextMachine;
    if (isOn(m)) chosen = null;
    settle();
    box.dataset.state = m.state;
    box.toggleAttribute("data-narrow", ctx.size?.w < 760);
    drawActs(); drawRows();
    const last = commandOf(ctx, m.entity), busy = last?.status === "sent";
    // The temperature goes on taking taps: they wait for their turn.
    for (const b of box.querySelectorAll("button:not([data-step])")) if (busy) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
    const wrong = !!last && !busy;
    note.dataset.kind = !said && wrong ? "wrong" : "";
    words(note, busy ? sheet("sent") : said ?? (wrong ? sheet(last.status, { error: last.error }) : ""));
    note.hidden = false;
    if (inside && !host.contains(root.activeElement)) card?.focus({ preventScroll: true });
    onOpen();
  }

  rows.addEventListener("click", (e) => {
    const b = e.target.closest?.("button");
    if (!b || b.disabled || !maySend() || performance.now() < quiet) return;
    if (b.dataset.step) { tap(Number(b.dataset.step)); return; }
    if (waiting(ctx, m.entity)) return;
    if (b.dataset.role) {
      const role = b.dataset.role;
      open = open?.role === role ? null : { role, of: JSON.stringify([modeNow(), listOf(role)]) };
      rest(); draw();
      if (open) rows.querySelector(`[data-role="${role}"]`)?.parentElement.scrollIntoView?.({ block: "nearest" });
      return;
    }
    if (b.dataset.option === undefined || !open) return;
    const { role } = open, option = listOf(role).find((o) => String(o) === b.dataset.option);
    open = null; rest();
    if (role === "mode" && !isOn(m)) { chosen = option; draw(); }
    else if (role === "mode" && option !== modeNow()) { drop(); setMode(option); }
    else if (role === "fan" && option !== attrs().fan_mode) order("set_fan_mode", { fan_mode: option }, (s) => s.attributes?.fan_mode === option);
    else draw();
    rows.querySelector(`[data-role="${role}"]`)?.focus({ preventScroll: true });
  });

  const unwatch = watchCommands(() => draw());
  rest();
  draw();
  return {
    update(c) { ctx = c; draw(); },
    destroy() {
      // What was tapped is meant, also when the window is closed at once; only what still waits for another command goes with it.
      hold?.destroy();
      if (draft?.timer) flush();
      drop();
      clearTimeout(hush); unwatch();
      readCommand(m.entity);
      host.replaceChildren();
    },
    hide() { if (hold?.active) hold.cancel(); },
    get open() { return !!open; },
    // A list needs some height to be read in.
    get floor() { return mayControl(ctx) ? 300 : 0; },
    get entities() { return [m.entity, m.climate]; },
  };
}
