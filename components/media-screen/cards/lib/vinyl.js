// The vinyl side timer (SPEC-066): with a turntable input selected, the room microphone tells music
// from silence. The noise floor follows the quietest recent level; a side starts when the level
// stays 8 dB above it for 3 s and ends when it stays within 4 dB for 15 s, after at least 3 minutes.

const RISE_DB = 8, FALL_DB = 4, RISE_S = 3, FALL_S = 15, MIN_SIDE_S = 180;

export class SideTimer {
  constructor() { this.reset(); }
  reset() { this.state = 'waiting'; this.floor = null; this.since = null; this.start = null; this.length = null; }

  feed(now, db, turntable) {
    if (!turntable) { this.reset(); return { state: 'off' }; }
    if (!Number.isFinite(db)) return this._out(now);
    // the floor: the quietest level, slowly forgotten (rises 1 dB a minute) so a noisier evening counts
    if (this.floor === null || db < this.floor) this.floor = db;
    else if (this._lastAt !== undefined) this.floor += Math.min(db - this.floor, (now - this._lastAt) / 60000);
    this._lastAt = now;
    const loud = db >= this.floor + RISE_DB, quiet = db <= this.floor + FALL_DB;
    if (this.state !== 'playing') {
      if (loud) { this.since ??= now; if ((now - this.since) / 1000 >= RISE_S) { this.state = 'playing'; this.start = this.since; this.since = null; } }
      else this.since = null;
    } else if (quiet) {
      this.since ??= now;
      if ((now - this.since) / 1000 >= FALL_S && (this.since - this.start) / 1000 >= MIN_SIDE_S) {
        this.state = 'ended'; this.length = (this.since - this.start) / 1000; this.since = null;
      }
    } else this.since = null;
    return this._out(now);
  }

  _out(now) {
    return { state: this.state, elapsedS: this.start !== null && this.state === 'playing' ? (now - this.start) / 1000 : 0, lengthS: this.length };
  }
}
