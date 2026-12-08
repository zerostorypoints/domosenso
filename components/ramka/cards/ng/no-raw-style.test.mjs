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
