// The media screen from the phone (SPEC-068): Media's "On the screen" strip and the Screen settings
// sheet (the sheet kind "screen").
//
//   renderStrip(ctx) -> {el, update(ctx, screen)}   a chip per view that is on (the media screen's
//       `views`), the one the screen is set to filled; a row with the screen's switch (with
//       screen-host), Rotation and "Screen settings ›"
//       While the screen is set to the Sound map (SPEC-067 Amendment 2), its Map chips, the Band map's
//       Octave chips (only on Band), the Modes map's Look chips (only on Modes, SPEC-087) and Live sit
//       right under the view chips: the maintainer found
//       them too deep in the sheet alone. Above them, whatever the view, Light or dark: Dark, Light,
//       By daylight (the screen's `<prefix>_scheme`; a glossy screen cannot be read dark in the sun).
//       While the screen is set to Room curve (SPEC-091), "Mark before" and "End comparison" under the
//       view chips with their help line: live-sound's input_buttons, named by media-screen's listening
//       sensor (room_curve_mark, room_curve_clear); End comparison confirms in place.
//   showOnScreen(el, ctx, screen, view)             sets the screen's view: input_select.<prefix>_view
//       at once (optimistic, rolled back with a toast), and rotation off when it is on: a person's
//       choice wins over the clock (SPEC-068 decision)
//   render(ctx, spec) / update(el, ctx)             the sheet: every helper of the screen as a
//       drop-down row (light or dark, layout, colour scheme, accent, cover margin, rotation interval, lyrics timing)
//       or a switch (rotation, grain, each view), each only when its helper exists; then the Sound map's
//       group (SPEC-067 Amendment 2): Map, Octave (only while the map is Band), Look (only while it is
//       Modes, SPEC-087) and Live; then Room curve's before and after (SPEC-091): the help line and
//       the same two buttons, whatever the view
//
// spec = {kind: "screen", prefix, title}

import { SCREEN_VIEWS, helperIds, optionOf, screenViewOf } from "./listening.js";
import { el, number, operable, setAttr, setText } from "./page-kit.js";
import { armed } from "./confirm.js";

export const STRIP_STYLE = `
  .media .screen[hidden] { display: none; }
  .media .screen .sec { font-size: 12.5px; font-weight: 600; margin: 22px 4px 8px; color: var(--mut);
                        text-transform: uppercase; letter-spacing: .5px; }
  .media .screen .box { padding: 12px; border-radius: 18px; background: var(--card); border: 1px solid var(--line); }
  .media .screen .chips { display: flex; flex-wrap: wrap; gap: 8px; padding-bottom: 6px; }
  .media .screen .chip { min-width: 44px; min-height: 44px; margin: 0; padding: 0 16px; border: 0; border-radius: 22px;
                         background: var(--chip); color: var(--fg); font: inherit; font-size: 14.5px; cursor: pointer; }
  .media .screen .chip[aria-pressed="true"] { background: var(--acc); color: #fff; font-weight: 600; }
  .media .screen .chip:disabled { opacity: .5; cursor: default; }
  .media .screen .soundmap[hidden], .media .screen .soundmap [hidden] { display: none; }
  .media .screen .soundmap { padding: 4px 0 6px; }
  .media .screen .scheme[hidden] { display: none; }
  .media .screen .scheme { padding: 4px 0 6px; }
  .media .screen .sm-label { font-size: 12.5px; color: var(--mut); margin: 8px 2px 6px; }
  .media .screen .soundmap .chips { padding-bottom: 2px; }
  .media .screen .roomcurve[hidden] { display: none; }
  .media .screen .roomcurve { padding: 4px 0 6px; }
  /* not .chip: a press, not a choice that stays (and the view chips' own queries stay theirs) */
  .media .screen .rc-btn { min-width: 44px; min-height: 44px; margin: 0; padding: 0 16px; border: 0; border-radius: 22px;
                           background: var(--chip); color: var(--fg); font: inherit; font-size: 14.5px; cursor: pointer; }
  .media .screen .rc-btn:disabled { opacity: .5; cursor: default; }
  .media .screen .rc-btn[data-armed] { background: var(--poor, #e5484d); color: #fff; font-weight: 600; }
  ${switchStyle(".media .screen")}
  .media .screen .more { width: 100%; justify-content: space-between; border: 0; background: none; color: var(--fg);
                         font: inherit; font-size: 15px; text-align: left; cursor: pointer; padding: 0; --mdc-icon-size: 20px; }
  .media .screen .more ha-icon { color: var(--mut); }
`;

// A row with a name on the left and a switch on the right (Settings' look), at least 48 px.
function switchStyle(scope) {
  return `
  ${scope} .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 48px;
                  border-top: 1px solid var(--line); font-size: 15px; overflow-wrap: break-word; }
  ${scope} .row[hidden] { display: none; }
  ${scope} .row .name { flex: 1; min-width: 0; }
  ${scope} .row small { display: block; font-size: 12.5px; color: var(--mut); }
  ${scope} .switch { box-sizing: border-box; flex: 0 0 auto; width: 56px; min-height: 44px; margin: 0; padding: 0 4px;
                     border: 0; background: none; cursor: pointer; display: flex; align-items: center; }
  ${scope} .switch i { position: relative; display: block; width: 46px; height: 28px; border-radius: 14px; background: var(--line); }
  ${scope} .switch i::after { content: ""; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px;
                              border-radius: 50%; background: var(--card); box-shadow: 0 1px 2px rgba(0, 0, 0, .25); }
  ${scope} .switch[aria-checked="true"] i { background: var(--acc); }
  ${scope} .switch[aria-checked="true"] i::after { left: 21px; }
  ${scope} .switch:disabled { opacity: .45; cursor: default; }
  ${scope} button:focus-visible, ${scope} select:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }`;
}

const ERROR = "card.pocket.screen.error";

function send(root, ctx, domain, service, data, expect) {
  ctx.optimistic?.send(root, ctx.hass, { domain, service, data, errorKey: ERROR, expect });
}

function toggle(root, ctx, id) {
  const state = ctx.hass?.states?.[id];
  if (!operable(state) || ctx.offline) return;
  const on = state.state === "on";
  send(root, ctx, "input_boolean", on ? "turn_off" : "turn_on", { entity_id: id }, { [id]: { state: on ? "off" : "on" } });
}

export function showOnScreen(root, ctx, screen, view) {
  const ids = helperIds(screen.prefix);
  const option = optionOf(view);
  if (!option || ctx.offline || !operable(ctx.hass?.states?.[ids.view])) return;
  send(root, ctx, "input_select", "select_option", { entity_id: ids.view, option }, { [ids.view]: { state: option } });
  if (ctx.hass?.states?.[ids.rotation]?.state === "on") {
    send(root, ctx, "input_boolean", "turn_off", { entity_id: ids.rotation }, { [ids.rotation]: { state: "off" } });
  }
}

function switchRow(className) {
  const row = el("div", `row ${className}`, `<span class="name"></span><button class="switch" type="button" role="switch"><i></i></button>`);
  return { row, name: row.querySelector(".name"), button: row.querySelector(".switch") };
}

function setSwitch(ctx, entry, name, state) {
  setText(entry.name, name);
  setAttr(entry.button, "aria-label", name);
  setAttr(entry.button, "aria-checked", String(state?.state === "on"));
  entry.button.disabled = !operable(state) || !!ctx.offline;
}

export function renderStrip(ctx) {
  const root = el("div", "screen", `<div class="sec"></div><div class="box"><div class="chips" role="group"></div></div>`);
  const box = root.querySelector(".box");
  const power = switchRow("sw-power");
  const rotation = switchRow("sw-rotation");
  const more = el("button", "row more", `<span class="name"></span><ha-icon icon="mdi:chevron-right"></ha-icon>`);
  more.type = "button";
  const sound = el("div", "soundmap", `<div class="sm-mapbox"><div class="sm-label"></div><div class="chips sm-map" role="group"></div></div>
    <div class="sm-octave"><div class="sm-label"></div><div class="chips" role="group"></div></div>
    <div class="sm-look"><div class="sm-label"></div><div class="chips" role="group"></div></div>`);
  const live = switchRow("sw-live");
  sound.append(live.row);
  // Light or dark (2026-12-12): under the view chips whatever the view, for a glossy screen in the sun.
  const scheme = el("div", "scheme", `<div class="sm-label"></div><div class="chips" role="group"></div>`);
  const parts = { ctx, screen: null, chips: new Map(), power, rotation, more, sec: root.querySelector(".sec"), list: root.querySelector(".chips"),
    sound, live, scheme, smKey: null, octKey: null, lookKey: null, schemeKey: null };
  // SPEC-091: Room curve's before and after, while the screen shows Room curve
  parts.roomCurve = compareBox(root, () => parts.ctx, () => parts.screen?.listening);
  box.append(scheme, sound, parts.roomCurve.el, power.row, rotation.row, more);
  live.button.addEventListener("click", () => parts.screen && toggle(root, parts.ctx, helperIds(parts.screen.prefix).soundLive));

  power.button.addEventListener("click", () => toggle(root, parts.ctx, parts.screen?.listening?.screen_power));
  rotation.button.addEventListener("click", () => parts.screen && toggle(root, parts.ctx, helperIds(parts.screen.prefix).rotation));
  more.addEventListener("click", () => {
    if (!parts.screen) return;
    parts.ctx.openSheet?.({ kind: "screen", prefix: parts.screen.prefix, title: parts.ctx.t("card.pocket.screen.settings") });
  });

  const update = (next, screen) => {
    parts.ctx = next;
    parts.screen = screen;
    root.hidden = !screen;
    if (!screen) return;
    const { t, hass } = next;
    setText(parts.sec, t("card.pocket.screen.title"));
    setAttr(parts.list, "aria-label", t("card.pocket.screen.title"));
    const key = screen.views.join(" ");
    if (parts.key !== key) {
      parts.key = key;
      parts.chips.clear();
      parts.list.replaceChildren(...screen.views.map((view) => {
        const chip = el("button", "chip");
        chip.type = "button";
        chip.addEventListener("click", () => showOnScreen(root, parts.ctx, parts.screen, view));
        parts.chips.set(view, chip);
        return chip;
      }));
    }
    const ids = helperIds(screen.prefix);
    const current = screenViewOf(hass, screen);
    const settable = operable(hass?.states?.[ids.view]) && !next.offline;
    for (const [view, chip] of parts.chips) {
      setText(chip, t(`card.pocket.screen.view.${view}`));
      setAttr(chip, "aria-pressed", String(view === current));
      chip.disabled = !settable;
    }
    const powerId = screen.listening?.screen_power;
    power.row.hidden = !powerId || !hass?.states?.[powerId];
    if (!power.row.hidden) setSwitch(next, power, t("card.pocket.screen.power"), hass.states[powerId]);
    rotation.row.hidden = !hass?.states?.[ids.rotation];
    if (!rotation.row.hidden) setSwitch(next, rotation, t("card.pocket.screen.rotation"), hass.states[ids.rotation]);
    setText(more.querySelector(".name"), t("card.pocket.screen.settings"));
    updateSound(root, parts, next, screen, current);
    parts.roomCurve.update(current === "room_curve");
    parts.scheme.hidden = !hass?.states?.[ids.scheme];
    if (!parts.scheme.hidden) {
      setText(parts.scheme.querySelector(".sm-label"), t("card.pocket.screen.helper.scheme"));
      chipGroup(root, parts, parts.scheme.querySelector(".chips"), ids.scheme, "schemeKey", (o) => optionText(t, o));
    }
  };
  update(ctx, null);
  return { el: root, update, parts };
}

// SPEC-091: Room curve's "Mark before" and "End comparison" with their help line: live-sound's
// input_buttons as media-screen's listening sensor names them (room_curve_mark, room_curve_clear). A
// press is sent at once; End comparison drops the before curves, so it confirms in place. Hidden
// without the buttons (no room_curve_sensor, or live-sound without SPEC-091) or when `shown` is false.
function compareBox(root, ctxOf, listeningOf) {
  const box = el("div", "roomcurve", `<div class="sm-label"></div><div class="chips rc-acts" role="group">
    <button class="rc-btn rc-mark" type="button"></button><button class="rc-btn rc-clear" type="button"></button></div>`);
  const mark = box.querySelector(".rc-mark"), clear = box.querySelector(".rc-clear");
  const press = (key) => {
    const ctx = ctxOf(), id = listeningOf()?.[key];
    if (!id || ctx.offline || !operable(ctx.hass?.states?.[id])) return;
    send(root, ctx, "input_button", "press", { entity_id: id }, { [id]: { changed: true } });
  };
  mark.addEventListener("click", () => press("room_curve_mark"));
  const disarm = armed(clear, () => ctxOf().t("card.pocket.screen.room_curve.confirm_clear"), () => press("room_curve_clear"));
  const update = (shown) => {
    const { t, hass, offline } = ctxOf();
    const ids = listeningOf() ?? {};
    const markState = hass?.states?.[ids.room_curve_mark], clearState = hass?.states?.[ids.room_curve_clear];
    box.hidden = !shown || !markState || !clearState;
    if (box.hidden) { disarm(); return; }
    setText(box.querySelector(".sm-label"), t("card.pocket.screen.room_curve.help"));
    setText(mark, t("card.pocket.screen.room_curve.mark"));
    if (!clear.hasAttribute("data-armed")) setText(clear, t("card.pocket.screen.room_curve.clear"));
    mark.disabled = !operable(markState) || !!offline;
    clear.disabled = !operable(clearState) || !!offline;
  };
  return { el: box, update };
}

// The Sound map's rows under the view chips: a chip group per helper (its options), shown while the
// screen is set to the Sound map and the helper exists; the octaves only on Band.
function chipGroup(root, parts, holder, id, keyName, text) {
  const state = parts.ctx.hass?.states?.[id];
  const options = state?.attributes?.options ?? [];
  const key = options.join("|");
  if (parts[keyName] !== key) {
    parts[keyName] = key;
    holder.replaceChildren(...options.map((option) => {
      const chip = el("button", "chip");
      chip.type = "button";
      chip.dataset.option = option;
      chip.addEventListener("click", () => {
        const ctx = parts.ctx;
        if (ctx.offline || !operable(ctx.hass?.states?.[id])) return;
        send(root, ctx, "input_select", "select_option", { entity_id: id, option }, { [id]: { state: option } });
      });
      return chip;
    }));
  }
  const settable = operable(state) && !parts.ctx.offline;
  for (const chip of holder.children) {
    setText(chip, text(chip.dataset.option));
    setAttr(chip, "aria-pressed", String(chip.dataset.option === state?.state));
    chip.disabled = !settable;
  }
}

function updateSound(root, parts, ctx, screen, current) {
  const { t, hass } = ctx;
  const ids = helperIds(screen.prefix);
  const box = parts.sound;
  box.hidden = current !== "sound_map" || !hass?.states?.[ids.soundMap];
  if (box.hidden) return;
  const [mapLabel, octaveLabel] = box.querySelectorAll(".sm-label");
  setText(mapLabel, t("card.pocket.screen.helper.soundMap"));
  setText(octaveLabel, t("card.pocket.screen.helper.soundOctave"));
  chipGroup(root, parts, box.querySelector(".sm-map"), ids.soundMap, "smKey", (o) => optionText(t, o));
  const octave = box.querySelector(".sm-octave");
  octave.hidden = hass.states[ids.soundMap].state !== BAND || !hass.states[ids.soundOctave];
  if (!octave.hidden) chipGroup(root, parts, octave.querySelector(".chips"), ids.soundOctave, "octKey", (o) => String(o));
  const look = box.querySelector(".sm-look");
  look.hidden = hass.states[ids.soundMap].state !== MODES || !hass.states[ids.soundModesLook];
  if (!look.hidden) {
    setText(look.querySelector(".sm-label"), t("card.pocket.screen.helper.soundModesLook"));
    chipGroup(root, parts, look.querySelector(".chips"), ids.soundModesLook, "lookKey", (o) => optionText(t, o));
  }
  parts.live.row.hidden = !hass.states[ids.soundLive];
  if (!parts.live.row.hidden) setSwitch(ctx, parts.live, t("card.pocket.screen.helper.soundLive"), hass.states[ids.soundLive]);
}

// --- The Screen settings sheet --------------------------------------------------------------------

const SHEET_STYLE = `
  .scr { padding: 0 4px 12px; }
  .scr h3 { margin: 4px 0 12px; font-size: 17px; font-weight: 600; }
  .scr .gh { margin: 14px 0 4px; font-size: 13px; font-weight: 600; color: var(--mut); }
  .scr .row select { flex: 0 1 auto; max-width: 55%; min-height: 44px; border: 0; background: none; color: var(--mut);
                     font: inherit; font-size: 15px; text-align: right; text-align-last: right; cursor: pointer; }
  .scr .row select:disabled { opacity: .5; }
  .scr .roomcurve[hidden] { display: none; }
  .scr .roomcurve .sm-label { font-size: 13px; color: var(--mut); margin: 4px 0 8px; }
  .scr .roomcurve .rc-acts { display: flex; flex-wrap: wrap; gap: 8px; }
  .scr .roomcurve .rc-btn { min-width: 44px; min-height: 44px; margin: 0; padding: 0 16px; border: 0; border-radius: 22px;
                          background: var(--chip); color: var(--fg); font: inherit; font-size: 14.5px; cursor: pointer; }
  .scr .roomcurve .rc-btn:disabled { opacity: .5; cursor: default; }
  .scr .roomcurve .rc-btn[data-armed] { background: var(--poor, #e5484d); color: #fff; font-weight: 600; }
  ${switchStyle(".scr")}
`;

// The drop-down rows: a select's options, or an input_number's steps.
const PICKS = ["scheme", "layout", "style", "accent", "margin", "rotationS", "lyricsOffset"];
const SWITCHES = ["rotation", "grain"];
// The Sound map's group: its picks and its switch, below the views.
const SOUND_PICKS = ["soundMap", "soundOctave", "soundModesLook"];
const BAND = "Band";
// The one map with looks (SPEC-087): its Look shows only while it is chosen, as the Octave on Band.
const MODES = "Modes";

function stepsOf(attrs) {
  const min = Number(attrs?.min), max = Number(attrs?.max), step = Number(attrs?.step) || 1;
  if (![min, max].every(Number.isFinite) || max < min || (max - min) / step > 200) return [];
  const out = [];
  for (let k = 0; min + k * step <= max + 1e-9; k++) out.push(Math.round((min + k * step) * 1000) / 1000);
  return out;
}

function numberText(ctx, value, unit) {
  const digits = Number.isInteger(value) ? 0 : 2;
  return unit ? `${number(ctx, value, digits)} ${unit}` : number(ctx, value, digits);
}

export function render(ctx, spec) {
  const root = el("div", "scr");
  root.innerHTML = `<style>${SHEET_STYLE}</style><h3></h3><div class="looks"></div><div class="gh views-h"></div><div class="views"></div>
    <div class="gh sound-h"></div><div class="sound"></div><div class="gh left-h"></div><div class="left"></div><div class="gh rc-h"></div>`;
  const ids = helperIds(spec.prefix);
  const parts = { ctx, spec, ids, picks: {}, switches: {}, views: {}, left: new Map() };
  const looks = root.querySelector(".looks"), sound = root.querySelector(".sound");
  for (const key of [...PICKS, ...SOUND_PICKS]) {
    const row = el("label", `row pick pick-${key}`, `<span class="name"></span><select></select>`);
    const select = row.querySelector("select");
    select.addEventListener("change", () => pick(root, key, select.value));
    parts.picks[key] = { row, select, name: row.querySelector(".name") };
    (SOUND_PICKS.includes(key) ? sound : looks).append(row);
    if (key === "rotationS") {
      for (const sw of SWITCHES) {
        parts.switches[sw] = switchRow(sw);
        parts.switches[sw].button.addEventListener("click", () => toggle(root, parts.ctx, ids[sw]));
        looks.insertBefore(parts.switches[sw].row, row);
      }
    }
  }
  const views = root.querySelector(".views");
  for (const view of SCREEN_VIEWS) {
    parts.views[view] = switchRow(`view-${view}`);
    parts.views[view].button.addEventListener("click", () => toggle(root, parts.ctx, ids.viewSwitch(view)));
    views.append(parts.views[view].row);
  }
  parts.switches.soundLive = switchRow("soundLive");
  parts.switches.soundLive.button.addEventListener("click", () => toggle(root, parts.ctx, ids.soundLive));
  sound.append(parts.switches.soundLive.row);
  // SPEC-091: the listening sensor names live-sound's buttons
  parts.roomCurve = compareBox(root, () => parts.ctx, () => listeningOf(parts.ctx.hass, spec.prefix));
  root.append(parts.roomCurve.el);
  root._screen = parts;
  update(root, ctx);
  return root;
}

function pick(root, key, value) {
  const { ctx, ids } = root._screen;
  const id = ids[key];
  const domain = id.split(".")[0];
  if (ctx.offline || !operable(ctx.hass?.states?.[id])) return;
  if (domain === "input_select") {
    send(root, ctx, "input_select", "select_option", { entity_id: id, option: value }, { [id]: { state: value } });
  } else {
    const n = Number(value);
    send(root, ctx, "input_number", "set_value", { entity_id: id, value: n }, { [id]: { changed: true } });
  }
}

export function update(root, ctx) {
  const parts = root._screen;
  parts.ctx = ctx;
  const { t, hass } = ctx;
  setText(root.querySelector("h3"), t("card.pocket.screen.settings"));
  const map = hass?.states?.[parts.ids.soundMap]?.state;
  const band = map === BAND, modes = map === MODES;
  for (const key of [...PICKS, ...SOUND_PICKS]) {
    const entry = parts.picks[key];
    const state = hass?.states?.[parts.ids[key]];
    entry.row.hidden = !state || (key === "soundOctave" && !band) || (key === "soundModesLook" && !modes);
    if (!state) continue;
    const label = t(`card.pocket.screen.helper.${key}`);
    setText(entry.name, label);
    setAttr(entry.select, "aria-label", label);
    const isSelect = parts.ids[key].startsWith("input_select.");
    const options = isSelect ? (state.attributes?.options ?? []).map((o) => [o, optionText(t, o)])
      : stepsOf(state.attributes).map((v) => [String(v), numberText(ctx, v, state.attributes?.unit_of_measurement)]);
    const fillKey = options.map(([v, text]) => `${v}=${text}`).join("|");
    if (entry.key !== fillKey) {
      entry.key = fillKey;
      entry.select.replaceChildren(...options.map(([value, text]) => {
        const option = el("option");
        option.value = value;
        option.textContent = text;
        return option;
      }));
    }
    const value = isSelect ? state.state : String(Math.round(Number(state.state) * 1000) / 1000);
    if (entry.select.value !== value) entry.select.value = value;
    entry.select.disabled = !operable(state) || !!ctx.offline;
  }
  for (const sw of [...SWITCHES, "soundLive"]) {
    const state = hass?.states?.[parts.ids[sw]];
    parts.switches[sw].row.hidden = !state;
    if (state) setSwitch(ctx, parts.switches[sw], t(`card.pocket.screen.helper.${sw}`), state);
  }
  let anyView = false;
  for (const view of SCREEN_VIEWS) {
    const state = hass?.states?.[parts.ids.viewSwitch(view)];
    parts.views[view].row.hidden = !state;
    if (!state) continue;
    anyView = true;
    setSwitch(ctx, parts.views[view], t(`card.pocket.screen.view.${view}`), state);
  }
  const heading = root.querySelector(".views-h");
  heading.hidden = !anyView;
  setText(heading, t("card.pocket.screen.views"));
  const soundHeading = root.querySelector(".sound-h");
  soundHeading.hidden = !hass?.states?.[parts.ids.soundMap];
  setText(soundHeading, t("card.pocket.screen.sound"));
  updateLeftOut(root, ctx, !soundHeading.hidden);
  parts.roomCurve.update(true);
  const rcHeading = root.querySelector(".rc-h");
  rcHeading.hidden = parts.roomCurve.el.hidden;
  setText(rcHeading, t("card.pocket.screen.room_curve.title"));
}

const listeningOf = (hass, prefix) => hass?.states?.[`sensor.${prefix}_listening`]?.attributes;

// audio-sensor's per-board switch "… left out of sound maps", one row each, by the board's name: shown
// with the Sound map's group. A board is found by its switch's id, so a home's boards need no listing.
const LEFT_OUT = /_sound_map_left_out$/;
const LEFT_SUFFIX = / left out of sound maps$/i;

function updateLeftOut(root, ctx, shown) {
  const parts = root._screen;
  const { t, hass } = ctx;
  const ids = shown ? Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("input_boolean.") && LEFT_OUT.test(id)) : [];
  const named = ids.map((id) => [id, String(hass.states[id].attributes?.friendly_name ?? id).replace(LEFT_SUFFIX, "")])
    .sort((a, b) => a[1].localeCompare(b[1]));
  const heading = root.querySelector(".left-h");
  heading.hidden = !named.length;
  setText(heading, t("card.pocket.screen.left_out"));
  const box = root.querySelector(".left");
  const key = named.map(([id]) => id).join("|");
  if (parts.leftKey !== key) {
    parts.leftKey = key;
    parts.left = new Map(named.map(([id]) => {
      const entry = switchRow(`left-${id.split(".")[1]}`);
      entry.button.addEventListener("click", () => toggle(root, parts.ctx, id));
      return [id, entry];
    }));
    box.replaceChildren(...[...parts.left.values()].map((e) => e.row));
  }
  for (const [id, name] of named) setSwitch(ctx, parts.left.get(id), name, hass.states[id]);
}

// An option of the screen's helpers to its translation key: "Now playing" -> now_playing,
// "From the cover" -> from_the_cover, "Dusk blue" -> dusk_blue.
// An option the catalog does not know (a home's own) shows as it is.
function optionText(t, option) {
  const key = `card.pocket.screen.option.${optionKey(option)}`;
  const text = t(key);
  return text === key ? String(option) : text;
}

const optionKey = (option) => String(option).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
