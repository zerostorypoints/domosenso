// The Ambient page (`ambient`): what the Ramka shows while nobody uses it. The layout follows the
// screen: across the room (ambient-far.js), near the sofa or in the hand (ambient-near.js), and
// with no room sensor in the config (ambient-empty.js); each in landscape and in portrait, which
// is CSS only, so turning the iPad keeps every card mounted and the route as it was.
//
// One pass controller survives navigation to the Dashboard. Ambient owns the mounted view.
// One design, two distances: the screens are Ambient's own, built to be read from across the room
// (pages/ambient-climate.js, -air, -photos, -calendar, each registered as `ambient-<id>`); the
// Dashboard's pages are never shown here. A list id names its screen (`climate` is ambient-climate),
// so the helpers and Settings keep their ids; a tap on a screen opens its Dashboard page (data-go).
//
// Rotation is opt-in (the screen's `rotate` helper): normal stops get 20 s in the
// `rotation` list in Ambient's chrome, `overview` being the layout above and every other id an
// Ambient screen (an id without a registered, available screen is skipped). The overview shows the parts Settings leaves in
// (PARTS), whatever the list holds. Not in the list or with nothing to show, it gives way to the list's first other screen;
// as the only screen it shows every part.
// It never writes a helper, it waits while a sheet is open, and the screen without a sensor does
// not turn. The header is the title alone (read from across the room): the date on the overview, the
// screen's title on a rotation step.
//
// The music (pages/ambient-music.js, the package's input_select.<p>_music_mode): in takeover mode,
// while the player plays, the music screen stands in for the screen on show and the rotation waits;
// when the player stops, Ambient returns to the screen it left. A swipe up or down leaves the music
// for the next or previous screen until the player stops. In rotation mode `music` joins the list
// while the player plays.
//
// The pause (the header's button, while the screens turn): the screen on show stays until somebody ends it, also when the
// music or an appliance asks for the screen; what the screen turns by itself, as its photos, goes on. It belongs to this
// browser, outlives a visit to the Dashboard and a swipe (the next screen stays too), and ends when nothing turns any more.
//
// The appliances (pages/ambient-appliances.js, the screen's `appliances_mode`): `appliances` in the list is one screen, all
// rooms and, left and right, each of them; `appliances:<space id>` is the step of a space that is active. In takeover mode a space where a machine is active claims the screen as the music
// does; several claims alternate (core/ambient-takeover.js), and a swipe sends away the one on screen.
import { formatDate } from "../../lib/i18n.js";
import { registerPage, pageOf, hasPage } from "../shell/pages.js";
import { sensorRooms } from "./ambient-cards.js";
import { FAR } from "./ambient-far.js";
import { NEAR } from "./ambient-near.js";
import { EMPTY } from "./ambient-empty.js";
import { musicMode, musicHelperIds, MUSIC_STEP } from "./ambient-music.js";
import { activeSpaces, applianceClaims, applianceHelperIds, APPLIANCES_STEP } from "./ambient-appliances.js";
import { isAsleep } from "./appliances.js";
// Ambient's own screens register themselves on import.
import { weatherPage, weatherViews } from "../widgets/weather.js";
import "./ambient-climate.js";
import "./ambient-air.js";
import "./ambient-photos.js";
import "./ambient-calendar.js";
import { plantTimes } from "./ambient-plants.js";
import { STATUS_CSS, eventVisible, hasMachines, shortcutHtml } from "./ambient-status.js";
import { watchDuty, entitiesOf as statusEntities } from "./status.js";
import { playerShows } from "../widgets/mini-card.js";
import { machineIds, needsUntil } from "../widgets/appliance-data.js";
import { openMachine } from "../widgets/appliance-sheet.js";
import { createBatch } from "./ambient-batch.js";
import { createPass, STEP_MS } from "../core/ambient-pass.js";
import { createTakeover, MAX_WAIT_MS } from "../core/ambient-takeover.js";
import "./ambient-plan.js";

export { STEP_MS };
const LAYOUTS = { far: FAR, near: NEAR, empty: EMPTY };

const CSS = `
${STATUS_CSS}
.amb { display: flex; flex-direction: column; gap: var(--gap); }
.amb-base, .amb-step { flex: 1; }
.amb-shortcuts[hidden] { display: none; }
/* The overview's photo, tapped: a window as the timer's, on a surface of its own. */
.amb dialog { width: 90%; height: 90%; padding: 20px; border: 0; border-radius: var(--r-card); background: var(--surface); color: var(--text); box-shadow: var(--shadow-pop); }
.amb dialog[open] { display: flex; flex-direction: column; gap: 16px; }
.amb dialog::backdrop { background: var(--backdrop); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.amb dialog img { flex: 1; min-height: 0; width: 100%; object-fit: contain; }
.amb dialog div { flex: none; display: flex; justify-content: flex-end; gap: 10px; }
.amb dialog button { min-height: 52px; padding: 10px 24px; }
.amb dialog button:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.amb { position: relative; height: 100%; min-height: 0; }
.amb-base { display: grid; gap: var(--gap); height: 100%; min-height: 0; }
.amb-base > *, .amb-group > * { min-width: 0; min-height: 0; }
.amb-group { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: var(--gap); }
.amb-step { height: 100%; min-height: 0; }
.amb-base[hidden], .amb-step[hidden], .amb-base > [hidden], .amb-group > [hidden] { display: none; }
/* The screens' dots are the app's pager (shell/pager.js); while they show, the stage sets --rot-gutter
   and the content keeps clear of it. A screen that bleeds (the photo) fills the whole stage: the
   app's stage is its frame, and one that lays out its own content (music) keeps the gutter itself. */
.amb { padding-right: var(--rot-gutter, 0px); box-sizing: border-box; }
.stage[data-bleed] .amb { position: static; }
`;

// The mounted Ambient of each card config: the header reads the step on screen from it.
const SHOWN = new WeakMap();
// The takeovers a swipe sent away, for the card's life: a visit to the Dashboard or a dark screen brings none back.
const DISMISSED = new WeakMap();

// The music takeover's step, and the screen that shows a step: `ambient-<id>` (the rotation's `music`
// is the music screen). Never a Dashboard page. A step `<id>:<sub>` is one of several screens of a page, which
// gets the sub (subOf).
const TAKEOVER = "ambient-music";
export const screenOf = (step) => {
  const [id] = step.split(":");
  return id === MUSIC_STEP ? TAKEOVER : id.startsWith("ambient-") ? id : `ambient-${id}`;
};
const subOf = (step) => (step.includes(":") ? step.slice(step.indexOf(":") + 1) : undefined);

// Who asks for the screen now, for core/ambient-takeover.js.
function claimsOf(ctx) {
  const music = musicMode(ctx) === "takeover" && hasPage(TAKEOVER, ctx) ? [{ id: TAKEOVER, key: "playing" }] : [];
  return ctx.settings?.appliances_mode === "takeover" && !isAsleep(ctx) ? [...music, ...applianceClaims(ctx)] : music;
}
// The spaces that are screens because something in them is active.
const joining = (ctx) => (ctx.settings?.appliances_mode === "active" ? activeSpaces(ctx) : []);

// The overview's parts, in the order Settings lists them. `status`: the shortcuts to a machine that needs somebody.
export const PARTS = ["photos", "climate", "weather", "air", "music", "calendar", "status"];
// Those this screen's layout can show and the home has. A part that is a line of another part's card (`within`) goes with that card.
export function overviewParts(ctx) {
  const kind = kindOf(ctx), has = new Set(), hidden = ctx.settings?.overview_hidden ?? [];
  for (const card of LAYOUTS[kind].cards(ctx.config ?? {})) {
    has.add(card.part);
    if (!hidden.includes(card.part)) for (const [part, opt] of Object.entries(card.within ?? {})) if (card.opts[opt]) has.add(part);
  }
  if (kind !== "empty" && hasMachines(ctx)) has.add("status");
  return PARTS.filter((part) => has.has(part));
}
// Those not left out in Settings (the helper `overview_hidden`).
export function overviewShown(ctx) {
  const hidden = ctx.settings?.overview_hidden ?? [];
  return new Set(overviewParts(ctx).filter((part) => !hidden.includes(part)));
}
// Of these, the ones with something to show now. With none the overview would be black.
function overviewNow(c) {
  const now = { status: () => !!shortcutHtml(c), calendar: () => eventVisible(c), music: () => playerShows(c, c.config.media.player) };
  return [...overviewShown(c)].filter((part) => now[part]?.() ?? true);
}
const overviewBlank = (c) => overviewNow(c).length === 0;
// Whether another screen of `list` stands in for the overview: it is not in the list, or it has nothing to show.
const overviewAside = (c, list) => !list.includes("overview") || overviewBlank(c);
const partsKey = (s) => (s ? [...s].join(",") : "*");

export const kindOf = (ctx) =>
  sensorRooms(ctx.config).length === 0 ? "empty" : ctx.placement === "far" ? "far" : "near";

// The screens: the rotation list (rotation on or off), each id once, with the pages that are not
// registered left out; overview alone when the list is empty and on the screen without a sensor. The appliances
// join it while they are active, if so set: at its end while it turns, else right after the screen it starts with, so
// that one swipe up reaches them.
export function stepsOf(ctx, kind = kindOf(ctx)) {
  const joined = joining(ctx).map((c) => c.id);
  if (kind === "empty") {
    const views = weatherViews(ctx.config);
    const chosen = [...new Set(ctx.settings?.rotation ?? [])].filter(id => id === "overview" ||
      (views.includes(id) && hasPage(screenOf(id), ctx)));
    return [...(chosen.length ? chosen : ["overview"]), ...joined];
  }
  const ids = (ctx.settings.rotation ?? []).filter((id, i, all) =>
    all.indexOf(id) === i && (id === "overview" || (id !== "ambient" && hasPage(screenOf(id), ctx))));
  const list = ids.length ? ids : ["overview"];
  // Turning, the screen of all rooms shows what works; a room beside it would be there twice.
  if (ctx.settings.rotate) list.push(...(list.includes(APPLIANCES_STEP) ? [] : joined));
  else if (joined.length) {
    const others = [...list];
    // It starts with the overview, else with the list's first other screen.
    const start = (overviewAside(ctx, others) && others.find((id) => id !== "overview")) || "overview";
    others.splice(others.indexOf(start) + 1, 0, ...joined);
    list.splice(0, list.length, ...others);
  }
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
    // Only low cards left (the music, the event): they keep their height and stand in the middle, not at the top of an empty screen.
    const middle = kept.tracks.every((t) => /^\d+px$/.test(t)) ? " align-content: center;" : "";
    return `.amb[data-layout="${layout.id}"][data-orient="${o}"] > .amb-base { grid-template-columns: ${g.columns}; grid-template-rows: ${kept.tracks.join(" ")}; grid-template-areas: ${areas};${middle} }`;
  });
  for (const a of has) rules.push(`.amb-base > [data-area="${a}"] { grid-area: ${a}; }`);
  return `${CSS}\n${rules.join("\n")}`;
}

// Mounts a layout's cards into `base` (in their groups) through the app's `widget`, sets the grid
// into `style` and the layout's id on `root`; returns the widgets' handles. `parts` (a Set) leaves out a card
// whose `part` is not among them; without it every card shows, as on Home (pages/home.js). `vanished` is called when a
// card hid itself and none is left.
export function buildLayout({ root, base, style }, layout, config, widget, parts = null, vanished = null) {
  base.replaceChildren();
  const list = layout.cards(config).filter((c) => !parts || parts.has(c.part)).map((c) => {
    const off = Object.entries(c.within ?? {}).filter(([part]) => parts && !parts.has(part)).map(([, opt]) => [opt, undefined]);
    return off.length ? { ...c, opts: { ...c.opts, ...Object.fromEntries(off) } } : c;
  });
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
  const changed = () => {
    reflow();
    if (mounted.every((m) => m.el.hidden)) vanished?.();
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
    cards.push(widget(card.widget, el, card.opts?.hideIdle ? { ...card.opts, onVisible: changed } : card.opts));
  }
  reflow();
  root.dataset.layout = layout.id;
  return cards;
}

const stepPage = (ctx) => {
  const id = SHOWN.get(ctx.config)?.step;
  return id && id !== "overview" ? pageOf(screenOf(id)) : null;
};
const stepSub = (ctx) => subOf(SHOWN.get(ctx.config)?.step ?? "");

export const AMBIENT = {
  // Updated by what the pages find by themselves (shell/pages.js `watch`); it finds nothing of its own.
  watch: () => [],
  // A screen that bleeds (the photo) takes the whole stage, the header lying on it (the app sets data-bleed).
  bleed(ctx) {
    const page = stepPage(ctx);
    return !!(typeof page?.bleed === "function" ? page.bleed(ctx) : page?.bleed);
  },
  // The views of the screen on show: its page's, else one.
  views(ctx) {
    const page = stepPage(ctx);
    return SHOWN.get(ctx.config)?.progress?.n ?? page?.views?.(ctx, stepSub(ctx)) ?? 1;
  },
  // Which of them is on show, for the app's pager.
  view(ctx) {
    return SHOWN.get(ctx.config)?.progress?.at ?? SHOWN.get(ctx.config)?.view?.() ?? stepPage(ctx)?.view?.(ctx) ?? -1;
  },
  // The screens and the one on show, for the app's pager: null while they do not turn.
  screens(ctx) {
    return SHOWN.get(ctx.config)?.dots ?? null;
  },
  // For the header's button: whether the turning is paused; null where there is nothing to pause.
  paused(ctx) {
    return SHOWN.get(ctx.config)?.paused ?? null;
  },
  title(ctx) {
    const page = stepPage(ctx);
    if (page) return page.title?.(ctx, stepSub(ctx), SHOWN.get(ctx.config)?.view?.()) ?? "";
    return formatDate(ctx.hass, new Date(), { weekday: "long", day: "numeric", month: "long" });
  },

  mount(host, ctx, { widget, session = {} }) {
    const shown = { step: "overview" };
    const duty = watchDuty(refresh);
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
    root.append(base, stepEl);
    const shortcuts = document.createElement("div");
    shortcuts.className = "amb-shortcuts";
    root.append(shortcuts);
    let lastShortcuts = "";
    host.append(style, root);

    let kind = null, shows = null, cards = [], step = null, taken = null, rest = null;
    const pass = session.pass ??= createPass({ refresh: () => session.refresh?.() });
    session.refresh = refresh;
    if (!DISMISSED.has(ctx.config)) DISMISSED.set(ctx.config, new Map());
    const dismissed = DISMISSED.get(ctx.config), takeover = createTakeover({ refresh, stepMs: STEP_MS, memory: dismissed });
    const batch = session.batch ??= createBatch({ refresh: () => session.refresh?.() });
    let preview, local, popup;
    function closePicture() {
      popup?.remove();
      popup = null;
      pass.hold("picture", false);
    }
    function enlarge(thumbnail) {
      // A shared thumbnail can show a better-fitting neighbour of the current HA image.
      const url = thumbnail.shadowRoot?.querySelector("img")?.src;
      if (!url || popup) return;
      pass.hold("picture", true);
      popup = document.createElement("dialog");
      popup.innerHTML = '<img alt=""><div><button class="btn" data-go="photos"></button><button class="btn" data-close-photo autofocus></button></div>';
      popup.querySelector("img").src = url;
      popup.querySelector("[data-close-photo]").textContent = ctx.t("ng.shell.close");
      popup.querySelector("[data-go]").textContent = ctx.t("ng.rail.photos");
      popup.addEventListener("cancel", closePicture);
      root.append(popup);
      popup.showModal();
    }
    const visibility = () => {
      const hidden = document.visibilityState === "hidden";
      pass.hold("hidden", hidden);
      takeover.hold(hidden);
    };
    document.addEventListener("visibilitychange", visibility);
    visibility();
    const sensorIds = () => {
      const config = ctx.config ?? {};
      return [...sensorRooms(config).map((r) => r.co2), config.air_limits?.raised, config.air_limits?.high].filter(Boolean);
    };
    const helperIds = () => ["placement", "rotate", "rotation", "photo_mode", "photo_title", "photo_date", "photo_ink", "photo_vignette", "photo_exif", "photo_shadow", "overview_hidden", "hidden"].map((k) => ctx.config?.helpers?.[k]).filter(Boolean);

    // The layout's cards, mounted through the app; the grid follows the cards the config has.
    // A card left by itself, the last one: the overview may have to give way (not from inside the card's own update).
    let gone = null;
    const vanished = () => { clearTimeout(gone); gone = setTimeout(refresh, 0); };
    function build(c, next, parts, signature) {
      for (const h of cards) h.destroy();
      const mount = (name, host, opts) => widget(name, host, name === "photo" && preview
        ? { ...opts, local:preview, failed:batch.failed } : opts);
      const config = c.config ?? {};
      const layoutConfig = eventVisible(c) ? config : { ...config, calendar:null };
      cards = buildLayout({ root, base, style }, LAYOUTS[next], layoutConfig, mount, parts, vanished);
      kind = next;
      shows = signature;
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
      if (id === shown.step && (id === "overview" || (step && step.local === local?.entry))) return;
      leaveStep();
      shown.step = id;
      shown.view = null;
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
      const handle = pageOf(screenOf(id)).mount(view, c, { widget: tracked, pass, batch, local, sub: subOf(id) }) ?? {};
      step = { id, handle, widgets, local:local?.entry };
      shown.view = handle.view;
      base.hidden = true;
      stepEl.hidden = false;
    }

    function update(c) {
      ctx = c;
      const next = kindOf(c);
      root.dataset.orient = c.size?.orientation ?? "landscape";
      // An overview that is not in the list or has nothing to show is not shown: the list's other screens stand in, or all its cards.
      const blank = overviewBlank(c), joined = joining(c),
        // What has only joined the list for now is no reason to give up the overview.
        extra = joined.map((s) => s.id),
        steps = stepsOf(c, next), others = overviewAside(c, steps) ? steps.filter((id) => id !== "overview") : [];
      const selected = others.some((id) => !extra.includes(id)) ? others : steps;
      duty.update(c);
      // A space leaves the list by itself when its last finished load is old, and a shortcut goes the same way.
      clearTimeout(rest);
      const until = Math.min(...joined.map((s) => s.until), needsUntil(c, new Date()) ?? Infinity);
      rest = Number.isFinite(until) ? setTimeout(refresh, Math.min(MAX_WAIT_MS, Math.max(0, until - Date.now()))) : null;
      const asleep = c.config.screen?.tablet && c.state("input_select." + c.config.prefix + "_mode").value === "off";
      const rotate = !!c.settings?.rotate && (next !== "empty" || selected.some(id => weatherViews(c.config).includes(id))) && !asleep;
      if (!rotate) session.pause = null;
      const paused = session.pause ?? null;
      pass.pause(!!paused);
      // Paused, only what had the screen keeps it; a silent claim remembers that it was sent away.
      taken = takeover.sync(paused ? claimsOf(c).map((claim) => (claim.id === paused.on ? claim : { ...claim, silent: true })) : claimsOf(c));
      // Once it has left (a swipe, its own end) it asks like any other: the screen that came in its place stays.
      if (paused) paused.on = taken;
      // Filter the automatic pass before arranging interleaved photos. The dashboard,
      // settings and a dedicated single-view radar remain available even on dry days.
      const skipRadar = rotate && !(paused && pass.snapshot().key === "radar") && selected.length > 1 && selected.includes("radar") &&
        weatherViews(c.config).includes("radar") && !weatherPage(c, "radar").hasPrecipitation(root, c.size);
      const ids = skipRadar ? selected.filter(id => id !== "radar") : selected;
      pass.hold("manual", !rotate);
      pass.hold("takeover", !!taken);
      pass.hold("sheet", !!c.sheet);
      const raw = ids.map(id => ({ key:id, page:id,
        dwellsMs: id === "plants" && rotate ? plantTimes(c) : [STEP_MS] }));
      // Nothing turns: from a space that has left, back towards the first screen, not on to one nobody chose.
      if (!rotate) pass.back((key) => !key.startsWith(`${APPLIANCES_STEP}:`) || ids.includes(key));
      let interleaved, stops;
      pass.sync(raw, JSON.stringify([rotate, c.settings.rotation, c.settings.photo_mode]), (list, passId, current) => {
        interleaved = batch.sync(c, passId, rotate ? ids : []);
        stops = batch.arrange(list, current);
        return stops;
      });
      pass.hold("dashboard", false);
      if (selected === others && !stops.some(s => s.key === pass.snapshot().key)) pass.move("screen", 1);
      const { key, view } = pass.snapshot();
      const stop = stops.find(s => s.key === key);
      const id = taken ?? stop?.page ?? "overview";
      const oldPreview = preview;
      local = interleaved && id === "photos" ? batch.picture(key,view) : null;
      batch.prepare(local ? key : null, view);
      preview = interleaved && id === "overview" ? batch.picture("overview",0) : null;
      if (popup && (id !== "overview" || oldPreview?.entry !== preview?.entry ||
          (!preview && !c.state(c.config.photo.image).available))) closePicture();
      shown.progress = local ? { n:stop.dwellsMs.length, at:view } : null;
      const parts = blank ? null : overviewShown(c);
      // Without the pass's photo the card goes, unless it is all there is.
      if (interleaved && !preview && !blank && overviewNow(c).some((part) => part !== "photos")) parts.delete("photos");
      const actions = id === "overview" && next !== "empty" ? shortcutHtml(c) : "";
      if (actions !== lastShortcuts) shortcuts.innerHTML = lastShortcuts = actions;
      const signature = JSON.stringify([partsKey(parts), eventVisible(c), preview?.url, preview?.generation]);
      if (next !== kind || shows !== signature) build(c, next, parts, signature);
      const same = id === shown.step;
      show(id, c);
      if (same) step?.handle.update?.(c);
      shown.paused = rotate && (stops.length > 1 || paused) ? !!paused : null;
      shown.dots = stops.length < 2 || !rotate || taken ? null : { n:stops.length, at:stops.findIndex(s => s.key === key) };
    }

    function refresh() {
      if (typeof ctx.refresh === "function") ctx.refresh();
      else update(ctx);
    }
    root.addEventListener("ramka-view", () => pass.move("view", 0));
    function pause() {
      session.pause = session.pause ? null : { on: taken };
      refresh();
    }
    function moveScreen(delta) {
      // The swipe leaves the takeover on screen: for the other one, or for the screen beside the one it covers.
      const sent = taken;
      if (!sent || !takeover.dismiss()) {
        pass.move("screen", delta);
        // The same space may be a screen of the list too, by itself or as the home's only one: on past it, else the swipe
        // would change nothing.
        const next = pass.snapshot().key, only = next === APPLIANCES_STEP && sent?.startsWith(`${APPLIANCES_STEP}:`) && pageOf(screenOf(next)).views(ctx) < 2;
        if (sent && (next === sent || only)) pass.move("screen", delta);
      }
      refresh();
    }
    function stepView(dir) {
      const page = pageOf(screenOf(shown.step));
      if (local) {
        pass.move("view", dir);
        refresh();
        return;
      }
      if ((page?.views?.(ctx, subOf(shown.step)) ?? 1) < 2) return;
      if (shown.step === "plants" && ctx.settings.rotate) {
        pass.move("view", dir);
        refresh();
      } else {
        if (step?.handle.step) step.handle.step(dir);
        else page.step?.(dir);
        pass.move("view", 0);
      }
    }

    root.dataset.step = "overview";
    update(ctx);
    return {
      update,
      screen: moveScreen, step: stepView, pause, enlarge, closePicture,
      // A click on what a step opens itself, or on the overview's shortcut to a machine. False leaves it to the app.
      tap(path) {
        if (!path.includes(root)) return false;
        const machine = !step && path.find((n) => n.dataset?.appliance);
        return machine ? openMachine(ctx, machine.dataset.appliance) : !!step?.handle.tap?.(path);
      },
      // A hosted card on the step on show (the music's visual) gets every hass.
      onHass(h) { step?.handle.onHass?.(h); },
      onCover(c) { step?.handle.onCover?.(c); },
      // The app destroys the widgets it mounted (the layout's and a step's) before this.
      destroy() {
        batch.prepare();
        clearTimeout(gone);
        clearTimeout(rest);
        takeover.destroy();
        // The music comes back with Ambient while it plays.
        dismissed.delete(TAKEOVER);
        pass.hold("dashboard", true);
        closePicture();
        duty.destroy();
        session.refresh = null;
        document.removeEventListener("visibilitychange", visibility);
        step?.handle.destroy?.();
        step = null;
        if (SHOWN.get(ctx.config) === shown) SHOWN.delete(ctx.config);
      },
      get entities() {
        return [...sensorIds(), ...helperIds(), ...(ctx.config.calendar?.entities ?? []),
          ...statusEntities(ctx), ctx.config.photos?.image, ctx.config.photos?.albums,
          // What Energy's screens depend on may come after the page.
          ...(ctx.config.energy_page ? ["sensor.installation_diagram", "sensor.energy_solar_forecast"] : []),
          ctx.config.plants?.page_s, ...musicHelperIds(ctx.config), ...applianceHelperIds(ctx.config), ...(ctx.config.appliances_page ? machineIds(ctx) : []), ...(step?.handle.entities ?? [])].filter(Boolean);
      },
    };
  },
};

registerPage("ambient", AMBIENT);
