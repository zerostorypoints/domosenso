// Appliances (`appliances`, SPEC-101): the washers, dryers and dishwashers of the component appliances, one view
// per space of the home. A space is an Area of Home Assistant and the page's `sub`; the rail has an entry
// for each (shell/rail.js; one for all where they do not fit, then the header's switch leads to them).
//
// A machine is a card: its picture as it works (widgets/appliance.js) and beside it, large, what matters now: the time
// left, what it does, or that it can be emptied. One machine has the room to itself; two stand side by side; three too,
// with the words under the picture; more are views of three, turned by a swipe, which goes on into the next
// space. Upright they stand one above the other. The order is the home's; what works is brighter, what rests
// steps back. The words are widgets/appliance-data.js's; a tap opens the machine's sheet (widgets/appliance-sheet.js).
import { registerPage } from "../shell/pages.js";
import { RAIL_MOST, railFolds } from "../shell/rail.js";
import { esc } from "../widgets/base.js";
import { applianceIds, lines, machines as machinesOf, progress, sentence, settingIds, spaces } from "../widgets/appliance-data.js";
import { mountMachine } from "../widgets/appliance.js";
import { openMachine } from "../widgets/appliance-sheet.js";

const PER_VIEW = 3;
const TICK_MS = 15000;

const CSS = `
.apl { height: 100%; display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.apl .row { flex: 1; min-height: 0; display: grid; gap: var(--gap); grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
.apl[data-orient="portrait"] .row { grid-auto-flow: row; grid-auto-columns: auto; grid-template-columns: minmax(0, 1fr); grid-auto-rows: minmax(288px, 1fr); overflow-y: auto; scrollbar-width: none; }
.apl .none { padding: 18px 20px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); font-size: var(--t-body); color: var(--muted); }
.apl .dots { flex: none; display: flex; justify-content: center; gap: 8px; }
.apl .dots i { width: 7px; height: 7px; border-radius: 50%; background: var(--faint); opacity: .5; }
.apl .dots i.cur { background: var(--text); opacity: 1; }

/* The picture has a clear margin of its own (a tenth on each side), which needs no room: --room lets it hang over, so
   that the machine itself fills the cell. The cell begins a little before the card's padding: an open door may too. */
.apc { position: relative; overflow: hidden; min-width: 0; min-height: 0; margin: 0; padding: 22px 26px 18px; border: 0; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card);
  color: var(--text); font: inherit; text-align: left; cursor: pointer; display: grid; -webkit-tap-highlight-color: transparent;
  grid-template: "top top" 32px "pic say" minmax(0, 1fr) "set set" 24px / minmax(0, var(--pic)) minmax(0, 1fr); --pic: 67.5%; --room: 150cqw; --live: var(--faint); }
.apc > span, .apc .say > span { display: block; }
.apc[data-weight="work"] { --live: var(--tungsten); }
.apc[data-weight="wait"] { --live: var(--text); }
.apc[data-weight="alert"] { --live: var(--alert); }
.apc:focus-visible { outline: 2px solid var(--tungsten); outline-offset: -2px; }
.apc .top { grid-area: top; display: flex; align-items: center; gap: 14px; min-width: 0; }
.apc .nm { flex: 0 1 auto; min-width: 0; font-size: var(--t-sheet); font-weight: 500; letter-spacing: -.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apc .st { margin-left: auto; flex: none; font-size: var(--t-lead); color: var(--muted); display: flex; align-items: center; gap: 9px; }
.apc .st::before { content: ""; width: 9px; height: 9px; border-radius: 50%; background: var(--live); }
.apc .pic { grid-area: pic; position: relative; align-self: center; margin-left: -10px; width: calc(100% + 10px); max-height: 100%; aspect-ratio: 2 / 3; min-height: 0; min-width: 0; }
.apc .say { grid-area: say; align-self: center; min-width: 0; margin-left: 8px; container-type: inline-size; }
.apc .ph { font-size: var(--t-amb-now); color: var(--muted); margin-bottom: 6px; overflow-wrap: anywhere; }
/* As large as its longest word (--w, in em) lets it be: what is large must not break or be cut. */
.apc .big { --most: var(--v-l); font-size: min(var(--most), calc(100cqw / var(--w))); line-height: 1.06; font-weight: 300; letter-spacing: -.035em; font-variant-numeric: tabular-nums; }
.apc[data-weight="rest"] .big { --most: var(--v-s); letter-spacing: -.02em; }
.apc .bar { height: 4px; margin-top: 20px; border-radius: 2px; background: var(--divider); overflow: hidden; }
.apc .bar i { display: block; height: 100%; border-radius: 2px; background: var(--live); transform-origin: 0 50%; transition: transform .6s ease; }
.apc .sm { margin-top: 16px; font-size: min(var(--t-amb-pill), 14cqw); line-height: 1.45; color: var(--muted); font-variant-numeric: tabular-nums; }
.apc .sm span { display: block; }
.apc .sm span:first-child { color: var(--text); }
.apc .set { grid-area: set; align-self: end; font-size: var(--t-lead); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apc[data-weight="rest"] :is(.nm, .big) { color: var(--muted); }
.apc[data-weight="alert"] .big { color: var(--alert); }

/* One machine: the room is its own. */
.apl[data-count="1"][data-orient="landscape"] .apc { --pic: 54%; padding: 26px 34px; }
.apl[data-count="1"] .big { --most: var(--v-hero); font-weight: 200; }
.apl[data-count="1"] .apc[data-weight="rest"] .big { --most: var(--v-m); font-weight: 300; }
.apl[data-count="1"] .ph { font-size: var(--t-scr-time); }
.apl[data-count="1"] .sm { font-size: var(--t-sheet); }
.apl[data-count="1"] .bar { max-width: 420px; }

/* Three: the words under the picture, each on one line, so that the machines stand level. */
.apl[data-words="under"] .apc { grid-template: "top" 32px "pic" minmax(0, 1fr) "say" 170px "set" 30px / minmax(0, 1fr); padding: 20px 22px; }
.apl[data-words="under"] .pic { height: 100%; width: 100%; aspect-ratio: auto; margin-left: 0; }
.apl[data-words="under"] .say { align-self: start; margin-left: 0; padding-top: 4px; }
.apl:is([data-words="under"], [data-count="3"]) .big { font-size: min(var(--most), calc(100cqw / var(--whole))); white-space: nowrap; }
.apl[data-words="under"] .sm { display: flex; flex-wrap: wrap; column-gap: 12px; font-size: min(var(--t-amb-pill), 6.9cqw); }
/* Upright the height decides how large the machine is. */
.apl[data-orient="portrait"] .apc { --pic: 62%; }
.apl[data-orient="portrait"] .say { margin-left: 14px; }
.apl[data-orient="portrait"][data-count="3"] .apc { --pic: 40%; }
`;

const VIEW = new WeakMap();          // card config -> {space, at}: the view on show, for the card's life
let LIVE = null;                     // the mounted page, for the step the app calls on a swipe

const current = (ctx, all) => all.find((s) => s.id === ctx.route?.sub) ?? all[0] ?? null;
const knows = (ctx) => machinesOf(ctx).length > 0;
const viewsOf = (space) => Math.max(1, Math.ceil((space?.machines.length ?? 0) / PER_VIEW));
const dotOf = (space) => (space.machines.some((m) => m.state === "error") ? "alert" : space.machines.some((m) => m.state === "done") ? "routine" : undefined);
export const WEIGHT = { running: "work", delayed: "work", paused: "work", done: "wait", error: "alert" };
// About how wide a text is, in em of the font's light weight. Its digits are tabular: all as wide as one another.
const wide = (c) => (/[mwMW]/.test(c) ? .82 : /[ijl.\u00a0]/.test(c) ? .24 : /[frt]/.test(c) ? .34 : /[A-Z]/.test(c) ? .64 : /[0-9]/.test(c) ? .57 : .53);
export const widthOf = (text) => [...text].reduce((n, c) => n + (c === " " ? .24 : wide(c)), 0);

export const APPLIANCES = {
  available: (ctx) => !!ctx?.config?.appliances_page,
  title: (ctx) => current(ctx, spaces(ctx))?.title ?? ctx.t("ng.rail.appliances"),
  sentence(ctx) { const space = current(ctx, spaces(ctx)); return space ? sentence(ctx, space, new Date()) : ""; },
  rail(ctx) {
    const all = spaces(ctx), here = current(ctx, all);
    return all.map((s) => ({ sub: s.id, label: s.title, icon: s.icon, dot: dotOf(s), current: s === here }));
  },
  // Where the rail does not lead to every space, the header does.
  switch(ctx) { const all = APPLIANCES.rail(ctx); return railFolds(ctx) || all.length > RAIL_MOST ? all.map((e) => ({ sub: e.sub, label: e.label, on: e.current })) : []; },
  watch: applianceIds,
  // The views of every space in a row: a swipe at a space's last view leads to the next space.
  views: (ctx) => Math.max(1, spaces(ctx).reduce((n, s) => n + viewsOf(s), 0)),
  step(dir) { LIVE?.step(dir); },

  mount(host, ctx) {
    const { config } = ctx;
    const style = document.createElement("style"), root = document.createElement("div");
    style.textContent = CSS;
    root.className = "apl";
    root.innerHTML = '<div class="row"></div><div class="none"></div><div class="dots" role="img"></div>';
    host.append(style, root);
    const [row, none, dots] = root.children;
    const cards = new Map();         // machine id -> {el, parts, picture}
    let machines = [];

    function write(card, m, now) {
      const { el, parts } = card, s = lines(ctx, m, now), done = progress(m, now);
      const status = s.status === s.big ? "" : s.status;
      el.dataset.state = m.state;
      el.dataset.weight = WEIGHT[m.state] ?? "rest";
      text(parts.nm, m.name); text(parts.st, status, true); parts.st.hidden = !status && el.dataset.weight === "rest"; text(parts.ph, s.phase);
      text(parts.big, s.big); parts.big.style.setProperty("--w", Math.max(...s.big.split(" ").map(widthOf)).toFixed(2));
      parts.big.style.setProperty("--whole", widthOf(s.big).toFixed(2));
      list(parts.sm, s.small);
      text(parts.set, s.settings.join(" · "));
      parts.bar.hidden = done === null;
      if (done !== null) parts.bar.firstElementChild.style.transform = `scaleX(${+done.toFixed(4)})`;
      const label = [m.name, status, s.phase, s.big, ...s.small, ...s.settings].filter(Boolean).join(", ");
      if (el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
    }

    const options = (m) => ({ machine: m, motion: ctx.settings?.appliances_motion ?? "full", size: "page",
      asleep: isAsleep(ctx) });

    function build(m) {
      const el = document.createElement("button");
      el.type = "button"; el.className = "apc"; el.dataset.machine = m.id;
      el.setAttribute("aria-haspopup", "dialog");
      el.innerHTML = '<span class="top"><b class="nm"></b><span class="st"></span></span><span class="pic"></span>'
        + '<span class="say"><span class="ph"></span><span class="big"></span><span class="bar"><i></i></span><span class="sm"></span></span><span class="set"></span>';
      const parts = Object.fromEntries(["nm", "st", "ph", "big", "bar", "sm", "set"].map((k) => [k, el.querySelector(`.${k}`)]));
      return { el, parts, picture: mountMachine(el.querySelector(".pic"), options(m)) };
    }

    function draw() {
      const now = new Date(), space = current(ctx, spaces(ctx)), all = viewsOf(space);
      let view = VIEW.get(config);
      if (!view || view.space !== space?.id) VIEW.set(config, view = { space: space?.id, at: 0 });
      view.at = Math.min(view.at, all - 1);
      machines = space?.machines.slice(view.at * PER_VIEW, (view.at + 1) * PER_VIEW) ?? [];
      const upright = ctx.size?.orientation === "portrait";
      root.dataset.count = machines.length;
      root.dataset.orient = upright ? "portrait" : "landscape";
      root.dataset.words = machines.length > 2 && !upright ? "under" : "beside";
      none.hidden = !!space; row.hidden = !space;
      text(none, space ? "" : ctx.t(knows(ctx) ? "ng.appliances.none_here" : "ng.appliances.none"), true);
      for (const [id, card] of cards) if (!machines.some((m) => m.id === id)) { card.picture.destroy(); card.el.remove(); cards.delete(id); }
      machines.forEach((m, i) => {
        let card = cards.get(m.id);
        if (card) card.picture.update(options(m)); else cards.set(m.id, card = build(m));
        if (row.children[i] !== card.el) row.insertBefore(card.el, row.children[i] ?? null);
        write(card, m, now);
      });
      dots.hidden = all < 2;
      dots.setAttribute("aria-label", ctx.t("ng.appliances.view", { page: view.at + 1, pages: all }));
      dots.innerHTML = all < 2 ? "" : Array.from({ length: all }, (_, i) => `<i${i === view.at ? ' class="cur"' : ""}></i>`).join("");
    }

    function step(dir) {
      const all = spaces(ctx), flat = all.flatMap((s) => Array.from({ length: viewsOf(s) }, (_, at) => ({ space: s.id, at })));
      if (flat.length < 2) return;
      const here = VIEW.get(config), i = flat.findIndex((v) => v.space === here.space && v.at === here.at);
      const next = flat[(i + (dir < 0 ? -1 : 1) + flat.length) % flat.length];
      VIEW.set(config, next);
      if (next.space === here.space) draw(); else ctx.go({ page: "appliances", sub: next.space });
    }

    row.addEventListener("click", (e) => { const el = e.target.closest?.("[data-machine]"); if (el) openMachine(ctx, el.dataset.machine); });

    // The minutes go down without a word from Home Assistant.
    const timer = setInterval(() => { const now = new Date(); for (const m of machines) write(cards.get(m.id), m, now); }, TICK_MS);
    const live = { step };
    LIVE = live;
    draw();
    return {
      update(c) { ctx = c; draw(); },
      destroy() {
        clearInterval(timer);
        if (LIVE === live) LIVE = null;
        for (const card of cards.values()) card.picture.destroy();
        cards.clear();
        host.replaceChildren();
      },
      get entities() { return [...machines.flatMap((m) => [m.entity, ...settingIds(m)]), modeOf(config), config.helpers?.appliances_motion].filter(Boolean); },
    };
  },
};

export const modeOf = (config) => `input_select.${config.prefix}_mode`;
// Whether the wall tablet's screen is off: nothing moves then.
export const isAsleep = (ctx) => !!ctx.config.screen?.tablet && ctx.state(modeOf(ctx.config)).value === "off";
// A part without words is not there.
export function text(el, s, keep = false) {
  if (!keep) el.hidden = !s;
  if (el.textContent !== s) el.textContent = s;
}
export function list(el, items) {
  el.hidden = !items.length;
  const html = items.map((s) => `<span>${esc(s)}</span>`).join("");
  if (el.innerHTML !== html) el.innerHTML = html;
}

registerPage("appliances", APPLIANCES);
