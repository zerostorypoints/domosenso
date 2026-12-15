// The live bars' source (SPEC-093 Part A): the room (live-sound's type 17, every board averaged and
// calibrated) while it is fresh, else one board's type 1 as before. No DOM: the deck asks it once per
// paint (media-screen-deck.js _liveChoice).

export const ROOM_FRESH_MS = 500;       // a room frame older than this is gone
export const SOURCE_HOLD_MS = 3000;     // a switch holds this long, unless the chosen source is gone

/** Room or board, held: once switched, it stays at least SOURCE_HOLD_MS, unless the source it stays on
 * is gone (the room's frame stale, or no board live). With neither, it keeps what it had. */
export class SourceChoice {
  constructor() { this.current = null; this.since = -Infinity; }
  /** "room" | "board" at `now` (ms), from whether each source can draw. */
  pick(roomOk, boardOk, now) {
    const want = roomOk ? "room" : "board";
    if (this.current === null) { this.current = want; this.since = now; return want; }
    if (want === this.current || (!roomOk && !boardOk)) return this.current;
    const gone = this.current === "room" ? !roomOk : !boardOk;
    if (gone || now - this.since >= SOURCE_HOLD_MS) { this.current = want; this.since = now; }
    return this.current;
  }
}

/** The room frame when it is fresh (age under ROOM_FRESH_MS) and holds 31 bands; else null. */
export function freshRoom(room) {
  return room && room.bands?.length >= 31 && Number.isFinite(room.ageMs) && room.ageMs < ROOM_FRESH_MS ? room : null;
}
