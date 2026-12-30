// Ambient near the sofa (v13 #p-anear, `.ngrid`): the room the Ramka hangs in (its climate, its
// air), the photo (`.aphoto`, row 2) and the other rooms in a strip with what is on
// and, while it plays, the music. Portrait: climate, then air, the photo, the strip. A card shows while its `part`
// is not left out in Settings (ambient.js PARTS); the weather is a line of the room's climate here (`within`: the part and the option it is).
import { sensorRooms, nearRoom, eventCard, photoCard, playingCard } from "./ambient-cards.js";

export const NEAR = {
  id: "near",
  grid: {
    landscape: { columns: "1.45fr 1fr 1fr", rows: "1fr 1fr 80px", areas: ["climate air air", "climate photo photo", "strip strip strip"] },
    portrait: { columns: "1fr 1fr", rows: "1.2fr 1fr 1fr 80px", areas: ["climate climate", "air air", "photo photo", "strip strip"] },
  },
  cards(config) {
    const rooms = sensorRooms(config);
    const room = nearRoom(config);
    const limits = config.air_limits ?? undefined;
    const others = rooms.filter((r) => r.id !== room?.id);
    return [
      room?.temperature && { area: "climate", part: "climate", within: { weather: "weather" }, widget: "inside", opts: { rooms, weather: config.weather ?? undefined, room: room.id } },
      room?.co2 && { area: "air", part: "air", widget: "co2", opts: { rooms, limits, room: room.id } },
      photoCard(config),
      others.length && { area: "rooms", part: "climate", group: "strip", widget: "rooms", opts: { rooms, room: room?.id, limits } },
      eventCard(config, "strip"),
      playingCard(config, "far", { group: "strip" }),
    ].filter(Boolean);
  },
};
