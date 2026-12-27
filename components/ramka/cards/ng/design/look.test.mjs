// Every page and widget here, and every card of another component that a page hosts, follows the design
// system's rules (look.mjs). KNOWN holds what was there before a rule of the check: it may only shrink.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";
import { lookProblems } from "./look.mjs";

const ng = fileURLToPath(new URL("..", import.meta.url));
const components = join(ng, "../../..");
const js = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => join(dir, f)) : []);
const own = [...js(join(ng, "pages")), ...js(join(ng, "widgets"))];
const names = new Set(own.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/["'`](?:custom:)?([a-z]+(?:-[a-z]+)*-card)["'`]/g)].map((m) => m[1])));
const hosted = readdirSync(components).flatMap((c) => {
  const cards = js(join(components, c, "cards")).filter((f) => names.has(f.split("/").at(-1).slice(0, -3)));
  return cards.length && c !== "ramka" ? [...cards, ...js(join(components, c, "cards/lib"))] : [];
});
const KNOWN = {
  "ramka/cards/ng/pages/ambient-air.js": ["weight .asa-tile .t", "weight .asa-main .t"],
  "ramka/cards/ng/pages/ambient-climate.js": ["weight .asc-room .reading", "weight .asc-out .o-v"],
  "ramka/cards/ng/pages/ambient-plants.js": ["size .asp-tile .big", "size .asp-tile .nm .n", "weight .asp-tile .nm .n"],
  "ramka/cards/ng/pages/ambient-status.js": ["size .amb-shortcuts button", "size .as-title, .as-row", "size .as-machine strong", "weight .as-machine strong", "size .as-machine small, .as-row span"],
  "ramka/cards/ng/pages/controls.js": ["weight .ctrl [data-machine] strong"],
  "ramka/cards/ng/pages/plants.js": ["fill .gbar .band", "fill .gbar .band"],
  "ramka/cards/ng/pages/status.js": ["fill .stile .chip.bad", "size .stile[data-kind=\"dish\"] .sv:not(:has(small))", "size .stile .sv", "weight .stile .sv", "size .stile[data-flow=\"advice\"] .sv", "weight .ss .cells b"],
  "ramka/cards/ng/widgets/co2-bars.js": ["weight :host([data-far]) .ar b"],
  "ramka/cards/ng/widgets/music-now.js": ["weight .tt", "weight .wave .lvl b", "weight :host([data-variant=\"ambient\"]) .wave .lvl b", "weight :host([data-variant=\"ambient\"]) .tt",
    "weight :host([data-form=\"phone\"]) .tt"],
  "ramka/cards/ng/widgets/sky.js": ["weight :host([data-far]) .sk-v", "size :host([data-far]) .sk-hd", "weight :host([data-far]) .sk-hd", "weight :host([data-far]) .sk-v"],
  "ramka/cards/ng/pages/ambient-appliances.js": ["weight .aac[data-words=\"beside\"] .big", "weight .aap[data-orient=\"portrait\"][data-count=\"3\"] .big"],
  "ramka/cards/ng/pages/appliances.js": ["weight .apc .fact b", "odd weight .apc .fact b", "weight .apl:is([data-words=\"under\"], [data-count=\"3\"]) .apc .big"],
  "ramka/cards/ng/pages/climate-trends.js": ["weight .tr-room", "weight .tr-name", "weight .tr-range", "weight .tr-room,.tr-name,.tr-range,.tr-pressure"],
  "ramka/cards/ng/widgets/dishwasher.js": ["odd weight .board .person .count"],
  "ramka/cards/ng/widgets/inside-far.js": ["weight .rh"],
  "floorplan/cards/lib/style.js": ["size .tray h3", "size .layers-label", "size .chip", "size .ring-legend", "size .joined button", "size .cluster-list", "size .tip", "size .map-hint", "size .legend", "size .banner", "size .wifi-disabled", "size .survey", "size .survey-help"],
};

test("the check finds a size, a weight and a fill that are not the system's", () => {
  assert.deepEqual(lookProblems(".a { font-size: 30px; } .b { font-size: var(--v-m); font-weight: 500; } .c { background: color-mix(in oklab, var(--alert) 15%, transparent); }"), ["size .a", "weight .b", "fill .c"]);
  assert.deepEqual(lookProblems(".a { font-size: var(--t-body); } .b { font-size: var(--v-m); font-weight: 300; } .b small { font-size: var(--v-xs); } svg .d { font-size: 13px; }"), []);
});
test("a size taken from the screen or from a property is judged like a token's", () => {
  assert.deepEqual(lookProblems(".hi{font-size:min(5.8cqw,11cqh);font-weight:540} .day{font-size:2cqw;font-weight:680} .none{font-size:6cqh}"), ["weight .hi", "odd weight .day", "weight .none"]);
  assert.deepEqual(lookProblems(".x { --f-sum: max(var(--v-s), 4cqw); } .sum { font-size: var(--f-sum); font-weight: 600; }"), ["weight .sum"]);
  assert.deepEqual(lookProblems(".hi{font-size:min(5.8cqw,11cqh);font-weight:300} .day{font-size:2cqw;font-weight:600} .n{font-size:min(var(--t-scr-name),7cqw)}"), []);
});
test("the cards other components lend to a page are among the checked", () =>
  assert.ok(hosted.some((f) => f.endsWith("energy/cards/energy-now-card.js")), hosted.join("\n")));
for (const file of [...own, ...hosted]) {
  const name = relative(components, file);
  test(`${name} follows the design system`, () => assert.deepEqual(lookProblems(readFileSync(file, "utf8")), KNOWN[name] ?? []));
}
