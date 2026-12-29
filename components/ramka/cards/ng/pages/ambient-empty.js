// Ambient with no room sensor in the config (v13 #p-aempty, `.egrid`): the photo, the weather from
// the weather service, what is on and, while it plays, the music. Portrait: the photo on top.
import { eventCard, photoCard, playingCard } from "./ambient-cards.js";

export const EMPTY = {
  id: "empty",
  grid: {
    landscape: { columns: "1.6fr 1fr", rows: "1fr 84px", areas: ["photo outside", "photo strip"] },
    portrait: { columns: "1fr 1fr", rows: "1.4fr 1fr 84px", areas: ["photo photo", "outside outside", "strip strip"] },
  },
  cards(config) {
    return [
      photoCard(config),
      config.weather && { area: "outside", part: "weather", widget: "outside", opts: { weather: config.weather } },
      eventCard(config, "strip"),
      playingCard(config, "far", { group: "strip" }),
    ].filter(Boolean);
  },
};
