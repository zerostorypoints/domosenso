// The appliances page's row of rooms (SPEC-101): the whole home and each of its rooms as a large button, always in the same
// place, so that the way into a room is also the way back. A button says what matters most in its room; where the screen is
// low or the rooms are many it is its name alone, in as many rows as they need: none hides behind a swipe.
import { strip, unstrip } from "../shell/strip.js";
import { icon } from "../shell/icons.js";
import { isIdle, lines, untold } from "./appliance-data.js";
import { widthOf } from "./appliance-fit.js";
import { rank } from "./appliance-layout.js";
import { text, arrange, weightOf } from "./appliance-tile.js";

const TICK_MS = 15000, LOW = 700;
const GAP = 14, CLOSE = 8, HIGH = 60, SLIM = 44;
// px of a button beside its words, the icon's share of it, and the words' sizes (--t-lead, --t-sub) with a little to spare.
const BESIDE = 38, ICON = 34, DOT = 15, NAME = 18.5, SAID = 14.6;

// The one machine of a room that is worth a word: what needs somebody, then what works, then what is on.
export const foremost = (machines) => [...machines].sort((a, b) => rank(a) - rank(b) || (weightOf(b) === "work") - (weightOf(a) === "work") || isIdle(b) - isIdle(a) || untold(a) - untold(b))[0];

// rooms: [{name, said}] -> how the buttons stand in a width: {cols, rows, icon, said, high}; high: of all rows.
export function roomsIn(rooms, w, low = false) {
  const n = rooms.length, name = Math.max(...rooms.map((r) => widthOf(r.name))) * NAME, said = Math.max(...rooms.map((r) => widthOf(r.said))) * SAID + DOT;
  const each = (w - (n - 1) * GAP) / n, two = BESIDE + Math.max(name, said);
  if (!low && each >= two) return { cols: n, rows: 1, icon: each >= two + ICON, said: true, high: HIGH };
  const slim = BESIDE - 10 + DOT, all = rooms.reduce((sum, r) => sum + slim + widthOf(r.name) * NAME, 0) + (n - 1) * CLOSE;
  // One row where the names have room as they are, each as wide as it needs; else rows of equal ones, as even as they go.
  const fit = Math.max(1, Math.floor((w + CLOSE) / (slim + name + CLOSE))), rows = all <= w ? 1 : Math.ceil(n / fit), cols = Math.ceil(n / rows);
  return { cols, rows, icon: rows === 1 && all + n * ICON <= w, said: false, high: rows * SLIM + (rows - 1) * CLOSE };
}

export const ROOMS_CSS = `
.apr { display: grid; gap: ${CLOSE}px; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); grid-auto-rows: ${SLIM}px; }
.apr[data-row] { display: flex; }
.apr[data-row] button { flex: 1 1 auto; height: ${SLIM}px; }
.apr[data-said] { grid-auto-rows: ${HIGH}px; gap: ${GAP}px; }
.apr[data-strip] button { flex: 1 0 auto; }
/* On its side a phone has no height for two rows: the rooms take the title's place beside the bell, the menu says the page. */
.stage[data-form="phone"]:not([data-upright]) .apr { position: absolute; z-index: 1; top: calc(0px - var(--h-ctl) - var(--page-gap)); left: 0; right: calc(var(--acts, 64px) + 12px); }
.stage[data-form="phone"]:not([data-upright]):has(.apr) h1 { opacity: 0; }
.apr button { --live: var(--faint); display: flex; align-items: center; gap: 12px; min-width: 0; margin: 0; padding: 0 14px; border: 0; border-radius: var(--r-ctl); background: var(--surface); box-shadow: var(--shadow-card); color: var(--text);
  font: inherit; font-size: var(--t-lead); line-height: 1.3; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.apr[data-said] button { padding: 0 18px; }
.apr:not([data-said]) button { justify-content: center; }
.apr button[data-weight="work"] { --live: var(--tungsten); }
.apr button:is([data-weight="wait"], [data-weight="on"]) { --live: currentColor; }
.apr button[data-weight="alert"] { --live: var(--alert); }
.apr svg { flex: none; width: 22px; height: 22px; opacity: .75; }
.apr:not([data-icons]) svg { display: none; }
.apr button > span { min-width: 0; }
.apr :is(b, small) { display: block; font-weight: 400; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apr b { font-weight: 500; }
.apr small { font-size: var(--t-sub); color: var(--muted); font-variant-numeric: tabular-nums; }
.apr:not([data-said]) small { display: none; }
.apr[data-said] [data-weight] small::before, .apr:not([data-said]) [data-weight] b::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 7px; border-radius: 50%; vertical-align: .08em; background: var(--live); }
.apr button[aria-pressed="true"] { background: var(--seg-selected-bg); color: var(--seg-selected-fg); box-shadow: var(--shadow-ctl); }
.apr button[aria-pressed="true"] small { color: inherit; opacity: .72; }
.apr button:focus-visible { outline: 2px solid var(--tungsten); outline-offset: 2px; }
`;

const counted = (ctx, count) => { const key = `ng.appliances.devices.${new Intl.PluralRules(ctx.lang).select(count)}`, said = ctx.t(key, { count }); return said === key ? ctx.t("ng.appliances.devices.other", { count }) : said; };

// homeId: the id that stands for the whole home. on: the room on show, null for the home. Returns its height for the page's own plan.
export function mountRooms(host, homeId) {
  const el = document.createElement("div"), buttons = new Map();
  el.className = "apr"; el.setAttribute("role", "group");
  host.append(el);
  let ctx = null, all = [], on = null, plan = { high: 0 };
  function draw() {
    const now = new Date(), { w = 1280, h = 800 } = ctx.size ?? {};
    const rooms = [{ id: homeId, name: ctx.t("ng.appliances.whole_home"), icon: "home", said: counted(ctx, all.reduce((n, s) => n + s.machines.length, 0)) },
      ...all.map((s) => { const m = foremost(s.machines); return { id: s.id, name: s.title, icon: s.icon, said: lines(ctx, m, now, { paid: false }).big, weight: weightOf(m) }; })];
    // A phone has one row that scrolls (shell/strip.js), whatever the number of rooms.
    const phone = ctx.form === "phone";
    plan = phone ? { cols: rooms.length, rows: 1, icon: false, said: false, high: ctx.size?.orientation === "portrait" ? SLIM : -GAP } : roomsIn(rooms, el.clientWidth || w - 100, h <= LOW);
    el.setAttribute("aria-label", ctx.t("ng.appliances.rooms"));
    el.style.setProperty("--cols", plan.cols);
    el.toggleAttribute("data-said", plan.said); el.toggleAttribute("data-row", !plan.said && plan.rows === 1); el.toggleAttribute("data-icons", plan.icon);
    const els = rooms.map((r) => {
      let b = buttons.get(r.id);
      if (!b) { buttons.set(r.id, b = document.createElement("button")); b.type = "button"; b.dataset.view = r.id; b.innerHTML = "<i hidden></i><span><b></b><small></small></span>"; }
      if (b.dataset.icon !== r.icon) { b.dataset.icon = r.icon; b.firstElementChild.outerHTML = icon(r.icon); }
      text(b.querySelector("b"), r.name, true); text(b.querySelector("small"), r.said, true);
      if (r.weight) b.dataset.weight = r.weight;
      b.setAttribute("aria-pressed", String((on ?? homeId) === r.id));
      return b;
    });
    for (const [id, b] of buttons) if (!rooms.some((r) => r.id === id)) { b.remove(); buttons.delete(id); }
    arrange(el, els);
    if (phone) strip(el, on ?? homeId); else unstrip(el);
  }
  el.addEventListener("click", (e) => { const b = e.target.closest?.("[data-view]"); if (b) ctx.go({ page: "appliances", sub: b.dataset.view }); });
  const timer = setInterval(draw, TICK_MS);
  return { get high() { return plan.high; },
    update(c, spaces, room) { ctx = c; all = spaces; on = room; draw(); },
    destroy() { clearInterval(timer); el.remove(); } };
}
