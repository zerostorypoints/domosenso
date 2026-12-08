// Ambient across the room (v13 #p-afar, `.fgrid`): the photo, then three things large, each always
// in its place: inside, the air in the rooms, what is on and what is playing. Portrait stacks the
// same cards in one column with the photo on top. The event and the playing card share the bottom
// row (the `minis` group); while nothing plays the playing card hides and the event takes the row.
//
// Across the room Ambient shows fewer, larger things: the photo takes less width than the data
// (1 : 1.6), and the cards are mounted with `far` (design/tokens.js FAR_LARGE): the hero, the CO₂
// of the first three rooms and the bottom lines large, the notes left out. Only this overview; the
// rotation pages shown across the room keep their sizes.
//
// A layout is {id, grid: {landscape, portrait}: {columns, rows, areas: [row]}, cards(config)}; cards
// lists {area, widget, opts} for what the config has (ambient.js leaves out the rest and lets a
// neighbour take its place).
import { sensorRooms, eventCard, playingCard, photoCard } from "./ambient-cards.js";

export const FAR = {
  id: "far",
  grid: {
    landscape: { columns: "1fr 0.8fr 0.8fr", rows: "minmax(0, 1.05fr) minmax(0, 1fr) 88px", areas: ["photo inside inside", "photo co2 co2", "photo minis minis"] },
    portrait: { columns: "1fr 1fr", rows: "1.25fr 1fr 1fr 88px", areas: ["photo photo", "inside inside", "co2 co2", "minis minis"] },
  },
  cards(config) {
    const rooms = sensorRooms(config);
    return [
      photoCard(config),
      rooms.some((r) => r.temperature) && { area: "inside", widget: "inside", opts: { rooms, weather: config.weather ?? undefined, far: true } },
      rooms.some((r) => r.co2) && { area: "co2", widget: "co2", opts: { rooms, limits: config.air_limits ?? undefined, far: true } },
      eventCard(config, "minis", { far: true }),
      playingCard(config, "far", { group: "minis", hideIdle: true, far: true }),
    ].filter(Boolean);
  },
};
