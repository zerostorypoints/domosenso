// The beat pulse on relief (SPEC-085 §8): the lead's level map brightens on each predicted beat of the
// live-sound analysis, at most 8 % of its range while locked (4 % held), back to nothing in 150 ms.
// No more than 3 flashes a second: above 180 BPM only every second beat. Pure; the card supplies the
// feed's rhythm() and the page's time.

export const BEAT_PULSE = { locked: 0.08, held: 0.04 };
export const BEAT_DECAY_MS = 150;
export const MAX_FLASH_BPM = 180;

/**
 * @param {null|{state: string, bpm: number, periodMs: number, nextBeatAt: number|null, beatIndex: number}} r
 * @param {number} now performance.now()
 * @param {{lagMs?: number, reduce?: boolean}} [o] lagMs: the screen's own delay; the pulse is drawn
 *   that much early so it lights when the beat is heard
 * @returns {number} what to add to the lead's level alpha, 0 … 0.08
 */
export function beatPulse(r, now, { lagMs = 0, reduce = false } = {}) {
  if (reduce || !r || r.nextBeatAt == null || !(r.periodMs > 0)) return 0;
  const amp = BEAT_PULSE[r.state] ?? 0;
  if (!amp) return 0;
  // the last beat drawn: the next one, shown lagMs early, less whole periods until it is not ahead
  let at = r.nextBeatAt - lagMs;
  let index = r.beatIndex;
  while (at > now) { at -= r.periodMs; index -= 1; }
  const since = now - at;
  if (since >= BEAT_DECAY_MS) return 0;
  if (r.bpm > MAX_FLASH_BPM && index % 2 !== 0) return 0;
  return amp * (1 - since / BEAT_DECAY_MS);
}
