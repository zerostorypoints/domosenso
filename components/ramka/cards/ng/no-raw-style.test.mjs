import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const files = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? files(p) : [p];
});
const sources = files(root).filter((p) => p.endsWith(".js") && !relative(root, p).startsWith("design" + sep));

// Colours and sizes come from design/tokens.js, so a theme changes tokens only.
const RAW = [[/#[0-9a-fA-F]{3,8}\b/, "hex colour"], [/\brgba?\(/, "rgb("], [/font-size:\s*\d+(\.\d+)?px/, "px font-size"]];
test("no raw colour or px font-size outside design/", () => {
  for (const p of sources) {
    const text = readFileSync(p, "utf8");
    for (const [re, what] of RAW) assert.ok(!re.test(text), `${relative(root, p)}: ${what}`);
  }
});

// A card's background may be a drawing (Editorial's is a thin rule, a gradient): as a colour it is invalid, and what
// it paints is gone without an error. Where a colour is needed, --card-tone is the solid one.
const CARD = /var\(--card(-bg)?\s*[,)]/;
const asColour = (text) => [
  ...(text.match(/color-mix\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g) ?? []).filter((m) => CARD.test(m)),
  ...(text.match(/(?:shadow|border[\w-]*|outline[\w-]*|fill|stroke|color)\s*[:(=]\s*["']?[^;}`"']*var\(--card(-bg)?\s*[,)]/g) ?? []),
];
test("the card's background is only ever a background, never a colour", () => {
  for (const bad of ["color-mix(in srgb, var(--s2) calc(var(--p) * 1%), var(--card-bg))", "outline: 2px solid var(--card-bg)", "box-shadow: 0 0 2px var(--card)",
    "filter: drop-shadow(0 0 2px var(--card-bg))", '<circle fill="var(--card-bg)"/>', "stroke: var(--card-bg, white)"]) assert.equal(asColour(bad).length, 1, bad);
  for (const good of ["background: var(--card-bg)", "background: linear-gradient(color-mix(in srgb, var(--ink) 13%, transparent), transparent), var(--card-bg)",
    "fill: var(--card-tone)", '{ color: "red", bg: "var(--card-bg)" }']) assert.deepEqual(asColour(good), []);
  for (const p of sources) assert.deepEqual(asColour(readFileSync(p, "utf8")), [], relative(root, p));
});

// Editorial's cards have no background of their own: a window that takes a card's shows the page through itself.
const seeThrough = (source) => [...source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\$\{[^{}]*\}/g, "").matchAll(/([^{}`]*)\{([^{}]*)\}/g)]
  .filter(([, selector, body]) => /dialog(?!::)/.test(selector) && /background[\w-]*:[^;]*var\(--card(-bg)?\s*[,)]/.test(body)).map(([, selector]) => selector.trim());
test("a window over the page has a surface of its own", () => {
  for (const bad of [".amb dialog { background: var(--card); }", ".amb dialog[open] { color: red; background: var(--card-bg, white) }", ".a dialog, .b { ${X} background: var(--card); }"]) assert.equal(seeThrough(bad).length, 1, bad);
  for (const good of [".amb dialog { background: var(--surface); }", ".tile { background: var(--card); }"]) assert.deepEqual(seeThrough(good), []);
  for (const p of sources) assert.deepEqual(seeThrough(readFileSync(p, "utf8")), [], relative(root, p));
});
