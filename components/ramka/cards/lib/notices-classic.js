// What the classic Ramka's notices card draws from the hub (SPEC-080, "The places"). The rules
// themselves (hub mode, the strings, the ladder) are lib/notices.js's; this turns a classic card's
// config into the ctx those rules read, and decides the places by the dashboard's mode.
//
//   classicCtx(hass, config) -> ctx           {hass, lang, t, config: {notices, notices_respond,
//                                             notices_strings, screen: {id: surface}}, state}; no
//                                             `attention`: the classic dashboard draws no legacy items
//   syncStrings(ctx, done)                    loads the strings of hubStrings(ctx); done() once when a load ends
//                                             (pass one stable done per card)
//   modeOf(hass, config) -> string|null       the state of config.mode
//   topPlace(ctx, hass, config)               "none" | "pill" | "banner": what the top layer shows
//   pillView(ctx, hass, config)               null | {icon, text, count}
//   bannerView(ctx, hass, config)             null | {item, more, page}: the first notice at `interrupt`,
//                                             the count of the other active ones (banner and pill), its
//                                             page when this screen has it (pageOf), else null
//   buttonView(ctx, hass, config)             null | {count, alert, compact}
//   pageOf(item, hass, config) -> string|null the item's page when the screens of config.screens have it
//                                             and it has a name (pageLabel)
//   pageLabel(page, hass, config) -> string|null  card.notices.page.<id>, else the screen's own label
//   watched(hass, config) -> any[]            what the card reads from hass: the hub, mode, screens and
//                                             hide_when states, the language; the card redraws only when
//                                             one of them changes (compared by identity)
//   lineButtons(ctx, item, part, hass, config) the centre line's buttons: "open", "details", "snooze",
//                                             "dismiss", "restore", in that order
//   pressesOf({send, redraw})                 one tracker of the card's pressed places: a pressed notice
//                                             is busy until its hub block changes, it leaves, the call is
//                                             rejected or PRESS_MS pass; a rejection or a timeout is said
//                                             for SAY_MS
//   t                                         the cards' translator

import en from '../../translations/en.json' with { type: 'json' };
import de from '../../translations/de.json' with { type: 'json' };
import pl from '../../translations/pl.json' with { type: 'json' };
import {createT, language} from './i18n.js';
import {hubMode, hubStrings, whenStrings, ladder, weatherPlace, canRestore} from './notices.js';
import {allHold} from './weather-warnings.js';

export const t = createT({en, de, pl});

// A pressed place waits this long at most for the hub to show the response; a failure is said this long.
export const PRESS_MS = 30000;
export const SAY_MS = 6000;

const GONE = new Set(['unknown', 'unavailable']);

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
  if (pill.length === 1) return {icon: pill[0].icon, text: pill[0].label, count: 1};
  return {icon: 'mdi:alert', text: ctx.t('card.notices.alerts', {count: pill.length}), count: pill.length};
}

export function bannerView(ctx, hass, config = {}) {
  if (topPlace(ctx, hass, config) !== 'banner') return null;
  const {banner, pill} = ladder(ctx);
  const item = banner[0];
  return {item, more: banner.length - 1 + pill.length, page: pageOf(item, hass, config)};
}

export function buttonView(ctx, hass, config = {}) {
  if (!hubMode(ctx) || modeOf(hass, config) !== 'controls') return null;
  if (config.hide_when && allHold(hass, config.hide_when)) return null;
  const {alarm, banner, pill} = ladder(ctx);
  const count = alarm.length + banner.length + pill.length;
  return {count, alert: count > 0, compact: weatherPlace(ctx) === 'beside'};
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
// this screen has the page, Details when the card was given the sheet, Later and Dismiss for a notice
// of class `condition` whose own attention is not `alarm` (an alarm lasts until its cause ends, also
// once acknowledged down to the banner or the pill).
export function lineButtons(ctx, item, part, hass, config = {}) {
  if (part === 'hidden') return canRestore(ctx) ? ['restore'] : [];
  const out = [];
  if (pageOf(item, hass, config)) out.push('open');
  const sheets = Array.isArray(config.sheets) ? config.sheets : [];
  if (item?.sheet && sheets.includes(item.sheet)) out.push('details');
  if (item?.cls === 'condition' && item.notice?.attention !== 'alarm') out.push('snooze', 'dismiss');
  return out;
}

const hubText = (item) => JSON.stringify(item?.notice?.hub ?? null);

export function pressesOf({send, redraw}) {
  const busy = new Map();     // key -> {hub: the notice's hub block as text when pressed, timer}
  const said = new Map();     // key -> {text, timer}
  const release = (key) => { clearTimeout(busy.get(key)?.timer); busy.delete(key); };
  const say = (key, text) => {
    clearTimeout(said.get(key)?.timer);
    const timer = setTimeout(() => { if (said.get(key)?.timer === timer) { said.delete(key); redraw(); } }, SAY_MS);
    said.set(key, {text, timer});
  };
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
        redraw();
      }, PRESS_MS);
      busy.set(key, {hub: hubText(item), timer});
      redraw();
      let call;
      try { call = Promise.resolve(send(item, response)); } catch (err) { call = Promise.reject(err); }
      call.catch(() => {
        if (busy.get(key)?.timer !== timer) return;
        release(key);
        say(key, 'respond_failed');
        redraw();
      });
    },
    // What the hub made of a response: the notice's own hub block changed, or it left.
    sync(items) {
      const now = new Map((items ?? []).map((i) => [i.key, hubText(i)]));
      let changed = false;
      for (const [key, w] of [...busy]) if (now.get(key) !== w.hub) { release(key); changed = true; }
      if (changed) redraw();
    },
    destroy() {
      for (const key of [...busy.keys()]) release(key);
      for (const {timer} of said.values()) clearTimeout(timer);
      said.clear();
    },
  };
}
