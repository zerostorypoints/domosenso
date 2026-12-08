// Ambient near the sofa (v13 #p-anear, `.ngrid`): the room the Ramka hangs in (its climate, its
// air), its music, the photo (`.aphoto`, row 2) and the other rooms in a strip with what is on.
// Portrait: climate, air and music side by side, the photo, the strip. A card shows only while its
// screen is in the rotation list (the room's climate and the other rooms climate, its air air, the
// photo photos, the event calendar).
import { sensorRooms, nearRoom, eventCard, playingCard, photoCard } from "./ambient-cards.js";

export const NEAR = {
  id: "near",
  grid: {
    landscape: { columns: "1.45fr 1fr 1fr", rows: "1fr 1fr 80px", areas: ["climate air playing", "climate photo photo", "strip strip strip"] },
    portrait: { columns: "1fr 1fr", rows: "1.2fr 1fr 1fr 80px", areas: ["climate climate", "air playing", "photo photo", "strip strip"] },
  },
  cards(config) {
    const rooms = sensorRooms(config);
    const room = nearRoom(config);
    const limits = config.air_limits ?? undefined;
    const others = rooms.filter((r) => r.id !== room?.id);
    return [
      room?.temperature && { area: "climate", screen: "climate", widget: "inside", opts: { rooms, weather: config.weather ?? undefined, room: room.id } },
      room?.co2 && { area: "air", screen: "air", widget: "co2", opts: { rooms, limits, room: room.id } },
      playingCard(config, "near"),
      photoCard(config),
      others.length && { area: "rooms", screen: "climate", group: "strip", widget: "rooms", opts: { rooms, room: room?.id, limits } },
      eventCard(config, "strip"),
    ].filter(Boolean);
  },
};
