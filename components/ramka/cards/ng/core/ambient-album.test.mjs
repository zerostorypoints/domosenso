import { test } from "node:test";
import assert from "node:assert/strict";
import { boundaries, splitPhotos, drawAlbum, localPath } from "./ambient-album.js";

test("interior boundaries and short albums", () => {
  assert.deepEqual(boundaries(["overview","climate","air","status","plants","plan"]), [3,5]);
  assert.deepEqual(boundaries(["plants","overview","plan","air"]), [1,3]);
  assert.deepEqual(boundaries(["overview","plan"]), [1]);
  assert.deepEqual(boundaries(["overview"]), []);
  assert.deepEqual([0,1,2,3,4,5,8].map(n => splitPhotos(n,2)), [[],[1],[2],[3],[2,2],[2,3],[2,3]]);
  assert.deepEqual(splitPhotos(8,1),[3]);
});
const a = Array.from({length:7}, (_,i) => ({folder:"Trip/Sea",path:"Trip/Sea/"+i+".jpg"}));
const entries = [...a,a[0],{folder:"Trips",path:"Trips/1.jpg"},{folder:"Trip/Sea/Blue",path:"short.jpg"}];
test("nested selection never widens, original folder decides membership", () => {
  const draw = chosen => drawAlbum(entries, {all:false,chosen}, null, 2, () => 0);
  assert.equal(draw(["Missing"]),null);
  assert.equal(draw([]),null);
  assert.equal(draw(["Trip/Sea/Blue"]).groups[0][0].path,"short.jpg");
  const d = draw(["Trip","Trip/Sea/Blue"]);
  assert.equal(d.album,"Trip");
  assert.deepEqual(d.groups.map(g => g.length),[2,3]);
  assert.deepEqual(new Set([...d.groups.flat(),...d.reserve]), new Set(a));
});
test("albums have equal chances and skip the previous album", () => {
  const draw = (r,prev) => drawAlbum(entries,{all:true,chosen:[]},prev,2,()=>r);
  assert.equal(draw(.49).album,"Trip");
  assert.equal(draw(.50).album,"Trips");
  assert.equal(draw(.50,"Trips").album,"Trip");
});
test("only paths under the configured local index", () => {
  const idx = "/local/album/index.json";
  for (const bad of ["", "../secret", "%2e%2e/x", "a%2Fb", "a\\b", "/x", "https://example.org/x", "a//b", "%00x"]) {
    assert.equal(localPath(idx,bad),null);
  }
  assert.equal(localPath("//remote/index.json","ok.jpg"),null);
  assert.equal(localPath(idx,"Album A/b #2.jpg"),"/local/album/Album%20A/b%20%232.jpg");
});
