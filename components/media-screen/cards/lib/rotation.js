// Which view shows (SPEC-067): the views in their fixed order, which are available now, and the
// choice with or without rotation.

export const VIEWS = ['now_playing', 'lyrics', 'room', 'sound', 'rhythm', 'spectrum', 'track_landscape', 'key_spectrum', 'boomy', 'room_curve', 'mood', 'listening', 'evening', 'genres', 'sound_map', 'vinyl'];

/** The views that are on and have something to show. ctx: {playing, vinyl, soundMap, genres, rhythm, mood, evening}. Lyrics show while
 * music plays, also to say that none were found; the Sound map always, when the screen can draw it
 * (SPEC-067 Amendment 2: the floor plan card with its host keys); Genres with genre hours to show;
 * Rhythm (SPEC-085) while music plays and the live feed's tracker was locked or held in the last 10 s;
 * Spectrum (SPEC-089) while music plays, the feed is live and the board is not too quiet (no lock needed);
 * Mood (SPEC-086) while music plays and the album's genre or the room's energy is known; Evening
 * (SPEC-086) with at least one track this evening, the playing one included; Boomy notes (SPEC-088) once
 * live-sound has heard enough music for a ranking, music or not (a statistic, like Listening); Room curve
 * (SPEC-090) once a board's curve is ready, music or not (the room's, not the track's); Track landscape
 * (SPEC-092) while music plays and the track has 30 s of the analysis' columns; Key spectrum (SPEC-089
 * Amendment 14) as Track landscape, and the feed live. */
export function availableViews(ctx, enabled) {
  const has = {
    now_playing: true, lyrics: ctx.playing, room: true,
    sound: ctx.playing, rhythm: ctx.playing === true && ctx.rhythm === true,
    spectrum: ctx.playing === true && ctx.feedLive === true && ctx.spectrumQuiet !== true, track_landscape: ctx.playing === true && ctx.landscape === true,
    key_spectrum: ctx.playing === true && ctx.feedLive === true && ctx.landscape === true, boomy: ctx.boomy === true, room_curve: ctx.roomCurve === true, mood: ctx.playing === true && ctx.mood === true, listening: true, evening: ctx.evening === true, genres: ctx.genres === true, sound_map: ctx.soundMap === true, vinyl: ctx.vinyl,
  };
  return VIEWS.filter((v) => enabled[v] !== false && has[v]);
}

/** The views the owner can be shown (SPEC-085 Amendment 1): on, and what the screen is built with
 * (Rhythm needs the live feed, Mood the genre sensor or an energy sensor, Evening the evening sensor,
 * the Sound map the floor plan card, Vinyl a turntable source). Filled or not: an offered view without
 * data shows its empty state. ctx adds {liveFeed, moodSources, eveningSource, vinylSources}. */
export function offeredViews(ctx, enabled) {
  const has = { rhythm: ctx.liveFeed === true, spectrum: ctx.liveFeed === true, track_landscape: ctx.landscapeSource === true, key_spectrum: ctx.keySpectrumSource === true, boomy: ctx.boomySource === true, room_curve: ctx.roomCurveSource === true, mood: ctx.moodSources === true, evening: ctx.eveningSource === true, sound_map: ctx.soundMap === true, vinyl: ctx.vinylSources === true };
  return VIEWS.filter((v) => enabled[v] !== false && has[v] !== false);
}

/** Why an offered view has nothing to show (its empty state's line), or null when it is filled.
 * ctx adds {feedLive, rhythmState: "none" | "searching" | "locked" | "held" | null, spectrumQuiet}. */
export function emptyReason(view, ctx) {
  switch (view) {
    case 'lyrics': case 'sound': return ctx.playing ? null : 'nothing_playing';
    case 'genres': return ctx.genres ? null : 'no_genres';
    case 'vinyl': return ctx.vinyl ? null : 'no_record';
    case 'evening': return ctx.evening ? null : 'no_evening';
    case 'mood':
      if (!ctx.playing) return 'nothing_playing';
      return ctx.mood ? null : 'no_mood_data';
    case 'boomy':
      // live first (the owner: the boomy note live); without live bass, why
      if (ctx.boomyLive) return null;
      if (!ctx.playing) return 'nothing_playing';
      if (!ctx.feedLive) return 'no_feed';
      return ctx.boomyState === 'no_bass' ? 'no_bass' : 'boomy_listening';
    case 'room_curve':
      // SPEC-090: the room's curve over many minutes of music, not the track's: it stays with nothing
      // playing and does not need the live feed (it reads the sensor); only the analysis' state empties it
      // SPEC-091: while comparing, after's state rules: ready fills it, listening says how far it is
      if (ctx.roomCurveCompare === 'ready') return null;
      if (ctx.roomCurveCompare === 'listening') {
        return ctx.roomCurveMinutes >= ctx.roomCurveNeeded ? 'room_curve_compare_unclear' : 'room_curve_compare_listening';
      }
      if (ctx.roomCurveState === 'ready') return null;
      // past the minutes needed and still listening: the music has not yet made the bass clear enough
      if (ctx.roomCurveState === 'listening' && ctx.roomCurveMinutes >= ctx.roomCurveNeeded) return 'room_curve_unclear';
      return { one_board: 'one_board', listening: 'room_curve_listening' }[ctx.roomCurveState] ?? 'no_analysis';
    case 'rhythm':
      if (!ctx.feedLive) return 'no_feed';
      if (!ctx.playing) return 'nothing_playing';
      if (ctx.rhythm) return null;
      return ctx.rhythmState === 'searching' ? 'searching' : 'too_quiet';
    case 'track_landscape':
      // SPEC-092 §5: lib/landscape.js landscapeState's reason, worked out by the deck each second
      return ctx.landscapeReason ?? null;
    case 'key_spectrum':
      // SPEC-089 Amendment 14: the feed (the wheel and the live edge), then the landscape's reason
      if (!ctx.feedLive) return 'no_feed';
      if (!ctx.playing) return 'nothing_playing';
      return ctx.landscapeReason ?? null;
    case 'spectrum':
      if (!ctx.feedLive) return 'no_feed';
      if (!ctx.playing) return 'nothing_playing';
      return ctx.spectrumQuiet ? 'spectrum_quiet' : null;
    default: return null;
  }
}

/** The view to show now. Without rotation the chosen view stays while it is offered, filled or not (the
 * owner, 2026-12-14: a view never switches itself to Now playing); rotation walks the filled views. */
export function chooseView({ rotation, chosen, current, available, offered = available, elapsedMs = 0, periodMs = 45000 }) {
  if (!rotation) return offered.includes(chosen) ? chosen : 'now_playing';
  if (!available.length) return 'now_playing';
  if (!available.includes(current)) {
    const after = VIEWS.slice(VIEWS.indexOf(current) + 1).find((v) => available.includes(v));
    return after ?? available[0];
  }
  if (elapsedMs < periodMs) return current;
  return available[(available.indexOf(current) + 1) % available.length];
}

/** The view a swipe goes to: dir 1 the next available, -1 the previous, round. */
export function stepView(available, current, dir) {
  if (!available.length) return 'now_playing';
  const at = available.indexOf(current);
  if (at < 0) {
    const order = dir > 0 ? VIEWS.slice(VIEWS.indexOf(current) + 1) : VIEWS.slice(0, VIEWS.indexOf(current)).reverse();
    return order.find((v) => available.includes(v)) ?? available[dir > 0 ? 0 : available.length - 1];
  }
  return available[(at + (dir > 0 ? 1 : -1) + available.length) % available.length];
}

/** What rotates (the owner, 2026-12-13): with nothing playing, the clock and the statistics take turns
 * even with the rotation helper off. The Sound map stays out of that idle round (live sound, and it
 * keeps every board at the fast rate), unless rotation is on or it was chosen by hand. Rhythm, Spectrum,
 * Mood and Track landscape are never in it (SPEC-085, SPEC-086, SPEC-092: they need music; availability already says so); Evening is, while
 * filled (a statistic, like Listening). */
export function idleRotation({ rotation, chosen, playing, available }) {
  if (playing || rotation || chosen === 'sound_map') return { rotation, available };
  return { rotation: true, available: available.filter((v) => v !== 'sound_map' && v !== 'rhythm' && v !== 'spectrum' && v !== 'mood' && v !== 'track_landscape' && v !== 'key_spectrum') };
}
