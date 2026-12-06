// The Lyrics view's words (SPEC-068): the synced lines of the playing track from LRCLIB, read as the
// media screen reads them (lib/media-screen/lyrics.js), and their translation into the person's
// language by the home's translator, an ai_task entity. Plain ES module: no DOM.
//
//   trackOf(state) -> {title, artist, album, duration} | null     the player's track
//   trackKey(track) -> string                                       one key per track
//   loadLyrics(track, fetchFn?) -> Promise<{status, lines}>         status found | none | instrumental
//       | error; asked once per track (kept in this page's memory), a failed request asked again on
//       the next track change
//   translateLyrics(hass, {entity, track, lines, lang}) -> Promise<{same, lines}>
//       the whole song at once (its context, one line out per line in); same: true when the song is
//       already in lang (nothing to show). Kept per person in Home Assistant (frontend user data
//       KEY, the last KEEP tracks), so a song is translated once, on any of their devices.
//   parseAnswer(data, count) -> {language, lines} | null            the translator's answer, checked
//
// The translator is told the language by its English name; the lines it returns must be as many as
// were sent (an answer that is not is refused: line alignment is the point).

import { lrclibUrl, parseLrc } from "./media-screen/lyrics.js";

export const KEY = "domosenso-pocket-lyrics";
export const KEEP = 30;
const NAMES = { en: "English", de: "German (Swiss Standard German, no sharp s, ss instead)", pl: "Polish" };
const lyricsCache = new Map();

export function trackOf(state) {
  const a = state?.attributes ?? {};
  const artist = a.media_artist || a.media_album_artist;
  if (!a.media_title || !artist) return null;
  return { title: a.media_title, artist, album: a.media_album_name || "", duration: a.media_duration };
}

export const trackKey = (track) => [track.artist, track.title, track.album,
  Number.isFinite(Number(track.duration)) ? Math.round(Number(track.duration)) : ""].join("|").toLowerCase();

export function loadLyrics(track, fetchFn = globalThis.fetch) {
  const key = trackKey(track);
  if (lyricsCache.has(key)) return lyricsCache.get(key);
  const url = lrclibUrl(track);
  const asked = !url || typeof fetchFn !== "function" ? Promise.resolve({ status: "none", lines: [] })
    : fetchFn(url).then(async (response) => {
      if (response.status === 404) return { status: "none", lines: [] };
      if (!response.ok) throw new Error(`lrclib ${response.status}`);
      const body = await response.json();
      if (body?.instrumental) return { status: "instrumental", lines: [] };
      const lines = parseLrc(body?.syncedLyrics).filter((line) => line.text);
      return lines.length ? { status: "found", lines } : { status: "none", lines: [] };
    }).catch(() => {
      lyricsCache.delete(key);
      return { status: "error", lines: [] };
    });
  lyricsCache.set(key, asked);
  return asked;
}

export function forgetLyrics() { lyricsCache.clear(); }

const strip = (text) => String(text).trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");

export function parseAnswer(data, count) {
  let value = data;
  if (typeof value === "string") {
    try { value = JSON.parse(strip(value)); } catch { return null; }
  }
  if (!value || typeof value !== "object" || !Array.isArray(value.lines)) return null;
  if (value.lines.length !== count || value.lines.some((line) => typeof line !== "string")) return null;
  const language = typeof value.language === "string" ? value.language.trim().toLowerCase().slice(0, 2) : "";
  return { language, lines: value.lines };
}

async function readCache(hass) {
  try {
    const answer = await hass.callWS({ type: "frontend/get_user_data", key: KEY });
    return Array.isArray(answer?.value?.tracks) ? answer.value.tracks : [];
  } catch {
    return [];
  }
}

async function remember(hass, entry) {
  const tracks = (await readCache(hass)).filter((t) => !(t.key === entry.key && t.lang === entry.lang));
  const value = { tracks: [entry, ...tracks].slice(0, KEEP) };
  try { await hass.callWS({ type: "frontend/set_user_data", key: KEY, value }); } catch { /* shown anyway; asked again next time */ }
}

const pending = new Map();

export function translateLyrics(hass, job) {
  const key = `${trackKey(job.track)}#${job.lang}`;
  if (!pending.has(key)) {
    const run = translateNow(hass, job);
    pending.set(key, run);
    run.catch(() => pending.delete(key));
  }
  return pending.get(key);
}

export function forgetTranslations() { pending.clear(); }

async function translateNow(hass, { entity, track, lines, lang }) {
  if (typeof hass?.callWS !== "function") throw new Error("no connection");
  const key = trackKey(track);
  const kept = (await readCache(hass)).find((t) => t.key === key && t.lang === lang && (t.same || t.lines?.length === lines.length));
  if (kept) return { same: !!kept.same, lines: kept.same ? [] : kept.lines };
  const instructions = [
    `Translate the lyrics of "${track.title}" by ${track.artist} into ${NAMES[lang] ?? lang}.`,
    "The input is a JSON list of lines; translate the song as a whole, keep one output line per input line, in the same order, an empty line for a line that has no words.",
    "Answer only with JSON: {\"language\": the ISO 639-1 code of the original lyrics, \"lines\": [the translated lines]}.",
    "If the lyrics are already in the target language, answer with that language and the lines unchanged.",
    JSON.stringify(lines.map((line) => line.text)),
  ].join("\n");
  const answer = await hass.callWS({ type: "call_service", domain: "ai_task", service: "generate_data",
    service_data: { task_name: "Pocket lyrics translation", entity_id: entity, instructions }, return_response: true });
  const parsed = parseAnswer(answer?.response?.data, lines.length);
  if (!parsed) throw new Error("translation: no usable answer");
  const same = parsed.language === lang;
  const result = { same, lines: same ? [] : parsed.lines };
  await remember(hass, { key, lang, same, lines: result.lines });
  return result;
}
