// What was sent to a machine (SPEC-101): one command at a time, sent once, and what became of it.
//
// It outlives the sheet and the page: a sheet opened again finds the command still on its way and its buttons
// waiting. The answer is the machine's own state, never the success of the call; after 30 s without one the command
// counts as not confirmed and a person may decide anew. Nothing here is ever sent a second time by itself.
import { machines, repeats, unitThere } from "./appliance-data.js";

export const CONFIRM_MS = 30000;
const FORGET_MS = 600000;
const TABLE = { ready: ["start"], delayed: ["pause"], running: ["pause"], paused: ["resume", "stop"] };
// The states that are no answer to a command: what it was sent from, or what comes by itself while it is on its way.
const NO_ANSWER = { start: ["ready", "off"], pause: ["running", "delayed"], resume: ["paused"], stop: ["paused", "running", "delayed"] };
const ERR_CONNECTION_LOST = 3;

const LAST = new Map();             // the machine's sensor -> {status: "sent" | "unconfirmed" | "failed", error, done(hass), state(hass), left: the state at the end of the wait, timer}
const WATCHERS = new Set();
const tell = () => { for (const f of [...WATCHERS]) f(); };

// What a person may do with the machine now; a role its inputs do not give is not there.
export const actionsOf = (machine) => (TABLE[machine.state] ?? []).filter((role) => machine.controls?.[role]);

// Home Assistant as it is now: a view's ctx is as old as the last change it listed.
const now = (ctx) => ctx.latest?.() ?? ctx.hass;
const machineOf = (ctx, hass, entity) => machines({ ...ctx, hass }).find((m) => m.entity === entity);

// The settings a Start would begin with, to compare: what they were when the finger came down, and now.
export const startsWith = (hass, m) => JSON.stringify(["program", "temperature", "spin", "delay"].map((role) => [m.controls[role], hass.states[m.controls[role]]?.state]));

// Whether this screen may send a machine anything (the input `appliance_control` of the screen). It is written into the card
// only to lock it; what is no plain yes, or a screen nobody knows, sends nothing. It locks this surface, not Home Assistant.
export function mayControl(ctx) {
  const screen = ctx.config?.screen;
  return !!screen && (screen.appliance_control === undefined || screen.appliance_control === true);
}

// Home Assistant as it is now, or null while it is out of reach: a lost connection may keep a message and send it when it is back.
export function reachable(ctx) {
  const hass = now(ctx);
  return !hass || hass.connected === false || hass.connection?.connected === false ? null : hass;
}

// Why a command must not go out: null when it may. `order`: {entity, state, role, seen? (startsWith), setting?, option?}; for
// a device that is simply on or off {entity, mode, call: [domain, service, data], supported(hass, unit), done(hass)}: `mode` is what its own entity, the
// climate entity or the TV's media_player, said when it was given.
export function refusal(ctx, order) {
  if (!mayControl(ctx)) return "locked";
  const hass = reachable(ctx);
  if (!hass) return "disconnected";
  const m = machineOf(ctx, hass, order.entity);
  // A floor heating's sensor is out of reach with its meter; its thermostat answers for itself.
  if (!m || (m.climate && !repeats(m) ? !unitThere({ hass }, m) : m.state === "offline" || m.contact === false)) return "offline";
  if (order.call) {
    // The summary and the climate entity arrive separately. A mode tap must never turn on a unit.
    const own = m.climate ?? m.player, unit = hass.states[own];
    // A TV's sensor says only whether it is on.
    const agrees = m.climate ? !repeats(m) || hass.states[m.entity].state === order.mode : (m.state === "off") === ["off", "standby"].includes(order.mode);
    if (!unit || own !== order.call[2].entity_id || unit.state !== order.mode || !agrees || !order.supported(hass, unit)) return "changed";
    return null;
  }
  if (m.state !== order.state) return "changed";
  if (m.remote === false) return "remote";
  const target = hass.states[m.controls[order.role]];
  if (!target || target.state === "unavailable") return "control";
  if (order.seen !== undefined && order.seen !== startsWith(hass, m)) return "settings";
  if (order.setting ? m.state !== "ready" || (order.option !== undefined && !target.attributes?.options?.includes(order.option)) : !actionsOf(m).includes(order.role)) return "changed";
  return null;
}

function drop(entity) { clearTimeout(LAST.get(entity)?.timer); LAST.delete(entity); }
// Every new hass comes by here (ramka-app.js), whether a sheet is open or not: an answer may be gone again before
// anybody looks. A command that is over by itself is dropped, as is an old "not confirmed" once the machine did something else.
export function checkCommands(hass) {
  if (!hass?.states) return;
  for (const [entity, last] of [...LAST]) {
    const state = last.status === "sent" ? null : last.state(hass);
    if (last.done(hass) || (state && state !== last.left)) drop(entity);
  }
}
// The machine's last command as it stands.
export function commandOf(ctx, entity) {
  checkCommands(now(ctx));
  return LAST.get(entity) ?? null;
}
export const waiting = (ctx, entity) => commandOf(ctx, entity)?.status === "sent";
// A command that was not confirmed or refused has been read.
export function readCommand(entity) { if (LAST.has(entity) && LAST.get(entity).status !== "sent") drop(entity); }

const SERVICE = {
  option: (id, option) => ["select", "select_option", { entity_id: id, option }],
  value: (id, value) => ["number", "set_value", { entity_id: id, value }],
};

// Sends one command, or nothing: returns why not ("busy" while another is on its way), else null.
export function send(ctx, order) {
  const { entity, role } = order;
  if (waiting(ctx, entity)) return "busy";
  const why = refusal(ctx, order);
  if (why) return why;
  const hass = now(ctx), id = order.call ? null : machineOf(ctx, hass, entity).controls[role];
  const answered = (h) => { const m = machineOf(ctx, h, entity); return !!m && m.state !== "offline" && !NO_ANSWER[role].includes(m.state); };
  const [what, done] = order.call ? [order.call, order.done] : order.option !== undefined ? [SERVICE.option(id, order.option), (h) => h.states[id]?.state === order.option]
    : order.value !== undefined ? [SERVICE.value(id, order.value), (h) => Math.abs(parseFloat(h.states[id]?.state) - order.value) < 1e-6]
    : [["button", "press", { entity_id: id }], answered];
  drop(entity);
  // Out of reach is no state: null.
  const state = order.call ? (h) => { const s = h.states[order.call[2].entity_id]?.state; return s && !["unavailable", "unknown"].includes(s) ? s : null; }
    : (h) => { const m = machineOf(ctx, h, entity); return m && m.state !== "offline" && m.contact !== false ? m.state : null; };
  const mine = { status: "sent", error: "", done, state, left: null, timer: null };
  LAST.set(entity, mine);
  const over = (status, error = "") => {
    if (LAST.get(entity) !== mine || mine.status !== "sent") return;
    clearTimeout(mine.timer);
    if (commandOf(ctx, entity)) {
      Object.assign(mine, { status, error, left: state(now(ctx)) ?? order.mode ?? order.state });
      mine.timer = setTimeout(() => { if (LAST.get(entity) === mine) { drop(entity); tell(); } }, FORGET_MS);
      mine.timer?.unref?.();
    }
    tell();
  };
  mine.timer = setTimeout(() => over("unconfirmed"), CONFIRM_MS);
  mine.timer?.unref?.();
  const failed = (e) => {
    // The message may have arrived before the connection went: only the machine can tell.
    if ([e, e?.code, e?.error?.code].includes(ERR_CONNECTION_LOST)) return;
    over("failed", String(e?.message || e?.error?.message || e || "?"));
  };
  try { Promise.resolve(hass.callService(...what)).catch(failed); } catch (e) { failed(e); }
  tell();
  return null;
}

// Called when a command changes without a word from Home Assistant.
export function watchCommands(f) { WATCHERS.add(f); return () => WATCHERS.delete(f); }
// Tests start without any.
export function forgetCommands() { for (const c of LAST.values()) clearTimeout(c.timer); LAST.clear(); }
