// Count information stops preceding each break. Only interior boundaries are usable.
export function boundaries(ids) {
  const n = ids.length;
  if (n < 2) return [];
  const air = ids.indexOf("air") + 1, plants = ids.indexOf("plants") + 1;
  if (air && plants > air && plants < n) return [air, plants];
  return [...new Set([Math.round(n / 3), Math.round(2 * n / 3)])];
}

export function splitPhotos(count, slots) {
  if (!count || !slots) return [];
  if (count < 4 || slots === 1) return [Math.min(count, 3)];
  return [2, Math.min(3, count - 2)];
}

function safePath(path) {
  if (typeof path !== "string" || !path || path.startsWith("/") || /^[a-z]+:/i.test(path)) return false;
  return path.split("/").every(part => {
    if (!part) return false;
    try {
      const decoded = decodeURIComponent(part);
      return decoded !== "." && decoded !== ".." && !/[\\/\x00-\x1f]/.test(decoded);
    } catch { return false; }
  });
}

export function validIndex(url) {
  return typeof url === "string" && url.startsWith("/local/") && url.endsWith("/index.json")
    && !/[?#]/.test(url) && safePath(url.slice(1));
}

export function localPath(index, path) {
  if (!validIndex(index) || !safePath(path)) return null;
  return index.slice(0, -"index.json".length) + path.split("/").map(encodeURIComponent).join("/");
}

export function drawAlbum(entries, selection, previous, slots, random = Math.random) {
  if (!slots || !selection || !Array.isArray(selection.chosen)) return null;
  const selected = selection.chosen.filter(safePath).sort((a,b) => b.length - a.length);
  const seen = new Set(), albums = new Map();
  for (const entry of entries) {
    const { path, folder } = entry ?? {};
    if (seen.has(path) || !safePath(path) || !safePath(folder)) continue;
    const album = selection.all === true ? folder.split("/")[0]
      : selected.find(s => folder === s || folder.startsWith(s + "/"));
    if (!album) continue;
    seen.add(path);
    if (!albums.has(album)) albums.set(album, []);
    albums.get(album).push(entry);
  }
  if (!albums.size) return null;
  if (albums.size > 1) albums.delete(previous);
  const album = [...albums.keys()][Math.floor(random() * albums.size)];
  const reserve = albums.get(album);
  for (let i = reserve.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [reserve[i], reserve[j]] = [reserve[j], reserve[i]];
  }
  const groups = splitPhotos(reserve.length, slots).map(n => reserve.splice(0,n));
  return { album, groups, reserve };
}
