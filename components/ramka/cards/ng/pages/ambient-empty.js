// Ambient with no room sensor in the config (v13 #p-aempty, `.egrid`): the photo, the weather from
// the weather service, what is on and what is playing. Portrait: the photo on top.
import { eventCard, playingCard, photoCard } from "./ambient-cards.js";

export const EMPTY = {
  id: "empty",
  grid: {
    landscape: { columns: "1.6fr 1fr", rows: "1fr 84px 84px", areas: ["photo outside", "photo event", "photo playing"] },
    portrait: { columns: "1fr 1fr", rows: "1.4fr 1fr 84px", areas: ["photo photo", "outside outside", "event playing"] },
  },
  cards(config) {
    return [
      photoCard(config),
      config.weather && { area: "outside", widget: "outside", opts: { weather: config.weather } },
      eventCard(config),
      playingCard(config, "far"),
    ].filter(Boolean);
  },
};
