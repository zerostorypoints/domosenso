#!/usr/bin/env node
// Ramka NG at true phone sizes (SPEC-108; the design system's "Phone sizes"). Chrome with device emulation over the
// DevTools protocol, one per job as only the tab in front is painted, as a plain --window-size never lays out below 500 px. The card stands in Home Assistant's own frame:
// its fixed top bar (56 px + the top safe area) and the view's safe-area padding.
//
//   node tools/ramka_ng_phone_check.mjs --out <dir> [--only <name prefix>,...] [--sizes 390x844,...] [--jobs <n>]
//   node tools/ramka_ng_phone_check.mjs --out <dir> --tablet [--repo <another checkout>]   shots alone, animations frozen
//   node tools/ramka_ng_phone_check.mjs --diff <dir before> <dir after>     the tablet before and after (a drum that turns differs in any two runs)
//
// The shell (header, menu, sheets) has to pass everywhere. What a page may still break stands in KNOWN and only shrinks.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { findChrome, removeProfile } from "./ramka_ng_browser_check.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HARNESS = "/components/ramka/cards/ng/testing/harness.html";

// [top, bottom, side] safe areas of a phone of that size, in its points.
export const PHONES = { "360x740": [24, 0, 0], "390x844": [47, 34, 0], "430x932": [59, 34, 0], "844x390": [0, 21, 47] };
export const TABLETS = ["1280x800", "1100x720", "820x1180"];
const EVERYWHERE = Object.keys(PHONES), UPRIGHT = ["390x844"], BOTH = ["390x844", "844x390"];
const DASH = { ui: "dashboard", placement: "near", theme: "dark", lang: "pl", energy: "mix", installation: "battery", weather: "weather,radar,clouds", machines: "home", music: "paused", notices: "hub", hub: "centre" };

export function cases() {
  const out = [];
  const add = (name, query, sizes) => { for (const size of sizes) out.push({ name: `${name}-${size}`, size, query: { ...DASH, ...query } }); };
  const wide = ["home", "climate", "energy", "status", "controls"];
  for (const p of ["home", "controls", "climate", "climate/week", "air", "weather", "energy", "energy/sources", "energy/forecast", "energy/tariff", "energy/installation",
    "energy/devices", "energy/day", "energy/week", "appliances", "appliances/bathroom", "music", "photos", "plants", "status", "calendar", "settings"]) {
    add(`page-${p.replace("/", "-")}`, { page: p }, wide.includes(p) ? EVERYWHERE : BOTH);
  }
  for (const p of ["energy", "weather", "settings"]) add(`de-${p}`, { page: p, lang: "de" }, ["360x740"]);
  add("page-appliances-many", { page: "appliances", machines: "room-12-4" }, UPRIGHT);
  add("shell-alert", { page: "energy", notices: "", hub: "", attn: "2", expect: ".attn" }, BOTH);
  add("shell-timer", { page: "energy", timer: "1", expect: "[data-timer-pill]" }, BOTH);
  add("shell-timer-alert-rooms", { page: "appliances", timer: "1", notices: "", hub: "", attn: "2", expect: "[data-timer-pill], .attn" }, BOTH);
  add("page-controls-plan", { page: "controls/plan", screen: "plan" }, BOTH);
  add("sheet-zoom", { page: "energy/installation", tap: "[data-zoom]", expect: "dialog.zoom[open] .zm-frame > *" }, BOTH);
  for (const c of out.slice(-2)) c.fingers = true;
  add("shell-calm", { page: "energy", hub: "bell" }, BOTH);
  add("shell-day", { page: "energy", theme: "light" }, UPRIGHT);
  add("sheet-more", { page: "home", sheet: "more" }, EVERYWHERE);
  add("sheet-notices", { page: "home", sheet: "attn" }, BOTH);
  add("sheet-warnings", { page: "home", sheet: "warnings" }, ["360x740", "844x390"]);
  add("page-appliances-tv", { page: "appliances", machines: "tvbeside" }, BOTH);
  add("sheet-tv", { page: "appliances", machines: "tv", tap: '[data-machine="tv"]', expect: '.sheet.on [data-role="source"]' }, BOTH);
  add("sheet-device", { page: "appliances", machines: "device", tap: '[data-machine="washer"]', tabs: "energy" }, UPRIGHT);
  // How much of the electricity came from the sun (SPEC-115): the list, the window and the page of the devices.
  for (const [n, q] of [["now", { page: "energy/rooms", devices: "now" }], ["month", { page: "energy/devices", devices: "month", lang: "de" }]]) add(`sunny-usage-${n}`, { ...q, machines: "socketshome-sunny" }, BOTH);
  // The tariff of a day and of a week (SPEC-116): their pictures are other ones than the month's.
  for (const view of ["day", "week"]) add(`tariff-${view}`, { page: "energy/tariff", tariff: view, lang: view === "week" ? "de" : "pl" }, BOTH);
  add("sunny-appliances", { page: "appliances/kitchen", machines: "socketshome-sunny" }, ["430x932"]);
  add("sheet-sunny", { page: "appliances/kitchen", machines: "socketshome-sunny", tap: '[data-machine="dishwasher"]', tabs: "", expect: ".sheet.on .dv" }, BOTH);
  return out;
}

export function tabletCases() {
  const out = [];
  const add = (name, query) => { for (const size of TABLETS) out.push({ name: `${name}-${size}`, size, query: { ...query, motion: "still" }, tablet: true }); };
  for (const p of ["home", "controls", "climate", "climate/week", "air", "weather", "energy", "energy/sources", "energy/forecast", "energy/tariff", "energy/installation",
    "energy/devices", "energy/week", "appliances", "appliances/bathroom", "music", "photos", "plants", "status", "calendar", "settings"]) add(`tablet-${p.replace("/", "-")}`, { ...DASH, page: p });
  for (const p of ["home", "energy"]) add(`tablet-far-${p}`, { ...DASH, page: p, placement: "far", theme: "light" });
  add("tablet-alert", { ...DASH, page: "energy", notices: "", hub: "", attn: "2" });
  add("tablet-calm", { ...DASH, page: "energy", hub: "bell" });
  for (const sheet of ["attn", "warnings"]) add(`tablet-sheet-${sheet}`, { ...DASH, page: "home", sheet });
  add("tablet-sheet-device", { ...DASH, page: "appliances", machines: "device", tap: '[data-machine="washer"]', tabs: "energy" });
  for (const s of ["", "climate", "air", "photos", "calendar", "plants", "energy", "appliances"]) add(`tablet-ambient-${s || "overview"}`, { ...DASH, ui: "ambient", placement: "far", ...(s && { screen: s }) });
  return out;
}

// What a page may still break, by rule. New work adds nothing here (the floor plan is another component's card, first opened by this check in 0.61.0).
export const KNOWN = {
  "page-controls-plan": ["cut", "small"],
  "page-energy-installation": ["small", "tiny"],
  "page-appliances": ["small"],
};
const pageOf = (name) => name.replace(/-\d+x\d+$/, "");

// Runs in the page. Rules of the shell are strings in `shell`; those of the page are lists in `page`, by rule.
/* node:coverage disable */
function measure([W, H, top, bottom]) {
  const px = (v) => Math.round(v), app = document.querySelector("ramka-app"), root = app.shadowRoot, shell = [], page = { cut: [], overlap: [], covered: [], small: [], tiny: [], sideways: [] };
  const all = [];
  const walk = (r) => { for (const el of r.querySelectorAll("*")) { if (["STYLE", "SCRIPT"].includes(el.localName.toUpperCase())) continue; all.push(el); if (el.shadowRoot) walk(el.shadowRoot); } };
  walk(root);
  const up = (el) => el.assignedSlot ?? el.parentElement ?? el.getRootNode().host ?? null;
  const within = (el, box) => { for (let e = el; e; e = up(e)) if (e === box) return true; return false; };
  const seen = (el) => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false;
    for (let e = el; e; e = up(e)) { const c = getComputedStyle(e); if (c.visibility === "hidden" || c.display === "none" || Number(c.opacity) < .05 || e.hasAttribute?.("inert")) return false; } return true; };
  const say = (el) => (el.getAttribute?.("aria-label") || el.textContent || el.localName).trim().replace(/\s+/g, " ").slice(0, 28);
  const sheet = root.querySelector(".sheet.on .card, dialog.zoom[open] .zm-bar"), side = root.querySelector(".side"), head = root.querySelector(".top"), body = root.querySelector(".page > .body"), stage = root.querySelector(".stage");
  const shown = all.filter((el) => (sheet ? within(el, sheet) : true) && seen(el));
  const inShell = (el) => within(el, side) || within(el, head) || (sheet && within(el, sheet.querySelector(".sh")));
  const put = (el, rule, text) => { if (inShell(el)) shell.push(`${rule}: ${text}`); else page[rule].push(text); };

  // What of a box is left after every clipping parent; a parent that scrolls ends the question on its axis.
  const left = (el, r) => { let { left: x0, right: x1, top: y0, bottom: y1 } = r, sx = false, sy = false;
    for (let e = el; e && e !== app; e = up(e)) { const c = getComputedStyle(e), b = e.getBoundingClientRect(); if (e.localName === "svg" && c.overflowX !== "visible") continue;
      if (/auto|scroll/.test(c.overflowX) && !e.hasAttribute("data-strip")) sx = true; if (/auto|scroll/.test(c.overflowY)) sy = true;
      if (!sx && c.overflowX !== "visible") { x0 = Math.max(x0, b.left); x1 = Math.min(x1, b.right); } if (!sy && c.overflowY !== "visible") { y0 = Math.max(y0, b.top); y1 = Math.min(y1, b.bottom); } }
    return { x0, x1, y0, y1, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0), sx, sy }; };

  const texts = [];
  for (const el of shown) for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) {
    const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect(); if (r.width < 1) continue;
    let size = parseFloat(getComputedStyle(el).fontSize); const m = el.ownerSVGElement && el.getScreenCTM?.(); if (m) size *= Math.hypot(m.a, m.b);
    texts.push({ el, r, size, t: n.textContent.trim().slice(0, 28), left: left(el, r) });
  }
  const letters = /[\p{L}\d]/u;
  for (const { el, r, size, t, left: l } of texts) {
    if (!letters.test(t)) continue;
    if (el.closest("[data-strip]")) continue;      // what the row keeps for later; its own rule is below
    // A name may end in "…" while half of it stays; anything else is whole.
    const ellipsis = (() => { for (let e = el; e && e !== app; e = up(e)) { if (getComputedStyle(e).textOverflow === "ellipsis") return true; if (getComputedStyle(e).display !== "inline") return false; } return false; })();
    const number = /^[-+−]?\d/.test(t);
    if (l.w < r.width - 2 && !(ellipsis && !number && l.w >= Math.min(r.width / 2, 60))) put(el, "cut", `"${t}" ${px(l.w)} of ${px(r.width)} px`);
    else if (l.h < r.height * .7) put(el, "cut", `"${t}" ${px(l.h)} of ${px(r.height)} px high`);
    if (size < (within(el, side) ? 11 : 12) - .05) put(el, "tiny", `"${t}" ${Math.round(size * 10) / 10} px`);
  }
  const whole = texts.filter((t) => t.left.w > 2 && t.left.h > 2 && letters.test(t.t));
  for (let i = 0; i < whole.length; i += 1) for (let j = i + 1; j < whole.length; j += 1) {
    const a = whole[i], b = whole[j]; if (inShell(a.el) !== inShell(b.el)) continue;      // what scrolls away under the menu
    if (a.el === b.el || within(a.el, b.el) || within(b.el, a.el)) continue;
    const x = Math.min(a.left.x1, b.left.x1) - Math.max(a.left.x0, b.left.x0), y = Math.min(a.left.y1, b.left.y1) - Math.max(a.left.y0, b.left.y0);
    if (x > 3 && y > Math.min(a.r.height, b.r.height) * .35) put(a.el, "overlap", `"${a.t}" and "${b.t}"`);
  }

  const controls = shown.filter((el) => el.matches("button,a[href],input,select,textarea,summary,[role=button],[role=tab],[role=switch],[role=slider]"));
  const deep = (x, y) => { let e = document.elementFromPoint(x, y); while (e?.shadowRoot) { const n = e.shadowRoot.elementFromPoint(x, y); if (!n || n === e) break; e = n; } return e; };
  const end = H - bottom, bar = side.getBoundingClientRect(), upright = root.querySelector(".stage").dataset.form === "phone" && bar.width > bar.height;
  for (const el of controls) {
    const r = el.getBoundingClientRect(), l = left(el, r), x = (l.x0 + l.x1) / 2, y = (l.y0 + l.y1) / 2;
    if (r.width < 43.5 || r.height < 43.5) put(el, "small", `${say(el)} ${px(r.width)}x${px(r.height)}`);
    if (l.w < 8) continue;
    // Only what stands on the first screen is asked for; the rest is under the fold.
    if (x < 1 || x > W - 1 || y < 56 + top || y > (sheet || !upright ? end : bar.top) - 1) continue;
    const got = deep(x, y); if (got && got !== el && !within(got, el) && !within(el, got)) put(el, "covered", `${say(el)} by ${say(got)}`);
  }

  // The shell's own.
  const doc = document.scrollingElement, high = H - 56 - top - bottom;
  if (stage.dataset.form !== "phone") shell.push("form: not a phone");
  if (doc.scrollHeight - doc.clientHeight > 1) shell.push(`frame: the page scrolls ${doc.scrollHeight - doc.clientHeight} px under Home Assistant's bar`);
  if (doc.scrollWidth > W + 1) shell.push(`frame: ${doc.scrollWidth - W} px wider than the screen`);
  if (!sheet) {
    const taken = Math.max(head.getBoundingClientRect().bottom, ...[...body.querySelectorAll(".apr")].map((e) => (head.querySelector(".seg") ? 0 : e.getBoundingClientRect().bottom))) - stage.getBoundingClientRect().top;
    if (taken > high * (W > H ? .27 : .2)) shell.push(`header: ${px(taken)} of ${px(high)} px`);
    const entries = [...side.querySelectorAll("button")];
    if (entries.length < 2) shell.push("menu: it is missing");
    for (const b of entries) { const r = b.getBoundingClientRect(); if (r.left < -1 || r.right > W + 1 || r.top < 0 || r.bottom > end + 1) shell.push(`menu: ${say(b)} is off the screen`); }
    if (root.querySelectorAll(".top :is(.bell[data-centre], .attn)").length > 1) shell.push("header: two bells");
  }
  for (const el of shown) { const c = getComputedStyle(el); if (/auto|scroll/.test(c.overflowX) && el.scrollWidth > el.clientWidth + 2 && !el.matches("[data-strip], [data-scrolls]")) put(el, "sideways", `${el.localName}.${String(el.className).split(" ")[0]} ${el.scrollWidth} in ${el.clientWidth}`); }
  // The chosen button of a row that scrolls is in sight.
  for (const el of shown.filter((e) => e.hasAttribute("data-strip"))) { const on = el.querySelector('[aria-pressed="true"]'); if (!on) continue; const r = on.getBoundingClientRect(), b = el.getBoundingClientRect(); if (r.left < b.left - 1 || r.right > b.right + 1) shell.push(`strip: "${say(on)}" is chosen and out of sight`); }
  // What the harness itself found: of the shell, or of the page.
  page.harness = [];
  if (document.title !== "OK") for (const m of document.title.replace(/^ERR: /, "").split(" | ")) (/^(clipped|overflows|off-centre|settings)/.test(m) ? page.harness : shell).push(m);      // an error in a script is never a page's known fault
  return { verdict: document.title, shell: [...new Set(shell)], page };
}
/* node:coverage enable */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function browser(bin) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ramka-ng-phone-"));
  const child = spawn(bin, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"]);
  const end = () => { try { child.kill("SIGKILL"); } catch { /* gone */ } };
  process.on("exit", end);
  const gone = new Promise((r) => { child.on("exit", r); });
  const port = await new Promise((ok, no) => {
    let err = "";
    const timer = setTimeout(() => no(new Error("no DevTools port")), 20000);
    child.stderr.on("data", (d) => { err += d; const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(err); if (m) { clearTimeout(timer); ok(m[1]); } });
    child.on("exit", () => no(new Error("chrome exited")));
    child.on("error", no);
  });
  return { port, async close() { end(); await gone; process.off("exit", end); await removeProfile(profile); } };
}

async function tab(port, work) {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map();
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("DevTools socket failed to open")); });
  let id = 0;
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((ok, no) => {
    const n = ++id, timer = setTimeout(() => no(new Error(`${method} timed out`)), 20000);
    waiting.set(n, (m) => { clearTimeout(timer); if (m.error) no(new Error(`${method}: ${m.error.message}`)); else ok(m.result); });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "the page threw");
    return r.result.value;
  };
  try { return await work({ send, evaluate }); } finally { ws.close(); await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {}); }
}

// Home Assistant's frame. The harness gives the card a height of its own; here the card's own rule has to do it.
const frame = ([top, bottom, side]) => `addEventListener("DOMContentLoaded", () => {
  for (const s of document.styleSheets) for (const r of s.cssRules) if (r.selectorText?.includes("ramka-app")) { r.style.removeProperty("width"); r.style.removeProperty("height"); r.style.removeProperty("--ramka-height"); }
  const s = document.createElement("style");
  s.textContent = ":root{--header-height:56px;--safe-area-inset-top:${top}px;--safe-area-inset-bottom:${bottom}px} html,body{height:auto!important;background:#111!important}"
    + "body{margin:0;padding:${56 + top}px ${side}px ${bottom}px!important;box-sizing:border-box;min-height:100vh}"
    + "#ha-bar{position:fixed;z-index:99;inset:0 0 auto;height:${56 + top}px;box-sizing:border-box;padding:${top}px 16px 0;background:#1c1c1c;color:#e1e1e1;font:20px/56px sans-serif}";
  document.head.append(s);
  const b = document.createElement("div"); b.id = "ha-bar"; b.textContent = "☰  Ramka"; document.body.prepend(b);
});`;
const FREEZE = `addEventListener("DOMContentLoaded", () => { const css = new CSSStyleSheet(); css.replaceSync("*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}");
  const own = Element.prototype.attachShadow; Element.prototype.attachShadow = function (o) { const r = own.call(this, o); r.adoptedStyleSheets = [...r.adoptedStyleSheets, css]; return r; }; document.adoptedStyleSheets = [css]; });`;

// Drawings that move by themselves stand at their first moment.
const STILL = `(async () => { const walk = (r) => { for (const e of r.querySelectorAll("*")) { if (e.localName === "svg") { e.pauseAnimations(); e.setCurrentTime(0); } if (e.shadowRoot) walk(e.shadowRoot); } }; walk(document);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return 1; })()`;

// The full screen under real fingers: an enlarged drawing follows one, and what a tap opens is in sight.
async function fingers(send, evaluate) {
  const bad = [], touch = (type, ...at) => send("Input.dispatchTouchEvent", { type, touchPoints: at.map(([x, y]) => ({ x, y })) });
  const ask = (f) => evaluate(`(() => { const root = document.querySelector("ramka-app").shadowRoot, view = root.querySelector(".zm-view"), frame = view.querySelector(".zm-frame"), card = frame.firstElementChild.shadowRoot; ${f} })()`);
  const box = "const r = frame.getBoundingClientRect(); return [r.x, r.y];";
  await ask('for (let i = 0; i < 2; i += 1) root.querySelector(".zoom [data-do=larger]").click();');
  const [w, h] = await ask("return [view.clientWidth, view.clientHeight];"), [x, y] = [w / 2, h * .4], was = await ask(box);
  await touch("touchStart", [x, y]);
  for (let i = 1; i <= 12; i += 1) await touch("touchMove", [x - 5 * i, y - 5 * i]);
  await touch("touchEnd");
  const is = await ask(box), by = [is[0] - was[0], is[1] - was[1]];
  if (by.some((n) => n > -45 || n < -65)) bad.push(`full screen: moved by ${by.map(Math.round)} under a finger that moved by -60,-60`);
  await sleep(400);
  const block = await ask('const v = view.getBoundingClientRect(); for (const g of card.querySelectorAll("[data-block]")) { const r = g.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; if (x > v.left + 20 && x < v.right - 20 && y > v.top + 20 && y < v.bottom - 20) return [x, y]; } return null;');
  if (!block) return [...bad, "full screen: no block in sight to tap"];
  await touch("touchStart", block); await touch("touchEnd"); await sleep(400);
  const seen = await ask('const p = card.querySelector(".panel"), r = p.getBoundingClientRect(), v = view.getBoundingClientRect(); return { open: !p.hidden, in: r.left >= v.left - 1 && r.right <= v.right + 1 && r.top >= v.top - 1 && r.bottom <= v.bottom + 1, off: view.scrollLeft + view.scrollTop };');
  if (!seen.open || !seen.in || seen.off) bad.push(`full screen: the detail of a tapped block is ${seen.open ? "not wholly in sight" : "not opened"} (scrolled ${seen.off})`);
  return bad;
}

async function one(port, base, c, out) {
  const [W, H] = c.size.split("x").map(Number), insets = PHONES[c.size] ?? [0, 0, 0];
  return tab(port, async ({ send, evaluate }) => {
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: c.tablet ? 1 : 2, mobile: !c.tablet });
    if (c.tablet) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    else await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: c.tablet ? FREEZE : frame(insets) });
    await send("Page.navigate", { url: `${base}${HARNESS}?${new URLSearchParams(c.query)}` });
    let title = "loading";
    for (let i = 0; i < 300 && /^(loading|)$/.test(title); i += 1) { await sleep(100); title = await evaluate("document.title").catch(() => "loading"); }
    // Charts draw again after a resize: two painted frames, then a rest.
    await evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))");
    await sleep(400);
    const found = c.tablet ? { verdict: title, shell: [], page: {} } : await evaluate(`(${measure})(${JSON.stringify([W, H, ...insets])})`);
    if (c.fingers) found.shell.push(...await fingers(send, evaluate));
    if (c.tablet) await evaluate(STILL);
    const shot = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(out, `${c.name}.png`), Buffer.from(shot.data, "base64"));
    return found;
  });
}

// The verdict of all cases: {lines, failed}. A page's rule in KNOWN is counted, not failed; one that no case breaks any more is named.
export function judge(results, { known = KNOWN, full = false } = {}) {
  const lines = [], failed = [], still = new Set();
  for (const r of results) {
    const page = pageOf(r.name), bad = r.failed ? [r.failed] : [...r.shell], open = [];
    // A case of the shell stands on a page that has a case of its own.
    for (const [rule, found] of Object.entries(page.startsWith("shell-") ? {} : r.page ?? {})) if (found.length) {
      if ((known[page] ?? []).includes(rule)) { still.add(`${page} ${rule}`); open.push(`${rule} ${found.length}`); } else bad.push(`${rule} ${found.length}: ${found.slice(0, 3).join("; ")}`);
    }
    if (bad.length) failed.push(r.name);
    lines.push(`${bad.length ? "FAIL" : "ok  "} ${r.name}${bad.length ? `: ${bad.join(" | ")}` : ""}${open.length ? ` (known: ${open.join(", ")})` : ""}`);
  }
  if (full) for (const [page, rules] of Object.entries(known)) for (const rule of rules) if (!still.has(`${page} ${rule}`)) lines.push(`note ${page}: nothing breaks "${rule}" any more, take it out of KNOWN`);
  return { lines, failed };
}

async function main(argv) {
  const arg = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
  if (argv.includes("--diff")) {
    const [a, b] = argv.slice(argv.indexOf("--diff") + 1), names = fs.readdirSync(a).filter((n) => /^tablet.*\.png$/.test(n)).sort();
    const other = names.filter((n) => !fs.existsSync(path.join(b, n)) || !fs.readFileSync(path.join(a, n)).equals(fs.readFileSync(path.join(b, n))));
    if (!names.length) { console.log("FAIL no shots to compare"); return 1; }
    for (const n of other) console.log(`differs ${n}`);
    console.log(other.length ? `FAIL ${other.length} of ${names.length} differ` : `ok ${names.length} equal`);
    return other.length ? 1 : 0;
  }
  const out = path.resolve(arg("out", "shots")), only = arg("only", "").split(",").filter(Boolean), sizes = arg("sizes", "").split(",").filter(Boolean), tablet = argv.includes("--tablet");
  const repo = path.resolve(arg("repo", ROOT)), bin = arg("chrome") ?? findChrome();
  if (!bin) throw new Error("Chrome not found (set CHROME_BIN or --chrome)");
  fs.mkdirSync(out, { recursive: true });
  const todo = (tablet ? tabletCases() : cases()).filter((c) => (!only.length || only.some((o) => c.name.startsWith(o))) && (!sizes.length || sizes.includes(c.size)));
  if (!todo.length) throw new Error("no such case");
  const { serve } = await import(pathToFileURL(path.join(repo, "tools/ramka_ng_browser_check.mjs")).href);
  const { server, base, refused = new Set() } = await serve(), results = new Map(), queue = todo.values();
  const chromes = await Promise.all(Array.from({ length: Math.min(Number(arg("jobs", 6)), todo.length) }, () => browser(bin)));
  try {
    await Promise.all(chromes.map(async (chrome) => {
      for (const c of queue) results.set(c.name, await one(chrome.port, base, c, out).catch(() => one(chrome.port, base, c, out)).then((r) => ({ name: c.name, tablet: c.tablet, ...r }), (e) => ({ name: c.name, failed: String(e.message).slice(0, 300) })));
    }));
  } finally { await Promise.all(chromes.map((c) => c.close())); server.close(); }
  const { lines, failed } = judge(todo.map((c) => results.get(c.name)), { full: !tablet && !only.length && !sizes.length });
  // tools/ci_scope.py trusts SERVED to name every file the result depends on.
  for (const f of refused) { lines.push(`FAIL ${f} is not among SERVED`); failed.push(f); }
  for (const l of lines) console.log(l);
  if (arg("json")) fs.writeFileSync(arg("json"), JSON.stringify(Object.fromEntries(results), null, 1));
  console.log(failed.length ? `FAIL ${failed.length} of ${todo.length}` : `ok ${todo.length} cases`);
  return failed.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => { console.error(`FAIL ${e.message}`); process.exit(2); });
}
