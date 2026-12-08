// The widgets by name (Ambient's, then the controls of Home and Controls), each a module with mount(host, ctx, opts) (core/context.js).
import * as photo from "./photo-card.js";
import * as inside from "./inside-hero.js";
import * as co2 from "./co2-bars.js";
import { event, playing } from "./mini-card.js";
import * as rooms from "./rooms-strip.js";
import * as outside from "./outside-card.js";
import * as lights from "./light-tiles.js";
import * as covers from "./cover-rows.js";
import * as player from "./player-panel.js";
import * as timers from "./timers-card.js";
import * as actions from "./actions-card.js";
// The overview across the room (v14 O2).
import * as insideFar from "./inside-far.js";
import * as sky from "./sky.js";
import * as airFar from "./air-far.js";

export const WIDGETS = { photo, inside, co2, event, playing, rooms, outside, lights, covers, player, timers, actions,
  "inside-far": insideFar, sky, "air-far": airFar };
