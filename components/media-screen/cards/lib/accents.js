// Calm accents for the Black look (SPEC-067 amendment, 2026-12-06): one colour for the few lines
// the screen draws (the sound's ridge, progress, the disc label, the allowance ring), the text
// staying white. Muted, light enough for 4.5:1 on black, none louder than a record label.
export const ACCENTS = {
  Grey: '#d0d0d0',
  Amber: '#e0a35e',
  Sage: '#a7bc9c',
  'Dusk blue': '#93a9cc',
  Rose: '#cf9188',
  Lilac: '#b7a2cc',
};

// The Listening view's sources, each always in the same colour so it can be read from the sofa by
// colour alone: a fixed tone per well-known source, the rest from a spare list in order.
const SOURCES = {
  spotify: '#86b38f', qobuz: '#8fa9d4', roon: '#b9a0d6', tidal: '#8cc3c6', tv: '#d9aa6c', 'apple tv': '#d9aa6c',
  vinyl: '#d4948a', analogue: '#d4948a', radio: '#cdc38a', airplay: '#b3bac2', 'apple music': '#e0909f',
};
const SPARE = ['#c7b38f', '#9cc0a5', '#a9a2d0', '#d0a0b8', '#a6c2d9'];

/** The colour of a source in the Listening view: the home's own (overrides), else the fixed tone, else a spare one. */
export function sourceColour(label, index, overrides = {}) {
  const own = Object.entries(overrides || {}).find(([k]) => k.toLowerCase() === String(label).toLowerCase());
  if (own) return String(own[1]);
  return SOURCES[String(label).trim().toLowerCase()] || SPARE[index % SPARE.length];
}
