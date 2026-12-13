import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STYLE } from "./style.js";

// Every class the card gives an svg element by name has a rule: a rule lost in an edit (0.3.1's
// open-space walls) leaves the element drawn without a stroke, which no other test sees.
test("every class the card draws has a rule in the stylesheet", () => {
  const card = readFileSync(new URL("../floorplan-card.js", import.meta.url), "utf8");
  const drawn = [...new Set([...card.matchAll(/class: "([a-z-]+)"/g)].map((m) => m[1]))];
  assert.ok(drawn.includes("open-wall") && drawn.includes("open-wall-mask"), drawn.join());
  const missing = drawn.filter((name) => !new RegExp(`\\.${name}(?![a-z-])`).test(STYLE));
  assert.deepEqual(missing, []);
});

// A halo on svg text is a stroke in the plan's metres (vector-effect does not reach text): its width is an
// attribute scaled by the card (3 px), never a CSS width, which would be read as metres and override it.
test("no text halo has a CSS stroke width", () => {
  for (const name of ["range-name", "sample-label", "client-label"]) {
    const rule = STYLE.match(new RegExp(`\\.${name} \\{[^}]*\\}`))[0];
    assert.ok(!/stroke-width/.test(rule), rule);
  }
  // Any halo (a stroke painted under the fill) the stylesheet declares: its width is the card's, not CSS's.
  const halos = (STYLE.match(/[^{}]+\{[^}]*paint-order: stroke[^}]*\}/g) ?? []).filter((r) => /stroke-width/.test(r));
  assert.deepEqual(halos, []);
});

test("a marker's values keep a halo in the card's background, readable on any map colour", () => {
  const rule = STYLE.match(/\.marker text\.value \{([^}]*)\}/)?.[1] ?? "";
  assert.match(rule, /paint-order: stroke/);
  assert.match(rule, /stroke: var\(--card-background-color/);
});
