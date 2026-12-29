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

// Editorial's cards have no background of their own: a window that takes a card's shows the page through itself.
const seeThrough = (source) => [...source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\$\{[^{}]*\}/g, "").matchAll(/([^{}`]*)\{([^{}]*)\}/g)]
  .filter(([, selector, body]) => /dialog(?!::)/.test(selector) && /background[\w-]*:[^;]*var\(--card(-bg)?\s*[,)]/.test(body)).map(([, selector]) => selector.trim());
test("a window over the page has a surface of its own", () => {
  for (const bad of [".amb dialog { background: var(--card); }", ".amb dialog[open] { color: red; background: var(--card-bg, white) }", ".a dialog, .b { ${X} background: var(--card); }"]) assert.equal(seeThrough(bad).length, 1, bad);
  for (const good of [".amb dialog { background: var(--surface); }", ".tile { background: var(--card); }"]) assert.deepEqual(seeThrough(good), []);
  for (const p of sources) assert.deepEqual(seeThrough(readFileSync(p, "utf8")), [], relative(root, p));
});
