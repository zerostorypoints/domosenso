// The Ambient page (`ambient`): what the Ramka shows while nobody uses it. The layout follows the
// screen: across the room (ambient-far.js), near the sofa or in the hand (ambient-near.js), and
// with no room sensor in the config (ambient-empty.js); each in landscape and in portrait, which
// is CSS only, so turning the iPad keeps every card mounted and the route as it was.
//
// The screens are the `rotation` list (Ambient's chrome), whether rotation is on or off: a swipe up
// or down (shell/gestures.js, through the app) moves to the next or previous one, and the current
// screen is `shown.step`, the one state that rotation and swipes both move. A swipe restarts the
// rotation's 20 s timer. Left and right step the views of the screen on show (a page's `views` and
// `step`; the overview has one); a screen that steps its views says so with a `ramka-view` event,
// which restarts the timer too. A screen is mounted afresh each time it is shown, so it starts on
// its first view.
//
// One design, two distances: the screens are Ambient's own, built to be read from across the room
// (pages/ambient-climate.js, -air, -photos, -calendar, each registered as `ambient-<id>`); the
// Dashboard's pages are never shown here. A list id names its screen (`climate` is ambient-climate),
// so the helpers and Settings keep their ids; a tap on a screen opens its Dashboard page (data-go).
//
// Rotation is opt-in (the screen's `rotate` helper): on, Ambient turns every 20 s through the
// `rotation` list in Ambient's chrome, `overview` being the layout above and every other id an
// Ambient screen (an id without a registered, available screen is skipped). A list without `overview`
// still starts on the overview (the layout above) and leaves it at the first turn, after 20 s, for
// the list's first page; from then on it turns through the list only and does not come back to it.
// It never writes a helper, it waits while a sheet is open, and the screen without a sensor does
// not turn. The header is the title alone (read from across the room): the date on the overview, the
// screen's title on a rotation step.
//
// The music (pages/ambient-music.js, the package's input_select.<p>_music_mode): in takeover mode,
// while the player plays, the music screen stands in for the screen on show and the rotation waits;
// when the player stops, Ambient returns to the screen it left. A swipe up or down leaves the music
// for the next or previous screen until the player stops. In rotation mode `music` joins the list
// while the player plays.
import { formatDate } from "../../lib/i18n.js";
import { registerPage, pageOf, hasPage } from "../shell/pages.js";
import { sensorRooms } from "./ambient-cards.js";
import { FAR } from "./ambient-far.js";
import { NEAR } from "./ambient-near.js";
import { EMPTY } from "./ambient-empty.js";
import { musicMode, musicHelperIds, MUSIC_STEP } from "./ambient-music.js";
// Ambient's own screens register themselves on import.
import "./ambient-climate.js";
import "./ambient-air.js";
import "./ambient-photos.js";
import "./ambient-calendar.js";
import "./ambient-plants.js";
import "./ambient-plan.js";

export const STEP_MS = 20000;
const LAYOUTS = { far: FAR, near: NEAR, empty: EMPTY };

const CSS = `
.amb { position: relative; height: 100%; min-height: 0; }
.amb-base { display: grid; gap: var(--gap); height: 100%; min-height: 0; }
.amb-base > *, .amb-group > * { min-width: 0; min-height: 0; }
.amb-group { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: var(--gap); }
.amb-step { height: 100%; min-height: 0; }
.amb-base[hidden], .amb-step[hidden], .rotdots[hidden], .amb-base > [hidden], .amb-group > [hidden] { display: none; }
/* A column on the right edge: Ambient screens change with up/down swipes. */
.rotdots { position: absolute; z-index: 15; right: 10px; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; align-items: center; gap: 8px; pointer-events: none; }
.rotdots i { width: 8px; height: 8px; border-radius: 50%; background: var(--faint); opacity: .5; }
.rotdots i.cur { opacity: 1; background: var(--text); height: 16px; border-radius: 4px; }
/* A screen that bleeds (the photo) fills the whole stage: the app's stage is its frame. */
.stage[data-bleed] .amb { position: static; }
/* Rotation on: a right gutter holds the dot column, so it never lies on a card (28px, the dots centred in it). */
.amb.rot { padding-right: 28px; box-sizing: border-box; --rot-gutter: 28px; }
/* A screen that bleeds and lays out its own content (music) keeps --rot-gutter free on its right. */
/* On the photo the column sits where it does elsewhere (the page's edge + 10 px into the gutter) in a translucent pill. */
.stage[data-bleed] .rotdots { right: calc(var(--page-edge) + 10px); padding: 8px 4px; border-radius: 12px; background: var(--scrim); }
.stage[data-bleed] .rotdots i { background: var(--on-photo); }
`;

// The mounted Ambient of each card config: the header reads the step on screen from it.
const SHOWN = new WeakMap();

// The music takeover's step, and the screen that shows a step: `ambient-<id>` (the rotation's `music`
// is the music screen). Never a Dashboard page.
const TAKEOVER = "ambient-music";
export const screenOf = (id) => (id === MUSIC_STEP ? TAKEOVER : id.startsWith("ambient-") ? id : `ambient-${id}`);
const takeoverOn = (ctx) => musicMode(ctx) === "takeover" && hasPage(TAKEOVER, ctx);

// The screens the overview's cards follow: the rotation list as set (overview and music aside); an
// empty list sets nothing, so every card shows.
export function overviewScreens(ctx) {
  const ids = (ctx.settings?.rotation ?? []).filter((id) => id && id !== "overview" && id !== MUSIC_STEP);
  return (ctx.settings?.rotation ?? []).length ? new Set(ids) : null;
}
const screensKey = (s) => (s ? [...s].sort().join(",") : "*");

export const kindOf = (ctx) =>
  sensorRooms(ctx.config).length === 0 ? "empty" : ctx.placement === "far" ? "far" : "near";

// The screens: the rotation list (rotation on or off), each id once, with the pages that are not
// registered left out; overview alone when the list is empty and on the screen without a sensor.
export function stepsOf(ctx, kind = kindOf(ctx)) {
  if (kind === "empty") return ["overview"];
  const ids = (ctx.settings.rotation ?? []).filter((id, i, all) =>
    all.indexOf(id) === i && (id === "overview" || (id !== "ambient" && hasPage(screenOf(id), ctx))));
  const list = ids.length ? ids : ["overview"];
  if (musicMode(ctx) === "rotation" && hasPage(TAKEOVER, ctx) && !list.includes(MUSIC_STEP)) list.push(MUSIC_STEP);
  return list;
}

// A grid's areas with the cards it lacks, every area kept a rectangle: a missing cell takes the
// nearest card in its row that sits in that row only, else the cell above, else the cell below; a cell
// still empty the card beside it in its row, when every area stays a rectangle (the photo alone
// takes the whole grid). A grid with no card at all stays empty (".").
// Every area's cells fill its bounding box (CSS grid areas must be rectangles); empty cells aside.
function rectangles(grid) {
  const box = new Map();
  grid.forEach((row, y) => row.forEach((a, x) => {
    if (a == null) return;
    const b = box.get(a) ?? { x0: x, x1: x, y0: y, y1: y, n: 0 };
    box.set(a, { x0: Math.min(b.x0, x), x1: Math.max(b.x1, x), y0: Math.min(b.y0, y), y1: Math.max(b.y1, y), n: b.n + 1 });
  }));
  return [...box.values()].every((b) => (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1) === b.n);
}

export function fillAreas(rows, has) {
  const grid = rows.map((r) => r.trim().split(/\s+/));
  const rowsOf = new Map();
  grid.forEach((cells, y) => cells.forEach((a) => { if (!rowsOf.has(a)) rowsOf.set(a, new Set()); rowsOf.get(a).add(y); }));
  const local = (a) => a != null && has.has(a) && rowsOf.get(a).size === 1;
  const out = [];
  grid.forEach((cells, y) => {
    const row = cells.map((a, x) => {
      if (has.has(a)) return a;
      for (let d = 1; d < cells.length; d += 1) {
        for (const n of [cells[x - d], cells[x + d]]) if (local(n)) return n;
      }
      return null;
    });
    out.push(row.map((a, x) => a ?? out[y - 1]?.[x] ?? null));
  });
  // Cells with nothing above them: the cell below, from the bottom up, kept only while every area
  // stays a rectangle.
  const below = out.map((r) => [...r]);
  for (let y = below.length - 2; y >= 0; y -= 1) below[y] = below[y].map((a, x) => a ?? below[y + 1][x]);
  const up = rectangles(below) ? below : out;
  // Cells still empty: the nearest card in the row, kept only while every area stays a rectangle.
  const sideways = up.map((row) => row.map((a, x) => {
    if (a != null) return a;
    for (let d = 1; d < row.length; d += 1) {
      for (const n of [row[x - d], row[x + d]]) if (n != null) return n;
    }
    return null;
  }));
  const filled = rectangles(sideways);
  return (filled ? sideways : up).map((r) => r.map((a) => a ?? ".").join(" "));
}

// A grid's track list ("minmax(0, 1fr) 1fr 88px") as its tracks, split at the spaces outside brackets.
export function splitTracks(list) {
  const out = [];
  let depth = 0, cur = "";
  for (const ch of String(list).trim()) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (/\s/.test(ch) && depth === 0) { if (cur) out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

// The rows a grid keeps for the cards on show: a row with no card of its own (only cards that span
// other rows too, like the photo, or none) is dropped with its track, so the cards left keep the
// heights the layout gives them relative to each other instead of one card growing into the empty
// row. A row stays when dropping it would leave a card with no row.
export function collapseRows(rows, tracks, has) {
  const grid = rows.map((r) => r.trim().split(/\s+/));
  const keep = grid.map(() => true);
  for (let y = grid.length - 1; y >= 0; y -= 1) {
    const shown = [...new Set(grid[y].filter((a) => has.has(a)))];
    const elsewhere = (a) => grid.some((r, i) => i !== y && keep[i] && r.includes(a));
    if (shown.every(elsewhere) && keep.filter(Boolean).length > 1) keep[y] = false;
  }
  return { rows: rows.filter((_, y) => keep[y]), tracks: tracks.filter((_, y) => keep[y]) };
}

function gridCss(layout, has) {
  const rules = ["landscape", "portrait"].map((o) => {
    const g = layout.grid[o];
    const kept = collapseRows(g.areas, splitTracks(g.rows), has);
    const areas = fillAreas(kept.rows, has).map((r) => `"${r}"`).join(" ");
    return `.amb[data-layout="${layout.id}"][data-orient="${o}"] > .amb-base { grid-template-columns: ${g.columns}; grid-template-rows: ${kept.tracks.join(" ")}; grid-template-areas: ${areas}; }`;
  });
  for (const a of has) rules.push(`.amb-base > [data-area="${a}"] { grid-area: ${a}; }`);
  return `${CSS}\n${rules.join("\n")}`;
}

// Mounts a layout's cards into `base` (in their groups) through the app's `widget`, sets the grid
// into `style` and the layout's id on `root`; returns the widgets' handles. `screens` (a Set of
// rotation ids) leaves out a card whose `screen` is not among them; without it every card shows. The
// interim Home (pages/home.js) draws the near-the-sofa layout with it.
export function buildLayout({ root, base, style }, layout, config, widget, screens = null) {
  base.replaceChildren();
  const list = layout.cards(config).filter((c) => !screens || !c.screen || screens.has(c.screen));
  const groups = new Map();
  const cards = [];
  const mounted = [];
  // The grid follows the cards on show: a card that hides itself (the player while nothing plays)
  // leaves its cell to its neighbours, so no slot stays empty.
  const reflow = () => {
    const has = new Set(mounted.filter((m) => !m.el.hidden).map((m) => m.card.group ?? m.card.area));
    for (const g of groups.values()) g.hidden = ![...g.children].some((c) => !c.hidden);
    style.textContent = gridCss(layout, has);
  };
  for (const card of list) {
    let parent = base;
    if (card.group) {
      if (!groups.has(card.group)) {
        const g = document.createElement("div");
        g.className = "amb-group";
        g.dataset.group = card.group;
        g.dataset.area = card.group;
        base.append(g);
        groups.set(card.group, g);
      }
      parent = groups.get(card.group);
    }
    const el = document.createElement("div");
    el.dataset.area = card.area;
    el.dataset.widget = card.widget;
    parent.append(el);
    mounted.push({ card, el });
    cards.push(widget(card.widget, el, card.opts?.hideIdle ? { ...card.opts, onVisible: reflow } : card.opts));
  }
  reflow();
  root.dataset.layout = layout.id;
  return cards;
}

// The mounted Ambient's controls, for the page-level `views` and `step` the app calls.
let LIVE = null;

const stepPage = (ctx) => {
  const id = SHOWN.get(ctx.config)?.step;
  return id && id !== "overview" ? pageOf(screenOf(id)) : null;
};

export const AMBIENT = {
  // A screen that bleeds (the photo) takes the whole stage, the header lying on it (the app sets data-bleed).
  bleed(ctx) {
    const page = stepPage(ctx);
    return !!(typeof page?.bleed === "function" ? page.bleed(ctx) : page?.bleed);
  },
  // The views of the screen on show: its page's, else one.
  views(ctx) {
    const page = stepPage(ctx);
    return page?.views?.(ctx) ?? 1;
  },
  step(dir) {
    LIVE?.stepView(dir);
  },
  title(ctx) {
    const page = stepPage(ctx);
    if (page) return page.title?.(ctx) ?? "";
    return formatDate(ctx.hass, new Date(), { weekday: "long", day: "numeric", month: "long" });
  },

  mount(host, ctx, { widget }) {
    const shown = { step: "overview" };
    SHOWN.set(ctx.config, shown);
    const style = document.createElement("style");
    style.dataset.ambient = "";
    const root = document.createElement("div");
    root.className = "amb";
    const base = document.createElement("div");
    base.className = "amb-base";
    const stepEl = document.createElement("div");
    stepEl.className = "amb-step";
    stepEl.hidden = true;
    const dots = document.createElement("div");
    dots.className = "rotdots";
    dots.hidden = true;
    root.append(base, stepEl, dots);
    host.append(style, root);

    let kind = null, shows = null, cards = [], step = null, due = false, goto = null, wasRotate = !!ctx.settings?.rotate, timer = null;
    // The takeover: the screen it stands in for, and a swipe that left it (until the player stops).
    let left = null, dismissed = false;
    const sensorIds = () => {
      const config = ctx.config ?? {};
      return [...sensorRooms(config).map((r) => r.co2), config.air_limits?.raised, config.air_limits?.high].filter(Boolean);
    };
    const helperIds = () => ["placement", "rotate", "rotation"].map((k) => ctx.config?.helpers?.[k]).filter(Boolean);

    // The layout's cards, mounted through the app; the grid follows the cards the config has.
    function build(c, next) {
      for (const h of cards) h.destroy();
      const screens = next === "empty" ? null : overviewScreens(c);
      cards = buildLayout({ root, base, style }, LAYOUTS[next], c.config ?? {}, widget, screens);
      kind = next;
      shows = screensKey(screens);
    }

    // A rotation step: overview shows the layout; another id mounts that page in its place.
    function leaveStep() {
      if (!step) return;
      for (const h of step.widgets) h.destroy();
      step.handle.destroy?.();
      step = null;
      stepEl.replaceChildren();
    }
    function show(id, c) {
      if (id === shown.step && (id === "overview" || step)) return;
      leaveStep();
      shown.step = id;
      root.dataset.step = id;
      if (id === "overview") {
        base.hidden = false;
        stepEl.hidden = true;
        return;
      }
      const view = document.createElement("div");
      view.className = "view";
      stepEl.append(view);
      const widgets = [];
      const tracked = (name, el, opts) => { const h = widget(name, el, opts); widgets.push(h); return h; };
      const handle = pageOf(screenOf(id)).mount(view, c, { widget: tracked }) ?? {};
      step = { id, handle, widgets };
      base.hidden = true;
      stepEl.hidden = false;
    }

    function update(c) {
      ctx = c;
      const next = kindOf(c);
      if (next !== kind || (next !== "empty" && screensKey(overviewScreens(c)) !== shows)) build(c, next);
      root.dataset.orient = c.size?.orientation ?? "landscape";
      const steps = stepsOf(c, next);
      const takeover = takeoverOn(c);
      if (!takeover) dismissed = false;
      const music = takeover && !dismissed;
      let id = shown.step === TAKEOVER ? left ?? "overview" : shown.step;
      if (music) due = false;                             // the rotation waits under the music
      const rotate = !!c.settings?.rotate;
      if (wasRotate && !rotate) id = "overview";          // turning rotation off goes back to the overview
      wasRotate = rotate;
      if (goto) { id = goto; goto = null; due = false; }
      else if (due) {
        due = false;
        if (!c.sheet && steps.length > 1) id = steps[(steps.indexOf(id) + 1) % steps.length];
      }
      if (id !== "overview" && !steps.includes(id)) id = "overview";
      if (music) { left = id; id = TAKEOVER; } else left = null;
      const same = id === shown.step;
      show(id, c);
      if (same) step?.handle.update?.(c);
      dots.hidden = steps.length < 2 || !rotate || music;
      root.classList.toggle("rot", !dots.hidden);
      dots.innerHTML = dots.hidden ? "" : steps.map((s) => `<i class="${s === id ? "cur" : ""}"></i>`).join("");
    }

    // Each turn asks the app for a full render: a fresh ctx (is a sheet open?) and a new header.
    const startTimer = () => {
      clearInterval(timer);
      timer = setInterval(() => {
        if (!ctx.settings?.rotate) return;
        due = true;
        if (typeof ctx.refresh === "function") ctx.refresh(); else update(ctx);
      }, STEP_MS);
    };
    startTimer();
    // A screen stepped its own views (a left/right swipe, a tap on its "+N"): the 20 s count from now.
    root.addEventListener("ramka-view", () => startTimer());

    // A manual move (a swipe up or down): to the next or previous screen of the list, the rotation's
    // 20 s counted from now. From the overview when it is not in the list: the first or the last.
    function moveScreen(delta) {
      const steps = stepsOf(ctx);
      const from = shown.step === TAKEOVER ? left : shown.step;
      if (shown.step === TAKEOVER) dismissed = true;
      else if (steps.length < 2 && steps[0] === from) return;
      const at = steps.indexOf(from);
      const n = steps.length;
      goto = steps[at < 0 ? (delta > 0 ? 0 : n - 1) : (at + delta + n) % n];
      startTimer();
      if (typeof ctx.refresh === "function") ctx.refresh(); else update(ctx);
    }
    function stepView(dir) {
      const page = pageOf(screenOf(shown.step));
      if ((page?.views?.(ctx) ?? 1) > 1) page.step?.(dir);
    }
    const live = { stepView };
    LIVE = live;

    root.dataset.step = "overview";
    update(ctx);
    return {
      update,
      screen: moveScreen,
      // A hosted card on the step on show (the music's visual) gets every hass.
      onHass(h) { step?.handle.onHass?.(h); },
      // The app destroys the widgets it mounted (the layout's and a step's) before this.
      destroy() {
        clearInterval(timer);
        if (LIVE === live) LIVE = null;
        step?.handle.destroy?.();
        step = null;
        if (SHOWN.get(ctx.config) === shown) SHOWN.delete(ctx.config);
      },
      get entities() { return [...sensorIds(), ...helperIds(), ...musicHelperIds(ctx.config), ...(step?.handle.entities ?? [])]; },
    };
  },
};

registerPage("ambient", AMBIENT);
