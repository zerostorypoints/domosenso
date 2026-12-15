#!/usr/bin/env node
// The placement check (lib/placement.js) on a plan document, for a skill or a person at a terminal:
//   node components/floorplan/cards/lib/placement-cli.mjs <plan.json> [--floor <floor_id>] [--sensor <device or entity id>]...
// The plan is the document as stored (domosenso/floorplan.json, or the card's `plan`). Without
// --sensor, a placed point counts as an audio sensor when its category is media or it has a height (z).
// One line per sensor, then one per room note:
//   sensor <key> area=<area> role=<speakers|seat|room> wall_m=<m> corner_m=<m> speaker_m=<m|-> seat_m=<m|-> notes=<a,b|->
//   room <area[+area]> note=<code>
// Exit 0 with the lines, 1 with `FAIL <reason>` on stderr.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { floorPlacement } from "./placement.js";

const show = (v) => (v == null ? "-" : String(v));

export function lines(doc, { floor = undefined, sensors = [] } = {}) {
  if (!doc || !Array.isArray(doc.floors)) throw new Error("not a floor plan document");
  const floors = floor === undefined ? doc.floors : doc.floors.filter((f) => String(f.floor_id) === floor);
  if (!floors.length) throw new Error(`no floor ${floor}`);
  const opts = sensors.length ? { isSensor: (p) => sensors.includes(p.device_id ?? p.entity_id) } : {};
  const out = [];
  for (const f of floors) {
    for (const space of floorPlacement(f, opts)) {
      for (const s of space.sensors) {
        out.push(`sensor ${s.key} area=${s.area} role=${s.role} wall_m=${show(s.wall_m)} corner_m=${show(s.corner_m)}`
          + ` speaker_m=${show(s.speaker_m)} seat_m=${show(s.seat_m)} notes=${s.notes.join(",") || "-"}`);
      }
      for (const n of space.notes) out.push(`room ${space.areas.join("+")} note=${n}`);
    }
  }
  return out;
}

function main(argv) {
  const args = { sensors: [] };
  let path = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--floor") args.floor = argv[++i];
    else if (argv[i] === "--sensor") args.sensors.push(argv[++i]);
    else if (!path) path = argv[i];
    else throw new Error(`unexpected argument ${argv[i]}`);
  }
  if (!path) throw new Error("usage: placement-cli.mjs <plan.json> [--floor <floor_id>] [--sensor <id>]...");
  return lines(JSON.parse(readFileSync(path, "utf8")), args);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    for (const line of main(process.argv.slice(2))) console.log(line);
  } catch (err) {
    console.error(`FAIL ${err.message}`);
    process.exit(1);
  }
}
