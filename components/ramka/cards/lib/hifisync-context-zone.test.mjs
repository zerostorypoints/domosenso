// The HiFiSync view's header in the classic Ramka's ambient top zone (SPEC-080), on the page's own window;
// hifisync-context.test.mjs pins its rendering without the zone (NG and a classic dashboard without it).
import assert from 'node:assert/strict';
import test from 'node:test';
import '../testing/dom-env.mjs';
import { HiFiContextView } from './hifisync-context.js';
import { setZone, holdZoneLeft } from './ramka-zone.js';

const banner = {};

test('with the zone the page name follows the brand as one group in the left half, its edge reported', () => {
  setZone(false);
  const host = document.createElement('section');
  document.body.append(host);
  const view = new HiFiContextView(host, () => ({update() {}}), {});
  view.show({page: 'system', parts: [], locale: 'en', name: 'Living room', focus: null, stale: false});
  const group = host.shadowRoot.querySelector('.group');
  group.getBoundingClientRect = () => ({left: 44, right: 231.4, top: 20, bottom: 64, width: 187.4, height: 44});
  const root = document.documentElement.style;
  try {
    assert.equal(host.hasAttribute('data-zone'), false, 'no zone: as before');
    assert.equal(root.getPropertyValue('--ramka-zone-title-end'), '');
    setZone(true);
    assert.equal(host.hasAttribute('data-zone'), true);
    assert.equal(root.getPropertyValue('--ramka-zone-title-end'), '232px', 'where the weather banner starts');
    assert.deepEqual([...group.children].map((el) => el.className), ['brand', 'sep', 'page', 'stale']);
    // The weather banner does not move it: it starts after the group.
    holdZoneLeft(banner, true);
    assert.equal(root.getPropertyValue('--ramka-zone-title-end'), '232px');
    holdZoneLeft(banner, false);
    view.dispose();
    assert.equal(root.getPropertyValue('--ramka-zone-title-end'), '', 'gone: no edge');
  } finally { setZone(false); host.remove(); }
});
