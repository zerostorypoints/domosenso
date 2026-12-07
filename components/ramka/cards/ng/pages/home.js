// The Dashboard's Home (`home`, v13 #p-home): the room this Ramka hangs in. Its climate (the hero
// value, humidity, today's range, the last 24 hours with the outside under it), its air, its music
// (a play/pause button there is a deliberate tap; the rest of the card opens Music), the lights and
// blinds of that room which the screen shows (a tap toggles one; the `hidden` helper leaves devices
// out), the other rooms and what is on in the calendar. A room without lights or blinds shows the
// photo in their place. Landscape: climate on the left over two rows; portrait: stacked.
// Title: Home; sentence: the room's name (the screen's room, else the screen's label).
import { registerPage } from "../shell/pages.js";
import { roomName } from "../widgets/base.js";
import { sensorRooms, nearRoom, eventCard, playingCard, photoCard } from "./ambient-cards.js";
import { buildLayout } from "./ambient.js";

// The room Home is about: the screen's own, else the room near the sofa.
export function homeRoom(config) {
  const screen = config?.screen ?? {};
  return (screen.room && (config.rooms ?? []).find((r) => r?.id === screen.room)) ?? nearRoom(config);
}

// The lights and blinds of a room, as light-tiles items.
export function roomDevices(config, roomId) {
  if (!roomId) return [];
  return [
    ...(config?.lights ?? []).filter((d) => d?.entity && d.room === roomId).map((d) => ({ entity: d.entity, label: d.label, kind: "light" })),
    ...(config?.covers ?? []).filter((d) => d?.entity && d.room === roomId).map((d) => ({ entity: d.entity, label: d.label, kind: "cover" })),
  ];
}

export const HOME_LAYOUT = {
  id: "home",
  grid: {
    landscape: { columns: "1.45fr 1fr 1fr", rows: "1fr 1fr 80px", areas: ["climate air playing", "climate devices devices", "strip strip strip"] },
    portrait: { columns: "1fr 1fr", rows: "1.2fr 1fr 1fr 80px", areas: ["climate climate", "air playing", "devices devices", "strip strip"] },
  },
  cards(config) {
    const rooms = sensorRooms(config);
    const room = homeRoom(config);
    const limits = config.air_limits ?? undefined;
    const others = rooms.filter((r) => r.id !== room?.id);
    const devices = roomDevices(config, room?.id ?? config.screen?.room);
    const playing = playingCard(config, "near");
    const photo = photoCard(config);
    return [
      room?.temperature && { area: "climate", widget: "inside", opts: { rooms, weather: config.weather ?? undefined, room: room.id, outside: config.climate?.outside?.temperature ?? undefined } },
      room?.co2 && { area: "air", widget: "co2", opts: { rooms, limits, room: room.id } },
      playing && { ...playing, opts: { ...playing.opts, control: true } },
      devices.length ? { area: "devices", widget: "lights", opts: { items: devices, compact: true } } : photo && { ...photo, area: "devices" },
      others.length && { area: "rooms", group: "strip", widget: "rooms", opts: { rooms, room: room?.id, limits } },
      eventCard(config, "strip"),
    ].filter(Boolean);
  },
};

function sentence(ctx) {
  const room = homeRoom(ctx.config ?? {});
  return room ? roomName(room) : String(ctx.config?.screen?.label ?? "");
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
    buildLayout({ root, base, style }, HOME_LAYOUT, ctx.config ?? {}, widget);
    return {
      update(c) { ctx = c; root.dataset.orient = c.size?.orientation ?? "landscape"; },
      // The app destroys the widgets it mounted before this.
      destroy() { host.replaceChildren(); },
      entities: [],
    };
  },
};

registerPage("home", HOME);
