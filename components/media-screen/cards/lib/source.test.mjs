import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceName } from './source.js';

test('the part a person names the source by', () => {
  assert.equal(sourceName('Naim Uniti Star · TV (Apple TV)'), 'Apple TV');
  assert.equal(sourceName('Naim Uniti Star · Qobuz'), 'Qobuz');
  assert.equal(sourceName('Turntable'), 'Turntable');
  assert.equal(sourceName(''), '');
  assert.equal(sourceName(undefined), '');
});
