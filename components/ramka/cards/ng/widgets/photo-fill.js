// A photo shown whole: the photo itself (object-fit: contain) over a blurred, dimmed copy of itself
// that fills the frame, so a portrait photo in a landscape frame (or the other way) is never cropped
// and never sits in black bars. Shared by the photo card, the Photos page and Ambient's photo screen.
//
//   fillHtml(url, cls?)  a layer <div class="pf"> with the copy (pf-bg, aria-hidden) and the photo (pf-fg)
//   setFill(layer, url)  points both images of a layer at url
//   FILL_CSS             the layer's rules; the frame is the nearest positioned ancestor
import { esc } from "./base.js";

export const FILL_CSS = `
.pf { position: absolute; inset: 0; overflow: hidden; }
.pf img { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.pf-bg { object-fit: cover; filter: blur(var(--photo-blur)) brightness(var(--photo-dim)); transform: scale(1.15); }
.pf-fg { object-fit: contain; }
`;

export const fillHtml = (url, cls = "") =>
  `<div class="pf${cls ? ` ${cls}` : ""}"><img class="pf-bg" alt="" aria-hidden="true"${url ? ` src="${esc(url)}"` : ""}><img class="pf-fg" alt=""${url ? ` src="${esc(url)}"` : ""}></div>`;

export function setFill(layer, url) {
  for (const img of layer.querySelectorAll("img")) img.src = url;
}
