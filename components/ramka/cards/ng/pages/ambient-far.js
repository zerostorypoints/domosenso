// Ambient across the room (v13 #p-afar, `.fgrid`): the photo, then three things large, each always
// in its place: inside, the air in every room, what is on and what is playing. Portrait stacks the
// same cards in one column with the photo on top. The event and the playing card share the bottom
// row (the `minis` group); while nothing plays the playing card hides and the event takes the row.
//
// A layout is {id, grid: {landscape, portrait}: {columns, rows, areas: [row]}, cards(config)}; cards
// lists {area, widget, opts} for what the config has (ambient.js leaves out the rest and lets a
// neighbour take its place).
import { sensorRooms, eventCard, playingCard, photoCard } from "./ambient-cards.js";

export const FAR = {
  id: "far",
  grid: {
    landscape: { columns: "1.3fr 1fr 1fr", rows: "1fr 1fr 84px", areas: ["photo inside inside", "photo co2 co2", "photo minis minis"] },
    portrait: { columns: "1fr 1fr", rows: "1.25fr 1fr 1fr 84px", areas: ["photo photo", "inside inside", "co2 co2", "minis minis"] },
  },
  cards(config) {
    const rooms = sensorRooms(config);
    return [
      photoCard(config),
      rooms.some((r) => r.temperature) && { area: "inside", widget: "inside", opts: { rooms, weather: config.weather ?? undefined } },
      rooms.some((r) => r.co2) && { area: "co2", widget: "co2", opts: { rooms, limits: config.air_limits ?? undefined } },
      eventCard(config, "minis"),
      playingCard(config, "far", { group: "minis", hideIdle: true }),
    ].filter(Boolean);
  },
};
