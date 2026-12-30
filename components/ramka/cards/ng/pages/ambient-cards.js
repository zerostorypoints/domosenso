// What the Ambient layouts share: the card config read as widget options.

// The rooms with a sensor, in the config's order (an unmapped room shows nowhere in Ambient).
export const sensorRooms = (config) => (config?.rooms ?? []).filter((r) => r && (r.temperature || r.co2));

// The room near the sofa: the screen's room when it has a sensor, else the first room with one.
export function nearRoom(config) {
  const rooms = sensorRooms(config);
  return rooms.find((r) => r.id === config?.screen?.room) ?? rooms.find((r) => r.temperature) ?? rooms[0] ?? null;
}

// A card's `part`: the part of Ambient's overview it belongs to, which Settings can leave out (ambient.js PARTS).
// The Home page shows every card it lists, whatever its part.
export const photoCard = (config) =>
  config?.photo?.image ? { area: "photo", part: "photos", widget: "photo", opts: { image: config.photo.image, path: config.photo.path ?? undefined } } : null;

// far: the overview across the room, larger.
export function eventCard(config, group, { far } = {}) {
  const entities = (config?.calendar?.entities ?? []).filter(Boolean);
  return entities.length ? { area: "event", part: "calendar", group, widget: "event", opts: { entities, ...(far ? { far: true } : {}) } } : null;
}

// group: the cell it shares with a neighbour. The card shows only while the player plays (or paused
// less than 10 minutes ago); otherwise it hides and its neighbours take the room (buildLayout).
export const playingCard = (config, variant, { group, far } = {}) =>
  config?.media?.player
    ? { area: "playing", part: "music", group, widget: "playing", opts: { player: config.media.player, variant, hideIdle: true, ...(far ? { far: true } : {}) } }
    : null;
