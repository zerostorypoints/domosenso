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

function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// `shown`: the paths shown before, the newest last. They come again only when nothing else is left, the
// oldest first. An album with too few new photos for the breaks is filled up from the next ones.
export function drawAlbum(entries, selection, previous, slots, random = Math.random, shown = []) {
  if (!slots || !selection || !Array.isArray(selection.chosen)) return null;
  const selected = selection.chosen.filter(safePath).sort((a,b) => b.length - a.length);
  const seen = new Set(), albums = new Map();
  for (const entry of entries) {
    const { path, folder } = entry ?? {};
    if (seen.has(path) || !safePath(path) || !safePath(folder)) continue;
    const album = selection.all === true ? folder
      : selected.find(s => folder === s || folder.startsWith(s + "/"));
    if (!album) continue;
    seen.add(path);
    if (!albums.has(album)) albums.set(album, []);
    albums.get(album).push(entry);
  }
  if (!albums.size) return null;
  const age = new Map(shown.map((path, i) => [path, i]));
  const fresh = new Map();
  for (const [name, list] of albums) {
    const left = list.filter(x => !age.has(x.path));
    if (left.length) fresh.set(name, left);
  }
  const old = [...albums.values()].flat().filter(x => age.has(x.path)).sort((x,y) => age.get(x.path) - age.get(y.path));
  const wanted = slots === 1 ? 3 : 5;
  let album, reserve;
  if (fresh.size) {
    const names = [...fresh.keys()].filter(name => fresh.size === 1 || name !== previous);
    album = names[Math.floor(random() * names.length)];
    reserve = shuffle(fresh.get(album), random);
    const others = shuffle([...fresh.keys()].filter(name => name !== album && name !== previous), random);
    if (fresh.has(previous) && previous !== album) others.push(previous);
    for (const name of others) {
      if (reserve.length >= wanted) break;
      reserve.push(...shuffle(fresh.get(name), random));
    }
    if (reserve.length < wanted) reserve.push(...old.slice(0, wanted - reserve.length));
  } else {
    reserve = old;
    album = [...albums].find(([, list]) => list.includes(reserve[0]))[0];
  }
  const groups = splitPhotos(reserve.length, slots).map(n => reserve.splice(0,n));
  return { album, groups, reserve };
}
