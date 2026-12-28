import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraText, jpegCamera, cameraLine } from "./photo-details.js";

function sample(le) {
  const d = new DataView(new ArrayBuffer(100));
  const short = (p, value) => d.setUint16(12+p, value, le);
  const long = (p, value) => d.setUint32(12+p, value, le);
  d.setUint16(0, 0xffd8);
  d.setUint16(2, 0xffe1);
  d.setUint16(4, 96);
  d.setUint32(6, 0x45786966);
  short(0, le ? 0x4949 : 0x4d4d);
  short(2, 42);
  long(4, 8);
  short(8, 2);
  short(10, 272); short(12, 2); long(14, 6); long(18, 70);
  short(22, 34665); short(24, 4); long(26, 1); long(30, 38);
  short(38, 2);
  short(40, 34855); short(42, 3); long(44, 1); short(48, 80);
  short(52, 33434); short(54, 5); long(56, 1); long(60, 76);
  new Uint8Array(d.buffer, 82).set(new TextEncoder().encode("Model"));
  long(76, 1); long(80, 250);
  return d.buffer;
}

test("JPEG reader accepts both TIFF byte orders and ignores missing or invalid headers", () => {
  for (const le of [true,false]) {
    const b = sample(le);
    assert.equal(jpegCamera(b), "Model · 1/250 s · ISO 80");
    for (let n=0; n<b.byteLength; n++) assert.equal(jpegCamera(b.slice(0,n)), "");
    new DataView(b).setUint32(16, 0xffffffff, le);
    assert.equal(jpegCamera(b), "");
  }
  assert.equal(jpegCamera(new ArrayBuffer(500)), "");
  assert.equal(cameraText({ camera:" Camera ", lens:"", aperture:"f/2", gps:"address", serial:"123", iso:{} }), "Camera · f/2");
});

test("late results cannot overwrite an indexed photo, disabled and indexed displays perform no reads", async () => {
  const line = cameraLine();
  const el = { textContent:"" };
  let reads = 0, finish;
  const blob = {slice(){ reads++; return { arrayBuffer:()=>new Promise(r => {finish=r;}) }; }};
  const on = {settings:{photo_exif:"on"}};
  line.show(el, {}, {blob});
  line.show(el, on, {index:"/index.json",blob});
  assert.equal(reads,0);
  line.show(el, on, {blob});
  line.show(el, on, {blob});
  assert.equal(reads,1);
  line.show(el, on, {entry:{camera:"New"}});
  finish(sample(true));
  await new Promise(resolve => setTimeout(resolve,0));
  assert.equal(el.textContent,"New");
  line.show(el, {}, {entry:{camera:"New"}});
  assert.equal(el.textContent,"");
  line.destroy();
});

test("a direct gallery reads only same-origin media, with a byte limit and no redirects", async t => {
  const line = cameraLine(), el = {};
  const on = {settings:{photo_exif:"on"}};
  const fetch = t.mock.method(globalThis,"fetch",async () => new Response(sample(false)));
  const old = globalThis.location;
  globalThis.location = new URL("https://example.test/");
  try {
    for(const url of ["https://other.test/media/a.jpg","/api/config","/media/../api/config","data:image/jpeg;base64,abc"]) {
      line.show(el,on,{url});
    }
    assert.equal(fetch.mock.callCount(),0);
    line.show(el,on,{url:"/media/library/a.jpg"});
    await new Promise(resolve => setTimeout(resolve,10));
    assert.equal(el.textContent,"Model · 1/250 s · ISO 80");
    const options = fetch.mock.calls[0].arguments[1];
    assert.equal(options.headers.Range,"bytes=0-262143");
    assert.equal(options.redirect,"error");
    line.destroy();
  } finally { if(old) globalThis.location=old; else delete globalThis.location; }
});
