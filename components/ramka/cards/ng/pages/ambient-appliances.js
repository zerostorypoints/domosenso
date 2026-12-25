// The appliances in Ambient (`ambient-appliances`, SPEC-101): one screen per space (an Area; the page's `sub`), built
// to be read from across a kitchen: the machine large, its name, and the largest thing of all the time left or
// that it can be emptied. What works takes the room; what rests beside it is smaller and dimmed; if all rest they are equal.
// More than three machines are one screen too (widgets/appliance-layout.js): those that are on large, or as tiles where they
// are more than three; the ones at rest are one quiet line. If all rest they are equal tiles, or names.
//
// A tap opens the space's page. No command leaves from here: there is no control on the screen.
//
// Ambient (pages/ambient.js) shows a space as the step `appliances:<space id>`: from the rotation list, where
// `appliances` stands for every space; by the screen's `appliances_mode` also while something in it is active
// (`active`), or instead of the screen on show, as the music (`takeover`).
import { registerPage } from "../shell/pages.js";
import { active, activeUntil, lines, spaces } from "../widgets/appliance-data.js";
import { mountMachine } from "../widgets/appliance.js";
import { columnsFor, isOn, layoutOf } from "../widgets/appliance-layout.js";
import { NAME_CSS, TILE_CSS, WEIGHT, arrange, nameOf, restingCount, text, tile, widthOf } from "../widgets/appliance-tile.js";
import { FAR_LARGE } from "../design/tokens.js";
import { APPLIANCES, isAsleep } from "./appliances.js";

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
.aap .apt { --nm-min: var(--t-scr-line); --ln-min: var(--t-scr-cap); --nm-most: var(--t-scr-time); --ln-most: var(--t-scr-cond); --big-most: var(--v-apl); --tall: 24cqh; --rest-most: var(--t-scr-event); }
.aap .apn { height: 100%; padding: 0 26px; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); flex-direction: column; justify-content: center; align-items: flex-start; gap: 4px; font-size: var(--t-scr-line); }
.aap .apn .nm { max-width: 100%; font-size: var(--t-scr-name); font-weight: 500; }
${TILE_CSS}${NAME_CSS}`;

const available = (ctx) => APPLIANCES.available(ctx);
const spaceOf = (ctx, sub) => spaces(ctx).find((s) => s.id === sub) ?? null;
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

  mount(host, ctx, { sub }) {
    const style = document.createElement("style"), root = document.createElement("div");
    style.textContent = CSS;
    root.className = "aap";
    root.dataset.go = "appliances";
    root.dataset.sub = sub;
    host.append(style, root);
    const cards = new Map();         // machine id -> {form, el, update(m)?, destroy()}; a tile or name also write()
    const line = document.createElement("div"), number = document.createElement("div");
    line.className = "aaq";
    number.className = "apn"; number.innerHTML = '<span class="nm"></span>';
    let entities = [];

    const options = (m) => ({ machine: m, motion: ctx.settings?.appliances_motion ?? "full", size: "far", asleep: isAsleep(ctx) });

    function build(m) {
      const el = document.createElement("div");
      el.className = "aac"; el.dataset.appliance = m.id;
      el.innerHTML = '<div class="nm"></div><div class="ph"></div><div class="pic"></div><div class="big"></div><div class="sm"></div>';
      const parts = Object.fromEntries(["nm", "ph", "big", "sm"].map((k) => [k, el.querySelector(`.${k}`)]));
      const picture = mountMachine(el.querySelector(".pic"), options(m));
      return { el, parts, update: (one) => picture.update(options(one)), destroy() { picture.destroy(); el.remove(); } };
    }
    const small = (make, m) => { const it = make("div", m); it.el.dataset.appliance = m.id; return it; };
    const MAKE = { large: build, tile: (m) => small(tile, m), name: (m) => nameOf("div", m) };

    // Whether a name of the large ones is too long for its line, which it shares with the phase where the words are under the picture.
    function isLong(large, upright) {
      const { w = 1280 } = ctx.size ?? {}, n = large.length, inner = (upright ? w - 48 : (w - 48) / n - 14) - 52, under = !upright && n > 1 || upright && n === 1;
      const size = Math.min(parseFloat(FAR_LARGE["--t-scr-time"]), inner * (under ? .086 : .06)), room = upright && n === 3 ? inner * .42 : inner;
      root.style.setProperty("--nl", large.some((m) => widthOf(m.name) * 1.08 * Math.min(parseFloat(FAR_LARGE["--t-scr-name"]), inner * .074) > inner) ? 2 : 1);
      return large.some((m) => (widthOf(m.name) * 1.08 + (under && m.phase ? widthOf(lines(ctx, m, new Date()).phase) + .8 : 0)) * size > room);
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
    const lineOf = ({ names, more }) => !names.length ? restingCount(ctx, more.length) : `${ctx.t("ng.appliances.rest_label")}: ${[...names.map((m) => m.name), ...(more.length ? [`+${more.length}`] : [])].join(" · ")}`;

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
      const now = new Date(), all = spaceOf(ctx, sub)?.machines ?? [], works = (m) => active(m, now);
      const upright = ctx.size?.orientation === "portrait";
      // Names are a line under what is on; where nothing is they are all there is, and fit as on the page.
      const plan = layoutOf(all, { far: true, fit: all.some(isOn) ? fit : null });
      const { large, tiles } = plan, alone = !large.length && !tiles.length && plan.names.length > 0, n = large.length;
      const on = large.filter(works).length, mixed = all.length === n && on > 0 && on < n;
      root.dataset.count = n;
      root.dataset.orient = upright ? "portrait" : "landscape";
      root.toggleAttribute("data-long", all.length > n && n > 0 && isLong(large, upright));
      root.toggleAttribute("data-grid", !n && all.length > 0);
      // One that works beside two at rest has half the room.
      root.style.setProperty("--shares", large.map((m) => `${mixed && works(m) ? (on > 1 ? 1.5 : 2) : 1}fr`).join(" ") || "1fr");
      const cells = alone ? plan.names.length + (plan.more.length ? 1 : 0) : tiles.length, { w = 1280, h = 800 } = ctx.size ?? {};
      const cols = columnsFor(cells, w - 48, (h - 150) * (alone ? 2 : 1), alone ? 200 : 0);
      root.style.setProperty("--cols", cols);
      root.style.setProperty("--rows", Math.ceil(cells / cols) || 1);
      const forms = [...large.map((m) => ["large", m]), ...tiles.map((m) => ["tile", m]), ...(alone ? plan.names.map((m) => ["name", m]) : [])];
      const els = forms.map(([form, m]) => {
        let card = cards.get(m.id);
        if (card?.form !== form) { card?.destroy(); cards.set(m.id, card = { ...MAKE[form](m), form }); } else card.update?.(m);
        if (form !== "large") card.write(ctx, m, now, { far: true, bare: plan.dense, alone });
        else {
          card.el.toggleAttribute("data-dim", mixed && !works(m));
          card.el.dataset.words = (upright ? n > 1 : n === 1 || (n === 2 && mixed && works(m))) ? "beside" : "under";
          write(card, m, now);
        }
        return card.el;
      });
      for (const [id, card] of cards) if (!forms.some(([, m]) => m.id === id)) { card.destroy(); cards.delete(id); }
      number.hidden = !alone || !plan.more.length;
      text(number.firstChild, number.hidden ? "" : restingCount(ctx, plan.more.length));
      line.hidden = alone || !plan.names.length && !plan.more.length;
      text(line, line.hidden ? "" : lineOf(plan));
      arrange(root, [...els, ...(number.hidden ? [] : [number]), line]);
      if (number.hidden) number.remove();
      entities = all.map((m) => m.entity);
    }

    // The minutes go down, and a finished load comes to rest, without a word from Home Assistant.
    const timer = setInterval(draw, TICK_MS);
    draw();
    return {
      update(c) { ctx = c; draw(); },
      destroy() {
        clearInterval(timer);
        for (const card of cards.values()) card.destroy();
        cards.clear();
        host.replaceChildren();
      },
      get entities() { return entities; },
    };
  },
};

registerPage("ambient-appliances", AMBIENT_APPLIANCES);
