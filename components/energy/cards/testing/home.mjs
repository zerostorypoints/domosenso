// A fictional home for the cards' tests: states as Home Assistant gives them, and a mounted card.
import "./dom-env.mjs";

export const state = (value, attributes = {}) => ({ state: String(value), attributes, last_changed: "2026-06-15T09:40:00Z" });
export const power = (value, source = null, sign = 1) => state(value, { unit_of_measurement: "W", component: "energy", source, sign });
export const load = (id, verdict, more = {}) => ({ id, label: null, verdict, start: null, saving: null, reason: "flat", since: "2026-06-15T09:00:00Z", ...more });
export const advice = (...loads) => {
  const verdicts = loads.map((l) => l.verdict);
  return state(["now", "wait", "any", "unknown"].find((v) => verdicts.includes(v)) ?? "unknown", { component: "energy", loads });
};

export const HOME = {
  "sensor.energy_home_power": power(1000, "sensor.load"), "sensor.energy_solar_power": power(300, "sensor.pv"),
  "sensor.energy_battery_power": power(500, "sensor.bat", -1), "sensor.energy_grid_power": power(200, "sensor.grid"),
  "sensor.energy_battery_level": state(78, { unit_of_measurement: "%", source: "sensor.soc" }),
  "sensor.energy_main_source": state("battery"),
};

export function hassOf(states, language = "en", callWS = async () => ({})) {
  return { states, language, locale: { language }, callWS, connection: {}, config: { currency: "EUR" } };
}

export function mountCard(name, states, { language, config = {}, callWS } = {}) {
  const card = document.createElement(name);
  card.setConfig({ type: `custom:${name}`, ...config });
  card.hass = hassOf(states, language, callWS);
  document.body.append(card);
  return card;
}

// Everything a person can read on a card: its own shadow root and those of its parts, without styles.
export function words(node) {
  const root = node.shadowRoot ?? node;
  let out = "";
  const walk = (n) => {
    if (n.nodeType === 3) out += ` ${n.textContent}`;
    if (n.nodeType !== 1 && n.nodeType !== 11) return;
    if (n.localName === "style" || n.hidden) return;
    if (n.shadowRoot) walk(n.shadowRoot);
    for (const c of n.childNodes) walk(c);
  };
  walk(root);
  return out.replace(/\s+/g, " ").trim();
}
export const all = (node, selector) => {
  const root = node.shadowRoot ?? node;
  return [...root.querySelectorAll(selector), ...[...root.querySelectorAll("*")].filter((e) => e.shadowRoot).flatMap((e) => all(e, selector))];
};
