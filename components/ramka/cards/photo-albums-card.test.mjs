import { test } from "node:test";
import assert from "node:assert/strict";
import "./testing/dom-env.mjs";
import { albumDate, sortAlbums } from "./photo-albums-card.js";

const ENTITY = "sensor.ramka_photo_albums";
const SCRIPT = ["script", "ramka_photo_albums_set"];

function makeCard({ available = [], counts, chosen = [], all, lang = "en" } = {}) {
  const calls = [];
  const card = document.createElement("photo-albums-card");
  card.setConfig({ entity: ENTITY, script: "script.ramka_photo_albums_set" });
  const attributes = { available, ...(counts ? { counts } : {}), chosen, ...(all === undefined ? {} : { all }) };
  card.hass = { locale: { language: lang }, states: { [ENTITY]: { state: String(chosen.length), attributes } },
                callService: (...args) => calls.push(args) };
  document.body.append(card);
  return { card, calls };
}

const text = (card, sel) => card.shadowRoot.querySelector(sel).textContent;
const open = (card) => {
  card.shadowRoot.querySelector("button.choose").click();
  return card.shadowRoot.querySelector("dialog.album-picker");
};
const rows = (dialog) => [...dialog.querySelectorAll("ul label")].map((l) => [l.querySelector("span").textContent, l.querySelector("input").checked]);
const box = (dialog, name) => [...dialog.querySelectorAll("ul input")].find((b) => b.dataset.name === name);
const tick = (input) => {
  input.checked = !input.checked;
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
};
const choose = (dialog, name, value) => {
  const select = dialog.querySelector(`select[name=${name}]`);
  select.value = value;
  select.dispatchEvent(new window.Event("change"));
};
const filter = (dialog, value) => {
  const search = dialog.querySelector("input[name=filter]");
  search.value = value;
  search.dispatchEvent(new window.Event("input"));
};
const save = (dialog) => dialog.querySelector("button.save").click();

test("an album's date: a day, a span's first day, a year first, a year anywhere, none", () => {
  assert.equal(albumDate("01.02.2024 Paris"), Date.UTC(2024, 1, 1));
  assert.equal(albumDate("14.08-16.08.2023 trip"), Date.UTC(2023, 7, 14));
  assert.equal(albumDate("2025-05-04 x"), Date.UTC(2025, 4, 4));
  assert.equal(albumDate("2019 Lisbon"), Date.UTC(2019, 0, 1));
  assert.equal(albumDate("Summer 2021"), Date.UTC(2021, 0, 1));
  assert.equal(albumDate("Family"), null);
  assert.equal(albumDate("40.13.2024 nonsense"), null);
});

test("sorting: by date either way (undated last), by name either way", () => {
  const names = ["Family", "01.02.2024 Paris", "05.07.2023 pool", "2025 Oslo"];
  assert.deepEqual(sortAlbums(names, "newest"), ["2025 Oslo", "01.02.2024 Paris", "05.07.2023 pool", "Family"]);
  assert.deepEqual(sortAlbums(names, "oldest"), ["05.07.2023 pool", "01.02.2024 Paris", "2025 Oslo", "Family"]);
  assert.deepEqual(sortAlbums(["b", "a10", "a9"], "az"), ["a9", "a10", "b"]);
  assert.deepEqual(sortAlbums(["b", "a10", "a9"], "za"), ["b", "a10", "a9"]);
});

test("the card sums the choice up: all, some with the newest names, chosen ones gone", () => {
  assert.equal(text(makeCard({ available: ["a", "b"] }).card, ".summary"), "All albums (2)");
  const { card } = makeCard({ available: ["2021 a", "2022 b", "2023 c", "2024 d", "x"], chosen: ["2021 a", "2022 b", "2023 c", "2024 d", "gone"] });
  assert.equal(text(card, ".summary"), "4 of 5 albums");
  assert.equal(text(card, ".names"), "2024 d, 2023 c, 2022 b and 1 more");
  assert.match(text(card, ".warn"), /1$/);
  assert.equal(text(makeCard().card, ".summary"), "No albums in the photo folder yet.");
});

test("ticking changes the draft only; Save writes it once, Cancel drops it", () => {
  const { card, calls } = makeCard({ available: ["a", "b", "c"], chosen: ["b"], all: false });
  let dialog = open(card);
  tick(box(dialog, "a"));
  tick(box(dialog, "b"));
  assert.equal(calls.length, 0);
  assert.equal(text(card, ".count"), "1 of 3 selected");
  dialog.querySelector("button.cancel").click();
  assert.equal(card.shadowRoot.querySelector("dialog"), null);
  dialog = open(card);
  assert.equal(box(dialog, "a").checked, false);
  tick(box(dialog, "c"));
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["b", "c"], all_albums: false }]]);
});

test("a tick leaves the rows and their scroll alone; an update waits while the picker is open", () => {
  const { card } = makeCard({ available: ["a", "b", "c"], chosen: ["a"], all: false });
  const dialog = open(card);
  const first = dialog.querySelector("ul li");
  tick(box(dialog, "b"));
  assert.equal(dialog.querySelector("ul li"), first);
  card.hass = { ...card._hass, states: { [ENTITY]: { attributes: { available: ["a", "b", "c", "d"], chosen: [], all: true } } } };
  assert.equal(card.shadowRoot.querySelector("dialog"), dialog);
  assert.equal(box(dialog, "b").checked, true);
  dialog.querySelector("button.cancel").click();
  assert.equal(text(card, ".summary"), "All albums (4)");
});

test("under All albums every box is ticked; unticking a few keeps the rest as a choice", () => {
  const { card, calls } = makeCard({ available: ["a", "b", "c", "d"], chosen: ["c"], all: true });
  const dialog = open(card);
  assert.deepEqual(rows(dialog).map(([, on]) => on), [true, true, true, true]);
  tick(box(dialog, "b"));
  assert.equal(dialog.querySelector("input[name=all]").checked, false);
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["a", "c", "d"], all_albums: false }]]);
});

test("All albums on keeps the earlier ticks for later; off brings them back", () => {
  const { card, calls } = makeCard({ available: ["a", "b"], chosen: ["a"], all: false });
  const dialog = open(card);
  tick(dialog.querySelector("input[name=all]"));
  assert.deepEqual(rows(dialog).map(([, on]) => on), [true, true]);
  tick(dialog.querySelector("input[name=all]"));
  assert.deepEqual(rows(dialog).map(([, on]) => on), [true, false]);
  tick(dialog.querySelector("input[name=all]"));
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["a"], all_albums: true }]]);
});

test("nothing ticked does not save", () => {
  const { card, calls } = makeCard({ available: ["a"], chosen: ["a"], all: false });
  const dialog = open(card);
  tick(box(dialog, "a"));
  assert.equal(dialog.querySelector("button.save").disabled, true);
  assert.ok(text(card, ".hint").length > 0);
  save(dialog);
  assert.equal(calls.length, 0);
});

test("filter, show and sort; select all and deselect all of what is shown", () => {
  const available = ["01.02.2024 Paris", "02.09.2022 Rome", "05.07.2023 Rome beach", "Family"];
  const { card, calls } = makeCard({ available, chosen: ["Family"], all: false });
  const dialog = open(card);
  assert.deepEqual(rows(dialog).map(([n]) => n), ["01.02.2024 Paris", "05.07.2023 Rome beach", "02.09.2022 Rome", "Family"]);
  choose(dialog, "sort", "oldest");
  assert.equal(rows(dialog)[0][0], "02.09.2022 Rome");
  filter(dialog, "rome");
  assert.equal(rows(dialog).length, 2);
  dialog.querySelector("button.select-all").click();
  filter(dialog, "");
  choose(dialog, "show", "chosen");
  assert.deepEqual(rows(dialog).map(([n]) => n), ["02.09.2022 Rome", "05.07.2023 Rome beach", "Family"]);
  choose(dialog, "show", "unchosen");
  assert.deepEqual(rows(dialog).map(([n]) => n), ["01.02.2024 Paris"]);
  choose(dialog, "show", "all");
  filter(dialog, "zzz");
  assert.equal(text(card, "ul li.empty"), "No album matches.");
  filter(dialog, "rome");
  dialog.querySelector("button.deselect-all").click();
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["Family"], all_albums: false }]]);
});

test("a chosen album no longer in the folder stays listed, marked, until unticked", () => {
  const { card, calls } = makeCard({ available: ["a"], chosen: ["gone", "a"], all: false });
  const dialog = open(card);
  assert.deepEqual(rows(dialog), [["a", true], ["gone (not found)", true]]);
  tick(box(dialog, "gone"));
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["a"], all_albums: false }]]);
});

test("labels per language; an album name is text, not markup", () => {
  const { card } = makeCard({ available: ["<b>x</b>"], lang: "pl" });
  assert.equal(text(card, "button.choose"), "Wybierz albumy");
  const dialog = open(card);
  assert.equal(dialog.querySelector("label.all span span").textContent, "Wszystkie albumy");
  assert.equal(dialog.querySelector("button.select-all").textContent, "Zaznacz wszystkie");
  assert.equal(card.shadowRoot.querySelectorAll("b").length, 0);
  assert.equal(text(makeCard({ available: ["a"], chosen: ["a"], all: false, lang: "de" }).card, ".summary"), "1 von 1 Alben");
});

// SPEC-057: a folder tree.
const TREE = ["2025", "2025/Lisbon", "2025/Lisbon/Day 1", "2025/Lisbon/Day 2", "2025/Porto", "2026", "2026/Oslo"];
const order = (dialog) => [...dialog.querySelectorAll("ul input")].map((b) => b.dataset.name);

test("the albums show as a tree: siblings sorted within their parent, indented by depth", () => {
  const { card } = makeCard({ available: TREE, chosen: ["2025"] });
  const dialog = open(card);
  choose(dialog, "sort", "az");
  assert.deepEqual(order(dialog), TREE);
  assert.deepEqual(rows(dialog).map(([label]) => label), ["2025", "Lisbon", "Day 1", "Day 2", "Porto", "2026", "Oslo"]);
  const depth = (name) => box(dialog, name).closest("li").dataset.depth;
  assert.deepEqual(["2025", "2025/Lisbon", "2025/Lisbon/Day 1"].map(depth), ["0", "1", "2"]);
  choose(dialog, "sort", "newest");
  assert.deepEqual(order(dialog).slice(0, 2), ["2026", "2026/Oslo"]);
});

test("ticking a folder includes everything below it; Save writes the folder only", () => {
  const { card, calls } = makeCard({ available: TREE, chosen: ["2026"] });
  const dialog = open(card);
  tick(box(dialog, "2025/Lisbon"));
  for (const day of ["2025/Lisbon/Day 1", "2025/Lisbon/Day 2"]) assert.equal(box(dialog, day).checked, true, day);
  assert.equal(box(dialog, "2025/Porto").checked, false);
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2025/Lisbon", "2026"], all_albums: false }]]);
});

test("the filter matches the path and shows the matches with their parents; Select all takes the topmost matches", () => {
  const { card, calls } = makeCard({ available: TREE, chosen: ["2026"] });
  const dialog = open(card);
  choose(dialog, "sort", "az");
  filter(dialog, "lisbon");
  assert.deepEqual(order(dialog), ["2025", "2025/Lisbon", "2025/Lisbon/Day 1", "2025/Lisbon/Day 2"]);
  dialog.querySelector("button.select-all").click();
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2025/Lisbon", "2026"], all_albums: false }]]);
});

test("under All albums the top-level folders are ticked; unticking one keeps the others", () => {
  const { card, calls } = makeCard({ available: TREE, chosen: [], all: true });
  const dialog = open(card);
  assert.equal(box(dialog, "2025/Porto").checked, true);
  tick(box(dialog, "2025"));
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2026"], all_albums: false }]]);
});

test("a tree counts its innermost folders, the same in the summary and in the picker", () => {
  const { card } = makeCard({ available: TREE, chosen: ["2025"] });
  assert.equal(text(card, ".summary"), "3 of 4 albums");
  const dialog = open(card);
  assert.equal(dialog.querySelector(".count").textContent, "3 of 4 selected");
  const all = makeCard({ available: TREE, chosen: [], all: true }).card;
  assert.equal(text(all, ".summary"), "All albums (4)");
});


test("unticking a folder inside a ticked one leaves out only that folder; the ones above stay ticked", () => {
  const { card, calls } = makeCard({ available: TREE, chosen: ["2025", "2026"] });
  const dialog = open(card);
  tick(box(dialog, "2025/Lisbon/Day 1"));
  assert.equal(box(dialog, "2025/Lisbon/Day 1").checked, false);
  assert.equal(box(dialog, "2025/Lisbon/Day 2").checked, true);
  assert.equal(box(dialog, "2025/Porto").checked, true);
  for (const parent of ["2025", "2025/Lisbon"]) {
    assert.equal(box(dialog, parent).checked, true, parent);
    assert.equal(box(dialog, parent).indeterminate, false, parent);
  }
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2025/Lisbon/Day 2", "2025/Porto", "2026"], all_albums: false }]]);
});

test("ticking the last folder left out saves its parent again", () => {
  const { card, calls } = makeCard({ available: TREE, chosen: ["2025/Lisbon/Day 2", "2025/Porto"] });
  const dialog = open(card);
  assert.equal(box(dialog, "2025").checked, true);
  tick(box(dialog, "2025/Lisbon/Day 1"));
  assert.equal(box(dialog, "2025").checked, true);
  assert.equal(box(dialog, "2025").indeterminate, false);
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2025"], all_albums: false }]]);
});

test("unticking a folder with some left out unticks the rest inside it", () => {
  const { card, calls } = makeCard({ available: TREE, chosen: ["2025/Lisbon/Day 2", "2026"] });
  const dialog = open(card);
  tick(box(dialog, "2025"));
  assert.equal(box(dialog, "2025/Lisbon/Day 2").checked, false);
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2026"], all_albums: false }]]);
});

test("under All albums, unticking a folder deep inside keeps everything else", () => {
  const { card, calls } = makeCard({ available: TREE, chosen: [], all: true });
  const dialog = open(card);
  tick(box(dialog, "2025/Lisbon"));
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2025/Porto", "2026"], all_albums: false }]]);
});

test("Deselect all over a filter inside a ticked folder leaves out only the matches", () => {
  const { card, calls } = makeCard({ available: TREE, chosen: ["2025"] });
  const dialog = open(card);
  filter(dialog, "lisbon");
  dialog.querySelector("button.deselect-all").click();
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2025/Porto"], all_albums: false }]]);
});

// Folders with photos of their own (counts) beside the folders inside them.
const OWN = { available: ["2007", "2007/Paris", "2007/Paris/Sources", "2008", "2008/Alps", "2008/Coast"],
              counts: [0, 38, 40, 0, 10, 5] };
const photos = (dialog, name) => box(dialog, name).closest("label").querySelector(".photos").textContent;

test("unticking the only folder inside a folder leaves the folder ticked, with its own photos", () => {
  const { card, calls } = makeCard({ ...OWN, chosen: ["2007", "2008"] });
  const dialog = open(card);
  assert.deepEqual(order(dialog).filter((n) => n.startsWith("2007")), ["2007", "2007/Paris", "2007/Paris/Sources"]);
  tick(box(dialog, "2007/Paris/Sources"));
  for (const above of ["2007", "2007/Paris"]) {
    assert.equal(box(dialog, above).checked, true, above);
    assert.equal(box(dialog, above).indeterminate, false, above);
  }
  assert.equal(photos(dialog, "2007/Paris"), "38 / 78");
  assert.equal(photos(dialog, "2007/Paris/Sources"), "40");
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2007/Paris/.", "2008"], all_albums: false }]]);
});

test("the saved choice opens as it was; ticking the folder inside again takes the whole folder", () => {
  const { card, calls } = makeCard({ ...OWN, chosen: ["2007/Paris/.", "2008"] });
  assert.equal(text(card, ".names"), "2008, 2007 › Paris");
  assert.equal(text(card, ".warn"), "");
  assert.equal(text(card, ".summary"), "3 of 4 albums");
  const dialog = open(card);
  assert.equal(box(dialog, "2007/Paris").checked, true);
  assert.equal(box(dialog, "2007/Paris/Sources").checked, false);
  tick(box(dialog, "2007/Paris/Sources"));
  assert.equal(photos(dialog, "2007"), "78");
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2007", "2008"], all_albums: false }]]);
});

test("unticking a folder unticks everything inside it", () => {
  const { card, calls } = makeCard({ ...OWN, chosen: ["2007/Paris/.", "2008"] });
  const dialog = open(card);
  tick(box(dialog, "2007/Paris"));
  for (const name of ["2007", "2007/Paris", "2007/Paris/Sources"]) assert.equal(box(dialog, name).checked, false, name);
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2008"], all_albums: false }]]);
});

test("a folder that only holds folders stays ticked until the last one inside is unticked", () => {
  const { card } = makeCard({ ...OWN, chosen: ["2007", "2008"] });
  const dialog = open(card);
  tick(box(dialog, "2008/Coast"));
  assert.equal(box(dialog, "2008").checked, true);
  assert.equal(photos(dialog, "2008"), "10 / 15");
  tick(box(dialog, "2008/Alps"));
  assert.equal(box(dialog, "2008").checked, false);
  assert.equal(box(dialog, "2008").indeterminate, false);
});

test("only a folder inside ticked: the folder above does not take in its own photos", () => {
  const { card, calls } = makeCard({ ...OWN, chosen: ["2008"] });
  const dialog = open(card);
  tick(box(dialog, "2007/Paris/Sources"));
  assert.equal(box(dialog, "2007/Paris").checked, false);
  assert.equal(box(dialog, "2007/Paris").indeterminate, true);
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2007/Paris/Sources", "2008"], all_albums: false }]]);
});

test("Select all among the ticked rows does not take in what was left out", () => {
  const { card, calls } = makeCard({ ...OWN, chosen: ["2007/Paris/.", "2008"] });
  const dialog = open(card);
  choose(dialog, "show", "chosen");
  dialog.querySelector("button.select-all").click();
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["2007/Paris/.", "2008"], all_albums: false }]]);
});

test("without counts no number shows; own photos of a folder with none left inside are the folder", () => {
  const { card } = makeCard({ available: ["2007", "2007/Paris"], chosen: ["2007/Paris/."] });
  assert.equal(text(card, ".warn"), "");
  const dialog = open(card);
  assert.equal(box(dialog, "2007/Paris").checked, true);
  assert.equal(photos(dialog, "2007/Paris"), "");
});

test("a folder's own photos moved into a folder inside it: that folder is not taken in", () => {
  const { card, calls } = makeCard({ available: ["A", "A/x", "B"], counts: [0, 5, 3], chosen: ["A/.", "B"] });
  const dialog = open(card);
  assert.equal(box(dialog, "A").checked, false);
  assert.equal(box(dialog, "A/x").checked, false);
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["B"], all_albums: false }]]);
});

test("without counts a saved folder with some left out stays as it was", () => {
  const { card, calls } = makeCard({ available: ["A", "A/x", "B"], chosen: ["A/.", "B"] });
  const dialog = open(card);
  assert.equal(box(dialog, "A").checked, true);
  assert.equal(box(dialog, "A/x").checked, false);
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["A/.", "B"], all_albums: false }]]);
});

test("a folder that is gone and had some left out is listed, marked, and can be unticked", () => {
  const { card } = makeCard({ available: ["B"], counts: [3], chosen: ["Gone/.", "B"] });
  const dialog = open(card);
  assert.deepEqual(rows(dialog).find(([label]) => label.startsWith("Gone")), ["Gone (not found)", true]);
  tick(box(dialog, "B"));
  tick(box(dialog, "Gone/."));
  assert.equal(dialog.querySelector("button.save").disabled, true);
});

test("under All albums, unticking a folder below one ticked before leaves it out", () => {
  const { card, calls } = makeCard({ available: ["A", "A/x", "A/x/1", "A/x/2", "B"], chosen: ["A/x"], all: true });
  const dialog = open(card);
  tick(box(dialog, "A/x/1"));
  assert.equal(box(dialog, "A/x/1").checked, false);
  save(dialog);
  assert.deepEqual(calls, [[...SCRIPT, { chosen: ["A/x/2", "B"], all_albums: false }]]);
});
