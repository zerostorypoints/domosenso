// Signed-in synthetic HA proof. The Python runner passes temporary credentials over stdin.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const { chromium } = createRequire(path.resolve("website/package.json"))("playwright-core");
const { tokens, phase, out } = JSON.parse(fs.readFileSync(0, "utf8"));
assert.equal(new URL(tokens.hassUrl).hostname, "127.0.0.1");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
page.setDefaultTimeout(12000);
const snap = name => page.screenshot({ path: path.join(out, phase + "-" + name + ".png") });
const app = page.locator("ramka-app").first();
const helper = (key, value) => app.evaluate(async (element, {key, value}) => {
  const hass = document.querySelector("home-assistant").hass;
  const id = element._config.helpers[key];
  const domain = id.split(".")[0];
  if (domain === "input_text") await hass.callService(domain, "set_value", { entity_id: id, value });
  else await hass.callService(domain, "select_option", { entity_id: id, option: value });
}, { key, value });
const open = async (dashboard = "ramka-ng-en") => {
  await page.goto(tokens.hassUrl + "/" + dashboard + "/wall");
  await app.locator(".stage").waitFor();
  await helper("ui", "dashboard");
  await helper("page", "air/4h");
  await app.locator(".air-rooms .aroom").first().waitFor();
};
const history = [];
page.on("websocket", socket => {
  const pending = new Map();
  socket.on("framesent", ({payload}) => {
    if (typeof payload !== "string" || !payload.includes("history/history_during_period")) return;
    const req = JSON.parse(payload);
    if (req.type === "history/history_during_period") pending.set(req.id, req);
  });
  socket.on("framereceived", ({payload}) => {
    if (!pending.size || typeof payload !== "string" || !payload.startsWith("{") && !payload.startsWith("[")) return;
    for (const reply of [JSON.parse(payload)].flat()) {
      const req = pending.get(reply.id);
      if (!req) continue;
      pending.delete(reply.id);
      history.push({ entities: req.entity_ids, hours: (Date.parse(req.end_time) - Date.parse(req.start_time)) / 3600000,
        values: Object.fromEntries(Object.entries(reply.result ?? {}).map(([k, rows]) => [k, rows.map(r => r.s)])) });
    }
  });
});
const waitForText = async (locator, text) => locator.filter({hasText:text}).first().waitFor();
const pm = app.locator('[data-k="pm2_5"]');
const title = app.locator(".air-chart [data-title]");
const bedroom = app.locator('[data-room="bedroom"]').first();
const desk = app.locator('[data-station="desk"]');
const series = "sensor.office_desk_pm";
const waitPlot = () => app.locator(".air-chart path.ln").first().waitFor({state:"attached"});
const note = app.locator(".air-rooms .note");
// The viewer cannot change its own grants. Feed controlled HA snapshots to a
// second real card. Never edit the viewer, registry or permissions on the server.
async function controlledUpdates() {
  await app.evaluate((source, id) => {
    const probe = document.createElement("ramka-app");
    probe.id = "m1-probe";
    probe.style.cssText = "position:fixed;inset:0;z-index:9999;background:white";
    probe.setConfig(source._config);
    document.body.append(probe);
    const h = source._hass;
    probe.hass = { ...h, locale:{...h.locale, language:"pl"}, callWS:async () => ({}),
      entities:{...h.entities, [id]:{device_id:"original"}} };
  }, series);
  const probe = page.locator("#m1-probe");
  const tile = probe.locator('[data-k="pm2_5"]');
  const select = () => probe.locator(".aroom").filter({hasText:"Desk"}).first().click();
  await select();
  await waitForText(probe.locator(".air-chart [data-note]"), "Historia niedostępna");
  assert.equal(Number(await tile.locator(".n").innerText()), 33);
  const names = await probe.locator(".aroom:visible .nm").allInnerTexts();
  assert.equal(new Set(names).size, names.length);
  await snap("simulated-pl");
  const cases = [];
  for (const mode of ["unavailable", "hidden", "revoked", "replacement"]) {
    await probe.evaluate((el, {mode, id}) => {
      const h = el._hass;
      el.original ??= h;
      const { states, entities } = el.original;
      const helper = el._config.air.rooms.flatMap(g => g.tiles).find(t => t.entity === id).show;
      const next = { ...states };
      if (mode === "unavailable") next[id] = {...states[id], state:"unavailable"};
      if (mode === "hidden") next[helper] = {...states[helper], state:"off"};
      if (mode === "revoked") delete next[id];
      el.hass = {...h, states:next, entities: mode === "replacement" ? {...entities, [id]:{device_id:"new"}} : entities};
    }, {mode, id:series});
    if (mode === "unavailable") assert.equal(await tile.locator(".n").innerText(), "—");
    else assert.equal(await tile.count(), 0, mode);
    assert.equal(await probe.locator(".air-chart circle").count(), 0, mode);
    cases.push(mode);
  }
  await probe.evaluate(el => el.remove());
  return ["pl", "no-history", ...cases];
}

async function proveCandidate() {
  const window = app.locator('[data-station="window"]');
  await window.click();
  await waitForText(note, "88");
  await desk.click();
  await waitForText(title, "Desk");
  await waitPlot();
  assert.equal(Number(await pm.locator(".n").innerText()), 33);
  assert.doesNotMatch(await note.innerText(), /88/);
  assert.equal(await app.locator('[data-k="co2"]').count(), 0);
  // Recover the plotted value from the positions of the two known limit lines.
  const plotted = await app.locator(".air-chart svg.ach").evaluate(svg => {
    const [raised, high] = [...svg.querySelectorAll(".thr")].map(el => Number(el.getAttribute("y1")));
    return 15 + 20 * (raised - Number(svg.querySelector("circle").getAttribute("cy"))) / (raised - high);
  });
  assert.ok(Math.abs(plotted - 33) < 0.1, String(plotted));
  await snap("desk");
  for (const hours of [4,24]) {
    if (hours === 24) {
      await helper("page","air/24h");
      await waitForText(app.locator(".air-chart [data-note]"), "24");
    }
    const matching = () => history.find(r => r.hours === hours && r.entities.includes(series));
    for (let attempt = 0; !matching() && attempt < 100; attempt++) await new Promise(r => setTimeout(r, 50));
    const req = matching();
    assert.deepEqual(req?.entities, [series], JSON.stringify(history));
    assert.deepEqual(req.values[series].slice(-4), ["31","unavailable","31","33"]);
    await app.locator(".air-chart path.ln").nth(1).waitFor({state:"attached"});
    const historical = await app.locator(".air-chart svg.ach").evaluate(svg => {
      const [raised, high] = [...svg.querySelectorAll(".thr")].map(el => Number(el.getAttribute("y1")));
      const segment = svg.querySelector("path.ln");
      if (!segment.getTotalLength() && !(segment.getAttribute("d").endsWith("l0 0") && getComputedStyle(segment).strokeLinecap === "round")) throw new Error("Invisible history point");
      const first = segment.getPointAtLength(0);
      return 15 + 20 * (raised - first.y) / (raised - high);
    });
    assert.ok(Math.abs(historical - 31) < 0.1);
    req.firstPlotted = Math.round(historical);
  }
  await helper("ui","ambient");
  await app.locator('.stage[data-ui="ambient"]').waitFor();
  await helper("ui","dashboard");
  await waitForText(title, "Desk");
  await waitPlot();
  await snap("return");
  await bedroom.click();
  await waitForText(title,"Bedroom");
  assert.equal(await pm.count(), 0);
  assert.doesNotMatch(await note.innerText(), /88/);
  await snap("bedroom");
  await page.setViewportSize({width:820,height:1180});
  await helper("theme","light");
  await desk.click();
  await waitForText(title,"Desk");
  await app.locator('.stage[data-theme="light"]').waitFor();
  await snap("portrait");
  assert.ok(await desk.evaluate(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1));
  const registry = await app.evaluate((el,id) => !!el._hass.entities?.[id], series);
  assert.equal(registry, false);
  for (const dashboard of ["m1-legacy", "m1-reversed"]) {
    await open(dashboard);
    await app.locator(".aroom").filter({hasText:"Desk"}).click();
    await waitForText(title,"Desk");
    await waitPlot();
    assert.equal(Number(await pm.locator(".n").innerText()), 33);
    await snap(dashboard);
  }
  const simulated = await controlledUpdates();
  return {seriesEntity:series, value:33, plotted, registry, simulated, variants:["keyed","legacy","reversed"], history};
}

try {
  await page.addInitScript(t => {
    localStorage.setItem("hassTokens", JSON.stringify(t));
    localStorage.setItem("dockedSidebar", JSON.stringify("always_hidden"));
  }, tokens);
  await open();
  assert.equal(await page.evaluate(() => document.querySelector("home-assistant").hass.user.is_admin), false);
  let observed;
  if (phase === "candidate") {
    observed = await proveCandidate();
  } else {
    await bedroom.click();
    await pm.waitFor();
    await waitForText(note, "88");
    await snap("foreign");
    observed = {foreign: await pm.innerText()};
    assert.match(observed.foreign, /7\.0/);
  }
  await page.goto(tokens.hassUrl + "/dashboard-ramka-en");
  await page.locator("weather-banner-card").first().waitFor({state:"attached"});
  await snap("classic");
  observed.classic = true;
  console.log(JSON.stringify(observed));
} catch (error) {
  await snap("failed");
  throw error;
} finally {
  await browser.close();
}
