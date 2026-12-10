import test from "node:test";
import assert from "node:assert/strict";
import { TOKENS, FAR_AMBIENT, FAR_LARGE, TEMP_TINT, SKY, LOOKS, LOOK_IDS, DEFAULT_LOOK, resolveLook, lookOf, lookTokens, tokenCss, tokenSheet, fontFace } from "./tokens.js";

test("night colours (sharp)", () => {
  const n = TOKENS.night;
  assert.equal(n["--bg"], "#0E0F11");
  assert.equal(n["--card-bg"], "#1A1B1F");
  assert.equal(n["--card-edge"], "rgba(255,255,255,.07)");
  assert.deepEqual([n["--text"], n["--muted"]], ["#F4F3EF", "#B3B5BC"]);
  assert.deepEqual([n["--tungsten"], n["--alert"]], ["#FFB25B", "#FF6B5F"]);
});

test("day colours (sharp)", () => {
  const d = TOKENS.day;
  assert.deepEqual([d["--bg"], d["--card-bg"], d["--card-edge"]], ["#EEF0F2", "#FFFFFF", "rgba(0,0,0,.06)"]);
  assert.deepEqual(Object.keys(d).sort(), Object.keys(TOKENS.night).sort());
});

test("editorial and warm", () => {
  const e = LOOKS.editorial;
  assert.equal(e.night["--bg"], "#101113");
  assert.match(e.night["--card-bg"], /transparent$/);
  assert.equal(e.night["--card-edge"], "transparent");
  assert.ok(e.night["--surface"].startsWith("#"), "sheets and controls keep a surface");
  assert.equal(e.day["--bg"], "#F4F3EF");
  const w = LOOKS.warm.night;
  assert.deepEqual([w["--bg"], w["--card-bg"], w["--card-edge"], w["--text"], w["--muted"]],
    ["#14110E", "#211C17", "rgba(255,230,200,.08)", "#F3EDE4", "#BDB2A3"]);
});

// WCAG relative luminance and contrast of two #RRGGBB colours.
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("every look and theme: the same keys, coral and amber, muted text readable on its card", () => {
  const keys = Object.keys(LOOKS.sharp.night).sort();
  for (const look of LOOK_IDS) {
    for (const theme of ["night", "day"]) {
      const set = LOOKS[look][theme];
      const name = `${look}/${theme}`;
      assert.deepEqual(Object.keys(set).filter((k) => k !== "--gap" && k !== "--r-grid").sort(), keys, name);
      for (const k of ["--alert", "--tungsten", "--muted", "--text", "--bg", "--surface", "--card-tone", "--seg-selected-bg", "--seg-selected-fg", "--chip-chosen-fg"]) {
        assert.match(set[k], /^#[0-9A-F]{6}$/, `${name} ${k}`);
      }
      // The card a note sits on: the card's own colour, or the ground where the card has none.
      const card = set["--card-bg"].startsWith("#") ? set["--card-bg"] : set["--bg"];
      for (const [what, under] of [["card", card], ["bg", set["--bg"]], ["surface", set["--surface"]]]) {
        const r = contrast(set["--muted"], under);
        assert.ok(r >= 4.5, `${name}: muted on ${what} ${r.toFixed(2)}:1`);
      }
      assert.ok(contrast(set["--seg-selected-fg"], set["--seg-selected-bg"]) >= 7, `${name}: the chosen segment`);
      // The chosen segment is the bright one at night and the dark one by day: always the strong end.
      assert.ok(contrast(set["--seg-selected-bg"], set["--surface"]) >= 7, `${name}: chosen segment against its card`);
      const css = tokenCss(theme === "day" ? "light" : "dark", "dashboard", "near", "geist", look);
      assert.ok(css.includes(`--bg: ${set["--bg"]};`), name);
      assert.match(css, /--shadow-card: [^;]*inset 0 0 0 1px/);
    }
  }
});

test("look: an unknown or missing value is sharp", () => {
  assert.equal(DEFAULT_LOOK, "sharp");
  assert.equal(lookOf(undefined), "sharp");
  assert.equal(lookOf("neon"), "sharp");
  assert.equal(lookTokens("editorial", "dark")["--r-grid"], "0");
  assert.equal(lookTokens("sharp", "dark")["--r-grid"], undefined);
  assert.equal(lookOf("warm"), "warm");
  assert.equal(lookTokens(undefined, "dark")["--bg"], LOOKS.sharp.night["--bg"]);
  assert.equal(lookTokens("editorial", "dark")["--card"], lookTokens("editorial", "dark")["--card-bg"]);
  assert.match(tokenCss("dark", "dashboard", "near", "geist", "editorial"), /--gap: 22px;[^]*$/);
  assert.equal([...tokenCss("dark", "dashboard", "near", "geist", "editorial").matchAll(/--gap: (\d+)px/g)].pop()[1], "22");
});

test("scale", () => {
  const s = TOKENS.scale;
  const px = { "--v-hero": 96, "--v-l": 64, "--v-m": 48, "--v-s": 32, "--v-xs": 24, "--t-h1": 30, "--t-title": 18,
    "--t-body": 16, "--t-sub": 14, "--t-cap": 13, "--t-amb-title": 34, "--t-amb-pill": 20, "--gap": 14, "--r-card": 22, "--r-ctl": 14 };
  for (const [k, v] of Object.entries(px)) assert.equal(s[k], `${v}px`, k);
});

const clock = (css) => css.match(/--t-clock:\s*(\d+)px/g).pop().match(/(\d+)/)[1];
test("clock by ui and placement", () => {
  assert.equal(clock(tokenCss("dark", "dashboard", "near", "geist", "sharp")), "30");
  assert.equal(clock(tokenCss("dark", "ambient", "near")), "52");
  assert.equal(clock(tokenCss("dark", "ambient", "far")), "64");
  assert.equal(clock(tokenCss("dark", "dashboard", "far")), "30");
});

test("theme selects the colour set", () => {
  assert.match(tokenCss("dark", "dashboard", "near", "geist", "sharp"), /--bg:\s*#0E0F11/);
  assert.match(tokenCss("light", "dashboard", "near", "geist", "sharp"), /--bg:\s*#EEF0F2/);
  assert.doesNotMatch(tokenCss("light", "dashboard", "near", "geist", "sharp"), /#0E0F11/);
});

test("card, photo and overlay tokens per theme", () => {
  for (const set of [lookTokens("sharp", "dark"), lookTokens("sharp", "light")]) {
    for (const k of ["--shadow-card", "--on-photo", "--scrim", "--backdrop", "--shadow-pop"]) assert.ok(set[k], k);
  }
  assert.match(tokenCss("dark", "dashboard", "near", "geist", "sharp"), /--shadow-card:\s*0 1px 2px rgba\(0,0,0/);
  assert.match(tokenCss("light", "dashboard", "near", "geist", "sharp"), /--shadow-card:\s*0 1px 2px rgba\(20,22,30/);
});

test("the font setting picks the stack", () => {
  assert.match(tokenCss("dark", "dashboard", "near", "geist", "sharp"), /--font:\s*"Geist"/);
  assert.match(tokenCss("dark", "dashboard", "near", "geist"), /--font:\s*"Geist"/);
  assert.match(tokenCss("dark", "dashboard", "near", "system"), /--font:\s*system-ui, -apple-system/);
  assert.match(tokenCss("dark", "dashboard", "near", "own"), /--font:\s*var\(--ramka-own-font/);
  assert.match(tokenCss("dark", "dashboard", "near", ""), /--font:\s*"Geist"/);
});

test("tokenSheet carries the same css", () => {
  const sheet = tokenSheet("light", "ambient", "far");
  const text = sheet.cssText ?? [...sheet.cssRules].map((r) => r.cssText).join("");
  assert.match(text, /--t-clock:\s*64px/);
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

test("resolveLook: the first value naming a look wins, else sharp", () => {
  assert.equal(resolveLook("warm", "editorial", "sharp"), "warm");
  assert.equal(resolveLook(null, "editorial", "warm"), "editorial");
  assert.equal(resolveLook("neon", "", "warm"), "warm");
  assert.equal(resolveLook(null, "", undefined), "sharp");
});

test("Ambient across the room: larger notes, labels and secondary values; near, hand and the Dashboard unchanged", () => {
  const px = (css, k) => Number(css.match(new RegExp(`${k}:\\s*([\\d.]+)px;(?![^]*${k}:)`))?.[1]);
  const base = (k) => parseFloat(TOKENS.scale[k]);
  const far = tokenCss("dark", "ambient", "far");
  const ratio = (k) => px(far, k) / base(k);
  for (const k of ["--t-sub", "--t-cap"]) assert.ok(ratio(k) >= 1.3 && ratio(k) <= 1.4, `${k} ${ratio(k)}`);
  assert.ok(ratio("--t-body") >= 1.2 && ratio("--t-body") <= 1.3);
  assert.ok(ratio("--t-title") >= 1.15 && ratio("--t-title") <= 1.25);
  for (const k of ["--v-s", "--v-xs"]) assert.ok(ratio(k) >= 1.2 && ratio(k) <= 1.3, `${k} ${ratio(k)}`);
  assert.deepEqual(Object.keys(FAR_AMBIENT).sort(), ["--t-body", "--t-cap", "--t-sub", "--t-title", "--v-s", "--v-xs"]);
  // the hero value stays (the overview takes its own, FAR_LARGE)
  assert.equal(px(far, "--v-hero"), base("--v-hero"));
  for (const [ui, place] of [["ambient", "near"], ["ambient", "hand"], ["dashboard", "far"], ["dashboard", "near"]]) {
    const css = tokenCss("dark", ui, place);
    for (const k of Object.keys(FAR_AMBIENT)) assert.equal(px(css, k), base(k), `${ui}/${place} ${k}`);
  }
});

test("across the room, the overview's cards and the header take FAR_LARGE; nothing else does", () => {
  const px = (css, k) => Number(css.match(new RegExp(`${k}:\\s*([\\d.]+)px;(?![^]*${k}:)`))?.[1]);
  const far = tokenCss("dark", "ambient", "far");
  assert.ok(px(far, "--v-hero-far") >= 150 && px(far, "--v-hero-far") <= 170);
  assert.ok(px(far, "--v-out-far") >= 56 && px(far, "--v-out-far") <= 64);
  assert.ok(px(far, "--v-co2-far") >= 72 && px(far, "--v-co2-far") <= 88);
  assert.ok(px(far, "--t-title-far") >= 26);
  assert.ok(px(far, "--t-label-far") >= 24);
  assert.ok(px(far, "--t-main-far") >= 30);
  assert.ok(px(far, "--t-amb-title") >= 40);
  assert.equal(px(far, "--t-clock"), 64);
  for (const [ui, place] of [["ambient", "near"], ["ambient", "hand"], ["dashboard", "far"], ["dashboard", "near"]]) {
    const css = tokenCss("dark", ui, place);
    for (const k of Object.keys(FAR_LARGE)) {
      if (k in TOKENS.scale) assert.equal(px(css, k), parseFloat(TOKENS.scale[k]), `${ui}/${place} ${k}`);
      else assert.ok(!css.includes(`${k}:`), `${ui}/${place} ${k}`);
    }
  }
});

test("Ambient's screens: read from a distance across the room, slightly smaller near the sofa", () => {
  const px = (css, k) => Number(css.match(new RegExp(`${k}:\\s*([\\d.]+)px;(?![^]*${k}:)`))?.[1]);
  const far = tokenCss("dark", "ambient", "far");
  const near = tokenCss("dark", "ambient", "near");
  assert.ok(px(far, "--v-scr-temp") >= 78 && px(far, "--v-scr-temp") <= 88);
  assert.ok(px(far, "--t-scr-name") >= 24);
  assert.ok(px(far, "--t-scr-line") >= 24);
  assert.ok(px(far, "--t-scr-time") >= 32);
  assert.ok(px(far, "--t-scr-event") >= 40);
  // The Air screen of one room: its CO₂ at hero size.
  assert.ok(px(far, "--v-scr-hero") >= 132);
  for (const k of ["--v-scr-hero", "--v-scr-temp", "--t-scr-name", "--t-scr-line", "--t-scr-time", "--t-scr-event", "--t-scr-big", "--t-scr-cap"]) {
    assert.ok(px(near, k) < px(far, k) && px(near, k) >= px(far, k) * 0.7, `${k} near ${px(near, k)} far ${px(far, k)}`);
  }
});

test("the temperature tint: cool, neutral and a soft clay warm, apart from tungsten and coral; deeper by day", () => {
  assert.deepEqual(TEMP_TINT.night, { "--temp-cool": "#7EA4F0", "--temp-neutral": "#D4D1C8", "--temp-warm": "#E7A982" });
  assert.deepEqual(Object.keys(TEMP_TINT.day).sort(), Object.keys(TEMP_TINT.night).sort());
  for (const look of LOOK_IDS) {
    const n = LOOKS[look].night;
    assert.notEqual(TEMP_TINT.night["--temp-warm"], n["--tungsten"]);
    assert.notEqual(TEMP_TINT.night["--temp-warm"], n["--alert"]);
  }
  assert.match(tokenCss("dark", "ambient", "far"), /--temp-warm: #E7A982;/);
  assert.match(tokenCss("light", "ambient", "far"), /--temp-warm: #C47A4E;/);
});

test("the skies: one per condition and time of day, white text on each, in every theme", () => {
  for (const k of ["clear-day", "clear-night", "cloudy-day", "cloudy-night", "rain", "snow", "fog", "dusk"]) {
    assert.match(SKY[`--sky-${k}`], /linear-gradient\(/, k);
  }
  assert.equal(SKY["--on-sky"], "#FFFFFF");
  for (const theme of ["dark", "light"]) assert.ok(tokenCss(theme, "dashboard", "near").includes("--sky-fog:"), theme);
});

test("the Climate screen across the room: nothing under 22 px, a room never under 48 px", () => {
  const px = (css, k) => Number(css.match(new RegExp(`${k}:\\s*([\\d.]+)px;(?![^]*${k}:)`))?.[1]);
  const far = tokenCss("dark", "ambient", "far");
  const near = tokenCss("dark", "ambient", "near");
  assert.equal(px(far, "--t-scr-min"), 22);
  assert.equal(px(far, "--v-scr-min"), 48);
  assert.ok(px(far, "--v-scr-solo") >= 180);
  for (const k of ["--v-scr-out", "--v-scr-solo", "--v-scr-min", "--t-scr-cond", "--t-scr-min", "--h-scr-curve", "--t-scr-room"]) {
    assert.ok(px(near, k) < px(far, k), k);
  }
  for (const k of ["--v-in-far", "--v-sky-far", "--v-air-far", "--t-note-far"]) assert.ok(px(far, k) >= 22, k);
});

test("the header: the clock's weight 500 in both modes, Ambient's row and gaps", () => {
  assert.equal(TOKENS.scale["--w-clock"], "500");
  assert.ok(parseFloat(TOKENS.scale["--h-amb-head"]) < 88);
  assert.ok(parseFloat(TOKENS.scale["--gap-amb-head"]) > 14);
  assert.equal(TOKENS.scale["--h-amb-ctl"], undefined);
});

// The wall tablet's notes: one inset per mode for the header and the page's edges, a smaller clock
// with room under the header, and an alert pill that reads from across the room without growing
// past the clock's capitals.
const pxOf = (css, k) => Number(css.match(new RegExp(`${k}:\\s*([\\d.]+)px;(?![^]*${k}:)`))?.[1]);
test("the header: one inset per mode, the clock's row and the room under it", () => {
  assert.equal(TOKENS.scale["--inset-amb"], "24px");
  assert.equal(TOKENS.scale["--inset-dash"], "16px");
  for (const place of ["near", "far"]) {
    const css = tokenCss("dark", "ambient", place);
    assert.ok(pxOf(css, "--gap-amb-below") >= 20, `${place} gap under the header`);
    // The row is as tall as the clock's line (line-height 1), so the clock never spills into the body.
    assert.equal(pxOf(css, "--h-amb-head"), pxOf(css, "--t-clock"), `${place} row`);
    assert.ok(pxOf(css, "--inset-amb") === 24, `${place} inset unchanged by placement`);
  }
});

test("Ambient's alert pill: 26 to 28 px, no taller than the clock's capitals", () => {
  for (const place of ["near", "far"]) {
    const css = tokenCss("dark", "ambient", place);
    const t = pxOf(css, "--t-amb-alert"), h = pxOf(css, "--h-amb-alert"), clockPx = pxOf(css, "--t-clock");
    assert.ok(t >= 26 && t <= 28, `${place} alert type ${t}`);
    // Geist's capitals are 0.7 em: the pill stays within the clock's cap height (+2 px of rounding).
    assert.ok(h <= Math.round(0.7 * clockPx) + 2, `${place} pill ${h} vs clock ${clockPx}`);
    assert.ok(h >= t + 8, `${place} pill room around its text`);
  }
  for (const look of LOOK_IDS) for (const theme of ["dark", "light"]) {
    const t = lookTokens(look, theme);
    assert.ok(contrast(t["--on-alert"], t["--alert"]) >= 4.5, `${look} ${theme} --on-alert on coral: ${contrast(t["--on-alert"], t["--alert"]).toFixed(2)}`);
  }
});

import { TOKENS as T2, FAR_LARGE as FL2 } from "./tokens.js";
test("photo captions and the room's level are large", () => {
  assert.equal(T2.scale["--t-cap-title"], "30px");
  assert.equal(FL2["--t-cap-title"], "38px");
  assert.equal(T2.scale["--t-cap-date"], "24px");
  assert.equal(FL2["--v-db-amb"], "64px");
  assert.equal(FL2["--t-db-unit-amb"], "26px");
  assert.equal(T2.scale["--v-db-amb"], "32px");
  assert.equal(T2.scale["--v-db"], "28px");
  assert.ok(parseInt(T2.scale["--t-db-unit"]) >= 20);
});

test("the exceedance fill's opacity is a token of every look, night and day", () => {
  for (const look of LOOK_IDS) for (const theme of ["night", "day"]) {
    const o = Number(LOOKS[look][theme]["--exceed-fill-opacity"]);
    assert.ok(o >= 0.3 && o <= 0.45, `${look} ${theme}: ${o}`);
  }
});
