// The photo card: the series' photo on screen, edge to edge in its card, with its caption (the
// event, the folder the photo is in, and its date when the folder name starts with one). The photo
// is content, not chrome: it never sits behind text or controls. It is shown whole, never cropped,
// over a blurred copy of itself (photo-fill.js).
//
//   opts: { image: image.<p>_photo, path?: input_text.<p>_photo ("<folders>/<file>") }
import { formatDate } from "../../lib/i18n.js";
import { attach, esc, pictureOf } from "./base.js";
import { FILL_CSS, fillHtml } from "./photo-fill.js";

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

const DATED = /^(\d{4})-(\d{2})-(\d{2})[\s_-]*(.*)$/;

// The caption of "<folders>/<file>": the photo's own folder, its leading date read off as a date.
export function captionOf(path) {
  const parts = String(path ?? "").split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const folder = parts[parts.length - 2];
  const m = folder.match(DATED);
  if (!m) return { title: folder, date: null };
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return { title: m[4] || folder, date: Number.isNaN(date.getTime()) ? null : date };
}

export function mount(host, ctx, opts = {}) {
  const root = attach(host, CSS);
  host.dataset.go = "photos";
  let src = null;

  function update(c) {
    ctx = c;
    const url = pictureOf(ctx, ctx.state(opts.image));
    const cap = opts.path ? captionOf(ctx.state(opts.path).value) : null;
    const date = cap?.date ? formatDate(ctx.hass, cap.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "";
    const caption = cap ? `<b>${esc(cap.title)}</b>${date ? `<span>${esc(date)}</span>` : ""}` : "";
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
    entities: [opts.image, opts.path].filter(Boolean),
  };
}
