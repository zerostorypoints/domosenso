import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demoStates, hostOf, NOW, LIMITS } from "../widgets/testing/demo.mjs";
import { makeContext } from "../core/context.js";
import { pageOf } from "../shell/pages.js";
import { clearHistory, MAX_AGE } from "../widgets/history.js";
import { bandLegend, clearAirSeries } from "../widgets/air-data.js";
import { hoursOf } from "./air.js";

const page = pageOf("air");
const at = (h, m = 0) => new Date(2026, 11, 6, h, m).getTime();
const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: "2026-12-06T20:00:00Z" });
const lim = (reading, raised, high) => [{ entity: `input_number.r_air_${reading}_raised`, default: raised }, { entity: `input_number.r_air_${reading}_high`, default: high }];
const tile = (name, entity, levels, extra = {}) => ({ name, entity, show: `input_boolean.r_air_${name}`, levels: [[levels[0], "fine"], [levels[1], "soon"], [null, "act"]], ...extra });

const POLICY = { co2: [{ entity: LIMITS.raised, default: 800 }, { entity: LIMITS.high, default: 1200 }], pm2_5: lim("pm2_5", 15, 35), voc: lim("voc", 150, 250), nox: lim("nox", 20, 150) };
const EVENTS = [{ measurement: "sensor.office_co2", label: "Patio window", display: "bands",
  rules: [{ state: "open", when: { "binary_sensor.patio": ["on"] } }, { state: "closed", when: { "binary_sensor.patio": ["off"] } }] }];
const ROOMS = [
  { id: "living", name: "Living room", temperature: "sensor.living_t", co2: "sensor.living_co2" },
  { id: "bedroom", name: "Bedroom", temperature: "sensor.bed_t", co2: "sensor.bed_co2" },
  { id: "office", name: "Office", temperature: "sensor.office_t", co2: "sensor.office_co2" },
  { id: "hallway", name: "Hallway", temperature: "sensor.hall_t", co2: null },
];
const CONFIG = {
  screen: { id: "wall", room: "living" }, rooms: ROOMS, air_limits: LIMITS,
  air: {
    rooms: [{ label: null, room: "living",
      score: { name: "Air quality", entity: "sensor.air_score", show: "input_boolean.r_air_score", levels: [] },
      tiles: [tile("CO₂", "sensor.living_co2", POLICY.co2), tile("PM2.5", "sensor.living_pm", POLICY.pm2_5, { unit: "µg/m³", digits: 1 }),
        tile("VOC", "sensor.living_voc", POLICY.voc), tile("NOx", "sensor.living_nox", POLICY.nox)] }],
    policy: POLICY, trend_events: EVENTS,
  },
};

const states = (over = {}) => ({ ...demoStates(),
  ...Object.fromEntries(["CO₂","PM2.5","VOC","NOx","score"].map(k => ["input_boolean.r_air_"+k,st("on")])),
  "sensor.living_pm": st("3.2"), "sensor.living_voc": st("96"), "sensor.living_nox": st("1"),
  "sensor.air_score": st("74"), "binary_sensor.patio": st("off"), ...over });

// The Recorder: the office's CO₂ fell while the patio window was open 20:00–20:18; hourly means with
// only the last hour (20:00) above the 1200 limit. Every call is recorded.
function hassOf(over = {}, calls = []) {
  return {
    language: "en", states: states(over), calls, connection: calls,
    callWS: (req) => {
      calls.push(req);
      if (req.type === "history/history_during_period") {
        const out = {};
        for (const id of req.entity_ids) {
          if (id === "binary_sensor.patio") out[id] = [{ s: "off", lu: at(17) / 1000 }, { s: "on", lu: at(20) / 1000 }, { s: "off", lu: at(20, 18) / 1000 }];
          else out[id] = [{ s: "700", lu: at(17) / 1000 }, { s: "806", lu: at(19, 50) / 1000 }, { s: "600", lu: at(20, 18) / 1000 }, { s: "1240", lu: at(20, 50) / 1000 }];
        }
        return Promise.resolve(out);
      }
      return Promise.resolve(Object.fromEntries(req.statistic_ids.map((id) => [id,
        Array.from({ length: 24 }, (_, i) => ({ start: at(21) - (24 - i) * 3600e3, mean: id === "sensor.office_co2" && i === 23 ? 1250 : 600 }))])));
    },
  };
}

function ctxOf(hass, { config = CONFIG, sub = "4h", now = NOW, orientation = "landscape" } = {}) {
  return Object.assign(makeContext({ hass, config, navigate() {}, openSheet() {}, size: orientation === "landscape" ? { w: 1180, h: 820 } : { w: 820, h: 1180 } }),
    { route: { page: "air", sub }, now: () => now });
}

// The page mounted as the app mounts it; the widgets are updated through `refresh` like the app does.
function mountPage(ctx) {
  const host = hostOf(600, 200);
  const widgets = [];
  const handle = page.mount(host, ctx, { widget: (mod, el, opts) => { const w = mod.mount(el, ctx, opts); widgets.push(w); return w; } });
  const refresh = (c) => { handle.update(c); for (const w of widgets) w.update(c); };
  const shadow = (sel) => host.querySelector(sel).shadowRoot;
  return { host, handle, widgets, refresh, shadow };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const flush = async () => { for (let i = 0; i < 6; i++) await tick(); };
const txt = (n) => n.textContent.replace(/\s+/g, " ").trim();

beforeEach(() => { clearHistory(); clearAirSeries(); });

test("page not registered without its source: no air reading in the config, no Air page", () => {
  const hass = hassOf();
  assert.equal(page.available(ctxOf(hass)), true);
  assert.equal(page.available(ctxOf(hass, { config: { rooms: ROOMS.map((r) => ({ ...r, co2: null })) } })), false);
  assert.equal(page.available(ctxOf(hass, { config: { rooms: [] } })), false);
  assert.equal(page.available(ctxOf(hass, { config: {} })), false);
  // A home with only a PM2.5 sensor still has the page.
  const pmOnly = { air: { rooms: [{ tiles: [tile("PM2.5", "sensor.pm", POLICY.pm2_5)] }], policy: { pm2_5: POLICY.pm2_5 } } };
  assert.equal(page.available(ctxOf(hass, { config: pmOnly })), true);
});

test("the title and the switch: Air, 24 h first (the default) / 4 h", () => {
  const ctx = ctxOf(hassOf());
  assert.equal(page.title(ctx), "Air");
  assert.deepEqual(page.switch(ctx), [{ sub: "24h", label: "24 h" }, { sub: "4h", label: "4 h" }]);
});

test("without a sub the page charts 24 hours, as the design does", () => {
  assert.equal(hoursOf({ route: { page: "air" } }), 24);
  assert.equal(hoursOf({ route: { page: "air", sub: "4h" } }), 4);
});

test("hourly means without a verified binding start do not establish a room duration", async () => {
  const hass = hassOf();
  assert.equal(page.sentence(ctxOf(hass)), "Office CO₂ above the 1200 ppm limit");
  mountPage(ctxOf(hass));
  await flush();
  assert.equal(page.sentence(ctxOf(hass)), "Office CO₂ above the 1200 ppm limit");
  assert.equal(page.sentence(ctxOf(hassOf({ "sensor.office_co2": st(700) }))), "Every room under its limits");
  assert.equal(page.sentence(ctxOf(hassOf({ "sensor.office_co2": st(900) }))), "Office CO₂ above 800 ppm, under the high limit");
  assert.equal(page.sentence(ctxOf(hassOf({ "sensor.office_co2": st(700), "sensor.living_pm": st(40) }))), "PM2.5 above the 35.0 µg/m³ limit");
});

test("tiles: CO₂ in the room above its limit, PM2.5, VOC, NOx; the selected one outlined, coral only above high", () => {
  const { shadow } = mountPage(ctxOf(hassOf()));
  const tiles = [...shadow(".air-reads").querySelectorAll(".rd")];
  assert.deepEqual(tiles.map((b) => b.dataset.k), ["co2"]);
  assert.equal(txt(tiles[0].querySelector(".k")), "CO₂, Office");
  assert.match(txt(tiles[0]), /1240/);
  assert.match(txt(tiles[0]), /high, open a window/);
  assert.equal(tiles[0].getAttribute("aria-pressed"), "true");
  assert.equal(tiles[0].classList.contains("high"), true);
  shadow(".air-rooms").querySelector('[data-room="living"]').click();
  const own = [...shadow(".air-reads").querySelectorAll(".rd")];
  assert.deepEqual(own.map(b => txt(b.querySelector(".k"))), ["CO₂, Living room", "PM2.5", "VOC index", "NOx index"]);
  assert.match(txt(own[1]), /3\.2/);
  assert.deepEqual(own.map(b => b.classList.contains("high")), [false, false, false, false]);
});

test("a raised CO₂ is named, not coloured", () => {
  const { shadow } = mountPage(ctxOf(hassOf({ "sensor.office_co2": st(1000) })));
  const rows = [...shadow(".air-rooms").querySelectorAll(".aroom")];
  assert.deepEqual(rows.map((r) => r.classList.contains("high")), [false, false, false]);
  assert.equal(txt(rows[2].querySelector(".sub")), "raised");
});

test("rooms: CO₂ in Home's order, never sorted, the same rows after values change", () => {
  const hass = hassOf();
  const { shadow, refresh } = mountPage(ctxOf(hass));
  const rows = () => [...shadow(".air-rooms").querySelectorAll(".aroom")];
  const before = rows();
  assert.deepEqual(before.map((r) => r.dataset.room), ["living", "bedroom", "office"]);
  assert.match(txt(shadow(".air-rooms")), /CO₂, in the same order as Home/);
  refresh(ctxOf(hassOf({ "sensor.living_co2": st(1500), "sensor.office_co2": st(450) })));
  assert.deepEqual(rows().map((r) => r.dataset.room), ["living", "bedroom", "office"]);
  assert.ok(rows().every((r, i) => r === before[i]));
  assert.deepEqual(rows().map((r) => r.classList.contains("high")), [true, false, false]);
});

test("a tap on a tile charts that reading; a tap on a room charts that room's CO₂", () => {
  const { shadow } = mountPage(ctxOf(hassOf()));
  const title = () => txt(shadow(".air-chart").querySelector("[data-title]"));
  assert.equal(title(), "CO₂, Office");
  shadow(".air-rooms").querySelector('[data-room="living"]').click();
  shadow(".air-reads").querySelector('[data-k="voc"]').click();
  assert.equal(title(), "VOC index");
  assert.equal(shadow(".air-reads").querySelector('[data-k="voc"]').getAttribute("aria-pressed"), "true");
  shadow(".air-rooms").querySelector('[data-room="bedroom"]').click();
  assert.equal(title(), "CO₂, Bedroom");
  assert.equal(txt(shadow(".air-reads").querySelector('[data-k="co2"] .k')), "CO₂, Bedroom");
  assert.equal(shadow(".air-rooms").querySelector('[data-room="bedroom"]').getAttribute("aria-pressed"), "true");
});

test("the chart: limits as dashed lines, the window as a band with its time and length, the footnote", async () => {
  const { shadow } = mountPage(ctxOf(hassOf()));
  await flush();
  const chart = shadow(".air-chart");
  assert.deepEqual([...chart.querySelectorAll("line[data-limit]")].map((l) => l.dataset.limit), ["raised", "high"]);
  assert.ok([...chart.querySelectorAll(".thr")].every((l) => l.getAttribute("class").startsWith("thr")));
  assert.equal(chart.querySelectorAll("rect.ev").length, 1);
  assert.equal(txt(chart.querySelector("text.ev-l")), "Patio window open 20:00, 18 min");
  assert.match(txt(chart.querySelector(".legend")), /Patio window open/);
  assert.equal(txt(chart.querySelector("[data-note]")), "Source history · last 4 hours");
  // The line is a gradient by value: stops at the raised (800) and high (1200) limits.
  const g = chart.querySelector("linearGradient");
  assert.equal(chart.querySelector("path.ln").getAttribute("stroke"), `url(#${g.id})`);
  const offs = [...g.querySelectorAll("stop")].map((x) => [Number(x.getAttribute("offset")), x.getAttribute("stop-color")]);
  assert.deepEqual(offs.map((o) => o[1]), ["var(--alert)", "var(--alert)", "var(--raised)", "var(--raised)", "var(--s1)", "var(--s1)"]);
  assert.ok(offs[1][0] < offs[3][0] && offs[1][0] === offs[2][0] && offs[3][0] === offs[4][0]);
  assert.equal(txt(shadow(".air-rooms").querySelector(".note")),
    "The limits are the Ramka's: raised at 800, high at 1200 ppm. Patio window opened at 20:00: CO₂ fell from 806 to 600 ppm in 18 minutes.");
  assert.equal(txt(shadow(".air-rooms").querySelector('[data-room="office"] .sub')), "high, open a window");
});

test("window bands describe past openings while the event and live contact keep their label", async () => {
  const hass = hassOf({ "binary_sensor.patio": st("off", { device_class: "window" }) });
  hass.language = "pl";
  const { host, shadow } = mountPage(ctxOf(hass));
  await flush();
  const chart = shadow(".air-chart");
  assert.equal(txt(chart.querySelector(".legend")), "Okresy otwarcia okna");
  assert.equal(txt(chart.querySelector("text.ev-l")), "Patio window otwarte 20:00, 18 min");
  assert.match(txt(host.querySelector(".air-top .vent")), /Patio window.*zamknięte/);
});

test("door and mixed contact bands keep the configured label", () => {
  const ctx = ctxOf(hassOf({
    "binary_sensor.patio": st("off", { device_class: "window" }),
    "binary_sensor.door": st("off", { device_class: "door" }),
  }));
  const pair = { display: "bands", label: "Patio", sources: ["binary_sensor.door"] };
  assert.equal(bandLegend(ctx, pair), "Patio open");
  assert.equal(bandLegend(ctx, { ...pair, sources: ["binary_sensor.patio", "binary_sensor.door"] }), "Patio open");
});

test("history: fetched at most once per 5 min per series set, never on every hass update", async () => {
  const calls = [];
  let now = NOW;
  const hass = hassOf({}, calls);
  const { refresh } = mountPage(ctxOf(hass, { now }));
  await flush();
  const count = (type) => calls.filter((c) => c.type === type).length;
  assert.equal(count("history/history_during_period"), 2);
  assert.equal(calls.filter(c => c.entity_ids?.length > 2).length, 1, "one batch for all sparks");
  assert.equal(count("recorder/statistics_during_period"), 1);
  for (let i = 0; i < 20; i++) refresh(ctxOf(hassOf({ "sensor.office_co2": st(1240 + i) }, calls), { now: new Date(NOW.getTime() + i * 1000) }));
  await flush();
  assert.equal(count("history/history_during_period"), 2);
  assert.equal(calls.filter(c => c.entity_ids?.length > 2).length, 1, "one batch for all sparks");
  assert.equal(count("recorder/statistics_during_period"), 1);
  // Another range is another set: one more read, and then none again.
  refresh(ctxOf(hass, { sub: "24h", now }));
  refresh(ctxOf(hass, { sub: "24h", now }));
  await flush();
  assert.equal(count("history/history_during_period"), 3);
  // After five minutes the same set is read once more.
  now = new Date(NOW.getTime() + MAX_AGE + 1000);
  refresh(ctxOf(hass, { sub: "24h", now }));
  refresh(ctxOf(hass, { sub: "24h", now }));
  await flush();
  assert.equal(count("history/history_during_period"), 5);
  assert.equal(count("recorder/statistics_during_period"), 2);
});

test("a reading turned off on the settings page leaves its tile out", () => {
  const { shadow } = mountPage(ctxOf(hassOf({ "input_boolean.r_air_NOx": st("off") })));
  shadow(".air-rooms").querySelector('[data-room="living"]').click();
  assert.deepEqual([...shadow(".air-reads").querySelectorAll(".rd")].map((b) => b.dataset.k), ["co2", "pm2_5", "voc"]);
});

test("portrait stacks the rooms under the chart", () => {
  const { host, refresh } = mountPage(ctxOf(hassOf(), { orientation: "portrait" }));
  assert.equal(host.querySelector(".air").dataset.orient, "portrait");
  refresh(ctxOf(hassOf()));
  assert.equal(host.querySelector(".air").dataset.orient, "landscape");
});

test("the page reads only what it shows and calls no service", () => {
  const calls = [];
  const hass = { ...hassOf(), callService: (...a) => calls.push(a) };
  const { handle, shadow } = mountPage(ctxOf(hass));
  shadow(".air-rooms").querySelector('[data-room="living"]').click();
  shadow(".air-reads").querySelector('[data-k="pm2_5"]').click();
  assert.deepEqual(calls, []);
  assert.ok(handle.entities.includes("sensor.office_co2"));
  assert.ok(handle.entities.includes(LIMITS.high));
  assert.ok(!handle.entities.includes("sensor.hall_t"));
});

const officeAir = { screen: { id: "wall", room: "office" }, air: { rooms: [
  { room: "office", station: "window", label: "Window", tiles: [{ name: "CO₂", entity: "sensor.window_co2" },
    { name: "PM2.5", entity: "sensor.window_pm" }], score: { entity: "sensor.score" } },
  { room: "office", station: "desk", label: "Desk", tiles: [{ name: "PM2.5", entity: "sensor.desk_pm" }, { name: "VOC", entity: "sensor.voc" }] },
  { room: "bedroom", label: "Bedroom", tiles: [{ name: "CO₂", entity: "sensor.bed_co2" }] },
] } };
const officeStates = { "sensor.window_co2": st(711), "sensor.window_pm": st(7), "sensor.score": st(88),
  "sensor.desk_pm": st(33), "sensor.voc": st(190), "sensor.bed_co2": st(1133) };

test("M1 select Desk and return", async () => {
  const hass = hassOf(officeStates), airSelection = {};
  const open = (config, sub) => mountPage({ ...ctxOf(hass, { config, sub }), airSelection }).shadow;
  const shadow = open(officeAir, "4h");
  assert.equal(shadow(".air-reads").querySelector(".rd"), null);
  assert.match(txt(shadow(".air-rooms").querySelector(".note")), /station/i);
  shadow(".air-rooms").querySelector('[data-station="window"]').click();
  assert.match(txt(shadow(".air-rooms").querySelector(".note")), /88/);
  shadow(".air-rooms").querySelector('[data-station="desk"]').click();
  shadow(".air-reads").querySelector('[data-k="pm2_5"]').click();
  await flush();
  for (const view of [shadow, open({ ...officeAir, air: { rooms: officeAir.air.rooms.toReversed() } }, "24h")]) {
    assert.equal(view(".air-reads").querySelector('[data-k="co2"]'), null);
    assert.match(txt(view(".air-reads")), /33/);
    assert.match(txt(view(".air-chart").querySelector("[data-title]")), /Desk/);
    assert.doesNotMatch(txt(view(".air-rooms").querySelector("[data-air-note]")), /88/);
  }
  assert.equal(mountPage(ctxOf(hass, { config: officeAir })).shadow(".air-reads").querySelector(".rd"), null);
});

test("M1 cache and pending isolation on room switch, revoke and hide", async () => {
  for (const reason of ["room", "revoke", "hide", "range", "destroy"]) {
    const calls = [], hass = hassOf(officeStates, calls);
    const config = structuredClone(officeAir);
    config.air.rooms[1].tiles[0].show = "input_boolean.dust";
    hass.states["input_boolean.dust"] = st("on");
    let release;
    const send = hass.callWS;
    hass.callWS = req => {
      if (!release && req.entity_ids?.includes("sensor.desk_pm")) {
        calls.push(req);
        return new Promise(resolve => { release = resolve; });
      }
      return send(req);
    };
    const ctx = ctxOf(hass, { config });
    const { shadow, refresh, widgets } = mountPage(ctx);
    shadow(".air-rooms").querySelector('[data-station="desk"]').click();
    const svg = shadow(".air-chart").querySelector("svg");
    await flush();
    if (reason === "room") shadow(".air-rooms").querySelector('[data-room="bedroom"]').click();
    if (reason === "hide") hass.states["input_boolean.dust"] = st("off");
    if (reason === "revoke") delete hass.states["sensor.desk_pm"];
    if (reason === "destroy") widgets.forEach(w => w.destroy());
    else refresh({ ...ctx, route: { page: "air", sub: reason === "range" ? "24h" : "4h" } });
    await flush();
    const before = svg.innerHTML;
    release({ "sensor.desk_pm": [{ s: "33", lu: at(19) / 1000 }] });
    await flush();
    assert.equal(svg.innerHTML, before, reason);
    if (reason === "room") {
      assert.deepEqual(calls.filter(c => c.entity_ids).at(-1).entity_ids, ["sensor.bed_co2"]);
      assert.doesNotMatch(txt(shadow(".air-chart")), /Desk|Window/);
    }
    if (["revoke", "hide"].includes(reason)) {
      assert.equal(svg.querySelectorAll("path").length, 0);
      assert.equal(shadow(".air-reads").querySelector('[data-k="pm2_5"]'), null);
      assert.ok(!calls.filter(c => c.statistic_ids).at(-1).statistic_ids.includes("sensor.desk_pm"));
    }
  }
});

test("history unavailable retains the current value, unavailable is a gap, zero is valid", async () => {
  const hass = hassOf(officeStates);
  hass.callWS = async () => { throw Error("disabled"); };
  const ctx = ctxOf(hass, { config: officeAir });
  const { shadow, refresh } = mountPage(ctx);
  shadow(".air-rooms").querySelector('[data-station="desk"]').click();
  await flush();
  const reading = () => txt(shadow(".air-reads").querySelector('[data-k="pm2_5"] .n'));
  assert.equal(reading(), "33");
  assert.match(txt(shadow(".air-chart")), /History unavailable/);
  hass.states["sensor.desk_pm"] = st("unavailable");
  refresh(ctx);
  assert.doesNotMatch(reading(), /[0-9]/);
  hass.states["sensor.desk_pm"] = st(0);
  refresh(ctx);
  assert.equal(reading(), "0");
});

test("neither restored nor unavailable CO₂ can establish the room status", () => {
  const config = { rooms:[{id:"office", name:"Office", co2:"sensor.office_co2"}] };
  for (const state of [st("unavailable"), {...st(1300),attributes:{restored:true}}]) {
    const ctx = ctxOf(hassOf({"sensor.office_co2": state}), {config});
    assert.equal(page.sentence(ctx),"No current readings");
  }
});

test("equal live values across an outage invalidate the old line", async () => {
  const calls = [], key = "sensor.office_co2", hass = hassOf({[key]:st(1300)},calls);
  const ctx = ctxOf(hass);
  const { refresh, shadow } = mountPage(ctx);
  await flush();
  // Use the same local clock as the Recorder fixture and NOW in every time zone.
  for (const [value, minute] of [["unavailable", 11], [1300, 12]]) {
    hass.states[key] = { ...st(value), last_changed: new Date(at(21, minute)).toISOString() };
    refresh(ctx);
    await flush();
  }
  assert.ok(calls.filter(c=>c.type === "history/history_during_period").length > 1);
  const lines = shadow(".air-chart").querySelectorAll("path.ln");
  assert.match(lines[1]?.getAttribute("d") ?? "", /l0 0$/, "a single point has a round stroke cap");
  assert.equal(lines.length, 2, "the recovered value starts a new stretch");
  assert.match(lines[0]?.getAttribute("d") ?? "", /L/, "pre-outage history survives");
});

test("stale, misplaced or duplicated evidence cannot describe the room", () => {
  const id = "sensor.c";
  const room = {room:"office",tiles:[{name:"CO₂",entity:id}]};
  for (const scenario of ["stale","area","duplicate"]) {
    const hass = hassOf({[id]:st(scenario === "area" ? 700 : 1300)});
    const rooms = [room];
    if (scenario === "stale") hass.states[id].last_reported = "2020-01-01T00:00:00Z";
    if (scenario === "area") hass.entities = {[id]:{area_id:"other"}};
    if (scenario === "duplicate") rooms.push({...room,room:"other"});
    assert.equal(page.sentence(ctxOf(hass,{config:{air:{rooms}}})),"No current readings",scenario);
  }
});

test("invalid numeric input cannot establish an all-clear", () => {
  const config = {rooms:[{id:"office",co2:"sensor.c"}]};
  for (const value of ["","   ","-99","Infinity","0"]) {
    assert.equal(page.sentence(ctxOf(hassOf({"sensor.c":st(value)}),{config})),"No current readings");
  }
});

test("unresolved selection gives a visible prompt and labels do not expose area slugs", () => {
  const config = structuredClone(officeAir);
  config.air.rooms[0].room = config.air.rooms[1].room = config.screen.room = "internal_area";
  const {shadow} = mountPage(ctxOf(hassOf(officeStates),{config}));
  assert.match(txt(shadow(".air-chart")),/choose a station/i);
  assert.doesNotMatch(txt(shadow(".air-rooms")),/internal_area/);
});

test("a PM-only screen acknowledges the permitted measurement", () => {
  const config = {air_limits:null, air:{rooms:[{label:"Desk",tiles:[{name:"PM2.5",entity:"sensor.dust"}]}]}};
  assert.equal(page.sentence(ctxOf(hassOf({"sensor.dust":st(7)}),{config})),"Sensor readings");
});

test("HA update timestamp limits freshness if report time is absent", () => {
  const hass = hassOf({"sensor.office_co2":{...st(1300),last_updated:"2020-01-01T00:00:00Z"}});
  const config = {rooms:[{id:"office",co2:"sensor.office_co2"}]};
  assert.equal(page.sentence(ctxOf(hass,{config})),"No current readings");
});

test("live contact and climate use the exact CO₂ pair without requiring Bridge or a drop", async () => {
  const contact = "binary_sensor.patio";
  const hass = hassOf({ [contact]: { ...st("on"), last_changed: new Date(at(21,10)).toISOString() } });
  const base = hass.callWS;
  hass.callWS = async msg => {
    if (msg.type.endsWith("home_memory_window")) throw Error("old Bridge");
    const reply = await base(msg);
    if (msg.type === "history/history_during_period" && reply[contact]) {
      reply[contact] = [{s:"off",lu:at(17)/1000},{s:"on",lu:at(21,10)/1000}];
      reply["sensor.office_co2"] = [{s:"1100",lu:at(21,9)/1000}];
    }
    return reply;
  };
  const { host, shadow, refresh } = mountPage(ctxOf(hass));
  const side = shadow(".air-rooms");
  await flush();
  assert.match(txt(side.querySelector('[data-room="office"]')), /open/i);
  assert.match(txt(host.querySelector(".air-top .vent")), /Patio window/);
  assert.match(txt(host.querySelector(".air-top .vent")), /21.4/);
  assert.match(txt(host.querySelector(".air-top .vent")), /\+140 ppm/);
  side.querySelector('[data-room="office"]').click();
  await flush();
  assert.match(txt(host.querySelector(".air-top .vent")), /\+140 ppm/);
  hass.states[contact]=st("unavailable");
  refresh(ctxOf(hass));
  assert.doesNotMatch(txt(host.querySelector(".air-top .vent")), /\+140|closed/i);
  assert.match(txt(host.querySelector(".air-top .vent")), /unavailable/i);
  delete hass.states[contact];
  refresh(ctxOf(hass));
  assert.equal(host.querySelector(".air-top .vent"), null);
  assert.equal(txt(side.querySelector(".vent")), "");
});

test("optional history is per pair, separate from today, and clears on room changes", async () => {
  const hass = hassOf();
  hass.user = {id:"display"};
  const base = hass.callWS;
  const requests = [];
  hass.callWS = msg => {
    if (!msg.type.endsWith("home_memory_window")) return base(msg);
    requests.push(msg);
    return Promise.resolve({count:4,mean:-125});
  };
  const { host, shadow,refresh } = mountPage(ctxOf(hass));
  const side = shadow(".air-rooms");
  await flush();
  assert.deepEqual(requests, [{type:"domosenso_frame/home_memory_window", version:1, co2:"sensor.office_co2",window:"binary_sensor.patio"}]);
  assert.match(txt(host.querySelector(".air-top .vent")), /125 ppm/);
  assert.match(txt(host.querySelector(".air-top .vent")), /closed/i);
  refresh(ctxOf(hass));
  assert.equal(requests.length,1);
  side.querySelector('[data-room="living"]').click();
  assert.equal(host.querySelector(".air-top .vent"), null);
  assert.equal(txt(side.querySelector(".vent")), "");
});

test("stale window replies cannot cross users, sparse history never implies a typical drop", async () => {
  const hass = hassOf();
  const base = hass.callWS;
  const pending = [];
  hass.user = {id:"first"};
  hass.callWS = msg => msg.type.endsWith("home_memory_window") ? new Promise(resolve => pending.push(resolve)) : base(msg);
  const { host, shadow,refresh } = mountPage(ctxOf(hass));
  const side = shadow(".air-rooms");
  await flush();
  const next = {...hass, user:{id:"second"}};
  refresh(ctxOf(next));
  pending.shift()({count:5,mean:-380});
  pending.shift()({count:2,mean:-330});
  await flush();
  assert.match(txt(host.querySelector(".air-top .vent")), /2\/3/);
  assert.doesNotMatch(txt(host.querySelector(".air-top .vent")), /330|380/);
});

test("an old opening and a recent ppm sample do not establish a new baseline", async () => {
  const hass = hassOf({"binary_sensor.patio":{...st("on"),last_changed:new Date(at(20,51)).toISOString()}});
  const {host} = mountPage(ctxOf(hass));
  await flush();
  const card = host.querySelector(".air-top .vent");
  assert.match(txt(card), /Patio window/);
  assert.doesNotMatch(txt(card), /since opening/);
});

test("high CO₂ never asks to open an already open window", async () => {
  const hass = hassOf({ "binary_sensor.patio": st("on") });
  const {shadow,refresh} = mountPage(ctxOf(hass));
  const level = () => txt(shadow(".air-reads").querySelector(".rd .w"));
  assert.equal(level(), "high");
  hass.states["binary_sensor.patio"] = st("off");
  refresh(ctxOf(hass));
  assert.match(level(), /open a window/);
});

test("recovering an open contact does not establish when the window opened", async () => {
  const contact = "binary_sensor.patio";
  const hass = hassOf({ [contact]: { ...st("on"), last_changed: new Date(at(21,10)).toISOString() } });
  const base = hass.callWS;
  hass.callWS = async msg => {
    const reply = await base(msg);
    if (msg.type === "history/history_during_period" && reply[contact]) {
      reply[contact] = [{s:"unavailable",lu:at(17)/1000},{s:"on",lu:at(21,10)/1000}];
      reply["sensor.office_co2"] = [{s:"1100",lu:at(21,9)/1000}];
    }
    return reply;
  };
  const {host} = mountPage(ctxOf(hass));
  await flush();
  const detail = txt(host.querySelector(".air-top .vent"));
  assert.match(detail, /open/i);
  assert.doesNotMatch(detail, /140 ppm/);
});

for (const initial of [0, -1, 1100]) {
  test("opening while Air is visible refreshes the chart and checks baseline " + initial, async () => {
    const id = "binary_sensor.patio";
    const hass = hassOf();
    const base = hass.callWS;
    let count = 0;
    hass.callWS = async msg => {
      const reply = await base(msg);
      if (msg.type === "history/history_during_period" && reply[id]) {
        count++;
        reply[id] = [{s:"off",lu:at(17)/1000}];
        if (count > 2) reply[id].push({s:"on",lu:at(21,10)/1000});
        reply["sensor.office_co2"] = [{s:String(initial),lu:at(21,9)/1000}];
      }
      return reply;
    };
    const {host,refresh} = mountPage(ctxOf(hass,{now:new Date(at(21,9))}));
    await flush();
    hass.states[id] = {...st("on"),last_changed:new Date(at(21,10)).toISOString()};
    refresh(ctxOf(hass,{now:new Date(at(21,10)+(initial === 1100 ? -100 : 50))}));
    await flush();
    assert.equal(count, 2);
    assert.doesNotMatch(txt(host.querySelector(".air-top .vent")), /since opening/);
    refresh(ctxOf(hass,{now:new Date(at(21,11))}));
    await flush();
    assert.equal(count, 3);
    assert.equal(txt(host.querySelector(".air-top .vent")).includes("+140 ppm"),initial > 0);
    if (initial <= 0) assert.doesNotMatch(txt(host.querySelector(".air-top .vent")), /since opening/);
  });
}

test("reloaded Air splits the small spark and main CO₂ line at a recorded 44-minute loss", async () => {
  const hass = hassOf();
  const base = hass.callWS;
  let offline = false;
  hass.callWS = async q => {
    if (offline) throw Error("socket closed");
    const result = await base(q);
    if (q.entity_ids) result["sensor.office_co2"] = [
      { s:"1320", lu:at(18)/1000 }, { s:"1300", lu:at(19)/1000 },
      { s:"unavailable", lu:at(19,40)/1000 }, { s:"1300", lu:at(20,24)/1000 },
      { s:"1240", lu:at(20,40)/1000 },
    ];
    return result;
  };
  const ctx = ctxOf(hass);
  const { shadow, refresh } = mountPage(ctx);
  const checkLines = () => {
    const spark = shadow(".air-reads").querySelector('[data-k="co2"] svg path');
    assert.equal(spark.getAttribute("d").match(/M/g).length, 2);
    const lines = shadow(".air-chart").querySelectorAll("path.ln");
    assert.equal(lines.length, 2);
    for (const line of lines) assert.match(line.getAttribute("d"), /L/);
  };
  await flush();
  checkLines();
  offline = true;
  refresh({ ...ctx, now: () => new Date(+NOW + MAX_AGE) });
  await flush();
  checkLines();
  refresh({ ...ctx, route: { page:"air", sub:"24h" } });
  await flush();
  assert.equal(shadow(".air-chart").querySelectorAll("path.ln").length, 1, "only live in a different range");
});
