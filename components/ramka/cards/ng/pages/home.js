// The interim Home (`home`): until phase 3 builds the full Home, the Dashboard's Home shows the room
// near the sofa (ambient-near.js: its climate, air and music, the photo, the other rooms) inside the
// Dashboard's shell, so a tap in Ambient never lands on an empty Dashboard. Title: Home; sentence:
// the room's name (the screen's room, else the screen's label).
import { registerPage } from "../shell/pages.js";
import { roomName } from "../widgets/base.js";
import { nearRoom } from "./ambient-cards.js";
import { NEAR } from "./ambient-near.js";
import { buildLayout } from "./ambient.js";

function sentence(ctx) {
  const config = ctx.config ?? {};
  const screen = config.screen ?? {};
  const own = screen.room && (config.rooms ?? []).find((r) => r?.id === screen.room);
  const room = own ?? nearRoom(config);
  return room ? roomName(room) : String(screen.label ?? "");
}

export const HOME = {
  title: (ctx) => ctx.t("ng.rail.home"),
  sentence,
  mount(host, ctx, { widget }) {
    const style = document.createElement("style");
    const root = document.createElement("div");
    root.className = "amb";
    const base = document.createElement("div");
    base.className = "amb-base";
    root.append(base);
    host.append(style, root);
    root.dataset.orient = ctx.size?.orientation ?? "landscape";
    buildLayout({ root, base, style }, NEAR, ctx.config ?? {}, widget);
    return {
      update(c) { ctx = c; root.dataset.orient = c.size?.orientation ?? "landscape"; },
      // The app destroys the widgets it mounted before this.
      destroy() { host.replaceChildren(); },
      entities: [],
    };
  },
};

registerPage("home", HOME);
