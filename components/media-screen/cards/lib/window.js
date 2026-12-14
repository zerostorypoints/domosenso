// The Sound map view's left strip (SPEC-067 Amendment 2): the room level's last 15 minutes and the
// spectrum over the map's window. Pure: no DOM.

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const energy = (db) => 10 ** (db / 10);

/** min, avg (by energy) and max of the level over the window: 5-minute statistics rows
 * ({start, min, mean, max}, start in ms) and live samples ({t, db}); null when nothing is known. */
export function levelFigures(rows, samples, now, windowMs = 900000) {
  const from = now - windowMs;
  const mins = [], maxs = [], means = [];
  for (const r of rows ?? []) {
    if (!(r?.start >= from)) continue;
    if (finite(r.min)) mins.push(r.min);
    if (finite(r.max)) maxs.push(r.max);
    if (finite(r.mean)) means.push(r.mean);
  }
  for (const s of samples ?? []) {
    if (!(s?.t >= from) || !finite(s.db)) continue;
    mins.push(s.db); maxs.push(s.db); means.push(s.db);
  }
  if (!means.length && !mins.length && !maxs.length) return null;
  const avg = means.length ? 10 * Math.log10(means.reduce((a, db) => a + energy(db), 0) / means.length) : null;
  return { min: mins.length ? Math.min(...mins) : null, avg, max: maxs.length ? Math.max(...maxs) : null };
}

/** The 31 third-octave bands averaged by energy, each spectrum weighted by how long it stood (until
 * the next, the newest until now), over the last windowMs; null when the newest is older than that. */
export class SpectrumWindow {
  constructor(windowMs = 10000) { this.windowMs = windowMs; this.items = []; }

  setWindow(ms) { this.windowMs = ms; }

  feed(t, bands) {
    if (!Array.isArray(bands) || bands.length !== 31 || !bands.every(finite)) return;
    this.items.push({ t, bands });
    // Keep at most the longest window's worth (10 s) and one before it.
    const from = t - 10000;
    while (this.items.length > 1 && this.items[1].t <= from) this.items.shift();
  }

  bands(now) {
    const from = now - this.windowMs, items = this.items;
    if (!items.length || items[items.length - 1].t < from) return null;
    const sum = new Array(31).fill(0);
    let total = 0;
    for (let i = 0; i < items.length; i++) {
      const start = Math.max(items[i].t, from), end = i + 1 < items.length ? items[i + 1].t : now;
      const w = end - start;
      if (w <= 0) continue;
      total += w;
      for (let k = 0; k < 31; k++) sum[k] += w * energy(items[i].bands[k]);
    }
    return total > 0 ? sum.map((e) => 10 * Math.log10(e / total)) : null;
  }
}

// Live bars: the newest frame, with a peak's fall — a louder band shows at once, a quieter one comes
// down at `fallDbS` dB a second, never under the newest frame. 30 dB/s (the owner, 2026-12-12, the
// bars "lag"): at 12 a kick's bar trailed the music by most of a second. No frame for `staleMs`: null.
export class LiveBands {
  constructor(fallDbS = 30, staleMs = 5000) { this.fall = fallDbS; this.staleMs = staleMs; this.held = null; this.last = null; this.at = 0; }

  feed(t, bands) {
    if (!Array.isArray(bands) || bands.length !== 31 || !bands.every(finite)) return;
    const now = this.bands(t);
    this.held = now ? bands.map((b, k) => Math.max(b, now[k])) : bands.slice();
    this.last = bands.slice();
    this.at = t;
  }

  bands(now) {
    if (!this.held || now - this.at > this.staleMs) return null;
    const drop = this.fall * Math.max(0, now - this.at) / 1000;
    return this.held.map((v, k) => Math.max(this.last[k], v - drop));
  }
}

/** What the bars show, eased towards each new spectrum frame by frame: a rise in about 60 ms (0: at once, as on the live feed; still
 *  quick enough to follow a beat), a fall in 150 ms (short: the owner found slow-falling bars lagging),
 *  and the scale's top (the loudest band) in seconds, so one band jumping does not rescale every other bar at once. dt in ms. */
export class SmoothBands {
  constructor(riseMs = 60, fallMs = 150, topUpMs = 400, topDownMs = 2000) {
    Object.assign(this, { riseMs, fallMs, topUpMs, topDownMs });
    this.shown = null; this.top = null; this.settled = true;
  }

  step(target, dt) {
    if (!Array.isArray(target) || !target.length || !target.every(finite)) {
      this.shown = null; this.top = null; this.settled = true;
      return null;
    }
    // A time constant of 0 (an instant rise) arrives at once; 0 / 0 would be NaN.
    const ease = (from, to, upMs, downMs) => {
      const ms = to > from ? upMs : downMs;
      return ms <= 0 ? to : from + (to - from) * (1 - Math.exp(-Math.max(0, dt) / ms));
    };
    const peak = Math.max(...target);
    if (!this.shown || this.shown.length !== target.length) { this.shown = target.slice(); this.top = peak; }
    else {
      this.shown = this.shown.map((v, k) => ease(v, target[k], this.riseMs, this.fallMs));
      this.top = ease(this.top, peak, this.topUpMs, this.topDownMs);
    }
    this.settled = Math.abs(this.top - peak) < 0.05 && this.shown.every((v, k) => Math.abs(v - target[k]) < 0.05);
    return { bands: this.shown, top: this.top };
  }
}
