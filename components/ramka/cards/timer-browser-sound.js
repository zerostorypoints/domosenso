// Audio graph time bounds output even when the browser delays JavaScript timers.
// The alarm is three short beeps every 1.2 s (SPEC-073), scheduled on the audio clock.
const MAX_SECONDS = 300;
const CYCLE = 1.2, BEEPS = [0, 0.18, 0.36], BEEP = 0.12, LEVEL = 0.12;
export class TimerBrowserSound {
  constructor(createContext = () => {
    const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    return AudioContext ? new AudioContext() : null;
  }) { this.createContext = createContext; }
  async unlockAudioContext() {
    this.context ??= this.createContext();
    const context = this.context;
    if (!context) return false;
    await context.resume();
    return this.context === context && context.state === 'running';
  }
  play(seconds = MAX_SECONDS) {
    this.stop();
    const context = this.context;
    if (context?.state !== 'running') return false;
    const oscillator = context.createOscillator(), gain = context.createGain();
    const duration = Math.min(MAX_SECONDS, Math.max(0, Number.isFinite(seconds) ? seconds : MAX_SECONDS));
    const start = context.currentTime;
    gain.gain.setValueAtTime(0, start);
    for (let cycle = 0; cycle * CYCLE < duration; cycle++) {
      for (const offset of BEEPS) {
        const at = start + cycle * CYCLE + offset;
        if (at + BEEP > start + duration) break;
        gain.gain.setValueAtTime(LEVEL, at);
        gain.gain.setValueAtTime(0, at + BEEP);
      }
    }
    oscillator.frequency.value = 880;
    oscillator.connect(gain);
    gain.connect(context.destination);
    this.output = {oscillator, gain};
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
      if (this.output?.oscillator === oscillator) this.output = null;
    };
    oscillator.start(start);
    oscillator.stop(start + duration);
    return true;
  }
  stop() {
    if (!this.output) return;
    const {oscillator, gain} = this.output;
    this.output = null;
    try { oscillator.stop(); } catch { /* already ended */ }
    oscillator.disconnect();
    gain.disconnect();
  }
  close() {
    this.stop();
    const context = this.context;
    this.context = null;
    if (context) void context.close().catch(() => {});
  }
}
