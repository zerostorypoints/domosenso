import { test } from "node:test";
import assert from "node:assert/strict";
import "../testing/dom-env.mjs";
import { openDishwasher } from "./dishwasher-dialog.js";

const FINISHED = Date.parse("2026-12-05T20:00:00Z");
const cycle = {
  cycle_id: "c1", finished_timestamp: new Date(FINISHED).toISOString(), status: "claimed",
  claimed_at: new Date(FINISHED).toISOString(), claimers: ["person.alex"],
};
const config = { entity: "sensor.dw", claimable: "binary_sensor.dw_claim", energy: "sensor.dw_energy" };
const seconds = (ms) => ms / 1000;

function fixture({ energyRows, priceRows, priceUnit = "CHF/kWh" }) {
  const calls = [];
  const hass = {
    language: "en",
    config: { time_zone: "UTC", currency: "CHF" },
    states: {
      "sensor.dw": { state: "idle", attributes: {} },
      "binary_sensor.dw_claim": { state: "off", attributes: {} },
      "sensor.price": { state: "0.30", attributes: { unit_of_measurement: priceUnit } },
    },
    services: {},
    callWS: async (message) => {
      calls.push(message);
      if (message.type === "energy/get_prefs") return {};
      if (message.type !== "history/history_during_period") return {};
      const id = message.entity_ids[0];
      if (id === "sensor.price") return { "sensor.price": priceRows ?? [] };
      return {
        "sensor.dw": [
          { lu: seconds(FINISHED - 3_600_000), lc: seconds(FINISHED - 3_600_000), s: "in_use", a: {} },
          { lu: seconds(FINISHED - 10_000), lc: seconds(FINISHED - 10_000), s: "idle", a: {} },
        ],
        ...(energyRows ? { "sensor.dw_energy": energyRows } : {}),
      };
    },
  };
  return { hass, calls };
}

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setImmediate(resolve)); };

async function show(t, hass, cfg, energy) {
  const trigger = document.createElement("button");
  document.body.append(trigger);
  const snapshot = { entry: { id: "e", deviceId: "d" }, cycles: [cycle] };
  const handle = openDishwasher({
    getHass: () => hass, config: cfg, lang: "en", t: (_, key) => key, trigger, energy,
    initial: snapshot, load: async () => snapshot, onClose: () => {},
  });
  t.after(() => { handle.close(false); trigger.remove(); });
  await settle();
  const root = document.querySelector("[data-ramka-dishwasher]").shadowRoot;
  return { handle, root, text: () => root.querySelector(".metrics")?.textContent ?? "" };
}

const energyRow = [{ lu: seconds(FINISHED - 5_000), s: "0.9", a: { unit_of_measurement: "kWh" } }];
const priceRow = [{ lu: seconds(FINISHED - 7_200_000), s: "0.30" }];

test("cycle detail shows cost next to energy", async (t) => {
  const { hass } = fixture({ energyRows: energyRow, priceRows: priceRow });
  const view = await show(t, hass, config, { price: "sensor.price" });
  assert.match(view.text(), /0\.9 kWh · 0\.27 CHF/);
});

test("cycle without energy shows no cost", async (t) => {
  const { hass } = fixture({ priceRows: priceRow });
  const view = await show(t, hass, { ...config, energy: undefined }, { price: "sensor.price" });
  assert.doesNotMatch(view.text(), /CHF|·/);
});

test("no price shows energy only", async (t) => {
  const { hass } = fixture({ energyRows: energyRow });
  const view = await show(t, hass, config, undefined);
  assert.match(view.text(), /0\.9 kWh/);
  assert.doesNotMatch(view.text(), /CHF|·/);
});

test("Wh readings are converted to kWh and an unavailable price gives no cost", async (t) => {
  const wh = [{ lu: seconds(FINISHED - 5_000), s: "900", a: { unit_of_measurement: "Wh" } }];
  const priced = fixture({ energyRows: wh, priceRows: priceRow });
  const view = await show(t, priced.hass, config, { price: "sensor.price" });
  assert.match(view.text(), /900 Wh · 0\.27 CHF/);
  view.handle.close(false);
  const gone = fixture({ energyRows: energyRow, priceRows: [{ lu: seconds(FINISHED - 7_200_000), s: "unavailable" }] });
  const second = await show(t, gone.hass, config, { price: "sensor.price" });
  assert.doesNotMatch(second.text(), /CHF/);
});

test("a price read that fails leaves the reading unchanged", async (t) => {
  const { hass } = fixture({ energyRows: energyRow, priceRows: priceRow });
  const real = hass.callWS;
  hass.callWS = async (m) => { if (m.entity_ids?.[0] === "sensor.price") throw new Error("down"); return real(m); };
  const view = await show(t, hass, config, { price: "sensor.price" });
  assert.match(view.text(), /0\.9 kWh/);
  assert.doesNotMatch(view.text(), /CHF/);
});
