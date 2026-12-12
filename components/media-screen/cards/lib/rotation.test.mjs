import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VIEWS, availableViews, chooseView, stepView } from './rotation.js';

const all = Object.fromEntries(VIEWS.map((v) => [v, true]));

test('what each view needs to be available', () => {
  assert.deepEqual(availableViews({ playing: false, lyrics: false, vinyl: false }, all), ['now_playing', 'room', 'listening']);
  assert.deepEqual(availableViews({ playing: true, lyrics: true, vinyl: false }, all), ['now_playing', 'lyrics', 'room', 'sound', 'listening']);
  assert.deepEqual(availableViews({ playing: true, lyrics: false, vinyl: true }, { ...all, sound: false }), ['now_playing', 'lyrics', 'room', 'listening', 'vinyl']);   // lyrics while playing, found or not (it says so)
});

test('without rotation the chosen view if available, else now playing', () => {
  assert.equal(chooseView({ rotation: false, chosen: 'room', available: ['now_playing', 'room'] }), 'room');
  assert.equal(chooseView({ rotation: false, chosen: 'lyrics', available: ['now_playing', 'room'] }), 'now_playing');
  assert.equal(chooseView({ rotation: false, chosen: 'lyrics', available: ['room'] }), 'room');
});

test('rotation steps to the next available view when the period is over', () => {
  const avail = ['now_playing', 'room', 'listening'];
  assert.equal(chooseView({ rotation: true, current: 'now_playing', available: avail, elapsedMs: 10000, periodMs: 45000 }), 'now_playing');
  assert.equal(chooseView({ rotation: true, current: 'now_playing', available: avail, elapsedMs: 45000, periodMs: 45000 }), 'room');
  assert.equal(chooseView({ rotation: true, current: 'listening', available: avail, elapsedMs: 45000, periodMs: 45000 }), 'now_playing');
  assert.equal(chooseView({ rotation: true, current: 'lyrics', available: avail, elapsedMs: 1000, periodMs: 45000 }), 'room');   // the current one went away: the next in order
  assert.equal(chooseView({ rotation: true, current: 'room', available: [], elapsedMs: 0, periodMs: 45000 }), 'now_playing');
});

test('a swipe steps to the next or previous available view, round', () => {
  const avail = ['now_playing', 'room', 'listening'];
  assert.equal(stepView(avail, 'now_playing', 1), 'room');
  assert.equal(stepView(avail, 'now_playing', -1), 'listening');
  assert.equal(stepView(avail, 'listening', 1), 'now_playing');
  assert.equal(stepView(avail, 'lyrics', 1), 'room');   // the current one is not available: the next after it in order
  assert.equal(stepView([], 'room', 1), 'now_playing');
});

test('the Sound map shows always when the screen can draw it, music or not; after Listening', () => {
  assert.deepEqual(availableViews({ playing: false, vinyl: false, soundMap: true }, all), ['now_playing', 'room', 'listening', 'sound_map']);
  assert.deepEqual(availableViews({ playing: true, vinyl: true, soundMap: true }, all), ['now_playing', 'lyrics', 'room', 'sound', 'listening', 'sound_map', 'vinyl']);
});

test('no Sound map without the floor plan card', () => {
  assert.ok(!availableViews({ playing: true, soundMap: false }, all).includes('sound_map'));
  assert.ok(!availableViews({ playing: true }, all).includes('sound_map'));
});
