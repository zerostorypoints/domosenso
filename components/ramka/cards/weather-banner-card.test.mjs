import {test} from 'node:test';
import assert from 'node:assert/strict';
import './testing/dom-env.mjs';
import {weatherBanner, bannerTop, styleOf, secondsOf, STYLES, forgetBanner} from './weather-banner-card.js';
import {setZone, zoneLeftHeld} from './lib/ramka-zone.js';
import {beforeEach} from 'node:test';
beforeEach(() => forgetBanner());
import {hass as base, NOW, THUNDER, WIND} from './testing/weather-fixtures.mjs';
import {clearStrings, loadStrings} from './lib/notices.js';
import {HUB, CO2, RED, STRINGS, stubFetch} from './testing/notices-fixtures.mjs';
// CO₂ raised to interrupt: the notice banner, full width at the top.
const CO2_BANNER = {...CO2, attention: 'interrupt', hub: {...CO2.hub, attention: 'interrupt'}};

const MODE = 'input_select.ramka_mode';
const AMBIENT = 'input_select.ramka_ambient';
const MUSIC_VIEW = 'binary_sensor.ramka_music_view';
const AWNINGS = 'binary_sensor.awnings_wind';
const STYLE = 'input_select.ramka_weather_banner';
const SECONDS = 'input_number.ramka_weather_banner_s';
const config = {mode: MODE, modes: ['ambient'], awnings: AWNINGS, style: STYLE, seconds: SECONDS,
  hide_when: [{entity: AMBIENT, state: 'climate'}, {entity: MUSIC_VIEW, state: 'off'}]};

function hass({mode = 'ambient', ambient = 'air', musicView = 'off', awnings = 'off', style = 'icon', seconds = '30.0', ...rest} = {}) {
  const h = base(rest);
  Object.assign(h.states, {
    [MODE]: {state: mode, attributes: {}},
    [AMBIENT]: {state: ambient, attributes: {}},
    [MUSIC_VIEW]: {state: musicView, attributes: {}},
    [AWNINGS]: {state: awnings, attributes: {}},
    [STYLE]: {state: style, attributes: {}},
    [SECONDS]: {state: seconds, attributes: {}},
  });
  return h;
}

test('off first and by default: a missing or unknown setting is off', () => {
  assert.equal(STYLES[0], 'off');
  assert.equal(styleOf(hass({style: 'unknown'}), config), 'off');
  assert.equal(styleOf(hass(), {}), 'off');
  assert.equal(styleOf(hass({style: 'hide'}), config), 'hide');
  assert.equal(secondsOf(hass({seconds: '45.0'}), config), 45);
  assert.equal(secondsOf(hass({seconds: 'unavailable'}), config), 30);
});

test('over the ambient pages only, not over the controls, nor the Climate page', () => {
  assert.ok(weatherBanner(hass(), config));
  assert.equal(weatherBanner(hass({mode: 'controls'}), config), null);
  assert.equal(weatherBanner(hass({mode: 'calendar'}), config), null);
  assert.equal(weatherBanner(hass({mode: 'off'}), config), null);
  assert.equal(weatherBanner(hass({ambient: 'climate'}), config), null);
  // Climate behind the music view: the now-playing screen is on, the banner shows over it.
  assert.ok(weatherBanner(hass({ambient: 'climate', musicView: 'on'}), config));
  // Without a mode (the preview frames): whatever the tablet shows.
  assert.ok(weatherBanner(hass({mode: 'controls'}), {style: STYLE}));
});

test('hidden while the warning is off, with the awnings banner, or without the weather component', () => {
  assert.equal(weatherBanner(hass({on: 'off'}), config), null);
  assert.equal(weatherBanner(hass({awnings: 'on'}), config), null);
  assert.equal(weatherBanner({language: 'en', states: {}}, config), null);
});

test('the most severe warning, its icon and colour; the wind level without one', () => {
  const b = weatherBanner(hass({warnings: [THUNDER, WIND]}), config, NOW);
  assert.deepEqual({text: b.text, icon: b.icon, colour: b.colour},
    {text: 'Orange warning: Thunderstorm · until 22:00 · +1', icon: 'mdi:weather-lightning', colour: '#ffa94d'});
  const w = weatherBanner(hass({level: 'gale', gust: 70}), config, NOW);
  assert.deepEqual({text: w.text, icon: w.icon, colour: w.colour},
    {text: 'Gale · 45 km/h SW · gusts 70 km/h', icon: 'mdi:weather-windy', colour: '#ff7a5c'});
});

function card(t) {
  t.mock.timers.enable({apis: ['setTimeout', 'Date'], now: NOW});
  const el = document.createElement('weather-banner-card');
  el.setConfig(config);
  document.body.append(el);
  t.after(() => el.remove());
  return {el, banner: () => el.layer.querySelector('.banner')};
}

test('the card: nothing while off (the default), text only, never markup', (t) => {
  const {el, banner} = card(t);
  el.hass = hass({style: 'off', warnings: [THUNDER]});
  assert.equal(banner().hidden, true);
  el.hass = hass({style: 'unknown', warnings: [THUNDER]});
  assert.equal(banner().hidden, true);
  el.hass = hass({warnings: [{...THUNDER, event: '<img src=x>'}]});
  assert.equal(banner().hidden, false);
  assert.equal(el.layer.querySelector('img'), null);
  assert.match(el.layer.textContent, /Orange warning: <img src=x>/);
  assert.equal(el.layer.querySelector('ha-icon').getAttribute('icon'), 'mdi:weather-lightning');
  el.hass = hass({mode: 'controls', warnings: [THUNDER]});
  assert.equal(banner().hidden, true);
});

test('full text first, then the icon, hidden or always, as set; something new brings it back', (t) => {
  const {el, banner} = card(t);
  const compact = () => banner().classList.contains('compact');
  el.hass = hass({seconds: '10', warnings: [THUNDER]});
  assert.equal(banner().hidden, false);
  assert.equal(compact(), false);
  t.mock.timers.tick(9000);
  // Another end time, another wind speed: still the same message.
  el.hass = hass({seconds: '10', speed: 47, warnings: [{...THUNDER, expires: '2026-11-18T23:00:00+00:00'}]});
  assert.equal(compact(), false);
  t.mock.timers.tick(1100);
  assert.equal(compact(), true);
  assert.equal(banner().hidden, false);
  el.hass = hass({seconds: '10', warnings: [THUNDER, WIND]});  // one more warning: the full text again
  assert.equal(compact(), false);
  el.hass = hass({seconds: '10', style: 'hide', warnings: [THUNDER, WIND]});
  t.mock.timers.tick(10100);
  assert.equal(banner().hidden, true);
  el.hass = hass({seconds: '10', style: 'always', warnings: [THUNDER, WIND]});
  assert.equal(banner().hidden, false);
  assert.equal(compact(), false);
  el.hass = hass({style: 'off', warnings: [THUNDER, WIND]});
  assert.equal(banner().hidden, true);
});

test('the clock follows the warning, not the screen: hidden on the Climate page or the controls and back, still the icon', (t) => {
  const {el, banner} = card(t);
  const compact = () => banner().classList.contains('compact');
  el.hass = hass({seconds: '10', warnings: [THUNDER]});
  t.mock.timers.tick(10100);
  assert.equal(compact(), true);
  el.hass = hass({seconds: '10', ambient: 'climate', warnings: [THUNDER]});
  assert.equal(banner().hidden, true);
  el.hass = hass({seconds: '10', mode: 'controls', warnings: [THUNDER]});
  assert.equal(banner().hidden, true);
  el.hass = hass({seconds: '10', ambient: 'plants', warnings: [THUNDER]});
  assert.equal(banner().hidden, false);
  assert.equal(compact(), true, 'the same message: no second full text');
});

test('one clock for every copy of the card (the preview frames) and after a reload', (t) => {
  const first = card(t);
  first.el.hass = hass({seconds: '10', warnings: [THUNDER]});
  t.mock.timers.tick(10100);
  // A new element: another frame, or the page reloaded.
  const second = document.createElement('weather-banner-card');
  second.setConfig(config);
  document.body.append(second);
  t.after(() => second.remove());
  second.hass = hass({seconds: '10', warnings: [THUNDER]});
  assert.equal(second.layer.querySelector('.banner').classList.contains('compact'), true);
});

test('a restart (the sensor unavailable) does not restart the full text', (t) => {
  const {el, banner} = card(t);
  el.hass = hass({seconds: '10', warnings: [THUNDER]});
  t.mock.timers.tick(10100);
  el.hass = hass({seconds: '10', on: 'unavailable', warnings: []});
  el.hass = hass({seconds: '10', warnings: [THUNDER]});
  assert.equal(banner().classList.contains('compact'), true);
});

test('the warning over, then back: the full text again', (t) => {
  const {el, banner} = card(t);
  el.hass = hass({seconds: '10', warnings: [THUNDER]});
  t.mock.timers.tick(10100);
  el.hass = hass({seconds: '10', on: 'off', warnings: []});
  assert.equal(banner().hidden, true);
  el.hass = hass({seconds: '10', warnings: [THUNDER]});
  assert.equal(banner().classList.contains('compact'), false);
});

test('on the page the banner draws in a body layer above the HiFiSync music view, under the timer', async (t) => {
  const {readFile} = await import('node:fs/promises');
  const music = await readFile(new URL('./lib/hifisync-music.js', import.meta.url), 'utf8');
  const top = Math.max(...[...music.matchAll(/zIndex:\s*'(\d+)'/g)].map(m => Number(m[1])));
  const timer = Number((await readFile(new URL('./timer-status-card.js', import.meta.url), 'utf8')).match(/LAYER_Z='(\d+)'/)[1]);
  assert.ok(top >= 9800 && timer > top, 'the music view and timer layers were found');
  const {el} = card(t);
  el.hass = hass({warnings: [THUNDER]});
  const layer = [...document.body.children].find(e => e.shadowRoot?.querySelector('.banner'));
  assert.ok(layer, 'the banner is drawn in a layer of the page body');
  assert.ok(Number(layer.style.zIndex) > top, `layer z-index ${layer.style.zIndex} is above ${top}`);
  assert.ok(Number(layer.style.zIndex) < timer, `and under the timer's ${timer}: its alarm covers the banner`);
  assert.equal(layer.shadowRoot, el.layer);
  el.remove();
  assert.equal(layer.isConnected, false, 'the layer leaves with the card');
});

test('in a preview frame the banner stays in the frame (its fixed position is held by the box)', (t) => {
  t.mock.timers.enable({apis: ['setTimeout', 'Date'], now: NOW});
  const frame = document.createElement('screen-frame-card');
  const box = frame.attachShadow({mode: 'open'});
  document.body.append(frame);
  t.after(() => frame.remove());
  const el = document.createElement('weather-banner-card');
  el.setConfig(config);
  box.append(el);
  el.hass = hass({warnings: [THUNDER]});
  assert.equal(el.layer, el.shadowRoot);
  assert.equal(el.shadowRoot.querySelector('.banner').hidden, false);
  assert.equal([...document.body.children].some(e => e !== frame && e.shadowRoot?.querySelector('.banner')), false);
});

const HUBBED = {...config, notices: HUB, notices_strings: '/local/domosenso/notices/<lang>.json'};
const withHub = (notices, rest = {}) => {
  const h = hass(rest);
  h.states[HUB] = {state: String(notices.length), attributes: {kinds_index: 7, notices}};
  return h;
};
const strings = async (files) => { clearStrings(); const back = stubFetch(files); await loadStrings('/local/domosenso/notices/en.json', 7); back(); };

test('while the strings load the weather cards are as today', () => {
  clearStrings();
  assert.ok(weatherBanner(withHub([RED]), HUBBED));
  assert.equal(bannerTop(withHub([RED]), HUBBED), 16);
});

test('replaced: with weather in the hub\'s strings the banner draws nothing', async () => {
  await strings(STRINGS);
  assert.equal(weatherBanner(withHub([]), HUBBED), null);
  assert.ok(weatherBanner(withHub([]), config));            // without the key: as today
});

// SPEC-083, the ambient top zone: in the zone the banner (legacy or beside) sits in its left half, 4 px from
// the top, 40 px high, and the zone's quiet title gives way to it; under the notice banner it is simply
// covered. Without the zone (no Ramka gestures card, the preview's frames) it stays at 16 px as before.
test('beside: it stays; at 16 px without the zone, 4 px in it, whatever the notices show', async () => {
  await strings({en: {'climate-air': STRINGS.en['climate-air']}});
  setZone(false);
  assert.ok(weatherBanner(withHub([CO2]), HUBBED));
  for (const h of [withHub([]), withHub([CO2]), withHub([RED, CO2])]) assert.equal(bannerTop(h, HUBBED), 16);
  setZone(true);
  try {
    for (const h of [withHub([]), withHub([CO2]), withHub([RED, CO2])]) assert.equal(bannerTop(h, HUBBED), 4);
    assert.equal(bannerTop(withHub([CO2]), config), 4, 'legacy in the zone');
  } finally { setZone(false); }
});

test('in the zone the banner is 40 px high in its left half and holds it; out of it as before', async (t) => {
  clearStrings();
  t.mock.timers.enable({apis: ['setTimeout', 'Date'], now: NOW});
  setZone(false);
  const el = document.createElement('weather-banner-card');
  el.setConfig(config);
  document.body.append(el);
  t.after(() => { el.remove(); setZone(false); });
  el.hass = hass({warnings: [THUNDER]});
  const host = el.layer.host;
  const css = el.layer.querySelector('style').textContent.replace(/\s+/g, ' ');
  assert.equal(el.layer.querySelector('.banner').hidden, false);
  assert.deepEqual([host.style.top, host.hasAttribute('data-zone'), zoneLeftHeld()], ['16px', false, false]);
  setZone(true);
  assert.deepEqual([host.style.top, host.hasAttribute('data-zone'), zoneLeftHeld()], ['calc(var(--ramka-zone-y, 0px) + 4px)', true, true]);
  // After the zone's title, in what is left of the half, never narrower than its icon.
  assert.ok(css.includes(':host([data-zone]){left:calc(var(--ramka-zone-title-end,var(--ramka-zone-x,0px)) + 16px);min-width:64px;'), css);
  assert.ok(css.includes('max-width:calc(var(--ramka-zone-x,0px) + var(--ramka-zone-w,100vw) / 2 - var(--ramka-zone-title-end,var(--ramka-zone-x,0px)) - 32px)'), css);
  assert.ok(css.includes(':host([data-zone]) .banner{height:40px;box-sizing:border-box;padding:0 16px;font-size:20px}'), css);
  // Under a notice banner it hides, keeping its place in the half.
  const {coverZone} = await import('./lib/ramka-zone.js');
  const notices = {};
  coverZone(notices, true);
  assert.deepEqual([host.style.visibility, zoneLeftHeld()], ['hidden', true]);
  coverZone(notices, false);
  assert.equal(host.style.visibility, '');
  el.hass = hass({warnings: [THUNDER], mode: 'controls'});
  assert.equal(zoneLeftHeld(), false, 'not shown: the whole half is the title\'s');
  el.hass = hass({warnings: [THUNDER]});
  assert.equal(zoneLeftHeld(), true);
  el.remove();
  assert.equal(zoneLeftHeld(), false, 'gone: let go');
});

test('the card sets its top from the zone, and redraws when the strings arrive', async () => {
  clearStrings();
  const back = stubFetch(STRINGS);
  const el = document.createElement('weather-banner-card');
  el.setConfig(HUBBED);
  document.body.append(el);
  el.hass = withHub([CO2_BANNER], {warnings: [THUNDER]});
  const host = el.layer.host;
  assert.equal(host.style.top, '16px');   // the strings not loaded yet: legacy
  await loadStrings('/local/domosenso/notices/en.json', 7);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(el.layer.querySelector('.banner').hidden, true, 'replaced once the strings arrive');
  back();
  el.remove();
});

const AIR_ONLY = {en: {'climate-air': STRINGS.en['climate-air']}};

test('replaced: the banner is hidden, its timer cleared, and the message clock keeps running', async (t) => {
  await strings(AIR_ONLY);
  t.mock.timers.enable({apis: ['setTimeout', 'Date'], now: NOW});
  const el = document.createElement('weather-banner-card');
  el.setConfig(HUBBED);
  document.body.append(el);
  t.after(() => el.remove());
  const banner = () => el.layer.querySelector('.banner');
  const h = () => withHub([], {seconds: '10', warnings: [THUNDER]});
  el.hass = h();
  assert.equal(banner().hidden, false);
  assert.equal(banner().classList.contains('compact'), false);
  t.mock.timers.tick(5000);
  await strings(STRINGS);
  el.hass = h();
  assert.equal(banner().hidden, true);
  assert.equal(el._timer, null);
  t.mock.timers.tick(4000);
  await strings(AIR_ONLY);
  el.hass = h();
  assert.equal(banner().hidden, false);
  assert.equal(banner().classList.contains('compact'), false, 'still inside the original 10 s');
  t.mock.timers.tick(1500);
  el.hass = h();
  assert.equal(banner().classList.contains('compact'), true, 'the clock was not restarted');
});

test('legacy on the card: a failed load, a bad kinds_index, no hub entity, and replaced back to legacy', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout', 'Date'], now: NOW});
  const el = document.createElement('weather-banner-card');
  el.setConfig(HUBBED);
  document.body.append(el);
  t.after(() => el.remove());
  const banner = () => el.layer.querySelector('.banner');
  const top = () => el.layer.host.style.top;
  const h = (rest = {}) => withHub([CO2], {warnings: [THUNDER], ...rest});
  clearStrings();                                  // never loaded
  el.hass = h();
  assert.deepEqual([banner().hidden, top()], [false, '16px']);
  const back = stubFetch({});                       // the load fails
  await loadStrings('/local/domosenso/notices/en.json', 7);
  back();
  el.hass = h();
  assert.deepEqual([banner().hidden, top()], [false, '16px']);
  await strings(STRINGS);
  const bad = h();
  bad.states[HUB].attributes.kinds_index = 'x';
  el.hass = bad;
  assert.deepEqual([banner().hidden, top()], [false, '16px'], 'non-numeric kinds_index');
  const none = h();
  delete none.states[HUB];
  el.hass = none;
  assert.deepEqual([banner().hidden, top()], [false, '16px'], 'no hub entity');
  el.hass = h();
  assert.equal(banner().hidden, true, 'replaced');
  clearStrings();
  el.hass = bad;
  assert.deepEqual([banner().hidden, top()], [false, '16px'], 'back to legacy');
});

test('a setConfig that drops notices keeps the top: the zone decides it, not the notices', async () => {
  await strings(AIR_ONLY);
  setZone(false);
  const el = document.createElement('weather-banner-card');
  el.setConfig(HUBBED);
  document.body.append(el);
  el.hass = withHub([CO2_BANNER]);
  assert.equal(el.layer.host.style.top, '16px');
  el.setConfig(config);
  assert.equal(el.layer.host.style.top, '16px');
  el.remove();
});
