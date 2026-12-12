import {test} from 'node:test';
import assert from 'node:assert/strict';
import './testing/dom-env.mjs';
import {weatherBanner, bannerTop, styleOf, secondsOf, STYLES, forgetBanner} from './weather-banner-card.js';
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

// Beside the notices the weather banner stands at 72 px, clear of the ambient page's title at the top
// left, pill or no pill (the pill is at the top right); 96 px under the full-width notice banner.
// Without the hub (legacy) it stays at 16 px, as before the hub.
test('beside: it stays, at 72 px clear of the page title, 96 px under the notice banner', async () => {
  await strings({en: {'climate-air': STRINGS.en['climate-air']}});
  assert.ok(weatherBanner(withHub([CO2]), HUBBED));
  assert.equal(bannerTop(withHub([]), HUBBED), 72);
  assert.equal(bannerTop(withHub([CO2]), HUBBED), 72);
  assert.equal(bannerTop(withHub([RED, CO2]), HUBBED), 96);
  assert.equal(bannerTop(withHub([CO2], {mode: 'controls'}), HUBBED), 72);
  assert.equal(bannerTop(withHub([CO2]), config), 16);
});

test('the card sets its top from the place, and redraws when the strings arrive', async () => {
  clearStrings();
  const back = stubFetch({en: {'climate-air': STRINGS.en['climate-air']}});
  const el = document.createElement('weather-banner-card');
  el.setConfig(HUBBED);
  document.body.append(el);
  el.hass = withHub([CO2_BANNER]);
  const host = el.layer.host;
  assert.equal(host.style.top, '16px');   // the strings not loaded yet: legacy
  await loadStrings('/local/domosenso/notices/en.json', 7);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(host.style.top, '96px');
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

test('a setConfig that drops notices puts the top back', async () => {
  await strings(AIR_ONLY);
  const el = document.createElement('weather-banner-card');
  el.setConfig(HUBBED);
  document.body.append(el);
  el.hass = withHub([CO2_BANNER]);
  assert.equal(el.layer.host.style.top, '96px');
  el.setConfig(config);
  assert.equal(el.layer.host.style.top, '');
  el.remove();
});
