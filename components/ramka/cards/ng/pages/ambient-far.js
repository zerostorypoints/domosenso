// Ambient across the room (v14 O2, from v13 #p-afar): the photo, then the home in a few large
// cards, each always in its place: Inside (the rooms' mean, today's range, the day's curve) beside
// Outside on its sky, the Air (the Dashboard Home's Air card scaled up; with several rooms the
// worst), what is on and, while it plays, the music. Portrait stacks the same cards with the photo on top.
// Without a weather service or an outside sensor Inside takes the outside's place. A card shows while its
// `part` is not left out in Settings (ambient.js PARTS); what is left takes the room.
//
// The cards are mounted with `far` (design/tokens.js FAR_LARGE). Only this overview; the rotation
// pages shown across the room keep their sizes.
//
// A layout is {id, grid: {landscape, portrait}: {columns, rows, areas: [row]}, cards(config)}; cards
// lists {area, widget, opts} for what the config has (ambient.js leaves out the rest and lets a
// neighbour take its place).
import { sensorRooms, eventCard, photoCard, playingCard } from "./ambient-cards.js";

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
      rooms.some((r) => r.temperature) && { area: "inside", part: "climate", widget: "inside-far", opts: { rooms } },
      (config.weather || outside) && { area: "outside", part: "weather", widget: "sky", opts: { weather: config.weather ?? undefined, outside, far: true } },
      rooms.some((r) => r.co2) && { area: "co2", part: "air", widget: "air-far", opts: { rooms, limits: config.air_limits ?? undefined } },
      eventCard(config, "minis", { far: true }),
      playingCard(config, "far", { group: "minis", far: true }),
    ].filter(Boolean);
  },
};
