// The photo card: the series' photo on screen, edge to edge in its card, with its caption (the
// event, the folder the photo is in, and its date when the folder name starts with one). The photo
// is content, not chrome: it never sits behind text or controls. It fills the card (cropped, as the
// classic Ramka did): a small card with a whole photo scaled into it looks poor. Only the full-screen
// views (Photos, Ambient's photo screen) show it whole over a blurred copy (photo-fill.js).
//
// The photo fits the card's shape: a tall card shows portrait photos, a wide card landscape ones. It
// is the first photo of the series at or after the one on screen whose shape (from its width and
// height in the index file) matches; none matches: the one on screen. Another series photo is
// loaded straight from the photo folder (the index file's folder under /local); the one on screen
// through the image entity. The caption follows the photo shown.
//
//   opts: { image: image.<p>_photo, path?: input_text.<p>_photo ("<folders>/<file>"),
//           series?: sensor.<p>_photo_series (default: from image), shape?: "tall" | "wide"
//           (default: the card's own size), index?, caption_levels? }  (the index file and the levels helper default to the photos
//           config's, so the caption follows the Photos page: widgets/photo-caption.js)
import { attach, esc, pictureOf } from "./base.js";
import { captionFor, captionOf, loadIndex, photoEntry } from "./photo-caption.js";

import { cameraLine, CAMERA_CSS } from "./photo-details.js";

const CSS = `
${CAMERA_CSS}
:host { padding: 0; }
img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; border-radius: var(--r-card); }
.shade { position: absolute; inset: 0; border-radius: var(--r-card);
  background: var(--cap-shade); }
.empty { position: absolute; inset: 0; display: grid; place-items: center; background: var(--chip); color: var(--faint); font-size: var(--v-s); font-weight: 300; }
.cap { position: absolute; z-index: 1; text-shadow: var(--cap-glow); left: 22px; right: 22px; bottom: 20px; color: var(--on-photo); min-width: 0; }
.cap b { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; font-size: var(--t-cap-title); line-height: 1.12; font-weight: 500; letter-spacing: -0.02em; }
.cap span { text-shadow: var(--photo-small-shadow, var(--cap-glow)); display: block; font-size: var(--t-cap-date); margin-top: 6px; opacity: .88; }
.cap b:empty, .cap span:empty { display: none; }
`;

export { captionOf };

// The photos of the series from the one on screen on, whose shape is the card's.
export function pickPhoto(series, indexUrl, shape) {
  const photos = Array.isArray(series?.attrs?.photos) ? series.attrs.photos : [];
  const from = Math.max(0, Number(series?.attrs?.index) || 0);
  for (let i = from; i < photos.length; i++) {
    const e = photoEntry(indexUrl, photos[i]);
    if (e?.width && e?.height && (e.height > e.width ? "tall" : "wide") === shape) return { path: photos[i], current: i === from };
  }
  return null;
}

const photoUrl = (ctx, indexUrl, path) => {
  const dir = String(indexUrl).replace(/[^/]*$/, "");
  const url = dir + path.split("/").map(encodeURIComponent).join("/");
  return typeof ctx.hass?.hassUrl === "function" ? ctx.hass.hassUrl(url) : url;
};

export function mount(host, ctx, opts = {}) {
  const root = attach(host, CSS);
  if (opts.local) host.dataset.localPhoto = "";
  else host.dataset.go = "photos";
  const details = cameraLine();
  const caption = '<div class="cap"><b></b><span></span><small class="photo-camera"></small></div>';
  function label(cap, source) {
    root.querySelector("b").textContent = cap?.title ?? "";
    root.querySelector("span").textContent = cap?.date ?? "";
    details.show(root.querySelector(".photo-camera"), ctx, source);
  }
  let src = null;
  const capCfg = (c) => ({ path: opts.path, index: opts.index ?? c.config?.photos?.index, caption_levels: opts.caption_levels ?? c.config?.photos?.caption_levels });

  const seriesId = opts.series ?? opts.image?.replace(/^image\.(.*)_photo$/, "sensor.$1_photo_series");
  const shapeOf = () => {
    if (opts.shape) return opts.shape;
    const r = host.getBoundingClientRect?.();
    return r?.width && r?.height ? (r.height > r.width ? "tall" : "wide") : null;
  };

  function update(c) {
    ctx = c;
    if (opts.local) {
      const { entry, url } = opts.local;
      const cap = captionFor(ctx, capCfg(ctx), entry);
      if (src !== url) {
        src = url;
        root.innerHTML = `<img alt=""><div class="shade"></div>${caption}`;
        const img = root.querySelector("img");
        img.onerror = () => opts.failed(opts.local);
        img.src = url;
      }
      label(cap, { entry, url, index: capCfg(ctx).index });
      return;
    }
    let url = pictureOf(ctx, ctx.state(opts.image));
    let shown = opts.path ? ctx.state(opts.path).value : null;
    const idxUrl = capCfg(ctx).index;
    const pick = url && seriesId && idxUrl && shapeOf() ? pickPhoto(ctx.state(seriesId), idxUrl, shapeOf()) : null;
    if (pick && !pick.current) {
      url = photoUrl(ctx, idxUrl, pick.path);
      shown = pick.path;
    }
    const cap = shown ? captionFor(Object.assign(Object.create(ctx), { state: (id) => (id === "__shown" ? { value: shown } : ctx.state(id)) }), { ...capCfg(ctx), path: "__shown" }) : null;
    if (opts.path || seriesId) loadIndex(idxUrl, () => update(ctx), opts.path ? ctx.state(opts.path).value : undefined);
    if (!url) {
      src = null;
      root.innerHTML = `<div class="empty">—</div>`;
      return;
    }
    if (url !== src || !root.querySelector("img")) {
      src = url;
      root.innerHTML = `<img alt="" src="${esc(url)}"><div class="shade"></div>${caption}`;
    }
    label(cap, { entry: photoEntry(idxUrl, shown), index: idxUrl, url });
  }

  update(ctx);
  return {
    update,
    destroy() { details.destroy(); const img = root.querySelector("img"); if (img) img.onerror = null; root.remove(); },
    entities: [opts.image, opts.path, ctx.config?.helpers?.photo_exif, opts.path && capCfg(ctx).caption_levels].filter(Boolean),
  };
}
