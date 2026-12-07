import { test, mock } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import "./ramka-start-card.js";

const CFG = { frontend: "input_select.r_ng_wall_frontend", classic: "/dashboard-ramka/ramka", ng: "/ramka-ng-en/wall" };

// A start card on a recording location: history.replaceState and the dispatched events.
function run(cfg, states) {
  const log = { paths: [], events: [] };
  const origReplace = window.history.replaceState.bind(window.history);
  window.history.replaceState = (s, t, path) => log.paths.push(path);
  const onEvent = (e) => log.events.push({ type: e.type, detail: e.detail });
  window.addEventListener("location-changed", onEvent);
  const card = document.createElement("ramka-start-card");
  card.setConfig(cfg);
  document.body.append(card);
  card.hass = { language: "en", states };
  const again = () => { card.hass = { language: "en", states: { ...states } }; };
  const done = () => { window.history.replaceState = origReplace; window.removeEventListener("location-changed", onEvent); };
  return { card, log, again, done };
}

test("the helper says ng: replaceState to the NG path and a location-changed event", () => {
  const { log, done } = run(CFG, { [CFG.frontend]: { state: "ng", attributes: {} } });
  done();
  assert.deepEqual(log.paths, ["/ramka-ng-en/wall"]);
  assert.deepEqual(log.events, [{ type: "location-changed", detail: { replace: true } }]);
});

test("classic and any other value go to today's Ramka", () => {
  for (const states of [{ [CFG.frontend]: { state: "classic", attributes: {} } }, { [CFG.frontend]: { state: "unavailable", attributes: {} } }]) {
    const { log, done } = run(CFG, states);
    done();
    assert.deepEqual(log.paths, ["/dashboard-ramka/ramka"]);
  }
});

test("a screen without a frontend helper (null) goes to today's Ramka", () => {
  const { log, done } = run({ ...CFG, frontend: null }, {});
  done();
  assert.deepEqual(log.paths, ["/dashboard-ramka/ramka"]);
});

test("it navigates once per load, however often hass changes", () => {
  const { log, again, done } = run(CFG, { [CFG.frontend]: { state: "ng", attributes: {} } });
  again(); again();
  done();
  assert.equal(log.paths.length, 1);
  assert.equal(log.events.length, 1);
});

test("it shows a short line while it forwards, and a config without paths is refused", () => {
  const { card, done } = run(CFG, { [CFG.frontend]: { state: "ng", attributes: {} } });
  done();
  assert.match(card.shadowRoot.textContent, /Opening the Ramka/);
  assert.throws(() => document.createElement("ramka-start-card").setConfig({ frontend: null }), /classic/);
});

test("a helper not in hass yet is waited for: arriving as ng within 5 s goes to NG", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const { card, log, done } = run(CFG, {});
  try {
    mock.timers.tick(3000);
    assert.deepEqual(log.paths, []);
    card.hass = { language: "en", states: { [CFG.frontend]: { state: "ng", attributes: {} } } };
    assert.deepEqual(log.paths, ["/ramka-ng-en/wall"]);
    mock.timers.tick(5000);
    assert.equal(log.paths.length, 1);
  } finally { done(); mock.timers.reset(); }
});

test("a helper still missing after 5 s goes to today's Ramka", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const { card, log, done } = run(CFG, {});
  try {
    card.hass = { language: "en", states: {} };
    mock.timers.tick(4999);
    assert.deepEqual(log.paths, []);
    mock.timers.tick(1);
    assert.deepEqual(log.paths, ["/dashboard-ramka/ramka"]);
    card.hass = { language: "en", states: { [CFG.frontend]: { state: "ng", attributes: {} } } };
    assert.equal(log.paths.length, 1);
  } finally { done(); mock.timers.reset(); }
});
