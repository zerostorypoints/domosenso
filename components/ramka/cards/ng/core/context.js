// The context every NG widget gets, and the widget contract:
//
//   export function mount(host, ctx, opts) -> { update(ctx), destroy(), entities: string[] }
//
// `entities` lists what the widget reads; the app re-renders it only when one of them changed.
import { overviewAir } from "../widgets/air-data.js";
import { createT, language } from "../../lib/i18n.js";
import en from "../../../translations/en.json" with { type: "json" };
import de from "../../../translations/de.json" with { type: "json" };
import pl from "../../../translations/pl.json" with { type: "json" };

const translate = createT({ en, de, pl });
const GONE = new Set(["unknown", "unavailable"]);

export function makeContext({ hass, config, navigate, openSheet, size, airSelection }) {
  const state = (entityId) => {
    const s = hass?.states?.[entityId];
    if (!s || GONE.has(s.state)) {
      return { value: null, attrs: s?.attributes ?? {}, available: false, changed: s?.last_changed ? new Date(s.last_changed) : null };
    }
    return { value: String(s.state), attrs: s.attributes ?? {}, available: true, changed: s.last_changed ? new Date(s.last_changed) : null };
  };
  const ctx = {
    hass, config, airSelection,
    allowAttention(item) {
      if (!item.key?.startsWith?.("air_")) return true;
      const room = ctx.config?.rooms?.find(r => "air_" + r.id === item.key);
      return !!room?.co2 && state(room.co2).available && overviewAir(ctx).visible(ctx, room);
    },
    t: (key, vars) => translate(hass, key, vars),
    state, navigate, openSheet,
    size: { w: size.w, h: size.h, orientation: size.w >= size.h ? "landscape" : "portrait" },
    lang: language(hass),
  };
  return ctx;
}
