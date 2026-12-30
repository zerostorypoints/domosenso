// The two forms of a device on the whole home's screen (pages/appliances-home.js). `stageTile`: large, what it is and does at
// the left, its picture at the right, on which its light falls as far as it draws. `stageRow`: one line of the list of what does not work.
// Each: {el, words(), write(ctx, m, now, room), put(place, fit, i), destroy()}; a tile also past(days, now), its last 24 hours.
import { GEOMETRY } from "../art/appliances/geometry.js";
import { blows, isOpen, sceneOf } from "../design/appliance-motion.js";
import { esc } from "./base.js";
import { lines, shownNums } from "./appliance-data.js";
import { drawDay } from "./appliance-day.js";
import { kindOf } from "./appliance-kinds.js";
import { mountMachine } from "./appliance.js";
import { filledBy, pictureIn } from "./appliance-place.js";
import { stillPicture } from "./appliance-still.js";
import { RULER_CSS, markup, text, weightOf } from "./appliance-tile.js";
import { ownDayMoney } from "./cost.js";
import { isKnown, wattsHtml, wattsOf } from "./room-power.js";

// Of so many watts the light is the strongest.
const BRIGHT = 1500;

export const STAGE_CSS = `${RULER_CSS}.apt-ruler .nm { font-weight: 500; letter-spacing: -.01em; }
.apt-ruler .big { font-weight: 300; letter-spacing: -.035em; font-variant-numeric: tabular-nums; }
.apt-ruler .val { font-weight: 500; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }
:is(.ast, .asr) { position: absolute; box-sizing: border-box; margin: 0; padding: 0; border: 0; color: var(--text); font: inherit; text-align: left; --live: var(--faint); -webkit-tap-highlight-color: transparent; }
:is(.ast, .asr)[data-weight="work"] { --live: var(--tungsten); }
:is(.ast, .asr):is([data-weight="wait"], [data-weight="on"]) { --live: var(--text); }
:is(.ast, .asr)[data-weight="alert"] { --live: var(--alert); }
button:is(.ast, .asr) { cursor: pointer; }
:is(.ast, .asr):focus-visible { outline: 2px solid var(--tungsten); outline-offset: -2px; }
:is(.ast, .asr) span { display: block; }
:is(.ast, .asr) [hidden] { display: none; }
:is(.ast, .asr) .pic { position: absolute; }
.ast { overflow: hidden; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); }
.ast[data-weight="work"]::before { content: ""; position: absolute; inset: 0; background: radial-gradient(ellipse calc(45% + 55% * var(--draws, 0)) 95% at 80% 50%, color-mix(in srgb, var(--tungsten) calc(7% + 15% * var(--draws, 0)), transparent), transparent); transition: opacity .5s ease; }
/* The last 24 hours over the whole width, now at the right edge. In front of the picture, which would hide the last hours, and behind the words. */
.ast .day { position: absolute; z-index: 1; left: 0; bottom: 0; width: 100%; height: 36%; pointer-events: none; -webkit-mask-image: linear-gradient(90deg, color-mix(in srgb, black 30%, transparent), black 60%); mask-image: linear-gradient(90deg, color-mix(in srgb, black 30%, transparent), black 60%); }
/* Grey, seen on a light card and on a dark machine alike; its own light only while it works. */
.ast .day { --wave: var(--faint); }
.ast[data-weight="work"] .day { --wave: var(--live); }
.ast .day path { fill: var(--wave); fill-opacity: .18; }
.ast .day path + path { fill: none; stroke: var(--wave); stroke-opacity: .6; stroke-width: 1.5px; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.ast .say > * { flex: none; }
.ast .say { position: absolute; z-index: 2; left: var(--pad); top: var(--pad); bottom: calc(var(--pad) - 2px); width: var(--say); display: flex; flex-direction: column; }
.ast .nm { padding-left: 1.02em; font-size: var(--nm-is); font-weight: 500; line-height: 1.22; letter-spacing: -.01em; position: relative; }
.ast .nm::before { content: ""; position: absolute; left: .1em; top: .42em; width: .42em; height: .42em; border-radius: 50%; background: var(--live); }
.ast .do { padding-left: calc(var(--nm-is) * 1.02); font-size: var(--sub-is); line-height: 1.22; color: var(--muted); }
.ast .low { margin-top: auto; }
.ast .low[data-beside] { display: flex; align-items: flex-end; gap: var(--gap-is); }
/* What is measured or counted, each number over its name. */
.ast .fc { display: flex; gap: var(--gap-is); margin-top: calc(var(--val-is) * .5); white-space: nowrap; }
.ast .low[data-beside] .fc { margin-top: 0; }
.ast .fc b { display: block; font-size: var(--val-is); font-weight: 500; line-height: 1.15; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }
.ast .fc span span { font-size: var(--cap-is); line-height: 1.25; color: var(--muted); }
.ast .big { margin-left: -.03em; font-size: var(--big-is); font-weight: 300; line-height: 1.05; letter-spacing: -.035em; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ast .big[data-words] { white-space: normal; text-wrap: balance; }
.ast .big i { font-style: normal; font-size: .46em; letter-spacing: 0; color: var(--muted); }
.ast[data-weight="work"] .big { color: var(--live); }
:is(.ast, .asr)[data-weight="alert"] :is(.do, .big[data-words]:not([data-none])) { color: var(--alert); }
.ast[data-weight="rest"] :is(.nm, .big, .fc b), .ast .big[data-none] { color: var(--muted); }
.ast[data-weight="rest"] .pic { opacity: .6; }
/* No more lines than widgets/appliance-place.js counts with: a long title gives way. */
.ast .do:not([hidden]) { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
.asr { display: grid; grid-template: minmax(0, 1fr) / 52px minmax(0, 1fr) auto; column-gap: 12px; align-items: center; padding: 0 18px 0 14px; background: none; border-radius: var(--r-ctl); }
.asr .pic { position: relative; width: 52px; height: 100%; opacity: .8; }
.asr .pic > * { position: absolute; }
.asr .nm { font-size: var(--t-ctl); font-weight: 500; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.asr:is([data-weight="work"], [data-weight="alert"], [data-weight="wait"], [data-weight="on"]) .nm::before { content: ""; display: inline-block; width: .42em; height: .42em; margin-right: .4em; border-radius: 50%; vertical-align: .14em; background: var(--live); }
.asr .do { font-size: var(--t-sub); line-height: 1.25; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.asr .at { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--muted); }
.asr .big { font-size: var(--v-xs); font-weight: 300; line-height: 1.1; letter-spacing: -.02em; }
.asr .big i { font-style: normal; font-size: .58em; letter-spacing: 0; }
.asr[data-weight="work"] .big:not([data-none]) { color: var(--live); }
.asr .ct { font-size: var(--t-sub); line-height: 1.2; }
[data-far] .asr { grid-template-columns: 60px minmax(0, 1fr) auto; }
[data-far] .asr .pic { width: 60px; }
[data-far] .asr .nm { font-size: var(--t-scr-line); line-height: 1.15; }
[data-far] .asr :is(.do, .ct) { font-size: var(--t-scr-cap); line-height: 1.15; }
[data-far] .asr .big { font-size: var(--t-scr-time); }
/* A state in words gives way to the name, which says of what it is. */
[data-far] .asr .big[data-words]:not([data-none]) { font-size: var(--t-scr-line); letter-spacing: 0; }
`;

// What a device's words are here. metered: whether anything in the home is measured; if not, what a device does is said in large.
export function saidOf(ctx, m, now, metered) {
  const s = lines(ctx, m, now), lost = m.contact === false && m.state !== "offline", timed = m.state === "running" && s.big !== s.status;
  // A TV is on, as others are; its app is told in its window.
  const does = m.kind === "tv" ? s.status : s.big;
  // What stands there in large already is no number beside it.
  const nums = [...shownNums(s.nums).filter(([, v]) => metered || v !== does), ...(s.cost ? [["day", ownDayMoney(ctx, m)]] : [])].filter(([, v]) => v);
  const plays = m.climate || s.nums.length || m.kind === "tv" ? [] : lost ? s.small.slice(0, -1) : s.small, counted = s.nums.some(([, v]) => v === does);
  const words = [counted ? s.phase || s.status : does, !counted && timed && s.phase, ...plays, lost && s.small.at(-1)];
  return { name: m.name, large: metered ? s.power : does, known: !metered || isKnown(s.power), state: [...new Set(words)].filter((w) => w && (metered || w !== does)).join(" \u00b7 "), day: s.cost && ownDayMoney(ctx, m) ? s.cost.at(-1) : "", facts: nums.map(([k, value]) => ({ value, label: ctx.t(`ng.appliances.fact.${k}`) })),
    label: [m.name, ...(s.status === s.big ? [] : [s.status]), s.phase, s.big, ...s.small, isKnown(s.power) && s.power, ...(s.cost ?? []), s.sun?.label] };
}

// The numbers in a row, each over its name.
export const factsHtml = (facts) => facts.map((f) => `<span><b>${esc(f.value)}</b><span>${esc(f.label)}</span></span>`).join("");
const large = (el, s) => {
  const html = wattsHtml(s.large);
  markup(el, html);
  el.toggleAttribute("data-none", !s.known); el.toggleAttribute("data-words", !/\d/.test(s.large));
};
const px = (el, map) => { for (const [k, v] of Object.entries(map)) el.style.setProperty(k, `${+v.toFixed(1)}px`); };
const box = (el, { x, y, w, h }) => { for (const [k, v] of Object.entries({ left: x, top: y, width: w, height: h })) el.style[k] = `${+v.toFixed(2)}px`; };
// The picture's outline as it stands now; one without a picture of its own has a square's.
export function outline(m) {
  const geo = GEOMETRY[`${kindOf(m).picture}-closed`];
  return geo ? filledBy(geo, { open: isOpen(m) && !!GEOMETRY[`${kindOf(m).picture}-open`], blows: !!geo.wall && blows(sceneOf(m)) }) : [.8, .64];
}

function formOf(name, far, m, html) {
  const el = document.createElement(far ? "div" : "button");
  if (!far) { el.type = "button"; el.setAttribute("aria-haspopup", "dialog"); }
  el.className = name;
  el.dataset[far ? "appliance" : "machine"] = m.id;
  el.innerHTML = html;
  return el;
}
const head = (el, m, s, room, far) => {
  el.dataset.state = m.state; el.dataset.weight = weightOf(m);
  const label = [s.label[0], room, ...s.label.slice(1)].filter(Boolean).join(", ");
  if (!far && el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
};

// live(m): what mountMachine needs for it, if it is to move, else null. days: {power sensor: its last 24 hours} (widgets/appliance-day.js).
export function stageTile(m, { far = false, live }) {
  const el = formOf("ast", far, m, '<svg class="day" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" hidden><path/><path/></svg><span class="pic"></span><span class="say"><span class="nm"></span><span class="do"></span><span class="low"><span class="big"></span><span class="fc"></span></span></span>');
  const [day, pic, nm, st, low, big, fc] = [".day", ".pic", ".nm", ".do", ".low", ".big", ".fc"].map((c) => el.querySelector(c));
  const first = live(m);
  let picture = first ? mountMachine(pic, first) : stillPicture(pic, m), said = null, seen = m, state = "", count = 0, bare = false;
  function show() {
    const facts = said.facts.slice(0, count);
    text(st, bare ? "" : state);
    fc.hidden = !facts.length;
    markup(fc, factsHtml(facts));
  }
  function past(days, now) {
    const drawn = drawDay(days?.[seen.readings?.power], now.getTime());
    day.toggleAttribute("hidden", !drawn);
    if (drawn) [drawn.area, drawn.line].forEach((d, i) => day.children[i].setAttribute("d", d));
  }
  return { el, form: "tile", moves: !!first, past,
    words: () => ({ name: said.name, large: said.large, state, facts: said.facts }),
    left: (at, need) => pictureIn(outline(seen), at, need).left,
    write(ctx, one, now, room, metered, days) {
      // Across the room no row of rooms says where it is.
      seen = one; said = saidOf(ctx, one, now, metered); state = [said.state, far && room].filter(Boolean).join(" \u00b7 ");
      picture.update(first ? live(one) : one);
      el.style.setProperty("--draws", Math.min(1, Math.max(0, wattsOf(ctx, one.readings?.power) ?? 0) / BRIGHT).toFixed(2));
      head(el, one, said, room, far);
      text(nm, one.name); large(big, said); show();
      past(days, now);
    },
    put(at, fit, i, need) {
      const p = pictureIn(outline(seen), at, need);
      box(el, at); box(pic, p);
      px(el, { "--pad": fit.pad, "--say": fit.rooms[i], "--nm-is": fit.nm, "--big-is": fit.big, "--sub-is": fit.sub, "--val-is": fit.val, "--cap-is": fit.cap, "--gap-is": fit.gap });
      low.toggleAttribute("data-beside", fit.beside);
      if (fit.counts[i] !== count || fit.bare !== bare) { count = fit.counts[i]; bare = fit.bare; show(); }
    },
    destroy() { picture.destroy(); el.remove(); } };
}

const THUMB = .84;
export function stageRow(m, { far = false }) {
  const el = formOf("asr", far, m, '<span class="pic"><span></span></span><span class="is"><span class="nm"></span><span class="do"></span></span><span class="at"><span class="big"></span><span class="ct"></span></span>');
  const [host, nm, st, big, ct] = [".pic > span", ".nm", ".do", ".big", ".ct"].map((c) => el.querySelector(c)), wide = far ? 60 : 52;
  const picture = stillPicture(host, m);
  let seen = m;
  return { el, form: "row",
    write(ctx, one, now, room, metered) {
      seen = one;
      const s = saidOf(ctx, one, now, metered);
      picture.update(one);
      head(el, one, s, room, far);
      text(nm, one.name); large(big, s);
      text(st, [s.state, room].filter(Boolean).join(" \u00b7 "));
      text(ct, far || !s.day ? "" : s.day);
    },
    put(at) {
      box(el, at);
      const [fw, fh] = outline(seen), w = Math.min(wide / fw, at.h * THUMB / fh * .8);
      box(host, { x: (wide - w) / 2, y: (at.h - w / .8) / 2, w, h: w / .8 });
    },
    destroy() { picture.destroy(); el.remove(); } };
}
