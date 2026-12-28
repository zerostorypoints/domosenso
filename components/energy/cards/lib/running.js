// What the home's machines do now. The component appliances decides it; sensor.energy_appliances (the input
// `appliances` of energy) tells of those that component does not have.
import { machinesOf } from "./device-list.js";
import { when } from "./level.js";

const LIST = "sensor.energy_appliances";
// "Done" is news for this long.
export const NEWS = 3600e3;

// [{id, label, kind, machine, state, running, phase, since, ends, starts, finished}]; running: a run is open, also while it is
// paused; finished: only while the machine is done; state is null where only energy tells of it and it does not run.
export function runningOf(ctx) {
  // What is simply on or off has no run to end and no start to advise; where nothing tells the work of a machine, energy's own input may.
  const machines = machinesOf(ctx.hass).filter((m) => m.runs && m.state !== "no_data").map((m) => ({
    id: m.id, label: m.name, kind: m.kind, machine: true, state: m.state, running: m.state === "running" || m.state === "paused",
    phase: m.phase, since: m.since, ends: m.ends, starts: m.starts, finished: m.state === "done" ? m.finished : null,
  }));
  const raw = ctx.state(LIST).attrs.appliances, ids = new Set(machines.map((m) => m.id));
  const rest = (Array.isArray(raw) ? raw : []).filter((a) => a && !ids.has(String(a.id))).map((a) => ({ kind: null, machine: false, starts: null, ...a, running: a.running === true, state: a.running === true ? "running" : null }));
  return [...machines, ...rest];
}
export const runningIds = (ctx) => [LIST, ...machinesOf(ctx.hass).map((m) => m.entity)];

// How many minutes ago it was done, within the hour; else null.
export function doneSince(a, now = Date.now()) {
  const ago = now - Date.parse(a?.finished ?? "");
  return a && !a.running && ago >= 0 && ago <= NEWS ? Math.floor(ago / 60e3) : null;
}

// Whether a start is no question now: it runs, waits for its own hour, has a fault or was done within the hour.
export const busy = (a, now = Date.now()) => !!a && (a.running || ["delayed", "error"].includes(a.state) || (a.machine && doneSince(a, now) != null));

// What it does, in the words both cards share; "" for a machine at rest.
export function doingWords(ctx, a) {
  if (!a) return "";
  if (a.state === "paused" || a.state === "error") return ctx.t(`card.now.load.${a.state === "paused" ? "paused" : "fault"}`);
  if (a.state === "delayed") { const at = Date.parse(a.starts ?? ""); return Number.isNaN(at) ? ctx.t("card.now.load.planned") : ctx.t("card.now.load.starts", { time: when(ctx, at) }); }
  if (a.running) return ctx.t("card.now.load.runs");
  return a.machine && doneSince(a) != null ? ctx.t("card.now.load.done") : "";
}
