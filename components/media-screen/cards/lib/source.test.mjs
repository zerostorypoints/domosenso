import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logoFor, sourceName, macOf, audioSensorMacs, deviceIdOfMac } from './source.js';

test('the part a person names the source by', () => {
  assert.equal(sourceName('Naim Uniti Star · TV (Apple TV)'), 'Apple TV');
  assert.equal(sourceName('Naim Uniti Star · Qobuz'), 'Qobuz');
  assert.equal(sourceName('Turntable'), 'Turntable');
  assert.equal(sourceName(''), '');
  assert.equal(sourceName(undefined), '');
});

test('a logo for the first name the home has one for, any case', () => {
  const logos = { Netflix: '/local/logos/netflix.png', 'Apple TV': '/local/logos/apple-tv.png' };
  assert.equal(logoFor(logos, 'netflix', 'Apple TV'), '/local/logos/netflix.png');
  assert.equal(logoFor(logos, undefined, 'The Crown', 'Apple TV'), '/local/logos/apple-tv.png');
  assert.equal(logoFor(logos, 'Disney+'), '');
  assert.equal(logoFor(undefined, 'Netflix'), '');
  assert.equal(logoFor({ Netflix: '' }, 'Netflix'), '');
});

const HASS = {
  entities: { 'sensor.spec': { device_id: 'dev1' }, 'sensor.nodev': {}, 'sensor.nomac': { device_id: 'dev2' } },
  devices: { dev1: { connections: [['bluetooth', 'x'], ['mac', 'AA:BB:CC:DD:EE:01']] }, dev2: { connections: [['zigbee', 'y']] } },
};

test('macOf: entity to device to its mac connection, lower case; otherwise null', () => {
  assert.equal(macOf(HASS, 'sensor.spec'), 'aa:bb:cc:dd:ee:01');
  assert.equal(macOf(HASS, 'sensor.nodev'), null);
  assert.equal(macOf(HASS, 'sensor.nomac'), null);
  assert.equal(macOf(HASS, 'sensor.unknown'), null);
  assert.equal(macOf({}, 'sensor.spec'), null);
  assert.equal(macOf(HASS, null), null);
});

test('deviceIdOfMac is macOf in reverse over the devices', () => {
  assert.equal(deviceIdOfMac(HASS, 'aa:bb:cc:dd:ee:01'), 'dev1');
  assert.equal(deviceIdOfMac(HASS, 'aa:bb:cc:dd:ee:99'), null);
  assert.equal(deviceIdOfMac({}, 'aa:bb:cc:dd:ee:01'), null);
});

test("audioSensorMacs: every audio-sensor board Home Assistant knows, by MAC (the views' fallback)", () => {
  const hass = { devices: {
    a: { model: "audio-sensor", connections: [["mac", "AA:BB:CC:00:00:01"]] },
    b: { model: "audio-sensor-pdm", connections: [["mac", "aa:bb:cc:00:00:02"]] },
    c: { model: "Naim", connections: [["mac", "aa:bb:cc:00:00:03"]] },
    d: { model: "audio-sensor", connections: [] },
  } };
  assert.deepEqual(audioSensorMacs(hass), ["aa:bb:cc:00:00:01", "aa:bb:cc:00:00:02"]);
  assert.deepEqual(audioSensorMacs({}), []);
});
