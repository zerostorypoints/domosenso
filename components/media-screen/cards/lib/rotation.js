// Which view shows (SPEC-066): the views in their fixed order, which are available now, and the
// choice with or without rotation.

export const VIEWS = ['now_playing', 'lyrics', 'room', 'sound', 'listening', 'vinyl'];

/** The views that are on and have something to show. ctx: {playing, lyrics, vinyl}. */
export function availableViews(ctx, enabled) {
  const has = {
    now_playing: true, lyrics: ctx.playing && ctx.lyrics, room: true,
    sound: ctx.playing, listening: true, vinyl: ctx.vinyl,
  };
  return VIEWS.filter((v) => enabled[v] !== false && has[v]);
}

/** The view to show now. */
export function chooseView({ rotation, chosen, current, available, elapsedMs = 0, periodMs = 45000 }) {
  if (!available.length) return 'now_playing';
  if (!rotation) return available.includes(chosen) ? chosen : (available.includes('now_playing') ? 'now_playing' : available[0]);
  if (!available.includes(current)) {
    const after = VIEWS.slice(VIEWS.indexOf(current) + 1).find((v) => available.includes(v));
    return after ?? available[0];
  }
  if (elapsedMs < periodMs) return current;
  return available[(available.indexOf(current) + 1) % available.length];
}
