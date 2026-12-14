// "Naim Uniti Star · TV (Apple TV)" -> "Apple TV": the part a person names the source by.
export function sourceName(full) {
  const part = String(full ?? '').split('·').pop().trim();
  return (part.match(/\(([^)]+)\)/) || [])[1] || part;
}

// The home's picture for an app or source without a cover (config source_logos: name -> URL), for the
// first of `names` it has one for; names compare without case. Trademarks are the home's own files.
export function logoFor(logos, ...names) {
  if (!logos || typeof logos !== 'object') return '';
  const byName = new Map(Object.entries(logos).map(([k, v]) => [k.trim().toLowerCase(), v]));
  for (const name of names) {
    const url = byName.get(String(name ?? '').trim().toLowerCase());
    if (url) return String(url);
  }
  return '';
}

// The MAC of the device an entity belongs to (its `connections` entry ["mac", value]), lower case;
// null when the entity has no device or the device no MAC. Home Assistant's registries in `hass`.
export function macOf(hass, entityId) {
  const deviceId = hass?.entities?.[entityId]?.device_id;
  return macOfDevice(hass?.devices?.[deviceId]);
}

const macOfDevice = (device) => {
  const entry = (device?.connections ?? []).find((c) => Array.isArray(c) && c[0] === 'mac' && c[1]);
  return entry ? String(entry[1]).toLowerCase() : null;
};

// Every audio-sensor board Home Assistant knows (models "audio-sensor", "audio-sensor-pdm", ...), by MAC: the views
// fallback when the strip's board is silent and the feed's client does not list its boards.
export function audioSensorMacs(hass) {
  return Object.values(hass?.devices ?? {})
    .filter((d) => String(d?.model ?? "").startsWith("audio-sensor")).map(macOfDevice).filter(Boolean);
}

// macOf in reverse: the device_id whose MAC is `mac` (lower case), or null.
export function deviceIdOfMac(hass, mac) {
  for (const [id, device] of Object.entries(hass?.devices ?? {})) if (macOfDevice(device) === mac) return id;
  return null;
}
