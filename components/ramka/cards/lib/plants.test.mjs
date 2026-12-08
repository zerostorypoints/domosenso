import { test } from "node:test";
import assert from "node:assert/strict";
import { plantPages, pageRows, readPlant, plantRows } from "./plants.js";

const tr = (key, vars) => (vars?.count != null ? `${key}:${vars.count}` : key);
const st = (state, attributes = {}) => ({ state, attributes });

test("pages: tiles of per_page, then list pages above four plants with the rows shared evenly", () => {
  assert.deepEqual(plantPages(15, 6), { per: 6, tilePages: 3, listPages: 3, pages: 6, listRows: 5 });
  assert.deepEqual(plantPages(4, 6), { per: 6, tilePages: 1, listPages: 0, pages: 1, listRows: 0 });
  assert.equal(plantPages(8, 6, { list: false }).pages, 2);
  const rows = Array.from({ length: 8 }, (_, i) => i);
  const layout = plantPages(8, 6);
  assert.deepEqual(pageRows(rows, 1, layout), { list: false, shown: [6, 7] });
  assert.deepEqual(pageRows(rows, 3, layout), { list: true, shown: [4, 5, 6, 7] });
});

test("a plant: water under its band, hydroculture on light only, no reading last", () => {
  const hass = { language: "en", states: {
    "plant.dry": st("ok", { moisture: 9, conductivity: 800, brightness: 900 }),
    "plant.hydro": st("ok", { brightness: 300 }),
    "plant.none": st("ok", {}),
  } };
  const config = { plants: [{ entity: "plant.none" }, { entity: "plant.hydro", medium: "hydroculture" }, { entity: "plant.dry" }] };
  assert.equal(readPlant(hass, config, config.plants[2], tr).text, "card.plants.water");
  const hydro = readPlant(hass, config, config.plants[1], tr);
  assert.equal(hydro.hydro, true);
  assert.equal(hydro.text, "card.plants.moreLight");
  assert.deepEqual(plantRows(hass, config, tr).map((x) => x.p.entity), ["plant.dry", "plant.hydro", "plant.none"]);
});
