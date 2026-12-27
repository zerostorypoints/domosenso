import assert from "node:assert/strict";
import { test } from "node:test";
import { wholeTile } from "./tile.mjs";

const answer = (body, status = 200) => async () => new Response(body, { status });

test("a tile with a body is returned", async () => {
  const data = await wholeTile("https://tiles.test/8/1/2", { get: answer("abc") });
  assert.equal(data.byteLength, 3);
});

test("a missing tile is an error, not a hole in the map", async () => {
  await assert.rejects(wholeTile("https://tiles.test/8/1/2", { get: answer("none", 404) }), /8\/1\/2: 404/);
});

test("an empty tile is an error: the server answers 200 for a tile it does not have", async () => {
  await assert.rejects(wholeTile("https://tiles.test/8/1/2", { get: answer("") }), /8\/1\/2: empty/);
});
