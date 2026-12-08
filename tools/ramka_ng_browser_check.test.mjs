import { test } from "node:test";
import assert from "node:assert/strict";
import { matrix, parseArgs, selectCases, fileName, caseUrl, parseVerdict, findChrome, SIZES, SHORT_SIZES } from "./ramka_ng_browser_check.mjs";

test("--only a full name selects exactly that one file", () => {
  const picked = selectCases(matrix(), ["ambient-far-night-1100x720"]);
  assert.deepEqual(picked.map(fileName), ["ambient-far-night-1100x720.png"]);
});

test("the matrix: ambient far/near/empty x night/day x four sizes, then settings", () => {
  const names = matrix().map(fileName);
  assert.equal(new Set(names).size, names.length);
  for (const k of ["far", "near", "empty"]) for (const m of ["night", "day"]) for (const s of SIZES) assert.ok(names.includes(`ambient-${k}-${m}-${s}.png`));
  assert.equal(names.filter((n) => n.startsWith("ambient-")).length, 24 + 4);
  assert.ok(names.filter((n) => n.startsWith("settings-")).length >= 1);
});

test("short WebViews: the far overview at 1100x640 and 1100x680 with a long condition", () => {
  assert.deepEqual(SHORT_SIZES, ["1100x640", "1100x680"]);
  const picked = selectCases(matrix(), ["ambient-short"]);
  assert.deepEqual(picked.map((c) => c.name), ["ambient-short-night-1100x640", "ambient-short-night-1100x680", "ambient-short-day-1100x640", "ambient-short-day-1100x680"]);
  const q = new URL(caseUrl("http://h", picked[0])).searchParams;
  assert.equal(q.get("placement"), "far"); assert.equal(q.get("music"), "paused"); assert.equal(q.get("cond"), "partlycloudy");
  assert.deepEqual([picked[0].width, picked[0].height], [1100, 640]);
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
  assert.deepEqual(parseArgs(["--out", "d", "--only", "a,b", "--only", "c"]), { out: "d", only: ["a", "b", "c"], chrome: null });
  assert.throws(() => parseArgs([]), /--out/);
  assert.throws(() => parseArgs(["--out"]), /needs a value/);
  assert.throws(() => parseArgs(["--out", "d", "--nope"]), /unknown/);
});

test("the verdict is read from the page title", () => {
  assert.deepEqual(parseVerdict("<html><head><title>OK</title></head>"), { ok: true, message: "" });
  const bad = parseVerdict("<title>ERR: boom &amp; more</title>");
  assert.equal(bad.ok, false); assert.equal(bad.message, "boom & more");
  assert.equal(parseVerdict("<title>loading</title>").ok, false);
  assert.equal(parseVerdict("").ok, false);
});

test("Chrome is looked up without launching it", () => {
  assert.equal(findChrome({ CHROME_BIN: "/x/chrome" }, () => false, "linux"), "/x/chrome");
  assert.equal(findChrome({ PATH: "/a:/b" }, (p) => p === "/b/chromium", "linux"), "/b/chromium");
  assert.equal(findChrome({ PATH: "/a" }, () => false, "linux"), null);
});
