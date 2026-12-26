// The harness's machines alone: ?appliances=<scene>[:<kind>][,...]&motion=full|calm|still&theme=dark|light
// &height=<px> (a machine's; else the page's) &fps (frames a second in the corner). A scene is one of
// appliance-motion.js's, or error-open; its kind is the one that has it (spray: dishwasher, dry: dryer, else washer).
import { mountMachine } from "../widgets/appliance.js";
import { tokenSheet } from "../design/tokens.js";

const KIND = { spray: "dishwasher", mist: "dishwasher", dry: "dryer", cool: "dryer", anticrease: "dryer" };
const STANDING = ["off", "offline", "ready", "delayed", "done", "error", "paused"];

export function machineOf(scene, kind = KIND[scene] ?? "washer", phase) {
  const soon = (min) => new Date(Date.now() + min * 60000);
  const m = { entity: `sensor.appliances_${kind}`, id: kind, kind, name: kind, state: "running", phase: phase ?? null,
    since: soon(-30), ends: soon(47), starts: null, finished: null, door: "closed", contact: null, remote: null, controls: null };
  if (STANDING.includes(scene)) return { ...m, state: scene, starts: scene === "delayed" ? soon(150) : null };
  if (scene === "error-open") return { ...m, state: "error", door: "open" };
  if (scene === "mist") return { ...m, phase: "dry" };
  if (scene === "open") return { ...m, state: "done", door: "open" };
  if (scene === "anticrease") return { ...m, state: "done", phase: scene };
  return ["run", "spray"].includes(scene) ? m : { ...m, phase: scene };
}

export function showAppliances(q) {
  const row = document.createElement("div"), height = Number(q.get("height")) || 0;
  const style = document.createElement("style");
  style.textContent = `${tokenSheet(q.get("theme") === "light" ? "light" : "dark", "dashboard", "near").cssText.replace(":host", ":root")}
    body { background: var(--bg); }
    .row { display: flex; gap: var(--gap); padding: var(--gap); box-sizing: border-box; height: 100vh; align-items: flex-start; flex-wrap: wrap; }
    .cell { flex: 1 1 0; height: ${height ? `${height}px` : "100%"}; background: var(--card-bg); border-radius: var(--r-card); overflow: hidden; }
    output { position: fixed; right: 8px; top: 8px; color: var(--text); font: var(--t-sub) monospace; }`;
  document.head.append(style);
  document.querySelector("ramka-app")?.remove();
  row.className = "row"; document.body.append(row);
  const machines = q.get("appliances").split(",").map((entry) => {
    const [scene, kind] = entry.split(":"), cell = document.createElement("div");
    cell.className = "cell"; row.append(cell);
    return mountMachine(cell, { machine: machineOf(scene, kind), motion: q.get("motion") || "full", size: "page", asleep: false });
  });
  if (q.has("fps")) {
    const out = document.createElement("output"); document.body.append(out);
    let n = 0, from = performance.now();
    const count = (now) => { n++; if (now - from >= 1000) { out.textContent = `${Math.round(n * 1000 / (now - from))} fps`; n = 0; from = now; } requestAnimationFrame(count); };
    requestAnimationFrame(count);
  }
  return machines;
}
