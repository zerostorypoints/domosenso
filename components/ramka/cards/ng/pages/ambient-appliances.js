// The appliances in Ambient (`ambient-appliances`, SPEC-101): one screen per space (an Area; the page's `sub`), built
// to be read from across a kitchen: the machine large, its name, and the largest thing of all the time left or
// that it can be emptied. What works takes the room; what rests beside it is smaller and dimmed; if all rest they are equal.
// More than three machines: those that work first, the others a swipe to the side away.
//
// A tap opens the space's page. No command leaves from here: there is no control on the screen.
//
// Ambient (pages/ambient.js) shows a space as the step `appliances:<space id>`: from the rotation list, where
// `appliances` stands for every space; by the screen's `appliances_mode` also while something in it is active
// (`active`), or instead of the screen on show, as the music (`takeover`).
import { registerPage } from "../shell/pages.js";
import { active, activeUntil, lines, spaces } from "../widgets/appliance-data.js";
import { mountMachine } from "../widgets/appliance.js";
import { APPLIANCES, WEIGHT, isAsleep, text, widthOf } from "./appliances.js";

export const APPLIANCES_STEP = "appliances";
const PER_VIEW = 3;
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
.aac .sm { grid-area: sm; min-height: 1.35em; font-size: min(var(--t-scr-cond), 9cqw); line-height: 1.35; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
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
.aac[data-words="beside"] .sm { font-size: min(var(--t-scr-time), 5cqw); margin-top: 14px; }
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
`;

const available = (ctx) => APPLIANCES.available(ctx);
const spaceOf = (ctx, sub) => spaces(ctx).find((s) => s.id === sub) ?? null;
const viewsOf = (space) => Math.max(1, Math.ceil((space?.machines.length ?? 0) / PER_VIEW));
const stepId = (space) => `${APPLIANCES_STEP}:${space.id}`;

// The steps `appliances` of the rotation list stands for.
export const applianceSteps = (ctx) => (available(ctx) ? spaces(ctx).map(stepId) : []);

// The spaces where something is active: the step's id, and until when (activeUntil).
export function activeSpaces(ctx, now = Date.now()) {
  if (!available(ctx)) return [];
  return spaces(ctx).map((s) => ({ id: stepId(s), until: activeUntil(s, now) })).filter((c) => c.until !== null);
}

// What each machine was last heard of doing, per card: entity -> state and run.
const HEARD = new WeakMap();
// The takeover's claims (core/ambient-takeover.js). The key is what a swipe's dismissal lasts for: every machine's state
// and its run, so that the next load is another one also when nobody saw it begin. One that is offline counts as what it
// did before: its sensor's return is no news. A space that may be active for all we know is silent, not over.
export function applianceClaims(ctx, now = Date.now()) {
  if (!available(ctx)) return [];
  if (!HEARD.has(ctx.config)) HEARD.set(ctx.config, new Map());
  const heard = HEARD.get(ctx.config);
  return spaces(ctx).map((s) => {
    for (const m of s.machines) if (m.state !== "offline") heard.set(m.entity, `${m.state}:${m.since?.getTime() ?? ""}`);
    const until = activeUntil(s, now), silent = until === null;
    return silent && !s.machines.some((m) => m.state === "offline") ? null
      : { id: stepId(s), key: s.machines.map((m) => `${m.id}:${heard.get(m.entity) ?? ""}`).join(), until, silent };
  }).filter(Boolean);
}
export const applianceHelperIds = (config) => [config?.helpers?.appliances_mode, config?.helpers?.appliances_motion].filter(Boolean);

export const AMBIENT_APPLIANCES = {
  available,
  title: (ctx, sub) => spaceOf(ctx, sub)?.title ?? ctx.t("ng.rail.appliances"),
  views: (ctx, sub) => viewsOf(spaceOf(ctx, sub)),

  mount(host, ctx, { sub }) {
    const style = document.createElement("style"), root = document.createElement("div");
    style.textContent = CSS;
    root.className = "aap";
    root.dataset.go = "appliances";
    root.dataset.sub = sub;
    host.append(style, root);
    const cards = new Map();         // machine id -> {el, parts, picture}
    let at = 0, entities = [];

    const options = (m) => ({ machine: m, motion: ctx.settings?.appliances_motion ?? "full", size: "far", asleep: isAsleep(ctx) });

    function build(m) {
      const el = document.createElement("div");
      el.className = "aac"; el.dataset.appliance = m.id;
      el.innerHTML = '<div class="nm"></div><div class="ph"></div><div class="pic"></div><div class="big"></div><div class="sm"></div>';
      const parts = Object.fromEntries(["nm", "ph", "big", "sm"].map((k) => [k, el.querySelector(`.${k}`)]));
      return { el, parts, picture: mountMachine(el.querySelector(".pic"), options(m)) };
    }

    function write({ el, parts }, m, now) {
      const s = lines(ctx, m, now);
      el.dataset.weight = WEIGHT[m.state] ?? "rest";
      text(parts.nm, m.name);
      // What it does; a time alone does not say what it is the time to.
      text(parts.ph, s.phase || (m.state !== "done" && s.status !== s.big ? s.status : ""));
      text(parts.big, s.big);
      parts.big.style.setProperty("--w", Math.max(...s.big.split(" ").map(widthOf)).toFixed(2));
      parts.big.style.setProperty("--whole", widthOf(s.big).toFixed(2));
      // One line: when; or that nothing is heard of the machine, the last of them.
      text(parts.sm, (m.contact === false ? s.small.at(-1) : s.small[0]) ?? "", true);
    }

    function draw() {
      const now = new Date(), space = spaceOf(ctx, sub), views = viewsOf(space);
      const works = (m) => active(m, now);
      let all = space?.machines ?? [];
      if (views > 1) all = [...all.filter(works), ...all.filter((m) => !works(m))];
      if (at >= views) at = 0;
      const machines = all.slice(at * PER_VIEW, (at + 1) * PER_VIEW), n = machines.length, on = machines.filter(works).length;
      const mixed = on > 0 && on < n, upright = ctx.size?.orientation === "portrait";
      root.dataset.count = n;
      root.dataset.orient = upright ? "portrait" : "landscape";
      // One that works beside two at rest has half the room.
      root.style.setProperty("--shares", machines.map((m) => `${mixed && works(m) ? (on > 1 ? 1.5 : 2) : 1}fr`).join(" ") || "1fr");
      for (const [id, card] of cards) if (!machines.some((m) => m.id === id)) { card.picture.destroy(); card.el.remove(); cards.delete(id); }
      machines.forEach((m, i) => {
        let card = cards.get(m.id);
        if (card) card.picture.update(options(m)); else cards.set(m.id, card = build(m));
        if (root.children[i] !== card.el) root.insertBefore(card.el, root.children[i] ?? null);
        card.el.toggleAttribute("data-dim", mixed && !works(m));
        card.el.dataset.words = (upright ? n > 1 : n === 1 || (n === 2 && mixed && works(m))) ? "beside" : "under";
        write(card, m, now);
      });
      entities = all.map((m) => m.entity);
    }

    // The minutes go down, and a finished load comes to rest, without a word from Home Assistant.
    const timer = setInterval(draw, TICK_MS);
    draw();
    return {
      update(c) { ctx = c; draw(); },
      view: () => at,
      step(dir) {
        const n = viewsOf(spaceOf(ctx, sub));
        at = (at + dir + n) % n;
        draw();
        root.dispatchEvent(new Event("ramka-pager", { bubbles: true, composed: true }));
      },
      destroy() {
        clearInterval(timer);
        for (const card of cards.values()) card.picture.destroy();
        cards.clear();
        host.replaceChildren();
      },
      get entities() { return entities; },
    };
  },
};

registerPage("ambient-appliances", AMBIENT_APPLIANCES);
