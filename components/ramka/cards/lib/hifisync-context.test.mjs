import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { HiFiContextView } from './hifisync-context.js';
import PRE_ZONE from '../testing/hifisync-css-pre-zone.json' with { type: 'json' };

test('shows a component in its room with saved distances and a shared drawing selection', () => {
  const window = new Window();
  const element = window.document.createElement('section');
  const room = {name: 'Sample room', widthM: 5, lengthM: 6, heightM: 2.5,
    placements: [{role: 'listening', xM: 3, yM: 4}]};
  const focus = {key: 'right', index: 1, component: {label: 'Sample speaker', role: 'speaker'},
    placement: {role: 'right', xM: 4, yM: 1, rotationDeg: 350}};
  const rendered = [];
  const view = new HiFiContextView(element, () => ({update: state => rendered.push(state)}), {});
  view.show({page: 'room', name: room.name, room, rack: [], parts: [focus], focus, locale: 'pl'});
  const shadow = element.shadowRoot;
  assert.equal(shadow.querySelector('h2').textContent, 'Sample speaker');
  assert.match(shadow.querySelector('dl').textContent, /3,16 m/);
  assert.match(shadow.querySelector('dl').textContent, /1,00 m/);
  assert.match(shadow.querySelector('dl').textContent, /[−-]10°/u);
  assert.equal(rendered.at(-1).focus.key, 'right');
  view.show({page: 'room', name: room.name, room, rack: [], parts: [focus], focus: null, locale: 'pl'});
  assert.equal(shadow.querySelector('h2').textContent, room.name);
  assert.equal(shadow.querySelector('.measurements').hidden, true);
  assert.equal(rendered.at(-1).focus, null);
  view.show({page: 'room', name: room.name, room, rack: [], parts: [focus], focus: null, locale: 'pl', stale: true});
  assert.equal(shadow.querySelector('.stale').textContent, 'Dane z ostatniego odczytu');
  assert.equal(shadow.querySelector('.stale').hidden, false);
  view.show({page: 'room', name: room.name, room, rack: [], parts: [focus], focus: null, locale: 'pl', stale: false});
  assert.equal(shadow.querySelector('.stale').hidden, true);
});

test('stationary Room touch renews the hold until pointer capture is lost', t => {
  t.mock.timers.enable({apis: ['setInterval']});
  const window = new Window();
  const element = window.document.createElement('section');
  const events = [];
  const room = {name: 'Sample room', widthM: 5, lengthM: 6, heightM: 2.5, placements: []};
  const view = new HiFiContextView(element, () => ({update() {}}),
    {interact: (action, id) => events.push([action, id])});
  view.show({page: 'room', name: room.name, room, rack: [], parts: [], focus: null, locale: 'en'});
  const art = element.shadowRoot.querySelector('.drawing');
  const pointer = name => new window.PointerEvent(name, {pointerId: 7, button: 0, bubbles: true});
  art.dispatchEvent(pointer('pointerdown'));
  t.mock.timers.tick(35_000);
  assert.equal(events.filter(([action]) => action === 'progress').length, 7);
  assert.deepEqual(events.at(-1), ['progress', '7']);
  art.dispatchEvent(pointer('lostpointercapture'));
  assert.deepEqual(events.at(-1), ['end', '7']);
  t.mock.timers.tick(30_000);
  assert.deepEqual(events.at(-1), ['end', '7']);
  view.dispose();
});

test('uses the catalog type and renders the approved brand asset', () => {
  const window = new Window();
  const element = window.document.createElement('section');
  const focus = {key: 'phono', index: 0, members: [], component: {
    label: 'Example Fono', role: 'processor', drawing: {rackKind: 'phono'},
  }};
  const view = new HiFiContextView(element, () => ({update() {}}), {},
    {medallion: '<svg viewBox="0 0 100 100"></svg>'});
  view.show({page: 'system', name: 'Stereo', parts: [focus], turns: [focus], focus, locale: 'pl'});
  assert.equal(element.shadowRoot.querySelector('.role').textContent, 'Przedwzmacniacz gramofonowy');
  assert.equal(element.shadowRoot.querySelector('.medallion svg').getAttribute('viewBox'), '0 0 100 100');
});

function roomView(locale = 'en') {
  const window = new Window();
  const element = window.document.createElement('section');
  const room = {name: 'Sample room', widthM: 5, lengthM: 6, heightM: 2.5, placements: []};
  const rendered = [];
  const view = new HiFiContextView(element, () => ({update: state => rendered.push(state)}), {});
  const show = extra => view.show({page: 'room', name: room.name, room, rack: [], parts: [], focus: null, locale, ...extra});
  return {element, rendered, show, line: () => element.shadowRoot.querySelector('.listeners')};
}

test('room page passes listeners to the drawing and counts them under the heading', () => {
  const {rendered, show, line} = roomView();
  const listeners = [{xM: 2.5, yM: 3.1}, {xM: 3, yM: 3.2}];
  show({listeners, listenerCount: 2});
  assert.deepEqual(rendered.at(-1).listeners, listeners);
  assert.equal(line().hidden, false);
  assert.equal(line().textContent, '2 on the sofa');
  show({listeners, listenerCount: 2, locale: 'de'});
  assert.equal(line().textContent, '2 auf dem Sofa');
  show({listeners, listenerCount: 2, locale: 'pl'});
  assert.equal(line().textContent, 'Na kanapie: 2');
});

test('no listeners entity, no dots and no count line', () => {
  const {rendered, show, line} = roomView();
  show({});
  assert.deepEqual(rendered.at(-1).listeners ?? [], []);
  assert.equal(line().hidden, true);
  show({listeners: [], listenerCount: null});
  assert.equal(line().hidden, true);
  show({listeners: [], listenerCount: 0});
  assert.equal(line().hidden, true);
});

test('people attribute absent (snapshot expired) shows the count only', () => {
  const {rendered, show, line} = roomView();
  show({listeners: [], listenerCount: 3});
  assert.deepEqual(rendered.at(-1).listeners, []);
  assert.equal(line().textContent, '3 on the sofa');
});

test('the count line belongs to the Room page only', () => {
  const {element, show, line} = roomView();
  show({listenerCount: 2});
  assert.equal(line().hidden, false);
  show({page: 'system', room: null, listenerCount: 2});
  assert.equal(line().hidden, true);
});

// The classic Ramka's notice pill (notices-card, SPEC-083) sits over this view's top right corner, where
// the page name is. The header keeps its right padding unless the pill's published width is larger;
// without the property the computed padding is the same as before.
test('the header leaves the notice pill its corner, and is unchanged without one', () => {
  const window = new Window();
  const element = window.document.createElement('section');
  new HiFiContextView(element, () => ({update() {}}), {});
  const css = element.shadowRoot.querySelector('style').textContent.replace(/\s+/g, ' ');
  assert.ok(css.includes('header, footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: clamp(12px, 2.7vh, 28px) clamp(17px, 4vw, 56px); color: var(--muted);'), 'the shared rule as before');
  assert.ok(css.includes('header { border-bottom: 1px solid var(--line); padding-right: max(clamp(17px, 4vw, 56px), var(--ramka-notice-pill-w, 0px)); }'));
});

// NG and a classic dashboard without the zone: the header renders exactly as before the zone. The group
// is no box (display: contents) and the order keeps brand, stale, page from left to right; every rule the
// zone adds is under :host([data-zone]), which only the classic page's own window sets.
test('without the zone the header is as before: the group is no box, the order as before', () => {
  const window = new Window();
  const element = window.document.createElement('section');
  window.document.body.append(element);
  const view = new HiFiContextView(element, () => ({update() {}}), {});
  view.show({page: 'system', parts: [], locale: 'en', name: 'Room', focus: null, stale: true});
  const css = element.shadowRoot.querySelector('style').textContent.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
  assert.equal(element.hasAttribute('data-zone'), false);
  // Every rule outside :host([data-zone]) is one of the stylesheet before the zone (pinned from the
  // branch point, testing/hifisync-css-pre-zone.json), the four that keep the group out of the layout,
  // or the header's room for the notice pill, which is the old padding while no pill is shown.
  const NEUTRAL = ['.group { display: contents; }', '.sep { display: none; }', '.stale { order: 1; }', '.page { order: 2; }'];
  const PILL = ['header { border-bottom: 1px solid var(--line); }',
    'header { border-bottom: 1px solid var(--line); padding-right: max(clamp(17px, 4vw, 56px), var(--ramka-notice-pill-w, 0px)); }'];
  const expected = PRE_ZONE.flatMap((r) => r === PILL[0] ? [PILL[1]] : r.startsWith('header strong') ? [r, ...NEUTRAL] : [r]);
  const rules = css.split('}').map((r) => r.trim()).filter(Boolean).map((r) => `${r} }`);
  const unscoped = rules.filter((r) => !r.startsWith(':host([data-zone]'));
  assert.deepEqual(unscoped, expected);
  assert.ok(rules.length - unscoped.length >= 6, "the zone's own rules");
  const header = element.shadowRoot.querySelector('header');
  assert.equal(header.querySelector('.page').textContent, 'System');
  assert.equal(header.querySelector('.stale').hidden, false);
});
