// Ambient's Air screen (`ambient-air`, the rotation's `air`): built to be read from across the room.
// The CO₂ of the rooms large, the far overview's air block (widgets/co2-bars.js, far) filling the
// screen with up to four rooms in the config's order, and one line for the other readings:
// "PM2.5 0.4, VOC 138, NOx 1 — all good", or the worst one first with its word. No chart: the
// Dashboard's Air page has it, and a tap opens it.
import { registerPage } from "../shell/pages.js";
import { value } from "../widgets/base.js";
import { airSources, hasReadings, tilesOf, defaultRoom, entitiesOf } from "../widgets/air-data.js";
import { sensorRooms } from "./ambient-cards.js";
import { AIR, sourcesOf } from "./air.js";

export const MAX_ROOMS = 4;

const CSS = `
.asa { height: 100%; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; gap: var(--gap); cursor: pointer; }
.asa > * { min-width: 0; min-height: 0; }
.asa-line { padding: 2px 8px 0; font-size: var(--t-scr-line); line-height: 1.3; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.asa-line.high { color: var(--alert); }
`;

const RANK = { high: 3, raised: 2, good: 1 };
const WORDS = { raised: "ng.ambient.air_raised", high: "ng.air.high" };

// The other readings (not CO₂) as one line: each "<name> <value>", the worst first; all good, the
// whole list with "all good"; otherwise each above its raised limit with its word.
export function readingsLine(ctx, src) {
  const tiles = tilesOf(ctx, src, defaultRoom(ctx, src)).filter((t) => t.kind !== "co2" && t.value != null);
  if (!tiles.length) return { text: "", high: false };
  const sorted = tiles.map((t, i) => ({ t, i })).sort((a, b) => (RANK[b.t.level] ?? 0) - (RANK[a.t.level] ?? 0) || a.i - b.i).map((x) => x.t);
  const item = (t) => {
    const reading = ctx.t(`ng.ambient.reading_short.${t.kind}`);
    const v = value(t.value, t.digits);
    return WORDS[t.level] ? ctx.t("ng.ambient.reading_level", { reading, value: v, level: ctx.t(WORDS[t.level]) }) : `${reading} ${v}`;
  };
  const list = sorted.map(item).join(", ");
  const fine = sorted.every((t) => !WORDS[t.level]);
  return { text: fine ? ctx.t("ng.ambient.readings_fine", { list }) : list, high: sorted[0].level === "high" };
}

export const AMBIENT_AIR = {
  available: (ctx) => sensorRooms(ctx?.config).some((r) => r.co2) || hasReadings(sourcesOf(ctx?.config)),
  title: (ctx) => ctx.t("ng.rail.air"),
  sentence: (ctx) => AIR.sentence(ctx),
  mount(host, ctx, { widget }) {
    const config = ctx.config ?? {};
    const src = airSources(config);
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "asa";
    root.dataset.go = "air";
    host.append(style, root);
    const rooms = sensorRooms(config);
    let co2 = null;
    if (rooms.some((r) => r.co2)) {
      const el = document.createElement("div");
      el.dataset.widget = "co2";
      root.append(el);
      co2 = widget("co2", el, { rooms, limits: config.air_limits ?? undefined, far: true, screen: true, max: MAX_ROOMS });
    }
    const line = document.createElement("div");
    line.className = "asa-line";
    root.append(line);

    function update(c) {
      ctx = c;
      const { text, high } = readingsLine(ctx, src);
      line.textContent = text;
      line.hidden = !text;
      line.classList.toggle("high", high);
      // Without a CO₂ card the line is the screen: it takes the top.
      root.style.gridTemplateRows = co2 ? "" : "auto";
    }

    update(ctx);
    return {
      update,
      // The app destroys the widget it mounted before this.
      destroy() { host.replaceChildren(); },
      entities: entitiesOf(src),
    };
  },
};

registerPage("ambient-air", AMBIENT_AIR);
