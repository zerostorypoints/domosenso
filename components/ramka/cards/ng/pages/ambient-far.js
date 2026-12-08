// Ambient across the room (v14 O2, from v13 #p-afar): the photo, then the home in a few large
// cards, each always in its place: Inside (the rooms' mean, today's range, the day's curve) beside
// Outside on its sky, the Air (the Dashboard Home's Air card scaled up; with several rooms the
// worst), what is on and what is playing. Portrait stacks the same cards with the photo on top. The
// event and the playing card share the bottom row (the `minis` group); while nothing plays the
// playing card hides and the event takes the row. Without a weather service or an outside sensor
// Inside takes the outside's place. A card shows only while its screen is in the rotation list
// (`screen`: Inside and Outside climate, Air air, the photo photos, the event calendar); what is left
// takes the room.
//
// The cards are mounted with `far` (design/tokens.js FAR_LARGE). Only this overview; the rotation
// pages shown across the room keep their sizes.
//
// A layout is {id, grid: {landscape, portrait}: {columns, rows, areas: [row]}, cards(config)}; cards
// lists {area, widget, opts} for what the config has (ambient.js leaves out the rest and lets a
// neighbour take its place).
import { sensorRooms, eventCard, playingCard, photoCard } from "./ambient-cards.js";

export const FAR = {
  id: "far",
  grid: {
    landscape: { columns: "1fr 0.98fr 0.62fr", rows: "minmax(0, 1.06fr) minmax(0, 1fr) 88px", areas: ["photo inside outside", "photo co2 co2", "photo minis minis"] },
    portrait: { columns: "1.4fr 1fr", rows: "1.25fr 1fr 1fr 88px", areas: ["photo photo", "inside outside", "co2 co2", "minis minis"] },
  },
  cards(config) {
    const rooms = sensorRooms(config);
    const outside = config.climate?.outside?.temperature ?? undefined;
    return [
      photoCard(config),
      rooms.some((r) => r.temperature) && { area: "inside", screen: "climate", widget: "inside-far", opts: { rooms } },
      (config.weather || outside) && { area: "outside", screen: "climate", widget: "sky", opts: { weather: config.weather ?? undefined, outside, far: true } },
      rooms.some((r) => r.co2) && { area: "co2", screen: "air", widget: "air-far", opts: { rooms, limits: config.air_limits ?? undefined } },
      eventCard(config, "minis", { far: true }),
      playingCard(config, "far", { group: "minis", far: true }),
    ].filter(Boolean);
  },
};
