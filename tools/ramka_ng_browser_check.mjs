#!/usr/bin/env node
// Ramka NG browser check: headless Chrome opens the harness page (cards/ng/testing/harness.html,
// the app with a fake hass) for every case of the matrix, writes a screenshot per case, and fails
// when the page logged an error or the document scrolls horizontally (the harness writes its
// verdict into the page title).
//
//   node tools/ramka_ng_browser_check.mjs --out <dir> [--only <name>[,<name>...]] [--chrome <path>] [--jobs <n>] [--verbose]
//
// Prints the cases that fail and a last line; --verbose prints every case.
// --jobs: so many cases side by side, each in a Chrome of its own; by default one less than the processors, four at most.
//
// A name is a file name without .png, or its beginning up to a dash ("ambient-far" runs every
// size and theme of it). Ambient: ambient-{far,near,empty}-{night,day}-<W>x<H>; Settings:
// settings-{night,day}-<W>x<H>, settings-pl-night-<W>x<H> (in Polish), settings-system-day-<W>x<H>
// (the system font; the harness fails a settings button outside its card); energy-<state>-{night,day}-<W>x<H>
// the Energy page, its details and its Ambient screen. appliances-<scene>-{night,day}-<W>x<H>
// the Appliances page with the machines of a scene (sceneMachines in testing/fixture-hass.mjs), appliances-ambient-<scene>-... their screen in Ambient. `empty` is Ambient far
// with no room sensor in the config;
// ambient-short-{night,day}-<W>x<H> the overview across the room on a short WebView (SHORT_SIZES),
// paused music and a long condition (the harness fails when a card cuts a text off);
// header-ambient-<screen>-<W>x<H> and header-dash-<page>-<W>x<H> every Ambient screen and Dashboard
// page with two alerts: the harness fails when the title, the clock or the content is off the mode's
// inset, and the run fails when the title's or the clock's offset differs between screens of a mode.
// The notice centre (SPEC-078), at CENTRE_SIZES: centre-{hub,legacy}-{night,day}-<W>x<H> (the centre
// open in hub and legacy mode), centre-hub-pl-night-<W>x<H> (in Polish), centre-hub-pressed-<W>x<H>
// (a line right after Later), warnings-sheet-hub-<W>x<H> (the weather notice tapped),
// header-hub-{one,many,bell}-<W>x<H> (the pill, the bell) and ambient-hub-many-<W>x<H> (no bell).
// On the top layer (an open sheet, else the header) the harness fails a text cut off without its
// ellipsis, a sheet scrolling sideways, a button under the touch size or covered, a row's overlap.
// The classic Ramka's notice layers (SPEC-083) on their own harness (cards/testing/notices-harness.html:
// the real notices-card, timer-status-card and weather cards over a fake hass, stand-ins for the
// music view, the tap shield and the pause corner), at CLASSIC_SIZES: classic-<state>-<W>x<H>, <state>
// one of CLASSIC_STATES. Each fails when an element its state names is not the topmost at its point
// (every pair of layers that can meet, hit-tested where both cover), an element that must be hidden
// shows or is missing, the pill covers the page title's stand-in or shows on the controls, the notice
// banner does not cover that title, the pill and the weather banner at their longest stand less than
// 16 px apart or the weather banner is off 72 px or over the page title (beside), the pill or the notice banner is not opaque, the notices button is not the
// compact 44 px one, a centre line rests in the bottom 72 px, the centre's Close is not topmost at rest
// and scrolled to the end, its scroll cue is wrong, a text is cut off (sideways without an
// ellipsis, at the bottom, or past the screen's edge), a button is under 44 px high, or the page
// logged an error. The ambient top zone's cases (cards/testing/zone-pages-harness.html: the real
// corner-taps-card, notices-card, weather-banner-card and each ambient screen's cards in a stand-in for
// the sections view), zone-<page>-<kind>-<W>x<H> at CLASSIC_SIZES, fail when the zone is on where it must
// not be or off where it must, a page box enters the zone, passes the bottom or moves with the notice,
// the page does not end 8 px above the bottom, the zone's title, the pill or the weather banner is not
// where the zone puts it, or the title and the pill meet; zone-resize-<page>-<way> run the checks again
// after the viewport turns.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HARNESS = "/components/ramka/cards/ng/testing/harness.html";
const CLASSIC_HARNESS = "/components/ramka/cards/testing/notices-harness.html";
const ZONE_HARNESS = "/components/ramka/cards/testing/zone-pages-harness.html";
export const SIZES = ["1100x720", "1280x800", "1180x820", "820x1180"];
export const SHORT_SIZES = ["1100x640", "1100x680"];
export const THEMES = { night: "dark", day: "light" };
// The header's inset: the wall tablet's WebView and portrait; every Ambient screen (music is the
// takeover, the others with the player paused) and every Dashboard page.
export const HEADER_SIZES = ["1100x680", "820x1180"];
export const HEADER_SCREENS = ["overview", "climate", "air", "photos", "calendar", "music"];
// The notice centre's scenes: the wall tablet's WebView and portrait.
export const CENTRE_SIZES = ["1100x680", "820x1180"];
// The classic notice layers' scenes: the wall tablet's WebView and the 1280x800 tablet.
export const CLASSIC_SIZES = ["1100x720", "1280x800"];
export const CLASSIC_STATES = ["none", "one", "many", "button-none", "centre", "centre-hidden", "centre-pl", "banner", "banner-music",
  "centre-long", "centre-long-end", "alarm", "alarm-timer", "alarm-acked", "alarm-outage", "beside", "beside-banner", "beside-controls", "legacy"];
// The classic Ramka's ambient top zone (SPEC-083): every ambient screen without a notice, with one, with
// the longest; without the hub and with the legacy weather banner on two screens; the calendar and the
// controls (no zone); a dashboard whose gestures card has no `zone` (as before); Home Assistant's header and a
// docked sidebar shown (`header`: the title, the weather banner and the pill in the zone below the header;
// `header-banner`: a notice banner up, the title and the weather banner hidden under it); the HiFiSync view
// with the weather banner (`music-weather`).
export const ZONE_PAGES = ["climate", "air", "plants", "status", "photos", "now-playing", "music"];
export const ZONE_KINDS = ["none", "one", "long"];
export const ZONE_EXTRA = [["climate", "legacy"], ["plants", "legacy"], ["air", "weather"], ["plants", "weather"],
  ["calendar", "one"], ["controls", "one"], ["climate", "off"], ["plants", "off"], ["air", "header"], ["plants", "header"],
  ["music", "weather"], ["air", "header-banner"], ["music", "header"]];
// The viewport turns or resizes with the longest pill up: the zone and the flexible card follow.
export const ZONE_RESIZES = { shrink: [[1280, 800], [800, 1280]], grow: [[800, 1280], [1280, 800]] };
export const ZONE_RESIZE_PAGES = ["climate", "air", "plants", "music"];
// The hub's strings without a weather entry: the weather cards stand beside the notices. The beside
// states and centre-long[-end] (the weather button under the open centre) use them.
const NO_WEATHER = "/components/ramka/cards/testing/notices-strings-no-weather.json";
const NO_WEATHER_STATES = new Set(["beside", "beside-banner", "beside-controls", "centre-long", "centre-long-end"]);
export const HEADER_PAGES = ["home", "climate", "air", "music", "photos", "calendar", "plants", "status", "controls", "settings"];
const AMBIENT = { far: { placement: "far" }, near: { placement: "near" }, empty: { placement: "far", nosensor: true } };

// Every case: {name, query, width, height}; a case on another harness than NG's carries `harness`.
export function matrix() {
  const cases = [];
  const size = (s) => s.split("x").map(Number);
  // The overview's photo, tapped: its window, also in Editorial, whose cards have no background to lend it.
  for (const s of ["1280x800", "820x1180"]) for (const look of ["sharp", "editorial"]) for (const k of Object.keys(THEMES)) {
    const [width, height] = size(s);
    cases.push({ name: `photo-window-${look}-${k}-${s}`, query: { ui: "ambient", placement: "near", music: "paused", theme: THEMES[k], look, lang: "pl", ambientC: "home", tap: '[data-widget="photo"]', expect: ".amb dialog[open] img" }, width, height });
  }
  for (const [view, theme, dims, photoShadow, options] of [
    ["photos", "light", "1100x720", "subtle", {ui:"dashboard", page:"photos"}],
    ["phone", "dark", "390x844", "off", {ui:"dashboard", page:"photos"}],
    ["ambient", "dark", "1100x720", "subtle", {screen:"photos"}],
    ["mixed", "light", "1100x720", "subtle", {screen:"photos", photoScene:"day-night"}],
    ["inverse", "dark", "1100x720", "off", {screen:"photos", photoScene:"night-day"}],
    ["bright", "dark", "1100x720", "standard", {screen:"photos", photoScene:"day-day"}],
    ["night", "light", "1100x720", "subtle", {screen:"photos", photoScene:"night-night"}],
    ["interleaved", "light", "820x1180", "standard", {ambientC:"break"}],
    ["overview", "dark", "1100x720", "off", {ambientC:"home"}],
  ]) {
    const [width,height] = size(dims);
    cases.push({name:"photo-caption-"+view, width, height,
      query:{ui:"ambient", placement:"far", music:"paused", theme, photoShadow, ...options}});
  }
  for (const theme of ["dark", "light"]) {
    cases.push({name:`ambient-compact-air-${theme}`, width:1100, height:720,
      query:{ui:"ambient", screen:"air", placement:"far", music:"paused", airrooms:4, aircheck:"ambient", theme}});
    for (const screen of ["climate", "overview"]) {
      const query = {ui:"ambient", placement:"far", music:"paused", lang:"pl", theme,
        rooms:10, longRooms:1, cond:"partlycloudy", co2:1,
        ...(screen === "climate" ? {screen} : {ambientC:"home"})};
      cases.push({name:`ambient-compact-${screen}-${theme}`, query, width:1100, height:720});
      if (screen === "climate") cases.push({name:`ambient-compact-climate-wide-${theme}`,
        query:{...query,longRooms:3}, width:1280, height:720});
    }
  }
  for (const [scene,theme,s,expect] of [
    ["home","dark","1100x600",".amb-shortcuts button + button"],
    ["home","light","1100x720",".amb-shortcuts button + button"],
    ["break","light","820x1180",".aph[data-local-photo] .pf-fg"],
    ["plants","dark","1100x720",".asp-grid"],
    ["plants","light","1100x600",".asp-grid"],
    ["empty","dark","820x1180",".amb-base"],
  ]) {
    const [width,height] = size(s);
    const query = {ambientC:scene,ui:"ambient",placement:scene==="home" && theme==="light" ? "near" : "far",theme,music:"paused",expect};
    if (scene === "plants" && height === 600) query.lang = "pl";
    cases.push({name:`ambient-c-${scene}-${theme}-${s}`,query,width,height});
  }
  for (const [kind, extra] of Object.entries(AMBIENT)) {
    for (const [mode, theme] of Object.entries(THEMES)) {
      for (const s of SIZES) {
        const [width, height] = size(s);
        const query = { ui: "ambient", placement: extra.placement, theme, ...(extra.nosensor ? { nosensor: "1" } : {}) };
        cases.push({ name: `ambient-${kind}-${mode}-${s}`, query, width, height });
      }
    }
  }
  // A wall tablet's WebView is shorter than the screen (the Companion app's bars) and a real
  // condition longer than the fixture's "Fog": across the room nothing may be cut off.
  for (const [mode, theme] of Object.entries(THEMES)) {
    for (const s of SHORT_SIZES) {
      const [width, height] = size(s);
      cases.push({ name: `ambient-short-${mode}-${s}`, query: { ui: "ambient", placement: "far", theme, music: "paused", cond: "partlycloudy", co2: "1", aircheck: "overview" }, width, height });
    }
  }
  for (const s of HEADER_SIZES) {
    const [width, height] = size(s);
    // The default Ambient fixture has a music takeover and no CO₂ in the selected room.
    for (const placement of ["near", "far"]) {
      for (const [mode, theme] of Object.entries(THEMES)) {
        const query = { ui: "ambient", placement, theme, music: "paused", co2: "1", aircheck: "overview" };
        cases.push({ name: `air-overview-${placement}-${mode}-${s}`, query, width, height });
      }
    }
    for (const screen of HEADER_SCREENS) {
      const query = { ui: "ambient", placement: "far", theme: "dark", attn: "2",
        ...(screen === "music" ? {} : { music: "paused" }), ...(screen === "overview" || screen === "music" ? {} : { screen }) };
      if (screen === "air") query.aircheck = "ambient";
      cases.push({ name: `header-ambient-${screen}-${s}`, query, width, height });
    }
    for (const page of HEADER_PAGES) {
      const query = { ui: "dashboard", page, placement: "near", theme: "dark", attn: "2" };
      if (page === "air") query.aircheck = "dashboard";
      if (page === "home") Object.assign(query, { co2: "1", aircheck: "overview" });
      cases.push({ name: `header-dash-${page}-${s}`, query, width, height });
    }
  }
  // Ambient's pause: the bare icon while the screens turn, filled with its word after a tap, on a plain screen and on the photo.
  for (const [screen, width, height, theme] of [["climate", 1280, 800, "dark"], ["photos", 1280, 800, "dark"], ["climate", 820, 1180, "light"], ["climate", 1180, 820, "light"], ["photos", 390, 844, "dark"]])
    for (const on of [false, true]) cases.push({ name: `ambient-pause-${screen}-${width}-${on ? "on" : "off"}`, query: { ui: "ambient", placement: "far", theme, rotation: "overview,climate,photos", up: screen === "photos" ? "2" : "1", lang: "pl", music: "paused", rotate: "1", ...(width > 560 ? { attn: "2" } : {}),
      ...(on ? { tap: "[data-rotation-pause]" } : {}), expect: `[data-rotation-pause=${on ? "on" : "''"}]` }, width, height });
  // The overview's own parts (SPEC-111 amendment 2): the music beside the event, alone in its row, and with little else.
  for (const [name, width, height, placement, extra] of [["far", 1280, 800, "far", {}], ["far", 800, 1280, "far", {}], ["near", 1180, 820, "near", {}], ["empty", 1100, 720, "far", { nosensor: "1" }],
    ["alone", 1280, 800, "far", { ovhidden: "calendar" }], ["few", 1280, 800, "far", { ovhidden: "climate,air,calendar" }], ["only", 1280, 800, "far", { ovhidden: "photos,climate,weather,air,calendar" }]])
    cases.push({ name: `ambient-overview-music-${name}-${width}`, query: { ui: "ambient", placement, theme: "dark", lang: "pl", musicmode: "rotation", ...extra, expect: "[data-widget=playing]:not([hidden])" }, width, height });
  for (const [width, height] of [[1280, 800], [500, 860]])
    cases.push({ name: `settings-overview-${width}`, query: { ui: "dashboard", page: "settings", placement: "near", theme: "dark", lang: "pl", co2: "1", ovhidden: "calendar", show: "[data-part=music]", expect: "[data-part=music][aria-pressed=true],[data-part=calendar][aria-pressed=false]" }, width, height });
  cases.push({ name: "settings-overview-missing", query: { ui: "dashboard", page: "settings", placement: "hand", theme: "dark", lang: "pl", show: "[data-part=music]", ovhidden: "climate",
    expect: "[data-part=air]:disabled,[data-part=weather]:disabled,[data-part-hint]" }, width: 1280, height: 800 });
  cases.push({ name: "ambient-overview-noweather-1180", query: { ui: "ambient", placement: "near", theme: "dark", lang: "pl", music: "paused", ovhidden: "weather" }, width: 1180, height: 820 });
  // The notice centre (SPEC-078) on the wall tablet's WebView and in portrait: open over the
  // Dashboard in hub mode (three active notices from three components, one with a long title, one
  // stale; one quiet; one hidden), in Polish too, and in legacy mode (the attention items); a line
  // right after a tap on Later; the weather notice tapped (the `warnings` sheet); the header's pill
  // with one and with several notices, the bell with only a hidden one, and Ambient with several.
  const dash = { ui: "dashboard", page: "home", placement: "near" };
  const hub = (variant) => ({ notices: "hub", hub: variant });
  // The centre's five notices are taller than the wall tablet's WebView: its card shows the scroll
  // cue (.card.more) there, and none in portrait, where it fits.
  const CUE = ".sheet.on .card.more";
  // The wind notice's line names its reason (`because`, translated by the hub's strings) in its meta.
  const PARTS = '[data-part=active],[data-part=quiet],[data-part=hidden],.wl .stale,.wl[data-key="weather.wind"] .tm .rs';
  for (const s of CENTRE_SIZES) {
    const [width, height] = size(s);
    const cue = height < 1000 ? { expect: `${PARTS},${CUE}` } : { expect: PARTS, absent: CUE };
    const centre = { sheet: "attn", ...cue };
    for (const [mode, theme] of Object.entries(THEMES)) {
      cases.push({ name: `centre-hub-${mode}-${s}`, query: { ...dash, theme, ...hub("centre"), ...centre }, width, height });
      cases.push({ name: `centre-legacy-${mode}-${s}`, query: { ...dash, theme, attn: "centre", sheet: "attn", expect: ".sheet.on .wl", absent: `[data-respond],[data-part],${CUE}` }, width, height });
    }
    cases.push({ name: `centre-hub-pl-night-${s}`, query: { ...dash, theme: "dark", lang: "pl", ...hub("centre"), ...centre }, width, height });
    cases.push({ name: `centre-hub-pressed-${s}`, query: { ...dash, theme: "dark", ...hub("centre"), sheet: "attn",
      tap: '.wl[data-key^="climate-air"] [data-respond="snooze"]', expect: '.wl[data-key^="climate-air"] [data-respond="snooze"][disabled]' }, width, height });
    cases.push({ name: `warnings-sheet-hub-${s}`, query: { ...dash, theme: "dark", ...hub("centre"), sheet: "attn",
      tap: '.wl[data-key="weather.wind"] [data-open="warnings"]', expect: '.sheet.on .wl[data-kind="wind"] ~ .wl[data-kind="warning"] ~ .wl[data-kind="warning"]' }, width, height });
    cases.push({ name: `header-hub-one-${s}`, query: { ...dash, theme: "dark", ...hub("one"), expect: ".top .attn[data-routine][data-compact][aria-label] ~ [data-centre]" }, width, height });
    cases.push({ name: `header-hub-many-${s}`, query: { ...dash, theme: "dark", ...hub("centre"), expect: ".top .attn ~ [data-centre]" }, width, height });
    cases.push({ name: `header-hub-bell-${s}`, query: { ...dash, theme: "dark", ...hub("bell"), expect: ".top .bell", absent: ".top .attn" }, width, height });
    cases.push({ name: `ambient-hub-many-${s}`, query: { ui: "ambient", placement: "far", theme: "dark", music: "paused", ...hub("centre"), expect: ".top .attn", absent: ".top .bell" }, width, height });
  }
  // The classic Ramka's notice layers (SPEC-083) and every pair of layers that can meet.
  for (const state of CLASSIC_STATES) {
    for (const s of CLASSIC_SIZES) {
      const [width, height] = size(s);
      const query = { state, size: s, ...(NO_WEATHER_STATES.has(state) ? { notices_strings: NO_WEATHER } : {}) };
      cases.push({ name: `classic-${state}-${s}`, query, width, height, harness: CLASSIC_HARNESS });
    }
  }
  const zonePairs = [...ZONE_PAGES.flatMap((page) => ZONE_KINDS.map((kind) => [page, kind])), ...ZONE_EXTRA];
  for (const [page, kind] of zonePairs) {
    for (const s of CLASSIC_SIZES) {
      const [width, height] = size(s);
      cases.push({ name: `zone-${page}-${kind}-${s}`, query: { page, kind, size: s }, width, height, harness: ZONE_HARNESS });
    }
  }
  for (const page of ZONE_RESIZE_PAGES) {
    for (const [way, resize] of Object.entries(ZONE_RESIZES)) {
      const [[width, height]] = resize;
      cases.push({ name: `zone-resize-${page}-${way}`, query: { page, kind: "long" }, width, height, resize, harness: ZONE_HARNESS });
    }
  }
  for (const [mode, theme] of Object.entries(THEMES)) {
    for (const s of SIZES) {
      const [width, height] = size(s);
      cases.push({ name: `settings-${mode}-${s}`, query: { ui: "dashboard", page: "settings", placement: "near", theme }, width, height });
    }
  }
  // The Energy page and its Ambient screen with the component energy's cards (SPEC-100), in Polish
  // too: the picture and the details, on the tablets' sizes and a short WebView.
  // 500 px is the narrowest window headless Chrome lays out: a large phone.
  for (const s of ["500x860", "1100x600", ...SIZES]) {
    const [width, height] = size(s);
    const page = { ui: "dashboard", page: "energy", placement: "near", expect: "[data-card=glance]" };
    cases.push({ name: `energy-sun-day-${s}`, query: { ...page, theme: "light", energy: "sun" }, width, height });
    cases.push({ name: `energy-mix-night-${s}`, query: { ...page, theme: "dark", energy: "mix", lang: "pl" }, width, height });
    cases.push({ name: `energy-details-night-${s}`, query: { ...page, theme: "dark", energy: "mix", lang: "pl", page: "energy/day", expect: "[data-card=cost]" }, width, height });
    cases.push({ name: `energy-details-day-${s}`, query: { ...page, theme: "light", energy: "night", lang: "pl", page: "energy_details", details: "1", expect: "[data-card=cost]" }, width, height });
    for (const [e, k, theme] of [["night", "night", "dark"], ["sun", "day", "light"], ["battery", "night", "dark"]]) cases.push({ name: `energy-sources-${e}-${k}-${s}`, query: { ...page, theme, energy: e, lang: "pl", page: "energy/sources", expect: "energy-meters-card" }, width, height });
    for (const [scene, k, theme] of [["night", "night", "dark"], ["sun", "day", "light"], ["string", "day", "light"], ["battery", "night", "dark"], ["outage", "night", "dark"]]) cases.push({ name: `installation-${scene}-${k}-${s}`, query: { ...page, theme, energy: scene === "sun" ? "sun" : "night", installation: scene, page: "energy/installation", expect: "installation-diagram-card" }, width, height });
    // What the sun should give (SPEC-107): long summer days and short ones, in the longest names.
    cases.push({ name: `energy-forecast-day-${s}`, query: { ...page, theme: "light", energy: "sun", lang: "de", page: "energy/forecast", expect: "energy-forecast-card" }, width, height });
    cases.push({ name: `energy-forecast-night-${s}`, query: { ...page, theme: "dark", energy: "night", lang: "pl", page: "energy/forecast", expect: "energy-forecast-card" }, width, height });
    // Editorial's cards have no colour of their own: the bars must show all the same.
    for (const k of Object.keys(THEMES)) cases.push({ name: `energy-forecast-editorial-${k}-${s}`, query: { ...page, theme: THEMES[k], look: "editorial", energy: "sun", lang: "pl", page: "energy/forecast", expect: "energy-forecast-card" }, width, height });
    // Does the tariff pay (SPEC-116).
    cases.push({ name: `energy-tariff-day-${s}`, query: { ...page, theme: "light", energy: "sun", lang: "de", page: "energy/tariff", expect: "energy-tariff-card" }, width, height });
    cases.push({ name: `energy-tariff-night-${s}`, query: { ...page, theme: "dark", energy: "night", lang: "pl", page: "energy/tariff", expect: "energy-tariff-card" }, width, height });
    for (const [view, k, lang] of [["day", "night", "pl"], ["week", "day", "de"], ["year", "night", "de"]]) cases.push({ name: `energy-tariff-of-${view}-${k}-${s}`,
      query: { ...page, theme: THEMES[k], energy: "mix", lang, page: "energy/tariff", tariff: view, expect: "energy-tariff-card" }, width, height });
    // The devices that use the most (SPEC-104): each view, and the longest names in German.
    for (const [period, k, lang] of [["now", "night", "pl"], ["now", "day", "de"], ["today", "day", "pl"], ["week", "night", "de"], ["month", "day", "pl"]]) cases.push({ name: `energy-devices-${period}-${k}-${s}`,
      query: { ...page, theme: THEMES[k], energy: "mix", installation: "battery", lang, page: "energy/devices", devices: period, expect: "energy-devices-card" }, width, height });
    // Machines without a meter are named under the list (SPEC-112).
    for (const [period, k, lang] of [["now", "night", "pl"], ["today", "day", "de"]]) cases.push({ name: `energy-usage-${period}-${k}-${s}`,
      query: { ...page, theme: THEMES[k], energy: "mix", installation: "battery", lang, page: "energy/devices", devices: period, machines: "nodatamany", expect: "energy-devices-card" }, width, height });
    // A room folded by a tap (SPEC-117).
    cases.push({ name: `energy-rooms-folded-night-${s}`, query: { ...page, theme: "dark", energy: "mix", installation: "battery", lang: "pl", page: "energy/rooms", devices: "now", machines: "socketshome",
      fold: "room:kitchen", expect: "energy-devices-card" }, width, height });
    // The rooms of the same card, opened by their route (SPEC-117).
    for (const [period, k, lang] of [["now", "night", "pl"], ["now", "day", "de"], ["month", "day", "pl"]]) cases.push({ name: `energy-rooms-${period}-${k}-${s}`,
      query: { ...page, theme: THEMES[k], energy: "mix", installation: "battery", lang, page: "energy/rooms", devices: period, machines: "socketshome", expect: "energy-devices-card" }, width, height });
    // The same with what each costs (SPEC-115), in place of its part.
    for (const [period, k, lang] of [["now", "night", "pl"], ["now", "day", "de"], ["today", "night", "en"], ["month", "day", "pl"]]) cases.push({ name: `energy-paid-${period}-${k}-${s}`,
      query: { ...page, theme: THEMES[k], energy: "mix", installation: "battery", lang, page: "energy/rooms", devices: period, machines: "socketshome-paid", expect: "energy-devices-card" }, width, height });
    // And with how much of it came from the sun: bars in two colours, grey for the days before it was counted.
    for (const [view, period, k, lang] of [["rooms", "now", "night", "pl"], ["rooms", "today", "day", "de"], ["devices", "now", "day", "en"], ["devices", "month", "night", "pl"]]) cases.push({ name: `energy-sunny-${view}-${period}-${k}-${s}`,
      query: { ...page, theme: THEMES[k], energy: "mix", installation: "battery", lang, page: `energy/${view}`, devices: period, machines: "socketshome-sunny", expect: "energy-devices-card" }, width, height });
    cases.push({ name: `installation-open-night-${s}`, query: { ...page, theme: "dark", energy: "night", lang: "pl", installation: "battery", page: "energy/installation", expect: "installation-diagram-card", open: "workshop" }, width, height });
    cases.push({ name: `installation-legend-night-${s}`, query: { ...page, theme: "dark", energy: "night", lang: "pl", installation: "battery", page: "energy/installation", expect: "installation-diagram-card", open: "legend" }, width, height });
    if (width > 560) cases.push({ name: `energy-ambient-night-${s}`, query: { ui: "ambient", placement: "far", music: "paused", theme: "dark", energy: "mix", lang: "pl", screen: "energy", expect: "[data-go=energy]" }, width, height });
    if (s === "1100x600" || s === "500x860") cases.push({ name: `energy-many-day-${s}`, query: { ...page, theme: "light", energy: "many", lang: "pl" }, width, height });
    if (s === "1280x800") for (const e of ["sun", "battery", "night", "dear", "many"]) cases.push({ name: `energy-glow-${e}-${s}`, query: { ui: "ambient", placement: "far", music: "paused", theme: "dark", energy: e, lang: "pl", screen: "energy", expect: "[data-go=energy]" }, width, height });
  }
  // The page Weather (SPEC-106): the forecast with the switch to the maps, which are not opened here (they ask their services).
  for (const s of ["500x860", "1100x600", ...SIZES]) for (const [lang, theme] of [["pl", "dark"], ["de", "light"]]) {
    const [width, height] = size(s);
    cases.push({ name: `weather-page-${lang}-${s}`, query: { ui: "dashboard", placement: "near", theme, lang, energy: "mix", weather: "weather,radar,clouds", page: "weather", expect: ".wx-week" }, width, height });
    cases.push({ name: `weather-page-editorial-${lang}-${s}`, query: { ui: "dashboard", placement: "near", theme, look: "editorial", lang, energy: "mix", weather: "weather,radar,clouds", page: "weather", expect: ".wx-week" }, width, height });
  }
  // Its long names beside the pill and the bell, also with Home Assistant's own sidebar and on an upright tablet.
  for (const s of ["800x1280", "908x800", "1024x768", ...SIZES]) for (const lang of ["pl", "de"]) {
    const [width, height] = size(s);
    cases.push({ name: `weather-header-${lang}-${s}`, query: { ui: "dashboard", placement: "near", theme: "dark", lang, energy: "mix", weather: "weather,radar,clouds", page: "weather", notices: "hub", hub: "one", attn: 3, expect: ".wx-week" }, width, height });
  }
  // Beside Home Assistant's own sidebar the side column is narrow: every appliance stays in sight.
  // The figure beside a room's name on a phone, upright and on its side, and the rooms it leads to.
  for (const s of ["390x844", "844x390"]) {
    const [width, height] = size(s), q = { ui: "dashboard", placement: "near", energy: "mix", page: "appliances", expect: ".top .fig" };
    for (const [n, more] of [["long", { theme: "light", machines: "socketslong", lang: "pl" }], ["less", { theme: "dark", machines: "socketsless", lang: "de" }], ["home", { theme: "dark", machines: "socketshome", lang: "pl" }], ["room", { theme: "light", machines: "socketshome", lang: "pl", page: "appliances/kitchen" }]])
      cases.push({ name: `phone-draws-${n}-${s}`, query: { ...q, ...more }, width, height });
    for (const [n, more] of [["home", { theme: "dark", lang: "pl" }], ["room", { theme: "light", lang: "pl", page: "appliances/kitchen" }], ["less", { theme: "light", lang: "de", machines: "socketsless-paid" }], ["long", { theme: "dark", lang: "pl", machines: "socketslong-paid" }]])
      cases.push({ name: `phone-paid-${n}-${s}`, query: { ...q, machines: "socketshome-paid", ...more }, width, height });
    for (const period of ["now", "month"]) cases.push({ name: `phone-paid-rooms-${period}-${s}`, query: { ...q, theme: "dark", lang: "pl", machines: "socketshome-paid", page: "energy/rooms", devices: period, expect: "energy-devices-card" }, width, height });
    cases.push({ name: `phone-rooms-folded-${s}`, query: { ...q, theme: "dark", lang: "pl", machines: "socketshome", page: "energy/rooms", devices: "now",
      fold: "meter:", expect: "energy-devices-card" }, width, height });
    for (const period of ["now", "month"]) cases.push({ name: `phone-rooms-${period}-${s}`, query: { ...q, theme: "dark", lang: "pl", machines: "socketshome", page: "energy/rooms", devices: period, expect: "energy-devices-card" }, width, height });
  }
  cases.push({ name: "energy-now-narrow-pl-876x842", query: { ui: "dashboard", placement: "near", theme: "dark", lang: "pl", energy: "mix", page: "energy", notices: "hub", hub: "one", attn: 3 }, width: 876, height: 842 });
  // Whoever has scrolled down stays there while the readings change: each page that scrolls on a phone, upright and on its side
  // (Air fits 390 px whole, Appliances and the few devices whose use is known 780; Air scrolls where the browser's own bars take their part of the height).
  const scrolls = { "500x780": ["energy", "energy/sources", "energy/tariff", "energy/day", "settings"], "500x600": ["energy/devices"], "844x300": ["air"], "844x390": ["controls", "energy", "energy/sources", "energy/forecast", "energy/tariff", "energy/installation", "energy/devices", "energy/day", "settings"] };
  for (const [s, pages] of Object.entries(scrolls)) for (const p of pages) {
    const [width, height] = size(s);
    cases.push({ name: `scroll-${p.replace("/", "-")}-${s}`, query: { ui: "dashboard", placement: "near", theme: "dark", lang: "pl", energy: "mix", installation: "battery", weather: "weather,radar,clouds", machines: "home", page: p, keep: "1" }, width, height });
  }
  // Eight views beside the title, the pill and the bell: also beside Home Assistant's own sidebar and on an upright tablet.
  for (const s of ["800x1280", "908x800", "1024x768", ...SIZES]) for (const lang of ["pl", "de"]) {
    const [width, height] = size(s);
    cases.push({ name: `energy-header-many-${lang}-${s}`, query: { ui: "dashboard", placement: "near", theme: "dark", energy: "mix", installation: "battery", lang, page: "energy/devices", devices: "now", notices: "hub", hub: "one", attn: 3, expect: ".top .seg[data-many]" }, width, height });
  }
  // The Appliances page (SPEC-101): two, three and one machine, an open door, long German names, many spaces.
  for (const s of ["500x860", "1100x600", ...SIZES]) {
    const [width, height] = size(s);
    const page = { ui: "dashboard", page: "appliances", placement: "near", lang: "pl", expect: "[data-machine]" };
    cases.push({ name: `appliances-pair-night-${s}`, query: { ...page, theme: "dark", machines: "pair", page: "appliances/bathroom" }, width, height });
    cases.push({ name: `appliances-three-day-${s}`, query: { ...page, theme: "light", machines: "three" }, width, height });
    cases.push({ name: `appliances-open-day-${s}`, query: { ...page, theme: "light", machines: "open", page: "appliances/bathroom" }, width, height });
    cases.push({ name: `appliances-one-night-${s}`, query: { ...page, theme: "dark", machines: "kitchen" }, width, height });
    // A speaker: alone, with a long title in its pause, silent, and beside a machine.
    for (const [e, theme] of [["speaker", "dark"], ["speakerlong", "light"], ["speakerquiet", "dark"], ["living", "dark"]]) cases.push({ name: `appliances-${e}-${s}`, query: { ...page, theme, machines: e }, width, height });
    // The whole home, what works in large tiles and the rest a list, up to fourteen devices; with doors that stand open; and a room of it under the row of rooms.
    const bar = ".apr [data-view=whole-home]";
    for (const [mode, theme] of Object.entries(THEMES)) {
      for (const e of ["home", "homeopen", "homebig", "homefull"]) cases.push({ name: `appliances-${e}-${mode}-${s}`, query: { ...page, theme, machines: e, ...(width > 560 && { notices: "hub", hub: "one" }), expect: `.aph .ast,${bar}[aria-pressed=true]` }, width, height });
      for (const e of ["home", "homeopen"]) cases.push({ name: `appliances-${e}room-${mode}-${s}`, query: { ...page, theme, machines: e, page: "appliances/bathroom", expect: `${bar}[aria-pressed=false],.apr [data-view=bathroom][aria-pressed=true]` }, width, height });
    }
    // The last 24 hours behind the words of a large tile: one at work, and a home at rest (on a phone that is a list).
    for (const [mode, theme] of Object.entries(THEMES)) for (const e of width > 560 ? ["dayhome", "dayrest"] : ["dayhome"]) cases.push({ name: `appliances-${e}-${mode}-${s}`, query: { ...page, theme, machines: e, expect: ".ast .day:not([hidden])" }, width, height });
    // A washer with a meter beside a dryer without one: power for the one, the course of its program for the other.
    // What a device and a room draw (SPEC-117): a kitchen with a sum, one that misses a meter, a room without one, the whole home, a long name.
    const drawn = { ...page, energy: "mix", machines: "sockets", expect: ".top .fig" };
    cases.push({ name: `appliances-draws-night-${s}`, query: { ...drawn, theme: "dark" }, width, height }, { name: `appliances-draws-day-${s}`, query: { ...drawn, theme: "light", lang: "de" }, width, height },
      { name: `appliances-draws-less-night-${s}`, query: { ...drawn, theme: "dark", machines: "socketsless" }, width, height }, { name: `appliances-draws-long-day-${s}`, query: { ...drawn, theme: "light", machines: "socketslong" }, width, height },
      { name: `appliances-draws-home-night-${s}`, query: { ...drawn, theme: "dark", machines: "socketshome" }, width, height }, { name: `appliances-draws-room-day-${s}`, query: { ...drawn, theme: "light", machines: "socketshome", page: "appliances/kitchen" }, width, height },
      { name: `appliances-draws-none-night-${s}`, query: { ...drawn, theme: "dark", machines: "socketshome", page: "appliances/bathroom", expect: ".top .fig" }, width, height });
    // The same where what it costs stands below it (SPEC-115), up to a full room of tiles.
    for (const [n, theme, lang, more] of [["one", "dark", "pl", { machines: "kitchen-paid" }], ["home", "dark", "pl", { machines: "socketshome-paid" }], ["room", "light", "de", { machines: "socketshome-paid", page: "appliances/kitchen" }], ["pair", "light", "pl", { machines: "room-3-3-watts-paid" }],
      ["tiles", "dark", "pl", { machines: "room-6-5-watts-paid" }], ["full", "light", "de", { machines: "room-14-14-watts-paid" }]]) cases.push({ name: `appliances-paid-${n}-${s}`, query: { ...page, theme, lang, energy: "mix", ...more }, width, height });
    // And with the sign of the sun beside the cost.
    for (const [n, theme, lang, more] of [["one", "light", "en", { machines: "kitchen-sunny" }], ["home", "dark", "pl", { machines: "socketshome-sunny" }], ["room", "light", "de", { machines: "socketshome-sunny", page: "appliances/kitchen" }], ["pair", "dark", "de", { machines: "room-3-3-watts-sunny" }],
      ["tiles", "light", "pl", { machines: "room-6-5-watts-sunny" }], ["full", "dark", "de", { machines: "room-14-14-watts-sunny" }]]) cases.push({ name: `appliances-sunny-${n}-${s}`, query: { ...page, theme, lang, energy: "mix", ...more }, width, height });
    cases.push({ name: `appliances-metered-night-${s}`, query: { ...page, theme: "dark", machines: "smart-running" }, width, height });
    // Switched on, off, and on by a plug, whose power and voltage stand beside the state.
    for (const theme of ["night", "day"]) cases.push({ name: `appliances-power-${theme}-${s}`, query: { ...page, theme: theme === "day" ? "light" : "dark", machines: "power" }, width, height });
    cases.push({ name: `appliances-lost3-day-${s}`, query: { ...page, theme: "light", machines: "lost3" }, width, height });
    cases.push({ name: `appliances-long-night-${s}`, query: { ...page, theme: "dark", machines: "long", lang: "de" }, width, height });
    cases.push({ name: `appliances-spaces-night-${s}`, query: { ...page, theme: "dark", machines: "spaces", details: "1" }, width, height });
    // A room of more than three devices stands like the whole home: what works in front, the rest a list with pictures, however many.
    const room = (name, query) => cases.push({ name: `appliances-room-${name}-${s}`, query: { ...page, theme: "dark", ...query }, width, height });
    // With meters: the light line on cards and on tiles, as the room for each shrinks.
    for (const n of ["3-3", "4-2", "6-5", "12-12", "14-14"]) room(`${n}-watts-night`, { machines: `room-${n}-watts` });
    room("4-1-night", { machines: "room-4-1", expect: ".aph .ast,.aph .asr", absent: ".apc" });
    room("6-3-day", { machines: "room-6-3", theme: "light" });
    room("6-3-de", { machines: "roomlong-6-3", lang: "de" });
    // From the list to a tile and back once every picture is in the cache.
    room("change-tiles-night", { machines: "room-6-1", then: "room-6-5", expect: ".aph .ast" });
    room("change-back-day", { machines: "room-6-1", then: "room-6-5,room-6-2", theme: "light", expect: ".aph .ast,.aph .asr" });
    room("6-5-night", { machines: "room-6-5", expect: ".aph .ast", absent: ".apc" });
    room("8-2-day", { machines: "room-8-2", theme: "light", expect: ".aph .asr" });
    room("9-0-night", { machines: "room-9-0", expect: width > 560 ? ".aph .ast" : ".aph .asr" });
    room("12-0-day", { machines: "room-12-0", theme: "light", expect: width > 560 ? ".aph .ast" : ".aph .asr" });
    // Long names and an end on the next day: no word may break or leave its tile.
    for (const n of ["6-5", "12-12", "13-12", "20-14"]) room(`${n}-late-de`, { machines: `roomlong-${n}-late`, lang: "de" });
    room("14-14-night", { machines: "room-14-14", expect: ".aph .ast" });
    room("14-14-open-day", { machines: "room-14-14-open", theme: "light", expect: ".aph .ast" });
    room("12-4-de", { machines: "roomlong-12-4", lang: "de" });
    room("16-5-night", { machines: "room-16-5", expect: ".aph .asr" });
    room("20-14-day", { machines: "room-20-14", theme: "light" });
    // A machine's sheet (widgets/appliance-sheet.js), opened by a tap on its card.
    const sheet = { ...page, tap: '.apc[data-machine="washer"]', expect: ".sheet.on .aps" };
    cases.push({ name: `appliances-sheet-ready-night-${s}`, query: { ...sheet, theme: "dark", machines: "smart-ready", expect: '.sheet.on [data-act="start"],[data-role="delay"]' }, width, height });
    cases.push({ name: `appliances-sheet-paused-day-${s}`, query: { ...sheet, theme: "light", machines: "smart-paused", lang: "de", expect: '.sheet.on [data-act="resume"],[data-act="stop"]' }, width, height });
    cases.push({ name: `appliances-sheet-remote-night-${s}`, query: { ...sheet, theme: "dark", machines: "smart-remote", lang: "de", absent: "[data-act]" }, width, height });
    cases.push({ name: `appliances-sheet-locked-night-${s}`, query: { ...sheet, theme: "dark", machines: "smart-ready", aplcontrol: "0", absent: ".aps button" }, width, height });
    if (s === "1280x800") {
      for (const e of ["delayed", "running", "error"]) cases.push({ name: `appliances-sheet-${e}-night-${s}`, query: { ...sheet, theme: "dark", machines: `smart-${e}` }, width, height });
      cases.push({ name: `appliances-sheet-plug-day-${s}`, query: { ...sheet, theme: "light", machines: "kitchen", tap: '.apc[data-machine="dishwasher"]', expect: ".sheet.on .dv", absent: ".aps" }, width, height });
    }
    // An air conditioner (SPEC-106): on, off and beside machines, and what its window offers.
    for (const [e, theme] of [["air", "dark"], ["airheat", "light"], ["airoff", "light"], ["airbeside", "dark"]]) cases.push({ name: `appliances-${e}-${s}`, query: { ...page, theme, machines: e }, width, height });
    const unit = { ...page, tap: '[data-machine="air_conditioner"]', energy: "mix" };
    cases.push({ name: `appliances-sheet-air-night-${s}`, query: { ...unit, theme: "dark", machines: "air", expect: '.sheet.on [data-act="off"],[data-step="1"],[data-role="fan"]' }, width, height });
    cases.push({ name: `appliances-sheet-airnew-day-${s}`, query: { ...unit, theme: "light", lang: "de", machines: "airnew", expect: '.sheet.on [data-role="mode"]', absent: "[data-act],[data-step]" }, width, height });
    cases.push({ name: `appliances-sheet-airlocked-night-${s}`, query: { ...unit, theme: "dark", machines: "air", aplcontrol: "0", expect: ".sheet.on .aps", absent: ".aps button" }, width, height });
    // One list of devices (SPEC-112): a cooker at work and done, a device nothing tells the work of, a kind without a picture.
    for (const [e, theme, lang] of [["cooker", "dark", "pl"], ["cooker", "light", "de"], ["cookerdone", "light", "en"], ["nodata", "dark", "pl"], ["nodata", "light", "de"], ["nodatamany", "dark", "pl"], ["strange", "light", "pl"]]) cases.push({ name: `appliances-${e}-${THEMES.day === theme ? "day" : "night"}-${s}`, query: { ...page, theme, lang, machines: e }, width, height });
    for (const [e, theme, lang] of [["oven", "dark", "pl"], ["hob", "dark", "pl"], ["kettle", "dark", "pl"], ["coffee", "dark", "pl"], ["coffee", "light", "de"], ["espresso", "dark", "pl"], ["espresso", "light", "de"], ["grinder", "dark", "pl"], ["grinder", "light", "de"], ["fridge", "dark", "pl"], ["cookall", "dark", "pl"], ["cookall", "light", "de"], ["cookrest", "light", "pl"], ["kitchenbusy", "dark", "pl"], ["kitchenbusy", "light", "de"], ["kitchennew", "dark", "pl"], ["kitchennew", "light", "de"]]) cases.push({ name: `appliances-${e}-${THEMES.day === theme ? "day" : "night"}-${s}`, query: { ...page, theme, lang, machines: e }, width, height });
    // Floor heating and hot water tank.
    for (const [e, theme, lang] of [["floor", "dark", "pl"], ["tank", "dark", "pl"], ["heats", "light", "de"], ["heatsrest", "dark", "pl"], ["bathroom", "dark", "pl"], ["bathroom", "light", "en"], ["printer", "dark", "pl"], ["printer", "light", "de"], ["printerpause", "light", "en"], ["printerhome", "dark", "pl"], ["battery", "dark", "pl"], ["batterygives", "light", "de"], ["batteryhome", "dark", "pl"]]) cases.push({ name: `appliances-${e}-${THEMES.day === theme ? "day" : "night"}-${s}`, query: { ...page, theme, lang, machines: e }, width, height });
    cases.push({ name: `appliances-sheet-nodata-night-${s}`, query: { ...page, theme: "dark", machines: "nodata", tap: '[data-machine="cooker"]', expect: ".sheet.on .dv-help:not([hidden])" }, width, height });
    // A 3D printer (SPEC-121): its window, its tab, and what the overview names.
    cases.push({ name: `appliances-sheet-printer-night-${s}`, query: { ...page, theme: "dark", lang: "pl", machines: "printer", tap: '[data-machine="printer"]', expect: '.sheet.on [data-act="pause"]' }, width, height });
    cases.push({ name: `appliances-sheet-printerpause-day-${s}`, query: { ...page, theme: "light", lang: "de", machines: "printerpause", tap: '[data-machine="printer"]', expect: '.sheet.on [data-act="stop"]' }, width, height });
    cases.push({ name: `appliances-sheet-print-night-${s}`, query: { ...page, theme: "dark", lang: "pl", machines: "printer", tap: '[data-machine="printer"]', tabs: "print", expect: ".sheet.on .dvp [data-history]" }, width, height });
    cases.push({ name: `appliances-attention-editorial-${s}`, query: { ui: "ambient", placement: s === "500x860" ? "near" : "far", music: "paused", theme: "dark", look: "editorial", lang: "pl", machines: "attention", expect: ".amb-shortcuts [data-appliance]" }, width, height });
    for (const [k, lang] of [["night", "pl"], ["day", "de"]]) cases.push({ name: `appliances-attention-${k}-${s}`, query: { ui: "ambient", placement: s === "500x860" ? "near" : "far", music: "paused", theme: THEMES[k], lang, machines: "attention", expect: '.amb-shortcuts [data-appliance="washer"],.amb-shortcuts [data-appliance="printer"],.amb-shortcuts [data-appliance="dishwasher"]' }, width, height });
    // A TV (SPEC-110): on, on without a source, off, out of reach and in a full room; and its window.
    for (const [e, theme, lang] of [["tv", "dark", "pl"], ["tvhome", "light", "de"], ["tvoff", "dark", "pl"], ["tvaway", "light", "en"], ["tvbeside", "dark", "pl"], ["tvbeside", "light", "de"], ["tvmany", "dark", "pl"]]) cases.push({ name: `appliances-${e}-${THEMES.day === theme ? "day" : "night"}-${s}`, query: { ...page, theme, lang, machines: e }, width, height });
    const telly = { ...page, tap: '[data-machine="tv"]', energy: "mix" };
    cases.push({ name: `appliances-sheet-tv-night-${s}`, query: { ...telly, theme: "dark", lang: "pl", machines: "tv", expect: '.sheet.on [data-act="off"],[data-do="up"],[data-role="source"]' }, width, height });
    cases.push({ name: `appliances-sheet-tvoff-day-${s}`, query: { ...telly, theme: "light", lang: "de", machines: "tvoff", expect: '.sheet.on [data-act="on"]', absent: "[data-do],[data-role]" }, width, height });
    cases.push({ name: `appliances-sheet-tvlocked-night-${s}`, query: { ...telly, theme: "dark", machines: "tv", aplcontrol: "0", expect: ".sheet.on .aps", absent: ".aps button" }, width, height });
    // A device's window with its tabs (widgets/device-sheet.js, SPEC-105): one height for all of them.
    const device = { ...page, machines: "device", energy: "mix" }, from = (id) => ({ tap: `.apc[data-machine="${id}"], .apt[data-machine="${id}"], [data-machine="${id}"]`, expect: ".sheet.on .dv" });
    for (const [n, k, q] of [["washer", "night", { ...from("washer"), tabs: "control" }], ["washer-energy", "day", { ...from("washer"), tabs: "energy" }], ["washer-measures", "night", { ...from("washer"), tabs: "measures" }],
      ["dishwasher", "night", { ...from("dishwasher"), tabs: "" }], ["dishwasher-de", "day", { ...from("dishwasher"), tabs: "", lang: "de" }], ["washer-de", "day", { ...from("washer"), tabs: "control", lang: "de" }],
      ["speaker", "day", { ...from("speaker"), tabs: "media" }], ["speaker-energy", "night", { ...from("speaker"), tabs: "energy" }],
      ["meter", "night", { page: "energy/devices", devices: "today", row: "0", tabs: "", expect: ".sheet.on .dv" }]])
      cases.push({ name: `device-${n}-${k}-${s}`, query: { ...device, ...q, theme: THEMES[k] }, width, height });
    // With what electricity costs (SPEC-115): the price now and where it comes from, and a cost under each kWh.
    for (const [k, lang] of [["night", "pl"], ["day", "de"]]) cases.push({ name: `device-paid-${k}-${s}`, query: { ...page, energy: "mix", machines: "socketshome-paid", page: "appliances/kitchen", ...from("dishwasher"), tabs: "", lang, theme: THEMES[k] }, width, height });
    // And with how much the sun gave, of the run and of each period.
    for (const [k, lang] of [["night", "pl"], ["day", "de"]]) cases.push({ name: `device-sunny-${k}-${s}`, query: { ...page, energy: "mix", machines: "socketshome-sunny", page: "appliances/kitchen", ...from("dishwasher"), tabs: "", lang, theme: THEMES[k] }, width, height });
    // Real touch: two quick ones must not hold the order of the room (pages/appliances-home.js, `held`).
    if (s === "1280x800") cases.push({ name: `appliances-room-touch-night-${s}`, query: { ...page, theme: "dark", machines: "room-6-1" }, width, height, resize: [[width, height], [width, height]],
      touch: { on: '[data-machine="washer"]', then: "room-6-5", expect: ".aph .ast", absent: ".apl" } });
    if (s === "1100x720") for (const e of ["elevens", "elevens3"]) cases.push({ name: `appliances-${e}-night-${s}`, query: { ...page, theme: "dark", machines: e }, width, height });
  }
  // Ambient's screens of SPEC-111: all rooms of the appliances and one of them, the wiring and the forecast; on a TV too.
  for (const s of ["1100x600", ...SIZES, "1920x1080", "800x1280"]) {
    const [width, height] = size(s);
    for (const [mode, theme] of Object.entries(THEMES)) {
      const amb = { ui: "ambient", placement: "far", music: "paused", lang: mode === "night" ? "pl" : "de", theme };
      for (const m of ["home", "homebig", "homefull"]) cases.push({ name: `ambient-rooms-${m}-${mode}-${s}`, query: { ...amb, machines: m, screen: "appliances", expect: "[data-go=appliances]" }, width, height });
      for (const m of ["dayhome", "dayrest"]) cases.push({ name: `ambient-rooms-${m}-${mode}-${s}`, query: { ...amb, machines: m, screen: "appliances", lang: "pl", expect: ".ast .day:not([hidden])" }, width, height });
      cases.push({ name: `ambient-wiring-${mode}-${s}`, query: { ...amb, energy: "mix", installation: "battery", screen: "energy_installation", expect: "[data-sub=installation] installation-diagram-card" }, width, height });
      cases.push({ name: `ambient-forecast-${mode}-${s}`, query: { ...amb, energy: "sun", screen: "energy_forecast", expect: "[data-sub=forecast] energy-forecast-card" }, width, height });
    }
  }
  // The appliances in Ambient: a space alone and side by side, as the takeover beside the music, across the room and near.
  for (const s of ["500x860", "1100x600", ...SIZES, "800x1280"]) {
    const [width, height] = size(s);
    const amb = { ui: "ambient", placement: "far", music: "paused", lang: "pl", theme: "dark", expect: "[data-go=appliances] .aap .aac" };
    const add = (name, query) => cases.push({ name: `appliances-ambient-${name}-${s}`, query: { ...amb, ...query }, width, height });
    add("done-night", { machines: "done", aplmode: "takeover" });
    add("pair-day", { machines: "pair", aplmode: "takeover", theme: "light" });
    add("near-night", { machines: "done", aplmode: "takeover", placement: "near" });
    add("kitchen-night", { machines: "kitchen", aplmode: "takeover" });
    add("cookall-night", { machines: "cookall", aplmode: "takeover" });
    add("three-night", { machines: "three", aplmode: "takeover" });
    add("lost3-day", { machines: "lost3", aplmode: "takeover", theme: "light" });
    add("one-of-two-night", { machines: "resting", aplmode: "takeover" });
    add("long-night", { machines: "long", aplmode: "takeover", lang: "de" });
    add("room-4-1-night", { machines: "room-4-1", aplmode: "takeover" });
    add("room-6-3-de", { machines: "roomlong-6-3", aplmode: "takeover", lang: "de", expect: ".aap[data-long] .aac" });
    add("room-change-night", { machines: "room-6-1", then: "room-6-5,room-6-1,room-6-4", aplmode: "takeover", expect: ".aap .apt" });
    add("room-6-5-night", { machines: "room-6-5", aplmode: "takeover", expect: ".aap .apt" });
    add("room-8-3-day", { machines: "room-8-3", aplmode: "takeover", theme: "light", expect: ".aap .aaq:not([hidden])" });
    add("room-9-0-night", { machines: "room-9-0", screen: "appliances", expect: ".aap .apt[data-form]" });
    for (const n of ["6-5", "12-12", "13-12", "20-14"]) add(`room-${n}-late-de`, { machines: `roomlong-${n}-late`, aplmode: "takeover", lang: "de", expect: ".aap .apt" });
    add("room-14-14-day", { machines: "room-14-14", aplmode: "takeover", theme: "light", expect: ".aap .apt[data-form]" });
    add("room-12-4-de", { machines: "roomlong-12-4", aplmode: "takeover", lang: "de", expect: ".aap .apt" });
    add("room-20-14-night", { machines: "room-20-14", aplmode: "takeover", expect: ".aap .apt" });
    add("power-night", { machines: "power", screen: "appliances" });
    add("rest-day", { machines: "rest", screen: "appliances", theme: "light", expect: "[data-go=appliances] .aph[data-far]" });
    if (s === "1280x800") {
      add("open-day", { machines: "open", aplmode: "takeover", theme: "light" });
      add("four-night", { machines: "four", aplmode: "takeover" });
      add("music-night", { machines: "pair", aplmode: "takeover", music: "", expect: ".amus" });
    }
  }
  // Settings with the longest labels (Polish) and with the system font, wider than Geist on Linux:
  // every button stays inside its card.
  for (const s of SIZES) {
    const [width, height] = size(s);
    cases.push({ name: `settings-pl-night-${s}`, query: { ui: "dashboard", page: "settings", placement: "near", theme: "dark", lang: "pl" }, width, height });
    cases.push({ name: `settings-system-day-${s}`, query: { ui: "dashboard", page: "settings", placement: "near", theme: "light", font: "system" }, width, height });
  }
  return cases;
}

export function parseArgs(argv) {
  const args = { out: null, only: [], chrome: null, jobs: null, verbose: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--out") args.out = value();
    else if (a === "--only") args.only.push(...value().split(",").filter(Boolean));
    else if (a === "--chrome") args.chrome = value();
    else if (a === "--verbose") args.verbose = true;
    else if (a === "--jobs") {
      args.jobs = Number(value());
      if (!Number.isInteger(args.jobs) || args.jobs < 1) throw new Error("--jobs needs a whole number from 1");
    }
    else throw new Error(`unknown argument ${a}`);
  }
  if (!args.out) throw new Error("--out <dir> is required");
  return args;
}

// The cases an --only list names; none given means all. An unknown name is an error.
export function selectCases(all, only) {
  if (!only.length) return all;
  const picked = new Set();
  for (const want of only) {
    const hit = all.filter((c) => c.name === want || c.name.startsWith(`${want}-`));
    if (!hit.length) throw new Error(`no case named ${want}`);
    hit.forEach((c) => picked.add(c));
  }
  return all.filter((c) => picked.has(c));
}

export const fileName = (c) => `${c.name}.png`;
export const caseUrl = (base, c) => `${base}${c.harness ?? HARNESS}?${new URLSearchParams(c.query)}`;

// The verdict the harness wrote into the title.
export function parseVerdict(title) {
  if (title === "OK") return { ok: true, message: "" };
  if (title.startsWith("ERR:")) return { ok: false, message: title.slice(4).trim() };
  return { ok: false, message: title ? `page never settled (title "${title}")` : "no title in the page" };
}

// The header's figures the harness wrote into a meta tag ({ui, title, clock, ...}), or null.
export function parseHeader(content) {
  try { return JSON.parse(content); } catch { return null; }
}

// Every screen of a mode at one size puts the title and the clock at the same distance from the
// edges: one line per figure that differs, naming each case's value. A screen without a title (the
// photo) has title null and is left out of the title's comparison.
export function headerMismatches(results) {
  const groups = new Map();
  for (const r of results) {
    if (!r.header) continue;
    const key = `${r.header.ui} ${r.size}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const out = [];
  for (const [key, rs] of groups) {
    for (const k of ["title", "clock"]) {
      const seen = rs.filter((r) => r.header[k] != null);
      const values = seen.map((r) => r.header[k]);
      if (values.length && Math.max(...values) - Math.min(...values) > 1) out.push(`${key} ${k}: ${seen.map((r) => `${r.name} ${r.header[k]}`).join(", ")}`);
    }
  }
  return out;
}

export function findChrome(env = process.env, exists = fs.existsSync, platform = process.platform) {
  if (env.CHROME_BIN) return env.CHROME_BIN;
  if (platform === "darwin") {
    const mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    if (exists(mac)) return mac;
  }
  for (const dir of (env.PATH ?? "").split(path.delimiter)) {
    for (const name of ["google-chrome", "chromium", "chromium-browser"]) {
      if (dir && exists(path.join(dir, name))) return path.join(dir, name);
    }
  }
  return null;
}

const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css",
  ".jpg": "image/jpeg", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

// Home Assistant's /local/domosenso/notices/<lang>.json (the notices strings the card loads in hub
// mode, SPEC-078) is answered with the catalog's fixture of that language; a language without one is
// not found, as a home without the file.
const NOTICES_STRINGS = /^\/local\/domosenso\/notices\/([a-z]{2})\.json$/;
const NOTICES_FIXTURE = (lang) => `/components/ramka/cards/ng/testing/fixture-notices.${lang}.json`;

// The files a page of this check may read. tools/ci_scope.py reads this line: a change to none of them (nor to
// the check itself) cannot change its result. A page that asks for another file fails the run.
export const SERVED = /^(components\/[\w-]+\/(cards|translations|themes)\/|examples\/demo-home\/|branding\/assets\/)/;

// A static server rooted at the repository (the harness reaches ../../../../examples/...).
export function serve(root = ROOT) {
  const refused = new Set();
  const server = http.createServer((req, res) => {
    const asked = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (asked === "/local/ambient-c/index.json") {
      const photos = Array.from({length:5},(_,i)=>({folder:"Sea", event:"Summer by the sea", path:i+".jpg",
        camera:"Demo Camera", lens:"Wide angle zoom 16–35 mm", focal:"28 mm", aperture:"f/5.6", exposure:"1/250 s", iso:"ISO 200"}));
      res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({photos}));
      return;
    }
    if (/^\/local\/ambient-c\/[0-4]\.jpg$/.test(asked)) {
      res.writeHead(200,{"content-type":"image/jpeg"});
      fs.createReadStream(path.join(root,"examples/demo-home/media/ambient-sea.jpg")).pipe(res);
      return;
    }
    const strings = NOTICES_STRINGS.exec(asked);
    const file = path.join(root, path.normalize(strings ? NOTICES_FIXTURE(strings[1]) : asked));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end("not found"); return; }
    const name = path.relative(root, file);
    if (!SERVED.test(name)) { refused.add(name); res.writeHead(403).end("not among SERVED"); return; }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, refused, base: `http://127.0.0.1:${server.address().port}` })));
}

// One Chrome per job stays alive for all its cases, driven over the DevTools protocol. Starting Chrome twice
// per case took five times the processor time of the pages themselves. Each case has a browser context of its
// own (no storage left from the case before) and the size it names. Virtual time runs the page's waits at once:
// 6 s of them, as long as no request is open.
//
// Every command has a timeout (`stepMs`). A Chrome that exits, a socket that closes or a command that fails is
// an error of the session, never a verdict of the page: `one` throws, and the caller starts a new Chrome.
const VIRTUAL_MS = 6000;
// Without the feature Chrome on macOS runs from a copy of itself made at each start. Its library is now and then
// refused there, and "Google Chrome quit unexpectedly" appears on the screen of whoever works at the machine.
const FLAGS = ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
  "--disable-features=MacAppCodeSignClone", "--remote-debugging-port=0"];
export async function openBrowser(bin, { stepMs = 30000 } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ramka-ng-chrome-"));
  leftProfiles.add(profile);
  // A group of its own: one that hangs is ended with its helpers. An interrupt of this tool does not reach
  // that group: the exit handler ends it.
  const child = spawn(bin, [...FLAGS, `--user-data-dir=${profile}`, "about:blank"], { detached: true, stdio: ["ignore", "ignore", "pipe"] });
  guardChrome(child, true);
  const exited = new Promise((resolve) => { child.on("exit", resolve); child.on("error", resolve); });
  const waiting = new Map(), expired = new Map();
  let broken = null, ws = null, id = 0, onBroken;
  const failed = new Promise((_, reject) => { onBroken = reject; });
  failed.catch(() => {});
  const fail = (message) => {
    if (broken) return;
    broken = new Error(message);
    onBroken(broken);
    for (const { reject } of waiting.values()) reject(broken);
    waiting.clear();
  };
  child.on("error", (e) => fail(`chrome failed to start: ${e.message}`));
  child.on("exit", (code, signal) => fail(`chrome exited (${signal ?? code})`));
  const within = (promise, what) => withTimeout(Promise.race([promise, failed]), stepMs, what);
  const send = (method, params = {}, sessionId) => within(new Promise((resolve, reject) => {
    if (broken) { reject(broken); return; }
    waiting.set(++id, { resolve, reject, method });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  }), method);
  const close = async () => {
    fail("browser closed");
    if (ws) { ws.onclose = ws.onerror = ws.onmessage = null; try { ws.close(); } catch { /* closed */ } }
    endChrome(child, true);
    child.stderr?.destroy();
    await withTimeout(exited, 5000, "chrome exit").catch(() => {});
    await removeProfile(profile);
  };
  try {
    const url = await within(new Promise((resolve) => {
      let err = "";
      child.stderr.on("data", (d) => { if (ws) return; err += d; const m = /DevTools listening on (ws:\S+)/.exec(err); if (m) resolve(m[1]); });
    }), "no DevTools port:");
    ws = new WebSocket(url);
    ws.onclose = () => fail("DevTools socket closed");
    ws.onerror = () => fail("DevTools socket error");
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.method === "Emulation.virtualTimeBudgetExpired") expired.get(m.sessionId)?.();
      const w = m.id && waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      if (m.error) w.reject(new Error(`${w.method}: ${m.error.message ?? JSON.stringify(m.error)}`));
      else w.resolve(m.result ?? {});
    };
    await within(new Promise((resolve) => { ws.onopen = resolve; }), "DevTools socket");
  } catch (e) { await close(); throw e; }

  // One case: its screenshot is written, its title and header figures are answered.
  const one = async (url, { width, height }, shotPath) => {
    const { browserContextId } = await send("Target.createBrowserContext");
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId, width, height });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    try {
      const page = (method, params) => send(method, params, sessionId);
      await page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await page("Emulation.setVirtualTimePolicy", { policy: "pause" });
      const settled = new Promise((resolve) => { expired.set(sessionId, resolve); });
      const { errorText } = await page("Page.navigate", { url });
      if (errorText) throw new Error(`the page did not load: ${errorText}`);
      await page("Emulation.setVirtualTimePolicy", { policy: "pauseIfNetworkFetchesPending", budget: VIRTUAL_MS });
      await within(settled, "the page's virtual time");
      const { result, exceptionDetails } = await page("Runtime.evaluate", { returnByValue: true,
        expression: `({ title: document.title, header: document.querySelector('meta[name="ramka-header"]')?.content ?? null })` });
      if (exceptionDetails) throw new Error(`page threw: ${exceptionDetails.text}`);
      const { data } = await page("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(shotPath, Buffer.from(data, "base64"));
      return result.value;
    } finally {
      expired.delete(sessionId);
      if (!broken) await send("Target.disposeBrowserContext", { browserContextId });
    }
  };
  return { one, close, pid: child.pid, get broken() { return !!broken; } };
}

// A case that resizes the viewport (`resize: [[w, h], [w, h]]`) runs in a Chrome of its own. The page loads at the first size and settles; the viewport
// becomes the second size; after a second, the harness's own check (window.__check) runs again and the
// screenshot is taken at the second size. Real time, no virtual-time budget.
//
// Every step has a timeout (`stepMs`: the DevTools port, the fetch of /json/new, the socket's opening,
// each command) and the case a deadline (`caseMs`). A socket that closes, a Chrome that exits or fails
// to start, and a command's error reply fail the case at once, with every command still waiting. The
// Chrome is killed when the case ends and, while one runs, when this process exits or is interrupted.
const CDP_PROFILE = "ramka-ng-cdp-";
const liveChromes = new Map();
function endChrome(child, group) {
  try { if (group && child.pid) process.kill(-child.pid, "SIGKILL"); else child.kill("SIGKILL"); } catch { /* gone */ }
}
// Profiles not yet removed; the exit handler removes what it still can.
const leftProfiles = new Set();

// Chrome's helper processes can still write into its profile after the main process has exited (seen on
// the Linux runner: ENOTEMPTY on rmdir). The removal retries, then warns and goes on: a temporary
// directory left behind never fails a case or the run.
export async function removeProfile(dir, { rm = fs.rmSync, attempts = 5, delayMs = 200, warn = (m) => console.warn(m) } = {}) {
  for (let i = 1; ; i++) {
    try {
      rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      leftProfiles.delete(dir);
      return true;
    } catch (e) {
      if (i >= attempts) {
        leftProfiles.add(dir);
        warn(`warn could not remove the temporary profile ${dir}: ${e?.code ?? e?.message ?? e}`);
        return false;
      }
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}
let exitHooks = false;
// group: the child leads a process group of its own.
function guardChrome(child, group = false) {
  liveChromes.set(child, group);
  child.on("exit", () => liveChromes.delete(child));
  if (exitHooks) return;
  exitHooks = true;
  const killAll = () => {
    for (const [c, group] of liveChromes) endChrome(c, group);
    for (const dir of leftProfiles) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* still in use */ } }
  };
  process.on("exit", killAll);
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) process.on(signal, () => { killAll(); process.exit(code); });
}

const withTimeout = (promise, ms, what) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms); })])
    .finally(() => clearTimeout(timer));
};

// touch: {on, then, expect, absent}: instead of a new size, two quick real touches on the first element matching `on`, the
// first cancelled by the browser, the second a short swipe that begins before the page has settled; then the machines
// change to the scene `then`, and the page must follow.
export async function resizedCase(bin, url, [first, second], shotPath, { stepMs = 15000, caseMs = 90000, touch = null } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), CDP_PROFILE));
  leftProfiles.add(profile);
  const child = spawn(bin, [...FLAGS, `--user-data-dir=${profile}`, "about:blank"]);
  guardChrome(child);
  const exited = new Promise((resolve) => { child.on("exit", resolve); child.on("error", resolve); });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // The first failure from outside the steps (Chrome gone, socket closed); every waiting step rejects.
  let broken = null, ws = null;
  const waiting = new Map();
  const listeners = new Set();
  const fail = (error) => {
    if (broken) return;
    broken = error;
    for (const { reject } of waiting.values()) reject(error);
    waiting.clear();
    for (const l of listeners) l(error);
  };
  const guarded = (promise) => new Promise((resolve, reject) => {
    if (broken) { reject(broken); return; }
    listeners.add(reject);
    promise.then(resolve, reject).finally(() => listeners.delete(reject));
  });
  child.on("error", (e) => fail(new Error(`chrome failed to start: ${e.message}`)));
  child.on("exit", (code, signal) => fail(new Error(`chrome exited (${signal ?? code})`)));
  const body = async () => {
    const port = await withTimeout(guarded(new Promise((resolve) => {
      let err = "";
      child.stderr.on("data", (d) => { err += d; const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(err); if (m) resolve(m[1]); });
    })), stepMs, "no DevTools port:");
    const res = await guarded(fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT", signal: AbortSignal.timeout(stepMs) }));
    const target = await withTimeout(guarded(res.json()), stepMs, "/json/new");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await withTimeout(guarded(new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error("DevTools socket failed to open"));
    })), stepMs, "DevTools socket");
    ws.onclose = () => fail(new Error("DevTools socket closed"));
    ws.onerror = () => fail(new Error("DevTools socket error"));
    let id = 0;
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      const w = m.id && waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      if (m.error) w.reject(new Error(`${w.method}: ${m.error.message ?? JSON.stringify(m.error)}`));
      else w.resolve(m.result ?? {});
    };
    const send = (method, params = {}) => withTimeout(new Promise((resolve, reject) => {
      if (broken) { reject(broken); return; }
      const n = ++id;
      waiting.set(n, { resolve, reject, method });
      ws.send(JSON.stringify({ id: n, method, params }));
    }), stepMs, method);
    const size = ([width, height]) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    const evaluate = async (expression) => {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`page threw: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
      return r.result?.value;
    };
    await size(first);
    if (touch) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Page.navigate", { url });
    let title = "loading";
    for (let i = 0; i < 100 && /^loading/.test(title ?? "loading"); i++) { await sleep(100); title = await evaluate("document.title"); }
    const before = title === "OK" ? [] : [String(title).replace(/^ERR: /, "")];
    if (touch) {
      const q = (s) => `document.querySelector("ramka-app").shadowRoot.querySelector(${JSON.stringify(s)})`;
      const [x, y] = JSON.parse(await evaluate(`(() => { const r = ${q(touch.on)}.getBoundingClientRect(); return JSON.stringify([r.left + r.width / 2, r.top + r.height / 2]); })()`));
      const finger = (type, dx = 0) => send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : [{ x: x + dx, y }] });
      await finger("touchStart"); await finger("touchCancel");
      await sleep(100);
      await finger("touchStart"); await finger("touchMove", 40); await finger("touchMove", 80); await finger("touchEnd");
      await sleep(600);
      await evaluate(`window.__then(${JSON.stringify(touch.then)}).then(() => true)`);
      await sleep(600);
      if (!await evaluate(`!!${q(touch.expect)} && !${q(touch.absent)}`)) before.push(`after two quick touches the machines keep their old places (no ${touch.expect}, or still ${touch.absent})`);
    }
    await size(second);
    await sleep(1000);
    const after = touch ? "[]" : await evaluate("JSON.stringify(window.__check ? window.__check() : ['no check'])");
    const shot = await send("Page.captureScreenshot", { format: "png" });
    if (shot.data) fs.writeFileSync(shotPath, Buffer.from(shot.data, "base64"));
    const problems = [...before.map((m) => `${first.join("x")}: ${m}`), ...JSON.parse(after ?? "[]").map((m) => `${second.join("x")}: ${m}`)];
    return { ok: problems.length === 0, message: problems.join(" | ") };
  };
  try {
    return await withTimeout(body(), caseMs, "case");
  } catch (e) {
    return { ok: false, message: String(e?.message ?? e) };
  } finally {
    fail(new Error("case over"));
    if (ws) { ws.onclose = ws.onerror = ws.onmessage = null; try { ws.close(); } catch { /* closed */ } }
    if (child.exitCode == null && child.signalCode == null) child.kill("SIGKILL");
    await withTimeout(exited, 5000, "chrome exit").catch(() => {});
    await removeProfile(profile);
  }
}

export async function run(args, { bin = args.chrome ?? findChrome(), start = openBrowser } = {}) {
  if (!bin) throw new Error("Chrome not found (set CHROME_BIN or --chrome)");
  const cases = selectCases(matrix(), args.only);
  const out = path.resolve(args.out);
  fs.mkdirSync(out, { recursive: true });
  const jobs = Math.min(cases.length, args.jobs ?? Math.max(1, Math.min(4, os.availableParallelism() - 1)));
  const { server, base, refused } = await serve();
  const failures = [];
  const headers = [];
  const browsers = new Set();
  let done = 0;
  try {
    const waiting = cases.values();
    const work = async () => {
      let browser = null;
      const open = async () => { browser = await start(bin); browsers.add(browser); };
      const drop = async () => { const b = browser; browser = null; if (b) { browsers.delete(b); await b.close(); } };
      for (const c of waiting) {
        const url = caseUrl(base, c), shot = path.join(out, fileName(c));
        let verdict;
        // A Chrome that does not start or that ends (seen once in 80 starts) is replaced and the case runs once
        // more. What the page itself says or does, a hang included, is never asked twice.
        if (c.resize) {      // A touch case has the same size twice.
          const once = () => resizedCase(bin, url, c.resize, shot, { touch: c.touch });
          verdict = await once();
          if (/^no DevTools port/.test(verdict.message)) verdict = await once();
        } else for (let attempt = 1; !verdict; attempt++) {
          try {
            if (!browser) await open();
            const { title, header } = await browser.one(url, c, shot);
            verdict = parseVerdict(title);
            if (c.name.startsWith("header-")) headers.push({ name: c.name, size: `${c.width}x${c.height}`, header: parseHeader(header) });
          } catch (e) {
            const ended = !browser || browser.broken;
            await drop();
            if (attempt > 1 || !ended) verdict = { ok: false, message: String(e?.message ?? e) };
            else console.log(`retry ${c.name}: ${e?.message ?? e}`);
          }
        }
        if (!verdict.ok) failures.push({ name: c.name, message: verdict.message });
        if (!verdict.ok || args.verbose) console.log(`${verdict.ok ? "ok  " : "FAIL"} ${c.name}${verdict.message ? `: ${verdict.message}` : ""}`);
        done += 1;
        if (done % 200 === 0) console.log(`${done} of ${cases.length} checked`);
      }
      await drop();
    };
    await Promise.all(Array.from({ length: jobs }, work));
    for (const name of refused) {
      failures.push({ name: "served", message: name });
      console.log(`FAIL served: ${name} is read by a page but missing from SERVED`);
    }
    const place = new Map(cases.map((c, i) => [c.name, i]));
    headers.sort((a, b) => place.get(a.name) - place.get(b.name));
    for (const m of headerMismatches(headers)) {
      failures.push({ name: "header-inset", message: m });
      console.log(`FAIL header-inset: ${m}`);
    }
  } finally {
    server.close();
    for (const b of browsers) await b.close();
  }
  return { cases, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = parseArgs(process.argv.slice(2));
    // A large part of the matrix waits until no other session of this machine runs a heavy check.
    if (selectCases(matrix(), args.only).length > 100 && !process.env.DOMOSENSO_QUEUE_HELD && !process.env.CI) {
      const child = spawn("python3", [path.join(ROOT, "tools/queue_run.py"), "--", process.execPath, ...process.argv.slice(1)],
        { stdio: "inherit", env: { ...process.env, DOMOSENSO_QUEUE_HELD: "" } });
      for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
      const code = await new Promise((resolve) => { child.on("exit", (c) => resolve(c ?? 1)); child.on("error", () => resolve(null)); });
      if (code != null) process.exit(code);
      console.error("queue: python3 not found, running without a turn");
    }
    const { failures, cases } = await run(args);
    console.log(failures.length ? `FAIL ${failures.length} of ${cases.length}` : `ok ${cases.length} screenshots`);
    process.exit(failures.length ? 1 : 0);
  } catch (e) {
    console.error(`FAIL ${e.message}`);
    process.exit(2);
  }
}
