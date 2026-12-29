// Opt-in map. Both layers share the same 2 x 2 Web Mercator tile footprint.
import { esc } from "../widgets/base.js";

const halfWorld = Math.PI * 6378137;
function point(lat, lon) {
  return [64 * (1 + lon / 180), 64 * (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI)];
}

export function mapGrid(lat, lon) {
  const [x, y] = point(lat, lon).map(v => Math.round(v) - 1);
  const position = (a, b) => {
    const [u, v] = point(a, b);
    return [(u - x) * 50, (v - y) * 50];
  };
  const metres = v => (v / 64 - 1) * halfWorld;
  return { position, bbox: [metres(x), -metres(y + 2), metres(x + 2), -metres(y)].join(","),
    tiles: [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]] };
}

// The detail background is a square in EPSG:3857 centred on the chosen town.
// Landmarks and radar tiles must use the same scale, including at a tile edge.
export function detailGrid(cx, cy, zoom) {
  if (!Number.isFinite(zoom) || zoom < 2 || zoom > 5) return null;
  const left = 50 - cx * zoom, top = 50 - cy * zoom;
  return { left, top, size: 100 * zoom, position: (x, y) => [left + zoom * x, top + zoom * y] };
}

// A window of observations, not a forecast. Some feeds omit individual scans.
export function radarHistory(data, now) {
  const past = data?.radar?.past;
  if (data?.host !== "https://tilecache.rainviewer.com" || !Array.isArray(past)) return [];
  const scans = new Map();
  for (const item of past) {
    if (!Number.isSafeInteger(item?.time) || item.time * 1000 > now ||
        !/^\/v2\/radar\/[a-z0-9]+$/i.test(item.path)) continue;
    scans.set(item.time * 1000, data.host + item.path);
  }
  const times = [...scans.keys()].sort((a, b) => a - b);
  const last = times.at(-1);
  if (!last || now - last > 3600000) return [];
  return times.filter(time => last - time <= 7200000).slice(-13).map(time => ({ time, url: scans.get(time) }));
}

export const radarFrame = (data, now) => radarHistory(data, now).at(-1) ?? null;

const CSS = `
.wx-map{height:100%;display:grid;container-type:size;grid-template-rows:minmax(0,1fr) auto;gap:1.5%}
.wx-pane{position:relative;overflow:hidden;border-radius:1.6cqw;background:var(--card-bg);container-type:size}
.wx-grid{width:max(100cqw,100cqh);height:max(100cqw,100cqh);position:absolute;left:clamp(min(0px,100cqw - 100cqh),50cqw - var(--x),0px);top:clamp(min(0px,100cqh - 100cqw),50cqh - var(--y) + var(--pan,0px),0px)}
.wx-grid img,.wx-tiles{display:block;width:100%;height:100%;position:absolute;inset:0;pointer-events:none}
.wx-grid.wx-crop:not(.wx-close){width:var(--side);height:var(--side);
 left:clamp(100cqw - var(--side),50cqw - var(--crop-x),0px);
 top:clamp(100cqh - var(--side),50cqh - var(--crop-y),0px)}
.wx-grid>img,.wx-satellite{filter:brightness(.85)}
.wx-satellite{position:absolute;inset:0}
.wx-map:has(.wx-playback) .wx-grid:has(.wx-satellite){--pan:2.6cqw}
.wx-grid.wx-close{left:50%;top:50%;transform:translate(-50%,-50%)}
.wx-grid.wx-close>img{filter:none}
.wx-haze{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.wx-close .wx-haze{filter:blur(.12cqw) saturate(1.28) drop-shadow(0 0 .26cqw color-mix(in srgb,var(--out) 45%,transparent))}
.wx-credit{text-align:right;font-size:min(1.45cqw,3cqh);line-height:1.28}
.wx-credit a{color:inherit;text-underline-offset:.2em}
.wx-playback{display:flex;align-items:center;gap:1cqw;font-size:min(1.9cqw,4cqh);font-variant-numeric:tabular-nums;padding:.5cqh 1cqw 1cqh;color:var(--text)}
.wx-playback[hidden]{display:none}
.wx-track{height:.46em;border-radius:1em;background:var(--line);position:relative;flex:1}
.wx-track:after{content:"";position:absolute;inset:0 auto 0 0;width:var(--at);border-radius:1em;background:var(--out)}
.wx-track i{position:absolute;top:50%;left:var(--at);transform:translate(-50%,-50%);width:.9em;height:.9em;border-radius:50%;background:var(--out);box-shadow:0 0 0 .11em var(--card-tone);z-index:1}
.wx-map:has(.wx-playback){grid-template-rows:minmax(0,1fr) auto auto}
.wx-map .wx-state{font-variant-numeric:tabular-nums}
.wx-controls{display:flex;gap:.7cqw;flex-shrink:0}
.wx-grid .wx-tiles{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr}
.wx-grid .wx-tiles[hidden]{display:none}
.wx-tiles img{position:static;min-width:0;min-height:0}
.wx-site{position:absolute;display:grid;justify-items:center;transform:translate(-50%,-.4em);gap:.22em;font-size:min(1.7cqw,4cqh);font-weight:500;white-space:nowrap;color:var(--on-photo)}
.wx-site[hidden]{display:none}
.wx-site:before{content:"";width:.65em;height:.65em;background:currentColor;border-radius:50%;box-shadow:0 0 0 .11em var(--scrim)}
.wx-site span,.wx-state{background:var(--scrim);border-radius:.5em;padding:.2em .5em}
.wx-site.wx-center{font-size:min(2.2cqw,5.3cqh);font-weight:600}
.wx-center:before{background:var(--tungsten);border:.12em solid var(--on-photo);box-shadow:0 0 0 .38em var(--scrim)}
.wx-center span{margin-top:.22em}
.wx-state{position:absolute;top:2cqh;left:1.2cqw;color:var(--on-photo);font-size:min(1.75cqw,4.2cqh);font-weight:500}
.wx-meta{display:flex;align-items:center;justify-content:space-between;font-size:min(1.65cqw,3.8cqh);color:var(--muted);gap:1cqw;padding:0 0 1cqh}
.wx-meta button{background:var(--chip);color:var(--text);font:inherit;font-weight:600;cursor:pointer;padding:.48em .9em;border-radius:2em;border:1px solid var(--line)}
.wx-meta button[aria-pressed=true]{color:var(--out);border-color:currentColor}
.wx-meta button:disabled{opacity:.55}
@container (aspect-ratio < 1/1){.wx-meta{flex-wrap:wrap;font-size:2.6cqw}.wx-site{font-size:2.7cqw}.wx-site.wx-center{font-size:3.4cqw}}
`;

// Only the transparent radar layer matters. Crop in native pixels so a shower
// just beyond the viewport cannot activate the map, even at high zoom.
export function visibleRain(canvas, images, pane, layer) {
  const tile = images[0].naturalWidth, scale = 2 * tile / layer.width;
  if (!Number.isFinite(scale) || !pane.width || !pane.height) return false;
  const x = (pane.left - layer.left) * scale, y = (pane.top - layer.top) * scale;
  canvas.width = Math.ceil(x + pane.width * scale) - Math.floor(x);
  canvas.height = Math.ceil(y + pane.height * scale) - Math.floor(y);
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  images.forEach((img, i) => ctx.drawImage(img,
    (i % 2) * tile - Math.floor(x), Math.floor(i / 2) * tile - Math.floor(y)));
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 16) return true;
  return false;
}

// Keep image data only in memory. Reuse unchanged scans across rotations.
function picture(url, readable = false) {
  const img = new Image();
  if (readable) img.crossOrigin = "anonymous";
  img.referrerPolicy = "no-referrer";
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { img.removeAttribute("src"); reject(new Error("map timeout")); }, 12000);
    img.onload = () => { clearTimeout(timeout); resolve(img); };
    img.onerror = () => {
      clearTimeout(timeout);
      // A host without CORS can still serve the manual page.
      if (readable) resolve(picture(url));
      else reject(new Error("map unavailable"));
    };
    img.src = url;
  });
}

// GeoColour is published after processing. Keep the requested scan time, even at midnight.
export function satelliteTimes(now) {
  const end = (Math.floor(now / 600000) - 4) * 600000;
  return Array.from({ length: 13 }, (_, i) => end - (12 - i) * 600000);
}

export function radarPage({ lat, lon, city, places = [], detail = null, history = false, cloudHistory = false,
  layer: source = "both", zoom = 1 }) {
  const wantRadar = source !== "clouds", wantClouds = source !== "radar";
  const grid = mapGrid(lat, lon);
  const [cx, cy] = grid.position(lat, lon);
  const layout = detail?.url ? detailGrid(cx, cy, detail.zoom) : null;
  const labels = near => [[lat, lon, near ? detail.label ?? city : city], ...(near ? detail.places ?? [] : places)].map(([a, b, name], i) => {
    const point = grid.position(a, b);
    const [x, y] = near ? layout.position(...point) : point;
    return `<div class="wx-site ${i ? "" : "wx-center"}" style="left:${x}%;top:${y}%"><span>${esc(name)}</span></div>`;
  }).join("");
  let background, satellite, radar, loadedAt = 0, pending;
  const rainLoop = {}, cloudLoop = {};
  async function readFrame(loop, frame) {
    const cached = loop.frames?.find(r => r.url === frame.url && r.time === frame.time);
    if (cached) return cached;
    const images = loop === cloudLoop ? [await picture(frame.url)] :
      await Promise.all(grid.tiles.map(([x, y]) => picture(`${frame.url}/512/7/${x}/${y}/2/1_1.png`, true)));
    return { ...frame, images };
  }
  // Current images take priority. Cache only the most recent window of each feed.
  async function backfill(loop, scans, latest) {
    const sequence = [latest];
    for (const scan of scans.slice(0, -1).reverse()) {
      if (latest !== loop.latest) return;
      const frame = await readFrame(loop, scan).catch(() => null);
      if (frame) sequence.unshift(frame);
    }
    if (latest === loop.latest) loop.frames = sequence;
  }
  function prepare(loop, scans, latest) {
    loop.latest = latest;
    loop.filling = latest && scans ? backfill(loop, scans, latest) : null;
    if (!loop.filling) loop.frames = [];
  }
  let scans, checked;
  async function load(probe = false) {
    const now = Date.now();
    if (pending) return pending;
    if (now - loadedAt < ((!wantClouds || satellite) && (!wantRadar || radar) ? 600000 : 120000)) return;
    // Request a single scan across the whole extent. The default may mosaic several scans.

    const url = "https://view.eumetsat.int/geoserver/wms?service=WMS&version=1.1.1&request=GetMap" +
      "&layers=mtg_fd:rgb_geocolour&styles=&format=image/jpeg&srs=EPSG:3857&width=1024&height=1024" +
      "&bbox=" + grid.bbox + "&time=";
    const skies = satelliteTimes(now).map(time => ({ time, url: url + new Date(time).toISOString() }));
    const tiles = async () => {
      const response = await fetch("https://api.rainviewer.com/public/weather-maps.json",
        { referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10000) });
      const scans = response.ok ? radarHistory(await response.json(), now) : [];
      if (!scans.length) return null;
      return { latest: await readFrame(rainLoop, scans.at(-1)), scans };
    };
    const land = wantRadar && layout && !background ? picture(detail.url) : background;
    pending = Promise.allSettled([wantClouds ? readFrame(cloudLoop, skies.at(-1)) : null,
      wantRadar ? tiles() : null, land]).then(([a, b, base]) => {
      background = base.value;
      satellite = a.value;
      prepare(cloudLoop, cloudHistory && skies, satellite);
      radar = b.value?.latest;
      scans = history && b.value?.scans;
      checked = null;
      prepare(rainLoop, !probe && scans, radar);
      loadedAt = now;
      pending = null;
    });
    return pending;
  }
  function surfaceOf(interactive, t) {
    const root = document.createElement("div");
    root.className = "wx-map";

    const controls = interactive ? `<div class="wx-controls"><button type="button" disabled>${t("radar")}</button>
        ${layout ? `<button type="button" disabled>${t("satellite")}</button>` : ""}</div>` : `<span>${esc(city)}</span>`;
    root.innerHTML = `<style>${CSS}</style><div class="wx-pane"><div class="wx-grid" style="--x:${cx}cqmax;--y:${cy}cqmax"></div><div class="wx-state">${t("waiting")}</div></div>
      <div class="wx-meta">${controls}<span class="wx-credit"></span></div>`;
    // Scale the image, marker positions and radar footprint together. The
    // local background already has its own projection at the requested zoom.
    if (zoom > 1 && zoom <= 5) {
      const area = root.querySelector(".wx-grid");
      area.classList.add("wx-crop");
      area.style.setProperty("--side", 100 * zoom + "cqmax");
      area.style.setProperty("--crop-x", cx * zoom + "cqmax");
      area.style.setProperty("--crop-y", cy * zoom + "cqmax");
    }
    return root;
  }
  function alignTiles(layer, near) {
    if (near) Object.assign(layer.style, {
      left: layout.left + "%", top: layout.top + "%", width: layout.size + "%", height: layout.size + "%",
    });
  }

  // Check only the latest observation. The animation can wait until the page
  // is mounted. Use the same CSS layout for the probe, including the timeline.
  function hasPrecipitation(host, size) {
    void load(true);
    if (!radar || Date.now() - radar.time > 3600000) return false;
    if (checked && checked.w === size.w && checked.h === size.h) return checked.wet;
    const probe = surfaceOf(false, () => "");
    probe.style.cssText = "visibility:hidden;position:absolute;inset:0;pointer-events:none";
    // A full-bleed photo makes the stage the positioning ancestor.
    const style = getComputedStyle(host);
    probe.style.width = (host.clientWidth - parseFloat(style.paddingRight)) + "px";
    probe.style.height = host.clientHeight + "px";
    probe.querySelector(".wx-credit").textContent = "RainViewer";
    if (scans?.length > 1) {
      const timeline = document.createElement("div");
      timeline.className = "wx-playback";
      timeline.textContent = "00:00";
      probe.querySelector(".wx-meta").before(timeline);
    }
    const grid = probe.querySelector(".wx-grid");
    grid.classList.toggle("wx-close", !!background);
    grid.innerHTML = '<div class="wx-haze"><div class="wx-tiles"></div></div>';
    const tiles = grid.querySelector(".wx-tiles");
    alignTiles(tiles, !!background);
    host.append(probe);
    try {
      const pane = probe.querySelector(".wx-pane").getBoundingClientRect();
      if (!pane.width || !pane.height) return false;
      const wet = visibleRain(document.createElement("canvas"), radar.images, pane, tiles.getBoundingClientRect());
      checked = { w: size.w, h: size.h, wet };
      return wet;
    } catch {
      checked = { w: size.w, h: size.h, wet: false };
      return false;
    } finally {
      probe.remove();
    }
  }
  function page(mode) {
    return {
      title: c => c.t(`ng.ambient.forecast.${mode}`),
      preload: load,
      mount: (host, ctx) => mount(host, ctx, mode),
    };
  }
  return { ...page("map"), rain: { ...page("whereRain"), hasPrecipitation }, clouds: page("clouds") };

  function mount(host, ctx, mode) {
    const interactive = mode === "map", clouds = mode === "clouds";
    const t = (k, vars) => esc(ctx.t(`ng.ambient.forecast.${k}`, vars));
    const clock = time => new Date(time).toLocaleTimeString(ctx.lang, {
      timeZone: ctx.hass.config?.time_zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    let alive = true, show = !clouds, wide = clouds;
    const root = surfaceOf(interactive, t);
    host.append(root);
    const [button, switchMap] = root.querySelectorAll("button");
    const loop = clouds ? cloudLoop : rainLoop;
    const badge = root.querySelector(".wx-state");
    let tick, generation = 0;
    function play(layer, scans) {
      if (!alive || scans.length < 2) return;
      const first = scans[0].time, last = scans.at(-1).time;
      const bar = document.createElement("div");
      bar.className = "wx-playback";
      bar.innerHTML = `<span>${clock(first)}</span><div class="wx-track"><i></i></div><span>${clock(last)}</span>`;
      root.querySelector(".wx-meta").before(bar);
      let index = 0;
      function step() {
        const scan = scans[index];
        layer.replaceChildren(...scan.images);
        badge.textContent = t(clouds ? "satellite" : "radar") + " · " + clock(scan.time);
        bar.style.setProperty("--at", 100 * (scan.time - first) / (last - first) + "%");
        index = (index + 1) % scans.length;
        tick = setTimeout(step, index ? 650 : 2300);
      }
      step();
    }
    function draw() {
      if (!alive) return;
      const turn = ++generation;
      clearTimeout(tick);
      root.querySelector(".wx-playback")?.remove();
      const surface = root.querySelector(".wx-grid");
      const near = !!background && (!wide || (interactive && !satellite));
      const image = near ? background : (clouds || interactive) ? satellite : null;
      if (clouds && !satellite) {
        surface.replaceChildren();
        root.querySelector(".wx-state").textContent = t("missing");
        root.querySelector(".wx-credit").textContent = "© EUMETSAT / NASA";
        return;
      }
      surface.classList.toggle("wx-close", near);
      surface.innerHTML = `<div class="wx-haze"><div class="wx-tiles"></div></div>${labels(near)}`;
      const sky = document.createElement("div");
      sky.className = "wx-satellite";
      if (near) surface.prepend(background.cloneNode());
      else if (image) {
        sky.append(satellite.images[0].cloneNode());
        surface.prepend(sky);
      }
      if (switchMap) {
        switchMap.disabled = !background || !satellite;
        switchMap.setAttribute("aria-pressed", String(!near && !!satellite));
      }
      function fitLabels() {
        const bounds = root.querySelector(".wx-pane").getBoundingClientRect();
        const taken = [surface.querySelector(".wx-center").getBoundingClientRect(), badge.getBoundingClientRect()];
        for (const label of surface.querySelectorAll(".wx-site:not(.wx-center)")) {
          label.hidden = false;
          const box = label.getBoundingClientRect();
          // Keep the marker at its geographic location and tuck just the text inside the pane.
          const shift = Math.max(0, box.width / 2 - 8);
          label.hidden = true;
          for (const dx of [0, -shift, shift]) {
            const rect = { left: box.left + dx, right: box.right + dx, top: box.top, bottom: box.bottom };
            if (rect.left < bounds.left || rect.right > bounds.right || rect.top < bounds.top ||
                rect.bottom > bounds.bottom || taken.some(r => r.left < rect.right && r.right > rect.left &&
                  r.top < rect.bottom && r.bottom > rect.top)) continue;
            label.querySelector("span").style.transform = `translateX(${dx}px)`;
            label.hidden = false;
            taken.push(rect);
            break;
          }
        }
      }
      const layer = surface.querySelector(".wx-tiles");
      alignTiles(layer, near);
      if (show && radar) layer.append(...radar.images.map(img => img.cloneNode()));
      layer.hidden = !show || !radar;
      if (button) {
        button.disabled = !radar || !image;
        button.setAttribute("aria-pressed", String(!layer.hidden));
      }
      const sat = t("satellite") + " · " + (satellite ? clock(satellite.time) : t("missing"));
      const rain = t("radar") + " · " + (radar ? clock(radar.time) : t("missing"));
      root.querySelector(".wx-state").textContent = show ? rain : near ? city : sat;
      const credit = near ? detail.credit : image ? (show ? sat + " · " : "") + "© EUMETSAT / NASA" : "";
      const source = root.querySelector(".wx-credit");
      source.textContent = credit;
      if (show) {
        const link = document.createElement("a");
        link.href = "https://www.rainviewer.com/";
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "RainViewer";
        source.append(credit ? " · " : "", link);
      }
      fitLabels();
      const latest = loop.latest;
      if (!interactive && loop.filling) loop.filling.then(() => {
        if (turn !== generation || !alive || latest !== loop.frames.at(-1)) return;
        play(clouds ? sky : layer, loop.frames);
        fitLabels();
      });
    }
    root.querySelector(".wx-controls")?.addEventListener("click", e => {
      e.stopPropagation();
      if (e.target === switchMap) wide = !wide;
      else if (e.target === button) show = !show;
      else return;
      draw();
      root.dispatchEvent(new CustomEvent("ramka-view", { bubbles: true }));
    });
    const refresh = () => load().then(() => {
      if (!alive) return;
      if (!clouds && radar && scans && !rainLoop.filling) prepare(rainLoop, scans, radar);
      draw();
    });
    refresh();
    const timer = setInterval(refresh, 120000);
    return { entities: [], destroy() { alive = false; clearTimeout(tick); clearInterval(timer); root.remove(); } };
  }
}
