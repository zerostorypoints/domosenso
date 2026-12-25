// What was sent to a machine (SPEC-101): one command at a time, sent once, and what became of it.
//
// It outlives the sheet and the page: a sheet opened again finds the command still on its way and its buttons
// waiting. The answer is the machine's own state, never the success of the call; after 30 s without one the command
// counts as not confirmed and a person may decide anew. Nothing here is ever sent a second time by itself.
import { machines } from "./appliance-data.js";

export const CONFIRM_MS = 30000;
const TABLE = { ready: ["start"], delayed: ["pause"], running: ["pause"], paused: ["resume", "stop"] };
// The states that are no answer to a command: what it was sent from, or what comes by itself while it is on its way.
const NO_ANSWER = { start: ["ready", "off"], pause: ["running", "delayed"], resume: ["paused"], stop: ["paused", "running", "delayed"] };
const ERR_CONNECTION_LOST = 3;

const LAST = new Map();             // the machine's sensor -> {role, status: "sent" | "unconfirmed" | "failed", error, done, timer}
const WATCHERS = new Set();
const tell = () => { for (const f of [...WATCHERS]) f(); };

// What a person may do with the machine now; a role its inputs do not give is not there.
export const actionsOf = (machine) => (TABLE[machine.state] ?? []).filter((role) => machine.controls?.[role]);

// Home Assistant as it is now: a view's ctx is as old as the last change it listed.
const now = (ctx) => ctx.latest?.() ?? ctx.hass;
const machineOf = (ctx, hass, entity) => machines({ ...ctx, hass }).find((m) => m.entity === entity);

// Why a command must not go out: null when it may. `order`: {entity, state, role, setting?, option?}.
export function refusal(ctx, order) {
  const hass = now(ctx);
  // A lost connection may keep a message and send it when it is back.
  if (!hass || hass.connected === false || hass.connection?.connected === false) return "disconnected";
  const m = machineOf(ctx, hass, order.entity);
  if (!m || m.state === "offline" || m.contact === false) return "offline";
  if (m.state !== order.state) return "changed";
  if (m.remote === false) return "remote";
  const target = hass.states[m.controls[order.role]];
  if (!target || target.state === "unavailable") return "control";
  if (order.setting ? m.state !== "ready" || (order.option !== undefined && !target.attributes?.options?.includes(order.option)) : !actionsOf(m).includes(order.role)) return "changed";
  return null;
}

// The machine's last command as it stands: one that was answered meanwhile is over.
export function commandOf(ctx, entity) {
  const last = LAST.get(entity);
  if (last?.done(now(ctx))) { clearTimeout(last.timer); LAST.delete(entity); return null; }
  return last ?? null;
}
export const waiting = (ctx, entity) => commandOf(ctx, entity)?.status === "sent";
// A command that was not confirmed or refused has been read.
export function readCommand(entity) { if (LAST.has(entity) && LAST.get(entity).status !== "sent") LAST.delete(entity); }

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
  const hass = now(ctx), id = machineOf(ctx, hass, entity).controls[role];
  const answered = (h) => { const m = machineOf(ctx, h, entity); return !!m && m.state !== "offline" && !NO_ANSWER[role].includes(m.state); };
  const [what, done] = order.option !== undefined ? [SERVICE.option(id, order.option), (h) => h.states[id]?.state === order.option]
    : order.value !== undefined ? [SERVICE.value(id, order.value), (h) => Math.abs(parseFloat(h.states[id]?.state) - order.value) < 1e-6]
    : [["button", "press", { entity_id: id }], answered];
  clearTimeout(LAST.get(entity)?.timer);
  const mine = { role, status: "sent", error: "", done, timer: null };
  LAST.set(entity, mine);
  const over = (status, error = "") => {
    if (LAST.get(entity) !== mine || mine.status !== "sent") return;
    clearTimeout(mine.timer);
    if (commandOf(ctx, entity)) Object.assign(mine, { status, error });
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
