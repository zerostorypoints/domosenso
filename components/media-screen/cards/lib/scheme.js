// The screen's scheme (2026-12-12): Dark, Light or Auto from the `<prefix>_scheme` helper. Auto is light
// while the sun is up (sun.sun), for a glossy screen in daylight; anything unknown stays dark.
export function schemeOf(choice, sun) {
  if (choice === 'Light') return 'light';
  if (choice === 'Auto') return sun === 'above_horizon' ? 'light' : 'dark';
  return 'dark';
}
