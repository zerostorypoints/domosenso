import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import { all, HOME, mountCard, state, words } from "./testing/home.mjs";
import "./energy-forecast-card.js";
import { TOLD } from "./lib/solar-record.js";
import { byDay, coming, level, lightOf, skiesOf, skyOf, sunHours, ticks } from "./lib/forecast.js";

const at = (day, h) => new Date(2026, 5, 15 + day, h).getTime();
// Sun from 9 to 11: `kwh` a day, half of it at 10.
const day = (d, kwh) => Array.from({ length: 24 }, (_, h) => ({ start: at(d, h) / 1000, kwh: h === 10 ? kwh / 2 : h === 9 || h === 11 ? kwh / 4 : 0 }));
const WEEK = [2, 4, 1, 0, 3, 2, 2].flatMap((kwh, d) => day(d, kwh));
const home = (hours = WEEK, more = {}) => ({ ...HOME, "sensor.energy_solar_forecast": state(2, { hours }), "sensor.energy_solar_today": state(0.8), ...more });
const clockAt = (d, h) => mock.timers.enable({ apis: ["Date"], now: at(d, h) + 60e3 });
const names = (card) => all(card, ".name .long").map((e) => e.textContent);
// happy-dom cannot say what has the focus while a card of an earlier test has it.
const rest = document.body.appendChild(document.createElement("button"));
afterEach(() => { mock.timers.reset(); rest.focus(); });

test("by day it begins with today, in the evening with tomorrow; five days at most", () => {
  clockAt(0, 8);
  const morning = mountCard("energy-forecast-card", home());
  assert.deepEqual(names(morning), ["Today", "Tomorrow", "Wednesday", "Thursday", "Friday"]);
  mock.timers.reset(); clockAt(0, 20);
  const evening = mountCard("energy-forecast-card", home());
  assert.deepEqual(names(evening), ["Today", "Tomorrow", "Wednesday", "Thursday", "Friday", "Saturday"]);
  assert.deepEqual(all(evening, ".days [aria-pressed=true] .long").map((e) => e.textContent), ["Tomorrow"]);      // today is the past now, a scroll away
  assert.match(words(evening), /Today 0\.8 of 2\.0 kWh/);
});

test("a tapped day shows its hours and stays chosen through new readings", () => {
  clockAt(0, 8);
  const card = mountCard("energy-forecast-card", home());
  assert.deepEqual(all(card, ".h").map((e) => [e.dataset.hour, e.querySelector("b").textContent]), [["9", "0.5"], ["10", "1.0"], ["11", "0.5"]]);
  all(card, ".days button")[1].click();
  assert.equal(card.shadowRoot.querySelector(".ct b").textContent, "Tomorrow");
  card.hass = { ...card._hass, states: home(WEEK, { "sensor.energy_solar_today": state(0.9) }) };
  assert.deepEqual(all(card, ".days button").map((b) => b.getAttribute("aria-pressed")), ["false", "true", "false", "false", "false"]);
  assert.match(words(card), /Today 0\.9 of 2\.0 kWh/);
});

test("the hours gone by are marked today only", () => {
  clockAt(0, 10);
  const card = mountCard("energy-forecast-card", home());
  assert.deepEqual(all(card, ".h[data-past]").map((e) => e.dataset.hour), ["9"]);
  all(card, ".days button")[3].click();
  assert.equal(all(card, ".h[data-past]").length, 0);
});

test("without rows, without the sensor and without a counter nothing is invented", () => {
  clockAt(0, 8);
  assert.match(words(mountCard("energy-forecast-card", home([], { "sensor.energy_solar_forecast": state("unavailable") }))), /No solar forecast right now/);
  assert.match(words(mountCard("energy-forecast-card", HOME)), /No solar forecast is set up/);
  const { "sensor.energy_solar_today": gone, ...bare } = home();
  assert.doesNotMatch(words(mountCard("energy-forecast-card", bare)), / of |NaN|undefined/);
  assert.match(words(mountCard("energy-forecast-card", home(WEEK, { "sensor.energy_solar_today": state("unavailable") }))), /Today — of 2\.0 kWh/);
});

test("Polish names the days in full, with a capital", () => {
  clockAt(0, 20);
  const card = mountCard("energy-forecast-card", home(), { language: "pl" });
  assert.deepEqual(names(card).slice(1, 3), ["Jutro", "Środa"]);
});

test("half hours add up, days gone by and broken rows are left out", () => {
  const rows = [{ start: at(-1, 10) / 1000, kwh: 9 }, { start: at(0, 10) / 1000, kwh: 0.5 }, { start: at(0, 10) / 1000 + 1800, kwh: 0.7 }, { start: null, kwh: 1 }, { start: at(0, 12) / 1000, kwh: "x" }];
  const [only, ...rest] = byDay(rows, at(0, 8));
  assert.equal(rest.length, 0);
  assert.ok(Math.abs(only.kwh - 1.2) < 1e-9);
  assert.deepEqual(sunHours([only]), [10, 10]);
  assert.deepEqual(coming(byDay(day(0, 2), at(0, 20)), at(0, 20)).length, 1);     // the last known day stays
  assert.deepEqual(byDay(undefined, at(0, 8)), []);
});

test("the colour is the hour's share of the panels' peak power; without it one colour", () => {
  assert.deepEqual([0, 0.099, 0.1, 0.25, 0.5, 0.75, 1.2].map(level), [0, 0, 1, 2, 3, 4, 4]);
  clockAt(0, 8);
  const card = mountCard("energy-forecast-card", home(WEEK, { "sensor.energy_solar_forecast": state(2, { hours: WEEK, peak_power: 4000 }) }));
  const colours = () => all(card, ".h .col i").map((e) => e.style.getPropertyValue("--sun"));
  const [weak, strong] = colours();      // 0.5 and 1 kWh of 4 kW: 12.5 and 25 %
  assert.notEqual(weak, strong);
  assert.equal(all(card, ".h")[1].title, "10:00: 1.0 kW");
  all(card, ".days button")[1].click();
  assert.match(colours()[1], /82%/);   // 2 kWh: half
  const plain = mountCard("energy-forecast-card", home());
  assert.equal(all(plain, ".h .col i")[0].style.getPropertyValue("--sun"), "");
});

test("a full bar is all the panels can give; without their power it is the best hour shown", () => {
  clockAt(0, 8);
  const heights = (card) => all(card, ".h .col i").map((e) => Number(/\* ([\d.]+)\)/.exec(e.getAttribute("style"))[1]));
  const widths = (card) => all(card, ".part i").map((e) => e.style.width);
  const told = (peak_power) => mountCard("energy-forecast-card", home(WEEK, { "sensor.energy_solar_forecast": state(2, { hours: WEEK, peak_power }) }));
  assert.deepEqual(heights(told(4000)), [0.125, 0.25, 0.125]);
  assert.deepEqual(widths(told(4000)), ["25%", "50%", "13%", "0%", "38%"]);
  assert.deepEqual(all(told(7200), ".lines span").map((e) => e.textContent), ["2", "4", "6", "7.2 kW"]);
  assert.deepEqual(all(told(4000), ".lines span").map((e) => [e.style.top, e.textContent]), [["75.0%", "1"], ["50.0%", "2"], ["25.0%", "3"], ["0.0%", "4.0 kW"]]);
  assert.deepEqual(heights(told(1000)), [0.25, 0.5, 0.25]);      // more than the panels are said to give: the bars still fit
  const plain = mountCard("energy-forecast-card", home());
  assert.deepEqual(heights(plain), [0.25, 0.5, 0.25]);
  assert.deepEqual(all(plain, ".lines span").map((e) => e.textContent), ["0.5", "1", "1.5", "2 kW"]);
});

const feed = (code, cloud) => ({ time: Array.from({ length: 24 }, (_, h) => at(0, h) / 1000), weather_code: Array.from({ length: 24 }, (_, h) => (typeof code === "function" ? code(h) : code)), ...(cloud != null && { cloud_cover: Array(24).fill(cloud) }) });
test("the sky of a day is that of the hours the panels work", () => {
  const [d] = byDay(day(0, 2), at(0, 8)), sky = (...of) => skyOf(d, feed(...of));
  assert.deepEqual(sky(0, 5), { sky: "sun", cloud: 5, sun: 0.95 });
  assert.equal(sky(3, 50).sky, "partly");
  assert.equal(sky(1, 95).sky, "cloud");
  assert.equal(sky((h) => (h <= 9 ? 61 : 3), 90).sky, "cloud");      // the rain ended at nine
  assert.equal(sky((h) => (h === 11 ? 61 : 3), 90).sky, "rain");     // from ten to eleven, one of three hours
  assert.deepEqual([71, 45, 95, 80].map((c) => sky(c, 90).sky), ["snow", "fog", "storm", "rain"]);
  assert.deepEqual([0, 1, 2, 3].map((c) => sky(c).sky), ["sun", "sun", "partly", "cloud"]);
  assert.equal(sky(3).cloud, null);
  assert.equal(skyOf(d, { time: [at(0, 9) / 1000, at(0, 10) / 1000], weather_code: [3, 3] }), null);
  assert.equal(skyOf(d, undefined), null);
});

test("with a weather the days show their sky, the chosen one its clouds; the source stands below with its time", () => {
  clockAt(0, 8);
  const attrs = { hours: WEEK, weather: "sensor.sky", source: "sensor.day0", provider: "Open-Meteo" };
  const states = home(WEEK, { "sensor.energy_solar_forecast": state(2, attrs), "sensor.sky": state("on", { hourly: feed(61, 97) }), "sensor.day0": { ...state(2), last_updated: new Date(at(0, 7)).toISOString() } });
  const card = mountCard("energy-forecast-card", states);
  assert.deepEqual(all(card, ".days svg").map((e) => e.getAttribute("aria-label")), ["Rain"]);      // the forecast has today only
  assert.match(words(card), /clouds 97 %/);
  assert.match(words(card), /Open-Meteo · .*07:00/);
  card.hass = { ...card._hass, states: { ...states, "sensor.sky": state("on", { hourly: feed(0, 4) }) } };
  assert.match(words(card), /clouds 4 %/);
  assert.doesNotMatch(words(mountCard("energy-forecast-card", home())), /clouds|Open-Meteo|undefined/);
});

test("it shows and does not tell: no text on it is a sentence, in any language", () => {
  clockAt(0, 8);
  const attrs = { hours: WEEK, peak_power: 4000, weather: "sensor.sky", source: "sensor.day0", provider: "Open-Meteo" };
  const states = home(WEEK, { "sensor.energy_solar_forecast": state(2, attrs), "sensor.sky": state("on", { hourly: feed(61, 97) }), "sensor.day0": { ...state(2), last_updated: new Date(at(0, 7)).toISOString() } });
  for (const language of ["en", "de", "pl"]) {
    const texts = all(mountCard("energy-forecast-card", states, { language }), ".fc *").filter((e) => !e.children.length).map((e) => e.textContent.trim());
    assert.deepEqual(texts.filter((s) => s.split(/\s+/).filter((w) => /\p{L}{2}/u.test(w)).length > 4), [], language);
  }
});

test("a tile's light is its sky's colour, two of them on a mixed day", () => {
  const two = (sky, sun) => { const [a, b] = lightOf({ sky, sun }); return a !== b; };
  assert.deepEqual([two("sun", 1), two("cloud", 0), two("rain", 0.1), two("partly", 0.5), two("rain", 0.5)], [false, false, false, true, true]);
  assert.equal(new Set(["sun", "cloud", "rain", "snow", "fog", "storm"].map((sky) => lightOf({ sky, sun: 0 })[0])).size, 6);
});

test("the axis has a few round steps", () => {
  assert.deepEqual([7.2, 1, 0.7, 12, 0].map(ticks), [[2, 4, 6], [0.5, 1], [0.2, 0.4, 0.6], [5, 10], []]);
});

test("each hour of the chart has its own sky, of the hour it stands for; without a weather there is none", () => {
  clockAt(0, 8);
  const hourly = feed((h) => (h === 11 ? 61 : 0), 5);        // rain from ten to eleven
  const [d] = byDay(day(0, 2), at(0, 8)), skies = skiesOf(d, hourly);
  assert.deepEqual([9, 10, 11].map((h) => skies[h].sky), ["sun", "rain", "sun"]);
  assert.equal(skies[23], null);                              // its end is not in the feed
  const states = home(WEEK, { "sensor.energy_solar_forecast": state(2, { hours: WEEK, weather: "sensor.sky" }), "sensor.sky": state("on", { hourly }) });
  const card = mountCard("energy-forecast-card", states);
  assert.deepEqual(all(card, ".h svg").map((e) => e.getAttribute("aria-label")), ["Sunny", "Rain", "Sunny"]);
  assert.match(all(card, ".h")[1].title, /10:00: 1\.0 kW, Rain/);
  all(card, ".days button")[1].click();                      // a day the weather does not reach
  assert.equal(all(card, ".h svg").length, 0);
  assert.equal(all(mountCard("energy-forecast-card", home()), ".h svg").length, 0);
});

test("it moves with the clock without a new reading, and keeps the keyboard's place through one", () => {
  mock.timers.enable({ apis: ["Date", "setInterval"], now: at(0, 8) + 60e3 });
  const card = mountCard("energy-forecast-card", home());
  assert.equal(all(card, ".h[data-past]").length, 0);
  mock.timers.tick(2.5 * 3600e3);
  assert.deepEqual(all(card, ".h[data-past]").map((e) => e.dataset.hour), ["9"]);
  const button = all(card, ".days button")[2], { date } = button.dataset;
  button.focus();
  card.hass = { ...card._hass, states: home(WEEK, { "sensor.energy_solar_today": state(1.1) }) };
  assert.match(words(card), /Today 1\.1 of/);
  assert.equal(card.shadowRoot.activeElement?.dataset.date, date);
  mock.timers.tick(10 * 3600e3);
  assert.equal(card.shadowRoot.querySelector(".ct b").textContent, "Tomorrow");
  assert.deepEqual(names(card).slice(0, 2), ["Today", "Tomorrow"]);
  card.remove();
});

test("days are shown without a row of today, and a forecast of zeros has no empty chart", () => {
  clockAt(0, 8);
  const later = mountCard("energy-forecast-card", home(WEEK, { "sensor.energy_solar_forecast": state("unknown", { hours: day(1, 4) }) }));
  assert.deepEqual(all(later, ".days [aria-pressed=true] .long").map((e) => e.textContent), ["Tomorrow"]);
  const dark = mountCard("energy-forecast-card", home(WEEK, { "sensor.energy_solar_forecast": state(0, { hours: day(1, 0) }) }));
  assert.equal(all(dark, ".plot").length, 0);
});

// The statistics as Home Assistant gives them. Monday is 15 June: yesterday 3 of 4 kWh, the day before 5 of 2, Friday 1; its 3 is what the
// statistics counted of the forecast on the day the sensor came: a part, so no forecast.
const PAST = { [at(-1, 0)]: [3, 4], [at(-2, 0)]: [5, 2], [at(-3, 0)]: [1, 3] };
const HOURS = { 9: [0.5, 1], 10: [1.5, 2], 11: [1, 1] };
const asked = [];
const recorder = async (q) => {
  asked.push(q);
  const from = Date.parse(q.start_time), to = Date.parse(q.end_time);
  const rows = q.period === "day" ? Object.entries(PAST).map(([t, v]) => [Number(t), v]) : Object.entries(HOURS).map(([h, v]) => [from + h * 3600e3, v]);
  const of = (i) => rows.filter(([t, v]) => t >= from && t < to && v[i] != null).map(([t, v]) => ({ start: t, change: v[i] }));
  return { "sensor.energy_solar_today": of(0), [TOLD]: of(1) };
};
const settled = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const withPast = async (more = {}, options = {}) => { const card = mountCard("energy-forecast-card", home(WEEK, more), { callWS: recorder, ...options }); await settled(); return card; };
const text = (card, selector) => all(card, selector).map((e) => e.textContent.replace(/\s+/g, " ").trim());
const press = async (card, name) => { all(card, ".days button, .seg button").find((b) => b.textContent.includes(name)).click(); await settled(); };

test("the past lies to the left: what was made of what was forecast, and the difference", async () => {
  clockAt(0, 8);
  const card = await withPast();
  assert.deepEqual(names(card).slice(0, 5), ["Friday", "Saturday", "Yesterday", "Today", "Tomorrow"]);
  assert.deepEqual(text(card, ".days .short").slice(0, 5), ["Fri", "Sat", "Sun", "Today", "Tomorrow"]);      // "Yesterday" does not fit a phone's tile
  assert.deepEqual(text(card, ".days .val").slice(0, 3), ["1.0kWh", "5.0of 2.0", "3.0of 4.0"]);
  assert.equal(card.shadowRoot.querySelector(".ct b").textContent, "Today");
  await press(card, "Yesterday");
  assert.deepEqual(text(card, ".ct span"), ["−1.0 kWh (−25 %)"]);
  assert.deepEqual(text(card, ".foot span"), ["3.0 of 4.0 kWh", "Forecast of 14/06"]);
  assert.deepEqual(text(card, ".h b"), ["0.5", "1.5", "1.0"]);
  assert.deepEqual(all(card, ".h .both").map((e) => [...e.children].map((i) => i.style.height)), [["100.00%", "50.00%"], ["100.00%", "75.00%"], ["100.00%", "100.00%"]]);
  await press(card, "Saturday");
  assert.deepEqual(text(card, ".ct span"), ["+3.0 kWh (+150 %)"]);
  await press(card, "Friday");      // before the forecast was kept: only what was made
  assert.deepEqual([text(card, ".ct span"), text(card, ".foot span"), all(card, ".h [data-told]").length], [[], ["1.0 kWh"], 0]);
});

test("today compares the hours that ended with the morning's forecast, not with the newest", async () => {
  clockAt(0, 11);
  const card = await withPast({ [TOLD]: state(3, { hours: day(0, 4) }) });       // the newest says 2, the morning said 4
  assert.match(words(card), /until 11:00: 2\.0 of 3\.0 kWh/);
  assert.deepEqual(text(card, ".h b"), ["0.5", "1.5", "0.5"]);                   // 11 is still to come: the newest forecast
  assert.deepEqual(all(card, ".h").map((e) => "made" in e.dataset), [true, true, false]);
  assert.match(words(card), /Today 0\.8 of 2\.0 kWh/);
});

test("a tapped bar says both numbers and the difference; a second tap lets go", async () => {
  clockAt(0, 8);
  const card = await withPast();
  await press(card, "Yesterday");
  all(card, ".h")[1].click();
  assert.deepEqual(text(card, ".ct span"), ["10:00: 1.5 of 2.0 kWh, −0.5"]);
  card.hass = { ...card._hass, states: home(WEEK, { "sensor.energy_solar_today": state(0.9) }) };
  assert.equal(all(card, ".h[data-on]").length, 1);
  all(card, ".h")[1].click();
  assert.deepEqual(text(card, ".ct span"), ["−1.0 kWh (−25 %)"]);
});

test("weeks have their number and dates, and compare only the days with a forecast", async () => {
  clockAt(0, 8);
  const card = await withPast();
  await press(card, "Week");
  assert.deepEqual(text(card, ".days .short"), ["Wk 24", "Wk 25"]);
  assert.deepEqual(text(card, ".days .date"), ["8–14/06", "15–21/06"]);
  assert.deepEqual(text(card, ".days .val"), ["9.0kWh", "14.0forecast"]);
  assert.deepEqual(text(card, ".ct span"), ["15–21/06", "14.0 kWh forecast"]);      // a phone shows the first; the tile has the sum
  await press(card, "24");
  assert.equal(all(card, ".h").length, 7);
  assert.deepEqual(text(card, ".foot span"), ["since 13/06: 8.0 of 6.0 kWh", "+2.0 kWh (+33 %)"]);
});

test("a month shows its days; the running one says what was made so far", async () => {
  clockAt(0, 8);
  const card = await withPast();
  await press(card, "Month");
  assert.equal(all(card, ".h").length, 30);
  assert.deepEqual(text(card, ".days .val"), ["9.8so far"]);
  assert.equal(card.shadowRoot.querySelector(".ct b").textContent, "June 2026");
  await press(card, "Day");
  assert.equal(card.shadowRoot.querySelector(".ct b").textContent, "Today");
});

test("without statistics, or when they fail, the card is as it was", async () => {
  clockAt(0, 10);
  for (const callWS of [async () => ({}), async () => { throw new Error("no recorder"); }]) {
    const card = await withPast({}, { callWS });
    assert.deepEqual(names(card), ["Today", "Tomorrow", "Wednesday", "Thursday", "Friday"]);
    assert.deepEqual(all(card, ".h[data-past]").map((e) => e.dataset.hour), ["9"]);
    await press(card, "Week");
    assert.doesNotMatch(words(card), /NaN|undefined|Infinity/);
  }
});

// A page long in the background has lost its connection when it is looked at again.
test("a read that failed is asked again within seconds, and what was read stays meanwhile", async () => {
  mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: at(0, 11) + 60e3 });
  let lost = true, calls = 0;
  const callWS = async (q) => { calls += 1; if (lost) throw new Error("connection lost"); return recorder(q); };
  const card = await withPast({}, { callWS });
  assert.equal(names(card)[0], "Today");
  assert.equal(calls, 2);
  card.hass = { ...card._hass, states: home(WEEK, { "sensor.energy_solar_today": state(0.9) }) }; await settled();
  assert.equal(calls, 2);                                   // a new reading does not hammer a lost connection
  mock.timers.tick(5e3); await settled();
  assert.equal(calls, 4);
  lost = false; mock.timers.tick(5e3); await settled();
  assert.deepEqual(names(card).slice(0, 3), ["Friday", "Saturday", "Yesterday"]);
  assert.equal(all(card, ".h[data-made]").length, 2);
  lost = true; mock.timers.tick(6 * 60e3); await settled();
  assert.deepEqual(names(card).slice(0, 3), ["Friday", "Saturday", "Yesterday"]);
  const before = calls;
  card.remove(); mock.timers.tick(60e3); await settled();
  assert.equal(calls, before);
});

test("a dark day can be drawn over the full height, with two decimals, and back", async () => {
  clockAt(0, 8);
  const peak = { "sensor.energy_solar_forecast": state(2, { hours: WEEK, peak_power: 8000 }) };
  const card = await withPast(peak);
  await press(card, "Yesterday");
  const zoom = () => card.shadowRoot.querySelector("button[data-zoom]");
  assert.equal(zoom().getAttribute("aria-pressed"), "false");
  assert.deepEqual(text(card, ".h b"), ["0.5", "1.5", "1.0"]);
  assert.match(all(card, ".h .both")[1].style.height, /\* 0\.25/);
  zoom().click();
  assert.equal(zoom().getAttribute("aria-pressed"), "true");
  assert.deepEqual(text(card, ".h b"), ["0.50", "1.50", "1.00"]);
  assert.match(all(card, ".h .both")[1].style.height, /\* 1(\.0+)?\)/);
  assert.equal(all(card, ".lines [data-most]").length, 0);       // the panels' limit is off the drawing
  const steps = text(card, ".lines span");
  assert.equal(new Set(steps).size, steps.length);
  await press(card, "Saturday");
  assert.equal(zoom().getAttribute("aria-pressed"), "true");     // it stays for the next day
  zoom().click();
  assert.equal(all(card, ".lines [data-most]").length, 1);
  await press(card, "Week");
  assert.equal(zoom(), null);                                    // weeks and months are over the full height already
});

test("without the panels' power, or on a day that fills the height, there is nothing to enlarge", async () => {
  clockAt(0, 8);
  assert.equal(all(await withPast(), "[data-zoom]").length, 0);
  assert.equal(all(await withPast({ "sensor.energy_solar_forecast": state(2, { hours: WEEK, peak_power: 1100 }) }), "[data-zoom]").length, 0);
});

test("a very dark day has no step twice on its axis", async () => {
  clockAt(0, 8);
  const hours = day(0, 0.44);
  const card = mountCard("energy-forecast-card", home(hours, { "sensor.energy_solar_forecast": state(1, { hours, peak_power: 8000 }) }));
  card.shadowRoot.querySelector("[data-zoom]").click();
  assert.deepEqual(text(card, ".lines span"), ["0.05", "0.10", "0.15", "0.20 kW"]);
});

test("made and forecast open Home Assistant's own charts", async () => {
  clockAt(0, 8);
  const card = await withPast({ [TOLD]: state(3, { hours: day(0, 4) }) }), opened = [];
  card.addEventListener("hass-more-info", (e) => opened.push(e.detail.entityId));
  await press(card, "Yesterday");
  for (const b of all(card, ".key button")) b.click();
  assert.deepEqual(opened, ["sensor.energy_solar_today", TOLD]);
  rest.focus();
  const far = await withPast({}, { config: { far: true } });
  assert.equal(all(far, ".key button, [data-zoom]").length, 0);
});

test("across the room there is no switch", async () => {
  clockAt(0, 8);
  assert.equal(all(await withPast({}, { config: { far: true } }), ".seg").length, 0);
});

test("nothing on the past is a sentence, in any language", async () => {
  clockAt(0, 11);
  for (const language of ["en", "de", "pl"]) {
    const card = await withPast({ [TOLD]: state(3, { hours: day(0, 4) }) }, { language });
    for (const level of ["day", "week", "month"]) {
      all(card, `.seg [data-level=${level}]`)[0].click(); await settled();
      const texts = all(card, ".fc *").filter((e) => !e.children.length).map((e) => e.textContent.trim());
      assert.deepEqual(texts.filter((s) => s.split(/\s+/).filter((w) => /\p{L}{2}/u.test(w)).length > 4), [], language);
    }
    rest.focus();
  }
});

test("the evening before a new week or month has nothing of it yet, and the switch still works", async () => {
  mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: at(-1, 22) });      // Sunday 14 June
  for (const made of [state("unavailable"), state(null)]) {
    const card = await withPast({ "sensor.energy_solar_today": made }, { callWS: async () => ({}) });
    await press(card, "Week");
    assert.deepEqual(text(card, ".days .val"), ["—kWh"]);
    card.hass = { ...card._hass, states: home(WEEK, { "sensor.energy_solar_today": state(4.2) }) }; await settled();
    assert.deepEqual(text(card, ".days .val"), ["4.2kWh"]);
    card.remove();
  }
  mock.timers.setTime(new Date(2026, 5, 30, 22).getTime());
  const rows = [1, 2].map((n) => ({ start: new Date(2026, 6, n, 10).getTime() / 1000, kwh: 2 }));
  const last = await withPast({ "sensor.energy_solar_today": state("unavailable"), "sensor.energy_solar_forecast": state(0, { hours: rows }) }, { callWS: async () => ({}) });
  await press(last, "Month");
  assert.equal(last.shadowRoot.querySelector(".ct b").textContent, "June 2026");
});

test("a home that does not count its sun has no switch, and a record of forecasts alone is no past", async () => {
  clockAt(0, 8);
  const states = home(); delete states["sensor.energy_solar_today"];
  const card = mountCard("energy-forecast-card", states, { callWS: recorder }); await settled();
  assert.equal(all(card, ".seg").length, 0);
  const only = async () => ({ [TOLD]: [{ start: at(-2, 0), change: 2 }, { start: at(-1, 0), change: 2 }] });
  const told = await withPast({ "sensor.energy_solar_forecast": state("unknown", { hours: [] }) }, { callWS: only });
  assert.equal(all(told, ".empty").length, 1);
});

test("with a gap among the days the foot says how many are compared", async () => {
  clockAt(0, 8);
  const days = { [at(-6, 0)]: [1, 1], [at(-5, 0)]: [5, 4], [at(-4, 0)]: [1, null], [at(-3, 0)]: [8, 3] };
  const callWS = async (q) => (q.period === "hour" ? {} : Object.fromEntries(["sensor.energy_solar_today", TOLD].map((id, i) => [id, Object.entries(days).filter(([, v]) => v[i] != null).map(([t, v]) => ({ start: Number(t), change: v[i] }))])));
  const card = await withPast({}, { callWS });
  await press(card, "Week"); await press(card, "24");
  assert.equal(text(card, ".foot span")[0], "2 of 4 days: 13.0 of 7.0 kWh");
});

test("the hour that just ended is asked for again until the statistics have it", async () => {
  mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: at(0, 11) + 1000 });
  let compiled = false;
  const callWS = async (q) => { const r = await recorder(q); if (q.period === "hour" && !compiled) for (const id of Object.keys(r)) r[id] = r[id].filter((x) => x.start < at(0, 10)); return r; };
  const card = await withPast({ [TOLD]: state(3, { hours: day(0, 4) }) }, { callWS });
  assert.match(words(card), /until 10:00/);
  compiled = true; mock.timers.tick(60e3); await settled();
  assert.match(words(card), /until 11:00/);
  card.remove();
});

test("a new reading leaves the keyboard on the switch, the magnifier and the legend", async () => {
  clockAt(0, 8);
  const peak = { "sensor.energy_solar_forecast": state(2, { hours: WEEK, peak_power: 8000 }), [TOLD]: state(3, { hours: day(0, 4) }) };
  const card = await withPast(peak);
  await press(card, "Yesterday");
  let made = 1;
  for (const selector of ["[data-level=month]", "[data-zoom]", "[data-open]"]) {
    const button = card.shadowRoot.querySelector(selector), data = { ...button.dataset };
    button.focus();
    const { focus } = HTMLElement.prototype, ways = [];
    HTMLElement.prototype.focus = function (way) { ways.push(way); return focus.call(this, way); };
    card.hass = { ...card._hass, states: home(WEEK, { ...peak, "sensor.energy_solar_today": state(made += 0.1), "sensor.energy_solar_forecast": state(2, { hours: day(0, made).concat(WEEK.filter((x) => x.start * 1000 >= at(1, 0))), peak_power: 8000 }) }) };
    HTMLElement.prototype.focus = focus;
    assert.deepEqual(ways, [{ preventScroll: true }]);                     // the page and the tiles stay where they were scrolled to
    assert.notEqual(card.shadowRoot.querySelector(selector), button);      // it was drawn anew
    assert.deepEqual({ ...card.shadowRoot.activeElement?.dataset }, data);
  }
  card.shadowRoot.activeElement.blur();
});

test("a counter that goes away while weeks are shown brings the days back", async () => {
  clockAt(0, 8);
  const card = await withPast();
  await press(card, "Week");
  const states = home(); delete states["sensor.energy_solar_today"];
  card.hass = { ...card._hass, states }; await settled();
  assert.equal(all(card, ".seg").length, 0);
  assert.equal(card.shadowRoot.querySelector(".days").dataset.level, "day");
});
