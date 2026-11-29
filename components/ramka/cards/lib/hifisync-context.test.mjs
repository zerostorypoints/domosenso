import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { HiFiContextView } from './hifisync-context.js';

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
  assert.equal(shadow.querySelector('dl').hidden, true);
  assert.equal(rendered.at(-1).focus, null);
});
