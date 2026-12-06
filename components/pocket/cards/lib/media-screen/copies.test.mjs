// SPEC-068: Pocket's Lyrics, Sound and Week read the media screen's own code, copied verbatim into
// this folder (a card is served from its own component's install path, so it cannot import another
// component's file). A change to media-screen's lib is copied here in the same pull request.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const here = new URL("./", import.meta.url);
const source = new URL("../../../../media-screen/cards/lib/", import.meta.url);

test("every copy equals media-screen's file", () => {
  const copies = readdirSync(here).filter((f) => f.endsWith(".js"));
  assert.deepEqual(copies.sort(), ["accents.js", "dose.js", "dynamics.js", "format.js", "lyrics.js", "source.js", "week.js"]);
  for (const file of copies) {
    assert.equal(readFileSync(new URL(file, here), "utf8"), readFileSync(new URL(file, source), "utf8"),
      `lib/media-screen/${file} differs from components/media-screen/cards/lib/${file}: copy it again`);
  }
});
