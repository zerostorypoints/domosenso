// The small forms of a machine, for the page and Ambient: a tile (a still picture and its state) and a name; and what
// they and the large cards share: the weight of a state, how wide a text is, a part's text.
//
// A tile's words are as large as its room lets them be; where there is little the picture goes first, never a word.
import { esc } from "./base.js";
import { lines } from "./appliance-data.js";
import { stillPicture } from "./appliance-still.js";

export const WEIGHT = { running: "work", delayed: "work", paused: "work", done: "wait", error: "alert" };
// About how wide a text is, in em of the font's light weight. Its digits are tabular: all as wide as one another.
const wide = (c) => (/[mwMW]/.test(c) ? .82 : /[ijl.\u00a0]/.test(c) ? .24 : /[frt]/.test(c) ? .34 : /[A-Z]/.test(c) ? .64 : /[0-9]/.test(c) ? .57 : .53);
export const widthOf = (text) => [...text].reduce((n, c) => n + (c === " " ? .24 : wide(c)), 0);
// A part without words is not there.
export function text(el, s, keep = false) {
  if (!keep) el.hidden = !s;
  if (el.textContent !== s) el.textContent = s;
}
// Puts the elements in this order, moving no more than has changed its place.
export function arrange(host, els) {
  els.forEach((el, i) => {
    while (host.children[i] && host.children[i] !== el && host.children[i + 1] === el) host.append(host.children[i]);
    if (host.children[i] !== el) host.insertBefore(el, host.children[i] ?? null);
  });
}

// --nm-most, --ln-most, --big-most: the sizes the words have where there is room, --nm-min and --ln-min the least, --tall how high the
// largest may be over a tile whose words are under the picture; the caller may set larger ones.
export const TILE_CSS = `
.apt { container-type: size; position: relative; overflow: hidden; min-width: 0; min-height: 0; margin: 0; padding: 14px 18px; border: 0; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card);
  color: var(--text); font: inherit; text-align: left; --live: var(--faint); --nm: var(--nm-most, var(--t-sheet)); --ln: var(--ln-most, var(--t-lead)); --big: var(--big-most, var(--v-l)); }
.apt[data-weight="work"] { --live: var(--tungsten); }
.apt[data-weight="wait"] { --live: var(--text); }
.apt[data-weight="alert"] { --live: var(--alert); }
.apt .in { --pw: min(40cqw, 80cqh); --col: calc(100cqw - var(--pw) - 16px); height: 100%; display: grid; column-gap: 16px; grid-template: minmax(0, 1fr) / var(--pw) minmax(0, 1fr); align-items: center; }
.apt .pic { display: block; position: relative; min-width: 0; min-height: 0; height: min(100cqh, 50cqw); }
.apt .say { display: block; min-width: 0; }
.apt .say > span { display: block; }
.apt .nm { font-size: max(var(--t-ctl), min(var(--nm), max(var(--nm-min, var(--t-ctl)), min(11cqh, 9cqw)), calc(var(--col) / var(--name)))); font-weight: 500; line-height: 1.25; letter-spacing: -.01em; overflow-wrap: anywhere; text-wrap: balance; }
.apt .nm::before { content: ""; display: inline-block; width: .38em; height: .38em; margin-right: .4em; border-radius: 50%; vertical-align: .16em; background: var(--live); }
.apt .big { font-size: max(var(--t-body), min(var(--big), 26cqh, calc(var(--col) / var(--whole)))); line-height: 1.12; font-weight: 300; letter-spacing: -.025em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.apt .ln { margin-top: .2em; font-size: max(var(--t-cap), min(var(--ln), max(var(--ln-min, var(--t-cap)), 9cqh), calc(var(--col) / var(--part, 1)))); line-height: 1.35; color: var(--muted); font-variant-numeric: tabular-nums; }
.apt .ln span { display: inline-block; }
.apt[data-weight="rest"] :is(.nm, .big) { color: var(--muted); }
.apt[data-weight="rest"] { --big: var(--rest-most, var(--v-xs)); }
.apt[data-weight="alert"] .big { color: var(--alert); }
/* Higher than wide: the words under the picture. */
@container (max-aspect-ratio: 1.4) {
  .apt .in { --col: 100cqw; row-gap: 8px; grid-template: minmax(0, 1fr) minmax(min(38cqh, calc(var(--big-most, var(--v-l)) * 1.9)), auto) / minmax(0, 1fr); }
  .apt .say { align-self: start; }
  .apt .pic { height: 100%; }
  .apt .big { font-size: max(var(--t-body), min(var(--big), var(--tall, 16cqh), calc(var(--col) / var(--whole)))); }
}
/* No room for a picture beside the words, or under them. */
@container (max-width: 110px) or ((max-width: 170px) and (max-height: 130px)) or ((max-aspect-ratio: 1.4) and (max-height: 180px)) or ((max-width: 230px) and (min-height: 76px) and (max-height: 130px)) {
  .apt .in { --col: 100cqw; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
  .apt .pic { display: none; }
  .apt .say { align-self: center; }
  .apt .big { font-size: max(var(--t-body), min(var(--big), 26cqh, calc(var(--col) / var(--whole)))); }
}
.apt[data-bare] .in { --col: 100cqw; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
.apt[data-bare] .pic { display: none; }
.apt[data-bare] { padding: 10px 16px; }
.apt[data-bare] .say { align-self: center; }
.apt[data-bare] .big { font-size: max(var(--t-body), min(var(--big), 26cqh, calc(var(--col) / var(--whole)))); }
`;

// tag: "button" where a tap is the machine's own. bare: words only. far: Ambient, which says less.
export function tile(tag, machine) {
  const el = document.createElement(tag);
  if (tag === "button") el.type = "button";
  el.className = "apt";
  el.innerHTML = '<span class="in"><span class="pic"></span><span class="say"><span class="nm"></span><span class="big"></span><span class="ln"></span></span></span>';
  const [pic, nm, big, ln] = [".pic", ".nm", ".big", ".ln"].map((s) => el.querySelector(s));
  let picture = null;
  return { el,
    write(ctx, m, now, { bare = false, far = false } = {}) {
      const s = lines(ctx, m, now), does = s.phase || (m.state !== "done" && s.status !== s.big ? s.status : "");
      const lost = m.contact === false && m.state !== "offline" ? s.small.slice(-1) : [], when = s.small.slice(0, 1);
      if (bare) { picture?.destroy(); picture = null; } else if (picture) picture.update(m); else picture = stillPicture(pic, m);
      el.toggleAttribute("data-bare", bare);
      el.dataset.state = m.state;
      el.dataset.weight = WEIGHT[m.state] ?? "rest";
      text(nm, m.name); text(big, s.big);
      big.style.setProperty("--whole", widthOf(s.big).toFixed(2));
      // A short name, its light before it, stays on one line; a long one breaks before it gets too small.
      nm.style.setProperty("--name", (Math.min(8, widthOf(m.name) * 1.05) + .9).toFixed(2));
      const said = !far && !bare ? [does, ...when, ...lost.filter((w) => w !== when[0])] : bare && far ? [lost[0] ?? (does || when[0])] : [does, lost[0] ?? when[0]];
      // A line breaks between its parts, not inside one.
      ln.style.setProperty("--part", (Math.max(1, ...said.filter(Boolean).map(widthOf)) * 1.08).toFixed(2));
      const parts = said.filter(Boolean).map((w, i, all) => `<span>${esc(w)}${i < all.length - 1 ? " ·" : ""}</span>`).join(" ");
      ln.hidden = !parts;
      if (ln.innerHTML !== parts) ln.innerHTML = parts;
      const label = [m.name, ...(s.status === s.big ? [] : [s.status]), s.phase, s.big, ...s.small].filter(Boolean).join(", ");
      if (tag === "button" && el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
    },
    destroy() { picture?.destroy(); picture = null; el.remove(); },
  };
}

// A machine at rest as its name; its state is a word of its own only where it is no plain rest, or where names are all there is.
export const NAME_CSS = `
.apn { min-width: 0; min-height: var(--h-ctl); max-width: 100%; margin: 0; padding: 0 16px; border: 0; border-radius: var(--r-ctl); background: none; box-shadow: inset 0 0 0 1px var(--divider); color: var(--muted); font: inherit; font-size: var(--t-lead); text-align: left;
  display: flex; align-items: center; gap: 8px; }
.apn .nm { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.apn .st { flex: none; color: var(--faint); }
`;
export function nameOf(tag, machine) {
  const el = document.createElement(tag);
  if (tag === "button") el.type = "button";
  el.className = "apn";
  el.innerHTML = '<span class="nm"></span><span class="st"></span>';
  return { el,
    write(ctx, m, now, { alone = false } = {}) {
      const s = lines(ctx, m, now);
      text(el.firstChild, m.name);
      text(el.lastChild, alone || m.state === "offline" ? s.big : "");
      const label = [m.name, s.big].join(", ");
      if (tag === "button" && el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
    },
    destroy() { el.remove(); },
  };
}

// "8 not running": in the plural form of the language, from its own keys.
export function restingCount(ctx, count) {
  const key = `ng.appliances.resting.${new Intl.PluralRules(ctx.lang).select(count)}`, said = ctx.t(key, { count });
  return said === key ? ctx.t("ng.appliances.resting.other", { count }) : said;
}
