// Display strings follow ramka_index.py. No GPS, serials, maker notes or raw metadata.
const LIMIT = 256 * 1024;
const FIELDS = ["camera", "lens", "focal", "aperture", "exposure", "iso"];
export function cameraText(entry) {
  return FIELDS.map(key => typeof entry?.[key] === "string" ? entry[key].trim().slice(0, 120) : "")
    .filter(Boolean).join(" · ");
}

// APP1 is its own bounds-checked view. Read only IFD0 and the camera subdirectory,
// never follow arbitrary chains of offsets or allocate buffers from tag counts.
function tiffCamera(t) {
  const le = t.getUint16(0) === 0x4949;
  const u16 = p => t.getUint16(p, le), u32 = p => t.getUint32(p, le);
  if ((!le && u16(0) !== 0x4d4d) || u16(2) !== 42) return "";
  const tags = {};
  function directory(offset, wanted) {
    const n = Math.min(256, u16(offset));
    for (let i=0; i<n; i++) {
      const p = offset + 2 + i*12, id = u16(p);
      if (!wanted.includes(id)) continue;
      const type = u16(p+2), count = u32(p+4), value = u32(p+8);
      if (type === 2 && count && count <= 120) {
        const start = count <= 4 ? p+8 : value;
        if (start + count > t.byteLength) continue;
        const bytes = new Uint8Array(t.buffer, t.byteOffset + start, count);
        tags[id] = new TextDecoder().decode(bytes).split("\0")[0].trim();
      } else if (type === 3 && count === 1) tags[id] = u16(p+8);
      else if (type === 4 && count === 1) tags[id] = value;
      else if (type === 5 && count === 1 && u32(value+4)) tags[id] = u32(value)/u32(value+4);
    }
  }
  directory(u32(4), [271, 272, 34665]);
  if (Number.isInteger(tags[34665])) directory(tags[34665], [42036, 37386, 33437, 33434, 34855]);
  const fmt = n => Math.round(n*10)/10;
  const time = tags[33434];
  return cameraText({
    camera: tags[272] || tags[271], lens: tags[42036],
    focal: tags[37386] && fmt(tags[37386]) + " mm",
    aperture: tags[33437] && "f/" + fmt(tags[33437]),
    exposure: time && (time < .5 ? "1/" + Math.round(1/time) : fmt(time)) + " s",
    iso: tags[34855] && "ISO " + tags[34855],
  });
}

export function jpegCamera(buffer) {
  try {
    const d = new DataView(buffer);
    if (d.getUint16(0) !== 0xffd8) return "";
    for (let p=2; p+10<=Math.min(d.byteLength,LIMIT);) {
      const marker = d.getUint16(p), size = d.getUint16(p+2);
      if (marker === 0xffda || marker === 0xffd9 || size < 2 || p+2+size > Math.min(d.byteLength,LIMIT)) break;
      if (marker === 0xffe1 && size >= 16 && d.getUint32(p+4) === 0x45786966 && !d.getUint16(p+8)) {
        return tiffCamera(new DataView(buffer, p+10, size-8));
      }
      p += 2+size;
    }
  } catch { /* Corrupt or truncated EXIF leaves the normal caption intact. */ }
  return "";
}

async function directCamera(source, signal) {
  if (typeof source !== "string") return jpegCamera(await source.slice(0, LIMIT).arrayBuffer());
  const url = new URL(source, location.href);
  if (!/^https?:$/.test(url.protocol) || url.origin !== location.origin || !/^\/(media|local|api\/image_proxy)\//.test(url.pathname)) return "";
  const response = await fetch(url, { signal, mode:"same-origin", redirect:"error", headers:{Range:"bytes=0-"+(LIMIT-1)} });
  if (!response.ok || !response.body) return "";
  // A media server may ignore Range. Do not buffer the whole file.
  const reader = response.body.getReader(), out = new Uint8Array(LIMIT);
  let length = 0;
  try {
    while (length < LIMIT) {
      const { done, value } = await reader.read();
      if (done) break;
      const part = value.subarray(0, LIMIT-length);
      out.set(part, length);
      length += part.length;
    }
  } finally { await reader.cancel(); }
  return jpegCamera(out.buffer.slice(0,length));
}

// One instance per mounted caption. An index is authoritative even while loading:
// the series can contain resized copies stripped of their original metadata.
export function cameraLine() {
  let active, target, request, disposed = false;
  return {
    show(el, ctx, { entry, index, url, blob }) {
      if (disposed) return;
      const enabled = ctx.settings?.photo_exif === "on";
      const source = enabled && !entry && !index && (blob || url);
      if (source && source === active && target === el) return;
      request?.abort();
      target = el;
      active = source;
      el.textContent = enabled ? cameraText(entry) : "";
      if (!source) return;
      request = new AbortController();
      const { signal } = request;
      directCamera(source, signal).then(text => {
        if (!signal.aborted) el.textContent = text;
      }).catch(() => { /* Displaying the photo never depends on EXIF. */ });
    },
    destroy() { disposed = true; request?.abort(); target = active = null; },
  };
}

export const CAMERA_CSS = `
[data-caption-ink="dark"] :is(.aph-cap, .ph-cap, .cap) {
  color: var(--photo-dark); --cap-glow: var(--photo-halo); --photo-small-shadow: var(--photo-dark-shadow, var(--cap-glow));
}
.photo-camera { text-shadow: var(--photo-small-shadow, var(--cap-glow)); display: block; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  font-size: var(--t-photo-camera); line-height: 1.35; font-weight: 500; }
.photo-camera:empty { display: none; }
`;
