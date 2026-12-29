// The appliances in Ambient (`ambient-appliances`, SPEC-101, SPEC-111): first every room with every device (mountHome of
// pages/appliances-home.js), and left and right, as on Climate, each room (an Area). A room is built
// to be read from across a kitchen: the machine large, its name, and the largest thing of all the time left or
// that it can be emptied. What works takes the room; what rests beside it is smaller and dimmed; if all rest they are equal.
// More than three machines are one screen too (widgets/appliance-layout.js): those that are on large, or as tiles where they
// are more than three; the ones at rest are one quiet line. If all rest they are equal tiles, or names.
//
// A tap on a device opens its window over the screen, as on the page (widgets/appliance-sheet.js); beside them it opens the space's page.
//
// Ambient (pages/ambient.js) has it as the step `appliances` from the rotation list. The step `appliances:<space id>` opens
// on that room (the page's `sub`): by the screen's `appliances_mode` while something in it is active
// (`active`), or instead of the screen on show, as the music (`takeover`).
import { registerPage } from "../shell/pages.js";
import { active, activeUntil, displayWord, lines, meterIds, runs, spaces as every } from "../widgets/appliance-data.js";
import { mountMachine } from "../widgets/appliance.js";
import { wideOf } from "../widgets/appliance-fit.js";
import { columnsFor, isOn, layoutOf } from "../widgets/appliance-layout.js";
import { openMachine } from "../widgets/appliance-sheet.js";
import { TILE_CSS, arrange, fitter, restingCount, sizesOf, text, tile, weightOf, widthOf } from "../widgets/appliance-tile.js";
import { FAR_LARGE } from "../design/tokens.js";
import { mountHome } from "./appliances-home.js";
import { APPLIANCES, isResting } from "./appliances.js";

export const APPLIANCES_STEP = "appliances";
const TICK_MS = 15000;

const CSS = `
.aap { height: 100%; min-height: 0; display: grid; gap: var(--gap); grid-template: minmax(0, 1fr) / var(--shares); cursor: pointer; }
.aap[data-orient="portrait"] { grid-template: var(--shares) / minmax(0, 1fr); }
/* For what is in the card, cqw is a hundredth of its inner width. --most: the large text's limit; it is as large as its words let it be. */
.aac { position: relative; overflow: hidden; min-width: 0; min-height: 0; padding: 20px 26px 22px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card);
  container-type: inline-size; display: grid; column-gap: 24px; --room: 150cqw; --most: min(var(--v-apl), 14.5vh);
  grid-template: "nm ph" auto "pic pic" minmax(0, 1fr) "big big" auto "sm sm" auto / minmax(0, 1fr) auto; }
.aac .nm { grid-area: nm; font-size: min(var(--t-scr-time), 8.6cqw); font-weight: 500; letter-spacing: -.01em; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aac .ph { grid-area: ph; font-size: min(var(--t-scr-time), 8.6cqw); line-height: 1.25; color: var(--muted); white-space: nowrap; }
.aac .pic { grid-area: pic; position: relative; min-width: 0; min-height: 0; margin: 6px 0 10px; }
/* The words of all cards stand on the same lines, whatever their size. */
.aac .big { grid-area: big; display: flex; align-items: flex-end; height: calc(var(--most) * 1.1); font-size: min(var(--most), calc(98cqw / var(--whole))); line-height: 1.1; font-weight: 300; letter-spacing: -.035em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.aac .sm { grid-area: sm; min-height: 1.35em; font-size: min(var(--t-scr-cond), 9cqw, calc(98cqw / var(--whole, 1))); line-height: 1.35; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.aac[data-weight="alert"] .big { color: var(--alert); }
.aac[data-weight="rest"] :is(.nm, .big) { color: var(--muted); }
.aap[data-orient="portrait"] .aac[data-words="beside"] .nm { font-size: min(var(--t-scr-time), 6cqw); }
.aap[data-orient="landscape"] .aac[data-dim] .nm { font-size: min(var(--t-scr-time), 13cqw); }
.aac[data-dim] .pic { opacity: .5; }
.aap[data-orient="landscape"] .aac[data-dim] .pic { height: 74%; align-self: end; }
.aac[data-dim] .big { font-size: min(var(--t-scr-big), calc(98cqw / var(--whole))); }
.aac .pic { transition: opacity .5s ease; }

/* Room to the side of the machine: the words beside it, broken between words. */
.aac[data-words="beside"] { padding: 20px 34px 24px; column-gap: 0; grid-template: "nm nm" auto "pic ." minmax(0, 1fr) "pic ph" auto "pic big" auto "pic sm" auto "pic ." minmax(0, 1.2fr) / 54% minmax(0, 1fr); }
.aac[data-words="beside"] :is(.ph, .big, .sm) { margin-left: 3cqw; }
.aac[data-words="beside"] .ph { font-size: min(var(--t-scr-time), 5.5cqw); }
.aac[data-words="beside"] .sm { font-size: min(var(--t-scr-time), 5cqw, calc(42cqw / var(--whole, 1))); margin-top: 14px; }
.aac[data-words="beside"] .big { display: block; height: auto; white-space: normal; font-size: min(var(--most), calc(42cqw / var(--w))); }
.aac[data-words="beside"][data-dim] .big { font-size: min(var(--t-scr-big), calc(42cqw / var(--w))); }
/* Three upright: a row is too low for a line above the machine, and for two lines of the large text. */
.aap[data-orient="portrait"][data-count="3"] .aac { padding: 14px 30px; grid-template: "pic ." minmax(0, 1fr) "pic nm" auto "pic ph" auto "pic big" auto "pic sm" auto "pic ." minmax(0, 1fr) / 54% minmax(0, 1fr); }
.aap[data-orient="portrait"][data-count="3"] .nm { margin-left: 3cqw; font-size: min(var(--t-scr-time), 5.5cqw); }
.aap[data-orient="portrait"][data-count="3"] .pic { margin: 0; }
.aap[data-orient="portrait"][data-count="3"] .sm { margin-top: 4px; }
.aap[data-orient="portrait"][data-count="3"] .big { font-size: min(var(--most), calc(42cqw / var(--whole))); white-space: nowrap; }
.aap[data-count="1"] .aac { --most: var(--v-scr-hero); }
.aap[data-count="1"] .big { font-weight: 200; }

/* A long name among more than three: lines of its own, as many in every card, so that the machines stand level. */
.aap[data-long] .aac .nm { font-size: min(var(--t-scr-name), 7.4cqw); line-height: 1.2; min-height: calc(var(--nl) * 1.2em); white-space: normal; text-wrap: balance; overflow: visible; }
.aap[data-long] .aac[data-words="under"] { grid-template: "nm nm" auto "ph ph" auto "pic pic" minmax(0, 1fr) "big big" auto "sm sm" auto / minmax(0, 1fr) auto; }
.aap[data-long] .aac[data-words="under"] .ph { font-size: min(var(--t-scr-name), 7.4cqw); min-height: 1.25em; }
.aap[data-long] .aac[data-words="under"]:has(.ph[hidden]) .nm { min-height: calc(var(--nl) * 1.2em + 1.25em); }
.aap[data-long][data-orient="portrait"] .aac[data-words="beside"] .nm { font-size: min(var(--t-scr-name), 5cqw); min-height: 0; }
.aap[data-long][data-orient="portrait"][data-count="3"] .aac[data-words="beside"] .nm { font-size: min(var(--t-scr-name), 4.2cqw); }

/* More than three. The line at rest stands under them all, across the columns. */
.aap .aaq { grid-column: 1 / -1; padding: 0 4px; font-size: var(--t-scr-line); line-height: 1.4; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aap[data-grid] { grid-template: repeat(var(--rows), minmax(0, 1fr)) / repeat(var(--cols), minmax(0, 1fr)); }
${TILE_CSS}`;

const available = (ctx) => APPLIANCES.available(ctx);
// A space of nothing but simple devices never comes by itself: nobody waits for a speaker, and music has its own screen.
// What nothing tells the work of has nothing to say from across the room.
const allSpaces = (ctx) => every(ctx, { all: false });
const spaces = (ctx) => allSpaces(ctx).filter((s) => s.machines.some(runs));
const spaceOf = (ctx, sub) => allSpaces(ctx).find((s) => s.id === sub) ?? null;
const stepId = (space) => `${APPLIANCES_STEP}:${space.id}`;

// The spaces where something is active: the step's id, and until when (activeUntil).
export function activeSpaces(ctx, now = Date.now()) {
  if (!available(ctx)) return [];
  return spaces(ctx).map((s) => ({ id: stepId(s), until: activeUntil(s, now) })).filter((c) => c.until !== null);
}

// What each machine was last heard of doing, per card: entity -> {space, said: state and run}. A sensor that is gone (the template
// entities reloaded, one after the other) is still in it, so that its return is no news; of those the last ones are kept.
const HEARD = new WeakMap();
const AWAY_MOST = 40;
// The takeover's claims (core/ambient-takeover.js). The key is what a swipe's dismissal lasts for: every machine's state
// and its run, so that the next load is another one also when nobody saw it begin. One that is offline counts as what it
// did before, as does one whose sensor is gone. A space that may be active for all we know is silent, not over.
export function applianceClaims(ctx, now = Date.now()) {
  if (!available(ctx)) return [];
  if (!HEARD.has(ctx.config)) HEARD.set(ctx.config, new Map());
  const heard = HEARD.get(ctx.config), all = spaces(ctx), here = new Set();
  for (const s of all) for (const m of s.machines.filter(runs)) {
    const said = m.state === "offline" ? heard.get(m.entity)?.said ?? "" : `${m.state}:${m.since?.getTime() ?? ""}`;
    here.add(m.entity);
    // Set anew it is the newest.
    heard.delete(m.entity);
    heard.set(m.entity, { space: s.id, said });
  }
  const away = [...heard.keys()].filter((e) => !here.has(e));
  for (const e of away.splice(0, Math.max(0, away.length - AWAY_MOST))) heard.delete(e);
  const missing = new Set(away.map((e) => heard.get(e).space));
  const keyOf = (id) => [...heard].filter(([, h]) => h.space === id).map(([e, h]) => `${e}:${h.said}`).sort().join();
  const claims = all.map((s) => {
    const until = activeUntil(s, now), silent = until === null;
    return silent && !missing.has(s.id) && !s.machines.some((m) => runs(m) && m.state === "offline") ? null : { id: stepId(s), key: keyOf(s.id), until, silent };
  }).filter(Boolean);
  for (const id of missing) if (!all.some((s) => s.id === id)) claims.push({ id: stepId({ id }), key: keyOf(id), until: null, silent: true });
  return claims;
}
export const applianceHelperIds = (config) => [config?.helpers?.appliances_mode, config?.helpers?.appliances_motion].filter(Boolean);

export const AMBIENT_APPLIANCES = {
  available: (ctx) => available(ctx) && allSpaces(ctx).length > 0,
  // The room on show; all of them are the appliances.
  title: (ctx, sub, view) => {
    const rooms = allSpaces(ctx), room = view === undefined ? rooms.find((s) => s.id === sub) : rooms.length === 1 ? rooms[0] : rooms[view - 1];
    return room?.title ?? ctx.t("ng.rail.appliances");
  },
  // All rooms, then each; a home of one room has that room.
  views: (ctx) => { const n = allSpaces(ctx).length; return n > 1 ? n + 1 : 1; },

  mount(host, ctx, { sub }) {
    // The room on show (null: all of them) is kept by its id: a room that comes or goes moves nobody.
    let room = sub ?? null, shown, part = null;
    const rooms = () => allSpaces(ctx);
    const root = document.createElement("div");
    root.style.height = "100%";
    root.dataset.go = "appliances";
    host.append(root);
    // What the machines of the room it came for did last: news there bring that room back.
    const said = new Map();
    function news(all) {
      let any = false;
      for (const m of all.find((s) => s.id === sub)?.machines.filter(runs) ?? []) {
        if (m.state === "offline") continue;
        const now = `${m.state}:${m.since?.getTime() ?? ""}`;
        any ||= said.has(m.entity) && said.get(m.entity) !== now;
        said.set(m.entity, now);
      }
      return any;
    }
    function draw(c) {
      ctx = c;
      const all = rooms(), back = sub && news(all) && room !== sub;
      if (back) room = sub;
      // A room somebody turned to and that is gone gives way to all; the one a machine called for waits for it.
      if (room !== null && room !== sub && !all.some((s) => s.id === room)) room = null;
      const next = room ?? (all.length === 1 ? all[0].id : null);
      if (part && next === shown) { part.update(ctx); return; }
      part?.destroy();
      shown = next;
      if (next === null) delete root.dataset.sub; else root.dataset.sub = next;
      part = next === null ? mountHome(root, ctx, { far: true }) : mountRoom(root, ctx, next);
      if (back) root.dispatchEvent(new Event("ramka-view", { bubbles: true, composed: true }));
    }
    draw(ctx);
    return {
      update: draw,
      onCover(c) { ctx = c; part.onCover(c); },
      tap(path) { const el = path.find((n) => n.dataset?.appliance); return !!el && openMachine(ctx, el.dataset.appliance); },
      view: () => rooms().findIndex((s) => s.id === room) + 1,
      step(dir) {
        const ids = [null, ...rooms().map((s) => s.id)], n = ids.length;
        if (n < 3) return;
        room = ids[(Math.max(0, ids.indexOf(room)) + dir + n) % n];
        draw(ctx);
        root.dispatchEvent(new Event("ramka-view", { bubbles: true, composed: true }));
      },
      destroy() { part.destroy(); host.replaceChildren(); },
      get entities() { return [...new Set([...rooms().flatMap((s) => s.machines.map((m) => m.entity)), ...part.entities])]; },
    };
  },
};

// One room.
function mountRoom(host, ctx, sub) {
  const style = document.createElement("style"), root = document.createElement("div");
  style.textContent = CSS;
  root.className = "aap";
  host.append(style, root);
  const cards = new Map();         // machine id -> {form, el, update(m)?, destroy()}; a tile or name also write()
  const line = document.createElement("div"), fitted = fitter(root, { far: true });
  line.className = "aaq";
  let entities = [];

  const options = (m) => ({ machine: m, word: displayWord(ctx, m), motion: ctx.settings?.appliances_motion ?? "full", size: "far", asleep: isResting(ctx) });

  function build(m) {
    const el = document.createElement("div");
    el.className = "aac"; el.dataset.appliance = m.id;
    el.innerHTML = '<div class="nm"></div><div class="ph"></div><div class="pic"></div><div class="big"></div><div class="sm"></div>';
    const parts = Object.fromEntries(["nm", "ph", "big", "sm"].map((k) => [k, el.querySelector(`.${k}`)]));
    const picture = mountMachine(el.querySelector(".pic"), options(m));
    return { el, parts, update: (one) => picture.update(options(one)), destroy() { picture.destroy(); el.remove(); } };
  }
  const small = (m) => { const it = tile("div", m); it.el.dataset.appliance = m.id; return it; };
  const MAKE = { large: build, tile: small };

  // Whether a name of the large ones is too long for its line, which it shares with the phase where the words are under the picture.
  function isLong(large, upright) {
    const { w = 1280 } = ctx.size ?? {}, n = large.length, inner = (upright ? w - 48 : (w - 48) / n - 14) - 52, under = !upright && n > 1 || upright && n === 1;
    const size = Math.min(parseFloat(FAR_LARGE["--t-scr-time"]), inner * (under ? .086 : .06)), room = upright && n === 3 ? inner * .42 : inner;
    root.style.setProperty("--nl", large.some((m) => widthOf(m.name) * 1.08 * Math.min(parseFloat(FAR_LARGE["--t-scr-name"]), inner * .074) > inner) ? 2 : 1);
    return large.some((m) => (widthOf(m.name) * 1.08 + (under && m.phase ? widthOf(lines(ctx, m, new Date(), { paid: false }).phase) + .8 : 0)) * size > room);
  }

  // As many names as the line holds, the number that may follow them included.
  function fit(rest) {
    const em = parseFloat(FAR_LARGE["--t-scr-line"]), most = ((ctx.size?.w ?? 1280) - 60) / em / 1.06;
    const all = widthOf(`${ctx.t("ng.appliances.rest_label")}: `), names = rest.map((m) => widthOf(`${m.name} · `));
    if (all + names.reduce((a, b) => a + b, 0) <= most) return rest.length;
    let n = 0, w = all + widthOf(`+${rest.length}`);
    while (w + names[n] <= most) w += names[n++];
    return n;
  }
  // A number alone is a sentence; after names it says how many more.
  const lineOf = ({ names, more }) => !names.length ? restingCount(ctx, more) : `${ctx.t("ng.appliances.rest_label")}: ${[...names.map((m) => m.name), ...(more.length ? [`+${more.length}`] : [])].join(" · ")}`;

  function write({ el, parts }, m, now) {
    const s = lines(ctx, m, now, { paid: false });
    el.dataset.weight = weightOf(m);
    text(parts.nm, m.name);
    // What it does; a time alone does not say what it is the time to.
    text(parts.ph, s.phase || (m.state !== "done" && s.status !== s.big ? s.status : ""));
    text(parts.big, s.big);
    parts.big.style.setProperty("--w", Math.max(...s.big.split(" ").map(widthOf)).toFixed(2));
    parts.big.style.setProperty("--whole", widthOf(s.big).toFixed(2));
    // One line: when, or that nothing is heard of the machine, the last of them; and what its meter shows.
    const said = [(m.contact === false ? s.small.at(-1) : s.small[0]) ?? "", s.meter].filter(Boolean).join(" · ");
    text(parts.sm, said, true);
    parts.sm.style.setProperty("--whole", Math.max(1, widthOf(said)).toFixed(2));
  }

  function draw() {
    const now = new Date(), all = spaceOf(ctx, sub)?.machines ?? [], works = (m) => active(m, now) || (!runs(m) && isOn(m));
    const upright = ctx.size?.orientation === "portrait";
    const plan = layoutOf(all, { far: true, fit });
    const { large, tiles } = plan, n = large.length;
    const on = large.filter(works).length, mixed = all.length === n && on > 0 && on < n;
    root.dataset.count = n;
    root.dataset.orient = upright ? "portrait" : "landscape";
    root.toggleAttribute("data-long", all.length > n && n > 0 && isLong(large, upright));
    root.toggleAttribute("data-grid", !n && all.length > 0);
    // One that works beside two at rest has half the room.
    root.style.setProperty("--shares", large.map((m) => `${mixed && works(m) ? (on > 1 ? 1.5 : 2) : 1}fr`).join(" ") || "1fr");
    const { w = 1280, h = 800 } = ctx.size ?? {};
    const cols = columnsFor(tiles.length, w - 48, h - 150, wideOf(tiles, sizesOf(root, true), fitted.width) + 14);
    root.style.setProperty("--cols", cols);
    root.style.setProperty("--rows", Math.ceil(tiles.length / cols) || 1);
    const forms = [...large.map((m) => ["large", m]), ...tiles.map((m) => ["tile", m])];
    const els = forms.map(([form, m]) => {
      let card = cards.get(m.id);
      if (card?.form !== form) { card?.destroy(); cards.set(m.id, card = { ...MAKE[form](m), form }); } else card.update?.(m);
      if (form !== "large") card.write(ctx, m, now, { far: true });
      else {
        card.el.toggleAttribute("data-dim", mixed && !works(m));
        card.el.dataset.words = (upright ? n > 1 : n === 1 || (n === 2 && mixed && works(m))) ? "beside" : "under";
        write(card, m, now);
      }
      return card.el;
    });
    for (const [id, card] of cards) if (!forms.some(([, m]) => m.id === id)) { card.destroy(); cards.delete(id); }
    line.hidden = !plan.names.length && !plan.more.length;
    text(line, line.hidden ? "" : lineOf(plan));
    arrange(root, [...els, line]);
    fitted.set(tiles.map((m) => cards.get(m.id)));
    entities = all.flatMap((m) => [m.entity, ...meterIds(m)]);
  }

  // The minutes go down, and a finished load comes to rest, without a word from Home Assistant.
  const timer = setInterval(draw, TICK_MS);
  draw();
  return {
    update(c) { ctx = c; draw(); },
    onCover(c) { ctx = c; draw(); },
    destroy() {
      clearInterval(timer); fitted.destroy();
      for (const card of cards.values()) card.destroy();
      cards.clear();
      host.replaceChildren();
    },
    get entities() { return entities; },
  };
}

registerPage("ambient-appliances", AMBIENT_APPLIANCES);
