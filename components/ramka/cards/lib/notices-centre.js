// The notice centre of the classic Ramka (SPEC-083, "The places"): full screen over the controls, the
// hub's notices in three parts (centreParts): Needs attention, Quiet, Hidden, an empty part left out,
// "Nothing needs attention" when all are empty. A line holds the notice's icon, title, body and a meta
// line (its reasons, since when, "data out of date" when stale, until when for a hidden line), what a
// press said (a failure or a timeout, lib/notices-classic.js pressesOf), then its buttons
// (lineButtons): Show {page}, Details, Later, Dismiss, Show again.
// The panel ends 72 px above the screen's bottom: the timer's sound button and the pause corner stay
// above the centre there, so no line may rest under them (SPEC-083, Layers). In it the header (title
// and Close) stays in place and only the list scrolls; while the list can scroll further down its lower
// end fades into the backdrop (class `more`, moreBelow), as Ramka NG's centre does. Each active line's
// chip takes its notice's severity colour (critical red, warning amber, info neutral; another severity:
// red, as the banner), quiet and hidden lines grey. Colours are pinned: white on black whatever Home
// Assistant's theme.
//
//   centreOf(root, api) -> {update(), destroy()}
//   moreBelow(el) -> boolean   el (the list) can scroll further down
//     root  where the centre draws (the shadow root of the card's centre layer)
//     api   {ctx(), hass(), config(), presses, close(), keep(), open(page), sheet(name)}
//
// Every tap in the centre runs api.keep() (the card limits it to once a second), then its action;
// Close, Show and Details only close (their own script, if any, leaves the controls).
// Everything from Home Assistant is written with textContent or as an attribute, never as markup.

import {centreParts, swipeToHide} from './notices.js';
import {lineButtons, pageOf, pageLabel, severityOf, SEVERITY_COLOURS} from './notices-classic.js';
import {formatDate} from './i18n.js';

// The chip's colours are the pill's and the banner's (SEVERITY_COLOURS); any other severity draws as
// critical (severityOf). DIM, the quiet and hidden lines' grey, is info's neutral.
const {critical: ALERT, warning: AMBER, info: DIM} = SEVERITY_COLOURS;
const WHITE = '#fff';
const PARTS = ['active', 'quiet', 'hidden'];
const RESPOND = {seen: 'mark_seen', hide: 'hide', snooze: 'later', dismiss: 'dismiss', restore: 'restore'};

const STYLE = `<style>
  button{font:inherit;cursor:pointer}
  .backdrop{pointer-events:auto;position:fixed;inset:0;background:#000;color:${WHITE}}
  .backdrop[hidden],.none[hidden],.said[hidden],.body[hidden]{display:none}
  .panel{box-sizing:border-box;height:calc(100% - 72px);display:flex;flex-direction:column;overflow-y:hidden;
    padding:24px 32px 0;max-width:1100px;margin:0 auto}
  header{flex:none;display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:12px}
  .list{flex:1;min-height:0;overflow-y:auto;padding-bottom:16px}
  .list.more::after{content:"";position:sticky;bottom:0;display:block;height:72px;margin-top:-72px;
    background:linear-gradient(to bottom,transparent,#000 85%);pointer-events:none}
  h2{margin:0;font-size:30px;font-weight:600}
  .undo{margin-left:auto}
  .close,.undo{min-height:44px;padding:0 20px;border-radius:999px;border:2px solid currentColor;background:transparent;color:inherit;font-size:20px}
  section + section{margin-top:22px}
  .pt{font-size:18px;font-weight:600;color:${DIM};padding-bottom:6px}
  .line{touch-action:pan-y;display:flex;align-items:center;gap:16px;padding:12px 0;border-top:1px solid rgba(255,255,255,.12)}
  .pt + .line{border-top:0}
  .chip{flex:none;display:flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:50%;
    background:rgba(255,255,255,.1);color:${DIM}}
  .line[data-severity="warning"] .chip{background:rgba(255,183,77,.18);color:${AMBER}}
  .line[data-severity="critical"] .chip{background:rgba(255,107,95,.18);color:${ALERT}}
  section[data-part="quiet"] .line .chip,section[data-part="hidden"] .line .chip{background:rgba(255,255,255,.1);color:${DIM}}
  .chip ha-icon{--mdc-icon-size:28px}
  .tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
  .title{font-size:22px;font-weight:600}
  .body,.meta{font-size:17px;color:${DIM}}
  .meta:empty{display:none}
  .stale{color:${WHITE};font-weight:600}
  .said{font-size:17px;color:${ALERT}}
  .buttons{flex:0 1 auto;max-width:62%;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}
  .buttons button{min-height:44px;padding:0 18px;border-radius:999px;border:0;background:rgba(255,255,255,.14);
    color:inherit;font-size:18px;white-space:nowrap}
  .buttons button:disabled{opacity:.5;cursor:default}
  .none{padding:48px 0;text-align:center;font-size:22px;color:${DIM}}
</style><div class="backdrop" hidden><div class="panel" role="dialog" aria-modal="true">
  <header><h2></h2><button class="undo" type="button" hidden></button><button type="button" class="close"></button></header>
  <div class="list"><div class="parts"></div><p class="pt scope" hidden></p><div class="none" hidden></div></div>
</div></div>`;

// The list can scroll further down (half a pixel is the end: a zoomed screen scrolls in fractions).
export function moreBelow(el) {
  return !!el && el.scrollHeight - el.scrollTop - el.clientHeight > 1;
}

// "08:00" today, "Fri 08:00" on another day: the card's language, the hub's time zone; "" without a time.
export function whenText(hass, iso, now = new Date()) {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return '';
  const zone = hass?.config?.time_zone || undefined;
  // A time zone Intl does not know: the screen's own.
  const fmt = (date, options) => {
    try { return formatDate(hass, date, {timeZone: zone, ...options}); } catch { return formatDate(hass, date, options); }
  };
  const day = (date) => fmt(date, {year: 'numeric', month: '2-digit', day: '2-digit'});
  const time = fmt(at, {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
  return day(at) === day(now) ? time : `${fmt(at, {weekday: 'short'})} ${time}`;
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// A line's nodes, made once per notice key; update() changes their text, attributes and disabled state.
function newLine(key) {
  const node = el('div', 'line');
  node.dataset.key = key;
  node.dataset.ownSwipe = '';
  const chip = el('div', 'chip');
  const icon = document.createElement('ha-icon');
  chip.append(icon);
  const tx = el('div', 'tx');
  const title = el('div', 'title'), body = el('div', 'body'), meta = el('div', 'meta'), said = el('div', 'said');
  said.setAttribute('role', 'status');
  tx.append(title, body, meta, said);
  const buttons = el('div', 'buttons');
  node.append(chip, tx, buttons);
  return {node, icon, title, body, meta, said, buttons, names: '', metaText: null};
}

const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

function updateLine(line, api, ctx, item, part) {
  const hass = api.hass(), config = api.config(), presses = api.presses;
  const severity = severityOf(item.notice?.severity);
  if (line.node.dataset.severity !== severity) line.node.dataset.severity = severity;
  if (item.icon) { if (line.icon.getAttribute('icon') !== item.icon) line.icon.setAttribute('icon', item.icon); }
  else line.icon.removeAttribute('icon');
  setText(line.title, item.title || item.label || '');
  setText(line.body, item.body || '');
  line.body.hidden = !item.body;

  line.node.dataset.revision = item.notice?.revision ?? '';
  line.node.dataset.occurrence = item.notice?.occurrence ?? '';
  line.node.dataset.since = item.notice?.since ?? '';
  const bits = [...(item.reasons ?? [])];
  if (item.notice?.hub?.seen_at) bits.push(ctx.t('card.notices.seen'));
  const since = whenText(hass, item.since);
  if (since) bits.push(ctx.t('card.notices.since', {time: since}));
  if (part === 'hidden') {
    const until = whenText(hass, item.until);
    bits.push(until ? ctx.t('card.notices.until', {time: until}) : ctx.t('card.notices.until_end'));
  }
  if (item.stale) bits.push(null);
  const stale = ctx.t('card.notices.stale');
  const metaText = JSON.stringify([bits, stale]);
  if (metaText !== line.metaText) {
    line.metaText = metaText;
    line.meta.replaceChildren();
    bits.forEach((bit, n) => {
      if (n) line.meta.append(' · ');
      if (bit === null) line.meta.append(el('span', 'stale', stale));
      else line.meta.append(bit);
    });
  }

  const saidKey = presses.said(item.key);
  setText(line.said, saidKey ? ctx.t(`card.notices.${saidKey}`) : '');
  line.said.hidden = !saidKey;

  // The same set of buttons keeps its nodes; another set rebuilds this line's buttons alone.
  const names = lineButtons(ctx, item, part, hass, config);
  if (names.join() !== line.names) {
    line.names = names.join();
    line.buttons.replaceChildren(...names.map(() => { const b = el('button'); b.type = 'button'; return b; }));
  }
  const off = presses.busy(item.key);
  names.forEach((name, n) => {
    const b = line.buttons.children[n];
    if (name === 'open') {
      const page = pageOf(item, hass, config);
      if (b.dataset.open !== page) b.dataset.open = page;
      setText(b, ctx.t('card.notices.open', {page: pageLabel(page, hass, config)}));
    } else if (name === 'details') {
      if (b.dataset.sheet !== item.sheet) b.dataset.sheet = item.sheet;
      setText(b, ctx.t('card.notices.details'));
    } else {
      if (b.dataset.respond !== name) b.dataset.respond = name;
      setText(b, ctx.t(`card.notices.${RESPOND[name]}`));
      b.disabled = off;
    }
  });
}

// Puts `nodes` into `parent` from position `from` on, in order, moving only what is out of place.
function order(parent, nodes, from = 0) {
  nodes.forEach((node, n) => {
    const at = parent.children[from + n];
    if (at !== node) parent.insertBefore(node, at ?? null);
  });
}

export function centreOf(root, api) {
  root.innerHTML = STYLE;
  const panel = root.querySelector('.panel');
  const list = root.querySelector('.list');
  const cue = () => list.classList.toggle('more', moreBelow(list));
  list.addEventListener('scroll', cue, {passive: true});
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(cue) : null;
  resize?.observe(list);

  const undo = root.querySelector('.undo');
  const episode = i => JSON.stringify([i.key, i.notice?.since, i.notice?.revision, i.notice?.occurrence]);
  let pending, last;
  const onClick = (e) => {
    const target = e.target;
    // Every tap in the centre, also beside the panel on a wide screen.
    if (!target?.closest?.('.backdrop')) return;
    const close = target.closest('.close');
    const respond = target.closest('[data-respond]');
    const open = target.closest('[data-open]');
    const sheet = target.closest('[data-sheet]');
    const key = target.closest('.line')?.dataset.key;
    // A tap that closes the centre does not keep the controls up: keep and the open script would race.
    if (close) { api.close(); return; }
    if (open) { api.open(open.dataset.open); return; }
    if (sheet) { api.sheet(sheet.dataset.sheet); return; }
    api.keep();
    if (target === undo && last && !undo.disabled) {
      const current = centreParts(api.ctx()).hidden.find(i => episode(i) === last.id);
      if (current?.notice?.hub?.hidden_at === last.at) api.presses.press(current, 'restore');
      return;
    }
    if (respond && !respond.disabled && key != null) {
      const {active, quiet, hidden} = centreParts(api.ctx());
      const item = [...active, ...quiet, ...hidden].find((i) => i.key === key);
      if (item && respond.dataset.respond === 'hide') pending = episode(item);
      if (item) api.presses.press(item, respond.dataset.respond);
    }
  };
  const detachSwipe = swipeToHide(root);
  root.addEventListener('click', onClick);

  // Kept between updates, so a hub change (a producer writes its value on every reading) does not
  // replace the node under a finger: lines by notice key, sections by part.
  const lines = new Map();     // key -> line (newLine)
  const sections = new Map();  // part -> {node, pt}

  return {
    update() {
      const ctx = api.ctx();
      if (!ctx) return;
      setText(root.querySelector('h2'), ctx.t('card.notices.centre'));
      setText(root.querySelector('.close'), ctx.t('card.notices.close'));
      const parts = centreParts(ctx);
      if (pending) {
        const item = parts.hidden.find(i => episode(i) === pending);
        if (item?.notice?.hub?.hidden_at && !item.until) last = {id: pending, at: item.notice.hub.hidden_at};
        const active = [...parts.active, ...parts.quiet].find(i => episode(i) === pending);
        if (!active || !api.presses.busy(active.key)) pending = null;
      }
      const hidden = last && parts.hidden.find(i => episode(i) === last.id && i.notice.hub?.hidden_at === last.at);
      if (!hidden) last = null;
      undo.hidden = !hidden;
      if (hidden) {
        setText(undo, ctx.t('ng.attention.undo'));
        undo.disabled = api.presses.busy(hidden.key);
      }
      const holder = root.querySelector('.parts');
      const seen = new Set();
      const shown = [];
      for (const p of PARTS) {
        if (!parts[p].length) { sections.get(p)?.node.remove(); continue; }
        let section = sections.get(p);
        if (!section) {
          const node = el('section');
          node.dataset.part = p;
          const pt = el('div', 'pt');
          node.append(pt);
          section = {node, pt};
          sections.set(p, section);
        }
        setText(section.pt, ctx.t(`card.notices.${p}`));
        const nodes = parts[p].map((item) => {
          seen.add(item.key);
          let line = lines.get(item.key);
          if (!line) { line = newLine(item.key); lines.set(item.key, line); }
          updateLine(line, api, ctx, item, p);
          return line.node;
        });
        order(section.node, nodes, 1);
        shown.push(section.node);
      }
      for (const [key, line] of [...lines]) if (!seen.has(key)) { line.node.remove(); lines.delete(key); }
      // Lines that moved to another part already left their old section; anything after the lines goes.
      for (const {node} of sections.values()) {
        const want = 1 + parts[node.dataset.part].length;
        while (node.children.length > want) node.lastElementChild.remove();
      }
      order(holder, shown);
      while (holder.children.length > shown.length) holder.lastElementChild.remove();
      const hint = root.querySelector('.scope');
      hint.hidden = !holder.querySelector('[data-respond="hide"]');
      if (!hint.hidden) setText(hint, ctx.t('ng.attention.shared'));
      const none = root.querySelector('.none');
      none.hidden = PARTS.some((p) => parts[p].length);
      setText(none, none.hidden ? '' : ctx.t('card.notices.none'));
      panel.setAttribute('aria-label', ctx.t('card.notices.centre'));
      cue();
    },
    destroy() {
      detachSwipe();
      root.removeEventListener('click', onClick);
      list.removeEventListener('scroll', cue);
      resize?.disconnect();
    },
  };
}
