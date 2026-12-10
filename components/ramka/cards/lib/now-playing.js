// What a media player plays, read the way the classic now-playing card reads it: the service icon,
// the position between two state updates, the quality line (the amplifier's quality word, the
// source when it is not the streaming service already shown, the detail sensors as "24 bit / 96 kHz")
// and which visual the music_visual select picks. The classic card (now-playing-card.js) and Ramka NG's
// Music page and Ambient music screen (cards/ng/) share it, so both read a player the same way.

// Icon for the service or input. Spotify and SoundCloud exist in MDI; Qobuz does not, so it is
// a small inline SVG monogram; anything else is picked from the input's name.
const SERVICE_ICONS = [
  [/spotify/i, "mdi:spotify"], [/soundcloud/i, "mdi:soundcloud"], [/qobuz/i, "svg:qobuz"],
  [/tidal/i, "mdi:waves"], [/airplay/i, "mdi:apple"], [/cast|chromecast/i, "mdi:cast-audio"],
  [/turntable|phono|gramofon/i, "mdi:record-player"], [/optical|toslink/i, "mdi:toslink"],
  [/coax|bnc|spdif/i, "mdi:audio-input-rca"], [/xlr|balanced/i, "mdi:audio-input-xlr"],
  [/usb/i, "mdi:usb"], [/network|lan|upnp|dlna|roon/i, "mdi:lan"], [/bluetooth/i, "mdi:bluetooth-audio"],
  [/tv|hdmi|arc/i, "mdi:television"], [/analog/i, "mdi:audio-input-stereo-minijack"],
];
export const QOBUZ_SVG = `<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2a10 10 0 1 0 6.3 17.8l2.3 2.2 1.4-1.4-2.2-2.2A10 10 0 0 0 12 2m0 2.5a7.5 7.5 0 0 1 5.9 12.1l-2-2-1.4 1.4 2 2A7.5 7.5 0 1 1 12 4.5"/></svg>`;
export const serviceIcon = (name) => {
  if (!name) return null;
  for (const [re, icon] of SERVICE_ICONS) if (re.test(name)) return icon;
  return "mdi:audio-input-rca";
};

// The select options that name a card config under `visual`; any other state keeps the own wave.
export const VISUAL_OPTIONS = ["spectrum", "level"];

// "3:07": seconds as minutes and seconds.
export const mmss = (s) => {
  s = Math.max(0, Math.round(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

// Where the track is, in seconds, with the time since the player's last report added while it plays:
// {pos, dur}, or null when the player gives no duration.
export function positionOf(state, attrs, nowMs = Date.now()) {
  const dur = Number(attrs?.media_duration);
  if (!dur || !Number.isFinite(dur)) return null;
  let pos = Number(attrs.media_position) || 0;
  if (state === "playing" && attrs.media_position_updated_at) {
    const at = Date.parse(attrs.media_position_updated_at);
    if (Number.isFinite(at)) pos += (nowMs - at) / 1000;
  }
  return { pos: Math.min(Math.max(pos, 0), dur), dur };
}

const known = (states, id) => {
  const e = id && states?.[id];
  return e && !["unknown", "unavailable", ""].includes(e.state) ? e : null;
};

// The quality line's parts, each null when its sensor has nothing: `quality` the word for the
// quality sensor's state (`word(key)` translates card.now_playing.quality.<state>, the state itself
// when there is no word), `source` the source sensor's state unless it names the streaming `service`,
// `details` the detail sensors with a value, "24 bit / 48 kHz".
export function qualityParts(states, { quality, source, details } = {}, service, word) {
  const out = { quality: null, source: null, details: null };
  const q = known(states, quality);
  if (q) {
    const key = `card.now_playing.quality.${q.state}`;
    const w = word ? word(key) : key;
    out.quality = w === key ? q.state : w;
  }
  const src = known(states, source);
  if (src && !(service && src.state.toLowerCase() === service.toLowerCase())) out.source = src.state;
  const list = [];
  for (const id of details || []) {
    const e = known(states, id);
    if (!e) continue;
    const n = parseFloat(e.state);
    const value = Number.isFinite(n) ? String(Math.round(n * 10) / 10) : e.state;
    list.push(`${value} ${e.attributes?.unit_of_measurement || ""}`.trim());
  }
  if (list.length) out.details = list.join(" / ");
  return out;
}

// The visual the select picks (`spectrum` or `level`), or null for the own wave: no visual, the live
// switch not on (SPEC-025 amendment 1), another option, or no card config under that option. Whether
// the card's element is defined is the caller's question.
export function visualWanted(visual, states) {
  if (!visual) return null;
  if (visual.live !== undefined && states?.[visual.live]?.state !== "on") return null;
  const option = states?.[visual.select]?.state;
  const config = VISUAL_OPTIONS.includes(option) ? visual[option] : null;
  return typeof config?.type === "string" ? option : null;
}
