import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHass, ctxOf, hostOf, text } from "./testing/demo.mjs";
import { mount } from "./photo-card.js";

const opts = { image: "image.r_photo", path: "input_text.r_photo" };

test("photo card shows the photo with its event and date", () => {
  const host = hostOf();
  const w = mount(host, ctxOf(demoHass()), opts);
  const img = host.shadowRoot.querySelector("img");
  assert.equal(img.getAttribute("src"), "http://ha.local/api/image_proxy/image.r_photo?token=x");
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
