// The screen this browser opens (iOS "Add to Home Screen" starts Home Assistant at its default
// dashboard, so a device cannot rely on the URL). Kept in localStorage, per language, on this
// device only; storage can be blocked (private mode), so every access is guarded.
export const deviceKey = (lang) => `ramka-ng-device-screen:${lang || "en"}`;
export const SCREEN_ID = /^[a-z0-9_]+$/;

export function readDeviceScreen(lang) {
  try { return window.localStorage.getItem(deviceKey(lang)) || null; } catch { return null; }
}
export function writeDeviceScreen(lang, id) {
  try {
    if (id) window.localStorage.setItem(deviceKey(lang), id);
    else window.localStorage.removeItem(deviceKey(lang));
  } catch { /* storage blocked: the choice just does not stick */ }
}
