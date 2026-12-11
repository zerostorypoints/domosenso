// The notice centre of the classic Ramka (SPEC-080, "The places"): full screen over the controls, the
// hub's notices in three parts (centreParts): Needs attention, Quiet, Hidden, an empty part left out,
// "Nothing needs attention" when all are empty. A line holds the notice's icon, title, body and a meta
// line (its reasons, since when, "data out of date" when stale, until when for a hidden line), what a
// press said (a failure or a timeout, lib/notices-classic.js pressesOf), then its buttons
// (lineButtons): Show {page}, Details, Later, Dismiss, Show again.
//
//   centreOf(root, api) -> {update(), destroy()}
//     root  where the centre draws (the shadow root of the card's centre layer)
//     api   {ctx(), hass(), config(), presses, close(), keep(), open(page), sheet(name)}
//
// Every tap in the centre runs api.keep() (the card limits it to once a second), then its action;
// Close, Show and Details only close (their own script, if any, leaves the controls).
// Everything from Home Assistant is written with textContent or as an attribute, never as markup.

import {centreParts} from './notices.js';
import {lineButtons, pageOf, pageLabel} from './notices-classic.js';
import {formatDate} from './i18n.js';

const ALERT = '#ff6b5f';
const PARTS = ['active', 'quiet', 'hidden'];
const RESPOND = {snooze: 'later', dismiss: 'dismiss', restore: 'restore'};

const STYLE = `<style>
  button{font:inherit;cursor:pointer}
  .backdrop{pointer-events:auto;position:fixed;inset:0;background:rgba(0,0,0,.92);color:var(--primary-text-color,#fff)}
  .backdrop[hidden],.none[hidden],.said[hidden],.body[hidden]{display:none}
  .panel{box-sizing:border-box;height:100%;overflow-y:auto;padding:24px 32px 72px;max-width:1100px;margin:0 auto}
  header{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:12px}
  h2{margin:0;font-size:30px;font-weight:600}
  .close{min-height:44px;padding:0 20px;border-radius:999px;border:2px solid currentColor;background:transparent;color:inherit;font-size:20px}
  section + section{margin-top:22px}
  .pt{font-size:18px;font-weight:600;color:var(--secondary-text-color,#9e9e9e);padding-bottom:6px}
  .line{display:flex;align-items:center;gap:16px;padding:12px 0;border-top:1px solid rgba(255,255,255,.12)}
  .pt + .line{border-top:0}
  .chip{flex:none;display:flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:50%;
    background:rgba(255,107,95,.18);color:${ALERT}}
  section[data-part="quiet"] .chip,section[data-part="hidden"] .chip{background:rgba(255,255,255,.1);color:var(--secondary-text-color,#9e9e9e)}
  .chip ha-icon{--mdc-icon-size:28px}
  .tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
  .title{font-size:22px;font-weight:600}
  .body,.meta{font-size:17px;color:var(--secondary-text-color,#9e9e9e)}
  .meta:empty{display:none}
  .stale{color:var(--primary-text-color,#fff);font-weight:600}
  .said{font-size:17px;color:${ALERT}}
  .buttons{flex:none;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}
  .buttons button{min-height:44px;padding:0 18px;border-radius:999px;border:0;background:rgba(255,255,255,.14);
    color:inherit;font-size:18px;white-space:nowrap}
  .buttons button:disabled{opacity:.5;cursor:default}
  .none{padding:48px 0;text-align:center;font-size:22px;color:var(--secondary-text-color,#9e9e9e)}
</style><div class="backdrop" hidden><div class="panel" role="dialog" aria-modal="true">
  <header><h2></h2><button type="button" class="close"></button></header>
  <div class="parts"></div><div class="none" hidden></div>
</div></div>`;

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

function lineOf(api, ctx, item, part) {
  const hass = api.hass(), config = api.config(), presses = api.presses;
  const line = el('div', 'line');
  line.dataset.key = item.key;
  const chip = el('div', 'chip');
  const icon = document.createElement('ha-icon');
  if (item.icon) icon.setAttribute('icon', item.icon);
  chip.append(icon);

  const tx = el('div', 'tx');
  tx.append(el('div', 'title', item.title || item.label || ''));
  const body = el('div', 'body', item.body || '');
  body.hidden = !item.body;
  tx.append(body);
  const meta = el('div', 'meta');
  const bits = [...(item.reasons ?? [])];
  const since = whenText(hass, item.since);
  if (since) bits.push(ctx.t('card.notices.since', {time: since}));
  if (part === 'hidden') {
    const until = whenText(hass, item.until);
    bits.push(until ? ctx.t('card.notices.until', {time: until}) : ctx.t('card.notices.until_end'));
  }
  if (item.stale) bits.push(null);
  bits.forEach((bit, n) => {
    if (n) meta.append(' · ');
    if (bit === null) meta.append(el('span', 'stale', ctx.t('card.notices.stale')));
    else meta.append(bit);
  });
  tx.append(meta);
  const saidKey = presses.said(item.key);
  const said = el('div', 'said', saidKey ? ctx.t(`card.notices.${saidKey}`) : '');
  said.hidden = !saidKey;
  said.setAttribute('role', 'status');
  tx.append(said);

  const buttons = el('div', 'buttons');
  const off = presses.busy(item.key);
  for (const name of lineButtons(ctx, item, part, hass, config)) {
    const b = el('button');
    b.type = 'button';
    if (name === 'open') {
      const page = pageOf(item, hass, config);
      b.dataset.open = page;
      b.textContent = ctx.t('card.notices.open', {page: pageLabel(page, hass, config)});
    } else if (name === 'details') {
      b.dataset.sheet = item.sheet;
      b.textContent = ctx.t('card.notices.details');
    } else {
      b.dataset.respond = name;
      b.textContent = ctx.t(`card.notices.${RESPOND[name]}`);
      b.disabled = off;
    }
    buttons.append(b);
  }
  line.append(chip, tx, buttons);
  return line;
}

export function centreOf(root, api) {
  root.innerHTML = STYLE;
  const panel = root.querySelector('.panel');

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
    if (respond && !respond.disabled && key != null) {
      const {active, quiet, hidden} = centreParts(api.ctx());
      const item = [...active, ...quiet, ...hidden].find((i) => i.key === key);
      if (item) api.presses.press(item, respond.dataset.respond);
    }
  };
  root.addEventListener('click', onClick);

  return {
    update() {
      const ctx = api.ctx();
      if (!ctx) return;
      root.querySelector('h2').textContent = ctx.t('card.notices.centre');
      const close = root.querySelector('.close');
      close.textContent = ctx.t('card.notices.close');
      const parts = centreParts(ctx);
      const holder = root.querySelector('.parts');
      holder.replaceChildren(...PARTS.filter((p) => parts[p].length).map((p) => {
        const section = el('section');
        section.dataset.part = p;
        section.append(el('div', 'pt', ctx.t(`card.notices.${p}`)), ...parts[p].map((item) => lineOf(api, ctx, item, p)));
        return section;
      }));
      const none = root.querySelector('.none');
      none.hidden = PARTS.some((p) => parts[p].length);
      none.textContent = none.hidden ? '' : ctx.t('card.notices.none');
      panel.setAttribute('aria-label', ctx.t('card.notices.centre'));
    },
    destroy() {
      root.removeEventListener('click', onClick);
    },
  };
}
