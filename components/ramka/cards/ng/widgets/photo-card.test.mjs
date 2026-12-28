import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text } from "./testing/demo.mjs";
import { mount } from "./photo-card.js";
import { cssOf } from "./base.js";
import { loadIndex, clearIndexes } from "./photo-caption.js";

const opts = { image: "image.r_photo", path: "input_text.r_photo" };

test("photo card shows the photo with its event and date", () => {
  const host = hostOf();
  const w = mount(host, ctxOf(demoHass()), opts);
  const img = host.shadowRoot.querySelector("img");
  assert.equal(img.getAttribute("src"), "http://ha.local/api/image_proxy/image.r_photo?token=x&v=2026-12-06T20%3A00%3A00");
  assert.match(text(host), /Summer by the sea/);
  assert.match(text(host), /Saturday, 12 July 2025/);
  assert.equal(host.dataset.go, "photos");
  assert.deepEqual(w.entities, ["image.r_photo", "input_text.r_photo"]);
});

test("photo widget shows dash for unavailable", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass({ "image.r_photo": { state: "unavailable", attributes: {} } })), opts);
  assert.equal(host.shadowRoot.querySelector("img"), null);
  assert.match(text(host), /—/);
});

test("a new photo replaces the old one on update", () => {
  const host = hostOf();
  const w = mount(host, ctxOf(demoHass()), opts);
  w.update(ctxOf(demoHass({ "input_text.r_photo": { state: "Albums/Winter walk/IMG_2.jpg", attributes: {} } })));
  assert.match(text(host), /Winter walk/);
  assert.doesNotMatch(text(host), /2025/);
  w.destroy();
});

// Fills the card: cropped (cover), no blurred copy; the whole-photo view is for the full-screen pages.
test("the photo fills the card, cropped", () => {
  const host = hostOf();
  mount(host, ctxOf(demoHass()), opts);
  assert.equal(host.shadowRoot.querySelectorAll("img").length, 1);
  assert.equal(host.shadowRoot.querySelector(".pf"), null);
  assert.match(cssOf(host.shadowRoot), /img \{[^}]*object-fit: cover;/);
});

const P = (n) => `Albums/Trip/${n}.jpg`;
const INDEX = { photos: [
  { path: P("a"), width: 4000, height: 3000, event: "Trip", date: "2025-07-12T10:00:00" },
  { path: P("b"), width: 3000, height: 4000, event: "Trip B", date: "2025-07-13T10:00:00" },
  { path: P("c"), width: 4000, height: 3000, event: "Trip C", date: "2025-07-14T10:00:00" },
] };
const series = (index, photos = [P("a"), P("b"), P("c")]) => ({ "sensor.r_photo_series": { state: String(index), attributes: { photos, index }, last_changed: "2026-12-06T20:00:00Z" } });
const shaped = (shape, index, extra = {}) => ({ ...opts, shape, index: "/local/ramka/index.json", ...extra });
const real = globalThis.fetch;
test.after(() => { globalThis.fetch = real; });
async function mounted(shape, index, photos) {
  clearIndexes();
  globalThis.fetch = async () => ({ ok: true, json: async () => INDEX });
  const host = hostOf();
  const hass = demoHass({ ...series(index, photos), "input_text.r_photo": { state: (photos ?? [P("a"), P("b"), P("c")])[index], attributes: {}, last_changed: "x" } });
  const w = mount(host, ctxOf(hass), shaped(shape, index));
  await loadIndex("/local/ramka/index.json", undefined);
  await new Promise((r) => setTimeout(r, 0));
  w.update(ctxOf(hass));
  return host;
}

test("a tall card shows the next portrait photo of the series, loaded from the photo folder, with its caption", async () => {
  const host = await mounted("tall", 0);
  assert.equal(host.shadowRoot.querySelector("img").getAttribute("src"), "http://ha.local/local/ramka/Albums/Trip/b.jpg");
  assert.match(text(host), /Trip B/);
});

test("a wide card keeps the current photo when it is landscape", async () => {
  const host = await mounted("wide", 0);
  assert.match(host.shadowRoot.querySelector("img").getAttribute("src"), /image_proxy/);
  assert.match(text(host), /Summer by the sea|Trip\b/);
});

test("a wide card on a portrait photo moves on to the next landscape one", async () => {
  const host = await mounted("wide", 1);
  assert.equal(host.shadowRoot.querySelector("img").getAttribute("src"), "http://ha.local/local/ramka/Albums/Trip/c.jpg");
  assert.match(text(host), /Trip C/);
});

test("no photo of the card's shape at or after the current one: the current photo, cropped", async () => {
  const host = await mounted("tall", 2);
  assert.match(host.shadowRoot.querySelector("img").getAttribute("src"), /image_proxy/);
});

test("the picture URL changes with the image entity's state, so a new photo is not the cached one", async () => {
  const { pictureOf } = await import("./base.js");
  const ctx = { hass: { hassUrl: (p) => "http://ha" + p } };
  const a = pictureOf(ctx, { available: true, value: "2026-12-08T16:49:35", attrs: { entity_picture: "/api/image_proxy/image.x?token=t" } });
  const b = pictureOf(ctx, { available: true, value: "2026-12-08T16:50:05", attrs: { entity_picture: "/api/image_proxy/image.x?token=t" } });
  assert.notEqual(a, b);
  assert.match(a, /^http:\/\/ha\/api\/image_proxy\/image\.x\?token=t&v=2026-12-08T16%3A49%3A35$/);
});

test("the selected portrait's camera follows the tile, including when EXIF is switched off", async () => {
  clearIndexes();
  const host = hostOf();
  const hass = demoHass({ ...series(0), "input_text.r_photo": { state:P("a"),attributes:{} } });
  const ctx = ctxOf(hass);
  globalThis.fetch = async () => ({ ok:true, json:async () => ({photos:INDEX.photos.map(p => ({
    ...p, camera:p.width<p.height ? "Portrait" : "Wide", iso:"ISO 400", gps:"private",
  }))}) });
  const w = mount(host, ctx, shaped("tall",0));
  await loadIndex("/local/ramka/index.json");
  const img = host.shadowRoot.querySelector("img");
  assert.doesNotMatch(text(host), /ISO/);
  w.update({...ctx,settings:{photo_exif:"on"}});
  assert.match(text(host), /Portrait · ISO 400/);
  assert.doesNotMatch(text(host), /private|Wide/);
  w.update(ctx);
  assert.doesNotMatch(text(host), /ISO/);
  assert.equal(host.shadowRoot.querySelector("img"),img);
  w.destroy();
});
