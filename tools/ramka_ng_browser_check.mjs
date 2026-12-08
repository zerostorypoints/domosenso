#!/usr/bin/env node
// Ramka NG browser check: headless Chrome opens the harness page (cards/ng/testing/harness.html,
// the app with a fake hass) for every case of the matrix, writes a screenshot per case, and fails
// when the page logged an error or the document scrolls horizontally (the harness writes its
// verdict into the page title).
//
//   node tools/ramka_ng_browser_check.mjs --out <dir> [--only <name>[,<name>...]] [--chrome <path>]
//
// A name is a file name without .png, or its beginning up to a dash ("ambient-far" runs every
// size and theme of it). Ambient: ambient-{far,near,empty}-{night,day}-<W>x<H>; Settings:
// settings-{night,day}-<W>x<H>. `empty` is Ambient far with no room sensor in the config;
// ambient-short-{night,day}-<W>x<H> the overview across the room on a short WebView (SHORT_SIZES),
// paused music and a long condition (the harness fails when a card cuts a text off).
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HARNESS = "/components/ramka/cards/ng/testing/harness.html";
export const SIZES = ["1100x720", "1280x800", "1180x820", "820x1180"];
export const SHORT_SIZES = ["1100x640", "1100x680"];
export const THEMES = { night: "dark", day: "light" };
const AMBIENT = { far: { placement: "far" }, near: { placement: "near" }, empty: { placement: "far", nosensor: true } };

// Every case: {name, query, width, height}.
export function matrix() {
  const cases = [];
  const size = (s) => s.split("x").map(Number);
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
      cases.push({ name: `ambient-short-${mode}-${s}`, query: { ui: "ambient", placement: "far", theme, music: "paused", cond: "partlycloudy" }, width, height });
    }
  }
  for (const [mode, theme] of Object.entries(THEMES)) {
    for (const s of SIZES) {
      const [width, height] = size(s);
      cases.push({ name: `settings-${mode}-${s}`, query: { ui: "dashboard", page: "settings", placement: "near", theme }, width, height });
    }
  }
  return cases;
}

export function parseArgs(argv) {
  const args = { out: null, only: [], chrome: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--out") args.out = value();
    else if (a === "--only") args.only.push(...value().split(",").filter(Boolean));
    else if (a === "--chrome") args.chrome = value();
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
export const caseUrl = (base, c) => `${base}${HARNESS}?${new URLSearchParams(c.query)}`;

// The verdict the harness wrote into the title, read from a --dump-dom output.
export function parseVerdict(dom) {
  const m = /<title>([\s\S]*?)<\/title>/.exec(dom);
  const title = (m ? m[1] : "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
  if (title === "OK") return { ok: true, message: "" };
  if (title.startsWith("ERR:")) return { ok: false, message: title.slice(4).trim() };
  return { ok: false, message: title ? `page never settled (title "${title}")` : "no title in the page" };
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

// A static server rooted at the repository (the harness reaches ../../../../examples/...).
export function serve(root = ROOT) {
  const server = http.createServer((req, res) => {
    const file = path.join(root, path.normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end("not found"); return; }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

function chrome(bin, args, profile) {
  const common = ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`, "--virtual-time-budget=6000"];
  // Asynchronous on purpose: the static server lives in this process, and a synchronous spawn would
  // block the event loop it needs to answer Chrome's requests.
  return new Promise((resolve) => {
    const child = spawn(bin, [...common, ...args]);
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    const timer = setTimeout(() => child.kill("SIGKILL"), 90000);
    child.on("error", (error) => { clearTimeout(timer); resolve({ status: null, stdout, stderr, error }); });
    child.on("close", (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
  });
}

export async function run(args, { bin = args.chrome ?? findChrome() } = {}) {
  if (!bin) throw new Error("Chrome not found (set CHROME_BIN or --chrome)");
  const cases = selectCases(matrix(), args.only);
  const out = path.resolve(args.out);
  fs.mkdirSync(out, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ramka-ng-chrome-"));
  const { server, base } = await serve();
  const failures = [];
  try {
    for (const c of cases) {
      const url = caseUrl(base, c);
      const size = `--window-size=${c.width},${c.height}`;
      const shot = await chrome(bin, [`--screenshot=${path.join(out, fileName(c))}`, size, url], profile);
      const dom = await chrome(bin, ["--dump-dom", size, url], profile);
      const verdict = dom.status === 0 ? parseVerdict(dom.stdout) : { ok: false, message: `chrome exited ${dom.status}: ${(dom.stderr || dom.error?.message || "").slice(-200)}` };
      const shotOk = shot.status === 0 && fs.existsSync(path.join(out, fileName(c)));
      const message = !shotOk ? `no screenshot (chrome exited ${shot.status})` : verdict.message;
      if (!shotOk || !verdict.ok) failures.push({ name: c.name, message });
      console.log(`${shotOk && verdict.ok ? "ok  " : "FAIL"} ${c.name}${message ? `: ${message}` : ""}`);
    }
  } finally {
    server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
  return { cases, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { failures, cases } = await run(parseArgs(process.argv.slice(2)));
    console.log(failures.length ? `FAIL ${failures.length} of ${cases.length}` : `ok ${cases.length} screenshots`);
    process.exit(failures.length ? 1 : 0);
  } catch (e) {
    console.error(`FAIL ${e.message}`);
    process.exit(2);
  }
}
