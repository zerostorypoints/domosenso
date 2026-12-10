// A weather entity's forecast the way Home Assistant's own weather card gets it: a websocket
// subscription (weather/subscribe_forecast). One subscription per entity and kind, shared by
// every widget that watches it on the same connection, ended when the last one stops.
const byConnection = new WeakMap();

// Calls back with the forecast list (now and on every change); returns stop().
export function watchForecast(hass, entity, kind, callback) {
  const conn = hass?.connection;
  if (!entity || typeof conn?.subscribeMessage !== "function") return () => {};
  if (!byConnection.has(conn)) byConnection.set(conn, new Map());
  const subs = byConnection.get(conn);
  const key = `${entity}|${kind}`;
  let sub = subs.get(key);
  if (!sub) {
    sub = { listeners: new Set(), forecast: null, unsub: null };
    subs.set(key, sub);
    const s = sub;
    s.unsub = Promise.resolve(conn.subscribeMessage((msg) => {
      s.forecast = Array.isArray(msg?.forecast) ? msg.forecast : [];
      for (const l of s.listeners) l(s.forecast);
    }, { type: "weather/subscribe_forecast", forecast_type: kind, entity_id: entity }));
    s.unsub.catch(() => {});
  }
  sub.listeners.add(callback);
  if (sub.forecast) callback(sub.forecast);
  const own = sub;
  return () => {
    own.listeners.delete(callback);
    if (own.listeners.size || subs.get(key) !== own) return;
    subs.delete(key);
    own.unsub.then((u) => typeof u === "function" && u()).catch(() => {});
  };
}

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// Tomorrow's high from a daily forecast, or null.
export function tomorrowHigh(daily, now = new Date()) {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const day = (daily ?? []).find((d) => sameDay(new Date(d.datetime), tomorrow));
  return day && Number.isFinite(Number(day.temperature)) ? Number(day.temperature) : null;
}

// Tomorrow from a daily forecast: {temp, condition} (condition a weather state, or null), or null.
export function tomorrowOf(daily, now = new Date()) {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const day = (daily ?? []).find((d) => sameDay(new Date(d.datetime), tomorrow));
  if (!day || !Number.isFinite(Number(day.temperature))) return null;
  return { temp: Number(day.temperature), condition: day.condition ?? null };
}

// The coming hours of an hourly forecast, every `step` hours from the next one: [{at: Date, temperature}].
export function comingHours(hourly, count = 5, step = 3, now = new Date()) {
  const ahead = (hourly ?? []).map((h) => ({ at: new Date(h.datetime), temperature: h.temperature }))
    .filter((h) => h.at.getTime() > now.getTime());
  return ahead.filter((_, i) => i % step === 0).slice(0, count);
}
