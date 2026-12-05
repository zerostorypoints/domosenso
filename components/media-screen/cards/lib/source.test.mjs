import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logoFor, sourceName } from './source.js';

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
