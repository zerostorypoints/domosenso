// Ambient's Photos screen (`ambient-photos`, the rotation's `photos`): the photo full screen and whole
// (object-fit: contain) over a blurred, dimmed copy of itself filling the frame (widgets/photo-fill.js).
// The screen bleeds (`bleed`): it lies under the whole stage, and the app turns Ambient's header into a
// light overlay with a scrim at the top (clock, weather, pill, Controls; no title). The caption (the
// event and the date) is small, bottom left; there are no buttons. A sideways swipe steps the series
// as on the Photos page (script.<p>_ng_photo_step); a tap returns to Dashboard Home in both photo modes.
import { registerPage } from "../shell/pages.js";
import { pictureOf } from "../widgets/base.js";
import { FILL_CSS, fillHtml, setFill } from "../widgets/photo-fill.js";
import { captionFor, loadIndex, photoEntry } from "../widgets/photo-caption.js";
import { PHOTOS, stepPhoto } from "./photos.js";

import { cameraLine, CAMERA_CSS } from "../widgets/photo-details.js";

const CSS = `
${CAMERA_CSS}
.aph { position: absolute; inset: 0; z-index: 0; overflow: hidden; background: var(--card-tone); color: var(--on-photo); cursor: pointer; }
${FILL_CSS}
.aph .pf { opacity: 0; transition: opacity 1.2s ease; }
.aph .pf.on { opacity: 1; }
.aph-shade { position: absolute; inset: 0; background: var(--cap-shade); pointer-events: none; }
/* The caption stands on the page's edges (the mode's inset), as the header above it does. */
.aph-cap { position: absolute; z-index: 1; text-shadow: var(--cap-glow); left: var(--page-edge); bottom: var(--page-edge); right: 30%; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.aph-cap b { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; font-size: var(--t-cap-title); line-height: 1.12; font-weight: 500; letter-spacing: -0.02em; }
.aph-cap span { text-shadow: var(--photo-small-shadow, var(--cap-glow)); font-size: var(--t-cap-date); opacity: .88; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aph-cap:empty, .aph-cap b:empty, .aph-cap span:empty { display: none; }
`;

let LIVE = null;

export const AMBIENT_PHOTOS = {
  bleed: true,
  available: PHOTOS.available,
  // The header lies on the photo: the clock and the weather, no title over it.
  title: () => "",
  views: PHOTOS.views,
  step(dir) { LIVE?.step(dir); },
  mount(host, ctx, { local, batch, pass } = {}) {
    const c = ctx.config?.photos ?? {};
    const details = cameraLine();
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "aph";
    if (local) root.dataset.localPhoto = "";
    root.dataset.go = "home";
    root.innerHTML = `${fillHtml(null)}${fillHtml(null)}<div class="aph-shade"></div><div class="aph-cap"><b></b><span></span><small class="photo-camera"></small></div>`;
    host.append(style, root);
    const layers = [...root.querySelectorAll(".pf")];
    const fg = (layer) => layer.querySelector(".pf-fg");
    if (local) {
      const image = fg(layers[0]);
      // Slow media must not consume the reading time or stall the rotation indefinitely.
      const finish = pass.waitForPhoto(() => batch.failed(local));
      image.onload = () => finish();
      image.onerror = () => finish(true);
      layers[0].classList.add("on");
      setFill(layers[0], local.url);
      function caption(next) {
        const cap = captionFor(next, c, local.entry);
        details.show(root.querySelector(".photo-camera"), next, { entry: local.entry, index: c.index, url: local.url });
        root.querySelector("b").textContent = cap?.title ?? "";
        root.querySelector("span").textContent = cap?.date ?? "";
      }
      caption(ctx);
      return { update: caption, entities:[c.caption_levels].filter(Boolean),
        destroy() { details.destroy(); image.onload = image.onerror = null; finish(); host.replaceChildren(); } };
    }
    let front = 0, shownUrl = null;
    const live = { step: (dir) => stepPhoto(ctx, dir) };
    LIVE = live;

    // Two layers cross-fade: the next photo loads in the one behind.
    function show(url) {
      if (url === shownUrl) return;
      shownUrl = url;
      if (!url) { for (const l of layers) l.classList.remove("on"); return; }
      const back = layers[1 - front], cur = layers[front];
      if (!cur.classList.contains("on") && !fg(cur).getAttribute("src")) { setFill(cur, url); cur.classList.add("on"); return; }
      fg(back).onload = () => { back.classList.add("on"); cur.classList.remove("on"); front = 1 - front; };
      setFill(back, url);
    }

    function update(c2) {
      ctx = c2;
      const url = c.image ? pictureOf(ctx, ctx.state(c.image)) : null;
      show(url);
      const entry = url && c.path && photoEntry(c.index, ctx.state(c.path).value);
      details.show(root.querySelector(".photo-camera"), ctx, { entry, index: c.index, url });
      const cap = captionFor(ctx, c);
      root.querySelector(".aph-cap b").textContent = cap?.title ?? "";
      root.querySelector(".aph-cap span").textContent = cap?.date ?? "";
    }

    loadIndex(c.index, () => update(ctx), c.path && ctx.state(c.path).value);
    update(ctx);
    return {
      step: live.step,
      update(c2) { update(c2); loadIndex(c.index, () => update(ctx), c.path && ctx.state(c.path).value); },
      destroy() { details.destroy(); if (LIVE === live) LIVE = null; host.replaceChildren(); },
      entities: [c.image, c.path, c.series, c.caption_levels, ctx.config?.helpers?.photo_exif].filter(Boolean),
    };
  },
};

registerPage("ambient-photos", AMBIENT_PHOTOS);
