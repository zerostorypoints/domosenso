import {TimerBrowserSound} from './timer-browser-sound.js';

const PREFIX = 'domosenso_frame/timer_browser_';
const POLL_MS = 5000;
// After a dismissal a frame acknowledges on its own; read the result soon, not at the next poll.
const FOLLOW_UP_MS = 1000;
// One page can hold several controllers (the alarm, a tile): a run turned off on one is off on all.
const DISMISSED_EVENT = 'domosenso-ramka-timer-dismissed';
// SPEC-073: the alarm repeats until dismissed, at most five minutes.
export const SOUND_SECONDS = 300;
const managedHost = host => host?.version === 1 && host.managed === true;
export function remainingAt(sample, now) {
  if (!sample || !Number.isFinite(sample.remaining) || sample.remaining < 0) return null;
  return Math.max(0, Math.ceil(sample.remaining - (sample.state === 'active' ? Math.max(0, now - sample.at) / 1000 : 0)));
}
const instant = value => typeof value === 'string' && /(Z|\+00:00)$/.test(value) && Number.isFinite(Date.parse(value));
const identity = value => typeof value === 'string' && value.length > 0;
function validFact(timer) {
  return timer && identity(timer.subjectId) && identity(timer.stateRevision) &&
    ['active', 'paused', 'idle', 'unknown'].includes(timer.state) &&
    (timer.remainingSeconds === null || (Number.isFinite(timer.remainingSeconds) && timer.remainingSeconds >= 0)) &&
    (timer.runId === null || identity(timer.runId)) &&
    (timer.deadline === null || instant(timer.deadline)) &&
    (timer.alarmDeviceId === null || identity(timer.alarmDeviceId)) &&
    typeof timer.acknowledged === 'boolean' &&
    ['none', 'completed', 'cancelled', 'inferred_completed', 'unknown'].includes(timer.outcome);
}
function completed(timer) {
  return timer?.state === 'idle' && identity(timer.runId) && !timer.acknowledged &&
    ['completed', 'inferred_completed'].includes(timer.outcome);
}
function recent(timer, asOf) {
  if (!completed(timer) || timer.alarmDeviceId !== null || !instant(timer.deadline) || !instant(asOf)) return false;
  const age = Date.parse(asOf) - Date.parse(timer.deadline);
  return age >= 0 && age <= 60000;
}

// One controller per badge; the server owns durable claims across cards, tabs and reloads.
export class TimerBrowser {
  constructor(options = {}) {
    // A browser's timer functions throw "Illegal invocation" when called as this.env's methods,
    // so the defaults call them as plain functions.
    this.env = {
      now: () => performance.now(), window: globalThis.window, document: globalThis.document,
      setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: id => clearInterval(id),
      setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: id => clearTimeout(id), ...options,
    };
    this.sound = options.sound ?? new TimerBrowserSound();
    this.onChange = options.onChange ?? (() => {});
    // A quiet controller (a tile) reads the same facts but never claims or plays the alarm.
    this.quiet = options.quiet === true;
    // An NG browser mapping need not have a matching native receipt on this device.
    this.acknowledgeInBrowser = options.acknowledgeInBrowser === true;
    this.offlineDismissals = new Set();
    this.entities = [];
    this.samples = new Map();
    this.attempted = new Set();
    // Runs turned off on this screen: they stop ringing here before Home Assistant confirms.
    this.dismissed = new Set();
    this.followUp = null;
    this.dismissedListener = event => {
      const {key, off, from} = event.detail ?? {};
      if (from === this || typeof key !== 'string') return;
      if (off) this.dismissed.add(key); else this.dismissed.delete(key);
      this.onChange();
    };
    this.acks = [];
    this.epoch = 0;
    this.audioEpoch = 0;
    this.coreGeneration = 0;
    this.pendingClaim = null;
    this.attached = false;
    this.online = false;
    this.available = false;
    this.enabled = false;
    this.managed = false;
    this.playing = null;
    this.busy = false;
    this.dirty = false;
    this.hostListener = event => {
      if (managedHost(event.detail)) { this.host = event.detail; this._manageHost(); this.onChange(); }
    };
    this.visibilityListener = () => {
      this.audioEpoch++;
      if (!this._foreground()) this._stop();
      this.refresh();
    };
    this.readyListener = () => this._connectionChanged(true);
    this.disconnectedListener = () => this._connectionChanged(false);
  }
  configure(entities) {
    if (!Array.isArray(entities) || entities.length > 16 || new Set(entities).size !== entities.length ||
        entities.some(entity => typeof entity !== 'string' || !/^timer\.[a-z0-9_]+$/.test(entity))) throw Error('Invalid timer mapping');
    if (JSON.stringify(this.entities) === JSON.stringify(entities)) return;
    this.offlineDismissals.clear();
    this.entities = [...entities];
    this._invalidate(true);
    this.refresh();
  }
  connect() {
    if (this.attached) return;
    this.attached = true;
    this.env.window.addEventListener('domosenso-frame-timer-host', this.hostListener);
    this.env.window.addEventListener(DISMISSED_EVENT, this.dismissedListener);
    this.env.document.addEventListener('visibilitychange', this.visibilityListener);
    this._checkHost();
    this._listenConnection();
    this.poll = this.env.setInterval(() => this.refresh(), POLL_MS);
    this._connectionChanged(this.hass?.connection?.connected !== false);
  }
  disconnect() {
    if (!this.attached) return;
    this.attached = false;
    this.offlineDismissals.clear();
    this._invalidate(true);
    this.online = false;
    this.enabled = false;
    this.env.clearInterval(this.poll);
    this.poll = null;
    this.env.clearTimeout(this.followUp);
    this.followUp = null;
    this._unlistenConnection();
    this.env.window.removeEventListener('domosenso-frame-timer-host', this.hostListener);
    this.env.window.removeEventListener(DISMISSED_EVENT, this.dismissedListener);
    this.env.document.removeEventListener('visibilitychange', this.visibilityListener);
    this.sound.close();
  }
  updateHass(hass) {
    const changedConnection = this.hass?.connection !== hass?.connection || this.hass?.user?.id !== hass?.user?.id;
    this.hass = hass;
    if (changedConnection) {
      this.offlineDismissals.clear();
      this.dismissed.clear();
      this._invalidate(true);
      this._unlistenConnection();
      if (this.attached) this._listenConnection();
    }
    const revision = JSON.stringify(this.entities.map(entity => hass?.states?.[entity] ?? null));
    if (this.coreRevision !== revision) {
      this.coreRevision = revision;
      // Core changes require fresh reconciliation, but another helper must not silence this run.
      this.coreGeneration++;
      const playingEntity = [...this.samples].find(([, sample]) => this._key(sample.timer) === this.playing?.key)?.[0];
      if (['active', 'paused', 'cancelled'].includes(hass?.states?.[playingEntity]?.state)) this._stop();
      this.dirty = true;
    }
    const online = hass?.connection?.connected !== false;
    if (online !== this.online || changedConnection) this._connectionChanged(online);
    else if (this.dirty) this.refresh();
    this.onChange();
  }
  _listenConnection() {
    this.connection = this.hass?.connection;
    this.connection?.addEventListener?.('ready', this.readyListener);
    this.connection?.addEventListener?.('disconnected', this.disconnectedListener);
  }
  _unlistenConnection() {
    this.connection?.removeEventListener?.('ready', this.readyListener);
    this.connection?.removeEventListener?.('disconnected', this.disconnectedListener);
    this.connection = null;
  }
  _connectionChanged(online) {
    if (online !== this.online) this._invalidate(online);
    this.online = online;
    if (online) this.refresh();
    this.onChange();
  }
  _invalidate(clear) {
    this.epoch++;
    this.audioEpoch++;
    this.acks = [];
    this.pendingClaim = null;
    this._stop();
    if (clear) {
      this.samples.clear();
      this.available = false;
    }
  }
  _connected() { return this.online && this.hass?.connection?.connected !== false; }
  _foreground() { return this.env.document.visibilityState === 'visible'; }
  _checkHost() {
    const host = this.env.window.__domosensoFrameTimerHost;
    if (managedHost(host)) { this.host = host; this._manageHost(); }
    return this.managed;
  }
  // SPEC-073: an older Frame draws its own badge; a Frame that offers `badgeHandoff` leaves it to the
  // Ramka once the Ramka says it draws the pill (claimBadge).
  nativeBadge() {
    this._checkHost();
    return this.managed && this.host?.badgeHandoff !== true;
  }
  claimBadge() {
    if (!this.managed || this.host?.badgeHandoff !== true || this.claimedHost === this.host) return;
    this.claimedHost = this.host;
    const win = this.env.window;
    win.dispatchEvent?.(new win.CustomEvent('domosenso-frame-timer-pill', {detail: {version: 1, drawn: true}}));
  }
  _manageHost() {
    if (this.managed) return;
    this.managed = true;
    this.enabled = false;
    this.audioEpoch++;
    this._stop();
    this.sound.close();
    this.onChange();
  }
  _canSound() {
    return !this.quiet && !this._checkHost() && this.attached && this._connected() && this.available && this.enabled && this._foreground();
  }
  async enableSound() {
    if (this._checkHost() || !this.attached || !this._connected() || !this.available || !this._foreground()) return;
    const epoch = this.epoch, audioEpoch = this.audioEpoch;
    // Invoked only from the button's click handler, so browser gesture activation is retained.
    let unlocked = false;
    try { unlocked = await this.sound.unlockAudioContext(); } catch { /* unavailable audio stays off */ }
    if (epoch !== this.epoch || audioEpoch !== this.audioEpoch || this._checkHost() || !this.attached || !this._foreground()) return;
    this.enabled = unlocked === true;
    this.onChange();
    this.refresh();
  }
  disableSound() {
    this.enabled = false;
    this.audioEpoch++;
    this._stop();
    this.onChange();
  }
  refresh() {
    if (!this.attached || !this._connected() || !this.entities.length || typeof this.hass?.callWS !== 'function') return;
    this.dirty = true;
    void this._drain();
  }
  _valid(epoch) { return this.attached && this._connected() && epoch === this.epoch; }
  async _drain() {
    if (this.busy) return;
    this.busy = true;
    try {
      // Coalesce invalidations. All snapshot, claim and acknowledgement calls are serialized.
      while (this.attached && this._connected() && (this.dirty || this.acks.length)) {
        if (!this.entities.length || typeof this.hass?.callWS !== 'function') break;
        const epoch = this.epoch;
        if (this.acks.length) {
          const {subjectId, runId, key, afterAck} = this.acks.shift();
          try {
            const reply = await this.hass.callWS({type: PREFIX + 'acknowledge', version: 1, subjectId, runId});
            if (!this._valid(epoch)) continue;
            this.offlineDismissals.delete(key);
            const fact = reply?.timer;
            if (reply?.version === 1 && fact?.acknowledged === true && fact.state === 'idle' &&
                fact.subjectId === subjectId && fact.runId === runId) afterAck?.();
          } catch {
            if (!this._valid(epoch)) continue;
            this.offlineDismissals.delete(key);
            // No successful acknowledgement is asserted; the next snapshot is authoritative,
            // so the run rings here again if it still says "not acknowledged".
            this._markDismissed(key, false);
          }
          this.dirty = true;
          continue;
        }
        this.dirty = false;
        const coreGeneration = this.coreGeneration;
        try {
          const reply = await this.hass.callWS({type: PREFIX + 'snapshot', version: 1, entities: [...this.entities]});
          if (!this._valid(epoch)) continue;
          if (coreGeneration !== this.coreGeneration) { this.dirty = true; continue; }
          this._accept(reply);
          this.onChange();
          if (!this._valid(epoch) || coreGeneration !== this.coreGeneration || this.acks.length) {
            this.dirty = true;
            continue;
          }
          await this._claim(epoch);
        } catch {
          if (this._valid(epoch)) {
            this.samples.clear();
            this.available = false;
            this.pendingClaim = null;
            this._stop();
            this.onChange();
          }
        }
      }
    } finally { this.busy = false; }
  }
  _accept(reply) {
    if (reply?.version !== 1 || !instant(reply.asOf) || !identity(reply.installationId) ||
        !Array.isArray(reply.timers) || reply.timers.length > 16) throw Error('Invalid timer snapshot');
    const samples = new Map(), subjects = new Set(), at = this.env.now();
    for (const item of reply.timers) {
      if (!this.entities.includes(item.entity) || samples.has(item.entity) || typeof item.label !== 'string' ||
          !validFact(item.timer) || subjects.has(item.timer.subjectId)) throw Error('Invalid timer snapshot');
      subjects.add(item.timer.subjectId);
      samples.set(item.entity, {timer: item.timer, label: item.label, state: item.timer.state,
        remaining: item.timer.state === 'active' && instant(item.timer.deadline) ?
          Math.max(0, (Date.parse(item.timer.deadline) - Date.parse(reply.asOf)) / 1000) : item.timer.remainingSeconds, at, asOf: reply.asOf});
    }
    if (this.installationId && this.installationId !== reply.installationId) this._invalidate(false);
    this.installationId = reply.installationId;
    this.samples = samples;
    this.available = true;
    const currentKeys = new Set([...samples.values()].map(sample => this._key(sample.timer)));
    // Retry only the receipt after reconnect. Never replay an action like snooze.
    for (const key of this.offlineDismissals) {
      const current = [...samples.values()].find(s => this._key(s.timer) === key)?.timer;
      if (!completed(current)) this.offlineDismissals.delete(key);
      else if (!this.acks.some(a => a.key === key)) {
        this.acks.push({subjectId: current.subjectId, runId: current.runId, key});
      }
    }
    this.attempted = new Set([...this.attempted].filter(key => currentKeys.has(key)));
    this.dismissed = new Set([...this.dismissed].filter(key => currentKeys.has(key)));
    if (this.playing) {
      const current = [...samples.values()].find(sample => this._key(sample.timer) === this.playing.key)?.timer;
      if (!completed(current) || current.alarmDeviceId !== null) this._stop();
    }
  }
  _key(timer) { return JSON.stringify([this.installationId, timer.subjectId, timer.runId]); }
  // A finished run nobody has turned off: not acknowledged in Home Assistant and not dismissed here.
  ringing(timer) { return completed(timer) && !this.dismissed.has(this._key(timer)); }
  _markDismissed(key, off) {
    if (off) this.dismissed.add(key); else this.dismissed.delete(key);
    const event = new Event(DISMISSED_EVENT);
    event.detail = {key, off, from: this};
    this.env.window.dispatchEvent(event);
  }
  async _claim(epoch) {
    if (!this._valid(epoch) || !this._canSound() || this.playing) return;
    if (this.pendingClaim) {
      // A durable claim cannot be retried. Consume it only after a fresh, core-current snapshot.
      const pending = this.pendingClaim;
      this.pendingClaim = null;
      const current = [...this.samples.values()].find(value => this._key(value.timer) === pending.key);
      if (pending.audioEpoch !== this.audioEpoch || !current || !recent(current.timer, current.asOf) ||
          current.timer.outcome !== pending.timer.outcome) return;
      try {
        if (this.sound.play(SOUND_SECONDS) !== true) return;
        this.playing = {subjectId: pending.subjectId, runId: pending.runId, key: pending.key};
        this.stopTimer = this.env.setTimeout(() => { this._stop(); this.onChange(); }, SOUND_SECONDS * 1000);
        this.onChange();
      } catch { this._stop(); }
      return;
    }
    const sample = [...this.samples.values()].find(value => recent(value.timer, value.asOf) && !this.attempted.has(this._key(value.timer)));
    if (!sample) return;
    const {subjectId, runId} = sample.timer, key = this._key(sample.timer), audioEpoch = this.audioEpoch;
    this.attempted.add(key);
    const pending = {subjectId, runId, key, audioEpoch};
    this.pendingClaim = pending;
    let result;
    try { result = await this.hass.callWS({type: PREFIX + 'claim', version: 1, subjectId, runId}); }
    catch { if (this.pendingClaim === pending) this.pendingClaim = null; return; }
    if (this.pendingClaim !== pending) return;
    if (!this._valid(epoch) || audioEpoch !== this.audioEpoch || !this._canSound() ||
        result?.version !== 1 || result.claimed !== true || !validFact(result.timer) ||
        result.timer.subjectId !== subjectId || result.timer.runId !== runId || !recent(result.timer, result.asOf)) {
      this.pendingClaim = null;
      return;
    }
    pending.timer = result.timer;
    this.dirty = true;
  }
  dismiss(subjectId, runId, afterAck) {
    if (!this.attached) return;
    // Capture the clicked run, never whichever run exists when the request completes.
    const sample = [...this.samples.values()].find(value => value.timer.subjectId === subjectId && value.timer.runId === runId);
    if (!sample) return;
    const key = this._key(sample.timer);
    this.attempted.add(key);
    this._markDismissed(key, true);
    if (this.pendingClaim?.subjectId === subjectId && this.pendingClaim.runId === runId) this.pendingClaim = null;
    if (this.playing?.subjectId === subjectId && this.playing.runId === runId) this._stop();
    if (this._checkHost()) {
      this.env.window.dispatchEvent(new this.env.window.CustomEvent('domosenso-frame-timer-dismiss', {detail: {subjectId, runId}}));
      this.env.clearTimeout(this.followUp);
      this.followUp = this.env.setTimeout(() => { this.followUp = null; this.refresh(); }, FOLLOW_UP_MS);
    }
    if (this.acknowledgeInBrowser) this.offlineDismissals.add(key);
    if ((!this.managed || this.acknowledgeInBrowser) && this._connected()) {
      this.acks.push({subjectId, runId, key, afterAck});
      void this._drain();
    }
    this.onChange();
  }
  _stop() {
    this.env.clearTimeout(this.stopTimer);
    this.stopTimer = null;
    this.sound.stop();
    this.playing = null;
  }
}
