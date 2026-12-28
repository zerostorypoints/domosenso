import test from "node:test";
import assert from "node:assert/strict";
import { darkText, photoCaption } from "./photo-presentation.js";

test("the header and caption can lie on opposite backgrounds", () => {
  const pale = [248,248,248,255], night = [32,32,32,255];
  assert.equal(darkText(pale, .26), true);
  assert.equal(darkText(night, 0), false);
  assert.equal(darkText([136,136,136,255], 0), true);
  assert.equal(darkText([136,136,136,255], .34), false);
  assert.equal(darkText([]), false);
});

test("album and date are independent and fixed colours need no image access", () => {
  const nodes = { b:{}, span:{}, ".photo-camera":{} };
  const root = { dataset:{}, querySelector: key => nodes[key] };
  const caption = photoCaption(root);
  const cap = { title:"Summer", date:"2025" };
  caption.show({settings:{photo_date:"off", photo_ink:"dark"}}, cap, {});
  assert.deepEqual([nodes.b.textContent,nodes.span.textContent],["Summer",""]);
  assert.equal(root.dataset.captionInk,"dark");
  caption.show({settings:{photo_title:"off"}}, cap, {});
  assert.deepEqual([nodes.b.textContent,nodes.span.textContent],["","2025"]);
  assert.equal(root.dataset.captionInk,"light");
  caption.destroy();
});
