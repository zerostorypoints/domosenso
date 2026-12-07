import test from "node:test";
import assert from "node:assert/strict";
import { TOKENS, tokenCss, tokenSheet, fontFace } from "./tokens.js";

test("night colours", () => {
  const n = TOKENS.night;
  assert.equal(n["--bg"], "#18191C");
  assert.equal(n["--card"], "#232428");
  assert.equal(n["--chip"], "#303136");
  assert.deepEqual([n["--text"], n["--muted"], n["--faint"]], ["#F4F3EF", "#9D9FA7", "#6C6E76"]);
  assert.deepEqual([n["--tungsten"], n["--alert"], n["--good"]], ["#FFB25B", "#FF6257", "#6FCF97"]);
  assert.equal(n["--s1"], "#5b8def");
  assert.equal(n["--out"], "#8fd3ff");
});

test("day colours", () => {
  const d = TOKENS.day;
  assert.deepEqual([d["--bg"], d["--card"], d["--chip"]], ["#E7E9EC", "#FFFFFF", "#EEF0F3"]);
  assert.deepEqual([d["--text"], d["--muted"], d["--faint"]], ["#1A1B1F", "#646872", "#7A7D85"]);
  assert.deepEqual([d["--tungsten"], d["--alert"], d["--good"]], ["#B8650A", "#D63B2F", "#1E9E5A"]);
  assert.equal(d["--s1"], "#3b6fd6");
  assert.deepEqual(Object.keys(d).sort(), Object.keys(TOKENS.night).sort());
});

test("scale", () => {
  const s = TOKENS.scale;
  const px = { "--v-hero": 96, "--v-l": 64, "--v-m": 48, "--v-s": 32, "--v-xs": 24, "--t-h1": 30, "--t-title": 18,
    "--t-body": 16, "--t-sub": 14, "--t-cap": 13, "--t-amb-title": 34, "--t-amb-pill": 20, "--gap": 14, "--r-card": 22, "--r-ctl": 14 };
  for (const [k, v] of Object.entries(px)) assert.equal(s[k], `${v}px`, k);
});

const clock = (css) => css.match(/--t-clock:\s*(\d+)px/g).pop().match(/(\d+)/)[1];
test("clock by ui and placement", () => {
  assert.equal(clock(tokenCss("dark", "dashboard", "near")), "30");
  assert.equal(clock(tokenCss("dark", "ambient", "near")), "64");
  assert.equal(clock(tokenCss("dark", "ambient", "far")), "84");
  assert.equal(clock(tokenCss("dark", "dashboard", "far")), "30");
});

test("theme selects the colour set", () => {
  assert.match(tokenCss("dark", "dashboard", "near"), /--bg:\s*#18191C/);
  assert.match(tokenCss("light", "dashboard", "near"), /--bg:\s*#E7E9EC/);
  assert.doesNotMatch(tokenCss("light", "dashboard", "near"), /#18191C/);
});

test("tokenSheet carries the same css", () => {
  const sheet = tokenSheet("light", "ambient", "far");
  const text = sheet.cssText ?? [...sheet.cssRules].map((r) => r.cssText).join("");
  assert.match(text, /--t-clock:\s*84px/);
});

test("fontFace", () => {
  const base = new URL("https://x/ramka/1/cards/ng/fonts/");
  const g = fontFace("geist", base);
  assert.match(g, /@font-face/);
  assert.match(g, /font-family:\s*"Geist"/);
  assert.match(g, /https:\/\/x\/ramka\/1\/cards\/ng\/fonts\/Geist-Variable\.woff2/);
  assert.match(g, /font-weight:\s*100 900/);
  assert.equal(fontFace("system", base), "");
  assert.equal(fontFace("own", base), "");
});
