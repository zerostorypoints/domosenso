// What the Music page and the Ambient music screen read: the player as the classic now-playing card
// reads it (cards/lib/now-playing.js), the package's music helpers, the queue where the player gives
// one, the hi-fi's draw (the power meters, else the mains meter) and the room's level.
//
// The package's helpers (with a media player): binary_sensor.<p>_media_playing (the player playing,
// track changes bridged for 5 s), input_select.<p>_music_mode (takeover | rotation),
// input_boolean.<p>_page_music (off: Ambient keeps its screens while the music plays).
import { positionOf, qualityParts, serviceIcon, mmss } from "../../lib/now-playing.js";
import { coverOf, sourceName, numberOf, value } from "./base.js";

export { mmss };

const GONE = new Set(["unknown", "unavailable"]);

export function musicIds(config) {
  const p = config?.prefix;
  return p ? { playing: `binary_sensor.${p}_media_playing`, mode: `input_select.${p}_music_mode`, page: `input_boolean.${p}_page_music` }
    : { playing: null, mode: null, page: null };
}

// The player plays: the bridged sensor where the package has it, else the player's own state.
export function isPlaying(ctx) {
  const player = ctx.config?.media?.player;
  if (!player) return false;
  const { playing } = musicIds(ctx.config);
  if (playing && ctx.hass?.states?.[playing]) return ctx.state(playing).value === "on";
  return ctx.state(player).value === "playing";
}

// How the music shares this screen's Ambient: "takeover", "rotation" (Music joins the rotation list) or "off". The
// screen's own choice (settings.music_mode, SPEC-111), else the home's: "takeover" also while its helper is missing.
export function musicChoice(ctx) {
  const own = ctx.settings?.music_mode;
  if (["takeover", "rotation", "off"].includes(own)) return own;
  const { mode, page } = musicIds(ctx.config);
  if (page && ctx.hass?.states?.[page] && ctx.state(page).value === "off") return "off";
  return mode && ctx.state(mode).value === "rotation" ? "rotation" : "takeover";
}

// The same while the player plays; null: no music in Ambient now.
export function musicMode(ctx) {
  const mode = isPlaying(ctx) ? musicChoice(ctx) : "off";
  return mode === "off" ? null : mode;
}

// The ids the takeover follows (Ambient lists them among its entities).
export const musicHelperIds = (config) =>
  config?.media?.player ? [config.media.player, ...Object.values(musicIds(config)), config.helpers?.music_mode].filter(Boolean) : [];

// The player now: what it plays, where in the track, the volume, the quality line's parts.
export function nowOf(ctx, media, nowMs = Date.now()) {
  const s = ctx.state(media.player);
  const a = s.attrs ?? {};
  const live = s.available && !GONE.has(s.value) && s.value !== "off";
  const playing = live && s.value === "playing";
  const has = live && (s.value === "playing" || s.value === "paused") && !!a.media_title;
  const service = a.app_name || "";
  const quality = qualityParts(ctx.hass?.states, { quality: media.quality_sensor, source: media.source_sensor, details: media.details },
    service, (key) => ctx.t(key));
  // The source as a person names it ("Apple TV", not "Amplifier · TV (Apple TV)"); without a source
  // sensor, the player's own source while something plays (as media-screen).
  const src = sourceName(quality.source || (has ? a.source : "") || "");
  quality.source = src && src.toLowerCase() !== String(service).toLowerCase() ? src : null;
  const art = has ? coverOf(ctx, s) : null;
  return {
    available: s.available, live, playing, has,
    title: has ? a.media_title : "",
    artist: has ? a.media_artist ?? "" : "",
    album: has ? a.media_album_name ?? "" : "",
    service, serviceIcon: serviceIcon(service),
    cover: art?.url ?? null,
    logo: !!art?.logo,
    at: has ? positionOf(s.value, a, nowMs) : null,
    volume: live && a.volume_level != null ? Math.round(Number(a.volume_level) * 100) : null,
    where: media.label || a.friendly_name || "",
    quality,
  };
}

// "Hi-Res · 24 bit / 96 kHz · Turntable": the quality line as text, empty without any part.
export const qualityText = (q) => [q.quality, q.details, q.source].filter(Boolean).join(" · ");

// What the hi-fi draws: each power meter ({name, entity}), else the mains meter as one (name null).
export function metersOf(config) {
  if (Array.isArray(config?.power_meters) && config.power_meters.length) {
    return config.power_meters.filter((m) => m?.entity).map((m) => ({ name: m.name ?? null, entity: m.entity }));
  }
  return config?.mains?.power ? [{ name: null, entity: config.mains.power }] : [];
}
export function drawsOf(ctx) {
  return metersOf(ctx.config).map((m) => {
    const v = numberOf(ctx.state(m.entity));
    return { name: m.name, entity: m.entity, text: v == null ? "—" : `${value(v)} W` };
  });
}

// The room's level, from the visual's loudness sensor (audio-sensor), in dB; null without one.
export function levelEntity(media) {
  const o = media?.visual_options ?? {};
  return o.spectrum?.loudness?.entity ?? o.level?.loudness?.entity ?? null;
}
