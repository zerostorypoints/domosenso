// How long a read of the Recorder's statistics is kept, from Ramka's cards/ng/widgets/history.js.
export const HOUR = 3600 * 1000;
export const MAX_AGE = 5 * 60 * 1000;
// After a failed read the same sensors are asked again only after this, so a flapping
// connection is not hammered with every update.
export const FAIL_AGE = 30 * 1000;

// HA replaces the hass facade on state updates. Its connection lives for the session.
export const sessionOf = hass => hass?.connection ?? hass;
export function sessionCache(store, hass, now) {
  const owner = sessionOf(hass);
  const user = hass.user?.id;
  if (store.get(owner)?.user !== user || !store.has(owner)) store.set(owner, { user, entries: new Map() });
  const { entries } = store.get(owner);
  for (const [key, value] of entries) if (now - value.at >= MAX_AGE) entries.delete(key);
  return entries;
}
