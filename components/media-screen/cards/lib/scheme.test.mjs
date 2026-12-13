import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schemeOf } from './scheme.js';

test('scheme: Dark and Light as chosen; Auto light while the sun is up', () => {
  assert.equal(schemeOf('Dark', 'above_horizon'), 'dark');
  assert.equal(schemeOf('Light', 'below_horizon'), 'light');
  assert.equal(schemeOf('Auto', 'above_horizon'), 'light');
  assert.equal(schemeOf('Auto', 'below_horizon'), 'dark');
});

test('scheme: no helper, an unknown option or no sun stays dark', () => {
  assert.equal(schemeOf(undefined, 'above_horizon'), 'dark');
  assert.equal(schemeOf('Sepia', 'above_horizon'), 'dark');
  assert.equal(schemeOf('Auto', undefined), 'dark');
});
