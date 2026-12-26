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

export function radarFrame(data, now) {
  const frame = data?.radar?.past?.at(-1);
  if (data?.host !== "https://tilecache.rainviewer.com" || !/^\/v2\/radar\/[a-z0-9]+$/i.test(frame?.path) ||
      !Number.isFinite(frame.time) || Math.abs(now - frame.time * 1000) > 3600000) return null;
  return { url: data.host + frame.path, time: frame.time * 1000 };
}

const CSS = `
.wx-map{height:100%;display:grid;container-type:size;grid-template-rows:minmax(0,1fr) auto;gap:1.5%}
.wx-pane{position:relative;overflow:hidden;border-radius:1.6cqw;background:var(--card-bg);container-type:size}
.wx-grid{width:max(100cqw,100cqh);height:max(100cqw,100cqh);position:absolute;left:clamp(min(0px,100cqw - 100cqh),50cqw - var(--x),0px);top:clamp(min(0px,100cqh - 100cqw),50cqh - var(--y),0px)}
.wx-grid img,.wx-tiles{display:block;width:100%;height:100%;position:absolute;inset:0;pointer-events:none}
.wx-grid>img{filter:brightness(.85)}
.wx-grid.wx-close{left:50%;top:50%;transform:translate(-50%,-50%)}
.wx-grid.wx-close>img{filter:none}
.wx-haze{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.wx-close .wx-haze{filter:blur(.12cqw) saturate(1.28) drop-shadow(0 0 .26cqw color-mix(in srgb,var(--out) 45%,transparent))}
.wx-credit{text-align:right;font-size:min(1.45cqw,3cqh);line-height:1.28}
.wx-controls{display:flex;gap:.7cqw;flex-shrink:0}
.wx-grid .wx-tiles{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr}
.wx-grid .wx-tiles[hidden]{display:none}
.wx-tiles img{position:static;min-width:0;min-height:0}
.wx-site{position:absolute;display:grid;justify-items:center;transform:translate(-50%,-.4em);gap:.22em;font-size:min(1.7cqw,4cqh);font-weight:550;white-space:nowrap;color:var(--on-photo)}
.wx-site[hidden]{display:none}
.wx-site:before{content:"";width:.65em;height:.65em;background:currentColor;border-radius:50%;box-shadow:0 0 0 .11em var(--scrim)}
.wx-site span,.wx-state{background:var(--scrim);border-radius:.5em;padding:.2em .5em}
.wx-site.wx-center{font-size:min(2.2cqw,5.3cqh);font-weight:650}
.wx-center:before{background:var(--tungsten);border:.12em solid var(--on-photo);box-shadow:0 0 0 .38em var(--scrim)}
.wx-center span{margin-top:.22em}
.wx-state{position:absolute;top:2cqh;left:1.2cqw;color:var(--on-photo);font-size:min(1.75cqw,4.2cqh);font-weight:530}
.wx-meta{display:flex;align-items:center;justify-content:space-between;font-size:min(1.65cqw,3.8cqh);color:var(--muted);gap:1cqw;padding:0 0 1cqh}
.wx-meta button{background:var(--chip);color:var(--text);font:inherit;font-weight:600;cursor:pointer;padding:.48em .9em;border-radius:2em;border:1px solid var(--line)}
.wx-meta button[aria-pressed=true]{color:var(--out);border-color:currentColor}
.wx-meta button:disabled{opacity:.55}
@container (aspect-ratio < 1/1){.wx-meta{flex-wrap:wrap;font-size:2.6cqw}.wx-site{font-size:2.7cqw}.wx-site.wx-center{font-size:3.4cqw}}
`;

// Cache only the latest images in memory so rotating back does not reload the same frame.
function picture(url) {
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { img.removeAttribute("src"); reject(new Error("map timeout")); }, 12000);
    img.onload = () => { clearTimeout(timeout); resolve(img); };
    img.onerror = () => { clearTimeout(timeout); reject(new Error("map unavailable")); };
    img.src = url;
  });
}

export function radarPage({ lat, lon, city, places = [], detail = null }) {
  const grid = mapGrid(lat, lon);
  const [cx, cy] = grid.position(lat, lon);
  const layout = detail?.url ? detailGrid(cx, cy, detail.zoom) : null;
  const labels = near => [[lat, lon, near ? detail.label ?? city : city], ...(near ? detail.places ?? [] : places)].map(([a, b, name], i) => {
    const point = grid.position(a, b);
    const [x, y] = near ? layout.position(...point) : point;
    return `<div class="wx-site ${i ? "" : "wx-center"}" style="left:${x}%;top:${y}%"><span>${esc(name)}</span></div>`;
  }).join("");
  let background, satellite, radar, scanAt, loadedAt = 0, pending;
  async function load() {
    const now = Date.now();
    if (pending) return pending;
    if (now - loadedAt < (satellite && radar ? 600000 : 120000)) return;
    // Request a single scan across the whole extent. The default may mosaic several scans.
    const scan = new Date((Math.floor(now / 600000) - 4) * 600000).toISOString();
    const url = "https://view.eumetsat.int/geoserver/wms?service=WMS&version=1.1.1&request=GetMap" +
      "&layers=mtg_fd:rgb_geocolour&styles=&format=image/jpeg&srs=EPSG:3857&width=1024&height=1024" +
      "&bbox=" + grid.bbox + "&time=" + scan;
    const tiles = async () => {
      const response = await fetch("https://api.rainviewer.com/public/weather-maps.json",
        { referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10000) });
      const frame = response.ok && radarFrame(await response.json(), now);
      if (!frame) return null;
      const images = await Promise.all(grid.tiles.map(([x, y]) => picture(`${frame.url}/512/7/${x}/${y}/2/1_1.png`)));
      return { images, time: frame.time };
    };
    const land = layout && !background ? picture(detail.url) : background;
    pending = Promise.allSettled([picture(url), tiles(), land]).then(([a, b, base]) => {
      background = base.value;
      satellite = a.value;
      scanAt = Date.parse(scan);
      radar = b.value;
      loadedAt = now;
      pending = null;
    });
    return pending;
  }
  function page(mode) {
    return {
      title: c => c.t(`ng.ambient.forecast.${mode}`),
      preload: load,
      mount: (host, ctx) => mount(host, ctx, mode),
    };
  }
  return { ...page("map"), rain: page("whereRain"), clouds: page("clouds") };

  function mount(host, ctx, mode) {
    const interactive = mode === "map", clouds = mode === "clouds";
    const t = (k, vars) => esc(ctx.t(`ng.ambient.forecast.${k}`, vars));
    const clock = time => new Date(time).toLocaleTimeString(ctx.lang, {
      timeZone: ctx.hass.config?.time_zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    let alive = true, show = !clouds, wide = clouds;
    const root = document.createElement("div");
    root.className = "wx-map";
    host.append(root);
    const controls = interactive ? `<div class="wx-controls"><button type="button" disabled>${t("radar")}</button>
        ${layout ? `<button type="button" disabled>${t("satellite")}</button>` : ""}</div>` : `<span>${esc(city)}</span>`;
    root.innerHTML = `<style>${CSS}</style><div class="wx-pane"><div class="wx-grid" style="--x:${cx}cqmax;--y:${cy}cqmax"></div><div class="wx-state">${t("waiting")}</div></div>
      <div class="wx-meta">${controls}<span class="wx-credit"></span></div>`;
    const [button, switchMap] = root.querySelectorAll("button");
    function draw() {
      if (!alive) return;
      const surface = root.querySelector(".wx-grid");
      const near = !!background && (!wide || (interactive && !satellite));
      const image = near ? background : (clouds || interactive) ? satellite : null;
      if (clouds && !satellite) {
        surface.replaceChildren();
        root.querySelector(".wx-state").textContent = t("missing");
        root.querySelector(".wx-credit").textContent = "© EUMETSAT";
        return;
      }
      surface.classList.toggle("wx-close", near);
      surface.innerHTML = `<div class="wx-haze"><div class="wx-tiles"></div></div>${labels(near)}`;
      if (image) surface.prepend(image.cloneNode());
      if (switchMap) {
        switchMap.disabled = !background || !satellite;
        switchMap.setAttribute("aria-pressed", String(!near && !!satellite));
      }
      const bounds = root.querySelector(".wx-pane").getBoundingClientRect();
      const taken = [surface.querySelector(".wx-center").getBoundingClientRect()];
      for (const label of surface.querySelectorAll(".wx-site:not(.wx-center)")) {
        const box = label.getBoundingClientRect();
        label.hidden = box.left < bounds.left || box.right > bounds.right || box.top < bounds.top || box.bottom > bounds.bottom ||
          taken.some(r => r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top);
        if (!label.hidden) taken.push(box);
      }
      const layer = surface.querySelector(".wx-tiles");
      if (near) Object.assign(layer.style, {
        left: layout.left + "%", top: layout.top + "%", width: layout.size + "%", height: layout.size + "%",
      });
      if (show && radar) layer.append(...radar.images.map(img => img.cloneNode()));
      layer.hidden = !show || !radar;
      if (button) {
        button.disabled = !radar || !image;
        button.setAttribute("aria-pressed", String(!layer.hidden));
      }
      const sat = t("satellite") + " · " + (satellite ? clock(scanAt) : t("missing"));
      const rain = t("radar") + " · " + (radar ? clock(radar.time) : t("missing"));
      root.querySelector(".wx-state").textContent = show ? rain : near ? city : sat;
      const credit = near ? detail.credit : image ? (show ? sat + " · " : "") + "© EUMETSAT" : "";
      root.querySelector(".wx-credit").textContent = [credit, show && "RainViewer"].filter(Boolean).join(" · ");
    }
    root.querySelector(".wx-controls")?.addEventListener("click", e => {
      e.stopPropagation();
      if (e.target === switchMap) wide = !wide;
      else if (e.target === button) show = !show;
      else return;
      draw();
      root.dispatchEvent(new CustomEvent("ramka-view", { bubbles: true }));
    });
    const refresh = () => load().then(draw);
    refresh();
    const timer = setInterval(refresh, 120000);
    return { entities: [], destroy() { alive = false; clearInterval(timer); root.remove(); } };
  }
}
