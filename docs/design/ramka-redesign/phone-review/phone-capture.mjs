#!/usr/bin/env node
// Evidence tool of the phone review beside it, not part of the test suite. It measures before the first
// painted frame, so the text sizes inside charts can be wrong (section 4 of README.md).
// Ramka NG at true phone sizes: Chrome with device emulation over the DevTools protocol (a plain
// --window-size never lays out below 500 px), inside Home Assistant's own frame: its fixed top bar
// (56 px + the top safe area), the view's padding (bar + safe areas) and --header-height: 56px, as
// hui-root of Home Assistant 2026.12.3 writes them. Screenshots and one JSON of measurements.
//   node docs/design/ramka-redesign/phone-review/phone-capture.mjs --repo . --out <dir> [--only <name prefix>,...] [--sizes 390x844,...] [--part i/n] [--jobs n]
import fs from "node:fs"; import path from "node:path"; import os from "node:os"; import http from "node:http";
import { spawn } from "node:child_process";
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const repo = path.resolve(arg("repo", ".")), out = path.resolve(arg("out", "shots")), jobs = Number(arg("jobs", 10));
fs.mkdirSync(out, { recursive: true });
// top / bottom / side safe areas in points of a phone of that size.
const PHONES = { "360x740": [24, 0, 0], "390x844": [47, 34, 0], "430x932": [59, 34, 0], "844x390": [0, 21, 47], "320x568": [20, 0, 0], "1280x800": [0, 0, 0] };
const D = { ui: "dashboard", placement: "near", theme: "dark", lang: "pl", energy: "mix", installation: "battery", weather: "weather,radar,clouds", machines: "home", music: "paused", notices: "hub", hub: "centre" };
const A = { ui: "ambient", placement: "far", theme: "dark", lang: "pl", energy: "mix", machines: "home", music: "paused" };
const C = {};
for (const p of ["home", "controls", "climate", "climate/week", "air", "weather", "energy", "energy/sources", "energy/forecast", "energy/installation", "energy/devices", "energy/day", "energy/week", "appliances", "appliances/bathroom", "music", "photos", "plants", "status", "calendar", "settings"]) C[`page-${p.replace("/", "-")}`] = { ...D, page: p };
C["page-home-far"] = { ...D, page: "home", placement: "far" };
C["page-energy-devices-now"] = { ...D, page: "energy/devices", devices: "now" };
C["page-energy-details"] = { ...D, page: "energy_details", details: "1" };
C["page-appliances-pair"] = { ...D, page: "appliances/bathroom", machines: "pair" };
C["page-appliances-power"] = { ...D, page: "appliances", machines: "power" };
C["page-appliances-many"] = { ...D, page: "appliances", machines: "room-12-4" };
C["page-music-playing"] = { ...D, page: "music", music: "" };
C["page-controls-legacy"] = { ...D, page: "controls", notices: "", hub: "", attn: "2" };
C["header-alert"] = { ...D, page: "energy", notices: "", hub: "", attn: "1" };
C["header-calm"] = { ...D, page: "energy", hub: "bell" };
C["sheet-notices"] = { ...D, page: "home", sheet: "attn" };
C["sheet-warnings"] = { ...D, page: "home", sheet: "warnings" };
C["sheet-device-control"] = { ...D, page: "appliances", machines: "device", tap: '[data-machine="washer"]', tabs: "control" };
C["sheet-device-energy"] = { ...D, page: "appliances", machines: "device", tap: '[data-machine="washer"]', tabs: "energy" };
C["sheet-device-air"] = { ...D, page: "appliances", machines: "air", tap: '[data-machine="air_conditioner"]' };
C["sheet-appliance-list"] = { ...D, page: "appliances", machines: "room-16-5", tap: ".apl [data-more]" };
C["sheet-installation-block"] = { ...D, page: "energy/installation", open: "workshop" };
C["sheet-timers"] = { ...D, page: "home", sheet: "timers" };
for (const s of ["", "climate", "air", "photos", "calendar", "plants", "plan", "energy", "appliances"]) C[`ambient-${s || "overview"}`] = { ...A, ...(s && { screen: s }) };
C["ambient-overview-near"] = { ...A, placement: "near" };
C["ambient-music"] = { ...A, music: "" };
C["ambient-alert"] = { ...A, notices: "hub", hub: "centre" };
for (const p of ["home", "controls", "climate", "weather", "energy", "energy/forecast", "appliances", "settings"]) {
  C[`de-${p.replace("/", "-")}`] = { ...D, page: p, lang: "de" };
  C[`day-${p.replace("/", "-")}`] = { ...D, page: p, theme: "light" };
}
for (const p of ["home", "controls", "climate", "air", "weather", "energy", "appliances", "music", "photos", "plants", "status", "calendar", "settings"]) C[`hand-${p}`] = { ...D, page: p, placement: "hand" };
C["hand-ambient"] = { ...A, placement: "hand" };
const only = arg("only", "").split(",").filter(Boolean), sizes = arg("sizes", "390x844").split(","), [part, parts] = arg("part", "1/1").split("/").map(Number);
let cases = sizes.flatMap((s) => Object.entries(C).filter(([n]) => !only.length || only.some((o) => n.startsWith(o))).map(([n, q]) => ({ name: n, size: s, q })));
cases = cases.filter((_, i) => i % parts === part - 1);

const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2" };
const src = fs.readFileSync(path.join(repo, "tools/ramka_ng_browser_check.mjs"), "utf8");
const { serve } = await import(path.join(repo, "tools/ramka_ng_browser_check.mjs")).then((m) => m);
let base, server;
if (serve) ({ server, base } = await serve());
else throw new Error("serve is not exported");

const measure = function measure([W, H, top, bottom, side]) {
  const barH = 56 + top, visTop = barH, visBottom = H, r1 = (v) => Math.round(v * 10) / 10;
  const app = document.querySelector("ramka-app"), root = app.shadowRoot;
  const all = []; const walk = (r) => { for (const el of r.querySelectorAll("*")) { if (["STYLE", "SCRIPT"].includes(el.tagName)) continue; all.push(el); if (el.shadowRoot) walk(el.shadowRoot); } }; walk(root);
  const up = (el) => el.assignedSlot ?? el.parentElement ?? el.getRootNode().host ?? null;
  const vis = (el) => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false; for (let e = el; e; e = up(e)) { const c = getComputedStyle(e); if (c.visibility === "hidden" || c.display === "none" || Number(c.opacity) === 0) return false; if (e === app) break; } return true; };
  const label = (el) => `${el.getRootNode().host?.localName ?? "doc"}>${el.localName}.${String(el.className?.baseVal ?? el.className ?? "").trim().split(/\s+/).slice(0, 2).join(".")}${el.dataset ? Object.entries(el.dataset).slice(0, 2).map(([k, v]) => `[${k}=${v}]`).join("") : ""}`;
  const txt = (el) => (el.getAttribute?.("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 32);
  const sheet = root.querySelector(".sheet.on .card"), dlg = root.querySelector("dialog[open]"), scope = dlg ?? sheet;
  const inScope = (el) => { if (!scope) return true; for (let e = el; e; e = up(e)) if (e === scope) return true; return false; };
  const shown = all.filter((el) => inScope(el) && vis(el));
  // Text boxes
  const texts = [];
  for (const el of shown) for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) {
    const rg = document.createRange(); rg.selectNodeContents(n); const r = rg.getBoundingClientRect(); if (r.width < 1) continue;
    let fs_ = parseFloat(getComputedStyle(el).fontSize);
    const svg = el.ownerSVGElement; if (svg) { const m = el.getScreenCTM?.(); if (m) fs_ *= Math.hypot(m.a, m.b); }
    texts.push({ el, r, fs: r1(fs_), t: n.textContent.trim().slice(0, 32) });
  }
  // Contrast against the nearest opaque flat background (skips pictures and gradients)
  const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = "#000"; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
  const lum = (c) => { const f = (v) => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const contrast = (el) => { const layers = []; let grad = false, op = 1; for (let e = el; e; e = up(e)) { const c = getComputedStyle(e); op *= Number(c.opacity); if (c.backgroundImage !== "none") grad = true; const b = rgba(c.backgroundColor); if (b[3] > 0) { layers.push(b); if (b[3] > .99) break; } }
    let bg = [0, 0, 0, 1]; for (const l of layers.reverse()) bg = over(l, bg); const cs = getComputedStyle(el); const f = rgba(el.ownerSVGElement ? cs.fill : cs.color); f[3] *= op; const fg = over(f, bg); const a = lum(fg), b = lum(bg); return { c: r1((Math.max(a, b) + .05) / (Math.min(a, b) + .05)), grad }; };
  const low = []; for (const t of texts) { const { c, grad } = contrast(t.el); const w = Number(getComputedStyle(t.el).fontWeight), need = t.fs >= 24 || (t.fs >= 18.66 && w >= 700) ? 3 : 4.5; if (c < need) low.push(`${label(t.el)} "${t.t}" ${c}:1 at ${t.fs}px${grad ? " (gradient behind)" : ""}`); }
  // Scroll parts, and how deep they nest
  const scrollers = shown.filter((el) => { const c = getComputedStyle(el); return (/auto|scroll/.test(c.overflowY) && el.scrollHeight > el.clientHeight + 2) || (/auto|scroll/.test(c.overflowX) && el.scrollWidth > el.clientWidth + 2); })
    .map((el) => ({ el: label(el), h: el.clientHeight, content: el.scrollHeight, w: el.clientWidth, contentW: el.scrollWidth, y: r1(el.getBoundingClientRect().top) }));
  const doc = document.scrollingElement;
  // Clipped: text outside the nearest clipping box, or outside the screen sideways
  const clipped = [], off = [];
  for (const t of texts) {
    if (t.r.right > W + 1 || t.r.left < -1) off.push(`${label(t.el)} "${t.t}" ${Math.round(t.r.left)}..${Math.round(t.r.right)}`);
    for (let e = t.el; e && e !== app; e = up(e)) { const c = getComputedStyle(e); if (c.overflowX === "visible" && c.overflowY === "visible") continue; const b = e.getBoundingClientRect(); const sx = /auto|scroll/.test(c.overflowX), sy = /auto|scroll/.test(c.overflowY);
      const ell = c.textOverflow === "ellipsis" && c.whiteSpace.includes("nowrap");
      if (!sx && c.overflowX !== "visible" && (t.r.right > b.right + 1 || t.r.left < b.left - 1)) { clipped.push(`${label(t.el)} "${t.t}" ${ell ? "ellipsis" : "CUT"} by ${Math.round(Math.max(t.r.right - b.right, b.left - t.r.left))}px in ${label(e)}`); break; }
      if (!sy && c.overflowY !== "visible" && (t.r.bottom > b.bottom + 3 || t.r.top < b.top - 3)) { clipped.push(`${label(t.el)} "${t.t}" CUT vertically ${Math.round(Math.max(t.r.bottom - b.bottom, b.top - t.r.top))}px in ${label(e)}`); break; }
      if (sx || sy) break; } }
  const overlaps = []; for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) { const a = texts[i], b = texts[j]; if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue; const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top); if (x > 3 && y > Math.min(a.r.height, b.r.height) * .35) overlaps.push(`"${a.t}" × "${b.t}" ${Math.round(x)}x${Math.round(y)} (${label(a.el)})`); }
  // Touch
  const hit = shown.filter((el) => el.matches("button,a[href],input,select,textarea,summary,[role=button],[role=tab],[role=switch],[role=slider],[role=link],[tabindex]:not([tabindex='-1'])"));
  const small = hit.map((el) => { const r = el.getBoundingClientRect(); return { el: label(el), t: txt(el), w: r1(r.width), h: r1(r.height) }; });
  const sizes = {}; for (const t of texts) sizes[t.fs] = (sizes[t.fs] ?? 0) + 1;
  const rail = root.querySelector(".side .rail"), head = root.querySelector(".top"), body = root.querySelector(".page > .body"), stage = root.querySelector(".stage"), sr = stage.getBoundingClientRect();
  const railBtns = rail ? [...rail.querySelectorAll("button")].map((b) => ({ t: txt(b), top: r1(b.getBoundingClientRect().top), bottom: r1(b.getBoundingClientRect().bottom) })) : [];
  const railBox = rail?.getBoundingClientRect(), stageBottom = Math.min(sr.bottom, visBottom - bottom);
  const hr = head.getBoundingClientRect(), br = body.getBoundingClientRect(), vh = visBottom - visTop;
  // First content on the page that is not a switch between views or rooms.
  const first = texts.filter((t) => body.contains(t.el) || (() => { for (let e = t.el; e; e = up(e)) if (e === body) return true; return false; })()).filter((t) => { for (let e = t.el; e && e !== body; e = up(e)) if (e.matches?.(".apr,.seg,[role=tablist]")) return false; return true; }).map((t) => t.r.top).sort((a, b) => a - b)[0];
  return { verdict: document.title, vh, stageH: r1(sr.height), pageScroll: doc.scrollHeight - doc.clientHeight, docW: doc.scrollWidth,
    railW: railBox ? r1(railBox.width) : 0, railShare: railBox ? r1(railBox.width / W * 100) : 0, railN: railBtns.length, railHidden: railBtns.filter((b) => b.bottom > stageBottom + 1).map((b) => b.t), railCut: railBtns.filter((b) => b.bottom > railBox.bottom + 1).map((b) => b.t),
    headH: r1(hr.height), headChildren: [...head.querySelectorAll(".tl,.right > *")].map((e) => { const r = e.getBoundingClientRect(); return `${e.className.split?.(" ")[0] ?? e.localName}@${Math.round(r.top - visTop)}+${Math.round(r.height)}`; }), contentTop: r1(br.top - visTop), contentShare: r1((br.top - visTop) / vh * 100), firstText: first == null ? null : r1(first - visTop), firstShare: first == null ? null : r1((first - visTop) / vh * 100), contentW: r1(br.width),
    fonts: sizes, minFont: Math.min(...texts.map((t) => t.fs)), under12: texts.filter((t) => t.fs < 12).map((t) => `${label(t.el)} "${t.t}" ${t.fs}`).slice(0, 25), nUnder12: texts.filter((t) => t.fs < 12).length, nTexts: texts.length,
    nHit: hit.length, under44: small.filter((s) => s.w < 43.5 || s.h < 43.5), under24: small.filter((s) => s.w < 24 || s.h < 24), lowContrast: [...new Set(low)].slice(0, 25), scrollers, clipped: [...new Set(clipped)].slice(0, 30), offscreen: off.slice(0, 20), overlaps: overlaps.slice(0, 20), sheet: scope ? (() => { const r = scope.getBoundingClientRect(); return { x: r1(r.left), y: r1(r.top - visTop), w: r1(r.width), h: r1(r.height), bottom: r1(r.bottom), scrollH: scope.scrollHeight }; })() : null };
};

const CHROME = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "phone-capture-"));
const child = spawn(CHROME, ["--headless=new", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const port = await new Promise((ok, no) => { let e = ""; child.stderr.on("data", (d) => { e += d; const m = /127\.0\.0\.1:(\d+)\/devtools/.exec(e); if (m) ok(m[1]); }); child.on("exit", () => no(new Error("chrome exited"))); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function one({ name, size, q }) {
  const [W, H] = size.split("x").map(Number), [top, bottom, side] = PHONES[size] ?? [0, 0, 0];
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let id = 0; const wait = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); wait.delete(m.id); };
  const send = (method, params = {}) => new Promise((r, no) => { const n = ++id; const tm = setTimeout(() => no(new Error(`${method} timed out`)), 15000); wait.set(n, (m) => { clearTimeout(tm); m.error ? no(new Error(`${method}: ${m.error.message}`)) : r(m.result); }); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "page threw"); return r.result.value; };
  const phone = !size.startsWith("1280");
  try {
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
    if (phone) { await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); await send("Emulation.setEmitTouchEventsForMouse", { enabled: true, configuration: "mobile" }).catch(() => {}); }
    // Home Assistant's frame around the card.
    const frame = `html,body{height:auto!important;background:#111!important;overflow-x:visible!important} :root{--header-height:56px} body{padding:${56 + top}px ${side}px ${bottom}px ${side}px!important;box-sizing:border-box;min-height:100vh} ramka-app{width:auto!important;height:calc(100dvh - var(--header-height))!important;--ramka-height:calc(100dvh - var(--header-height))!important} #ha-bar{position:fixed;z-index:99;left:0;right:0;top:0;height:${56 + top}px;box-sizing:border-box;padding:${top}px 16px 0;background:#1c1c1c;border-bottom:1px solid #333;color:#e1e1e1;font:20px/56px Roboto,sans-serif;display:flex;gap:24px} #ha-home{position:fixed;z-index:99;left:50%;bottom:8px;width:134px;height:5px;margin-left:-67px;border-radius:3px;background:#999}`;
    if (phone) await send("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("DOMContentLoaded",()=>{const s=document.createElement("style");s.textContent=${JSON.stringify(frame)};document.head.append(s);const b=document.createElement("div");b.id="ha-bar";b.innerHTML="<span>\u2630</span><span>Living room</span><span style='margin-left:auto'>\u22ee</span>";document.body.append(b);${bottom ? 'const h=document.createElement("div");h.id="ha-home";document.body.append(h);' : ""}})` });
    const url = `${base}/components/ramka/cards/ng/testing/harness.html?${new URLSearchParams(q)}`;
    await send("Page.navigate", { url });
    let title = "loading"; for (let i = 0; i < 200 && /^(loading|)$/.test(title); i++) { await sleep(100); title = await ev("document.title").catch(() => "loading"); }
    await sleep(300);
    const m = await ev(`(${measure})(${JSON.stringify([W, H, top, bottom, side])})`);
    const shot = async (suffix) => { const r = await send("Page.captureScreenshot", { format: "webp", quality: 80 }); fs.writeFileSync(path.join(out, `${name}-${size}${suffix}.webp`), Buffer.from(r.data, "base64")); };
    await shot("");
    // Then down the page: the document first, then the tallest inner part, a screen at a time.
    m.screens = 1;
    if (phone) for (let k = 1; k <= 4; k++) {
      const moved = await ev(`(() => { const d = document.scrollingElement; d.scrollTop = d.scrollHeight; const f = (r) => [...r.querySelectorAll("*")].flatMap((e) => [...(/auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 8 ? [e] : []), ...(e.shadowRoot ? f(e.shadowRoot) : [])]); const root = document.querySelector("ramka-app").shadowRoot; const l = f(root.querySelector("dialog[open], .sheet.on") ?? root).sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0]; if (!l) return ${k} === 1 && d.scrollTop > 4; const b = l.scrollTop; l.scrollTop = b + l.clientHeight * .85; return l.scrollTop - b > 4; })()`);
      if (!moved) break; await sleep(250); await shot(`-s${k}`); m.screens++;
    }
    return { name, size, ...m };
  } catch (e) { return { name, size, failed: String(e.message).slice(0, 400) }; }
  finally { ws.close(); await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {}); }
}
const t0 = Date.now(), results = [], queue = cases.values();
await Promise.all(Array.from({ length: Math.min(jobs, cases.length) }, async () => { for (const c of queue) results.push(await one(c)); }));
results.sort((a, b) => a.name.localeCompare(b.name) || a.size.localeCompare(b.size));
fs.writeFileSync(path.join(out, `measure-${sizes.join("_")}${only.length ? `-${only[0]}` : ""}-${part}of${parts}.json`), JSON.stringify(results, null, 1));
child.kill("SIGKILL"); server.close(); await sleep(300); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
for (const r of results) console.log(r.failed ? `FAIL ${r.name} ${r.size}: ${r.failed}` : `${r.name} ${r.size} head ${r.headH} content@${r.contentShare}% first@${r.firstShare}% rail ${r.railShare}% hidden ${r.railHidden.length} pagescroll ${r.pageScroll} scrollers ${r.scrollers.length} <12px ${r.nUnder12}/${r.nTexts} min ${r.minFont} <44 ${r.under44.length}/${r.nHit} low ${r.lowContrast.length} cut ${r.clipped.filter((c) => !c.includes("ellipsis")).length} off ${r.offscreen.length} overlap ${r.overlaps.length} screens ${r.screens} ${r.verdict === "OK" ? "" : r.verdict.slice(0, 160)}`);
console.log(`${results.length} cases in ${Math.round((Date.now() - t0) / 1000)} s`); process.exit(0);
