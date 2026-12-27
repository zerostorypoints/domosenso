import { test } from "node:test";
import assert from "node:assert/strict";
import { createBatch } from "./ambient-batch.js";

const photos = {image:"image.a",albums:"sensor.albums",index:"/local/demo/index.json",seconds:"input_number.time"};
const ids = ["overview","climate","air","status","plants","photos","plan"];
const entries = Array.from({length:6},(_,i) => ({folder:"A",path:"A/"+i+".jpg"}));
const ctx = (chosen=["A"]) => ({config:{photos},settings:{rotate:true,photo_mode:"interleaved"},
  state:id => ({available:!!chosen,value:"10",attrs:{chosen}})});
const make = (readIndex=async()=>entries) => createBatch({readIndex,refresh:()=>{},random:()=>.5});
test("two passes include two breaks without shared writes", async () => {
  const b = make();
  const stops = ids.map(key=>({key,page:key,dwellsMs:key==="plants"?[10000,10000]:[20000]}));
  for (let n=1;n<=2;n++) {
    b.sync(ctx(),n,ids);
    await Promise.resolve();
    const list = b.arrange(stops);
    let t=0;
    const times = [], paths = [];
    for (const s of list) s.dwellsMs.forEach((ms,i)=>{
      times.push(t);
      if (s.page==="photos") paths.push(b.picture(s.key,i).url);
      t += ms / 1000;
    });
    assert.deepEqual([...times,t],[0,20,40,60,70,80,100,110,120,130,140,150,170]);
    assert.equal(new Set(paths).size,5);
    assert.equal(b.picture("overview",0).url,paths[0]);
  }
  assert.equal(b.sync({...ctx(),settings:{rotate:false}},3,ids),false);
  assert.equal(b.sync(ctx(),4,["overview","photos"]),false);
});
test("photos of the breaks do not come again before the set number", async () => {
  const many = Array.from({length:40},(_,i) => ({folder:"A"+i%4,path:"A"+i%4+"/"+i+".jpg"}));
  const b = createBatch({readIndex:async()=>many,refresh:()=>{}});
  const c = {config:{photos:{...photos,repeat:"input_number.repeat"}},settings:{rotate:true,photo_mode:"interleaved"},
    state:id => ({available:true,value:id === "input_number.repeat" ? "30" : "10",attrs:{all:true,chosen:[]}})};
  const seen = [];
  for (let n=1;n<=20;n++) {
    b.sync(c,n,ids);
    await Promise.resolve();
    for (const [key,count] of [["break-1",2],["break-2",3]]) for (let i=0;i<count;i++) seen.push(b.picture(key,i).url);
  }
  const last = new Map();
  seen.forEach((url,i) => { assert.ok(!(i - last.get(url) <= 30), url); last.set(url,i); });
});
test("revocation beats load completion, late index waits until next pass", async () => {
  for (const invalidate of [b=>b.atBoundary(),b=>b.sync(ctx(null),1,ids),b=>b.sync(ctx(["B"]),1,ids),b=>b.destroy()]) {
    let finish;
    const b = make(()=>new Promise(r=>{finish=r;}));
    b.sync(ctx(),1,ids);
    invalidate(b);
    finish(entries);
    await Promise.resolve();
    assert.equal(b.picture("overview",0), null);
  }
});
test("one replacement before skipping the failed picture", async () => {
  const b = make();
  b.sync(ctx(),1,ids);
  await Promise.resolve();
  const old = b.picture("break-1",0);
  b.failed(old);
  assert.notEqual(b.picture("break-1",0).url, old.url);
  b.failed(b.picture("break-1",0));
  assert.equal(b.picture("break-1",1),null);
  b.sync(ctx(["B"]),1,ids);
  assert.equal(b.picture("break-2",0),null);
});

test("preload stays inside the chosen group, drops references on permission change", async () => {
  const preloads = [];
  const b = createBatch({ readIndex:async()=>entries, random:()=>.5, refresh(){},
    preload: url => {preloads.push(url); return () => preloads.push(null);} });
  b.sync(ctx(),1,ids);
  await Promise.resolve();
  b.prepare("break-1",0);
  assert.deepEqual(preloads,[b.picture("break-1",1).url]);
  b.prepare("break-1",0);
  b.sync(ctx(null),1,ids);
  assert.deepEqual(preloads,[preloads[0],null]);
  b.destroy();
});

test("a removed folder invalidates a pending nested selection, even if chosen survived", async () => {
  let done;
  const b = make(() => new Promise(r => { done = r; }));
  const nested = available => ({...ctx(), state:()=>({available:true,attrs:{chosen:["A/B"],all:false,available}})});
  b.sync(nested(["A","A/B"]),1,ids);
  b.sync(nested(["A"]),1,ids);
  done([{folder:"A/B",path:"A/B/leaf.jpg"}]);
  await Promise.resolve();
  assert.equal(b.picture("overview",0),null);
});
