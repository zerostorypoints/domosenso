import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { restingCount } from "./appliance-tile.js";
import en from "../../../translations/en.json" with { type: "json" };

const ctx = { lang: "en", t: (key, vars = {}) => (key.split(".").reduce((o, k) => o?.[k], en) ?? key).replace("{count}", vars.count) };
test("the number of machines at rest does not say of an unknown one that it does not run", () => {
  assert.equal(restingCount(ctx, [{ state: "ready" }, { state: "off" }]), "2 not running");
  assert.equal(restingCount(ctx, [{ state: "ready" }, { state: "no_data" }]), "2 more");
});
