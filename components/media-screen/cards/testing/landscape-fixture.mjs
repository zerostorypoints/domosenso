// A fictional live-sound landscape sensor (SPEC-092 §1) for the tests and the screenshot harness.

// live-sound's 24 bands (landscape.py BANDS_HZ): five pairs from 20 to 160 Hz, thirds to 10 kHz, one top band
export const BANDS_HZ = [22.4, 35.5, 56.2, 89.1, 141, 200, 251, 316, 398, 501, 631, 794, 1000, 1259, 1585, 1995, 2512, 3162, 3981, 5012, 6310, 7943, 10000, 15849];

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** One column's chroma as the sensor writes it (harmony.chroma_chars). */
export const chromaChars = (c) => (c ? c.map((v) => B64[Math.max(0, Math.min(63, Math.floor(v * 126 + 0.5)))]).join("") : "AAAAAAAAAAAA");
/** A key's chroma: its scale's shares (tonic and fifth stronger), shifted to the tonic. */
export function scaleChroma(tonic, minor) {
  const steps = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  const w = Array(12).fill(0.01);
  steps.forEach((s, k) => { w[(tonic + s) % 12] = k === 0 ? 0.22 : k === 4 ? 0.16 : k === 2 ? 0.14 : 0.08; });
  const t = w.reduce((a, b) => a + b, 0);
  return w.map((v) => v / t);
}

const b64 = (bytes) => (typeof Buffer !== "undefined" ? Buffer.from(bytes).toString("base64") : btoa(String.fromCharCode(...bytes)));

/** The sensor's state object: n columns of 4 s ending at `until` (ms); cell(i, b) -> dBFS or null;
 * music(i) 0-1; loudness(i) dB (steps taken out); key(i), chord(i) codes (tonic + 12 for minor) or null;
 * bpm(i); chroma(i) 12 shares or null; steps [{at ms, db}]; volumeLevel (null: not followed). */
export function landscapeSensor({ n = 60, until = Date.UTC(2026, 11, 15, 20, 4, 0), columnS = 4, bandsHz = BANDS_HZ,
  cell = () => -40, music = () => 1, loudness = () => 70, key = () => null, chord = () => null, bpm = () => 118,
  chroma = () => null, steps = [], harmony = "ok", volumeLevel = 0.4, state, keyRef, musicRef } = {}) {
  const bytes = new Uint8Array(n * bandsHz.length);
  for (let i = 0; i < n; i++) for (let b = 0; b < bandsHz.length; b++) {
    const db = cell(i, b);
    bytes[i * bandsHz.length + b] = db === null ? 0 : Math.max(1, Math.min(255, Math.round((db + 90) * 2)));
  }
  const list = (f) => Array.from({ length: n }, (_, i) => f(i));
  return {
    state: state ?? String(n),
    attributes: {
      board: "aa:bb:cc:dd:ee:01", column_s: columnS, bands_hz: bandsHz, until: new Date(until).toISOString(), columns: n,
      cells: b64(bytes), loudness: list(loudness), music: list(music), bpm: list(bpm), key: list(key), chord: list(chord),
      chroma: list((i) => chromaChars(chroma(i))).join(""),
      harmony, volume_steps: steps.map((s) => ({ at: new Date(s.at).toISOString(), db: s.db })), volume_level: volumeLevel,
      // SPEC-095: only when a test gives them, so a sensor without the reference stays as before
      ...(keyRef ? { key_ref: list(keyRef) } : {}), ...(musicRef ? { music_ref: list(musicRef) } : {}),
    },
  };
}

/** A player that started `startedS` seconds before `now` (ms). */
export function playerAt(now, startedS, over = {}) {
  return { state: "playing", attributes: { media_title: "Night Drive", media_artist: "Harbour Lights", media_duration: 245,
    media_position: startedS, media_position_updated_at: new Date(now).toISOString(), volume_level: 0.4, ...over } };
}
