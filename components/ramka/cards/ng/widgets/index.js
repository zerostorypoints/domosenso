// The Ambient widgets by name, each a module with mount(host, ctx, opts) (core/context.js).
import * as photo from "./photo-card.js";
import * as inside from "./inside-hero.js";
import * as co2 from "./co2-bars.js";
import { event, playing } from "./mini-card.js";
import * as rooms from "./rooms-strip.js";
import * as outside from "./outside-card.js";

export const WIDGETS = { photo, inside, co2, event, playing, rooms, outside };
