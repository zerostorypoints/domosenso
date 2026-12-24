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

// The dashboard Home Assistant starts with on this device: its own key, read by its frontend when neither
// the user's profile nor the home names one. So it is the device's choice and writes nothing to the home.
const START = "defaultPanel";
export const dashboardNow = () => window.location.pathname.split("/").filter(Boolean)[0] ?? null;
export function readStart() {
  try { return JSON.parse(window.localStorage.getItem(START)) || null; } catch { return null; }
}
export function writeStart(dash) {
  try {
    if (dash) window.localStorage.setItem(START, JSON.stringify(dash));
    else window.localStorage.removeItem(START);
  } catch { /* storage blocked */ }
}
// The dashboard the profile or the home names instead; it wins over this device's choice.
export const namedStart = (hass) => hass?.userData?.default_panel || hass?.systemData?.default_panel || null;
