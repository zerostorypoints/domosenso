// The small forms of a machine, for the page and Ambient: a tile (a still picture and its state) and a name; and what
// they and the large cards share: the weight of a state, a part's text.
//
// No tile is without its picture: words alone cannot be told apart from afar. Where the whole machine has no room the tile
// shows its telling part (widgets/appliance-fit.js).
import { TOKENS } from "../design/tokens.js";
import { esc } from "./base.js";
import { besideName, isIdle, lines, short, untold } from "./appliance-data.js";
import { about, fitTiles, widthOf } from "./appliance-fit.js";
import { mountMachine } from "./appliance.js";
import { stillPicture } from "./appliance-still.js";
import { isKnown, wattsHtml } from "./room-power.js";
import { SUN_CSS } from "./sun-sign.js";

export { widthOf };

const WEIGHT = { running: "work", delayed: "work", paused: "work", playing: "work", cooling: "work", heating: "work", warming: "work", drying: "work", fan: "work", auto: "work", showing: "work", done: "wait", error: "alert" };
// A machine that is switched on and waits is not as quiet as one that is off.
export const weightOf = (m) => WEIGHT[m.state] ?? (isIdle(m) ? "on" : "rest");
// A part without words is not there.
export function text(el, s, keep = false) {
  if (!keep) el.hidden = !s;
  if (el.textContent !== s) el.textContent = s;
}
// What a device draws, and in `ct`, where a form has that line, what it costs: an hour, with the sign of the sun (its markup), and in the last 24. Without it nothing is there.
export function watts(el, power, ct = null, cost = [], sun = "") {
  const html = wattsHtml(power ?? ""), paid = power ? cost.map((c, i, all) => `<span>${esc(c)}${i ? "" : sun}${i < all.length - 1 ? " ·" : ""}</span>`).join(" ") : "";
  el.hidden = !power;
  if (el.innerHTML !== html) el.innerHTML = html;
  if (!ct) return;
  ct.hidden = !paid;
  if (ct.innerHTML !== paid) ct.innerHTML = paid;
}
// Puts the elements in this order, moving no more than has changed its place.
export function arrange(host, els) {
  els.forEach((el, i) => {
    while (host.children[i] && host.children[i] !== el && host.children[i + 1] === el) host.append(host.children[i]);
    if (host.children[i] !== el) host.insertBefore(el, host.children[i] ?? null);
  });
}

// --nm-is, --big-is, --ln-is: the words' sizes; --tw, --th: the corner they take; all from fitTiles.
export const TILE_CSS = `
.apt { position: relative; overflow: hidden; min-width: 0; min-height: 0; margin: 0; padding: 0; border: 0; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card);
  color: var(--text); font: inherit; text-align: left; --live: var(--faint); }
.apt[data-weight="work"] { --live: var(--tungsten); }
.apt:is([data-weight="wait"], [data-weight="on"]) { --live: var(--text); }
.apt[data-weight="alert"] { --live: var(--alert); }
.apt .in { position: absolute; inset: 0; padding: var(--pad, 13px) 16px; display: grid; }
.apt .pic { --room: 150cqw; display: block; position: relative; min-width: 0; min-height: 0; }
.apt .say { display: block; position: relative; min-width: 0; }
.apt .say > span { display: block; }
.apt-ruler { position: absolute; width: 0; height: 0; overflow: hidden; visibility: hidden; contain: strict; }
.apt-ruler span { position: absolute; white-space: pre; }
:is(.apt, .apt-ruler) .nm { font-weight: 500; letter-spacing: -.01em; }
:is(.apt, .apt-ruler) .big { font-weight: 300; letter-spacing: -.025em; font-variant-numeric: tabular-nums; }
:is(.apt, .apt-ruler) .pw { font-weight: 300; letter-spacing: -.025em; font-variant-numeric: tabular-nums; white-space: nowrap; }
:is(.apt, .apt-ruler) .ln { font-variant-numeric: tabular-nums; }
.apt .nm { font-size: var(--nm-is, var(--t-ctl)); line-height: 1.25; overflow-wrap: anywhere; text-wrap: balance; }
.apt .nm::before { content: ""; display: inline-block; width: .38em; height: .38em; margin-right: .4em; border-radius: 50%; vertical-align: .16em; background: var(--live); }
.apt .big { font-size: var(--big-is, var(--v-xs)); font-weight: 300; line-height: 1.12; overflow-wrap: anywhere; }
/* The power is what is read first: as large as the state may be, on a line of its own; in a strip, which is low, at the right of it. */
.apt .say > .rw { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; column-gap: calc(var(--nm-is, var(--t-ctl)) * .6); }
.apt .rw > .big { min-width: 0; }
.apt .pw { font-size: var(--pw-is, var(--v-xs)); font-weight: 300; line-height: 1.12; }
.apt[data-weight="work"] .pw { color: var(--live); }
.apt .pw i { font-style: normal; font-weight: 400; font-size: .6em; color: var(--muted); }
/* As large as COST in appliance-fit.js. */
.apt .ct { font-size: calc(var(--nm-is, var(--t-ctl)) * .86); line-height: 1.3; color: var(--muted); font-variant-numeric: tabular-nums; }
.apt .ct span { display: inline-block; white-space: nowrap; }${SUN_CSS}.apt:not([data-aside]) .rw > * { flex: 0 0 100%; }
.apt .ln { margin-top: .2em; font-size: var(--ln-is, var(--t-cap)); line-height: 1.35; color: var(--muted); }
.apt .ln span { display: inline-block; }
.apt[data-weight="rest"] :is(.nm, .big, .pw) { color: var(--muted); }
.apt[data-weight="rest"] .pic { opacity: .6; }
.apt[data-weight="alert"] .big { color: var(--alert); }
.apt[data-form="beside"] .in { grid-template: minmax(0, 1fr) / var(--pw) minmax(0, 1fr); column-gap: 14px; align-items: center; }
.apt[data-form="beside"] .pic { height: 100%; }
.apt[data-form="above"] .in { grid-template: minmax(0, 1fr) auto / minmax(0, 1fr); row-gap: 8px; }
.apt[data-form="above"] .say { min-height: var(--high); }
/* Its telling part runs out of the corner. The two fades add up: it is seen above the words and to their right, never behind them. */
.apt[data-form="crop"] .say { position: absolute; left: 16px; width: calc(var(--tw) - 15px); bottom: var(--pad); }
.apt[data-form="crop"] .pic { position: absolute; inset: 0; --fade: linear-gradient(to top, transparent calc(var(--th) - 3px), color-mix(in srgb, black 24%, transparent) calc(var(--th) + var(--soft) * .45), black calc(var(--th) + var(--soft))), linear-gradient(to right, transparent calc(var(--tw) + 2px), color-mix(in srgb, black 24%, transparent) calc(var(--tw) + var(--soft) * .9), black calc(var(--tw) + var(--soft) * 2)); -webkit-mask-image: var(--fade); mask-image: var(--fade); }
.apt[data-form="crop"] .pic > * { position: absolute; right: var(--ar); top: var(--at); width: var(--aw); height: auto; aspect-ratio: var(--ratio); }
`;

// tag: "button" where a tap is the machine's own. far: Ambient, which says less. live(m): what mountMachine
// (widgets/appliance.js) needs for it, if it is to move; where only a part of it is shown it stands all the same. long: what plays is told in
// full, up to TITLE letters, with who plays it.
const TITLE = 60;
export function tile(tag, machine, { live = null, long = false } = {}) {
  const el = document.createElement(tag);
  if (tag === "button") el.type = "button";
  el.className = "apt";
  el.innerHTML = '<span class="in"><span class="pic"></span><span class="say"><span class="nm"></span><span class="rw"><span class="big"></span><span class="pw" hidden></span></span><span class="ct" hidden></span><span class="ln"></span></span></span>';
  const [pic, nm, big, pw, ct, ln] = [".pic", ".nm", ".big", ".pw", ".ct", ".ln"].map((s) => el.querySelector(s));
  let picture = stillPicture(pic, machine), moves = false, seen = machine, words = null, level = 0;
  function move(want) {
    if (want === moves) return;
    moves = want;
    picture.destroy(); pic.replaceChildren();
    picture = want ? mountMachine(pic, live(seen)) : stillPicture(pic, seen);
  }
  // A line breaks between its parts, not inside one.
  function line() {
    const parts = (words.said[level] ?? []).map((w, i, all) => `<span>${esc(w)}${i < all.length - 1 ? " ·" : ""}</span>`).join(" ");
    ln.hidden = !parts;
    if (ln.innerHTML !== parts) ln.innerHTML = parts;
  }
  return { el, words: () => words,
    write(ctx, m, now, { far = false } = {}) {
      const s = lines(ctx, m, now), does = s.phase || (m.state !== "done" && s.status !== s.big ? s.status : "");
      const lost = m.contact === false && m.state !== "offline" ? s.small.slice(-1) : [], when = long && s.title ? [s.title, s.artist].filter(Boolean).map((w) => short(w, TITLE)) : s.small.slice(0, m.climate ? 2 : 1), few = [does, lost[0] ?? when[0]].filter(Boolean);
      seen = m;
      if (moves && !live(m)) move(false);
      picture.update(moves ? live(m) : m);
      el.dataset.state = m.state;
      el.dataset.weight = weightOf(m);
      text(nm, m.name); text(big, s.big); watts(pw, far ? null : s.power, ct, s.cost, s.sun?.html);
      words = { name: m.name, big: s.big, power: far ? null : s.power, ...(!far && s.power && s.cost?.length && { cost: s.cost, ...(s.sun && { sun: true }) }), rest: ["rest", "on"].includes(el.dataset.weight), said: [[...(far ? few : [does, ...when, ...lost.filter((w) => w !== when[0])]), far && s.meter].filter(Boolean), few, [lost[0] ?? (does || when[0])].filter(Boolean)] };
      line();
      const label = [m.name, ...(s.status === s.big ? [] : [s.status]), s.phase, s.big, ...s.small, ...(far ? [s.meter] : [isKnown(s.power) && s.power, ...(s.cost ?? []), s.sun?.label])].filter(Boolean).join(", ");
      if (tag === "button" && el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
    },
    fit({ form, nm: name, ln: small, level: l, pad, pw = 0, high = 0, tall = 0, art }, { big: large, power = large, aside, tw, th }) {
      el.toggleAttribute("data-aside", !!aside);
      el.dataset.form = form;
      move(form !== "crop" && !!live?.(seen));
      if (!moves) picture.part(form === "crop");
      const px = { "--nm-is": name, "--big-is": large, "--pw-is": power, "--ln-is": small, "--tw": tw, "--th": th, "--pad": pad, "--pw": pw, "--high": high, "--tall": tall, ...(art && { "--aw": art.size, "--soft": art.soft, "--ar": art.right, "--at": art.top }) };
      for (const [k, v] of Object.entries(px)) el.style.setProperty(k, `${+v.toFixed(1)}px`);
      if (l !== level) { level = l; line(); }
    },
    destroy() { picture.destroy(); el.remove(); },
  };
}

// The words' sizes, by the names of design/tokens.js as they are on this screen; whole: how high a machine is at least
// where it is shown whole, for one's own hand's distance and for across the room.
const SIZES = {
  near: { nm: ["--t-ctl", "--t-sheet", "--t-cap"], big: ["--t-amb-pill", "--v-l", "--t-body"], ln: ["--t-cap", "--t-lead"], rest: "--v-xs", whole: 150 },
  far: { nm: ["--t-scr-cap", "--t-scr-time", "--t-ctl"], big: ["--t-scr-cond", "--v-apl", "--t-lead"], ln: ["--t-scr-cap", "--t-scr-cond", "--t-ctl"], rest: "--t-scr-event", whole: 170 },
};
export function sizesOf(el, far) {
  const css = getComputedStyle(el), px = (k) => parseFloat(css.getPropertyValue(k)) || parseFloat(TOKENS.scale[k]);
  const { rest, whole, ...pairs } = SIZES[far ? "far" : "near"];
  return { ...Object.fromEntries(Object.entries(pairs).map(([k, v]) => [k, v.map(px)])), rest: px(rest), whole };
}

// How wide a text is in the page's own font, in em: measured once, in a line that nobody sees.
function rulerOf(host) {
  const known = new Map(), EM = 100, line = document.createElement("span");
  line.className = "apt-ruler"; line.setAttribute("aria-hidden", "true"); line.innerHTML = "<span></span>";
  return { forget: () => known.clear(), remove: () => line.remove(),
    width(s, part) {
      const key = part + s;
      if (known.has(key)) return known.get(key);
      if (line.parentNode !== host.parentNode) host.after(line);
      const el = line.firstChild;
      el.className = part; el.textContent = s; el.style.fontSize = `${EM}px`;
      const w = el.getBoundingClientRect().width / EM || about(s, part);
      el.textContent = "";
      if (known.size > 500) known.clear();
      known.set(key, w);
      return w;
    } };
}

// Keeps the tiles of a screen fitted: by their words and, as the host changes, by their size. Where one has a curve (`curve`)
// and they are high enough for it, all leave their foot free, so that the pictures stand level. plan(tiles, sizes, width): the host's
// own way to fit them into its box(), which also places them (pages/appliances-home.js); shape: what else it depends on.
const CURVE_FROM = 190, CURVE_FOOT = 50;
export function fitter(host, { far = false, box = null, plan = null } = {}) {
  let cards = [], strip = false, shape = null, last = "";
  const ruler = rulerOf(host);
  function planned() {
    if (!cards.length) return;
    const tiles = cards.map((c) => ({ ...c.words(), curve: !!c.curve?.() })), sizes = sizesOf(host, far), key = JSON.stringify([box(), shape, sizes, tiles]);
    if (key === last && cards.every((c) => c.el.dataset.form)) return;
    last = key;
    const f = plan(tiles, sizes, ruler.width);
    cards.forEach((c, i) => c.fit(f, f.items[i]));
  }
  function fit() {
    if (plan) { planned(); return; }
    const w = cards[0]?.el.offsetWidth, full = cards[0]?.el.offsetHeight;
    if (!w || !full) return;
    const foot = full >= CURVE_FROM && cards.some((c) => c.curve?.()), h = foot ? full - CURVE_FOOT : full;
    host.toggleAttribute("data-curves", foot);
    const tiles = cards.map((c) => c.words()), sizes = sizesOf(host, far), key = JSON.stringify([w, h, strip, sizes, tiles]);
    if (key === last && cards.every((c) => c.el.dataset.form)) return;
    last = key;
    const f = fitTiles(tiles, { w, h }, sizes, { strip, width: ruler.width });
    cards.forEach((c, i) => c.fit(f, f.items[i]));
  }
  const seen = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
  seen?.observe(host);
  // A font that comes later has other widths.
  const again = () => { ruler.forget(); last = ""; fit(); };
  document.fonts?.addEventListener?.("loadingdone", again);
  return { width: ruler.width, set(list, o = {}) { cards = list; strip = !!o.strip; shape = o.shape ?? null; fit(); }, fit, destroy() { seen?.disconnect(); ruler.remove(); document.fonts?.removeEventListener?.("loadingdone", again); } };
}

// A machine at rest as its name; its state is a word of its own only where it is no plain rest.
export const NAME_CSS = `
.apn { min-width: 0; min-height: var(--h-ctl); max-width: 100%; margin: 0; padding: 0 16px; border: 0; border-radius: var(--r-ctl); background: none; box-shadow: inset 0 0 0 1px var(--divider); color: var(--muted); font: inherit; font-size: var(--t-lead); text-align: left;
  display: flex; align-items: center; gap: 8px; }
.apn .nm { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.apn .st { flex: none; color: var(--faint); }
.apn .pw { flex: none; font-variant-numeric: tabular-nums; white-space: nowrap; }
.apn .pw i { font-style: normal; font-size: .82em; }
`;
export function nameOf(tag, machine) {
  const el = document.createElement(tag);
  if (tag === "button") el.type = "button";
  el.className = "apn";
  el.innerHTML = '<span class="nm"></span><span class="st"></span><span class="pw"></span>';
  const [nm, st, pw] = el.children;
  return { el,
    write(ctx, m, now) {
      const s = lines(ctx, m, now);
      text(nm, m.name);
      const beside = besideName(ctx, m);
      text(st, beside); watts(pw, s.power);
      const label = [m.name, beside || s.big, ...(isKnown(s.power) ? [s.power] : [])].join(", ");
      if (tag === "button" && el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
    },
    destroy() { el.remove(); },
  };
}

// "8 not running": in the plural form of the language, from its own keys.
export function restingCount(ctx, machines) {
  const count = machines.length;
  // That it does not run is said only of what tells it.
  if (machines.some(untold)) return ctx.t("ng.appliances.more_count", { count });
  const key = `ng.appliances.resting.${new Intl.PluralRules(ctx.lang).select(count)}`, said = ctx.t(key, { count });
  return said === key ? ctx.t("ng.appliances.resting.other", { count }) : said;
}
