// The whole home on one screen (SPEC-101): what works stands in front, large, the one that draws the most largest; the rest is a
// list under it. Where nothing works all devices are tiles of one size. A device that starts comes forward from its place in the
// list, one that stops goes back; one that draws clearly more than the one before it passes it. A tap opens the device; the row
// of rooms above (widgets/appliance-rooms.js) leads to the rooms, in each of which every device keeps its place.
import { active, displayWord, meterIds, spaces } from "../widgets/appliance-data.js";
import { needOf, placesOf, wordsIn } from "../widgets/appliance-place.js";
import { openMachine } from "../widgets/appliance-sheet.js";
import { STAGE_CSS, stageRow, stageTile } from "../widgets/appliance-stage.js";
import { arrange, pxOf, rulerOf, weightOf } from "../widgets/appliance-tile.js";
import { HOME, wattsOf } from "../widgets/room-power.js";
import { isResting, modeOf } from "./appliances.js";

export { HOME };
const TICK_MS = 15000, PHONE = 560, MOVING = 4;
// A heater goes on and off by the seconds: a device at work counts with the most it drew in so long, so that it does not go to and fro.
const PEAK_MS = 120000;
// Clearly more: so many times as much, and so many watts on top. Less than that moves nothing.
const MORE = 1.3, MORE_W = 30;
// A finger whose lift never comes does not hold the devices for good.
const HOLD_MS = 5000;
const MOVE = { duration: 520, easing: "cubic-bezier(.2, .8, .2, 1)" };
const TURN = { alert: 2, wait: 1 };

const CSS = `
.aph { position: relative; height: 100%; overflow-y: auto; overflow-x: hidden; scrollbar-width: none; }
.aph > .all { position: relative; }
.aph .card { position: absolute; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); }
${STAGE_CSS}`;

// The words' sizes, least and most, by the names of design/tokens.js.
const SIZES = {
  near: { nm: ["--t-sub", "--t-title"], st: ["--t-cap", "--t-lead"], sub: ["--t-cap", "--t-sub"], big: ["--v-xs", "--v-l"] },
  far: { nm: ["--t-scr-cap", "--t-scr-cond"], st: ["--t-scr-cap", "--t-scr-name"], sub: ["--t-scr-cap", "--t-scr-min"], big: ["--v-s", "--v-apl"] },
};
const FIRST = {
  near: { nm: ["--t-sub", "--t-sheet"], st: ["--t-cap", "--t-sheet"], sub: ["--t-cap", "--t-title"], big: ["--v-s", "--v-hero"] },
  far: { nm: ["--t-scr-cap", "--t-amb-title"], st: ["--t-scr-cap", "--t-scr-time"], sub: ["--t-scr-cap", "--t-scr-cond"], big: ["--v-m", "--v-scr-solo"] },
};

// What stands in front: what works, a fault, and a load that is done and not yet taken out.
export const inFront = (m, now) => { const w = weightOf(m); return w === "work" || w === "alert" || (w === "wait" && active(m, now)); };
// The first draws the most. After it a fault, then what is done, so that neither falls out of the large tiles; then the others by what they draw.
export function orderOf(list, wattsBy) {
  const w = new Map(list.map((m) => [m, wattsBy(m)])), by = [...list].sort((a, b) => w.get(b) - w.get(a)), [first, ...rest] = by;
  return first ? [first, ...rest.sort((a, b) => (TURN[weightOf(b)] ?? 0) - (TURN[weightOf(a)] ?? 0))] : [];
}

// The order as it stands, changed only where one draws clearly more than one before it.
export function passed(list, wattsBy) {
  const more = (a, b) => wattsBy(b) > Math.max(0, wattsBy(a)) * MORE + MORE_W, turn = (m) => TURN[weightOf(m)] ?? 0;
  const top = list.slice(1).reduce((best, m) => (wattsBy(m) > wattsBy(best) ? m : best), list[0]);
  const first = list[0] && more(list[0], top) ? top : list[0], rest = list.filter((m) => m !== first).sort((a, b) => turn(b) - turn(a));
  for (let moved = true; moved;) {
    moved = false;
    for (let i = 1; i < rest.length; i++) if (turn(rest[i]) === turn(rest[i - 1]) && more(rest[i - 1], rest[i])) { [rest[i - 1], rest[i]] = [rest[i], rest[i - 1]]; moved = true; }
  }
  return first ? [first, ...rest] : [];
}

// far: Ambient's screen (pages/ambient-appliances.js): larger words, and only what tells what it does; its stage has the taps.
export function mountHome(host, ctx, { far = false } = {}) {
  const style = document.createElement("style"), root = document.createElement("div"), inner = document.createElement("div"), card = document.createElement("div");
  style.textContent = CSS; root.className = "aph"; inner.className = "all"; card.className = "card"; root.toggleAttribute("data-far", far);
  inner.append(card); root.append(inner); host.append(style, root);
  const ruler = rulerOf(inner), forms = new Map(), sizes = (of) => pxOf(root, of[far ? "far" : "near"]);
  let all = [], order = [], held = 0, was = null;
  const drew = new Map();
  // What it draws; at work the most of the last while.
  function wattsBy(m) {
    const now = Date.now(), w = wattsOf(ctx, m.readings?.power) ?? -1, past = (drew.get(m.id) ?? []).filter((p) => now - p.at < PEAK_MS && p.w > w);
    if (weightOf(m) !== "work") { drew.delete(m.id); return w; }
    drew.set(m.id, [...past, { at: now, w }]);
    return Math.max(w, ...past.map((p) => p.w));
  }
  const live = (m) => (order.indexOf(m.id) >= 0 && order.indexOf(m.id) < MOVING ? { machine: m, word: displayWord(ctx, m), motion: ctx.settings?.appliances_motion ?? "full", size: far ? "far" : "page", asleep: isResting(ctx) } : null);
  const box = () => { const { w = 1280, h = 800 } = ctx.size ?? {}; return { w: root.clientWidth || w - 100, h: root.clientHeight || h - 90 }; };
  const still = () => isResting(ctx) || ctx.settings?.appliances_motion === "still" || !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  // From where it stood to where it stands, the words with it.
  function travel(el, a, b, other) {
    if (!a || !el.animate || (Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.h - b.h) < 1 && !other)) return;
    const scale = other ? 1 : Math.max(.3, Math.min(3, a.h / b.h));
    el.animate([{ transformOrigin: "0 0", transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${scale})`, opacity: other ? 0 : 1 }, { transformOrigin: "0 0", transform: "none", opacity: 1 }], MOVE);
  }
  function draw() {
    const now = new Date(), size = box();
    all = spaces(ctx, { all: !far });
    const list = all.flatMap((s) => s.machines.map((m) => ({ m, room: s.title }))), by = new Map(list.map((x) => [x.m.id, x]));
    const metered = list.some(({ m }) => m.readings?.power), front = list.filter(({ m }) => inFront(m, now)).map(({ m }) => m), ids = new Set(front.map((m) => m.id));
    // Under a finger nothing changes its place.
    const holds = held && now - held < HOLD_MS, same = ids.size === order.length && order.every((id) => ids.has(id));
    if (!holds || !order.every((id) => by.has(id))) {
      const drawn = new Map(front.map((m) => [m.id, wattsBy(m)])), most = (m) => drawn.get(m.id);
      order = (same ? passed(order.map((id) => by.get(id).m), most) : orderOf(front, most)).map((m) => m.id);
    }
    const quiet = list.filter(({ m }) => !order.includes(m.id)).map(({ m }) => m.id), ranked = [...order, ...quiet];
    const at = placesOf(order.length, quiet.length, size, { far }), n = at.tiles.length, places = [...at.tiles, ...at.rows];
    // A list that can scroll takes the finger from the swipe, also with nothing to scroll: the stage's own touch-action does not reach into it.
    if (far) root.style.touchAction = size.w < PHONE ? "pan-y" : "none";
    const focus = inner.getRootNode().activeElement, focused = [...forms].find(([, f]) => f.el === focus)?.[0], moves = !!was && !still();
    const next = new Map();
    ranked.forEach((id, i) => {
      const { m, room } = by.get(id), form = i < n ? "tile" : "row", before = forms.get(id);
      let f = before;
      // Whether its picture moves is settled as it is built: one that starts where it stands gets a new one.
      if (!f || f.form !== form || (form === "tile" && f.moves !== !!live(m))) {
        f?.destroy();
        forms.set(id, f = form === "tile" ? stageTile(m, { far, live }) : stageRow(m, { far }));
      }
      f.write(ctx, m, now, room, metered);
      next.set(id, { ...places[i], form });
    });
    for (const [id, f] of forms) if (!by.has(id)) { f.destroy(); forms.delete(id); }
    arrange(inner, [card, ...ranked.map((id) => forms.get(id).el)]);
    card.hidden = !at.list;
    if (at.list) for (const [k, v] of Object.entries({ left: at.list.x, top: at.list.y, width: at.list.w, height: at.list.h })) card.style[k] = `${v.toFixed(2)}px`;
    inner.style.height = `${Math.floor(at.high)}px`;
    put(ranked, at, n);
    const key = `${ranked.join()}|${n}|${size.w}x${size.h}`;
    if (moves && was.key !== key && was.size === `${size.w}x${size.h}`) for (const [id, b] of next) travel(forms.get(id).el, was.at.get(id), b, was.at.get(id)?.form !== b.form);
    was = { key, size: `${size.w}x${size.h}`, at: next };
    if (focused && forms.has(focused) && focus !== inner.getRootNode().activeElement) forms.get(focused).el.focus({ preventScroll: true });
  }
  // Tiles of one size have words of one size.
  function put(ranked, at, n) {
    const groups = new Map();
    at.tiles.forEach((p, i) => { const k = order.length && !i ? "first" : `${Math.round(p.w)}x${Math.round(p.h)}`; groups.set(k, [...(groups.get(k) ?? []), i]); });
    for (const [k, own] of groups) {
      const px = sizes(k === "first" ? FIRST : SIZES), words = own.map((i) => forms.get(ranked[i]).words()), needs = words.map((t, j) => needOf(t, at.tiles[own[j]], px, ruler.width));
      const fit = wordsIn(words.map((t, j) => ({ ...t, left: forms.get(ranked[own[j]]).left(at.tiles[own[j]], needs[j]) })), at.tiles[own[0]], px, ruler.width);
      own.forEach((i, j) => forms.get(ranked[i]).put(at.tiles[i], fit, j, needs[j]));
    }
    at.rows.forEach((p, i) => forms.get(ranked[n + i]).put(p));
  }

  const seen = typeof ResizeObserver === "function" ? new ResizeObserver(draw) : null, again = () => { ruler.forget(); draw(); };
  const down = () => { held = Date.now(); }, up = () => { if (held) { held = 0; draw(); } };
  if (!far) {
    root.addEventListener("click", (e) => { const m = e.target.closest?.("[data-machine]"); if (m) openMachine(ctx, m.dataset.machine); });
    root.addEventListener("pointerdown", down);
    // After the click, which still has to find what it was on.
    for (const type of ["click", "pointercancel", "pointerleave"]) root.addEventListener(type, up);
  }
  const timer = setInterval(draw, TICK_MS);
  draw();
  seen?.observe(root);
  document.fonts?.addEventListener?.("loadingdone", again);
  return { update(c) { ctx = c; draw(); }, onCover(c) { ctx = c; draw(); },
    destroy() { clearInterval(timer); seen?.disconnect(); document.fonts?.removeEventListener?.("loadingdone", again); ruler.remove(); for (const f of forms.values()) f.destroy(); host.replaceChildren(); },
    get entities() { return [...all.flatMap((s) => s.machines.flatMap((m) => [m.entity, ...meterIds(m)])), modeOf(ctx.config), ctx.config.helpers?.appliances_motion].filter(Boolean); } };
}
