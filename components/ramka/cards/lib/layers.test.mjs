import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { LAYERS } from "./layers.js";
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("the layers, bottom to top", () => {
  assert.deepEqual(LAYERS, { zoneTitle: 7, music: 9800, musicTabs: 9801, weatherBanner: 9850, noticesTop: 9860, noticesCentre: 9870, timer: 9900, shield: 9998, corners: 9999, noticesAlarm: 10010 });
  const z = Object.values(LAYERS);
  assert.deepEqual(z, [...z].sort((a, b) => a - b));
  assert.equal(new Set(z).size, z.length);
  assert.ok(Object.isFrozen(LAYERS));
});
test("the other cards' literals are the table's", () => {
  for (const [file, literal] of [["lib/hifisync-music.js", "zIndex: '9800'"], ["lib/hifisync-music.js", "zIndex: '9801'"],
    ["weather-banner-card.js", "const LAYER_Z = '9850'"], ["timer-status-card.js", "const LAYER_Z='9900'"],
    ["corner-taps-card.js", 'zIndex: "9998"'], ["corner-taps-card.js", 'zIndex: "9999"'], ["corner-taps-card.js", 'zIndex: "7"']]) assert.ok(read(file).includes(literal), `${file}: ${literal}`);
});
