// The photo card: the series' photo on screen, edge to edge in its card, with its caption (the
// event, the folder the photo is in, and its date when the folder name starts with one). The photo
// is content, not chrome: it never sits behind text or controls. It is shown whole, never cropped,
// over a blurred copy of itself (photo-fill.js).
//
//   opts: { image: image.<p>_photo, path?: input_text.<p>_photo ("<folders>/<file>"),
//           index?, caption_levels? }  (the index file and the levels helper default to the photos
//           config's, so the caption follows the Photos page: widgets/photo-caption.js)
import { attach, esc, pictureOf } from "./base.js";
import { FILL_CSS, fillHtml } from "./photo-fill.js";
import { captionFor, captionOf, loadIndex } from "./photo-caption.js";

const CSS = `
:host { padding: 0; }
${FILL_CSS}
.pf { border-radius: var(--r-card); }
.shade { position: absolute; inset: 0; border-radius: var(--r-card);
  background: linear-gradient(0deg, var(--scrim), transparent 40%); }
.empty { position: absolute; inset: 0; display: grid; place-items: center; background: var(--chip); color: var(--faint); font-size: var(--v-s); font-weight: 300; }
.cap { position: absolute; z-index: 1; left: 22px; right: 22px; bottom: 20px; color: var(--on-photo); min-width: 0; }
.cap b { display: block; font-size: calc(var(--v-xs) + 4px); font-weight: 500; letter-spacing: -0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cap span { display: block; font-size: var(--t-body); margin-top: 4px; opacity: .8; }
.cap:empty { display: none; }
`;

export { captionOf };

export function mount(host, ctx, opts = {}) {
  const root = attach(host, CSS);
  host.dataset.go = "photos";
  let src = null;
  const capCfg = (c) => ({ path: opts.path, index: opts.index ?? c.config?.photos?.index, caption_levels: opts.caption_levels ?? c.config?.photos?.caption_levels });

  function update(c) {
    ctx = c;
    const url = pictureOf(ctx, ctx.state(opts.image));
    const cap = opts.path ? captionFor(ctx, capCfg(ctx)) : null;
    const caption = cap ? `<b>${esc(cap.title)}</b>${cap.date ? `<span>${esc(cap.date)}</span>` : ""}` : "";
    if (opts.path) loadIndex(capCfg(ctx).index, () => update(ctx), ctx.state(opts.path).value);
    if (!url) {
      src = null;
      root.innerHTML = `<div class="empty">—</div>`;
      return;
    }
    if (url !== src || !root.querySelector("img")) {
      src = url;
      root.innerHTML = `${fillHtml(url)}<div class="shade"></div><div class="cap"></div>`;
    }
    root.querySelector(".cap").innerHTML = caption;
  }

  update(ctx);
  return {
    update,
    destroy() { root.remove(); },
    entities: [opts.image, opts.path, opts.path && capCfg(ctx).caption_levels].filter(Boolean),
  };
}
