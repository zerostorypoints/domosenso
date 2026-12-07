// The Photos page (`photos`), as the v13 Dashboard's Photos: the series' photo large with its caption
// (the event or folders named by the caption levels, and the date) and the series' dots; beside it
// the albums and two buttons: *Next event* (a new series, its first photo) and *Stay here* (stops the
// screen's rotation). There is no "coming up" list: nothing in the config names the next events.
//
// Today's behaviour is reused: image.<p>_photo shows the photo (cross-fading as the classic
// photo-frame-card does), input_text.<p>_photo names it, sensor.<p>_photo_series holds the series
// (`photos`, `index`), the index file gives the event and date, the caption levels helper says how
// many folders the caption names. A step (a swipe left or right, here and in Ambient's rotation) moves
// the series' index (event <p>_photo_series) and the photo with it; a series that is over or empty is
// started by script.<p>_photo_show, as the classic loop does.
//
// Registered only with an image source in the card config.
import { registerPage } from "../shell/pages.js";
import { esc, pictureOf } from "../widgets/base.js";
import { formatDate } from "../../lib/i18n.js";
import { captionOf } from "../widgets/photo-card.js";

const CSS = `
.ph { display: grid; grid-template-columns: minmax(0, 1fr) 296px; gap: var(--gap); height: 100%; min-height: 0; }
.ph[data-orient="portrait"] { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
.ph-frame, .ph-side { position: relative; min-width: 0; min-height: 0; border-radius: var(--r-card); background: var(--card-bg); box-shadow: var(--shadow-card); color: var(--text); overflow: hidden; }
.ph-frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity 1.2s ease; }
.ph-frame img.on { opacity: 1; }
.ph-frame .shade { position: absolute; inset: 0; background: linear-gradient(0deg, var(--scrim), transparent 40%); }
.ph-empty { position: absolute; inset: 0; display: grid; place-items: center; background: var(--chip); color: var(--faint); font-size: var(--v-s); font-weight: 300; }
.ph-cap { position: absolute; z-index: 1; left: 22px; right: 22px; bottom: 20px; display: flex; align-items: flex-end; gap: 16px; color: var(--on-photo); }
.ph-cap > div:first-child { min-width: 0; }
.ph-cap b { display: block; font-size: calc(var(--v-xs) + 4px); font-weight: 500; letter-spacing: -0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ph-cap span { display: block; font-size: var(--t-body); margin-top: 4px; opacity: .8; }
.ph-cap:empty { display: none; }
.ph-dots { margin-left: auto; display: flex; gap: 6px; align-items: center; padding-bottom: 6px; }
.ph-dots i { width: 8px; height: 8px; border-radius: 50%; background: var(--on-photo); opacity: .4; }
.ph-dots i.on { width: 26px; border-radius: 4px; opacity: 1; }
.ph-side { display: flex; flex-direction: column; padding: 18px 20px; font-family: var(--font); }
.ph-side .ct { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
.ph-side .ct b { font-size: var(--t-title); font-weight: 600; white-space: nowrap; }
.ph-side .ct span { font-size: var(--t-sub); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.ph-albums { margin-top: 10px; overflow: hidden; min-height: 0; }
.ph-albums div { padding: 11px 0; border-top: 1px solid var(--line); font-size: var(--t-body); font-weight: 500; overflow-wrap: anywhere; }
.ph-acts { margin-top: auto; display: flex; gap: 10px; padding-top: 12px; }
.ph-acts button { flex: 1; font: inherit; color: var(--text); border: 0; border-radius: var(--r-ctl); background: var(--chip); padding: 12px 0; font-size: var(--t-body);
  cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; -webkit-tap-highlight-color: transparent; }
.ph-acts button[aria-pressed="true"] { background: var(--tungsten); color: var(--bg); }
.ph-acts button[disabled] { cursor: default; opacity: .45; }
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

// The last `levels` folders of a photo's folder path, outermost first; "all" is the whole path.
export function captionFolders(folder, levels) {
  const parts = String(folder || "").split("/").filter(Boolean);
  const n = levels === "all" ? parts.length : Math.max(1, parseInt(levels, 10) || 1);
  return parts.slice(-n).join(" › ");
}

// The index file {photos: [{path, event, date, folder}]} per URL, fetched once and again after 5 minutes.
const INDEXES = new Map();
export const clearIndexes = () => INDEXES.clear();
async function loadIndex(url, done) {
  if (!url || typeof fetch !== "function") return;
  const hit = INDEXES.get(url);
  if (hit && Date.now() - hit.at < 300000) return;
  INDEXES.set(url, { at: Date.now(), by: hit?.by ?? {} });
  try {
    const r = await fetch(`${url}?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return;
    const by = {};
    for (const p of (await r.json()).photos || []) by[p.path] = p;
    INDEXES.set(url, { at: Date.now(), by });
    done?.();
  } catch (e) {
    // The caption falls back to the path's own folder.
  }
}

// What the caption says: the event (or the folders), the date; from the index, else from the path.
export function captionFor(ctx) {
  const c = cfgOf(ctx);
  const path = c?.path ? ctx.state(c.path).value : null;
  if (!path) return null;
  const ph = c.index ? INDEXES.get(c.index)?.by?.[path] : null;
  const levels = c.caption_levels ? ctx.state(c.caption_levels).value ?? "1" : "1";
  const date = (d) => (d && !Number.isNaN(d.getTime()) ? formatDate(ctx.hass, d, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "");
  if (ph) {
    const title = ph.folder && levels !== "1" ? captionFolders(ph.folder, levels) : ph.event;
    return { title: title || captionOf(path)?.title || "", date: date(ph.date ? new Date(ph.date) : null) };
  }
  const cap = captionOf(path);
  return cap ? { title: cap.title, date: date(cap.date) } : null;
}

const call = (ctx, domain, service, data) => ctx.hass?.callService?.(domain, service, data);

// One step through the series: the index moves (event <p>_photo_series) and the photo with it. An
// empty series, or one that is over, is started by photo_show.
export async function stepPhoto(ctx, dir) {
  const c = cfgOf(ctx);
  const prefix = ctx.config?.prefix;
  if (!c) return;
  const { photos, index } = seriesOf(ctx);
  if (!photos.length || index >= photos.length) {
    if (prefix) await call(ctx, "script", `${prefix}_photo_show`);
    return;
  }
  const { at } = positionOf(ctx);
  const next = ((at < 0 ? index : at) + dir + photos.length) % photos.length;
  if (prefix) { try { await ctx.hass?.callApi?.("POST", `events/${prefix}_photo_series`, { index: next }); } catch (e) { /* the photo still changes below */ } }
  if (c.path) await call(ctx, "input_text", "set_value", { entity_id: c.path, value: photos[next] });
}

// *Next event*: the next album and event as a new series, then its first photo.
export async function nextEvent(ctx) {
  const prefix = ctx.config?.prefix;
  if (!prefix) return;
  await call(ctx, "script", `${prefix}_photo_series_new`);
  await call(ctx, "script", `${prefix}_photo_show`);
}

export function albumsOf(ctx) {
  const a = cfgOf(ctx)?.albums ? ctx.state(cfgOf(ctx).albums).attrs : {};
  const chosen = Array.isArray(a?.chosen) ? a.chosen : [];
  return a?.all === false || (a?.all === undefined && chosen.length) ? chosen : [];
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
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "ph";
    root.innerHTML = `<div class="ph-frame"><img alt=""><img alt=""><div class="shade"></div><div class="ph-empty" hidden>—</div>
        <div class="ph-cap"><div><b data-ev></b><span data-date></span></div><div class="ph-dots" aria-hidden="true"></div></div></div>
      <div class="ph-side"><div class="ct"><b data-t="albums"></b><span data-t="albums_sub"></span></div><div class="ph-albums"></div>
        <div class="ph-acts"><button type="button" data-do="stay" aria-pressed="false">${PAUSE}<span data-t="stay"></span></button>
          <button type="button" data-do="next">${NEXT}<span data-t="next"></span></button></div></div>`;
    host.append(style, root);
    const $ = (s) => root.querySelector(s);
    const imgs = [...root.querySelectorAll(".ph-frame img")];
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
      if (!cur.classList.contains("on") && !cur.getAttribute("src")) { cur.src = url; cur.classList.add("on"); return; }
      back.onload = () => { back.classList.add("on"); cur.classList.remove("on"); front = 1 - front; };
      back.src = url;
    }

    function update(c2) {
      ctx = c2;
      root.dataset.orient = ctx.size?.orientation ?? "landscape";
      show(pictureOf(ctx, ctx.state(c.image)));
      const cap = captionFor(ctx);
      $("[data-ev]").textContent = cap?.title ?? "";
      $("[data-date]").textContent = cap?.date ?? "";
      const { count, at } = positionOf(ctx);
      $(".ph-dots").innerHTML = count > 1 ? Array.from({ length: Math.min(count, 12) }, (_, i) => `<i${i === at ? ' class="on"' : ""}></i>`).join("") : "";
      for (const el of root.querySelectorAll("[data-t]")) el.textContent = ctx.t(`ng.photos.${el.dataset.t}`);
      const albums = albumsOf(ctx);
      $(".ph-albums").innerHTML = albums.map((a) => `<div>${esc(a)}</div>`).join("");
      $("[data-t=albums_sub]").textContent = ctx.t(albums.length ? "ng.photos.albums_chosen" : "ng.photos.albums_all");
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
      destroy() { if (LIVE === live) LIVE = null; host.replaceChildren(); },
      entities: [c.image, c.path, c.series, c.albums, c.caption_levels, ctx.config?.helpers?.rotate].filter(Boolean),
    };
  },
};

let LIVE = null;

registerPage("photos", PHOTOS);
