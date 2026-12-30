import { test } from "node:test";
import assert from "node:assert/strict";
import { run, matrix, parseArgs, selectCases, fileName, caseUrl, parseVerdict, findChrome, parseHeader, headerMismatches, SIZES, SHORT_SIZES, CENTRE_SIZES, CLASSIC_SIZES, HEADER_SIZES, HEADER_SCREENS, HEADER_PAGES, ZONE_PAGES, ZONE_KINDS, ZONE_EXTRA, ZONE_RESIZES, ZONE_RESIZE_PAGES, resizedCase, removeProfile, openBrowser, serve } from "./ramka_ng_browser_check.mjs";
import { NOW, statesFor } from "../components/ramka/cards/ng/testing/fixture-hass.mjs";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import { spawn } from "node:child_process";
import path from "node:path";

test("the Air fixture is fresh relative to the local browser clock", () => {
  const id = "sensor.office_co2";
  const reading = statesFor({ rooms: [{ co2: id }] }, {})[id];
  const age = NOW.getTime() - Date.parse(reading.last_updated);
  assert.ok(age >= 0 && age < 15 * 60_000, `reading age: ${age / 60_000} minutes`);
  assert.equal(reading.last_changed, reading.last_updated);
});

test("--only a full name selects exactly that one file", () => {
  const picked = selectCases(matrix(), ["ambient-far-night-1100x720"]);
  assert.deepEqual(picked.map(fileName), ["ambient-far-night-1100x720.png"]);
});

test("the matrix: ambient far/near/empty x night/day x four sizes, then settings", () => {
  const names = matrix().map(fileName);
  assert.equal(new Set(names).size, names.length);
  for (const k of ["far", "near", "empty"]) for (const m of ["night", "day"]) for (const s of SIZES) assert.ok(names.includes(`ambient-${k}-${m}-${s}.png`));
  assert.equal(names.filter((n) => n.startsWith("ambient-") && !n.startsWith("ambient-hub-")).length, 24 + 4 + 6 + 8 + 70 + 10 + 8 + 28);
  assert.deepEqual(selectCases(matrix(),["ambient-c"]).map(c => c.query.ambientC),
    ["home","home","break","plants","plants","empty"]);
  assert.equal(names.filter((n) => n.startsWith("header-") && !n.startsWith("header-hub-")).length, (HEADER_SCREENS.length + HEADER_PAGES.length) * HEADER_SIZES.length);
  assert.ok(names.filter((n) => n.startsWith("settings-")).length >= 1);
});

test("short WebViews: the far overview at 1100x640 and 1100x680 with a long condition", () => {
  assert.deepEqual(SHORT_SIZES, ["1100x640", "1100x680"]);
  const picked = selectCases(matrix(), ["ambient-short"]);
  assert.deepEqual(picked.map((c) => c.name), ["ambient-short-night-1100x640", "ambient-short-night-1100x680", "ambient-short-day-1100x640", "ambient-short-day-1100x680"]);
  const q = new URL(caseUrl("http://h", picked[0])).searchParams;
  assert.equal(q.get("placement"), "far"); assert.equal(q.get("music"), "paused"); assert.equal(q.get("cond"), "partlycloudy");
  assert.deepEqual([picked[0].width, picked[0].height], [1100, 640]);
  assert.ok(picked.every(({ query }) => query.co2 === "1" && query.aircheck === "overview"));
});

test("a name prefix selects its group; an unknown name is an error", () => {
  assert.equal(selectCases(matrix(), ["ambient-near"]).length, 8);
  assert.equal(selectCases(matrix(), ["ambient-far-night", "settings-day-820x1180"]).length, 5);
  assert.throws(() => selectCases(matrix(), ["ambient-fa"]), /no case/);
});

test("the cases carry the harness query", () => {
  const c = selectCases(matrix(), ["ambient-empty-day-820x1180"])[0];
  assert.deepEqual([c.width, c.height], [820, 1180]);
  const q = new URL(caseUrl("http://h", c)).searchParams;
  assert.equal(q.get("ui"), "ambient"); assert.equal(q.get("theme"), "light"); assert.equal(q.get("nosensor"), "1");
  const s = new URL(caseUrl("http://h", selectCases(matrix(), ["settings-night-1100x720"])[0])).searchParams;
  assert.equal(s.get("page"), "settings"); assert.equal(s.get("ui"), "dashboard");
});

test("argument parsing", () => {
  assert.deepEqual(parseArgs(["--out", "d", "--only", "a,b", "--only", "c"]), { out: "d", only: ["a", "b", "c"], chrome: null, jobs: null, verbose: false });
  assert.equal(parseArgs(["--out", "d", "--jobs", "3"]).jobs, 3);
  for (const n of ["0", "x", "1.5"]) assert.throws(() => parseArgs(["--out", "d", "--jobs", n]), /--jobs/);
  assert.throws(() => parseArgs([]), /--out/);
  assert.throws(() => parseArgs(["--out"]), /needs a value/);
  assert.throws(() => parseArgs(["--out", "d", "--nope"]), /unknown/);
});

test("the verdict is read from the page title", () => {
  assert.deepEqual(parseVerdict("OK"), { ok: true, message: "" });
  const bad = parseVerdict("ERR: boom & more");
  assert.equal(bad.ok, false); assert.equal(bad.message, "boom & more");
  assert.equal(parseVerdict("loading").ok, false);
  assert.equal(parseVerdict("").ok, false);
});

test("Chrome is looked up without launching it", () => {
  assert.equal(findChrome({ CHROME_BIN: "/x/chrome" }, () => false, "linux"), "/x/chrome");
  assert.equal(findChrome({ PATH: "/a:/b" }, (p) => p === "/b/chromium", "linux"), "/b/chromium");
  assert.equal(findChrome({ PATH: "/a" }, () => false, "linux"), null);
});

test("the header's inset: every Ambient screen and every Dashboard page, with alerts, on the wall tablet and in portrait", () => {
  assert.deepEqual(HEADER_SIZES, ["1100x680", "820x1180"]);
  assert.deepEqual(HEADER_SCREENS, ["overview", "climate", "air", "photos", "calendar", "music"]);
  for (const p of ["home", "climate", "air", "music", "photos", "calendar", "settings"]) assert.ok(HEADER_PAGES.includes(p), p);
  const amb = (n) => new URL(caseUrl("http://h", selectCases(matrix(), [n])[0])).searchParams;
  const music = amb("header-ambient-music-1100x680");
  assert.equal(music.get("music"), null); assert.equal(music.get("placement"), "far"); assert.equal(music.get("attn"), "2");
  const climate = amb("header-ambient-climate-820x1180");
  assert.equal(climate.get("screen"), "climate"); assert.equal(climate.get("music"), "paused");
  assert.equal(amb("header-ambient-overview-1100x680").get("screen"), null);
  const dash = amb("header-dash-air-1100x680");
  assert.equal(dash.get("ui"), "dashboard"); assert.equal(dash.get("page"), "air"); assert.equal(dash.get("attn"), "2");
});

test("the header's figures are read from the page and compared per mode and size", () => {
  assert.deepEqual(parseHeader('{"ui":"ambient","title":24,"clock":24}'), { ui: "ambient", title: 24, clock: 24 });
  assert.equal(parseHeader(null), null);
  const r = (name, ui, title, clock) => ({ name, size: "1100x680", header: { ui, title, clock } });
  assert.deepEqual(headerMismatches([r("a", "ambient", 24, 24), r("b", "ambient", null, 24), r("c", "dashboard", 16, 16)]), []);
  const bad = headerMismatches([r("a", "ambient", 24, 24), r("b", "ambient", 28, 24), r("c", "ambient", 24, 20)]);
  assert.equal(bad.length, 2);
  assert.match(bad[0], /ambient 1100x680 title: .*a 24.*b 28/);
  assert.match(bad[1], /clock/);
});

test("the server answers the card's notices strings with the fixture files; other paths as they are", async () => {
  const { serve } = await import("./ramka_ng_browser_check.mjs");
  const { server, base } = await serve();
  try {
    for (const lang of ["en", "pl"]) {
      const r = await fetch(`${base}/local/domosenso/notices/${lang}.json?v=7`);
      assert.equal(r.status, 200, lang);
      assert.equal(r.headers.get("content-type"), "application/json");
      const file = new URL(`../components/ramka/cards/ng/testing/fixture-notices.${lang}.json`, import.meta.url);
      assert.deepEqual(await r.json(), JSON.parse(await (await import("node:fs/promises")).readFile(file, "utf8")));
    }
    assert.equal((await fetch(`${base}/local/domosenso/notices/de.json`)).status, 404, "no fixture: legacy mode");
    assert.equal((await fetch(`${base}/local/domosenso/notices/..%2F..%2Fpackage.json`)).status, 404);
    assert.equal((await fetch(`${base}/components/ramka/cards/ng/testing/harness.html`)).status, 200);
  } finally {
    server.close();
  }
});

test("the notice centre's scenes: hub and legacy, night and day, Polish, pressed, warnings, pill, bell and Ambient", () => {
  assert.deepEqual(CENTRE_SIZES, ["1100x680", "820x1180"]);
  const names = matrix().map((c) => c.name);
  for (const s of CENTRE_SIZES) {
    for (const n of ["centre-hub-night", "centre-hub-day", "centre-legacy-night", "centre-legacy-day", "centre-hub-pl-night", "centre-hub-pressed",
      "warnings-sheet-hub", "header-hub-one", "header-hub-many", "header-hub-bell", "ambient-hub-many"]) assert.ok(names.includes(`${n}-${s}`), `${n}-${s}`);
  }
  const q = (n) => new URL(caseUrl("http://h", selectCases(matrix(), [n])[0])).searchParams;
  const hub = q("centre-hub-day-820x1180");
  assert.equal(hub.get("notices"), "hub"); assert.equal(hub.get("hub"), "centre"); assert.equal(hub.get("sheet"), "attn"); assert.equal(hub.get("theme"), "light");
  const legacy = q("centre-legacy-night-1100x680");
  assert.equal(legacy.get("notices"), null); assert.equal(legacy.get("attn"), "centre"); assert.match(legacy.get("absent"), /data-respond/);
  assert.equal(q("centre-hub-pl-night-1100x680").get("lang"), "pl");
  assert.match(q("centre-hub-night-1100x680").get("expect"), /\.card\.more/);
  for (const n of ["centre-hub-night-1100x680", "centre-hub-day-820x1180", "centre-hub-pl-night-1100x680"]) {
    assert.ok(q(n).get("expect").includes('.wl[data-key="weather.wind"] .tm .rs'), `${n}: the wind line's reason`);
  }
  assert.match(q("centre-hub-night-820x1180").get("absent"), /\.card\.more/);
  assert.match(q("centre-hub-pressed-1100x680").get("tap"), /data-respond="snooze"/);
  assert.match(q("warnings-sheet-hub-1100x680").get("tap"), /data-open="warnings"/);
  assert.match(q("header-hub-one-1100x680").get("expect"), /data-routine.*data-compact.*aria-label/);
  assert.equal(q("header-hub-bell-1100x680").get("hub"), "bell");
  const amb = q("ambient-hub-many-820x1180");
  assert.equal(amb.get("ui"), "ambient"); assert.match(amb.get("absent"), /bell/);
  assert.equal(selectCases(matrix(), ["centre"]).length, 5 * CENTRE_SIZES.length + 1 * CENTRE_SIZES.length);
  assert.equal(selectCases(matrix(), ["header-hub"]).length, 3 * CENTRE_SIZES.length);
});

test("the classic notice layers have their cases on their own harness", () => {
  const classic = matrix().filter((c) => c.name.startsWith("classic-"));
  const states = ["none", "one", "many", "button-none", "centre", "centre-hidden", "centre-pl", "banner", "banner-music", "centre-long", "centre-long-end", "alarm", "alarm-timer", "alarm-acked", "alarm-outage", "beside", "beside-banner", "beside-controls", "legacy"];
  assert.deepEqual(classic.map((c) => c.name).sort(), states.flatMap((s) => CLASSIC_SIZES.map((z) => `classic-${s}-${z}`)).sort());
  assert.deepEqual(CLASSIC_SIZES, ["1100x720", "1280x800"]);
  for (const c of classic) {
    assert.equal(c.harness, "/components/ramka/cards/testing/notices-harness.html");
    assert.ok(caseUrl("http://x", c).startsWith("http://x/components/ramka/cards/testing/notices-harness.html?"));
    assert.equal(new URL(caseUrl("http://x", c)).searchParams.get("state"), c.name.replace(/^classic-/, "").replace(/-\d+x\d+$/, ""));
    assert.equal(new URL(caseUrl("http://x", c)).searchParams.get("size"), `${c.width}x${c.height}`);
  }
  assert.ok(matrix().filter((c) => !/^(classic|zone)-/.test(c.name)).every((c) => !c.harness));
  assert.equal(selectCases(matrix(), ["classic"]).length, classic.length);
  // The weather family not the hub's: the beside states and the long centre over the weather button.
  const noWeather = ["beside", "beside-banner", "beside-controls", "centre-long", "centre-long-end"];
  for (const c of classic) {
    const strings = new URL(caseUrl("http://x", c)).searchParams.get("notices_strings");
    assert.equal(strings, noWeather.includes(c.query.state) ? "/components/ramka/cards/testing/notices-strings-no-weather.json" : null, c.name);
  }
});

// The classic Ramka's ambient top zone (SPEC-083): the real cards on a third harness.
test("the ambient top zone has its cases on their own harness", () => {
  const zone = matrix().filter((c) => c.name.startsWith("zone-") && !c.resize);
  assert.deepEqual(ZONE_PAGES, ["climate", "air", "plants", "status", "photos", "now-playing", "music"]);
  assert.deepEqual(ZONE_KINDS, ["none", "one", "long"]);
  const pairs = [...ZONE_PAGES.flatMap((p) => ZONE_KINDS.map((k) => [p, k])), ...ZONE_EXTRA];
  assert.deepEqual(zone.map((c) => c.name).sort(), pairs.flatMap(([p, k]) => CLASSIC_SIZES.map((z) => `zone-${p}-${k}-${z}`)).sort());
  // Without the zone: the calendar and the controls, and a gestures card without `zone`.
  for (const want of [["calendar", "one"], ["controls", "one"], ["climate", "off"], ["plants", "off"], ["climate", "legacy"], ["air", "weather"], ["air", "header"]])
    assert.ok(ZONE_EXTRA.some(([p, k]) => p === want[0] && k === want[1]), want.join(" "));
  for (const c of zone) {
    const url = new URL(caseUrl("http://x", c));
    assert.equal(url.pathname, "/components/ramka/cards/testing/zone-pages-harness.html");
    assert.equal(url.searchParams.get("size"), `${c.width}x${c.height}`);
    assert.ok(c.name.startsWith(`zone-${url.searchParams.get("page")}-${url.searchParams.get("kind")}-`), c.name);
  }
  // The viewport turned with the longest pill up, both ways: the zone and the flexible card follow.
  const resized = matrix().filter((c) => c.resize && !c.touch);
  assert.deepEqual(ZONE_RESIZE_PAGES, ["climate", "air", "plants", "music"]);
  assert.deepEqual(resized.map((c) => c.name), ZONE_RESIZE_PAGES.flatMap((p) => [`zone-resize-${p}-shrink`, `zone-resize-${p}-grow`]));
  for (const c of resized) {
    assert.equal(c.query.kind, "long");
    assert.deepEqual([c.width, c.height], c.resize[0]);
    assert.deepEqual(c.resize, ZONE_RESIZES[c.name.split("-").pop()]);
  }
  assert.equal(selectCases(matrix(), ["zone"]).length, zone.length + resized.length);
});

// The resize cases' DevTools session fails, never hangs: a stand-in Chrome (a small Node program that
// announces a DevTools port and answers /json/new) drops the socket, never answers, or answers each
// command with an error. Each case fails within its timeout, and the stand-in is gone afterwards with its
// profile directory.
const FAKE_CHROME = `
import http from "node:http"; import crypto from "node:crypto"; import fs from "node:fs";
const mode = process.env.FAKE_CDP_MODE;
const dir = process.argv.find((a) => a.startsWith("--user-data-dir="))?.slice(16);
fs.writeFileSync(process.env.FAKE_CDP_PIDFILE, JSON.stringify({ pid: process.pid, dir }));
const server = http.createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ webSocketDebuggerUrl: "ws://127.0.0.1:" + server.address().port + "/devtools/page/1" }));
});
server.on("upgrade", (req, sock) => {
  const accept = crypto.createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  sock.write("HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: " + accept + "\\r\\n\\r\\n");
  if (mode === "drop") setTimeout(() => sock.destroy(), 100);
  if (mode !== "error") return;
  let buf = Buffer.alloc(0);
  sock.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 2) {
      let len = buf[1] & 127, off = 2;
      if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4), body = Buffer.from(buf.subarray(off + 4, off + 4 + len)).map((b, i) => b ^ mask[i % 4]);
      const opcode = buf[0] & 15;
      buf = buf.subarray(off + 4 + len);
      if (opcode !== 1) continue;
      const out = Buffer.from(JSON.stringify({ id: JSON.parse(body.toString()).id, error: { code: -32000, message: "boom" } }));
      sock.write(Buffer.concat([Buffer.from(out.length < 126 ? [0x81, out.length] : [0x81, 126, out.length >> 8, out.length & 255]), out]));
    }
  });
});
server.listen(0, "127.0.0.1", () => process.stderr.write("DevTools listening on ws://127.0.0.1:" + server.address().port + "/devtools/browser/x\\n"));
`;

test("a resize case fails within its timeout when the DevTools session breaks, and leaves no Chrome behind", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ramka-cdp-test-"));
  const bin = path.join(dir, "fake-chrome.mjs");
  fs.writeFileSync(bin, `#!${process.execPath}\n${FAKE_CHROME}`, { mode: 0o755 });
  const pidFile = path.join(dir, "pid.json");
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const attempt = async (mode, opts, want) => {
    process.env.FAKE_CDP_MODE = mode;
    process.env.FAKE_CDP_PIDFILE = pidFile;
    const t0 = Date.now();
    const verdict = await resizedCase(bin, "http://127.0.0.1:9/never", [[800, 600], [600, 800]], path.join(dir, "shot.png"), opts);
    const took = Date.now() - t0;
    const { pid, dir: profile } = JSON.parse(fs.readFileSync(pidFile, "utf8"));
    assert.equal(verdict.ok, false, mode);
    assert.match(verdict.message, want, mode);
    assert.ok(took < 4000, `${mode}: failed after ${took} ms`);
    assert.equal(alive(pid), false, `${mode}: the stand-in Chrome still runs`);
    assert.ok(profile.includes("ramka-ng-cdp-"), profile);
    assert.equal(fs.existsSync(profile), false, `${mode}: its profile is left`);
  };
  try {
    await attempt("drop", { stepMs: 3000, caseMs: 10000 }, /DevTools socket closed|socket error/);
    await attempt("silent", { stepMs: 500, caseMs: 10000 }, /Emulation.setDeviceMetricsOverride timed out after 500 ms/);
    await attempt("silent", { stepMs: 10000, caseMs: 800 }, /case timed out after 800 ms/);
    await attempt("error", { stepMs: 3000, caseMs: 10000 }, /Emulation.setDeviceMetricsOverride: boom/);
  } finally {
    delete process.env.FAKE_CDP_MODE;
    delete process.env.FAKE_CDP_PIDFILE;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a resize case whose Chrome cannot start fails at once", async () => {
  const verdict = await resizedCase("/nonexistent/chrome", "http://127.0.0.1:9/", [[800, 600], [600, 800]], "/nonexistent/shot.png", { stepMs: 2000, caseMs: 5000 });
  assert.equal(verdict.ok, false);
  assert.match(verdict.message, /chrome failed to start/);
});

test("a profile Chrome still writes into is removed on a later attempt; one that stays only warns", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ramka-ng-cleanup-"));
  fs.mkdirSync(path.join(dir, "Default"));
  // The first removal meets a file that appears meanwhile, as Chrome's helpers write after its exit.
  let calls = 0;
  const rm = (d, opts) => {
    calls += 1;
    if (calls === 1) {
      fs.writeFileSync(path.join(d, "Default", "late"), "x");
      throw Object.assign(new Error("ENOTEMPTY: directory not empty, rmdir"), { code: "ENOTEMPTY" });
    }
    fs.rmSync(d, opts);
  };
  const warnings = [];
  assert.equal(await removeProfile(dir, { rm, delayMs: 1, warn: (m) => warnings.push(m) }), true);
  assert.equal(calls, 2);
  assert.equal(fs.existsSync(dir), false);
  assert.deepEqual(warnings, []);
  // Always busy: no throw, a warning, false.
  const busy = () => { throw Object.assign(new Error("busy"), { code: "ENOTEMPTY" }); };
  assert.equal(await removeProfile("/nonexistent-profile", { rm: busy, attempts: 3, delayMs: 1, warn: (m) => warnings.push(m) }), false);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /ENOTEMPTY/);
});

test("Air overview checks require a visible reading in both placements without music takeover", () => {
  const cases = selectCases(matrix(), ["air-overview"]);
  for (const placement of ["near", "far"]) {
    for (const theme of ["dark", "light"]) {
      const found = cases.filter(({ query: q }) => q.placement === placement && q.theme === theme);
      assert.equal(found.length, HEADER_SIZES.length);
      for (const { query } of found) {
        assert.equal(query.music, "paused");
        assert.equal(query.co2, "1");
        assert.equal(query.aircheck, "overview");
      }
    }
  }
});

test("Air checks reject a hidden chart even when all three widget hosts exist", async () => {
  const { airErrors } = await import("../components/ramka/cards/ng/testing/air-check.mjs");
  const item = { textContent: "840", checkVisibility: () => true,
    getBoundingClientRect: () => ({ width: 40, height: 16, top: 20, bottom: 36, left: 0, right: 40 }) };
  const chart = { ...item };
  const root = { querySelector: (host) => ({ shadowRoot: { querySelector: () => host === ".air-chart" ? chart : item } }) };
  assert.deepEqual(airErrors(root, "dashboard", 800, 600), []);
  chart.checkVisibility = () => false;
  assert.match(airErrors(root, "dashboard", 800, 600).join(" "), /chart/);
});

test("a browser that hangs with a helper holding its output is ended", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ramka-ng-hang-")), bin = path.join(dir, "chrome"), told = path.join(dir, "pid");
  fs.writeFileSync(bin, `#!/bin/sh\necho $$ > "${told}"\nsleep 20 &\nwait\n`, { mode: 0o755 });
  const from = Date.now();
  try {
    await assert.rejects(openBrowser(bin, { stepMs: 1000 }), /no DevTools port: timed out after 1000 ms/);
    assert.ok(Date.now() - from < 5000);
    // Until its parent has reaped it an ended group still answers: EPERM on macOS, yes on Linux.
    const group = -Number(fs.readFileSync(told, "utf8")), gone = () => { try { process.kill(group, 0); return false; } catch { return true; } };
    for (let i = 0; i < 100 && !gone(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(gone(), "its whole group is gone");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a page that reads a file outside SERVED is refused it, and the run is told", async () => {
  const { server, base, refused } = await serve();
  try {
    assert.equal((await fetch(`${base}/components/ramka/cards/ng/ramka-app.js`)).status, 200);
    assert.equal((await fetch(`${base}/package.json`)).status, 403);
    assert.deepEqual([...refused], ["package.json"]);
  } finally { server.close(); }
});

const CHROME = findChrome();
test("one Chrome serves many cases: each at its size, with storage of its own, its waits run at once", { skip: !CHROME && "needs Chrome" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ramka-ng-live-"));
  const page = `<title>loading</title><meta name="ramka-header" content='{"ui":"x"}'><script>
    const seen = localStorage.getItem("seen"); localStorage.setItem("seen", "1");
    setTimeout(() => { document.title = innerWidth + "x" + innerHeight + " " + seen; }, 5000);</script>`;
  const server = http.createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(page));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/`, browser = await openBrowser(CHROME);
  try {
    const from = Date.now();
    for (const [width, height] of [[1100, 720], [820, 1180]]) {
      const shot = path.join(dir, `${width}.png`), png = () => fs.readFileSync(shot);
      assert.deepEqual(await browser.one(url, { width, height }, shot), { title: `${width}x${height} null`, header: '{"ui":"x"}' });
      assert.deepEqual([png().readUInt32BE(16), png().readUInt32BE(20)], [width, height]);
    }
    assert.ok(Date.now() - from < 9000, "ten seconds of the pages' waits did not pass on the clock");
    assert.equal(browser.broken, false);
    process.kill(-browser.pid, "SIGKILL");
    await assert.rejects(browser.one(url, { width: 800, height: 600 }, path.join(dir, "x.png")), /chrome exited|DevTools socket/);
    assert.equal(browser.broken, true);
  } finally { await browser.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("only a Chrome that ended is asked again: a page that hangs or fails is asked once", async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "ramka-ng-again-")), name = matrix()[0].name;
  const runs = async (...answers) => {
    let asked = 0, started = 0;
    const start = async () => { started += 1; const b = { broken: false, close: async () => {}, one: async () => {
      const a = answers[asked++]; if (a.ended) b.broken = true; if (a.error) throw new Error(a.error); return { title: a.title, header: "" }; } }; return b; };
    const { failures } = await run({ out, only: [name], jobs: 1 }, { bin: "none", start });
    return { asked, started, failures: failures.map((f) => f.message) };
  };
  try {
    const good = { title: "OK" };
    assert.equal(parseVerdict(good.title).ok, true);
    assert.deepEqual(await runs({ error: "timed out" }, good), { asked: 1, started: 1, failures: ["timed out"] });
    assert.deepEqual(await runs({ error: "chrome exited", ended: true }, good), { asked: 2, started: 2, failures: [] });
    assert.deepEqual(await runs({ error: "chrome exited", ended: true }, { error: "chrome exited", ended: true }, good), { asked: 2, started: 2, failures: ["chrome exited"] });
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test("an interrupted run leaves no browser and no profile behind", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ramka-ng-stop-")), bin = path.join(dir, "chrome"), told = path.join(dir, "pid");
  fs.writeFileSync(bin, `#!/bin/sh\necho $$ > "${told}.new"\nmv "${told}.new" "${told}"\nsleep 20 &\nwait\n`, { mode: 0o755 });
  const until = async (ready) => { for (let i = 0; i < 200 && !ready(); i++) await new Promise((r) => setTimeout(r, 50)); return ready(); };
  const profiles = path.join(dir, "tmp");
  fs.mkdirSync(profiles);
  const tool = spawn(process.execPath, ["tools/ramka_ng_browser_check.mjs", "--out", path.join(dir, "out"), "--chrome", bin, "--jobs", "2", "--only", "ambient-far"], { env: { ...process.env, TMPDIR: profiles }, stdio: "ignore" });
  try {
    assert.ok(await until(() => fs.existsSync(told)), "a browser has started");
    const pid = Number(fs.readFileSync(told, "utf8")), ended = new Promise((r) => tool.on("exit", r));
    tool.kill("SIGTERM");
    await ended;
    assert.ok(await until(() => { try { process.kill(-pid, 0); return false; } catch { return true; } }), "its whole group is gone");
    assert.deepEqual(fs.readdirSync(profiles), []);
  } finally {
    tool.kill("SIGKILL");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
