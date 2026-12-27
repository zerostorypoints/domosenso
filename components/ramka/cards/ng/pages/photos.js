// The Photos page (`photos`): the series' photo fills the page, its caption (the event or folders
// named by the caption levels, and the date) and the series' dots on its shade bottom left, and two
// round buttons bottom right: *Stay here* (stops the screen's rotation) and *Next event* (a new
// series, its first photo). The albums are chosen on the Ramka settings dashboard, not here. There
// is no "coming up" list: nothing in the config names the next events.
//
// Today's behaviour is reused: image.<p>_photo shows the photo (cross-fading as the classic
// photo-frame-card does), input_text.<p>_photo names it, sensor.<p>_photo_series holds the series
// (`photos`, `index`), the index file gives the event and date, the caption levels helper says how
// many folders the caption names. A step (a swipe left or right, here and on Ambient's photos) runs
// script.<p>_ng_photo_step, which moves the series' index (event <p>_photo_series) and the photo with
// it, with no wrap: past the last photo the series is over and script.<p>_photo_show starts a new one,
// as the classic loop does. The pace is Home Assistant's (automation <p>_ng_photo_tick, every
// input_number.<p>_photo_s): no card steps photos on a timer, or each screen would step the one series.
//
// Registered only with an image source in the card config.
import { registerPage } from "../shell/pages.js";
import { pictureOf } from "../widgets/base.js";
import { formatDate } from "../../lib/i18n.js";
import { captionFor as captionOfPhoto, loadIndex as loadCaptionIndex, clearIndexes, captionFolders, photoEntry } from "../widgets/photo-caption.js";
import { FILL_CSS, fillHtml, setFill } from "../widgets/photo-fill.js";

// The photo fills the page, whole (never cropped) over a blurred copy of itself; the caption and the series' dots lie on its shade bottom left, the two
// round buttons bottom right; portrait the same. Every element toggled by `hidden` here also sets a
// display, so `[hidden]` must win over it, or the empty placeholder would cover the photo.
import { cameraLine, CAMERA_CSS } from "../widgets/photo-details.js";

const CSS = `
${CAMERA_CSS}
[hidden] { display: none !important; }
.ph { position: relative; height: 100%; min-height: 0; min-width: 0; border-radius: var(--r-card); overflow: hidden; background: var(--card-tone); color: var(--on-photo); }
${FILL_CSS}
.ph .pf { opacity: 0; transition: opacity 1.2s ease; }
.ph .pf.on { opacity: 1; }
.ph .shade { position: absolute; inset: 0; background: var(--cap-shade); pointer-events: none; }
.ph-empty { position: absolute; inset: 0; display: grid; place-items: center; background: var(--chip); color: var(--faint); font-size: var(--v-s); font-weight: 300; }
.ph-cap { position: absolute; z-index: 1; text-shadow: var(--cap-glow); left: 24px; bottom: 22px; right: 160px; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.ph-cap b { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; font-size: var(--t-dph-title); line-height: 1.12; font-weight: 500; letter-spacing: -0.02em; }
.ph-cap span { text-shadow: var(--photo-small-shadow, var(--cap-glow)); display: block; font-size: var(--t-dph-date); opacity: .88; }
.ph-dots { display: flex; gap: 6px; align-items: center; margin-top: 10px; }
.ph-dots:empty { display: none; }
.ph-dots i { width: 8px; height: 8px; border-radius: 50%; background: var(--on-photo); opacity: .4; }
.ph-dots i.on { width: 26px; border-radius: 4px; opacity: 1; }
.ph-acts { position: absolute; z-index: 1; right: 22px; bottom: 22px; display: flex; gap: 12px; }
.ph-acts button { width: 52px; height: 52px; border-radius: 50%; border: 0; padding: 0; display: grid; place-items: center; cursor: pointer;
  background: var(--scrim); color: var(--on-photo); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); -webkit-tap-highlight-color: transparent; }
.ph-acts button[aria-pressed="true"] { background: var(--tungsten); color: var(--bg); }
.ph-acts button[disabled] { cursor: default; opacity: .45; }
.ph-acts svg.i { width: 22px; height: 22px; }
svg.i { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; flex: none; }
`;

const PAUSE = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>';
const NEXT = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l9 7-9 7zM19 5v14"/></svg>';

const cfgOf = (ctx) => ctx.config?.photos ?? null;
const seriesOf = (ctx) => {
  const s = cfgOf(ctx)?.series ? ctx.state(cfgOf(ctx).series) : null;
  const photos = Array.isArray(s?.attrs?.photos) ? s.attrs.photos : [];
  const index = Number(s?.attrs?.index);
  return { photos, index: Number.isFinite(index) ? index : 0 };
};
// The photo's place in the series: its index while the series holds the path on screen, else the series' own.
export function positionOf(ctx) {
  const { photos, index } = seriesOf(ctx);
  const path = cfgOf(ctx)?.path ? ctx.state(cfgOf(ctx).path).value : null;
  const at = path ? photos.indexOf(path) : -1;
  return { count: photos.length, at: at >= 0 ? at : index < photos.length ? index : -1 };
}

// The caption and its index file are the shared module's (widgets/photo-caption.js).
export { clearIndexes, captionFolders };
export const loadIndex = (url, done, path) => loadCaptionIndex(url, done, path);
export const captionFor = (ctx) => captionOfPhoto(ctx, cfgOf(ctx));

// A preview card (config.preview) binds the real screen's helpers: it calls no script, which would move the tablet.
const call = (ctx, domain, service, data) => ctx.config?.preview ? undefined : ctx.hass?.callService?.(domain, service, data);

// One step through the series (dir 1 or -1): script.<p>_ng_photo_step moves the series' index and
// the photo with it, and starts a new series in photo_show when it is over or empty, as the classic
// step does. A script, not the event itself: firing an event is for admins, and the kiosk user is not one.
export async function stepPhoto(ctx, dir) {
  const prefix = ctx.config?.prefix;
  if (!cfgOf(ctx) || !prefix) return;
  await call(ctx, "script", `${prefix}_ng_photo_step`, { dir: dir < 0 ? -1 : 1 });
}

// *Next event*: the next album and event as a new series, then its first photo.
export async function nextEvent(ctx) {
  const prefix = ctx.config?.prefix;
  if (!prefix) return;
  await call(ctx, "script", `${prefix}_photo_series_new`);
  await call(ctx, "script", `${prefix}_photo_show`);
}

export function sentence(ctx) {
  const cap = captionFor(ctx);
  if (!cap) return "";
  const { count, at } = positionOf(ctx);
  return count > 1 && at >= 0 ? ctx.t("ng.photos.sentence", { event: cap.title, n: at + 1, count }) : cap.title;
}

export const PHOTOS = {
  title: (ctx) => ctx.t("ng.rail.photos"),
  sentence,
  available: (ctx) => !!cfgOf(ctx)?.image,
  // The photos of the series; a sideways swipe steps them.
  views: (ctx) => Math.max(1, seriesOf(ctx).photos.length),
  step(dir) { LIVE?.step(dir); },
  mount(host, ctx) {
    const c = cfgOf(ctx);
    const details = cameraLine();
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "ph";
    root.innerHTML = `${fillHtml(null)}${fillHtml(null)}<div class="shade"></div><div class="ph-empty" hidden>—</div>
      <div class="ph-cap"><b data-ev></b><span data-date></span><small class="photo-camera"></small><div class="ph-dots" aria-hidden="true"></div></div>
      <div class="ph-acts"><button type="button" data-do="stay" aria-pressed="false">${PAUSE}</button>
        <button type="button" data-do="next">${NEXT}</button></div>`;
    host.append(style, root);
    const $ = (s) => root.querySelector(s);
    // Two layers cross-fade: the next photo loads in the one behind.
    const imgs = [...root.querySelectorAll(".pf")];
    let front = 0, shownUrl = null;

    const live = { step: (dir) => stepPhoto(ctx, dir) };
    LIVE = live;

    function show(url) {
      $(".ph-empty").hidden = !!url;
      $(".shade").hidden = !url;
      if (url === shownUrl) return;
      shownUrl = url;
      if (!url) { for (const i of imgs) i.classList.remove("on"); return; }
      const back = imgs[1 - front], cur = imgs[front];
      const fg = (layer) => layer.querySelector(".pf-fg");
      if (!cur.classList.contains("on") && !fg(cur).getAttribute("src")) { setFill(cur, url); cur.classList.add("on"); return; }
      fg(back).onload = () => { back.classList.add("on"); cur.classList.remove("on"); front = 1 - front; };
      setFill(back, url);
    }

    function update(c2) {
      ctx = c2;
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      const url = c.image ? pictureOf(ctx, ctx.state(c.image)) : null;
      show(url);
      const entry = url && c.path && photoEntry(c.index, ctx.state(c.path).value);
      details.show(root.querySelector(".photo-camera"), ctx, { entry, index: c.index, url });
      const cap = captionFor(ctx);
      $("[data-ev]").textContent = cap?.title ?? "";
      $("[data-date]").textContent = cap?.date ?? "";
      const { count, at } = positionOf(ctx);
      $(".ph-dots").innerHTML = count > 1 ? Array.from({ length: Math.min(count, 12) }, (_, i) => `<i${i === at ? ' class="on"' : ""}></i>`).join("") : "";
      for (const b of root.querySelectorAll("[data-do]")) {
        const label = ctx.t(`ng.photos.${b.dataset.do}`);
        b.title = label;
        b.setAttribute("aria-label", label);
      }
      const stay = $("[data-do=stay]");
      const rotating = !!ctx.settings?.rotate;
      stay.setAttribute("aria-pressed", String(!rotating && ctx.ui === "ambient"));
      stay.disabled = !ctx.setOption || !ctx.config?.helpers?.rotate;
      $("[data-do=next]").disabled = !ctx.config?.prefix;
    }

    root.addEventListener("click", (e) => {
      const b = e.target.closest?.("[data-do]");
      if (!b || b.disabled) return;
      if (b.dataset.do === "next") nextEvent(ctx);
      else if (b.dataset.do === "stay") ctx.setOption?.("rotate", !(ctx.settings?.rotate));
    });

    loadIndex(c.index, () => update(ctx));
    update(ctx);
    return {
      update(c2) { update(c2); loadIndex(c.index, () => update(ctx)); },
      destroy() { details.destroy(); if (LIVE === live) LIVE = null; host.replaceChildren(); },
      entities: [c.image, c.path, c.series, c.caption_levels, ctx.config?.helpers?.photo_exif, ctx.config?.helpers?.rotate].filter(Boolean),
    };
  },
};

let LIVE = null;

registerPage("photos", PHOTOS);
