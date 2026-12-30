// One machine as a still picture, for a tile (widgets/appliance-tile.js): the same layers as the moving one
// (widgets/appliance.js) as they are when nothing turns, without its loop, its canvases and its digits. The picture
// stays as it is while the state's look does, and a new one takes over only when it can be drawn. The caller writes name and state, which are there without it too.
import { GEOMETRY } from "../art/appliances/geometry.js";
import { HEAP, blows, filled, frameAt, grown, isOpen, loaded, newFrame, isLit, sceneOf, toneOf } from "../design/appliance-motion.js";
import { applianceCss } from "../design/tokens.js";
import { kindOf } from "./appliance-kinds.js";
import { plainPicture } from "./appliance-plain.js";
import { PLACES, PRINTER_CSS, cutOf, headAt, liftOf } from "./appliance-printer.js";
import { AIR_CSS, FOOD_CSS, PATCHES, TV_HIGH, pictureUrl, middleOf, screenCss, cupSteam, spoutBox } from "./appliance.js";
import { KITCHEN_CSS, bubblesHtml, embersHtml, steamHtml, tankEmberHtml } from "./appliance-kitchen.js";

const CSS = `
:host { ${applianceCss()} display: block; position: relative; width: 100%; height: 100%; container-type: size; pointer-events: none; }
img, i { position: absolute; display: block; margin: 0; }
/* The clear margin of the picture hangs over the sides, as in the moving one. */
.frame { --high: min(100cqh, 150cqw); position: absolute; left: 50%; bottom: calc(50cqh - var(--high) * (1 - var(--mid, .5))); height: var(--high); aspect-ratio: 880 / 1100; transform: translateX(-50%); }
.frame::before { content: ""; position: absolute; left: 7%; width: 86%; bottom: 1.6%; height: 6%; background: var(--app-floor); }
.frame[data-slim]::before { left: 19%; width: 62%; }
.frame[data-wall]::before { display: none; }
.plume { left: 4%; width: 92%; top: 38.4%; height: 60%; background: var(--app-air); }
/* Nothing is seen before the machine's own picture: else its drum would hang in the air. */
.frame:not([data-there]) { visibility: hidden; }
/* The door needs room to its left: the machine steps back for it, unless the place is wide enough for both (slotOf). */
.frame[data-open] { transform: translateX(-33%) scale(.62); transform-origin: 50% calc(var(--mid, .5) * 100%); }
@container (min-aspect-ratio: 112 / 100) { .frame[data-open] { transform: translateX(-22.3%); } }
.body, .in { left: 0; top: 0; width: 100%; height: 100%; }
.open { left: -50%; top: 0; width: 150%; height: 100%; }
.hole { position: absolute; overflow: hidden; background: var(--app-hole); }
.round { border-radius: 50%; }
/* Seen closer: the element is as large as the machine's telling part (partOf), the picture as much larger. */
:host([data-part]) { overflow: hidden; border-radius: var(--round); }
:host([data-part]) .frame { left: var(--fl); top: var(--ft); bottom: auto; width: var(--fw); height: var(--fh); aspect-ratio: auto; transform: none; }
:host([data-part]) .frame::before { display: none; }
/* A round part ends by itself; a square one would end in a line under the picture. */
:host([data-part="square"]) { --end: linear-gradient(to bottom, black 58%, transparent 96%); -webkit-mask-image: var(--end); mask-image: var(--end); }
.in[data-square] { height: auto; aspect-ratio: 1; top: 50%; transform: translateY(-50%); }
${FOOD_CSS}.food img { width: 100%; height: 100%; }
${PRINTER_CSS}${KITCHEN_CSS}.bubble { transform: scale(var(--size)); }
.standby { background: var(--app-standby); }
.lamp { mix-blend-mode: overlay; left: 0; top: 0; width: 100%; height: 100%; background: var(--app-lamp); }
.lamp[data-warm] { background: var(--app-lamp-warm); }
.shade { left: 0; top: 0; width: 100%; height: 100%; background: var(--app-shade); }
.frame[data-scene="offline"] { filter: grayscale(1) contrast(.75); opacity: .82; }
`;
const TONES = ["water", "heat", "alert", "light", "on", "lamp", "lamp-warm"].map((t) => `.light[data-tone="${t}"] { background: var(--app-glow-${t}); box-shadow: var(--app-halo-${t}); }`).join("\n") + AIR_CSS + `\n${screenCss(TV_HIGH)}`;

// What tells the kind from afar, as fractions of its closed picture: x, y, width, height.
export function partOf(of) {
  const { picture, rim } = kindOf(of), geo = GEOMETRY[`${picture}-closed`], aspect = geo.w / geo.h;
  if (geo.part) return geo.part;
  if (geo.glass) { const r = geo.glass.r * rim; return [geo.glass.cx - r, geo.glass.cy - r * aspect, r * 2, r * 2 * aspect]; }
  const [x, y, w, h] = geo.window, more = w * (rim - 1) / 2;
  return [x - more, y - more * aspect, w + more * 2, h + more * 2 * aspect];
}

// How wide a place is, by its height, in which a machine is as large with its door open as one that is shut.
const SHUT = .74, AJAR = 1.14;
export const slotOf = (m) => (m.door === "open" && GEOMETRY[`${kindOf(m).picture}-open`] ? AJAR : SHUT);

const pct = (v) => `${+(v * 100).toFixed(2)}%`;
const box = (x, y, w, h) => `left:${pct(x)};top:${pct(y)};width:${pct(w)};height:${pct(h)}`;
const img = (name, classes, more = "") => `<img src="${pictureUrl(name)}" class="${classes}" alt="" draggable="false" decoding="sync" ${more}>`;

function html(machine, scene) {
  const { picture, inside, load, food } = kindOf(machine), geo = GEOMETRY[`${picture}-closed`], round = !!geo.glass, aspect = geo.w / geo.h;
  const at = round ? [geo.glass.cx - geo.glass.r, geo.glass.cy - geo.glass.r * aspect, geo.glass.r * 2, geo.glass.r * 2 * aspect] : geo.window;
  const f = frameAt(scene, 0, "still", newFrame()), size = HEAP.size / 2, l = f.laundry;
  if (geo.wall) {
    const on = blows(scene), tone = toneOf(scene);
    return `<div class="frame" data-wall>${on ? `<i class="plume" data-tone="${tone}"></i>` : ""}${img(`${picture}-${on ? "open" : "closed"}`, "body")}`
      + `<i class="light" data-tone="${tone}" style="${box(...at)};opacity:${+f.glow.toFixed(2)}"></i>${isLit(machine) ? `<i class="standby" style="${box(...geo.display)}"></i>` : ""}</div>`;
  }
  if (geo.screen) {
    const on = scene === "screen";
    return `<div class="frame" data-screen>${on ? '<i class="wall"></i>' : ""}<div class="screen" style="${box(...at)}">${on ? `<div class="scene">${PATCHES.map((p) => `<i class="patch" data-tone="${p}"></i>`).join("")}</div>` : ""}<i class="sheen"></i></div>${img(`${picture}-closed`, "body")}</div>`;
  }
  const steam = (from, at) => (f.steam ? `<div class="steam" data-from="${from}" style="${box(...at)};opacity:${f.steam}">${steamHtml()}</div>` : "");
  const lamp = (more = "") => `<i class="light${more}" data-tone="${toneOf(scene)}" style="${box(...at)};opacity:${+f.glow.toFixed(2)}"></i>`, display = isLit(machine) ? `<i class="standby" style="${box(...(geo.display ?? []))}"></i>` : "";
  if (geo.pot) return `<div class="frame" data-wall>${img(`${picture}-closed`, "body")}${lamp(" round")}${loaded(machine) ? img("hob-pot", "", `style="${box(...geo.pot)}"`) : ""}${steam("pot", geo.pot)}${display}</div>`;
  if (geo.cup) return `<div class="frame">${img(`${picture}-closed`, "body")}${lamp(" soft")}${loaded(machine) ? img("coffee-cup", "", `style="${box(...geo.cup)}"`) : ""}${steam("cup", cupSteam(geo))}${display}</div>`;
  if (geo.shut) return `<div class="frame">${img(`${picture}-closed`, "body")}${lamp()}${display}</div>`;
  if (geo.store) return `<div class="frame"><div class="hole" style="${box(...at)}">${machine.level > 0 ? `<div class="charge" style="height:${machine.level}%"></div>` : ""}</div>${img(`${picture}-closed`, "body")}${display}</div>`;
  if (geo.mat) return `<div class="frame" data-wall>${img(`${picture}-closed`, "body")}${lamp(" soft")}${f.ember ? `<div class="embers cable">${img("floor-heating-glow", "in")}</div>` : ""}${display}</div>`;
  if (picture === "water-heater") {
    const hole = img("water-heater-inside", "in") + (filled(machine) ? '<div class="water tank"></div>' : "") + (f.ember ? `<div class="embers">${tankEmberHtml()}</div>` : "");
    return `<div class="frame"><div class="hole" style="${box(...at)}">${hole}<i class="shade" style="opacity:${+f.dim.toFixed(2)}"></i></div>${img(`${picture}-closed`, "body")}${lamp()}${display}</div>`;
  }
  if (picture === "printer") {
    const at = (p) => Object.entries(PLACES[p]).map(([k, v]) => `${k}:${v}`).join(";");
    const hole = `${img("printer-inside", "chamber")}<div class="lift" style="transform:${liftOf(machine)}">${img("printer-bed", "", `style="${at("bed")}"`)}${grown(machine).print ? img("printer-print", "", `style="${at("print")};clip-path:${cutOf(machine)}"`) : ""}</div>`
      + img("printer-head", "", `style="${at("head")};transform:${headAt(f.head)}"`);
    return `<div class="frame"><div class="hole" style="${box(...geo.window)}">${hole}<i class="shade" style="opacity:${+f.dim.toFixed(2)}"></i></div>${img(`${picture}-closed`, "body")}${lamp()}${display}</div>`;
  }
  if (picture === "oven" || picture === "kettle") {
    const full = loaded(machine), hole = picture === "oven" ? img("oven-inside", "oven-in") + (full ? img("oven-dish", "dish") : "") + (f.ember ? `<div class="embers">${embersHtml()}</div>` : "")
      : img("kettle-inside", "bowl") + (full ? `<div class="water">${f.steam ? `<div class="bubbles">${bubblesHtml()}</div>` : ""}</div>` : "");
    return `<div class="frame"><div class="hole" style="${box(...at)}">${hole}<i class="shade" style="opacity:${+f.dim.toFixed(2)}"></i></div>${img(`${picture}-closed`, "body")}${lamp()}${geo.spout ? steam("spout", spoutBox(geo)) : ""}${display}</div>`;
  }
  const heap = food ? (loaded(machine) ? `<div class="food">${img(food, "")}</div>` : "") : load && loaded(machine) ? img(load, "", `style="${box(.5 - size / 2 + l.x / 2, .5 - size / 2 + l.y / 2, size, size)}"`) : "";
  const open = isOpen(machine) && GEOMETRY[`${picture}-open`];
  return `<div class="frame"><div class="hole${round ? " round" : ""}" style="${box(...at)}">${inside.map((n) => (food ? img(n, "bowl") : img(n, "in", round ? "" : "data-square"))).join("")}${heap}<i class="shade" style="opacity:${+f.dim.toFixed(2)}"></i>${["spray", "mist"].includes(scene) ? `<i class="lamp"${scene === "mist" ? " data-warm" : ""}></i>` : ""}</div>`
    + `${open ? img(`${picture}-open`, "open") : img(`${picture}-closed`, "body")}<i class="light${round ? " round" : ""}" data-tone="${toneOf(scene)}" style="${box(...at)};opacity:${+f.glow.toFixed(2)}"></i>${geo.display && isLit(machine) && !open ? `<i class="standby" style="${box(...geo.display)}"></i>` : ""}</div>`;
}

export function stillPicture(host, machine) {
  if (!kindOf(machine).picture) return plainPicture(host, machine);
  const el = document.createElement("div"), root = el.attachShadow({ mode: "open" });
  el.setAttribute("aria-hidden", "true");
  root.innerHTML = `<style>${CSS}\n${TONES}</style>`;
  host.append(el);
  let shown = null, last = null, failed = false, noOpen = false;
  // A machine without its own picture would leave its drum hanging in the air, and the one before it tells what is no longer
  // so; another part may be missing.
  root.addEventListener("error", (e) => {
    failed ||= root.lastElementChild.contains(e.target);
    if (!e.target.matches?.(".body, .open")) e.target.remove?.();
    // Without the picture of its open door the closed one stands in, as in the moving one.
    else if (e.target.matches(".open") && root.lastElementChild.contains(e.target)) { root.lastElementChild.remove(); noOpen = true; update(last); }
    else if (root.lastElementChild.contains(e.target)) for (const f of root.querySelectorAll(".frame")) f.remove();
    else e.target.closest(".frame").remove();
  }, true);
  // The network was away: once more when somebody looks again, not with every reading.
  const again = () => { if ((failed || noOpen) && !document.hidden) { noOpen = false; shown = null; update(last); } };
  document.addEventListener("visibilitychange", again);
  function update(machine) {
    last = machine;
    noOpen &&= isOpen(machine);
    const m = noOpen ? { ...machine, door: null } : machine;
    const scene = sceneOf(m), look = [m.kind, m.type, scene, loaded(m), isOpen(m), isLit(m), m.level, m.print?.percent].join();
    if (look === shown) return;
    shown = look; failed = false;
    const [x, y, w, h] = partOf(m), geo = GEOMETRY[`${kindOf(m).picture}-closed`];
    for (const [k, v] of Object.entries({ "--fl": pct(-x / w), "--ft": pct(-y / h), "--fw": pct(1 / w), "--fh": pct(1 / h), "--ratio": (w * geo.w / (h * geo.h)).toFixed(3), "--round": geo.glass ? "50%" : "9%" })) el.style.setProperty(k, v);
    const t = document.createElement("template");
    t.innerHTML = html(m, scene);
    const frame = t.content.firstChild;
    frame.dataset.scene = scene;
    frame.style.setProperty("--mid", middleOf(geo, blows(scene)).toFixed(4));
    frame.toggleAttribute("data-open", isOpen(m)); frame.toggleAttribute("data-slim", geo.box[2] < .6);
    root.append(frame);
    // By `load`, not decode(): a hidden page (the screen is off) holds decode() back, and the tile would be empty when it
    // comes on. decoding="sync" draws all parts in the same frame.
    const waits = new Set([...frame.querySelectorAll("img")].filter((i) => !(i.complete && i.naturalWidth)));
    const there = () => { if (waits.size || look !== shown || frame.parentNode !== root) return; for (const old of root.querySelectorAll(".frame")) if (old !== frame) old.remove(); frame.dataset.there = ""; };
    for (const i of [...waits]) for (const type of ["load", "error"]) i.addEventListener(type, () => { waits.delete(i); there(); }, { once: true });
    there();
  }
  update(machine);
  return { update, part(on) { if (on) el.dataset.part = GEOMETRY[`${kindOf(last).picture}-closed`].glass ? "round" : "square"; else delete el.dataset.part; }, destroy() { document.removeEventListener("visibilitychange", again); el.remove(); } };
}
