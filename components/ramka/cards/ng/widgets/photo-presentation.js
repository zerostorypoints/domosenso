// One mounted caption per photo surface. Keep image sampling separate from metadata reads.
import { cameraLine } from "./photo-details.js";

export const photoHelpers = (ctx) => ["photo_title", "photo_date", "photo_exif", "photo_ink", "photo_vignette", "photo_shadow"]
  .map(k => ctx.config?.helpers?.[k]).filter(Boolean);

// Compare light and dark lettering against the average relative luminance of the shaded region.
export function darkText(pixels, shade = 0) {
  const linear = byte => {
    const x = byte * (1 - shade) / 255;
    return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
  };
  let total = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    total += .2126 * linear(pixels[i]) + .7152 * linear(pixels[i+1]) + .0722 * linear(pixels[i+2]);
  }
  return total > .19 * pixels.length / 4;
}

function sample(root, img, tile, vignette) {
  const width = root.clientWidth, height = root.clientHeight;
  if (!width || !height || !img?.complete || !img.naturalWidth) return [];
  const canvas = document.createElement("canvas");
  canvas.width = 48;
  canvas.height = 32;
  const g = canvas.getContext("2d", {willReadFrequently:true});
  if (!g) return [];
  // Reproduce the centre crop, including the dimmed margins around a contained photo.
  const draw = scale => {
    const w = scale * img.naturalWidth * canvas.width / width;
    const h = scale * img.naturalHeight * canvas.height / height;
    g.drawImage(img, (canvas.width - w)/2, (canvas.height - h)/2, w, h);
  };
  const x = width / img.naturalWidth, y = height / img.naturalHeight;
  if (tile) draw(Math.max(x,y));
  else {
    g.globalAlpha = Number(getComputedStyle(root).getPropertyValue("--photo-dim")) || .55;
    draw(1.3 * Math.max(x,y));
    g.globalAlpha = 1;
    draw(Math.min(x,y));
  }
  const opacity = vignette === "off" ? 0 : vignette === "subtle" ? .5 : 1;
  const region = (top, w, shade) => {
    const data = g.getImageData(0, top, w, 5).data;
    // Transparent pixels in the margins represent a dimmed background.
    for (let i = 0; i < data.length; i += 4) {
      for (let c = 0; c < 3; c++) data[i+c] *= data[i+3] / 255;
    }
    return darkText(data, opacity * shade);
  };
  return [region(27, 24, .22), region(0, 48, .16)];
}

export function photoCaption(root, { ambient = false, tile = false } = {}) {
  const camera = cameraLine();
  let mode, vignette, pending, observer;
  const ink = (caption, header) => {
    root.dataset.captionInk = caption ? "dark" : "light";
    if (ambient) root.dataset.headerInk = header ? "dark" : "light";
  };
  const schedule = () => {
    if (pending != null || mode !== "auto") return;
    // Let the image onload handler change the active layer before sampling it.
    pending = setTimeout(() => {
      pending = null;
      const image = root.querySelector(tile ? "img" : ".pf.on .pf-fg");
      try { ink(...sample(root, image, tile, vignette)); }
      catch { ink(false, false); } // Cross-origin canvas or unavailable pixel access.
    }, 0);
  };
  function stop() {
    clearTimeout(pending);
    pending = null;
    observer?.disconnect();
    observer = null;
    root.removeEventListener?.("load", schedule, true);
    root.removeEventListener?.("error", schedule, true);
  }
  return {
    show(ctx, cap, source) {
      const s = ctx.settings ?? {};
      root.querySelector("b").textContent = s.photo_title === "off" ? "" : cap?.title ?? "";
      root.querySelector("span").textContent = s.photo_date === "off" ? "" : cap?.date ?? "";
      camera.show(root.querySelector(".photo-camera"), ctx, source);
      const next = s.photo_ink ?? "light";
      if (mode === next && vignette === s.photo_vignette) return;
      stop();
      mode = next;
      vignette = s.photo_vignette;
      ink(mode === "dark", mode === "dark");
      if (mode !== "auto") return;
      root.addEventListener("load", schedule, true);
      root.addEventListener("error", schedule, true);
      if (typeof ResizeObserver === "function") {
        observer = new ResizeObserver(schedule);
        observer.observe(root);
      }
      schedule();
    },
    destroy() { stop(); camera.destroy(); },
  };
}
