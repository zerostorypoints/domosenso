import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VIEWS, availableViews, offeredViews, emptyReason, chooseView, stepView, idleRotation } from './rotation.js';

const all = Object.fromEntries(VIEWS.map((v) => [v, true]));

test('what each view needs to be available', () => {
  assert.deepEqual(availableViews({ playing: false, lyrics: false, vinyl: false }, all), ['now_playing', 'room', 'listening']);
  assert.deepEqual(availableViews({ playing: true, lyrics: true, vinyl: false }, all), ['now_playing', 'lyrics', 'room', 'sound', 'listening']);
  assert.deepEqual(availableViews({ playing: true, lyrics: false, vinyl: true }, { ...all, sound: false }), ['now_playing', 'lyrics', 'room', 'listening', 'vinyl']);   // lyrics while playing, found or not (it says so)
});

test('without rotation the chosen view stays while offered, filled or not; else now playing', () => {
  assert.equal(chooseView({ rotation: false, chosen: 'room', available: ['now_playing', 'room'] }), 'room');
  assert.equal(chooseView({ rotation: false, chosen: 'rhythm', available: ['now_playing', 'room'], offered: ['now_playing', 'room', 'rhythm'] }), 'rhythm');
  assert.equal(chooseView({ rotation: false, chosen: 'rhythm', available: ['now_playing'], offered: ['now_playing', 'room'] }), 'now_playing', 'not offered: its switch is off');
  assert.equal(chooseView({ rotation: false, chosen: 'lyrics', available: [], offered: ['lyrics'] }), 'lyrics');
});

test('rotation skips an empty view', () => {
  assert.equal(chooseView({ rotation: true, current: 'room', available: ['now_playing', 'room', 'listening'], offered: VIEWS, elapsedMs: 45000, periodMs: 45000 }), 'listening');
});

test('offered: switched on and built in; Rhythm needs the live feed, Vinyl a turntable', () => {
  assert.deepEqual(offeredViews({}, all), ['now_playing', 'lyrics', 'room', 'sound', 'listening', 'genres']);
  assert.deepEqual(offeredViews({ liveFeed: true, soundMap: true, vinylSources: true }, { ...all, genres: false }),
    ['now_playing', 'lyrics', 'room', 'sound', 'rhythm', 'spectrum', 'listening', 'sound_map', 'vinyl']);
});

test('each empty view says why', () => {
  assert.equal(emptyReason('lyrics', { playing: false }), 'nothing_playing');
  assert.equal(emptyReason('lyrics', { playing: true }), null);
  assert.equal(emptyReason('genres', {}), 'no_genres');
  assert.equal(emptyReason('vinyl', { vinyl: false }), 'no_record');
  assert.equal(emptyReason('room', {}), null);
  assert.equal(emptyReason('rhythm', { feedLive: false, playing: true }), 'no_feed');
  assert.equal(emptyReason('rhythm', { feedLive: true, playing: false }), 'nothing_playing');
  assert.equal(emptyReason('rhythm', { feedLive: true, playing: true, rhythmState: 'none' }), 'too_quiet');
  assert.equal(emptyReason('rhythm', { feedLive: true, playing: true, rhythmState: null }), 'too_quiet');
  assert.equal(emptyReason('rhythm', { feedLive: true, playing: true, rhythmState: 'searching' }), 'searching');
  assert.equal(emptyReason('rhythm', { feedLive: true, playing: true, rhythm: true, rhythmState: 'searching' }), null);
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

test('nothing playing: the clock and the statistics take turns, whatever the rotation helper says', () => {
  const avail = ['now_playing', 'room', 'listening', 'sound_map'];
  assert.deepEqual(idleRotation({ rotation: false, chosen: 'now_playing', playing: false, available: avail }),
    { rotation: true, available: ['now_playing', 'room', 'listening'] });   // the Sound map is live sound, not a statistic: it would keep every board fast in silence
  assert.deepEqual(idleRotation({ rotation: true, chosen: 'now_playing', playing: false, available: avail }),
    { rotation: true, available: avail });   // rotation on: the owner's set, the Sound map included
});

test('nothing playing, the Sound map chosen by hand: it stays', () => {
  const avail = ['now_playing', 'room', 'listening', 'sound_map'];
  assert.deepEqual(idleRotation({ rotation: false, chosen: 'sound_map', playing: false, available: avail }), { rotation: false, available: avail });
});

test('music plays: the helpers decide, as before', () => {
  const avail = ['now_playing', 'lyrics', 'room'];
  assert.deepEqual(idleRotation({ rotation: false, chosen: 'room', playing: true, available: avail }), { rotation: false, available: avail });
});

test('Genres comes after Listening, and only with genre hours to show', () => {
  assert.ok(VIEWS.indexOf('genres') > VIEWS.indexOf('listening'));   // SPEC-086: Evening between them
  assert.deepEqual(availableViews({ playing: false, genres: true }, all), ['now_playing', 'room', 'listening', 'genres']);
  assert.ok(!availableViews({ playing: false, genres: false }, all).includes('genres'));
  assert.ok(!availableViews({ playing: false, genres: true }, { ...all, genres: false }).includes('genres'));
});

test('Rhythm comes after Sound and before Listening, only while music plays and the tracker was locked lately', () => {
  assert.equal(VIEWS.indexOf('rhythm'), VIEWS.indexOf('sound') + 1);
  assert.ok(VIEWS.indexOf('listening') > VIEWS.indexOf('rhythm'));   // SPEC-086: Mood between them
  assert.deepEqual(availableViews({ playing: true, rhythm: true }, all), ['now_playing', 'lyrics', 'room', 'sound', 'rhythm', 'listening']);
  assert.ok(!availableViews({ playing: false, rhythm: true }, all).includes('rhythm'), 'nothing plays');
  assert.ok(!availableViews({ playing: true, rhythm: false }, all).includes('rhythm'), 'no lock in the last 10 s');
  assert.ok(!availableViews({ playing: true }, all).includes('rhythm'), 'no live feed');
  assert.ok(!availableViews({ playing: true, rhythm: true }, { ...all, rhythm: false }).includes('rhythm'), 'its switch off');
});

test('Rhythm is never in the idle round', () => {
  const avail = ['now_playing', 'room', 'rhythm', 'listening'];
  assert.deepEqual(idleRotation({ rotation: false, chosen: 'rhythm', playing: false, available: avail }),
    { rotation: true, available: ['now_playing', 'room', 'listening'] });
});

// ---- SPEC-086 §4: the Mood view ---------------------------------------------------------------------

test('Mood comes after Rhythm, Spectrum and Boomy notes and before Listening, filled only while music plays with a genre or an energy', () => {
  assert.equal(VIEWS.indexOf('mood'), VIEWS.indexOf('room_curve') + 1, 'after Rhythm, Spectrum, Boomy notes and Room curve');
  assert.equal(VIEWS.indexOf('boomy'), VIEWS.indexOf('spectrum') + 3, 'SPEC-092: Track landscape between them, and Key spectrum (SPEC-089 A14)');
  assert.equal(VIEWS.indexOf('track_landscape'), VIEWS.indexOf('spectrum') + 1);
  assert.equal(VIEWS.indexOf('listening'), VIEWS.indexOf('mood') + 1);
  assert.deepEqual(availableViews({ playing: true, mood: true }, all), ['now_playing', 'lyrics', 'room', 'sound', 'mood', 'listening']);
  assert.ok(!availableViews({ playing: false, mood: true }, all).includes('mood'), 'nothing plays');
  assert.ok(!availableViews({ playing: true, mood: false }, all).includes('mood'), 'no genre, no energy');
  assert.ok(!availableViews({ playing: true }, all).includes('mood'));
  assert.ok(!availableViews({ playing: true, mood: true }, { ...all, mood: false }).includes('mood'), 'its switch off');
});

test('Boomy notes (SPEC-088): offered with its sensor, filled with live bass, available once ready too; each empty state says why', () => {
  assert.ok(offeredViews({ boomySource: true }, all).includes('boomy'));
  assert.ok(!offeredViews({}, all).includes('boomy'), 'no sensor: no view');
  assert.ok(!availableViews({ playing: true, boomy: false }, all).includes('boomy'));
  assert.ok(!availableViews({ boomy: true }, { ...all, boomy: false }).includes('boomy'), 'its switch off');
  assert.equal(emptyReason('boomy', { boomyLive: true }), null, 'live bass: filled');
  assert.equal(emptyReason('boomy', { boomyState: 'ready' }), 'nothing_playing', 'nothing plays: nothing live');
  assert.equal(emptyReason('boomy', { playing: true, feedLive: false }), 'no_feed');
  assert.equal(emptyReason('boomy', { playing: true, feedLive: true, boomyState: 'no_bass' }), 'no_bass');
  assert.equal(emptyReason('boomy', { playing: true, feedLive: true, boomyState: 'listening' }), 'boomy_listening');
  assert.ok(idleRotation({ rotation: false, chosen: 'now_playing', playing: false, available: ['now_playing', 'boomy', 'listening'] }).available.includes('boomy'), 'in the idle round');
});

test('Room curve (SPEC-090): right after Boomy notes; offered with its sensor; a statistic: filled once ready, music or not, live feed or not', () => {
  assert.equal(VIEWS.indexOf('room_curve'), VIEWS.indexOf('boomy') + 1);
  assert.ok(offeredViews({ roomCurveSource: true }, all).includes('room_curve'));
  assert.ok(!offeredViews({}, all).includes('room_curve'), 'no sensor: no view');
  assert.ok(availableViews({ playing: false, roomCurve: true }, all).includes('room_curve'), 'nothing plays: still the room');
  assert.ok(!availableViews({ playing: true, roomCurve: false }, all).includes('room_curve'), 'not ready: not in the rotation');
  assert.ok(!availableViews({ roomCurve: true }, { ...all, room_curve: false }).includes('room_curve'), 'its switch off');
  assert.equal(emptyReason('room_curve', { roomCurveState: 'ready' }), null, 'nothing playing does not blank it');
  assert.equal(emptyReason('room_curve', { roomCurveState: 'ready', playing: true, feedLive: false }), null, 'no feed: the sensor is enough');
  assert.equal(emptyReason('room_curve', { roomCurveState: 'one_board' }), 'one_board');
  assert.equal(emptyReason('room_curve', { roomCurveState: 'listening', playing: true }), 'room_curve_listening');
  assert.equal(emptyReason('room_curve', { roomCurveState: 'listening', roomCurveMinutes: 4, roomCurveNeeded: 10 }), 'room_curve_listening');
  assert.equal(emptyReason('room_curve', { roomCurveState: 'listening', roomCurveMinutes: 11, roomCurveNeeded: 10 }), 'room_curve_unclear',
    'past the minutes: not "11 of 10 minutes" (SPEC-090 Amendment 1)');
  assert.equal(emptyReason('room_curve', { roomCurveState: 'none' }), 'no_analysis');
  assert.equal(emptyReason('room_curve', {}), 'no_analysis', 'no sensor reading');
  assert.ok(idleRotation({ rotation: false, chosen: 'now_playing', playing: false, available: ['now_playing', 'room_curve', 'listening'] }).available.includes('room_curve'), 'in the idle round');
  // without rotation a chosen Room curve stays, filled or not: never back to Now playing by itself
  assert.equal(chooseView({ rotation: false, chosen: 'room_curve', current: 'room_curve', available: ['now_playing'], offered: ['now_playing', 'room_curve'] }), 'room_curve');
});

test('Mood is offered with its switch on when the screen has a genre or an energy source', () => {
  assert.ok(offeredViews({ moodSources: true }, all).includes('mood'));
  assert.ok(!offeredViews({}, all).includes('mood'), 'no source: no view to show');
  assert.ok(!offeredViews({ moodSources: true }, { ...all, mood: false }).includes('mood'));
});

test('Mood is never in the idle round', () => {
  const avail = ['now_playing', 'room', 'mood', 'listening'];
  assert.deepEqual(idleRotation({ rotation: false, chosen: 'mood', playing: false, available: avail }),
    { rotation: true, available: ['now_playing', 'room', 'listening'] });
});

test('an empty Mood view says why', () => {
  assert.equal(emptyReason('mood', { playing: false, mood: true }), 'nothing_playing');
  assert.equal(emptyReason('mood', { playing: true, mood: false }), 'no_mood_data');
  assert.equal(emptyReason('mood', { playing: true, mood: true }), null);
});

// ---- SPEC-086 §5: the Evening view ------------------------------------------------------------------

test('Evening comes right after Listening, filled with at least one track this evening', () => {
  assert.equal(VIEWS.indexOf('evening'), VIEWS.indexOf('listening') + 1);
  assert.equal(VIEWS.indexOf('genres'), VIEWS.indexOf('evening') + 1);
  assert.deepEqual(availableViews({ playing: false, evening: true }, all), ['now_playing', 'room', 'listening', 'evening']);
  assert.ok(!availableViews({ playing: true, evening: false }, all).includes('evening'), 'nothing this evening');
  assert.ok(!availableViews({ playing: true }, all).includes('evening'));
  assert.ok(!availableViews({ evening: true }, { ...all, evening: false }).includes('evening'), 'its switch off');
});

test('Evening is offered with its switch on when the screen has the evening sensor', () => {
  assert.ok(offeredViews({ eveningSource: true }, all).includes('evening'));
  assert.ok(!offeredViews({}, all).includes('evening'), 'no sensor: no view to show');
  assert.ok(!offeredViews({ eveningSource: true }, { ...all, evening: false }).includes('evening'));
});

test('Evening is in the idle round while filled (a statistic, like Listening)', () => {
  const avail = ['now_playing', 'room', 'listening', 'evening'];
  assert.deepEqual(idleRotation({ rotation: false, chosen: 'now_playing', playing: false, available: avail }),
    { rotation: true, available: avail });
});

test('an empty Evening view says why', () => {
  assert.equal(emptyReason('evening', { evening: false }), 'no_evening');
  assert.equal(emptyReason('evening', { playing: false, evening: true }), null);
});

test('Spectrum (SPEC-089): right after Rhythm, offered with the feed, filled without a lock', () => {
  assert.equal(VIEWS.indexOf('spectrum'), VIEWS.indexOf('rhythm') + 1);
  assert.ok(offeredViews({ liveFeed: true }, all).includes('spectrum'));
  assert.ok(!offeredViews({}, all).includes('spectrum'), 'no feed: no view');
  assert.ok(availableViews({ playing: true, feedLive: true, rhythm: false }, all).includes('spectrum'), 'no lock needed');
  assert.ok(!availableViews({ playing: true, feedLive: true, spectrumQuiet: true }, all).includes('spectrum'));
  assert.ok(!availableViews({ playing: false, feedLive: true }, all).includes('spectrum'));
  assert.ok(!availableViews({ playing: true, feedLive: false }, all).includes('spectrum'));
  assert.equal(emptyReason('spectrum', { feedLive: false, playing: true }), 'no_feed');
  assert.equal(emptyReason('spectrum', { feedLive: true, playing: false }), 'nothing_playing');
  assert.equal(emptyReason('spectrum', { feedLive: true, playing: true, spectrumQuiet: true }), 'spectrum_quiet');
  assert.equal(emptyReason('spectrum', { feedLive: true, playing: true, rhythmState: 'searching' }), null, 'searching: still filled');
  assert.ok(!idleRotation({ rotation: false, chosen: 'now_playing', playing: false, available: ['now_playing', 'spectrum'] }).available.includes('spectrum'));
});

test("SPEC-091: while comparing, after's state rules the Room curve's empty state", () => {
  const ctx = { roomCurveState: 'ready', roomCurveNeeded: 10 };
  assert.equal(emptyReason('room_curve', { ...ctx, roomCurveCompare: 'ready' }), null);
  assert.equal(emptyReason('room_curve', { ...ctx, roomCurveCompare: 'listening', roomCurveMinutes: 3 }), 'room_curve_compare_listening');
  assert.equal(emptyReason('room_curve', { ...ctx, roomCurveCompare: 'listening', roomCurveMinutes: 10 }), 'room_curve_compare_unclear',
    'past the minutes, still not ready');
  assert.equal(emptyReason('room_curve', { ...ctx, roomCurveCompare: null }), null, 'no comparison: plain Room curve');
});


// ---- SPEC-089 Amendment 14: Key spectrum ----------------------------------------------------------------

test('Key spectrum: right after Track landscape; offered with the feed and the landscape, filled while the feed is live and the track has its columns', () => {
  assert.equal(VIEWS.indexOf('key_spectrum'), VIEWS.indexOf('track_landscape') + 1);
  assert.ok(!offeredViews({}, all).includes('key_spectrum'), 'not built: not offered');
  assert.ok(offeredViews({ keySpectrumSource: true }, all).includes('key_spectrum'));
  assert.ok(!offeredViews({ keySpectrumSource: true }, { ...all, key_spectrum: false }).includes('key_spectrum'), 'its switch');
  assert.ok(availableViews({ playing: true, feedLive: true, landscape: true }, all).includes('key_spectrum'));
  for (const ctx of [{ playing: false, feedLive: true, landscape: true }, { playing: true, feedLive: false, landscape: true }, { playing: true, feedLive: true, landscape: false }]) {
    assert.ok(!availableViews(ctx, all).includes('key_spectrum'), JSON.stringify(ctx));
  }
  assert.equal(emptyReason('key_spectrum', { feedLive: false, playing: true }), 'no_feed');
  assert.equal(emptyReason('key_spectrum', { feedLive: true, playing: false }), 'nothing_playing');
  assert.equal(emptyReason('key_spectrum', { feedLive: true, playing: true, landscapeReason: 'late' }), 'late');
  assert.equal(emptyReason('key_spectrum', { feedLive: true, playing: true, landscapeReason: null }), null);
  const idle = idleRotation({ rotation: false, chosen: 'now_playing', playing: false, available: ['now_playing', 'key_spectrum', 'listening'] });
  assert.deepEqual(idle.available, ['now_playing', 'listening'], 'not in the idle round');
});
