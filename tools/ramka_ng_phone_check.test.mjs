import { test } from "node:test";
import assert from "node:assert/strict";
import { cases, judge, KNOWN, PHONES, tabletCases } from "./ramka_ng_phone_check.mjs";

const found = (name, page = {}, shell = []) => ({ name, verdict: "OK", shell, page });

test("the shell always has to pass; a page's rule only where KNOWN does not name it", () => {
  const known = { "page-a": ["cut"] };
  assert.deepEqual(judge([found("page-a-390x844", { cut: ["x"], small: [] })], { known }).failed, []);
  assert.deepEqual(judge([found("page-a-390x844", { small: ["x"] })], { known }).failed, ["page-a-390x844"]);
  assert.deepEqual(judge([found("page-a-390x844", {}, ["menu: it is missing"])], { known }).failed, ["page-a-390x844"]);
  assert.deepEqual(judge([{ name: "page-a-390x844", failed: "timed out" }], { known }).failed, ["page-a-390x844"]);
});

test("a full run names what KNOWN no longer needs", () => {
  assert.match(judge([found("page-a-390x844")], { known: { "page-a": ["cut"] }, full: true }).lines.at(-1), /note page-a: nothing breaks "cut"/);
});

test("every page is looked at on a phone in both positions, and KNOWN names only cases that exist", () => {
  const names = cases().map((c) => c.name);
  assert.equal(new Set(names).size, names.length);
  for (const p of ["home", "controls", "climate", "air", "weather", "energy", "appliances", "music", "photos", "plants", "status", "calendar", "settings"]) {
    for (const size of ["390x844", "844x390"]) assert.ok(names.includes(`page-${p}-${size}`), `${p} ${size}`);
  }
  for (const page of Object.keys(KNOWN)) assert.ok(names.some((n) => n.replace(/-\d+x\d+$/, "") === page), page);
  assert.ok(cases().every((c) => PHONES[c.size]) && tabletCases().every((c) => !PHONES[c.size]));
});
