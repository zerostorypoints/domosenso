// The component appliances' sensors (SPEC-101) as what the views say: machines, the spaces they stand in,
// and their words. Reads nothing but sensor.appliances_*; the rules are the component's.
import { formatDate } from "../../lib/i18n.js";
import { minutesOf, printReadings, printerSources } from "../../lib/printer.js";
import { kindOf } from "./appliance-kinds.js";
import { isOn, layoutOf, rank } from "./appliance-layout.js";
import { ownCost, ownRate } from "./cost.js";
import { sunOf, sunSign } from "./sun-sign.js";
import { isKnown, ownPower, wattsOf } from "./room-power.js";

const STATES = new Set(["off", "ready", "delayed", "running", "paused", "done", "error", "offline"]);
// What an air conditioner in an automatic mode does now, where its climate entity says it.
const DOES = { heating: "heating", cooling: "cooling", drying: "drying" };
const stateOf = (a, s, action) => {
  if (s === "no_data") return s;
  const { simple, states } = kindOf(a), state = (simple ? states[s] : STATES.has(s) && s) || "offline";
  return state === "auto" ? DOES[action] ?? state : state;
};
const PREFIX = "sensor.appliances_";
const MINUTE = 60000, DONE_MS = 120 * MINUTE;
// The space of machines without an Area: an id no Area can have. A screen's appliance_areas calls it `unassigned`.
export const UNASSIGNED = "no-area";

const date = (v) => { const d = new Date(v ?? NaN); return Number.isNaN(d.getTime()) ? null : d; };

// The last run that ended: {since, finished}, or null.
const lastOf = (r) => { const since = date(r?.since), finished = date(r?.finished); return since && finished ? { since, finished } : null; };

// A name or an id of digits alone, as an Area called "101", comes as a number.
const name = (v) => (v == null || v === "" ? null : String(v));

// What a machine that is only a name says beside it; "" for a plain rest.
export const besideName = (ctx, m) => (m.state !== "offline" && !untold(m) ? "" : [ctx.t(`ng.appliances.state.${m.state}`), kindOf(m).always && m.door === "open" && m.state !== "offline" ? ctx.t("ng.appliances.door.open") : ""].filter(Boolean).join(", "));
// Nobody is told that it does not run: nothing tells it, or it is a fridge, which only rests between two times.
export const untold = (m) => m.state === "no_data" || !!kindOf(m).always;

// What a machine is and whether its run is open, by its sensor: an unavailable template sensor has lost its attributes.
const known = new Map();
function attributesOf(id, st) {
  const a = st?.attributes ?? {};
  if (a.component === "appliances") { known.set(id, { component: a.component, id: a.id, kind: a.kind, runs: a.runs, label: a.label, order: a.order, player: a.player, climate: a.climate, last_mode: a.last_mode, area: a.area, area_name: a.area_name, since: a.since, finished: a.finished, controls: a.controls, readings: a.readings, last_run: a.last_run, print: a.print, power_max: a.power_max, power_typical: a.power_typical, type: a.type }); return a; }
  return st?.state === "unavailable" ? known.get(id) : undefined;
}

// The sensors' ids, for whoever has to notice a machine that comes or goes.
export const applianceIds = (hass) => Object.keys(hass?.states ?? {}).filter((id) => id.startsWith(PREFIX));

// How full a battery is, in whole percent; null where nobody says.
function percentOf(ctx, id) {
  const v = parseFloat(ctx.hass.states[id]?.state);
  return Number.isFinite(v) ? Math.round(Math.min(100, Math.max(0, v))) : null;
}
// A 3D printer's entities as cards/lib/printer.js takes them; what its inputs do not name of stage and layer is found on the printer's device.
export const printerItem = (m) => ({ entity: m.printer.entity, name: m.name, printer: m.printer });
// All views subscribe to the same readings, including those discovered on the printer's device.
function printSources(ctx, print) {
  const sources = printerSources(ctx.hass, { entity: print.entity, printer: print });
  return { ...print, ...Object.fromEntries(Object.entries(sources).filter(([, id]) => id)) };
}
// What it prints and how far it is: {percent, layer: [n, of], stage, task}, each null where nothing says it. A reading may outlast the print, so it counts only during one.
function printOf(ctx, print, state) {
  const on = ["running", "paused"].includes(state), r = on || state === "error" ? printReadings(ctx.hass, { entity: print.entity, printer: print }) : {}, task = ctx.hass.states[print.task]?.state;
  return { percent: state === "done" ? 100 : r.progress ?? null, layer: on ? r.layer ?? null : null, stage: on ? r.stage ?? null : null,
    task: state !== "offline" && !["unknown", "unavailable", ""].includes(task ?? "") ? task : null };
}
// The end of a print by the time it has left, from the moment that was told; after a pause from when it went on.
function endBy(ctx, id, sensor) {
  const st = ctx.hass.states[id], min = minutesOf(st), told = date(st?.last_changed);
  return min && told ? new Date(Math.max(told, date(sensor.last_changed) ?? 0) + min * MINUTE) : null;
}
export function machines(ctx) {
  const found = [];
  for (const id of applianceIds(ctx.hass)) {
    const st = ctx.hass.states[id], a = attributesOf(id, st);
    if (!a) continue;
    const print = a.kind === "printer_3d" && a.print?.entity ? printSources(ctx, a.print) : null, state = stateOf(a, st.state, ctx.hass.states[a.climate]?.attributes?.hvac_action);
    found.push([Number(a.order) || 0, {
      entity: id, id: name(a.id) ?? id.slice(PREFIX.length), kind: a.kind, runs: a.runs ?? null, name: name(a.label) ?? (said(ctx, `ng.appliances.kind.${a.kind}`) || (name(a.id) ?? id.slice(PREFIX.length))),
      state, player: a.player ?? null, climate: a.climate ?? null, lastMode: a.last_mode ?? null, phase: a.phase ?? null,
      since: date(a.since), ends: date(a.ends) ?? (print && state === "running" ? endBy(ctx, print.remaining, st) : null), starts: date(a.starts), finished: date(a.finished), lastRun: lastOf(a.last_run),
      door: a.door ?? null, contact: a.contact ?? null, powered: a.powered ?? null, remote: a.remote ?? null, controls: a.controls ?? {},
      area: name(a.area), area_name: name(a.area_name), readings: a.readings ?? {}, most: Number(a.power_max) || null, typical: a.power_typical === true, type: a.type ?? null,
      ...(print && { printer: print, print: printOf(ctx, print, state) }),
      ...(a.kind === "battery" && { level: st.state === "unavailable" || st.state === "offline" ? null : percentOf(ctx, a.readings?.level) }),
    }]);
  }
  return found.sort(([a, m], [b, n]) => a - b || (m.id < n.id ? -1 : 1)).map(([, m]) => m);
}

// Whether anything of it is waited for; nothing is where nothing tells its work.
export const runs = (m) => !kindOf(m).simple && m.state !== "no_data";
// Whether its kind works in runs, known or not: what a room is called does not change with what is known.
const works = (m) => !kindOf(m).simple;
export const active = (m, now) => ["delayed", "running", "paused", "error"].includes(m.state)
  || (m.state === "done" && !!m.finished && now - m.finished < DONE_MS);

// Until when (ms) a space is active: null while nothing in it is, Infinity while a machine works, else 2 hours after its last load was done.
export function activeUntil(space, now) {
  const on = space.machines.filter((m) => active(m, now));
  return on.length ? Math.max(...on.map((m) => (m.state === "done" ? m.finished.getTime() + DONE_MS : Infinity))) : null;
}

// The machines' sensors, and what a 3D printer's words are read from.
export const machineIds = (ctx) => applianceIds(ctx.hass).flatMap((id) => {
  const print = ctx.hass.states[id].attributes?.print;
  return print?.entity ? [...new Set([id, ...Object.values(printSources(ctx, print))])].filter(Boolean) : [id];
});

// Who needs somebody (SPEC-121): a machine that is done, paused or in error and has something in it to be taken out. Done lasts until the door was opened, which its sensor
// knows; where no door is known, two hours. A fault first.
const asks = (m, now) => ["paused", "error"].includes(m.state) || (m.state === "done" && (m.door !== null || active(m, now)));
const emptied = (m) => runs(m) && !kindOf(m).finished;
const ours = (ctx) => (ctx.config?.appliances_page ? spaces(ctx, { all: false }).flatMap((s) => s.machines).filter(emptied) : []);
export const canNeed = (ctx) => ours(ctx).length > 0;
export const needing = (ctx, now) => ours(ctx).filter((m) => asks(m, now)).sort((a, b) => rank(a) - rank(b));
// When (ms) the first of them stops asking by time alone; null where none does.
export function needsUntil(ctx, now) {
  const ends = needing(ctx, now).filter((m) => m.state === "done" && m.door === null).map((m) => m.finished.getTime() + DONE_MS);
  return ends.length ? Math.min(...ends) : null;
}

// How far a run is, 0..1; null while its end is not known.
export function progress(m, now) {
  if (m.state === "running" && m.print?.percent != null) return m.print.percent / 100;
  if (m.state !== "running" || !m.since || !m.ends) return null;
  const whole = m.ends - m.since;
  return whole > 0 ? Math.min(1, Math.max(0, (now - m.since) / whole)) : 1;
}

// ---- Words

export const clock = (ctx, d, now) => {
  const time = formatDate(ctx.hass, d, { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === now.toDateString() ? time : `${formatDate(ctx.hass, d, { weekday: "short" })} ${time}`;
};
// Whole minutes, begun ones counted, as on the machine's display.
export function span(ctx, ms) {
  const all = Math.ceil(ms / MINUTE), h = Math.floor(all / 60), m = all % 60;
  return [h && ctx.t("ng.appliances.hour", { n: h }), (m || !h) && ctx.t("ng.appliances.min", { n: m })].filter(Boolean).join(" ");
}
const word = (m, phase = m.phase) => kindOf(m).words?.[phase] ?? phase;
const said = (ctx, key) => { const text = ctx.t(key); return text === key ? "" : text; };

// A part of a run by its key (widgets/appliance-run.js); "" for one the machine told no name of.
export const partName = (ctx, m, key) => (!key ? "" : key === "paused" ? ctx.t("ng.appliances.state.paused") : said(ctx, `ng.appliances.phase.${word(m, key)}`));

// Switched on and at rest; a plug that cannot tell (`powered` null) is not taken for it.
export const isIdle = (m) => m.state === "ready" && m.powered === true;

// What its meter shows now, for beside the state across the room: power, voltage and current, as Home Assistant writes them.
const METER = ["power", "voltage", "current"];
// How much of its full power it draws, in whole percent; null where one of the two is not known, or it draws next to nothing.
export function shareOf(ctx, m) {
  const w = m.most && m.state !== "offline" ? wattsOf(ctx, m.readings.power) : null, share = Math.round((w ?? NaN) / m.most * 100);
  return share >= 1 ? Math.min(100, share) : null;
}
// Of a maximum that is only usual for such a device the share is a rough one, and says so.
const percent = (ctx, m, share) => `${m.typical ? "~" : ""}${(share / 100).toLocaleString(ctx.lang, { style: "percent" })}`;
function meter(ctx, m) {
  if (m.state === "offline") return "";
  return METER.filter((role) => m.readings[role] && ctx.state(m.readings[role]).available).map((role) => {
    if (role === "power" && m.state === "discharging") return ownPower(ctx, m);
    const share = role === "power" ? shareOf(ctx, m) : null;
    return `${inWords(ctx, m.readings[role])}${share === null ? "" : ` (${percent(ctx, m, share)})`}`;
  }).join(" · ");
}

// What a speaker plays, of what its media player tells, and how loud: {title, artist, source, volume (0..1), muted}.
export function playOf(ctx, m) {
  const a = (m.player && ctx.hass.states[m.player]?.attributes) || {}, on = ["playing", "stopped"].includes(m.state);
  const title = on ? name(a.media_title) ?? name(a.media_channel) ?? "" : "", artist = on ? name(a.media_artist) ?? "" : "";
  return { title, artist, source: on ? name(a.source) ?? name(a.app_name) ?? "" : "", volume: typeof a.volume_level === "number" ? a.volume_level : null, muted: a.is_volume_muted === true };
}
// What a TV shows, by its app or input and never by a title: what somebody watches is theirs. {source, volume (0..1), muted}.
export function tvOf(ctx, m) {
  const a = ctx.hass.states[m.player]?.attributes ?? {}, on = m.state === "showing";
  return { source: on ? name(a.source) ?? name(a.app_name) ?? "" : "", volume: on && typeof a.volume_level === "number" ? a.volume_level : null, muted: on && a.is_volume_muted === true };
}
// Whether the unit is in reach, and on. The sensor of an air conditioner repeats its unit's mode; that of a floor heating says whether power is
// drawn, and of its thermostat only the thermostat itself knows: it may be off while power still flows, or work while the meter is away.
export const repeats = (m) => m.kind === "air_conditioner";
const GONE = ["unavailable", "unknown"];
export const unitThere = (ctx, m) => { const s = ctx.hass.states[m.climate]?.state; return repeats(m) ? m.state !== "offline" : !!s && !GONE.includes(s); };
export const unitOn = (ctx, m) => unitThere(ctx, m) && (repeats(m) ? m.state : ctx.hass.states[m.climate].state) !== "off";
// What the climate entity of an air conditioner or a floor heating tells: {now, target, low, high, fan}, the temperatures as numbers, null where there is none.
export function climateOf(ctx, m) {
  const a = (m.climate && ctx.hass.states[m.climate]?.attributes) || {}, on = unitOn(ctx, m), known = unitThere(ctx, m);
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null), set = (v) => (on ? num(v) : null);
  return { now: known ? num(a.current_temperature) : null, target: set(a.temperature), low: set(a.target_temp_low), high: set(a.target_temp_high), fan: on ? a.fan_mode ?? null : null };
}
export const degrees = (ctx, v) => `${v.toLocaleString(ctx.lang, { maximumFractionDigits: 1 })}°`;
// The target in words: one temperature, or a range; "" without.
export const targetOf = (ctx, { target, low, high }) => (target !== null ? degrees(ctx, target) : low !== null && high !== null ? `${low.toLocaleString(ctx.lang)}–${degrees(ctx, high)}` : "");
// A title in a line that is not its own.
const LINE = 30;
export const short = (s, most = LINE) => (s.length > most ? `${s.slice(0, most - 1).trimEnd()}…` : s);

// title: what plays, for a card with the room to say it in large. status: the state in a word; phase: what it does, where `big` does not say it already; big: what matters now;
// small: when; power: what it draws, or a dash; cost: what that costs an hour and what it cost in the last 24 hours, where it is counted; sun: beside the first, how much the sun gives of it ({html, label}); meter: all its plug measures, for across the room; settings: program, temperature, spin and door. What is not known is not there.
// nums: the same moments and degrees as numbers, each with the name of its label (ng.appliances.fact), what matters most first.
// paid: false where no cost is shown, so that none is asked for.
// How far a print is, in words: "42%" and "84/210"; "" for what is not told.
const howFar = (ctx, m) => ({ percent: m.print?.percent != null ? percentIn(ctx, m.print.percent) : "", layer: m.print?.layer ? m.print.layer.join("/") : "" });
const percentIn = (ctx, v) => (Math.floor(v) / 100).toLocaleString(ctx.lang, { style: "percent" });
export function lines(ctx, m, now, { paid = true } = {}) {
  const cost = paid ? ownCost(ctx, m) : [], power = m.readings?.power, sun = cost.length && cost[0] === ownRate(ctx, m) ? sunOf(ctx, power) : null;
  return { ...wordsOf(ctx, m, now), power: ownPower(ctx, m), ...(cost.length && { cost }), ...(sun && { sun: { html: sunSign(ctx, power), label: sun.label } }) };
}
function wordsOf(ctx, m, now) {
  const t = (key, vars) => ctx.t(`ng.appliances.${key}`, vars), when = (key, d) => (d ? [t(key, { time: clock(ctx, d, now) })] : []);
  // What cooks may still be hot when it is off.
  const status = t(`state.${isIdle(m) ? "on" : m.state === "off" && kindOf(m).finished ? "ready" : m.state}`);
  // Without contact the start gives way to that: a card has room for two.
  const lost = m.contact === false && m.state !== "offline", began = (key) => (lost ? [] : when(key, m.since));
  const at = (d) => clock(ctx, d, now), start = !lost && m.since ? [["began", at(m.since)]] : [];
  let phase = "", big = status, small = [], nums = [];
  const far = howFar(ctx, m), told = [far.percent, far.layer && t("at_layer", { layer: far.layer })].filter(Boolean).join(" · ");
  if (m.climate) {
    const c = climateOf(ctx, m), target = targetOf(ctx, c);
    small = [...(c.now !== null ? [t(kindOf(m).always ? "now_is" : "room_is", { value: degrees(ctx, c.now) })] : []), ...(target ? [t("target_is", { value: target })] : [])];
    nums = [...(c.now !== null ? [[kindOf(m).always ? "now" : "room", degrees(ctx, c.now)]] : []), ...(target ? [["target", target]] : [])];
    return { status, phase, big, small, nums, meter: meter(ctx, m), settings: [] };
  }
  if (m.kind === "tv") return { status, phase, big: short(tvOf(ctx, m).source) || status, small, nums, meter: meter(ctx, m), settings: [] };
  if (!runs(m)) {
    const { title, artist } = playOf(ctx, m);
    return { status, phase, big, small: [...[title, artist].filter(Boolean).map((s) => short(s)), ...(m.door === "open" ? [t("door.open")] : [])], title, artist, nums, meter: meter(ctx, m), settings: [] };
  }
  if (m.state === "running") {
    phase = m.print?.stage ?? (m.phase ? said(ctx, `ng.appliances.phase.${word(m)}`) : "");
    const left = m.ends ? m.ends - now : null;
    if (left !== null) big = left > 0 ? span(ctx, left) : t("soon");
    else if (far.percent) big = far.percent;
    else if (phase) { big = phase; phase = ""; }
    small = told ? [left === null && far.layer ? t("at_layer", { layer: far.layer }) : left === null ? "" : told, ...(left > 0 ? when("end", m.ends) : began("since"))].filter(Boolean) : [...(left > 0 ? when("end", m.ends) : []), ...began("since")];
    nums = [...(left > 0 ? [["left", big], ["ends", at(m.ends)]] : []), ...start];
  } else if (m.state === "done") {
    if (!kindOf(m).finished) big = t(kindOf(m).lift ? "unload_print" : "unload");
    small = when("since", m.finished);
    if (m.finished) nums = [["ended", at(m.finished)]];
  } else if (m.state === "delayed") {
    if (m.starts > now) { big = span(ctx, m.starts - now); small = when("start", m.starts); nums = [["until", big], ["starts", at(m.starts)]]; }
  } else if (m.state === "paused" || m.state === "error") { small = [...(told ? [told] : []), ...began("began")]; nums = start; }
  if (m.print && (m.state === "running" || m.state === "paused")) {
    if (far.percent) nums.push(["progress", far.percent]);
    if (far.layer) nums.push(["layer", far.layer]);
  }
  if (lost) small.push(t("no_contact"));
  return { status, phase, big, small, nums, meter: meter(ctx, m), settings: m.state === "offline" ? [] : settings(ctx, m) };
}

const SETTINGS = ["program", "temperature", "spin"];
const inWords = (ctx, id) => { const st = ctx.hass.states[id]; return typeof ctx.hass.formatEntityState === "function" ? ctx.hass.formatEntityState(st) : [st.state, st.attributes?.unit_of_measurement].filter(Boolean).join(" "); };
// A machine that runs is shut: only an open door is worth a word then.
const doorTold = (m) => m.door === "open" || (m.door === "closed" && m.state !== "running");
function settings(ctx, m) {
  const out = [];
  for (const role of SETTINGS) {
    const id = m.controls[role];
    if (!id || !ctx.state(id).available) continue;
    out.push(inWords(ctx, id));
  }
  if (doorTold(m)) out.push(ctx.t(`ng.appliances.door.${m.door}`));
  return out.filter(Boolean);
}
// A value as Home Assistant writes it, its unit apart: "1200 rpm" is a number and a word, "Cotton" is one word.
export function parted(text) {
  const found = /^([+\-\u2212]?\d[\d.,'\u2019\u00a0\u202f ]*?)[\u00a0\u202f ]*([^\d.,'\u2019\u00a0\u202f ].*)?$/.exec(text);
  return found && found[2] !== "\u00b0" ? { value: found[1], unit: found[2] ?? "" } : { value: text, unit: "" };
}
// What a card with room says in large, each with its name: what the run has used where a meter tells it, or else the
// settings. What the device draws is not among them: it has its one place on every card, beside the state. `used` in kWh (widgets/appliance-run.js), null while it is not known.
export function facts(ctx, m, used = null) {
  if (m.state === "offline" && !(m.climate && unitThere(ctx, m))) return [];
  const t = (key) => ctx.t(`ng.appliances.${key}`), there = (id) => id && ctx.state(id).available;
  if (m.climate) {
    const c = climateOf(ctx, m), target = targetOf(ctx, c), said = [];
    if (c.now !== null) said.push({ key: "inside", label: t(kindOf(m).always ? "room.fact.now" : "room.fact.inside"), value: degrees(ctx, c.now), unit: "" });
    if (target) said.push({ key: "target", label: t("room.fact.target"), value: target, unit: "" });
    return said;
  }
  if (!runs(m)) {
    const tv = m.kind === "tv", { source, volume, muted } = tv ? tvOf(ctx, m) : playOf(ctx, m), heard = [];
    // A TV's is said in large already.
    if (source && !tv) heard.push({ key: "source", label: t("room.fact.source"), value: source, unit: "" });
    if (muted) heard.push({ key: "volume", label: t("room.fact.volume"), value: t("room.muted"), unit: "" });
    else if (volume !== null) heard.push({ key: "volume", label: t("room.fact.volume"), value: String(Math.round(volume * 100)), unit: tv ? "" : "%" });
    if (m.door) heard.push({ key: "door", label: t("room.fact.door"), value: t(`room.door_is.${m.door}`), unit: "" });
    return heard.slice(0, 3);
  }
  const spent = used === null ? [] : [{ key: "used", label: t("room.fact.used"), value: used.toLocaleString(ctx.lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), unit: "kWh" }];
  if (spent.length || isKnown(ownPower(ctx, m))) return spent;
  const set = SETTINGS.filter((role) => there(m.controls[role])).map((role) => ({ key: role, label: t(`sheet.${role}`), ...parted(inWords(ctx, m.controls[role])) }));
  if (doorTold(m)) set.push({ key: "door", label: t("room.fact.door"), value: t(`room.door_is.${m.door}`), unit: "" });
  // An open door is worth more than how fast it spins.
  return set.length > 3 ? [...set.slice(0, 2), set.at(-1)] : set;
}
// What the words above read beside the machine's own sensor.
export const meterIds = (m) => [m.player, m.climate, ...Object.values(m.printer ?? {}), ...[...METER, "flow", "level"].map((role) => m.readings[role])].filter(Boolean);
export const settingIds = (m) => [...SETTINGS.map((role) => m.controls[role]).filter(Boolean), ...meterIds(m)];

// The word on a machine's display while it counts no time there; "" where the picture says it.
// Its numbers as they are shown: of a time only the hour, once. How long it is until then says the same, and so does a start whose end is known.
export const shownNums = (nums) => nums.filter(([k]) => k !== "left" && k !== "until" && !(k === "began" && nums.some(([one]) => one === "ends")));
export function displayWord(ctx, m) {
  if (m.kind === "battery") return m.level == null ? "" : (m.level / 100).toLocaleString(ctx.lang, { style: "percent" }).replace(/\s/g, "");
  if (m.climate) { const { target } = climateOf(ctx, m); return target === null ? "" : String(target); }
  if (m.state === "running" && m.print?.percent != null) return percentIn(ctx, m.print.percent).replace(/\s/g, "");
  const key = m.state === "running" ? (m.kind === "dishwasher" && m.phase !== "dry" ? "dishes" : m.phase === "dry" ? "dry" : "running") : ["paused", "done"].includes(m.state) ? m.state : null;
  return key ? ctx.t(`ng.appliances.display.${key}`) : "";
}

// ---- Spaces: where the machines stand, by their Area in Home Assistant

// all: false leaves out what nothing tells the work of, and what is always on.
export function spaces(ctx, { all: every = true } = {}) {
  const by = new Map(), only = (ctx.config?.screen?.appliance_areas ?? []).map((v) => (v === "unassigned" ? UNASSIGNED : String(v)));
  for (const m of machines(ctx)) {
    const id = m.area ?? UNASSIGNED;
    if ((only.length && !only.includes(id)) || (!every && untold(m))) continue;
    if (!by.has(id)) by.set(id, []);
    by.get(id).push(m);
  }
  const all = [...by].map(([id, list]) => ({ id, machines: list, laundry: list.some(works) && list.filter(works).every((m) => kindOf(m).laundry) }));
  const called = (s) => s.machines.find((m) => m.area_name)?.area_name ?? s.id;
  return all.sort((a, b) => (a.id === UNASSIGNED) - (b.id === UNASSIGNED)).map((s) => ({
    id: s.id, machines: s.machines, icon: kindOf(s.machines.find((m) => runs(m) && kindOf(m).laundry === s.laundry) ?? s.machines[0]).icon,
    title: s.id === UNASSIGNED ? ctx.t("ng.appliances.unassigned") : called(s),
  }));
}

// "The washer rinses, the dryer stands still", or "The washer and the dryer stand still"; for machines without an Area, where one is given.
export function sentence(ctx, space, now) {
  if (space.id === UNASSIGNED) return ctx.t("ng.appliances.unassigned_hint");
  // Of more than three only what is on, in the screen's order; of many of those their number.
  // That nothing works is said only of what tells it; what is always on, as a floor heating, counts while it works.
  const warm = space.machines.filter((m) => m.state === "warming"), telling = space.machines.filter((m) => !untold(m)), told = space.machines.filter((m) => telling.includes(m) || warm.includes(m)), { large, tiles } = layoutOf(telling, { far: true });
  const on = !told.length ? space.machines.slice(0, 3) : told.length > 3 ? [...[...large, ...tiles].filter(isOn), ...warm] : told;
  if (!on.length) return ctx.t("ng.appliances.quiet");
  if (on.length > 3) {
    const key = `ng.appliances.busy.${new Intl.PluralRules(ctx.lang).select(on.length)}`, said = ctx.t(key, { count: on.length });
    return said === key ? ctx.t("ng.appliances.busy.other", { count: on.length }) : said;
  }
  const all = on.map((m, i) => {
    const kind = ctx.t(`ng.appliances.kind.${m.kind}`), name = i && m.name === kind ? ctx.t(`ng.appliances.mid.${m.kind}`) : m.name;
    const doing = m.state === "running" && m.phase ? said(ctx, `ng.appliances.says.${word(m)}`) : "";
    // A machine that is off stands still; a unit on the wall is only switched off, and a hob does not run: it may still be hot.
    const state = ["off", "ready"].includes(m.state) && kindOf(m).finished ? "not_running" : m.state !== "off" ? m.state : m.climate ? "not_on" : m.kind === "tv" ? "switched_off" : m.state;
    if (state === "done" && kindOf(m).finished) return { name, key: "finished", does: ctx.t("ng.appliances.says.finished") };
    if (state === "done" && kindOf(m).lift) return { name, key: "lift", does: ctx.t("ng.appliances.says.lift") };
    return { name, key: doing ? word(m) : state, does: doing || ctx.t(`ng.appliances.says.${state}`) };
  });
  if (all.length > 1 && all.every((m) => m.does === all[0].does)) {
    const names = all.map((m) => m.name), last = names.pop();
    return ctx.t(`ng.appliances.all.${all[0].key}`, { names: ctx.t("ng.appliances.and", { names: names.join(", "), last }) });
  }
  return all.map((m) => m.does.replace("{name}", () => m.name)).join(", ");
}
