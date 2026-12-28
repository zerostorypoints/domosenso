import { boundaries, drawAlbum, localPath, validIndex } from "../core/ambient-album.js";
import { readIndex as fetchIndex } from "../widgets/photo-caption.js";

function selection(ctx, c) {
  if (!validIndex(c?.index) || !ctx.state(c.image).available) return null;
  const source = ctx.state(c.albums);
  if (!source.available) return null;
  const { all, chosen } = source.attrs;
  if (!Array.isArray(chosen) || chosen.some(x => typeof x !== "string" || !x)) return null;
  if (all !== undefined && typeof all !== "boolean") return null;
  const available = source.attrs.available;
  if (available !== undefined && (!Array.isArray(available) || available.some(x => typeof x !== "string"))) return null;
  return { all:all ?? chosen.length === 0, chosen, available };
}

// A batch never invokes the shared next/previous script. Stale loads only fill the index cache.
function preloadImage(url) {
  const image = document.createElement("img");
  image.src = url;
  return () => image.removeAttribute("src");
}

export function createBatch({ readIndex = fetchIndex, random = Math.random, refresh, preload = preloadImage }) {
  let prepared, cancelPreload;
  function prepare(key, view) {
    const url = key && picture(key,view+1)?.url;
    if (url === prepared) return;
    cancelPreload?.();
    prepared = url;
    cancelPreload = url ? preload(url) : null;
  }
  let generation = 0, pass, fingerprint, previous, active = false, draw, index;
  let cuts = [], ms, pending = false;
  const replaced = new Set();
  // The photos of the breaks, the newest last: as many as the setting keeps from coming again.
  let shown = [], again = 1000;
  function remember(entries) {
    const paths = new Set(entries.map(x => x.path));
    shown = [...shown.filter(x => !paths.has(x)), ...paths].slice(again ? -again : Infinity);
  }
  function clear() {
    prepare();
    generation++;
    pending = false;
    draw = null;
    replaced.clear();
  }
  function sync(ctx, id, ids) {
    const info = ids.filter(x => x !== "photos");
    cuts = boundaries(info);
    active = ctx.settings.rotate && ctx.settings.photo_mode === "interleaved" && ids.includes("photos") && !!cuts.length;
    const c = ctx.config.photos;
    const selected = active && selection(ctx,c);
    const key = JSON.stringify([c?.index,selected]);
    if (pass === id) {
      if (key !== fingerprint) clear();
      return active;
    }
    clear();
    pass = id;
    fingerprint = key;
    if (!selected) return active;
    index = c.index;
    const seconds = Number(ctx.state(c.seconds).value);
    ms = (seconds >= 3 && seconds <= 120 ? seconds : 10) * 1000;
    const repeat = Number(ctx.state(c.repeat).value);
    again = c.repeat && repeat >= 0 ? repeat : 1000;
    pending = true;
    const mine = generation;
    readIndex(index).then(entries => {
      if (mine !== generation) return;
      pending = false;
      const folders = selected.available && new Set(selected.available);
      const allowed = folders ? entries.filter(x => folders.has(x?.folder)) : entries;
      draw = drawAlbum(allowed, selected, previous, cuts.length, random, shown);
      if (draw) {
        previous = draw.album;
        remember(draw.groups.flat());
      }
      refresh();
    }, () => { if (mine === generation) pending = false; });
    return active;
  }
  function atBoundary() { if (pending) clear(); }

  function arrange(stops, current) {
    if (!active) return stops;
    const info = stops.filter(s => s.page !== "photos");
    if (info.findIndex(s => s.key === current) >= cuts[0]) atBoundary();
    const result = [];
    info.forEach((stop,i) => {
      result.push(stop);
      const n = cuts.indexOf(i+1);
      const group = draw?.groups[n];
      if (group?.length) result.push({key:"break-"+(n+1),page:"photos",dwellsMs:group.map(()=>ms), entries:group.slice()});
    });
    return result;
  }
  function picture(key, view) {
    const group = key === "break-2" ? 1 : 0;
    const entry = draw?.groups[group]?.[view];
    if (!entry) return null;
    return { entry, generation, group, view, url:localPath(index,entry.path) };
  }
  function failed(pic) {
    if (!pic || pic.generation !== generation) return;
    const group = draw?.groups[pic.group];
    if (group?.[pic.view] !== pic.entry) return;
    const replacement = !replaced.has(pic.entry) && draw.reserve.shift();
    if (replacement) {
      replaced.add(replacement);
      group[pic.view] = replacement;
      remember([replacement]);
    } else group.splice(pic.view,1);
    refresh();
  }
  return { sync, atBoundary, arrange, picture, prepare, failed, destroy:clear };
}
