// The caption of the series' photo, one for every NG screen that shows it (the overview photo card,
// the Photos page, Ambient's photo screen), by the classic photo-frame-card's rules (SPEC-057): the
// event from the index file, or with caption levels other than 1 the folders of the photo's path
// ("all" is the whole path); the date from the index, else from the file's folder name.
//
//   captionFor(ctx, {path, index, caption_levels}) -> {title, date} | null
//   loadIndex(url, done, path?)   fetches the index file once per URL; again after 5 minutes, and
//                                 (at most every 10 s) when `path` is a photo the copy does not know
import { formatDate } from "../../lib/i18n.js";
import { captionFolders } from "../../lib/photo-caption.js";

export { captionFolders };

const DATED = /^(\d{4})-(\d{2})-(\d{2})[\s_-]*(.*)$/;

// The caption of "<folders>/<file>": the photo's own folder, its leading date read off as a date.
export function captionOf(path) {
  const parts = String(path ?? "").split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const folder = parts[parts.length - 2];
  if (folder.startsWith("@")) return null; // a stand-in or a copy of the series: its folder is no event
  const m = folder.match(DATED);
  if (!m) return { title: folder, date: null };
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return { title: m[4] || folder, date: Number.isNaN(date.getTime()) ? null : date };
}

// The index file {photos: [{path, event, date, folder}]} per URL.
const INDEXES = new Map();
export const clearIndexes = () => INDEXES.clear();
function fresh(hit, path) {
  if (!hit?.entries) return false;
  const age = Date.now() - hit.at;
  return age < 300000 && !(path && !hit.by[path] && age > 10000);
}

// Keep results shared but never retain rejected promises or overwrite a newer cache.
export function readIndex(url, path) {
  const hit = INDEXES.get(url);
  if (hit?.pending) return hit.pending;
  if (fresh(hit, path)) return Promise.resolve(hit.entries);
  const next = { by:hit?.by ?? Object.create(null) };
  INDEXES.set(url, next);
  next.pending = fetch(`${url}?t=${Date.now()}`, { cache:"no-store" })
    .then(async r => {
      if (!r.ok) throw new Error("Photo index unavailable");
      const { photos } = await r.json();
      if (!Array.isArray(photos)) throw new Error("Invalid photo index");
      const by = Object.create(null);
      for (const entry of photos) if (typeof entry?.path === "string") by[entry.path] = entry;
      if (INDEXES.get(url) === next) INDEXES.set(url, { at:Date.now(), by, entries:photos });
      return photos;
    }).catch(error => {
      if (INDEXES.get(url) === next) INDEXES.delete(url);
      throw error;
    });
  return next.pending;
}

export async function loadIndex(url, done, path) {
  if (!url || typeof fetch !== "function" || fresh(INDEXES.get(url), path)) return;
  try {
    await readIndex(url, path);
    done?.();
  } catch {
    // The caption falls back to the path's own folder.
  }
}

// The index entry {path, width, height, ...} of a photo, once the index file is loaded.
export const photoEntry = (url, path) => (url ? INDEXES.get(url)?.by?.[path] ?? null : null);

export function captionFor(ctx, c, entry) {
  const path = entry?.path ?? (c?.path ? ctx.state(c.path).value : null);
  if (!path) return null;
  const ph = entry ?? photoEntry(c.index, path);
  const levels = c.caption_levels ? ctx.state(c.caption_levels).value ?? "1" : "1";
  const date = (d) => (d && !Number.isNaN(d.getTime()) ? formatDate(ctx.hass, d, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "");
  if (ph) {
    const title = ph.folder && levels !== "1" ? captionFolders(ph.folder, levels) : ph.event;
    const own = captionOf(path);
    return { title: title || own?.title || "", date: date(ph.date ? new Date(ph.date) : own?.date ?? null) };
  }
  const cap = captionOf(path);
  return cap ? { title: cap.title, date: date(cap.date) } : null;
}
