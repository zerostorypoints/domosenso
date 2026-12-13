import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLrc, lineAt, lrclibUrl, positionNow, lrclibSearchUrl, pickSynced } from './lyrics.js';

const LRC = `[ar:Someone]
[00:12.50]First line
[00:15.00][01:15.00]Chorus
[00:20.1]Third line
[00:22.00]
`;

test('LRC lines sorted by time, repeated timestamps expanded, tags and empty lines kept as pauses', () => {
  const lines = parseLrc(LRC);
  assert.deepEqual(lines.map((l) => [l.t, l.text]), [[12.5, 'First line'], [15, 'Chorus'], [20.1, 'Third line'], [22, ''], [75, 'Chorus']]);
});

test('the line at a position, -1 before the first', () => {
  const lines = parseLrc(LRC);
  assert.equal(lineAt(lines, 3), -1);
  assert.equal(lineAt(lines, 12.5), 0);
  assert.equal(lineAt(lines, 16), 1);
  assert.equal(lineAt(lines, 80), 4);
});

test('the LRCLIB request carries title, artist, album and the rounded duration', () => {
  const u = new URL(lrclibUrl({ title: 'So What', artist: 'Miles Davis', album: 'Kind of Blue', duration: 561.6 }));
  assert.equal(u.origin + u.pathname, 'https://lrclib.net/api/get');
  assert.equal(u.searchParams.get('track_name'), 'So What');
  assert.equal(u.searchParams.get('duration'), '562');
  assert.equal(lrclibUrl({ title: '', artist: 'x' }), null);
});

test('the playing position advances from the last update while playing', () => {
  const at = Date.parse('2026-12-06T10:00:00Z');
  const attrs = { media_position: 100, media_position_updated_at: '2026-12-06T10:00:00Z' };
  assert.equal(positionNow(attrs, 'playing', at + 5000), 105.5);   // whole seconds: half a second added
  assert.equal(positionNow(attrs, 'paused', at + 5000), 100);
  assert.equal(positionNow({ ...attrs, media_position: 100.25 }, 'playing', at + 5000), 105.25);   // a fraction is taken as it is
  assert.equal(positionNow({}, 'playing', at), null);
});

test('a line shows 0.8 s before its stamp; a long gap counts down to the next line', async () => {
  const { lyricAt: at } = await import('./lyrics.js');
  const lyricAt = (lines, pos) => at(lines, pos, 0.8);
  const lines = [{ t: 10, text: 'a' }, { t: 12, text: 'b' }, { t: 30, text: 'c' }];
  assert.deepEqual(lyricAt(lines, 9.0), { i: -1, count: 1 });      // the intro counts down to the first line too
  assert.deepEqual(lyricAt(lines, 9.3), { i: 0, count: 0 });      // shown before it is sung
  assert.deepEqual(lyricAt(lines, 20), { i: 1, count: 0 });       // in the gap, no dots yet
  assert.deepEqual(lyricAt(lines, 26.5), { i: 1, count: 3 });     // 2.7 s before "c" shows
  assert.deepEqual(lyricAt(lines, 28.5), { i: 1, count: 1 });
  assert.deepEqual(lyricAt(lines, 29.3), { i: 2, count: 0 });
  assert.deepEqual(lyricAt(lines, 10.5), { i: 0, count: 0 });     // a short gap: no dots
});

test('by default a line shows 1.2 s before its stamp', async () => {
  const { lyricAt, LEAD_S } = await import('./lyrics.js');
  assert.equal(LEAD_S, 1.2);
  assert.equal(lyricAt([{ t: 10, text: 'a' }, { t: 20, text: 'b' }], 18.9).i, 1);
  assert.equal(lyricAt([{ t: 10, text: 'a' }, { t: 20, text: 'b' }], 18.7).i, 0);
});

test('the LRCLIB search asks by title and artist only (the exact lookup failed on album or duration)', () => {
  const u = new URL(lrclibSearchUrl({ title: 'So What', artist: 'Miles Davis', album: 'Kind of Blue', duration: 562 }));
  assert.equal(u.origin + u.pathname, 'https://lrclib.net/api/search');
  assert.equal(u.searchParams.get('track_name'), 'So What');
  assert.equal(u.searchParams.get('artist_name'), 'Miles Davis');
  assert.equal(u.searchParams.get('album_name'), null);
  assert.equal(lrclibSearchUrl({ title: 'x', artist: '' }), null);
});

test('from the search, the timed lyrics nearest the track length, within 3 s; none timed or too far: null', () => {
  const r = (id, duration, synced) => ({ id, duration, syncedLyrics: synced ? '[00:01.00]x' : null, plainLyrics: 'x' });
  assert.equal(pickSynced([r(1, 562, false), r(2, 565, true), r(3, 561, true)], 562).id, 3);
  assert.equal(pickSynced([r(1, 562, false), r(2, 570, true)], 562), null);
  assert.equal(pickSynced([r(2, 300, true)], undefined).id, 2);
  assert.equal(pickSynced(null, 562), null);
  assert.equal(pickSynced([], 562), null);
});
