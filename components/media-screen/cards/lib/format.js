// The stream's format in words a person knows (SPEC-067): the codec, its bit depth, the bitrate.

const known = (v) => v !== undefined && v !== null && !['unknown', 'unavailable', ''].includes(String(v).trim());

/** "Free Lossless Audio Codec (FLAC 24bit)" -> "FLAC"; '' when unknown. */
export function codecWord(codec) {
  if (!known(codec)) return '';
  const c = String(codec);
  return /flac/i.test(c) ? 'FLAC' : /alac/i.test(c) ? 'ALAC' : /aac/i.test(c) ? 'AAC' : /mp3|mpeg/i.test(c) ? 'MP3'
    : /wav|pcm/i.test(c) ? 'PCM' : /dsd|dsf|dff/i.test(c) ? 'DSD' : /vorbis|ogg/i.test(c) ? 'Ogg' : /opus/i.test(c) ? 'Opus'
      : c.split(/[\s(]/)[0];
}

/** The bit depth named in the codec ("24"), or null. */
export function bitDepth(codec) {
  return (String(codec ?? '').match(/(\d{2})\s*-?\s*bit/i) || [])[1] || null;
}

export function isLossy(codec) { return /aac|mp3|mpeg|ogg|vorbis|opus/i.test(String(codec ?? '')); }

/** "1 364 kbps" (a space for thousands), '' when unknown or zero. */
export function kbps(value) {
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${Math.round(n).toLocaleString('en-GB').replace(/,/g, ' ')} kbps`;
}
