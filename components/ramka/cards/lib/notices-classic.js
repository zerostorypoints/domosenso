// What the classic Ramka's notices card draws from the hub (SPEC-080, "The places"). The rules
// themselves (hub mode, the strings, the ladder) are lib/notices.js's; this turns a classic card's
// config into the ctx those rules read, and decides the places by the dashboard's mode.
//
//   classicCtx(hass, config) -> ctx           {hass, lang, t, config: {notices, notices_respond,
//                                             notices_strings, screen: {id: surface}}, state}; no
//                                             `attention`: the classic dashboard draws no legacy items
//   syncStrings(ctx, done)                    loads the strings of hubStrings(ctx); done() when a load ends
//   modeOf(hass, config) -> string|null       the state of config.mode
//   topPlace(ctx, hass, config)               "none" | "pill" | "banner": what the top layer shows
//   pillView(ctx, hass, config)               null | {icon, text, count}
//   buttonView(ctx, hass, config)             null | {count, alert, compact}
//   t                                         the cards' translator

import en from '../../translations/en.json' with { type: 'json' };
import de from '../../translations/de.json' with { type: 'json' };
import pl from '../../translations/pl.json' with { type: 'json' };
import {createT, language} from './i18n.js';
import {hubMode, hubStrings, loadStrings, stringsNow, ladder, weatherPlace} from './notices.js';
import {allHold} from './weather-warnings.js';

export const t = createT({en, de, pl});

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

// (url, version) -> {pending, ok, at, dones}: one load per strings version, whichever card asks.
const SYNCED = new Map();
const RETRY_MS = 60000;

export function syncStrings(ctx, done) {
  const {url, version} = hubStrings(ctx);
  if (!url || version == null) return;
  const key = `${url}\n${version}`;
  const entry = SYNCED.get(key);
  if (entry?.pending) { entry.dones.push(done); return; }
  if (entry?.ok && stringsNow(url, version) != null) return;
  if (entry && !entry.ok && Date.now() - entry.at < RETRY_MS) return;
  const next = {pending: true, ok: false, at: 0, dones: [done]};
  SYNCED.set(key, next);
  loadStrings(url, version).then((value) => {
    next.pending = false;
    next.ok = value != null;
    next.at = Date.now();
    for (const fn of next.dones.splice(0)) fn();
  });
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

export function buttonView(ctx, hass, config = {}) {
  if (!hubMode(ctx) || modeOf(hass, config) !== 'controls') return null;
  if (config.hide_when && allHold(hass, config.hide_when)) return null;
  const {alarm, banner, pill} = ladder(ctx);
  const count = alarm.length + banner.length + pill.length;
  return {count, alert: count > 0, compact: weatherPlace(ctx) === 'beside'};
}
