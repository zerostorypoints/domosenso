// What the classic Ramka's notices card draws from the hub (SPEC-083, "The places"). The rules
// themselves (hub mode, the strings, the ladder) are lib/notices.js's; this turns a classic card's
// config into the ctx those rules read, and decides the places by the dashboard's mode.
//
//   classicCtx(hass, config) -> ctx           {hass, lang, t, config: {notices, notices_respond,
//                                             notices_strings, screen: {id: surface}}, state}; no
//                                             `attention`: the classic dashboard draws no legacy items
//   syncStrings(ctx, done)                    loads the strings of hubStrings(ctx); done() once when a load ends
//                                             (pass one stable done per card)
//   modeOf(hass, config) -> string|null       the state of config.mode
//   SEVERITY_COLOURS                          {info, warning, critical}: the one table of a notice's colour by
//                                             severity, for the pill, the banner and the centre's chip
//   severityOf(severity) -> string            "info" | "warning" | "critical"; any other value: "critical"
//   severityColour(severity) -> string        SEVERITY_COLOURS[severityOf(severity)]
//   topPlace(ctx, hass, config)               "none" | "pill" | "banner": what the top layer shows
//   pillView(ctx, hass, config)               null | {icon, text, count, severity}: severity the notice's, or
//                                             the highest (severityOf) among several; several of severity
//                                             info only: the info icon and "N notices", else "N alerts"
//   bannerView(ctx, hass, config)             null | {item, more, page}: the first notice at `interrupt`,
//                                             the count of the other active ones (banner and pill), its
//                                             page when this screen has it (pageOf), else null
//   alarmView(ctx, hass, config)              null | {item, more, page}: the first notice at `alarm`, in any
//                                             mode; more: the other notices at `alarm`; its page as the banner's
//   buttonView(ctx, hass, config)             null | {count, alert}; the button is always the compact one
//                                             (bell, count as a badge), with or without the weather button
//   pageOf(item, hass, config) -> string|null the item's page when the screens of config.screens have it
//                                             and it has a name (pageLabel)
//   pageLabel(page, hass, config) -> string|null  card.notices.page.<id>, else the screen's own label
//   watched(hass, config) -> any[]            what the card reads from hass: the hub, mode, screens and
//                                             hide_when states, the language; the card redraws only when
//                                             one of them changes (compared by identity)
//   lineButtons(ctx, item, part, hass, config) the centre line's buttons: "open", "details", "snooze",
//                                             "dismiss", "restore", in that order
//   pressesOf({send, redraw, store})          one tracker of the card's pressed places: a pressed notice
//                                             is busy until the part of its hub block the response changes
//                                             does (attention or acknowledged for acknowledge; hidden or
//                                             hidden_until for snooze, dismiss and restore), it leaves or
//                                             comes back with a new `since` (a new episode), the call is
//                                             rejected or PRESS_MS pass; a rejection or a timeout is
//                                             said for SAY_MS. Trackers on one store (pressStore()) share their
//                                             presses: a notice pressed through one is busy in all, also after
//                                             its tracker detach()es (a rebuilt dashboard's new card). A
//                                             tracker is told of changes (redraw) only while attach()ed
//   SOUND_SECONDS                             one run of the full screen's sound
//   t                                         the cards' translator

import en from '../../translations/en.json' with { type: 'json' };
import de from '../../translations/de.json' with { type: 'json' };
import pl from '../../translations/pl.json' with { type: 'json' };
import {createT, language} from './i18n.js';
import {hubMode, hubStrings, whenStrings, ladder, canRestore, conditionActions} from './notices.js';
import {allHold} from './weather-warnings.js';

export const t = createT({en, de, pl});

// A pressed place waits this long at most for the hub to show the response; a failure is said this long.
export const PRESS_MS = 30000;
export const SAY_MS = 6000;
// One run of the full screen's sound; it runs again while the alarm lasts.
export const SOUND_SECONDS = 300;

const GONE = new Set(['unknown', 'unavailable']);

// A notice's colour by its severity: info neutral, warning amber, critical red. A severity the card
// does not know draws as critical: a notice the card cannot place is not made to look harmless.
export const SEVERITY_COLOURS = Object.freeze({info: '#9e9e9e', warning: '#ffb74d', critical: '#ff6b5f'});
const RANK = ['info', 'warning', 'critical'];
export const severityOf = (severity) => (typeof severity === 'string' && Object.hasOwn(SEVERITY_COLOURS, severity) ? severity : 'critical');
export const severityColour = (severity) => SEVERITY_COLOURS[severityOf(severity)];

export function classicCtx(hass, config = {}) {
  return {
    hass,
    lang: language(hass),
    t: (key, vars) => t(hass, key, vars),
    config: {notices: config.notices, notices_respond: config.notices_respond, notices_strings: config.notices_strings,
      screen: {id: config.surface}},
    state: (id) => {
      const s = id ? hass?.states?.[id] : null;
      return s ? {state: s.state, attrs: s.attributes ?? {}} : null;
    },
  };
}

// The strings' load itself, its retry gate and its waiting callbacks are lib/notices.js's (whenStrings).
export function syncStrings(ctx, done) {
  const {url, version} = hubStrings(ctx);
  if (version != null) whenStrings(url, version, done);
}

export function modeOf(hass, config = {}) {
  const s = config.mode ? hass?.states?.[config.mode] : null;
  return s && !GONE.has(s.state) ? s.state : null;
}

export function topPlace(ctx, hass, config = {}) {
  if (!hubMode(ctx) || modeOf(hass, config) !== 'ambient') return 'none';
  const {banner, pill} = ladder(ctx);
  if (banner.length) return 'banner';
  return pill.length ? 'pill' : 'none';
}

export function pillView(ctx, hass, config = {}) {
  if (topPlace(ctx, hass, config) !== 'pill') return null;
  const {pill} = ladder(ctx);
  const severity = RANK[Math.max(...pill.map((i) => RANK.indexOf(severityOf(i.notice?.severity))))];
  if (pill.length === 1) return {icon: pill[0].icon, text: pill[0].label, count: 1, severity};
  // Several notices of severity info only: how many notices, under the info icon, not "N alerts".
  if (severity === 'info') return {icon: pill.every(i => i.notice?.kind === 'plants.dry') ? pill[0].icon : 'mdi:information-outline', text: ctx.t('card.notices.notices_count', {count: pill.length}), count: pill.length, severity};
  return {icon: 'mdi:alert', text: ctx.t('card.notices.alerts', {count: pill.length}), count: pill.length, severity};
}

export function bannerView(ctx, hass, config = {}) {
  if (topPlace(ctx, hass, config) !== 'banner') return null;
  const {banner, pill} = ladder(ctx);
  const item = banner[0];
  return {item, more: banner.length - 1 + pill.length, page: pageOf(item, hass, config)};
}

export function alarmView(ctx, hass, config = {}) {
  if (!hubMode(ctx)) return null;
  const {alarm} = ladder(ctx);
  if (!alarm.length) return null;
  const item = alarm[0];
  return {item, more: alarm.length - 1, page: pageOf(item, hass, config)};
}

export function buttonView(ctx, hass, config = {}) {
  if (!hubMode(ctx) || modeOf(hass, config) !== 'controls') return null;
  if (config.hide_when && allHold(hass, config.hide_when)) return null;
  const {alarm, banner, pill} = ladder(ctx);
  const count = alarm.length + banner.length + pill.length;
  return {count, alert: !!(alarm.length || banner.length || pill.some(i => i.notice?.severity !== 'info'))};
}

// The ids of the pages this screen has: the attribute `screens` of config.screens, a list of
// {id, ...} (or of ids).
function screensOf(hass, config) {
  const list = config.screens ? hass?.states?.[config.screens]?.attributes?.screens : null;
  return Array.isArray(list) ? list.map((s) => (typeof s === 'string' ? {id: s} : s)).filter((s) => typeof s?.id === 'string') : [];
}

// A page's name: the card's own string, else the label the screen gives it; null with neither.
export function pageLabel(page, hass, config = {}) {
  const key = `card.notices.page.${page}`;
  const own = t(hass, key);
  if (own !== key) return own;
  const label = screensOf(hass, config).find((s) => s.id === page)?.label;
  return typeof label === 'string' && label.trim() ? label : null;
}

export function pageOf(item, hass, config = {}) {
  const page = item?.page;
  if (typeof page !== 'string' || !page || !screensOf(hass, config).some((s) => s.id === page)) return null;
  return pageLabel(page, hass, config) ? page : null;
}

export function watched(hass, config = {}) {
  const st = (id) => (id ? hass?.states?.[id] : undefined);
  const hide = Array.isArray(config.hide_when) ? config.hide_when.map((c) => st(c?.entity)) : [];
  return [language(hass), st(config.notices), st(config.mode), st(config.screens), ...hide];
}

// A hidden line offers only Show again, and only when the hub has it. Any other line: Show {page} when
// this screen has the page, Details when the card was given the sheet, and the same guarded
// condition responses as NG. An older hub retains the legacy actions.
export function lineButtons(ctx, item, part, hass, config = {}) {
  if (part === 'hidden') return canRestore(ctx) ? ['restore'] : [];
  const out = [];
  if (pageOf(item, hass, config)) out.push('open');
  const sheets = Array.isArray(config.sheets) ? config.sheets : [];
  if (item?.sheet && sheets.includes(item.sheet)) out.push('details');
  out.push(...conditionActions(ctx, item));
  return out;
}

// The part of a notice's hub block a response is meant to change; any other response: the whole block.
const WATCH = {seen: ['seen_at'], acknowledge: ['attention', 'acknowledged'], snooze: ['hidden', 'hidden_until'],
  hide: ['hidden', 'hidden_until'], dismiss: ['hidden', 'hidden_until'], restore: ['hidden', 'hidden_until']};
function watchText(item, response) {
  const hub = item?.notice?.hub;
  const block = hub && typeof hub === 'object' ? hub : null;
  if (!block || !Object.hasOwn(WATCH, response)) return JSON.stringify(block);
  return JSON.stringify(WATCH[response].map((k) => block[k] ?? null));
}

export const pressStore = () => ({busy: new Map(), said: new Map(), redraws: new Set()});

export function pressesOf({send, redraw, store = pressStore()}) {
  const {busy, said, redraws} = store;   // busy: key -> {response, watch, since, timer}; said: key -> {text, timer}
  const notify = () => {
    for (const fn of [...redraws]) {
      try { fn(); } catch (err) { console.error('notices: a redraw failed', err); }
    }
  };
  const release = (key) => { clearTimeout(busy.get(key)?.timer); busy.delete(key); };
  const say = (key, text) => {
    clearTimeout(said.get(key)?.timer);
    const timer = setTimeout(() => { if (said.get(key)?.timer === timer) { said.delete(key); notify(); } }, SAY_MS);
    said.set(key, {text, timer});
  };
  const unsay = () => { for (const {timer} of said.values()) clearTimeout(timer); said.clear(); };
  return {
    busy: (key) => busy.has(key),
    said: (key) => said.get(key)?.text ?? null,
    press(item, response) {
      const key = item?.key;
      if (key == null || busy.has(key)) return;
      if (said.has(key)) { clearTimeout(said.get(key).timer); said.delete(key); }
      const timer = setTimeout(() => {
        if (busy.get(key)?.timer !== timer) return;
        busy.delete(key);
        say(key, 'respond_timeout');
        notify();
      }, PRESS_MS);
      busy.set(key, {response, watch: watchText(item, response), since: item.since ?? null, timer});
      notify();
      let call;
      try { call = Promise.resolve(send(item, response)); } catch (err) { call = Promise.reject(err); }
      call.catch(() => {
        if (busy.get(key)?.timer !== timer) return;
        release(key);
        say(key, 'respond_failed');
        notify();
      });
    },
    // What the hub made of a response: the part of the notice's hub block it changes changed, or it left
    // (also: it is a new episode of the same id).
    sync(items) {
      const now = new Map((items ?? []).map((i) => [i.key, i]));
      let changed = false;
      for (const [key, w] of [...busy]) {
        const item = now.get(key);
        if (!item || (item.since ?? null) !== w.since || watchText(item, w.response) !== w.watch) { release(key); changed = true; }
      }
      if (changed) notify();
    },
    attach() { redraws.add(redraw); },
    // The card left the page: it is told nothing more. A pressed notice stays busy (its own timer, at
    // most PRESS_MS) so a new card on the same store does not send again; what was said goes with the
    // last tracker.
    detach() {
      redraws.delete(redraw);
      if (!redraws.size) unsay();
    },
    // Everything goes, for every tracker on the store.
    destroy() {
      redraws.delete(redraw);
      for (const key of [...busy.keys()]) release(key);
      unsay();
    },
  };
}
